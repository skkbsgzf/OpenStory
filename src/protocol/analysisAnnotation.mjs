/**
 * 分析 annotation 归一化（OS-269，纯函数、零 I/O、零状态）。
 *
 * 为什么住在 `src/protocol/`：四个分析模块（文风 / OOC / 剧情 / 点评）的端点全在宿主
 * `src/api/handlers/system.mjs`，而 S2.1 不许宿主静态 import 模块内部；annotation 是
 * 「与任何工作台无关的格式形状转换」，按 `src/protocol/README.md` 的定义正落这里，
 * 宿主与前端都不必复制第二份。**本文件不许 import 任何 `node:` 模块，不许读写文件。**
 *
 * 唯一 annotation 形状：
 *   { id, module, severity, anchor:{para,quote,offset,stale?}, title, detail,
 *     suggestion, actions[], source, ...(剧情额外 kind:'proposal' + diff) }
 *
 * 稳定指纹：`module + 归一化 title + quote + para + 同段第 n 次`。
 * 绝不用数组序号——旧前端 `editor:agent:0` 里的 0 重跑就变，dismiss 必然失效。
 */

/** severity 词表：high 最重，info 最轻。 */
export const ANNOTATION_SEVERITIES = Object.freeze(['high', 'medium', 'low', 'info'])

/** source 词表：命中规则来源。旧实现把来源塞进 detail 文本，这里单独成字段。 */
export const ANNOTATION_SOURCES = Object.freeze(['habits', 'text.analyze', 'llm', 'agent', 'local'])

/** 每模块默认动作集。actions 只用这四个词：locate / dismiss / discuss / propose。 */
export const ANNOTATION_ACTIONS = Object.freeze(['locate', 'dismiss', 'discuss', 'propose'])

export const DEFAULT_ACTIONS = Object.freeze({
  style: Object.freeze(['locate', 'dismiss']),
  ooc: Object.freeze(['locate', 'dismiss', 'discuss']),
  editor: Object.freeze(['locate', 'dismiss', 'discuss']),
  plot: Object.freeze(['discuss', 'propose', 'dismiss'])
})

/** 快照：默认动作集的纯数据视图（测试与文档对照用，不参与判定）。 */
export const ACTIONS_OF_MODULE_SNAPSHOT = Object.freeze(Object.fromEntries(
  Object.entries(DEFAULT_ACTIONS).map(([key, value]) => [key, [...value]])
))

/** 指纹里用的模块名归一（未知模块原样保留，不猜）。 */
export function moduleOf(value) {
  const name = String(value ?? '').trim().toLowerCase()
  return name || 'unknown'
}

/** 标题归一：去空白、去「」引号、压全角/半角空白与标点间距——同义标题得到同一指纹。 */
export function normalizeTitle(value) {
  return String(value ?? '')
    .replace(/[「」『』“”"'`]/gu, '')
    .replace(/[\s\u3000]+/gu, '')
    .trim()
}

/** 引文归一：折叠连续空白、去首尾空白（二次定位的「去空白匹配」也用它）。 */
export function normalizeQuote(value) {
  return String(value ?? '').replace(/[\s\u3000]+/gu, ' ').trim()
}

/** 段号归一：非负整数才算数，其余返回 null（不臆造 0；null/空串不当 0）。 */
export function paragraphOf(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number >= 0 ? number : null
}

/**
 * 稳定指纹：`module + 归一化 title + 归一化 quote + para + 同段第 n 次`。
 * `occurrence` 是调用方按「同 module+para+quote+title 已出现次数」现算的，不是数组下标。
 */
export function fingerprintOf({ module, title, quote, para, occurrence = 0 } = {}) {
  const seed = [
    moduleOf(module),
    normalizeTitle(title),
    normalizeQuote(quote),
    paragraphOf(para) ?? -1,
    Number.isInteger(occurrence) && occurrence > 0 ? occurrence : 0
  ].join('\u0001')
  return `${moduleOf(module)}:${hash32(seed).toString(16)}`
}

/** 32 位 FNV-1a：纯字符串散列，稳定、无依赖、跨进程一致。 */
function hash32(value) {
  let hash = 2166136261
  const source = String(value ?? '')
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/**
 * quote 二次定位（文本改动后模糊匹配）：
 *   ① 精确匹配（在给定文本里 indexOf）；
 *   ② 去空白匹配（连续空白折叠后匹配）；
 *   ③ 前缀匹配（前 6 字、最少 4 字）；
 *   ④ 全失败 → 保留原 para 并标 `anchor.stale: true`。
 *
 * @param {{quote?:string, para?:number|null}} anchor 原锚点
 * @param {string} text 可信正文（用来二次定位）
 * @returns {{para:number|null, quote:string, offset:number, stale?:boolean}}
 */
export function relocateAnchor(anchor, text) {
  const source = String(text ?? '')
  const quote = normalizeQuote(anchor?.quote)
  const para = paragraphOf(anchor?.para)
  if (!quote) return staleAnchor(anchor)
  const direct = source.indexOf(quote)
  if (direct >= 0) return { para, quote, offset: direct }
  // 去空白匹配：把正文与引文都压成无空白串，再回推原文偏移
  const stripped = stripWhitespace(source)
  const target = stripWhitespace(quote)
  if (target) {
    const hit = stripped.value.indexOf(target.value)
    if (hit >= 0) {
      return { para, quote, offset: stripped.offsets[hit] ?? 0 }
    }
  }
  // 前缀匹配：前 6 字，最少 4 字（短引文按全长，长度不足 4 字则不放宽）
  const chars = Array.from(quote)
  for (const size of [6, 5, 4]) {
    const width = Math.min(size, chars.length)
    if (width < 4) break
    const head = chars.slice(0, width).join('')
    const found = source.indexOf(head)
    if (found >= 0) return { para, quote, offset: found }
  }
  return staleAnchor(anchor)
}

function staleAnchor(anchor) {
  return {
    para: paragraphOf(anchor?.para),
    quote: normalizeQuote(anchor?.quote),
    offset: Number.isInteger(anchor?.offset) && anchor.offset >= 0 ? anchor.offset : 0,
    stale: true
  }
}

/** 去空白（含全角空格）并保留「每个保留字符在原文里的下标」，用于去空白匹配回推偏移。 */
function stripWhitespace(value) {
  let text = ''
  const offsets = []
  const source = String(value ?? '')
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (/[\s\u3000]/u.test(char)) continue
    text += char
    offsets.push(index)
  }
  return { value: text, offsets }
}

/** severity 归一：未知一律 info（不把未知当 high 吓作者，也不丢条目）。 */
export function severityOf(value) {
  const name = String(value ?? '').trim().toLowerCase()
  return ANNOTATION_SEVERITIES.includes(name) ? name : 'info'
}

/** source 归一：未知一律 local（旧结果没 source 时按本地预览展示，不冒充模型）。 */
export function sourceOf(value) {
  const name = String(value ?? '').trim().toLowerCase()
  return ANNOTATION_SOURCES.includes(name) ? name : 'local'
}

/** 动作集：调用方给了合法子集就用它，否则用模块默认集。 */
export function actionsOf(module, value) {
  if (Array.isArray(value) && value.length) {
    const kept = value.filter((action) => ANNOTATION_ACTIONS.includes(action))
    if (kept.length) return [...new Set(kept)]
  }
  return [...(DEFAULT_ACTIONS[moduleOf(module)] ?? ['locate', 'dismiss'])]
}

/**
 * 编号器：对一批 annotation 的关键字段做「同段第 n 次」计数，再算稳定指纹。
 * 必须整批一起过一遍——单条算不出 occurrence。
 */
export function assignIds(list) {
  const seen = new Map()
  return list.map((item) => {
    const module = moduleOf(item.module)
    const para = paragraphOf(item.anchor?.para)
    const key = [module, para ?? -1, normalizeTitle(item.title), normalizeQuote(item.anchor?.quote)].join('\u0001')
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return { ...item, id: fingerprintOf({ module, title: item.title, quote: item.anchor?.quote, para, occurrence }) }
  })
}

/**
 * 文风 issue → annotation（`src/modules/text/analysis.mjs` 的现有形状：
 * `{id,type,severity,label,excerpt,detail,paragraph,paragraphs?}`）。
 * 多段命中（`paragraphs`）每条命中各出一条 annotation，引文取该段原文。
 */
export function fromChapterIssues(issues, { text = '' } = {}) {
  const paragraphs = splitParagraphs(text)
  const list = []
  for (const issue of Array.isArray(issues) ? issues : []) {
    const hitParas = Array.isArray(issue?.paragraphs) && issue.paragraphs.length
      ? issue.paragraphs.map((value) => paragraphOf(value)).filter((value) => value !== null)
      : [paragraphOf(issue?.paragraph)].filter((value) => value !== null)
    // 多段命中：一个 issue 展开成多条 annotation，段号各不相同（指纹因此天然区分）
    for (const para of hitParas.length ? hitParas : [null]) {
      const quote = normalizeQuote(issue?.excerpt) || (para !== null ? normalizeQuote(paragraphs[para]) : '')
      const source = String(issue?.type ?? '') === 'habit' ? 'habits' : 'text.analyze'
      list.push({
        module: 'style',
        severity: severityOf(issue?.severity),
        anchor: { para, quote, offset: quote && para !== null ? Math.max(0, String(paragraphs[para] ?? '').indexOf(quote)) : 0 },
        title: String(issue?.label ?? '').trim() || '文风问题',
        detail: String(issue?.detail ?? '').trim(),
        suggestion: String(issue?.suggestion ?? '').trim(),
        actions: actionsOf('style', issue?.actions),
        source: sourceOf(source),
        // OS-269 复核：旧文风卡（issue.id）与统一指纹是两套 id——带上 legacyId，
        // dismiss 落指纹时同步旧卡过滤表，旧面板「解决」后 gutter 立即消失、刷新不复活。
        legacyId: String(issue?.id ?? '').trim() || undefined
      })
    }
  }
  return assignIds(list)
}

/** 编辑点评 → annotation。旧形状 `{title,detail,suggestion,source}` 或已带 anchor 的新形状都吃。 */
export function fromEditorNotes(notes, { text = '' } = {}) {
  const paragraphs = splitParagraphs(text)
  const list = (Array.isArray(notes) ? notes : []).map((note) => {
    const anchor = anchorFrom(note, paragraphs)
    return {
      module: 'editor',
      severity: severityOf(note?.severity ?? 'medium'),
      anchor,
      title: String(note?.title ?? '').trim() || '编辑意见',
      detail: String(note?.detail ?? '').trim(),
      suggestion: String(note?.suggestion ?? '').trim(),
      actions: actionsOf('editor', note?.actions),
      source: sourceOf(note?.source ?? 'agent')
    }
  })
  return assignIds(list)
}

/**
 * OOC 结果 → annotation。旧形状按角色存 `{verdict,evidence,suggestion,source}`，
 * 这里 key 是角色路径/名，一条角色一条 annotation。
 */
export function fromOocNotes(results, { text = '' } = {}) {
  const paragraphs = splitParagraphs(text)
  const entries = Array.isArray(results)
    ? results.map((value, index) => ({ key: String(value?.characterId ?? value?.name ?? index), value }))
    : Object.entries(results && typeof results === 'object' ? results : {})
  const list = entries.map(([key, note]) => {
    const name = String(note?.name ?? note?.characterName ?? key).split(/[\\/]/u).pop()?.replace(/\.md$/iu, '') || key
    const anchor = anchorFrom(note, paragraphs)
    const verdict = String(note?.verdict ?? '').trim()
    return {
      module: 'ooc',
      severity: severityOf(note?.severity ?? (verdict === '不像' ? 'high' : verdict === '有点偏' ? 'medium' : 'info')),
      anchor,
      title: String(note?.title ?? '').trim() || `${name}：${verdict || '未判定'}`,
      detail: String(note?.detail ?? note?.evidence ?? '').trim(),
      suggestion: String(note?.suggestion ?? '').trim(),
      actions: actionsOf('ooc', note?.actions),
      source: sourceOf(note?.source ?? 'agent')
    }
  })
  return assignIds(list)
}

/**
 * 剧情提案 → annotation。**不再存整章正文**：只留 `kind:'proposal'` 与 diff 片段。
 * `proposal` 文本按「问题 → 目标 → 改法」落 detail；diff 由调用方给（没有就给空串并提示）。
 */
export function fromPlotProposal(proposal, { text = '' } = {}) {
  if (!proposal || typeof proposal !== 'object') return []
  const paragraphs = splitParagraphs(text)
  const anchor = anchorFrom(proposal, paragraphs)
  const diff = typeof proposal.diff === 'string' ? proposal.diff : ''
  const list = [{
    module: 'plot',
    severity: severityOf(proposal.severity ?? 'medium'),
    anchor,
    title: String(proposal.title ?? '').trim() || '剧情优化提案',
    detail: String(proposal.detail ?? proposal.proposal ?? '').trim(),
    suggestion: String(proposal.suggestion ?? '').trim(),
    actions: actionsOf('plot', proposal.actions),
    source: sourceOf(proposal.source ?? 'agent'),
    kind: 'proposal',
    diff
  }]
  return assignIds(list)
}

/** 从旧结果里挖锚点：优先已有 anchor，其次 paragraph/para，最后按引文在正文里找段。 */
function anchorFrom(value, paragraphs) {
  if (value?.anchor && (Number.isInteger(Number(value.anchor.para)) || value.anchor.quote)) {
    return {
      para: paragraphOf(value.anchor.para),
      quote: normalizeQuote(value.anchor.quote),
      offset: Number.isInteger(value.anchor.offset) && value.anchor.offset >= 0 ? value.anchor.offset : 0,
      ...(value.anchor.stale ? { stale: true } : {})
    }
  }
  const quote = normalizeQuote(value?.quote ?? value?.excerpt ?? value?.evidence)
  let para = paragraphOf(value?.paragraph ?? value?.para)
  if (para === null && quote) {
    const index = paragraphs.findIndex((line) => line.includes(quote))
    para = index >= 0 ? index : null
  }
  return { para, quote, offset: 0 }
}

/** 与前端一致的段落切分（空行分段），供适配器确定段号与引文。 */
export function splitParagraphs(text) {
  return String(text ?? '').split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean)
}

/**
 * 旧档一次性迁移：`{editor,ooc,plot}` → `{ok:true, annotations, modules}`；
 * 任何一段形状看不懂就整体拒绝并原样回 `legacy`（调用方只读展示、不覆盖旧档）。
 *
 * 判据：三块都必须是「数组或对象」（缺省当空），元素必须是对象；否则 ok:false。
 */
export function migrateLegacyModules(legacy = {}, { text = '' } = {}) {
  const source = legacy && typeof legacy === 'object' ? legacy : {}
  for (const key of ['editor', 'ooc', 'plot']) {
    const value = source[key]
    if (value === undefined || value === null) continue
    const shapeOk = Array.isArray(value) ? value.every((item) => item && typeof item === 'object' && !Array.isArray(item)) : typeof value === 'object' && !Array.isArray(value)
    if (!shapeOk) return { ok: false, legacy: source, reason: `${key} 的形状不是数组或对象` }
  }
  const annotations = [
    ...fromEditorNotes(source.editor, { text }),
    ...fromOocNotes(source.ooc, { text }),
    ...(source.plot ? fromPlotProposal(source.plot, { text }) : [])
  ]
  return {
    ok: true,
    annotations,
    modules: {
      editor: fromEditorNotes(source.editor, { text }),
      ooc: fromOocNotes(source.ooc, { text }),
      plot: source.plot ? fromPlotProposal(source.plot, { text }) : []
    }
  }
}

/** 按指纹过滤掉已 dismiss 的条目（dismissed 是 `{file: {fingerprint: true}}` 或扁平集合）。 */
export function filterDismissed(annotations, dismissed = {}) {
  const set = dismissed instanceof Set
    ? dismissed
    : new Set(Object.entries(dismissed && typeof dismissed === 'object' ? dismissed : {})
      .filter(([, value]) => Boolean(value))
      .map(([key]) => key))
  return (Array.isArray(annotations) ? annotations : []).filter((item) => !set.has(item?.id))
}
