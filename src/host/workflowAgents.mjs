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

/**
 * 跑一轮持久 agent 会话（可多轮工具调用）。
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
  let usedNames = new Set()
  let nudged = 0
  let final = ''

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
      if (content.trim()) {
        history.push({ role: 'assistant', content })
        final = content
        return { ok: true, content, trace, turns: turn, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames] }
      }
    }
    if (!calls.length) continue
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
    for (const call of normalized) {
      const tool = toolMap.get(call.name)
      let output
      if (!tool) {
        output = { error: '未知工具：' + call.name }
      } else {
        try {
          output = await tool.run(call.args || {})
        } catch (error) {
          output = { error: String(error?.message || error).slice(0, 500) }
        }
      }
      const resultText = serializeToolResult(output)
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
        argsPreview: preview(call.args, 160),
        resultChars: resultText.length,
        resultPreview: preview(resultText, 220)
      })
    }
  }
  return { ok: false, content: final, trace, turns: maxTurns, toolCalls: trace.filter((t) => t.kind === 'tool_call').flatMap((t) => t.calls), usedTools: [...usedNames], note: 'agent 超过最大轮数仍未交卷' }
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
    lines.push('| 拍 | treatment | purpose（塑造意义） | note（写法指令） | context（上下文配合） |')
    lines.push('|---|---|---|---|---|')
    for (const beat of rhythm.beats || []) {
      const cell = (v) => String(v || '').replace(/\|/g, '/').replace(/\n/g, ' ')
      lines.push(`| ${beat.i} | ${cell(beat.treatment)} | ${cell(beat.purpose)} | ${cell(beat.note)} | ${cell(beat.context)} |`)
    }
    lines.push('')
  }
  lines.push('## 三、写手 Agent 实际收到的指令与工具')
  lines.push('')
  if (writer) {
    lines.push(`写手是主编派出的 subagent：每节一个独立会话（共 ${writer.sectionCount || 0} 节），共 ${writer.totalTurns ?? 0} 轮模型调用、${writer.totalToolCalls ?? 0} 次工具调用。被允许调用的工具：${(writer.toolManifest || []).join('、') || '无'}。`)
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
      if (section.lint) {
        lines.push(section.lint.ok
          ? '可读性 lint：通过（人物先交代再代词／无碎段／引号统一）。'
          : '可读性 lint：**未通过**——' + (section.lint.warnings || []).map((w) => w.message).join('；'))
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
