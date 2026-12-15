/**
 * 人机协同原语（OS-304）——提问卡／批注／冻结，**纯函数零 I/O**。
 *
 * 作者 2026-12-15 定的三阶段：Stage1 人机协同（Agent 出问题、逐项确认、更新大纲）→
 * Stage2 全自动工具链（fact 沉淀、细节、编排、一致性、文风）→ Stage3 人机协同（标注点评、
 * 基于沉淀数据改稿到满意）。现有流水线只有 Stage2，两端是空的——缺的不是提示词，是
 * **三种原语**：
 *
 *   · 提问卡（ask）  ：Agent 一次问一组问题（带为什么问、选项、默认值），作者作答；答完才是「定稿」；
 *   · 批注（annotate）：作者把意见锚到章节／节／段上（带类型与「要什么」），不是笼统的一句「再改改」；
 *   · 冻结（freeze） ：作者认可的产物打上冻标记，后续任何重跑与改稿都不许动它。
 *
 * 为什么放这里：它们是**规则**（什么算合法问题、什么算答完、什么算冻住、改稿指令怎么写），
 * 规则就该是纯函数、可单测、不依赖存储；存储与模型调用留给宿主 handler（边界 R-a/R-b）。
 */

export const COLLAB_SCHEMA = 'openstory.collab@1'

/** 批注类型：词表不是自由文本，否则「改一下」和「不要解释」会被写成同一种。 */
export const ANNOTATION_KINDS = Object.freeze(['不要解释', '节奏', '加物证', '改人称', '其他'])

/** 批注锚点档位：章（整章）／节（第 N 节）／段（第 N 段）。 */
export const ANNOTATION_SCOPES = Object.freeze(['chapter', 'section', 'paragraph'])

function text(value) {
  return value === null || value === undefined ? '' : String(value)
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 校验并归一化一组问题（提问卡的一半）。
 *
 * 口径：每问必须有 `ask`（要问什么）；`why`（为什么要问）与 `options`／`default` 可选，
 * 但**给了 options 就必须能在里面挑**——所以 default 必须在 options 之内（否则作者看到的是
 * 一个选不中的默认值）。`required !== false` 即必答：问了一题却不要求回答等于没问。
 */
export function normalizeAskQuestions(raw) {
  const errors = []
  const list = Array.isArray(raw) ? raw : []
  if (!list.length) errors.push('questions 至少给一题（没有问题就不是提问卡）')
  const seen = new Set()
  const questions = []
  list.forEach((q, index) => {
    const where = `questions[${index}]`
    if (!isObject(q)) { errors.push(`${where} 必须是对象`); return }
    const ask = text(q.ask).trim()
    if (!ask) { errors.push(`${where} 缺 ask（要问作者什么）`); return }
    const id = text(q.id).trim() || `q${index + 1}`
    if (seen.has(id)) { errors.push(`${where} id 重复（${id}）`); return }
    seen.add(id)
    const options = Array.isArray(q.options) ? q.options.map((item) => text(item).trim()).filter(Boolean) : []
    const fallback = text(q.default).trim()
    if (fallback && options.length && !options.includes(fallback)) {
      errors.push(`${where} default「${fallback}」不在 options 里（默认值选不中）`)
    }
    questions.push({
      id,
      ask,
      ...(text(q.why).trim() ? { why: text(q.why).trim() } : {}),
      ...(options.length ? { options } : {}),
      ...(fallback ? { default: fallback } : {}),
      required: q.required !== false
    })
  })
  return { ok: errors.length === 0, questions, errors }
}

/**
 * 收作者的回答：**只认本卡里的题号**（写错题号宁可报错也不静默丢掉——丢了作者以为答了）。
 * 允许分批答（Stage1 是"在讨论中逐步完善"）：状态 answered 当且仅当所有必答题都有答案。
 *
 * @param {object} ask 提问卡 `{ id, questions[], answers? }`
 * @param {object} answers `{ <questionId>: string }`
 * @param {{ now?: string }} [options] 时间可注入，保证同一输入同一输出
 */
export function applyAnswers(ask, answers, { now = '' } = {}) {
  const errors = []
  const card = isObject(ask) ? ask : null
  if (!card) return { ok: false, card: null, errors: ['提问卡不存在'] }
  const known = new Set((Array.isArray(card.questions) ? card.questions : []).map((q) => q.id))
  const next = { ...(isObject(card.answers) ? card.answers : {}) }
  const patch = isObject(answers) ? answers : {}
  if (!Object.keys(patch).length) return { ok: false, card, errors: ['answers 为空：没有收到任何回答'] }
  for (const [qid, value] of Object.entries(patch)) {
    if (!known.has(qid)) { errors.push(`未知题号：${qid}（本卡只有 ${[...known].join('／')}）`); continue }
    const answer = text(value).trim()
    if (!answer) { errors.push(`题 ${qid} 的答案是空白`); continue }
    next[qid] = answer
  }
  if (errors.length) return { ok: false, card, errors }
  const questions = Array.isArray(card.questions) ? card.questions : []
  const missing = questions.filter((q) => q.required !== false && !text(next[q.id]).trim()).map((q) => q.id)
  const answered = missing.length === 0
  return {
    ok: true,
    errors: [],
    card: {
      ...card,
      answers: next,
      status: answered ? 'answered' : 'open',
      missing,
      ...(answered ? { answeredAt: text(now) || card.answeredAt || '' } : { answeredAt: '' })
    }
  }
}

/**
 * 批注归一化：锚点、类型、要什么，三样齐了才收。
 * 锚点必须落在**具体的一份正文**上（chapterFile）—— 锚在「当前稿」上的批注，
 * 下一轮换稿就对不上，所以宁可让调用方显式给文件名。
 */
export function normalizeAnnotation(raw) {
  const errors = []
  const input = isObject(raw) ? raw : {}
  const chapterFile = text(input.chapterFile).trim()
  if (!chapterFile) errors.push('chapterFile 必填（批注必须锚在某一份正文上）')
  const note = text(input.note).trim()
  if (!note) errors.push('note 必填（哪里不对／要改成什么）')
  const scope = text(input.scope).trim() || 'paragraph'
  if (!ANNOTATION_SCOPES.includes(scope)) errors.push(`scope 只能是 ${ANNOTATION_SCOPES.join('／')}`)
  const kind = text(input.kind).trim() || '其他'
  if (!ANNOTATION_KINDS.includes(kind)) errors.push(`kind 只能是 ${ANNOTATION_KINDS.join('／')}`)
  const sectionNo = Number(input.section)
  const paraNo = Number(input.para)
  if (scope === 'section' && !(Number.isInteger(sectionNo) && sectionNo > 0)) errors.push('scope=section 必须给 section（第几节，正整数）')
  if (scope === 'paragraph' && !(Number.isInteger(paraNo) && paraNo >= 0)) errors.push('scope=paragraph 必须给 para（段落序号，从 0 起）')
  if (errors.length) return { ok: false, annotation: null, errors }
  const keep = Array.isArray(input.keep) ? input.keep.map((item) => text(item).trim()).filter(Boolean) : []
  return {
    ok: true,
    errors: [],
    annotation: {
      chapterFile,
      scope,
      ...(scope !== 'paragraph' ? { section: Number.isInteger(sectionNo) && sectionNo > 0 ? sectionNo : undefined } : {}),
      ...(scope === 'paragraph' ? { section: Number.isInteger(sectionNo) && sectionNo > 0 ? sectionNo : undefined, para: paraNo } : {}),
      kind,
      note,
      ...(text(input.quote).trim() ? { quote: text(input.quote).trim() } : {}),
      ...(keep.length ? { keep } : {}),
      status: 'open'
    }
  }
}

/** 取某份正文上还开着的批注（改稿只处理这些；已处理的留着当历史）。 */
export function openAnnotations(items, chapterFile) {
  const target = text(chapterFile).trim()
  return (Array.isArray(items) ? items : [])
    .filter((item) => isObject(item) && item.status !== 'resolved' && (!target || item.chapterFile === target))
}

/**
 * 冻结判定：章级冻结盖过一切；节级冻结只盖那一节（`chapterFile` + `section`）。
 * 冻结不是「以后不给你改」——是「重跑与改稿**默认**不能碰，要动用显式的解冻」。
 */
export function isFrozen(freezes, { chapterFile, section } = {}) {
  const file = text(chapterFile).trim()
  const sec = Number(section)
  for (const item of Array.isArray(freezes) ? freezes : []) {
    if (!isObject(item) || item.scope === 'none') continue
    const target = text(item.target).trim()
    if (item.scope === 'chapter' && target === file) return true
    if (item.scope === 'section' && target === `${file}#${sec}`) return true
  }
  return false
}

const REVISE_RULES = [
  '只改批注点到的地方；没有被批注指到的段落，原样返回，一个字都不要动。',
  '输出完整正文（从第一个小节标记到最后一个字），不要 markdown 代码块，不要解释你改了什么。',
  '宁可少改：拿不准哪里不对时按批注字面意思改，不要顺手重写整节。'
].join('')

/**
 * 改稿指令（Stage3 的 prompt）——把「批注 + 原文」变成模型能执行的指令。
 *
 * 为什么不把批注直接丢给模型：它会把批注当「灵感」全篇重写，作者认可过的段落一起被冲掉。
 * 所以指令里必须写明三件事：**改哪里**（锚点）、**改成什么**（note／kind／keep）、
 * **不许动哪里**（未被批注的段落与 keep 清单）。
 */
export function buildRevisePrompt({ body, annotations = [], constraints = '' } = {}) {
  const source = text(body)
  const list = (Array.isArray(annotations) ? annotations : []).filter(isObject)
  const lines = []
  lines.push('下面是一篇中文小说正文，作者对其中几处做了批注。请按批注改稿。')
  lines.push(REVISE_RULES)
  lines.push('')
  lines.push('【批注】')
  list.forEach((item, index) => {
    const where = []
    if (item.section !== undefined && item.section !== null) where.push(`第 ${item.section} 节`)
    if (item.para !== undefined && item.para !== null) where.push(`第 ${item.para} 段`)
    const anchor = where.length ? `（${where.join(' ')})` : '（整章）'
    const quote = text(item.quote).trim() ? `  原句：「${text(item.quote).trim()}」` : ''
    const keep = Array.isArray(item.keep) && item.keep.length ? `  不许动：${item.keep.join('；')}` : ''
    lines.push(`${index + 1}. ${text(item.kind) || '其他'}${anchor}：${text(item.note).trim()}${quote}${keep}`)
  })
  if (text(constraints).trim()) {
    lines.push('')
    lines.push(`【额外约束】${text(constraints).trim()}`)
  }
  lines.push('')
  lines.push('【正文】')
  lines.push(source)
  const maxTokens = Math.min(16000, Math.max(2000, Math.ceil(source.length * 1.6) + 400))
  return {
    system: '你是改稿助手：按批注做最小改动，未被批注的段落一字不动。',
    prompt: lines.join('\n'),
    maxTokens
  }
}

/**
 * 改稿结果的形状检查：闸不住内容质量，但必须挡住「明显没按指令来」的三类——
 * 空、被包了 ``` 代码块、短到不像完整正文（作者交的整章被换成了半节）。
 */
export function checkReviseOutput(raw, { original = '', minRatio = 0.6 } = {}) {
  const errors = []
  let output = text(raw).trim()
  if (!output) return { ok: false, output: '', errors: ['模型没有返回内容'] }
  const fenced = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n```\s*$/u.exec(output)
  if (fenced) output = fenced[1].trim()
  if (/^```/u.test(output)) errors.push('输出仍以代码块围栏开头（没按要求给纯正文）')
  const source = text(original).trim()
  if (source && output.length < source.length * minRatio) {
    errors.push(`改后正文只有 ${output.length} 字，不到原文 ${source.length} 字的 ${Math.round(minRatio * 100)}%（像是没写完整）`)
  }
  return { ok: errors.length === 0, output, errors }
}
