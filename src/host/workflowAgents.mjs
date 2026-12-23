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

import { paragraphStats, textureProbes, compactTexture, textureSummary, rubricCheck, repetitionProbe, sentenceProbe, namingProbe, negativeActionProbe } from '../protocol/textProbes.mjs'
// OS-326：透明件「作者参数」一节复用面板同一份标签与区间文案，不另抄一套。
import { describeParamIndex, INDEX_KEYS, PERSON_LABELS, PERSON_NOTES, WORKFLOW_PARAM_DEFAULTS } from '../protocol/workflowSpec.mjs'

// OS-312（AQL Phase 3）：probes/rubric 共享真源搬到 `src/protocol/textProbes.mjs`，
// 工作流、文本分析（编辑点评面板）与 chapter-rewrite 技能用同一套算法；这里只转供，不复制第二份。
// OS-315：repetitionProbe（重复/复读探针）同源，供 check_draft、改稿回执、主编回批与 auditProcess 共用。
export { paragraphStats, textureProbes, compactTexture, textureSummary, rubricCheck, repetitionProbe }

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

/**
 * OS-317 · L2 工具结果预算（裁剪/折叠能力保留，但 OS-320a 起默认全关）：
 * - 单次工具结果只有显式传正数 limit 才截断加尾注；缺省 limit=0（或非有限数、负数）＝不截；
 * - 会话结束只有显式 foldOldTools:true 才把「最近 keep 条以外」的 tool 消息内容折叠为一行
 *   `（前面翻过的，只记得这些）name(args) → 摘要 80 字（原 N 字）`——物理裁剪，用她的口吻记着
 *   （role / tool_call_id / name 原样保留，不破坏 OpenAI 的调用配对）。
 *
 * 作者口径（2026-12-18）：主编单/拍表/知识要点/check_draft 读数被截断＝需求丢失，
 * 写作链默认必须让它们逐字完整进会话；裁剪只作将来显式调用的成本保护，不当默认。
 */
const FOLD_PREFIX = '（前面翻过的，只记得这些）'

export function truncateToolResult(value, limit = 0) {
  const body = str(value)
  const max = Number(limit)
  if (!Number.isFinite(max) || max <= 0 || body.length <= max) return { text: body, truncated: false }
  return { text: `${body.slice(0, Math.trunc(max))}\n…（工具结果过长已截断：原长 ${body.length} 字）`, truncated: true }
}

export function foldOldToolResults(history, { keep = 6, argsById = null } = {}) {
  if (!Array.isArray(history)) return 0
  const indexes = []
  for (let i = 0; i < history.length; i += 1) {
    const message = history[i]
    if (message && message.role === 'tool' && typeof message.content === 'string' && !message.content.startsWith(FOLD_PREFIX)) indexes.push(i)
  }
  const foldable = indexes.slice(0, Math.max(0, indexes.length - Math.max(0, Number(keep) || 0)))
  for (const i of foldable) {
    const message = history[i]
    const flat = message.content.replace(/\s+/gu, ' ').trim()
    if (!flat) continue
    const args = argsById && message.tool_call_id && argsById.has(message.tool_call_id) ? `(${argsById.get(message.tool_call_id)})` : ''
    message.content = `${FOLD_PREFIX}${message.name || 'tool'}${args} → ${flat.slice(0, 80)}${flat.length > 80 ? '…' : ''}（原 ${flat.length} 字）`
  }
  return foldable.length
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
 * @param {Array} [opts.ensureTools] 交卷前最低工具要求：[{ tool?: 'name', any?: true, anyOf?: ['name',...], nudge: '...' }]
 * @param {number} [opts.toolResultLimit=0] OS-317 能力／OS-320a 默认关闭：显式正数才截断单条工具结果
 * @param {boolean} [opts.foldOldTools=false] OS-317 能力／OS-320a 默认关闭：显式 true 才折叠最近 6 条以外的 tool 消息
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
  // OS-326：session 级温度透传给 complete（OS-322 起调用方就在传，但此前这一层没往下带——
  // 主编/写手分节与 .review/.fix/.check 后缀调用显式给的温度因此被丢掉，只能回退到 stageId 同名阶段）。
  temperature = undefined,
  // OS-330：机械短任务可点名快模型（非思考），透传给宿主 complete；没给就走配置模型。
  model = '',
  maxTurns = 10,
  ensureTools = [],
  toolResultLimit = 0,
  foldOldTools = false
}) {
  const toolArgsById = new Map()
  const finish = (result) => {
    if (foldOldTools) {
      try { foldOldToolResults(history, { keep: 6, argsById: toolArgsById }) } catch { /* 折叠失败不影响会话结果 */ }
    }
    return result
  }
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
      thinkingEffort,
      ...(Number.isFinite(Number(temperature)) ? { temperature: Number(temperature) } : {}),
      ...(str(model).trim() ? { model: str(model).trim() } : {})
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
          return finish({
            ok: false, content: '', trace, turns: turn, toolCalls: [], usedTools: [...usedNames], ...stats(),
            note: 'agent 连续两轮返回空内容（可能陷入长时间思考或空转），已中止'
          })
        }
        continue
      }
      emptyTurns = 0
      // 蓝图的「写手是 Agent」不是口头声明：交卷前检查它是否真用工具取了上下文/自检。
      const missing = (ensureTools || []).find((rule) => {
        // OS-320c：指定工具集合——用过集合里任意一个就算满足（旧 tool/any 分支语义逐字不变）。
        if (rule.anyOf) {
          const names = Array.isArray(rule.anyOf) ? rule.anyOf : []
          if (names.some((name) => usedNames.has(name))) return false
          return !asked.has(rule.key || 'anyOf:' + names.join('|'))
        }
        if (rule.tool && usedNames.has(rule.tool)) return false
        if (rule.any && usedNames.size > 0) return false
        return !asked.has(rule.key || rule.tool || 'any:' + String(rule.any))
      })
      if (missing && nudged < 3) {
        const key = missing.key || missing.tool
          || (missing.anyOf ? 'anyOf:' + (Array.isArray(missing.anyOf) ? missing.anyOf.join('|') : String(missing.anyOf)) : 'any:' + String(missing.any))
        asked.add(key)
        nudged += 1
        history.push({ role: 'assistant', content })
        history.push({ role: 'user', content: missing.nudge })
        trace.push({ stageId, turn, kind: 'nudge', note: missing.nudge.slice(0, 120) })
        continue
      }
      history.push({ role: 'assistant', content })
      final = content
      return finish({ ok: true, content, trace, turns: turn, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats() })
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
      toolArgsById.set(call.id, preview(call.args, 80))
      const capped = truncateToolResult(resultText, toolResultLimit)
      history.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: capped.text
      })
      trace.push({
        stageId,
        turn,
        kind: 'tool_result',
        tool: call.name,
        repeated,
        argsPreview: preview(call.args, 160),
        resultChars: resultText.length,
        ...(capped.truncated ? { truncated: true } : {}),
        resultPreview: preview(capped.text, 220)
      })
    }
    if (freshCalls === 0) {
      stalledTurns += 1
      if (stalledTurns >= 2) {
        return finish({
          ok: false, content: '', trace, turns: turn, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats(),
          note: 'agent 连续两轮只重复相同工具调用（没有进展），已中止'
        })
      }
      history.push({ role: 'user', content: '你重复调用了同样的工具，结果没有变化。不要再调用同一工具；请基于已有结果直接写出或交回你的结果。' })
      trace.push({ stageId, turn, kind: 'stalled', note: '本轮只有重复工具调用，已提醒停止空转' })
    } else {
      stalledTurns = 0
    }
  }
  return finish({ ok: false, content: final, trace, turns: maxTurns, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], ...stats(), note: 'agent 超过最大轮数仍未交卷' })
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
 * OS-328 追加第四类——句式（只观察，点名原句，不设文学硬闸）：
 *   4) 无主语短句（句首直接上谓语）、非人主语＋动作动词（拟人化的「独立动词」）、短句拼接（一串碎小句）。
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
  // OS-340：角色称谓（首席/执事/长老…）也算已交代的称呼——「首席…他」不是悬空代词
  const ROLE_WORDS = ['首席', '执事', '长老', '宗主', '掌门', '师父', '师兄', '师姐', '师弟', '师妹', '掌柜', '老板', '先生', '太太', '小姐', '少爷', '大人', '殿下', '陛下', '弟子']
  const labelAnchors = [...anchors, ...ROLE_WORDS.filter((word) => context.includes(word))]
  const firstPronoun = pronouns.map((p) => body.indexOf(p)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
  if (firstPronoun !== undefined) {
    const anchorAt = labelAnchors.map((name) => context.indexOf(name)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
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
  if (paras.length >= 6 && tiny / paras.length > 0.22) {
    warnings.push({
      code: 'fragments',
      message: `碎段过多：${paras.length} 段里有 ${tiny} 段不超过 10 字（${Math.round((tiny / paras.length) * 100)}%）。一句一段把节奏切碎了；一段至少承载一个完整动作或信息单元（网文常态一段 1–2 句），≤10 字的独立短段只留在真要停顿的那一下，不连续用短句各占一段。`
    })
  }
  const hasDouble = /[“”]/u.test(body)
  const hasCorner = /[「」]/u.test(body)
  if (hasDouble && hasCorner) {
    warnings.push({ code: 'quotes', message: '引号混用：同一节里同时出现 “ ” 与 「 」；全篇统一一种。' })
  }
  // OS-328：句式读数——三类硬伤点名原句（只作观察：不判通过/不通过，改哪句归写手与主编）。
  const sentence = sentenceProbe(body)
  const quoteSamples = (rows, max = 3) => rows.slice(0, max)
    .map((row) => '「' + str(row.text).replace(/\s+/gu, '').slice(0, 26) + '」').join('')
  if (sentence.counts.subjectless >= 2) {
    warnings.push({
      code: 'subjectless',
      message: `无主语短句 ${sentence.counts.subjectless} 处（句首直接上谓语、省掉了主谓）：${quoteSamples(sentence.subjectless)}——叙述句先交代「谁」在做；补回主语，或并进前一句，别让一句只剩谓语。`
    })
  }
  if (sentence.counts.abstractAgent >= 1) {
    warnings.push({
      code: 'abstractAgent',
      message: `非人主语＋动作动词 ${sentence.counts.abstractAgent} 处（抽象名词/身体部位/器物自己做出人的动作）：${sentence.abstractAgent.slice(0, 3).map((row) => '「' + str(row.text).replace(/\s+/gu, '').slice(0, 24) + '」（' + row.subject + '＋' + row.verb + '）').join('')}——把动作还给具体的人（谁在看/谁在停/谁把签筒递过去），器物只做客语或写成可见的状态。`
    })
  }
  if (sentence.counts.chopChain >= 1) {
    warnings.push({
      code: 'chopChain',
      message: `短句拼接 ${sentence.counts.chopChain} 处（一串碎句连着往下砸）：${sentence.chopChain.slice(0, 3).map((row) => '「' + str(row.text).replace(/\s+/gu, '').slice(0, 30) + '」' + (row.clauses ? `（${row.clauses} 个碎句）` : `（${row.sentences} 个短句）`)).join('')}——并成一句完整的话，给动作一个主语和落点。`
    })
  }
  // OS-344：叙述视角与主语（只观察）——代词起段、状态句顶在句首、多人段代词歧义。
  const naming = namingProbe(body, { cast: anchors })
  if (naming.pronounOpen.count >= 2) {
    warnings.push({
      code: 'pronounOpen',
      message: `以「他/她」起段 ${naming.pronounOpen.count} 处（${naming.pronounOpen.samples.slice(0, 3).map((x) => '「' + x.text.slice(0, 16) + '」').join('')}）——三人称里换人、转场或另起一段时，第一句用「姓名＋动作」重锚（「谢肃解下剑鞘」不写「他把剑鞘解下」）；同一人连续动作再用人称代词。`
    })
  }
  if (naming.frontedState.count >= 1) {
    warnings.push({
      code: 'frontedState',
      message: `状态句顶在句首 ${naming.frontedState.count} 处（${naming.frontedState.samples.slice(0, 3).map((x) => '「' + x.text.slice(0, 22) + '」').join('')}）——静态帧顶了主语位；把人物提到主语位、先写他做了什么（「剑在手里，他抬右手」→「谢肃右手微抬，握紧剑柄」），再落物象。`
    })
  }
  if (naming.ambiguous.count >= 1) {
    warnings.push({
      code: 'pronounAmbiguous',
      message: `一段里出现两个以上人物名后又有代词 ${naming.ambiguous.count} 处（${naming.ambiguous.samples.slice(0, 2).map((x) => '「' + x.text.slice(0, 22) + '」').join('')}）——读者会停一下辨「他/她」指谁；改用姓名或把两人分到不同段。`
    })
  }
  // OS-345：否定动作（用否定句代替了行为）——只作观察，提示改侧写。
  const negativeAction = negativeActionProbe(body)
  if (negativeAction.count >= 2) {
    warnings.push({
      code: 'negativeAction',
      message: `用否定代替行为 ${negativeAction.count} 处（${negativeAction.hits.slice(0, 3).map((x) => '「' + x.text.slice(0, 18) + '」').join('')}）——写他做了什么：眼神在哪停了一下又挪开、手指怎么收紧、话怎么咽回去；否定只留给事实与能力层面（没有药了、他不是掌门）。`
    })
  }
  return { ok: warnings.length === 0, warnings, sentence, naming, negativeAction }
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
  params = null,
  explore = null,
  editor = null,
  writer = null,
  check = null,
  metrics = null,
  process = null,
  persona = null,
  knowledge = null,
  studyNotes = null,
  toolBelonging = null
} = {}) {
  const lines = []
  lines.push(`# 透明交付 · ${title || bookId || '正文'}`)
  lines.push('')
  lines.push('> 生成：workflow 运行时（OS-308 返工）。伴随正文交付：主编怎么想、写手实际收到什么指令与工具、每次落笔的段落长度。')
  lines.push('')
  // OS-329：透明件改版——主文只留「剧情灵感大纲」（一屏能读完）与「逐拍细单」（剧情细节）；
  // 人格、查书、笔记、工具归属与执行轨迹收进附录 A，不再让每样工具都在主文露一次脸。
  const appendixExtra = []
  lines.push('## 一、剧情灵感大纲')
  lines.push('')
  if (params && typeof params === 'object') {
    const p = { ...WORKFLOW_PARAM_DEFAULTS, ...params }
    const person = PERSON_LABELS[p.person] || String(p.person || '—')
    const idx = INDEX_KEYS.map((key) => {
      const d = describeParamIndex(key, p[key])
      return d ? `${d.label} ${d.value}` : ''
    }).filter(Boolean).join('｜')
    lines.push(`> 作者参数（起点定死）：${person}｜${idx}。温度由运行时内部换算，不面向作者；逐节温度见附录 A。`)
    lines.push('')
  }
  const topicObj = rhythm && rhythm.topic && typeof rhythm.topic === 'object' ? rhythm.topic : null
  if (topicObj && Object.keys(topicObj).length) {
    lines.push('### 题目与切口')
    lines.push(`- **题名**：${topicObj.title || '—'}`)
    lines.push(`- **切口**：${topicObj.angle || '—'}`)
    lines.push(`- **此刻**：${topicObj.whyNow || '—'}`)
    lines.push(`- **读者**：${topicObj.reader || '—'}｜**承诺**：${topicObj.promise || '—'}`)
    const setting = topicObj.setting && typeof topicObj.setting === 'object' ? topicObj.setting : null
    if (setting && (str(setting.place).trim() || str(setting.year).trim() || str(setting.era).trim())) {
      lines.push(`- **背景锚**：地点 ${setting.place || '—'}｜年头 ${setting.year || '—'}｜世道 ${setting.era || '—'}`)
    }
    lines.push('')
  }
  // OS-331：新概念首现清单——主编决定每个陌生概念在哪一拍、用什么手法让读者当场建立第一印象。
  const concepts = Array.isArray(rhythm?.concepts) ? rhythm.concepts : []
  const conceptRows = concepts.filter((row) => row && str(row.term).trim())
  if (conceptRows.length) {
    lines.push('### 新概念首现（讲法清单）')
    lines.push('')
    for (const row of conceptRows.slice(0, 10)) {
      lines.push(`- **${str(row.term).trim()}**｜拍 ${row.beat || '—'}｜${str(row.impression || '—').replace(/\n/g, ' ')}｜手法：${str(row.method || '—')}`)
    }
    lines.push('')
  }
  // OS-329：作者参与了分岔（交互式）——把作者选定的灵感与亲手补的细节写在最前。
  const userPick = explore && explore.user && typeof explore.user === 'object' ? explore.user : null
  if (userPick && (str(userPick.direction).trim() || str(userPick.notes).trim())) {
    lines.push('### 作者参与分岔（交互式）')
    if (str(userPick.label).trim()) lines.push(`- **作者选定**：${str(userPick.label).trim()}`)
    if (str(userPick.direction).trim()) lines.push(`> ${str(userPick.direction).trim()}`)
    if (str(userPick.notes).trim()) lines.push(`- **作者补充的细节**：${str(userPick.notes).trim()}`)
    lines.push('')
  }
  if (str(explore?.seed).trim()) {
    lines.push('### 种子（题目里最扎我的一下）')
    lines.push('')
    lines.push(`> ${str(explore.seed).trim()}`)
    lines.push('')
  }
  // OS-329：先摆开的走向（每条：是什么／最亮的一下／思考链）与收束（选了哪条、吸了哪几点、最接近的没走哪条）。
  const exploreRows = Array.isArray(explore?.candidates) ? explore.candidates.filter((row) => row && typeof row === 'object') : []
  if (exploreRows.length) {
    const pick = explore.pick && typeof explore.pick === 'object' ? explore.pick : {}
    const chosen = str(pick.chosen).trim()
    lines.push('### 先摆开，再选（分岔）')
    lines.push('')
    lines.push('> 每条走向只写：是什么、最亮的一下、思考链；不写风险、不逐条写落选理由。摆完再收束成一条。')
    lines.push('')
    exploreRows.forEach((row, index) => {
      const id = str(row.id).trim() || String.fromCharCode(65 + index)
      const move = str(row.move).trim()
      const selected = chosen && id === chosen
      const sourceMark = str(row.source).trim() === 'user' ? '（作者选定）' : ''
      lines.push(`**${id}${move ? '｜' + move : ''}${selected ? '（选中）' : ''}${sourceMark}**`)
      lines.push('')
      const spark = str(row.spark).trim()
      const take = str(row.take).trim()
      const chain = str(row.chain).trim()
      const risk = str(row.risk).trim()
      if (spark) lines.push(`- **最亮的一下**：${spark}`)
      if (take) lines.push(`- **走向**：${take}`)
      if (chain) {
        lines.push('- **思考链**：')
        for (const rowText of chain.split(/\n+/u).map((s) => s.trim()).filter(Boolean)) lines.push(`  > ${rowText}`)
      }
      if (risk) lines.push(`- **最容易塌**：${risk}`)
      lines.push('')
    })
    lines.push('### 收束（选了哪条、吸了哪几点）')
    lines.push('')
    if (str(pick.why).trim()) lines.push(`- **为什么选 ${chosen || '它'}**：${str(pick.why).trim()}`)
    const merged = (Array.isArray(pick.merged) ? pick.merged : [])
      .filter((row) => row && typeof row === 'object' && str(row.what).trim())
      .map((row) => `${str(row.from).trim() ? str(row.from).trim() + ' 的 ' : ''}${str(row.what).trim()}`)
    if (merged.length) lines.push(`- **从别的走向吸进来的亮点**：${merged.join(' ｜ ')}`)
    const nearMap = new Map()
    for (const row of Array.isArray(pick.nearMiss) ? pick.nearMiss : []) {
      if (row && typeof row === 'object' && str(row.id).trim() && str(row.why).trim()) nearMap.set(str(row.id).trim(), str(row.why).trim())
    }
    // 旧记录兼容（OS-327 的 dropped）
    for (const row of Array.isArray(pick.dropped) ? pick.dropped : []) {
      if (row && typeof row === 'object' && str(row.id).trim() && str(row.why).trim() && !nearMap.has(str(row.id).trim())) nearMap.set(str(row.id).trim(), str(row.why).trim())
    }
    const nearLines = [...nearMap.entries()].map(([id, why]) => `${id}：${why}`)
    if (nearLines.length) lines.push(`- **没走它**：${nearLines.join(' ｜ ')}`)
    lines.push('')
  }
  // 立意 intent（从主编单或人格摘要取）：放进大纲，让人一屏知道这一篇真正想说什么。
  const intentObj = (rhythm && rhythm.intent && typeof rhythm.intent === 'object') ? rhythm.intent
    : (persona && persona.intent && typeof persona.intent === 'object' ? persona.intent : null)
  if (intentObj && (str(intentObj.why).trim() || str(intentObj.thesis).trim() || (Array.isArray(intentObj.cuts) && intentObj.cuts.length))) {
    lines.push('### 这一篇真正想说的')
    lines.push('')
    if (str(intentObj.thesis).trim()) lines.push(`- **我真正想说的是（thesis）**：${String(intentObj.thesis).replace(/\n/g, ' ')}`)
    if (str(intentObj.why).trim()) {
      lines.push('- **我为什么想讲这件事（why）**：')
      for (const row of String(intentObj.why).split(/\n+/u).map((s) => s.trim()).filter(Boolean)) lines.push(`  > ${row}`)
    }
    if (Array.isArray(intentObj.cuts) && intentObj.cuts.length) {
      lines.push(`- **这一次的取舍（cuts）**：${intentObj.cuts.map((cut) => String(cut || '').replace(/\n/g, ' ').trim()).filter(Boolean).join(' ／ ')}`)
    }
    lines.push('')
  }
  // 关键落笔：只列主编真正放了可选手法（场面/心里/背景锚/亮相/铺垫）的拍——时机判断的结果，先看这几拍。
  const keyBeats = (Array.isArray(rhythm?.beats) ? rhythm.beats : [])
    .filter((beat) => beat && ['stage', 'inner', 'anchor', 'appearance', 'bridge'].some((key) => str(beat[key]).trim()))
  if (keyBeats.length) {
    lines.push('### 关键落笔（先看这几拍）')
    lines.push('')
    for (const beat of keyBeats.slice(0, 8)) {
      const bits = []
      if (str(beat.anchor).trim()) bits.push(`背景锚：${String(beat.anchor).replace(/\n/g, ' ').trim()}`)
      if (str(beat.appearance).trim()) bits.push(`人物亮相：${String(beat.appearance).replace(/\n/g, ' ').trim()}`)
      if (str(beat.bridge).trim()) bits.push(`铺垫衔接：${String(beat.bridge).replace(/\n/g, ' ').trim()}`)
      if (str(beat.stage).trim()) bits.push(`场面：${String(beat.stage).replace(/\n/g, ' ').trim()}`)
      if (str(beat.inner).trim()) bits.push(`心里：${String(beat.inner).replace(/\n/g, ' ').trim()}`)
      lines.push(`- **拍 ${beat.i} · ${beat.treatment || '—'}**：${bits.join('　｜　')}`)
    }
    lines.push('')
  }
  // ── 附录素材（人格／查书／笔记／工具归属）：只列真用上的，全部挪到附录 A ──────────────
  if (persona && (persona.available || persona.intent || persona.note || persona.analysis)) {
    appendixExtra.push('### 作家人格（她是谁、怎么想）')
    const who = persona.name ? `${persona.name}${persona.realName ? `（${persona.realName}）` : ''}` : (persona.id || '—')
    const cards = []
    if (persona.available) {
      cards.push('核心卡已进主编 system')
      if (persona.habitCard) cards.push('习惯卡已进主编与写手')
      cards.push(persona.voiceCard ? '声音卡已交写手' : '声音卡未加载')
    }
    appendixExtra.push(`- **作家**：${who}${cards.length ? ' · ' + cards.join(' · ') : ''}`)
    if (persona.habits) {
      const habitLines = String(persona.habits).split(/\n+/u).map((line) => line.trim()).filter(Boolean)
      const groups = habitLines.filter((line) => !line.startsWith('-')).length
      appendixExtra.push(`- **她的习惯（常驻习惯卡）**：${groups} 组 · ${habitLines.filter((line) => line.startsWith('-')).length} 条，全文见 \`personas/${persona.id || 'xiaoman'}/persona.json\`（本包不重印）`)
    }
    // OS-329：她怎么看这篇（只在她真用上人格工具、真改了写法时记一两句）；旧记录兼容四格 analysis。
    const note = str(persona.note).trim()
    if (note) appendixExtra.push(`- **她怎么看这篇（只记她改掉的写法）**：${note.replace(/\n/g, ' ')}`)
    const analysis = persona.analysis && typeof persona.analysis === 'object' ? persona.analysis : null
    if (analysis && !note) {
      appendixExtra.push('- **她怎么看这篇（人格分析）**：')
      for (const [label, value] of [
        ['立场与判断', analysis.stance],
        ['品味依据', analysis.taste],
        ['她会绕开的写法', analysis.refuse],
        ['为什么是她想讲的', analysis.why]
      ]) {
        const body = String(value ?? '').replace(/\n/g, ' ').trim()
        if (body) appendixExtra.push(`  - ${label}：${body}`)
      }
    }
    const calls = Array.isArray(persona.calls) ? persona.calls : []
    const recallBits = []
    for (const call of calls) {
      if (!call || !call.tool) continue
      const by = call.by === 'writer' ? '写手·' : ''
      if (call.tool === 'recall_persona') {
        const query = `"${call.query || ''}"${call.kind ? ' [' + call.kind + ']' : ''}`
        recallBits.push(`${by}想起(${query}) → ${(call.ids || []).join('、') || '没想起来'}`)
      } else if (call.tool === 'read_memory') {
        recallBits.push(`${by}翻(${call.id || ''})`)
      } else if (call.tool === 'persona_stance') {
        recallBits.push(`${by}问自己("${String(call.question || '').slice(0, 40)}") → ${(call.lens || []).join('、') || '没想起哪条立场'}`)
      } else if (call.tool === 'read_persona') {
        recallBits.push(`${by}展开(${call.section || ''})`)
      }
    }
    appendixExtra.push(`- **她怎么想的**：${recallBits.length ? recallBits.join(' ｜ ') : '（这次没有翻记忆，按核心卡、声音卡与习惯卡判断）'}`)
    appendixExtra.push('')
  }
  // OS-318：她翻过什么书（主编查的知识库出处与要点）。
  if (knowledge && ((knowledge.calls && knowledge.calls.length) || (knowledge.notes && knowledge.notes.length))) {
    appendixExtra.push('### 她翻过什么书（知识库：主编查好书交给写手）')
    const calls = Array.isArray(knowledge.calls) ? knowledge.calls : []
    if (calls.length) {
      const bits = calls.map((call) => {
        if (!call || !call.tool) return ''
        if (call.tool === 'recall_knowledge') return `翻书架("${String(call.query || '').slice(0, 40)}") → ${(call.ids || []).join('、') || '没翻到'}`
        if (call.tool === 'read_knowledge') return `读《${call.title || call.documentRef || ''}》`
        return ''
      }).filter(Boolean)
      appendixExtra.push(`- **查的过程**：${bits.join(' ｜ ')}`)
    }
    const notes = Array.isArray(knowledge.notes) ? knowledge.notes : []
    if (notes.length) {
      appendixExtra.push('- **写进主编单的出处与要点（写手照此写）**：')
      for (const noteRow of notes) {
        appendixExtra.push(`  - ${noteRow.title || noteRow.documentRef}（${noteRow.libraryId} › ${noteRow.documentRef}${noteRow.revision ? ' · rev ' + noteRow.revision : ''}）`)
        for (const point of noteRow.points || []) appendixExtra.push(`    > ${String(point).replace(/\n/g, ' ')}`)
      }
    }
    appendixExtra.push('')
  }
  // OS-319c：她写过什么笔记。
  if (Array.isArray(studyNotes) && studyNotes.length) {
    appendixExtra.push('### 她写过什么笔记')
    for (const noteRow of studyNotes) {
      if (!noteRow || !str(noteRow.title).trim()) continue
      const from = Array.isArray(noteRow.from) ? noteRow.from.map((item) => str(item)).filter(Boolean).join('、') : ''
      appendixExtra.push(`- **${String(noteRow.title).replace(/\n/g, ' ')}**（${str(noteRow.kind || 'note')}｜${str(noteRow.id || '')}｜rev ${noteRow.revision ?? '—'}）：${str(noteRow.file || '')}${from ? '；来自 ' + from : ''}`)
      if (Array.isArray(noteRow.tags) && noteRow.tags.length) appendixExtra.push(`  > 要点：${noteRow.tags.map((tag) => str(tag)).join('、')}`)
    }
    appendixExtra.push('')
  }
  // OS-319b：工具归属翻译如实呈现。
  if (toolBelonging && ((Array.isArray(toolBelonging.editor) && toolBelonging.editor.length) || (Array.isArray(toolBelonging.writer) && toolBelonging.writer.length))) {
    appendixExtra.push('### 工具归属（人格声明 ∩ 宿主可用）')
    for (const role of ['editor', 'writer']) {
      const items = Array.isArray(toolBelonging[role]) ? toolBelonging[role] : []
      for (const message of items) {
        const line = typeof message === 'string' ? message : str(message?.message ?? '')
        if (line) appendixExtra.push(`- ${role === 'editor' ? '主编' : '写手'}：${line.replace(/\n/g, ' ')}`)
      }
    }
    appendixExtra.push('')
  }
  lines.push('## 二、逐拍细单（剧情细节）')
  lines.push('')
  if (rhythm) {
    lines.push('### 全篇定调')
    lines.push(`- **arc（节奏弧线）**：${rhythm.arc || '—'}`)
    lines.push(`- **voice（叙述基调）**：${rhythm.voice || '—'}`)
    if (rhythm.consistency) {
      const c = rhythm.consistency
      const fixed = Array.isArray(c.applied) && c.applied.length
        ? '：' + c.applied.map((fix) => `拍${fix.i}·${fix.field}${fix.why ? '（' + String(fix.why).replace(/\n/g, ' ') + '）' : ''}`).join('；')
        : ''
      lines.push(`- **全篇一致性校对（OS-315，分发改稿合并后由主编复核）**：${c.checked ? `已校对，改 ${c.applied?.length || 0} 处${fixed}` : `未完成（${String(c.error || '未返回可解析结果').replace(/\n/g, ' ')}）`}`)
    }
    lines.push('')
    // OS-316：谋篇单（先谋篇后落拍）——占比/情绪/转场/收束翻篇/留白，透明包直接展示，便于对照正文。
    if (rhythm.plan && typeof rhythm.plan === 'object') {
      const plan = rhythm.plan
      lines.push('### 谋篇单（先谋后落：占比·情绪·转场·收束翻篇·留白）')
      lines.push('')
      if (plan.shape) lines.push(`- **节奏骨架（shape）**：${String(plan.shape).replace(/\n/g, ' ')}`)
      // OS-321：编排层——把拍装成节的决策，放在逐拍主编单之前，先看分节再看落拍。
      if (Array.isArray(plan.parts) && plan.parts.length) {
        lines.push('')
        lines.push('**分节编排（拍怎么装成节）**：')
        lines.push('')
        lines.push('| 节 | 拍 | 这一节干什么 | 情绪怎么走 | 交给下一节什么 |')
        lines.push('|---|---|---|---|---|')
        plan.parts.forEach((row, index) => {
          const cell = (v) => String(v || '').replace(/\|/g, '/').replace(/\n/g, ' ')
          lines.push(`| ${cell(row.part ?? index + 1)} | ${cell(row.from)}–${cell(row.to)} | ${cell(row.function)} | ${cell(row.turn)} | ${cell(row.handoff)} |`)
        })
      }
      if (Array.isArray(plan.beats) && plan.beats.length) {
        lines.push('')
        lines.push('| 拍 | 占比 | 情绪 | 转场效果 | 收束与翻篇 | 留白落点 |')
        lines.push('|---|---|---|---|---|---|')
        for (const row of plan.beats) {
          const cell = (v) => String(v || '').replace(/\|/g, '/').replace(/\n/g, ' ')
          lines.push(`| ${row.i} | ${cell(row.share)} | ${cell(row.mood)} | ${cell(row.transition)} | ${cell(row.close)} | ${cell(row.blank)} |`)
        }
      }
      if (plan.exit) lines.push('', `- **退场与收束（exit）**：${String(plan.exit).replace(/\n/g, ' ')}`)
      lines.push('')
    }
    lines.push('### 逐拍主编单（为什么这样设计）')
    lines.push('')
    const beats = Array.isArray(rhythm.beats) ? rhythm.beats : []
    const parts = rhythm.plan && Array.isArray(rhythm.plan.parts) ? rhythm.plan.parts : []
    // OS-324：6 拍×5 列大表横向读太重——有分节编排时按节分组、每拍一小段，跟「分节编排」对齐；
    // 没有 parts（旧定义/旧 record/测试桩）保留原表格，兼容不丢。
    if (parts.length) {
      parts.forEach((part, index) => {
        const lo = Number(part.from)
        const hi = Number(part.to)
        const inPart = beats.filter((beat) => {
          const i = Number(beat.i)
          return Number.isFinite(i) && i >= lo && i <= hi
        })
        lines.push(`**第 ${part.part ?? index + 1} 节（拍 ${lo}–${hi}）**：${String(part.function || '').replace(/\n/g, ' ')}`)
        lines.push('')
        lines.push(`> 情绪：${String(part.turn || '—').replace(/\n/g, ' ')}　｜　交给下一节：${String(part.handoff || '—').replace(/\n/g, ' ')}`)
        lines.push('')
        for (const beat of inPart) {
          const one = (v) => String(v || '—').replace(/\n/g, ' ').trim()
          lines.push(`- **拍 ${beat.i} · ${one(beat.treatment)}**`)
          lines.push(`  - 塑造意义：${one(beat.purpose)}`)
          lines.push(`  - 写法指令：${one(beat.note)}`)
          lines.push(`  - 上下文配合：${one(beat.context)}`)
          lines.push(`  - 情绪落点：${one(beat.feel)}`)
          if (str(beat.anchor).trim()) lines.push(`  - 背景锚：${one(beat.anchor)}`)
          if (str(beat.appearance).trim()) lines.push(`  - 人物亮相：${one(beat.appearance)}`)
          if (str(beat.bridge).trim()) lines.push(`  - 铺垫衔接：${one(beat.bridge)}`)
          if (str(beat.stage).trim()) lines.push(`  - 场面：${one(beat.stage)}`)
          if (str(beat.inner).trim()) lines.push(`  - 心里：${one(beat.inner)}`)
        }
        lines.push('')
      })
      const orphan = beats.filter((beat) => !parts.some((p) => Number(beat.i) >= Number(p.from) && Number(beat.i) <= Number(p.to)))
      if (orphan.length) {
        lines.push('**未归节的拍**：')
        lines.push('')
        for (const beat of orphan) {
          const one = (v) => String(v || '—').replace(/\n/g, ' ').trim()
          lines.push(`- **拍 ${beat.i} · ${one(beat.treatment)}**：${one(beat.purpose)}｜${one(beat.note)}｜${one(beat.context)}｜${one(beat.feel)}${str(beat.anchor).trim() ? '｜背景锚：' + one(beat.anchor) : ''}${str(beat.appearance).trim() ? '｜人物亮相：' + one(beat.appearance) : ''}${str(beat.bridge).trim() ? '｜铺垫衔接：' + one(beat.bridge) : ''}${str(beat.stage).trim() ? '｜场面：' + one(beat.stage) : ''}${str(beat.inner).trim() ? '｜心里：' + one(beat.inner) : ''}`)
        }
        lines.push('')
      }
    } else {
      lines.push('| 拍 | treatment | feel（情绪落点） | purpose（塑造意义） | note（写法指令） | context（上下文配合） |')
      lines.push('|---|---|---|---|---|---|')
      for (const beat of beats) {
        const cell = (v) => String(v || '').replace(/\|/g, '/').replace(/\n/g, ' ')
        lines.push(`| ${beat.i} | ${cell(beat.treatment)} | ${cell(beat.feel)} | ${cell(beat.purpose)} | ${cell(beat.note)} | ${cell(beat.context)} |`)
      }
      for (const beat of beats) {
        if (!['stage', 'inner', 'anchor', 'appearance', 'bridge'].some((key) => str(beat[key]).trim())) continue
        lines.push('', `- **拍 ${beat.i}**${['anchor', 'appearance', 'bridge', 'stage', 'inner'].map((key) => str(beat[key]).trim() ? `　${{ anchor: '背景锚', appearance: '人物亮相', bridge: '铺垫衔接', stage: '场面', inner: '心里' }[key]}：${String(beat[key]).replace(/\n/g, ' ').trim()}` : '').join('')}`)
      }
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
  lines.push('## 三、成品正文')
  lines.push('')
  lines.push('```markdown')
  lines.push(str(text).trim())
  lines.push('```')
  lines.push('')
  if (metrics) {
    lines.push(`读数：汉字 ${metrics.cjk ?? '—'}／段 ${metrics.paras ?? '—'}／节 ${metrics.sections ?? '—'}；check：${check ? (check.ok ? '通过' : '未通过') : '—'}${check?.content ? `（coverage=${check.content.coverage}，usedRatio=${check.content.readings?.usedRatio ?? '—'}）` : ''}`)
    lines.push('')
  }
  lines.push('## 附录 A · 作家人格、查书、笔记与执行轨迹')
  lines.push('')
  for (const line of appendixExtra) lines.push(line)
  // OS-323：主编会话轨迹从谋意节挪来——它回答「系统怎么跑的」，不回答「她为什么想讲」。
  if (editor) {
    lines.push(`主编会话：**持久单会话**（跨 ${editor.stageCount || 0} 段，${editor.turns ?? 0} 轮模型调用，工具调用 ${editor.toolCalls ?? 0} 次）。上下文天然带着自己之前产出的定调，不是每段重灌一份上游 JSON。`)
    lines.push('')
    lines.push('实际收到的系统上下文：')
    lines.push(`- 作者输入＋文学需求（${literary ? '有' : '无'}）`)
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
  if (writer) {
    lines.push(`写手是主编派出的 subagent：每节一个独立会话（共 ${writer.sectionCount || 0} 节），共 ${writer.totalTurns ?? 0} 轮模型调用、${writer.totalToolCalls ?? 0} 次工具调用。被允许调用的工具：${(writer.toolManifest || []).join('、') || '无'}。${writer.routedSkills?.length ? `按体裁/阶段路由的可读技法：${writer.routedSkills.join('、')}。` : ''}`)
    lines.push('')
    // OS-321：透明件先看思考，不再重印 9000 字技能全文。
    // 只留写手人设本体（工作方法/必过项/工具——实际约束），其余技能按标题列清单；
    // 全文仍在 record.transparency.writer.systemPrompt，需要时按那里查，不丢信息。
    const writerSystem = str(writer.systemPrompt || '')
    const workAt = writerSystem.indexOf('【工作方式（必须照做）】')
    const intro = workAt > 0 ? writerSystem.slice(0, writerSystem.indexOf('【写手人设与技能】') > 0 && writerSystem.indexOf('【写手人设与技能】') < workAt ? writerSystem.indexOf('【写手人设与技能】') : workAt) : ''
    const work = workAt > 0 ? writerSystem.slice(workAt) : ''
    const core = (intro + (work ? '\n\n' + work : '')).trim() || writerSystem.slice(0, 3000)
    const skillTitles = [...writerSystem.matchAll(/^# (.+)$/gm)].map((m) => m[1]).filter((s) => s && !s.startsWith('写手 Agent'))
    lines.push(`写手系统人设（实际约束，${core.length}/${writerSystem.length} 字）：`)
    lines.push('')
    lines.push('```text')
    lines.push(core.trim())
    lines.push('```')
    lines.push('')
    if (skillTitles.length) lines.push(`随挂技能（全文见 record.transparency.writer.systemPrompt，本包不重印）：${skillTitles.join('、')}。`)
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
      lines.push(`本节目击：${section.turns ?? '—'} 轮，工具调用 ${section.toolCalls?.length || 0} 次${section.checks ? `，自检 ${section.checks} 次` : ''}；落笔 ${section.stats?.chars ?? '—'} 字／${section.stats?.paras?.length ?? 0} 段，平均段长 ${section.stats?.avgPara ?? '—'} 字，各段字数：${(section.stats?.paras || []).join(', ') || '—'}${typeof section.temperature === 'number' ? `；本节温度 ${section.temperature}` : ''}。`)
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
          ? '可读性 lint（终稿）：通过（人物先交代再代词／无碎段／引号统一／句式无点名）。'
          : '可读性 lint（终稿）：**未通过**——' + (section.lint.warnings || []).map((w) => w.message).join('；'))
      }
      if (section.repeat) {
        const rp = section.repeat
        const cross = rp.crossSection?.length
          ? `跨节重复 ${rp.crossSection.length} 处（${rp.crossSection.slice(0, 3).map((row) => '「' + row.text + '」').join('；')}）`
          : '跨节重复 0 处'
        const inside = rp.inSection?.length
          ? `节内复读 ${rp.inSection.length} 处（${rp.inSection.slice(0, 3).map((row) => '「' + row.text + '」').join('；')}）`
          : '节内复读 0 处'
        const hot = rp.hotBigrams?.length
          ? `；高频二字词 ${rp.hotBigrams.slice(0, 5).map((row) => row.word + '×' + row.count).join('、')}`
          : ''
        lines.push(`重复检查（终稿，OS-315 只观察）：${cross}；${inside}${hot}。`)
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
    lines.push('## 附录 B · 流程遵循度审计（摘要）')
    lines.push('')
    // OS-323：完整 JSON 是回归门与审计读的，人只要结论——摘要留三行，全文在 record.process。
    const d = process.director || {}
    const w = process.writer || {}
    const findings = Array.isArray(process.findings) ? process.findings : []
    lines.push(`- **结论**：${process.ok ? '通过' : '有问题'}（judgment: ${String(process.judgment || '—')}）`)
    lines.push(`- **主编维度**：beats ${d.beats ?? '—'}／${d.orderBeats ?? '—'} · 字段 ${d.fields ? Object.values(d.fields).filter((v) => v === 1).length + '/' + Object.keys(d.fields).length : '—'} · rubric ${d.rubric?.count ?? '—'} 条 · motifs ${d.motifs?.count ?? '—'} 个`)
    lines.push(`- **写手维度**：物证锚定 ${w.orderAnchored ?? '—'} · 计划兑现 ${w.planLanded ?? '—'} · 可疑金额 ${w.suspiciousAmounts ?? '—'} · 跨节/节内重复 ${w.repeat?.crossSection?.length ?? 0}/${w.repeat?.inSection?.length ?? 0}`)
    lines.push(`- **问题（findings）**：${findings.length ? findings.map((f) => String(f && (f.message || f.issue || f)).replace(/\n/g, ' ').slice(0, 160)).join('；') : '无'}`)
    lines.push('')
    lines.push('> 完整审计 JSON（含逐条 rubric 覆盖、motifs 读数、texture、agents 轨迹）见 `record.process`，本包不重印。')
    lines.push('')
  }
  return lines.join('\n')
}

/**
 * OS-334：分段探针（只观察）——段均句数、超 2 句的段、台词是否独立成段、一段是否多组台词。
 * 读数只进 check_draft 与改稿回执，不设阈值。
 */
export function segmentProbe(input) {
  const body = str(input).replace(/^\s*\d+、\s*/u, '').trim()
  const paras = body ? body.split(/\n+/u).map((p) => p.trim()).filter(Boolean) : []
  const sentCount = (p) => {
    const byPunct = (p.match(/[。！？!?]/gu) || []).length
    if (byPunct > 0) return byPunct
    return Math.max(1, p.split(/[。！？!?]+/u).filter((x) => x.trim()).length)
  }
  const counts = paras.map((p) => Math.max(1, sentCount(p)))
  const total = counts.reduce((a, b) => a + b, 0)
  const overTwo = []
  paras.forEach((p, idx) => { if (counts[idx] > 2) overTwo.push({ index: idx + 1, sentences: counts[idx], sample: p.replace(/\s+/gu, '').slice(0, 32) }) })
  const quotesOf = (p) => (p.match(/[“「『]/gu) || []).length
  const dialogue = paras.filter((p) => quotesOf(p) > 0)
  const dialogueInline = dialogue.filter((p) => !/^[“「『]/u.test(p)).map((p) => p.replace(/\s+/gu, '').slice(0, 32))
  const multiDialogue = dialogue.filter((p) => quotesOf(p) >= 2).map((p) => p.replace(/\s+/gu, '').slice(0, 32))
  return {
    paragraphs: paras.length,
    avgSentences: paras.length ? Math.round((total / paras.length) * 100) / 100 : 0,
    overTwo,
    dialogueParagraphs: dialogue.length,
    dialogueInline,
    multiDialogue
  }
}
