/**
 * OS-308（返工）：创作 workflow 的真 agent 会话。
 *
 * 蓝图（作者 2026-12-15）：
 *   · 主编 Agent 是**整条 workflow 的 carry 者**：一个持久会话，上下文里天然包含
 *     自己前面产出的定调、人物、拍表与主编单；不存在「另一个 agent 去管主编」。
 *   · 写手 Agent 是主编派出的 subagent：人设是精通文字、擅长讲故事的大师，
 *     收到的委派很简单；但自己用工具读故事源/前文/文风参考、自检草稿并改稿。
 *
 * 本模块只做两件事（运行时）：
 *   1. `runAgentSession`：持久的 messages 会话 + OpenAI 兼容 tool_calls 循环；
 *   2. `buildTransparencyMarkdown`：把主编思路、写手实际收到的指令、工具调用与落笔统计
 *      写成随正文一起交付的透明包。
 *
 * 编排器 workflowRunner 只提供工具实现与阶段调度，不拼「假 agent 的大提示词」。
 */

function str(value) {
  return value === undefined || value === null ? '' : String(value)
}

function preview(value, max = 240) {
  const body = typeof value === 'string' ? value : JSON.stringify(value)
  return body.length > max ? body.slice(0, max) + '…' : body
}

/** 兼容测试桩与 OpenAI 两种 tool_calls 形状。 */
export function normalizeToolCall(call, index = 0) {
  const fn = call?.function && typeof call.function === 'object' ? call.function : call
  const name = str(fn?.name).trim()
  let args = fn?.arguments ?? fn?.input ?? {}
  if (typeof args === 'string') {
    const raw = args.trim()
    if (!raw) args = {}
    else {
      try { args = JSON.parse(raw) } catch { args = { _raw: raw } }
    }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = { value: args }
  return { id: str(call?.id) || `call_${Date.now().toString(36)}_${index}`, name, args }
}

/** 测试/无工具上游的降级：把 messages 拍平成单条文本，交给旧 llm 回调。 */
export function flattenMessages(messages = []) {
  return messages.map((m) => {
    if (m.role === 'tool') return `【工具结果·${m.name || ''}】\n${str(m.content)}`
    if (m.role === 'assistant') return `【助手】\n${str(m.content)}`
    if (m.role === 'system') return `【系统】\n${str(m.content)}`
    return `【任务】\n${str(m.content)}`
  }).join('\n\n')
}

function serializeToolResult(value) {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value) } catch { return String(value) }
}

/** 工具调用签名：同名同参数＝同一次调用（用于重复调用去重与空转中止）。 */
export function toolCallSignature(name, args) {
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable)
    if (value && typeof value === 'object') {
      const out = {}
      for (const key of Object.keys(value).sort()) out[key] = stable(value[key])
      return out
    }
    return value
  }
  try { return String(name || '') + ':' + JSON.stringify(stable(args ?? {})) } catch { return String(name || '') + ':{}' }
}

/**
 * 跑一轮持久 agent 会话（可多轮工具调用）。
 *
 * OS-309 收敛守卫（作者口径：陷入雷霆思考/空转反复要当 bug 修）：
 *   · 同名同参数的工具重复调用直接回缓存结果＋提示，不再真的执行；
 *   · 连续两轮只重复调用（无任何新工具调用）→ 中止并如实返回 ok:false；
 *   · 连续两轮空回复 → 中止，不把轮次耗在空转上。
 * 所有中止都有明确 note，上层据此降级（如改稿轮失败退回草稿），不会无限重试。
 *
 * @param {object} opts
 * @param {function} opts.complete `({ messages, tools, stageId, maxTokens, thinkingEffort }) => {content, toolCalls}`
 * @param {string} opts.stageId 阶段 id（只用于回填 options 与留痕）
 * @param {string} opts.system 该会话的系统提示（持久，不移入 history）
 * @param {Array} opts.history 持久会话历史（不含 system；函数直接改这个数组）
 * @param {string|Array} opts.user 本轮用户消息（string 或 OpenAI content array；默认 string）
 * @param {Array} opts.tools 工具列表 `{name, description, parameters, run}`
 * @param {number} [opts.maxTurns=10]
 * @param {Array} [opts.ensureTools] 交卷前最低工具要求：[{ tool?: 'name', any?: true, nudge: '...' }]
 */
export async function runAgentSession({
  complete,
  stageId = '',
  system = '',
  history = [],
  user = '',
  tools = [],
  maxTokens = 4000,
  thinkingEffort = '',
  maxTurns = 10,
  ensureTools = []
}) {
  const toolMap = new Map(tools.map((tool) => [tool.name, tool]))
  const schemas = tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters || { type: 'object', properties: {} }
    }
  }))
  const trace = []
  history.push(typeof user === 'string' ? { role: 'user', content: user } : user)
  const asked = new Set()
  const usedNames = new Set()
  const resultCache = new Map()
  let nudged = 0
  let repeatedToolCalls = 0
  let emptyTurns = 0
  let stalledTurns = 0
  let final = ''
  const stats = () => ({ nudges: nudged, repeatedToolCalls })

  for (let turn = 1; turn <= maxTurns; turn += 1) {
    const messages = [
      ...(system ? [{ role: 'system', content: system }] : []),
      ...history
    ]
    const reply = await complete({
      stageId,
      messages,
      ...(schemas.length ? { tools: schemas } : {}),
      maxTokens,
      thinkingEffort
    })
    const content = str(reply?.content)
    const rawCalls = Array.isArray(reply?.toolCalls) ? reply.toolCalls : []
    const calls = rawCalls.map((call, index) => normalizeToolCall(call, index)).filter((call) => call.name)
    trace.push({
      stageId,
      turn,
      kind: calls.length ? 'tool_call' : 'answer',
      contentChars: content.length,
      contentPreview: preview(content, 180),
      calls: calls.map((c) => ({ name: c.name, argsPreview: preview(c.args, 160) }))
    })
    if (!calls.length) {
      if (!content.trim()) {
        emptyTurns += 1
        if (emptyTurns >= 2) {
          return {
            ok: false, content: '', trace, turns: turn, toolCalls: [], usedTools: [...usedNames], ...stats(),
            note: 'agent 连续两轮返回空内容（可能陷入长时间思考或空转），已中止'
          }
        }
        continue
      }
      emptyTurns = 0
      // 蓝图的「写手是 Agent」不是口头声明：交卷前检查它是否真用工具取了上下文/自检。
      const missing = (ensureTools || []).find((rule) => {
        if (rule.tool && usedNames.has(rule.tool)) return false
        if (rule.any && usedNames.size > 0) return false
        return !asked.has(rule.key || rule.tool || 'any:' + String(rule.any))
      })
      if (missing && nudged < 3) {
        const key = missing.key || missing.tool || 'any:' + String(missing.any)
        asked.add(key)
        nudged += 1
        history.push({ role: 'assistant', content })
        history.push({ role: 'user', content: missing.nudge })
        trace.push({ stageId, turn, kind: 'nudge', note: missing.nudge.slice(0, 120) })
        continue
      }
      history.push({ role: 'assistant', content })
      final = content
      return { ok: true, content, trace, turns: turn, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats() }
    }
    emptyTurns = 0
    const normalized = calls.map((call) => ({ ...call, rawArgs: call.args }))
    history.push({
      role: 'assistant',
      content: content || null,
      tool_calls: normalized.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) }
      }))
    })
    let freshCalls = 0
    for (const call of normalized) {
      const signature = toolCallSignature(call.name, call.args)
      const tool = toolMap.get(call.name)
      let output
      let repeated = false
      if (resultCache.has(signature)) {
        // 重复调用不再执行：直接回缓存＋提示，避免模型在同一次自检里打转烧轮次。
        repeated = true
        repeatedToolCalls += 1
        output = {
          repeated: true,
          note: '重复调用（同名同参数）：结果与前面完全相同，不要重复调用；请基于已有结果推进，或直接交稿。',
          result: resultCache.get(signature)
        }
      } else if (!tool) {
        output = { error: '未知工具：' + call.name }
      } else {
        try {
          output = await tool.run(call.args || {})
        } catch (error) {
          output = { error: String(error?.message || error).slice(0, 500) }
        }
      }
      const resultText = serializeToolResult(output)
      if (!repeated) {
        resultCache.set(signature, output === undefined ? null : output)
        freshCalls += 1
      }
      usedNames.add(call.name)
      history.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: resultText
      })
      trace.push({
        stageId,
        turn,
        kind: 'tool_result',
        tool: call.name,
        repeated,
        argsPreview: preview(call.args, 160),
        resultChars: resultText.length,
        resultPreview: preview(resultText, 220)
      })
    }
    if (freshCalls === 0) {
      stalledTurns += 1
      if (stalledTurns >= 2) {
        return {
          ok: false, content: '', trace, turns: turn, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats(),
          note: 'agent 连续两轮只重复相同工具调用（没有进展），已中止'
        }
      }
      history.push({ role: 'user', content: '你重复调用了同样的工具，结果没有变化。不要再调用同一工具；请基于已有结果直接写出或交回你的结果。' })
      trace.push({ stageId, turn, kind: 'stalled', note: '本轮只有重复工具调用，已提醒停止空转' })
    } else {
      stalledTurns = 0
    }
  }
  return { ok: false, content: final, trace, turns: maxTurns, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats(), note: 'agent 超过最大轮数仍未交卷' }
}

/** 一段正文的落笔形态：总字数、段落数、各段字数（去空白）、段均。 */
export function paragraphStats(text) {
  const body = str(text).replace(/^\s*\d+、\s*/u, '').trim()
  const paras = body ? body.split(/\n{2,}/).map((p) => p.replace(/\s/gu, '')).filter(Boolean) : []
  const chars = body.replace(/\s/gu, '').length
  return { chars, paras: paras.map((p) => p.length), avgPara: paras.length ? Math.round((chars / paras.length) * 10) / 10 : 0 }
}

/**
 * OS-308 返工（2026-12-15 补）：写手自检的可读性 lint。
 *
 * 上一版真跑的回归：开篇第一句就是「塑料袋还挂在他手指上」，直到 480 字后才第一次出现
 * 「表弟」——读者不知道「他」是谁；句子被切得过碎（一句一段）。原因不是写手不听话，
 * 而是 check_draft 以前只返回契约读数与段落统计，这类「读者能不能读懂」的问题没有
 * 任何工具看得见。这里把三类最常被读者一眼看出的硬伤做成可测读数：
 *   1) 首现代词无先行词（人物第一次出场先交代称呼/名字，再用人称代词）；
 *   2) 碎段（一句一段，短段占比过高）；
 *   3) 引号混用（“” 与「」同篇混用）。
 * 只做提示（warnings），不做硬闸：判文学质量仍归主编，写手看到后自己改。
 */
export function readabilityLint(input, { cast = [], priorText = '' } = {}) {
  const body = str(input).replace(/^\s*\d+、\s*/u, '').trim()
  const warnings = []
  if (!body) return { ok: true, warnings }
  const pronouns = ['他', '她', '它']
  const anchors = [...new Set((Array.isArray(cast) ? cast : [])
    .map((name) => str(name).trim())
    .filter((name) => name.length >= 2 && !/^[他她它你我]/.test(name)))]
  const context = str(priorText) + '\n' + body
  const firstPronoun = pronouns.map((p) => body.indexOf(p)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
  if (firstPronoun !== undefined) {
    const anchorAt = anchors.map((name) => context.indexOf(name)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
    if (anchorAt === undefined || firstPronoun < anchorAt) {
      const ch = body[firstPronoun]
      warnings.push({
        code: 'antecedent',
        at: firstPronoun,
        message: `正文第 ${firstPronoun + 1} 字处就出现「${ch}」，此前没有出现任何人物称呼（${anchors.join('、') || '素材未给人物名'}）——读者不知道这个「${ch}」指谁。人物第一次出场先用关系称呼或名字交代，再用人称代词。`
      })
    }
  }
  const paras = body.split(/\n{2,}/).map((p) => p.replace(/\s/gu, '')).filter(Boolean)
  const tiny = paras.filter((p) => p.length <= 10).length
  if (paras.length >= 6 && tiny / paras.length > 0.35) {
    warnings.push({
      code: 'fragments',
      message: `碎段过多：${paras.length} 段里有 ${tiny} 段不超过 10 字（${Math.round((tiny / paras.length) * 100)}%）。一句一段把节奏切碎了；一段至少承载一个完整动作或信息单元，短段只留在真要停顿的地方。`
    })
  }
  const hasDouble = /[“”]/u.test(body)
  const hasCorner = /[「」]/u.test(body)
  if (hasDouble && hasCorner) {
    warnings.push({ code: 'quotes', message: '引号混用：同一节里同时出现 “ ” 与 「 」；全篇统一一种。' })
  }
  return { ok: warnings.length === 0, warnings }
}

/**
 * OS-309 质感读数（texture probes）——只做观察，不做硬门槛。
 *
 * 来源是 SOTA 里可确定性化的部分（不是把名字写进提示词）：
 *   · EQ-Bench CW v3 的 Imagery & Descriptive / Emotionally Engaging / Elegant Prose，
 *     以及负向项 Tell-Don't-Show、Purple Prose、Overwrought；
 *   · Antislop 的 AI 套词/套喻密度；
 *   · Humanizer 2.1.1 的 soulless 症状（句长整齐、没有态度）与直陈情绪。
 * 读数全部是中性描述（对话占比、感官通道、句长波动、套词/直陈命中），
 * 不返回「通过/失败」——上一轮 lint 把段均从 22 撑到 51 的教训：指标一旦当闸就会被凑。
 */
const TEXTURE_LEXICON = Object.freeze({
  visual: '看见|看到|望见|盯着|瞥|瞪|眯|瞧|扫了一眼|目光|眼神|光亮|亮|暗|影子|颜色|白气|热气|红色|白色|灰色|黑色|蓝色|绿色|黄色|发白|发红|发青|灯光|阳光|月光|白|红|黄|蓝|绿|灰|黑',
  auditory: '听见|听到|声响|声音|响声|响|安静|静得|喊|叫道|问|答|说|嘟囔|叹气|咳|脚步|敲门|拍|摔|啪|咚|嘶|嗡|铃|声',
  tactile: '凉|冷|烫|热|温|暖|硬|软|湿|干|粗糙|黏|滑|麻|疼|痛|酸|沉|重|轻|攥|捏|握|摸|擦|推|压|拍|蹭|靠|端|拨|按|拉|扯|扶|碰|抓|拎|提|递|接|放|搁|停|停住',
  smell: '气味|味道|香|腥|臭|烟味|酒气|霉|酸味|焦味|泥土味|油烟',
  taste: '咸|甜|苦|辣|涩|鲜|酸|嚼|咽|尝|喝茶|喝酒|入口'
})

const SLOP_PHRASES = Object.freeze([
  '仿佛', '似乎', '宛如', '犹如', '不禁', '命运的齿轮', '空气仿佛凝固', '空气中弥漫', '涌上心头',
  '嘴角勾起', '一抹', '深邃', '眸光', '下意识', '小心翼翼地', '内心深处', '心底最柔软',
  '仿佛在诉说着', '诉说着', '见证了', '诠释了', '在这一刻', '与此同时', '综上所述', '总而言之',
  '赋能', '闭环', '维度', '底层逻辑', '救赎', '治愈', '烟火气', '岁月的痕迹', '时间仿佛静止'
])

const TELL_PHRASES = Object.freeze([
  '心里一松', '心里一紧', '心中一紧', '心中一暖', '感到', '觉得', '意识到', '明白过来',
  '心里想', '心中暗想', '暗想', '心想', '不禁感到', '只觉得', '心里清楚', '她知道', '他知道', '她明白', '他明白'
])

function countOccurrences(haystack, needle) {
  if (!needle) return 0
  let count = 0
  let from = 0
  while (true) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    count += 1
    from = at + needle.length
  }
  return count
}

export function textureProbes(input) {
  const body = str(input).replace(/^\s*\d+、\s*/u, '').trim()
  const plain = body.replace(/\s/gu, '')
  const chars = plain.length
  const para = paragraphStats(body)
  const channels = {}
  const matched = {}
  for (const [key, source] of Object.entries(TEXTURE_LEXICON)) {
    const re = new RegExp(source, 'gu')
    const hits = body.match(re) || []
    matched[key] = hits.length
    if (hits.length > 0) channels[key] = hits.length
  }
  const sensoryTotal = Object.values(matched).reduce((sum, n) => sum + n, 0)
  const quoteBlocks = [...body.matchAll(/[“"]([^”"]*)[”"]|「([^」]*)」/gu)]
  const quoteChars = quoteBlocks.reduce((sum, m) => sum + (m[1] || m[2] || '').replace(/\s/gu, '').length, 0)
  const dialogueCharRatio = chars ? +(quoteChars / chars).toFixed(3) : 0
  const sentences = body.split(/[。！？!?…]+/u).map((s) => s.replace(/[\s“”"'「」]/gu, '')).filter(Boolean)
  const lengths = sentences.map((s) => s.length)
  const mean = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0
  const variance = lengths.length ? lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length : 0
  const shortRatio = lengths.length ? +(lengths.filter((n) => n <= 15).length / lengths.length).toFixed(3) : 0
  const slopHits = SLOP_PHRASES.map((word) => ({ word, count: countOccurrences(body, word) })).filter((row) => row.count > 0)
  const slopTotal = slopHits.reduce((sum, row) => sum + row.count, 0)
  const tellHits = TELL_PHRASES.map((word) => ({ word, count: countOccurrences(body, word) })).filter((row) => row.count > 0)
  const tellTotal = tellHits.reduce((sum, row) => sum + row.count, 0)
  const per1000 = (n) => (chars ? +((n / chars) * 1000).toFixed(1) : 0)
  const observations = []
  const channelCount = Object.keys(channels).length
  if (chars >= 120 && dialogueCharRatio < 0.04) {
    observations.push('对白几乎缺席（引号内文字占比 ' + Math.round(dialogueCharRatio * 100) + '%）——若此拍有人物开口，检查是否把话写成了转述')
  }
  if (chars >= 200 && channelCount <= 1) {
    observations.push('感官只落在' + (channelCount ? '「' + Object.keys(channels).map((k) => ({ visual: '视觉', auditory: '听觉', tactile: '触觉', smell: '嗅觉', taste: '味觉' }[k])).join('、') + '」' : '无') + '一途——若此拍需要读者在场，可给关键物象补一层触觉/气味/温度')
  }
  if (slopTotal > 0) {
    observations.push('套词/套喻命中 ' + slopTotal + ' 次：' + slopHits.slice(0, 5).map((r) => r.word + '×' + r.count).join('、'))
  }
  if (tellTotal >= 2) {
    observations.push('直陈心理/判断句 ' + tellTotal + ' 处：' + tellHits.slice(0, 5).map((r) => r.word + '×' + r.count).join('、') + '——若能落到动作/物象更有余味')
  }
  if (lengths.length >= 8 && Math.sqrt(variance) < 3.5) {
    observations.push('句长波动偏小（句长标准差 ' + Math.sqrt(variance).toFixed(1) + '）——检查是否整节一个速度')
  }
  return {
    chars,
    paras: para.paras.length,
    avgPara: para.avgPara,
    dialogueCharRatio,
    sensory: { total: sensoryTotal, per1000: per1000(sensoryTotal), channels, counts: matched },
    sentence: { count: lengths.length, mean: +mean.toFixed(1), std: +Math.sqrt(variance).toFixed(1), shortRatio },
    slop: { total: slopTotal, per1000: per1000(slopTotal), hits: slopHits },
    telling: { total: tellTotal, per1000: per1000(tellTotal), hits: tellHits },
    observations
  }
}

/** 透明包/record 里留的紧凑质感读数（不含 observations 之外的大数组）。 */
export function compactTexture(texture) {
  if (!texture) return null
  return {
    dialogueCharRatio: texture.dialogueCharRatio,
    sensoryChannels: Object.keys(texture.sensory?.channels || {}),
    sensoryTotal: texture.sensory?.total ?? 0,
    sensoryPer1000: texture.sensory?.per1000 ?? 0,
    slopTotal: texture.slop?.total ?? 0,
    tellingTotal: texture.telling?.total ?? 0,
    tellPer1000: texture.telling?.per1000 ?? 0,
    sentenceStd: texture.sentence?.std ?? 0,
    avgPara: texture.avgPara ?? 0,
    observations: texture.observations || []
  }
}

/** 质感读数一句话（给改稿回执与透明包用；只是读数，不是评分）。 */
export function textureSummary(texture) {
  if (!texture) return '—'
  const names = { visual: '视觉', auditory: '听觉', tactile: '触觉', smell: '嗅觉', taste: '味觉' }
  const channelKeys = texture.sensory?.channels ? Object.keys(texture.sensory.channels) : (texture.sensoryChannels || [])
  const channels = channelKeys.map((k) => names[k] || k)
  const sensoryTotal = texture.sensory?.total ?? texture.sensoryTotal ?? 0
  const tellTotal = texture.telling?.total ?? texture.tellingTotal ?? 0
  return [
    `引号对话 ${Math.round((texture.dialogueCharRatio || 0) * 100)}%`,
    `感官通道 ${channels.join('、') || '无'}（${sensoryTotal} 处）`,
    `套词 ${texture.slop?.total ?? texture.slopTotal ?? 0}`,
    `直陈心理 ${tellTotal}`,
    `句长σ ${texture.sentence?.std ?? texture.sentenceStd ?? 0}`
  ].join('；')
}

/** 本文专属 rubric 的粗覆盖读数（仅供参考，最终由写手/主编判断）。 */
export function rubricCheck(input, rubric = []) {
  const body = str(input).replace(/\s+/gu, '')
  const items = (Array.isArray(rubric) ? rubric : [])
    .map((criterion) => str(criterion).trim())
    .filter(Boolean)
    .map((criterion) => {
      const clean = criterion.replace(/[\s，。、；：！？,.;:!?“”"'「」（）()]/gu, '')
      const grams = []
      for (let i = 0; i + 1 < clean.length; i += 1) {
        const gram = clean.slice(i, i + 2)
        if (/^[\u4e00-\u9fa5]{2}$/u.test(gram)) grams.push(gram)
      }
      const unique = [...new Set(grams)]
      const matched = unique.filter((gram) => body.includes(gram))
      const coverage = unique.length ? +(matched.length / unique.length).toFixed(2) : 0
      return { criterion, coverage, hit: coverage >= 0.3, matched: matched.slice(0, 6) }
    })
  return { total: items.length, hits: items.filter((item) => item.hit).length, items }
}

/** 文风包里的「声音样例」段落（## 声音样例 ... 直到下一个二级标题）。没有就返回空串。 */
export function exemplarSectionOf(body) {
  const raw = str(body)
  const at = raw.search(/^##\s*声音样例.*$/mu)
  if (at < 0) return ''
  const rest = raw.slice(at).split('\n')
  rest.shift()
  const out = []
  for (const line of rest) {
    if (/^##\s+/u.test(line)) break
    out.push(line)
  }
  return out.join('\n').trim()
}

/**
 * OS-308 透明交付包（随正文一起交）：主编思路、写手实际指令与工具轨迹、落笔形态。
 */
export function buildTransparencyMarkdown({
  bookId = '',
  title = '',
  text = '',
  rhythm = null,
  literary = null,
  editor = null,
  writer = null,
  check = null,
  metrics = null,
  process = null
} = {}) {
  const lines = []
  lines.push(`# 透明交付 · ${title || bookId || '正文'}`)
  lines.push('')
  lines.push('> 生成：workflow 运行时（OS-308 返工）。伴随正文交付：主编怎么想、写手实际收到什么指令与工具、每次落笔的段落长度。')
  lines.push('')
  lines.push('## 一、成品正文')
  lines.push('')
  lines.push('```markdown')
  lines.push(str(text).trim())
  lines.push('```')
  lines.push('')
  if (metrics) {
    lines.push(`读数：汉字 ${metrics.cjk ?? '—'}／段 ${metrics.paras ?? '—'}／节 ${metrics.sections ?? '—'}；check：${check ? (check.ok ? '通过' : '未通过') : '—'}${check?.content ? `（coverage=${check.content.coverage}，usedRatio=${check.content.readings?.usedRatio ?? '—'}）` : ''}`)
    lines.push('')
  }
  lines.push('## 二、主编怎么想')
  lines.push('')
  if (editor) {
    lines.push(`主编会话：**持久单会话**（跨 ${editor.stageCount || 0} 段，${editor.turns ?? 0} 轮模型调用，工具调用 ${editor.toolCalls ?? 0} 次）。上下文天然带着自己之前产出的定调，不是每段重灌一份上游 JSON。`)
    lines.push('')
    lines.push('实际收到的系统上下文：')
    lines.push(`- 作者输入＋目标字数＋文学需求（${literary ? '有' : '无'}）`)
    lines.push(`- 文艺技能：${(editor.skills || []).join('、') || '无'}`)
    lines.push(`- 文风参考：${editor.styleId || '无'}`)
    lines.push(`- 工具：${(editor.toolManifest || []).join('、') || '（本轮未调用）'}`)
    lines.push('')
    if (editor.stageTraces?.length) {
      lines.push('| 段 | 模型轮次 | 工具调用 | 产物摘要 |')
      lines.push('|---|---|---|---|')
      for (const row of editor.stageTraces) {
        const tools = row.toolNames?.length ? row.toolNames.join('、') : '—'
        lines.push(`| ${row.stageId} | ${row.turns ?? '—'} | ${tools} | ${String(row.outputPreview || '').replace(/\|/g, '/').slice(0, 90)} |`)
      }
      lines.push('')
    }
  }
  if (rhythm) {
    lines.push('### 全篇定调')
    lines.push(`- **arc（节奏弧线）**：${rhythm.arc || '—'}`)
    lines.push(`- **voice（叙述基调）**：${rhythm.voice || '—'}`)
    lines.push('')
    lines.push('### 逐拍主编单（为什么这样设计）')
    lines.push('')
    lines.push('| 拍 | treatment | feel（情绪落点） | purpose（塑造意义） | note（写法指令） | context（上下文配合） |')
    lines.push('|---|---|---|---|---|---|')
    for (const beat of rhythm.beats || []) {
      const cell = (v) => String(v || '').replace(/\|/g, '/').replace(/\n/g, ' ')
      lines.push(`| ${beat.i} | ${cell(beat.treatment)} | ${cell(beat.feel)} | ${cell(beat.purpose)} | ${cell(beat.note)} | ${cell(beat.context)} |`)
    }
    lines.push('')
    if (Array.isArray(rhythm.rubric) && rhythm.rubric.length) {
      lines.push('### 本文专属好看标准（rubric）')
      lines.push('')
      rhythm.rubric.forEach((item, index) => lines.push(`${index + 1}. ${String(item || '').trim()}`))
      lines.push('')
    }
    if (Array.isArray(rhythm.motifs) && rhythm.motifs.length) {
      lines.push('### 要回响的物象（motifs）')
      lines.push('')
      for (const motif of rhythm.motifs) {
        if (motif && typeof motif === 'object') lines.push(`- **${String(motif.item || '').trim()}**：${String(motif.turn || motif.evolution || '').trim()}`)
        else lines.push(`- ${String(motif || '').trim()}`)
      }
      lines.push('')
    }
  }
  lines.push('## 三、写手 Agent 实际收到的指令与工具')
  lines.push('')
  if (writer) {
    lines.push(`写手是主编派出的 subagent：每节一个独立会话（共 ${writer.sectionCount || 0} 节），共 ${writer.totalTurns ?? 0} 轮模型调用、${writer.totalToolCalls ?? 0} 次工具调用。被允许调用的工具：${(writer.toolManifest || []).join('、') || '无'}。${writer.routedSkills?.length ? `按体裁/阶段路由的可读技法：${writer.routedSkills.join('、')}。` : ''}`)
    lines.push('')
    lines.push('写手系统人设（截取）：')
    lines.push('')
    lines.push('```text')
    lines.push(str(writer.systemPrompt || '').slice(0, 1600))
    lines.push('```')
    lines.push('')
    for (const section of writer.sections || []) {
      lines.push(`### 第 ${section.part}/${section.total} 节（覆盖拍 ${section.from}–${section.to}）`)
      lines.push('')
      lines.push('实际收到的委派指令：')
      lines.push('')
      lines.push('```text')
      lines.push(str(section.delegation || ''))
      lines.push('```')
      lines.push('')
      lines.push(`本节目击：${section.turns ?? '—'} 轮，工具调用 ${section.toolCalls?.length || 0} 次${section.checks ? `，自检 ${section.checks} 次` : ''}；落笔 ${section.stats?.chars ?? '—'} 字／${section.stats?.paras?.length ?? 0} 段，段均 ${section.stats?.avgPara ?? '—'} 字，各段字数：${(section.stats?.paras || []).join(', ') || '—'}。`)
      if (section.revise?.enabled) {
        lines.push(`改稿轮（OS-309）：启用 ${section.revise.rounds ?? 0} 轮${section.revise.ok ? '·已交稿' : (section.revise.error ? '·未交稿，退回草稿（' + section.revise.error + '）' : '')}；草稿 ${section.draftStats?.chars ?? '—'} 字／${section.draftStats?.paras?.length ?? 0} 段 → 终稿 ${section.stats?.chars ?? '—'} 字／${section.stats?.paras?.length ?? 0} 段；${section.revise.revised ? '**改稿后正文有变化**' : '改稿后正文未变（或已足够）'}。`)
      } else {
        lines.push('改稿轮（OS-309）：本段定义未启用。')
      }
      if (section.review) {
        const rv = section.review
        if (rv.texture) lines.push(`草稿质感读数（只作观察，不是硬门槛）：${textureSummary(rv.texture)}${rv.texture.observations?.length ? '；观察：' + rv.texture.observations.join('；') : ''}`)
        if (rv.rubric?.items?.length) lines.push(`本文 rubric 粗覆盖（关键词读数，仅供参考）：${rv.rubric.items.map((item, index) => `${index + 1}) ${Math.round((item.coverage || 0) * 100)}%`).join(' ')}`)
      }
      if (section.editorReview?.enabled) {
        const er = section.editorReview
        const state = er.error && !er.applied
          ? `未完成（${er.error}）`
          : er.applied ? '**已按批注定点修改**' : (er.notes?.length ? '未修改（保留原稿）' : '无批注（已达到 feel 与 rubric）')
        lines.push(`主编读稿回批（OS-310）：至多 ${er.annotations} 条 · 实际 ${er.notes?.length || 0} 条 · ${state}${er.turns ? `；读稿 ${er.turns} 轮` : ''}${er.fixTurns ? `，定点修改 ${er.fixTurns} 轮` : ''}。`)
        for (const note of er.notes || []) {
          lines.push(`- 位置：${String(note.where || '—').replace(/\n/g, ' ')}｜问题：${String(note.issue || '—').replace(/\n/g, ' ')}｜改法：${String(note.fix || '—').replace(/\n/g, ' ')}`)
        }
      }
      if (section.lint) {
        lines.push(section.lint.ok
          ? '可读性 lint（终稿）：通过（人物先交代再代词／无碎段／引号统一）。'
          : '可读性 lint（终稿）：**未通过**——' + (section.lint.warnings || []).map((w) => w.message).join('；'))
      }
      if (section.toolCalls?.length) {
        lines.push('')
        lines.push('| # | 工具 | 参数摘要 | 结果摘要 |')
        lines.push('|---|---|---|---|')
        section.toolCalls.forEach((call, index) => {
          lines.push(`| ${index + 1} | ${call.name} | ${String(call.argsPreview || '').replace(/\|/g, '/')} | ${String(call.resultPreview || '').replace(/\|/g, '/')} |`)
        })
      }
      lines.push('')
    }
  } else {
    lines.push('（本轮没有写手段）')
    lines.push('')
  }
  if (process) {
    lines.push('## 四、流程遵循度审计')
    lines.push('')
    lines.push('```json')
    lines.push(JSON.stringify(process, null, 2))
    lines.push('```')
    lines.push('')
  }
  return lines.join('\n')
}
