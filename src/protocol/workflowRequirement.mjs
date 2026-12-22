/**
 * 创作需求模板与本节目主编单切片（OS-320a）。
 *
 * 作者口径（2026-12-18）：「需求本身的格式你有没有设计过，这个地方得是占位符……
 * 书写本来也是一小段一小段的，不存在一个提示词写完全文。一定是 agent 一小节一小节交付下去的。」
 *
 * 本文件是**纯函数契约**：不读写文件、不 import 任何 `node:`／模块实现，
 * 只做「模板占位符替换」与「整份主编单 → 本节切片」两件确定性投影。
 * 空值不假装：缺省给 null／''／[]，不补假需求；模板引用到的占位符缺键就报错，绝不静默留空。
 */

/** 需求占位符：`{{name}}`（允许空白、点、连字符），全局匹配。 */
export const REQUIREMENT_SLOT_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/gu

/** 切片形状版本：用来区分老的「整份 order」返回与本节切片。 */
export const READ_ORDER_SLICE_VERSION = 1

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

/** 只有真给得出有限数才算区间端点；null/undefined/'' 都不算（避免 Number(null)=0 误判）。 */
function finitePart(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/**
 * 渲染需求模板：把每个 `{{name}}` 换成 `slots[name]`。
 *
 * - 数组／对象走 `JSON.stringify`；其余走 `String()`；
 * - 模板引用到的每个占位符都必须在 slots 里有键且值不为 null/undefined（值 `''` 合法），
 *   否则抛 `TypeError('需求模板缺占位符：{{name}}')`——需求不丢，不许静默留空；
 * - 重复占位符重复替换；其它字符逐字保留；不做 trim（空 hint 由调用方放进 slots 处理）。
 */
export function renderRequirementTemplate(template, slots = {}) {
  const body = String(template ?? '')
  const values = slots && typeof slots === 'object' ? slots : {}
  const names = [...body.matchAll(new RegExp(REQUIREMENT_SLOT_RE.source, 'gu'))].map((match) => match[1])
  for (const name of names) {
    if (!hasOwn(values, name) || values[name] === null || values[name] === undefined) {
      throw new TypeError(`需求模板缺占位符：{{${name}}}`)
    }
  }
  return body.replace(REQUIREMENT_SLOT_RE, (_whole, name) => {
    const value = values[name]
    return Array.isArray(value) || (value && typeof value === 'object') ? JSON.stringify(value) : String(value)
  })
}

/**
 * 整份主编单（S4.8 的 rhythm）→ 只含本节范围的切片。
 *
 * 保留全篇 topic（这篇讲哪一件事）／personaNote（OS-329 主编真用上人格工具时记的一两句；旧 order 的 personaAnalysis 一并兼容）／intent／arc／voice／rubric／motifs／knowledge
 * （这些正是「需求不丢」的载体；topic 与人格字段是 OS-320c 新增，旧 order 没有就给 null／''），
 * 只把 plan.beats 与 beats 按 `Number(row.i) ∈ [from,to]` 收窄，绝不夹带区间外的拍。
 * `order` 为空也回稳定形状；缺省字段给 null／''／[]。
 */
export function sectionSliceOf(order, { from, to } = {}) {
  const src = order && typeof order === 'object' ? order : {}
  const lo = finitePart(from)
  const hi = finitePart(to)
  const inRange = (row) => {
    const i = Number(row?.i)
    if (!Number.isFinite(i)) return false
    if (lo !== null && i < lo) return false
    if (hi !== null && i > hi) return false
    return true
  }
  const plan = src.plan && typeof src.plan === 'object' ? src.plan : {}
  const planBeats = Array.isArray(plan.beats) ? plan.beats : []
  const beats = Array.isArray(src.beats) ? src.beats : []
  return {
    sliceVersion: READ_ORDER_SLICE_VERSION,
    section: { from: lo, to: hi },
    intent: src.intent ?? null,
    // OS-320c／OS-329：选题与人格笔记是「全篇需求」，跟 intent 一样原样下发到每一节（不进 beats 过滤）。
    topic: src.topic ?? null,
    personaNote: src.personaNote ?? '',
    // 旧 order 的 personaAnalysis 保留给历史记录，不删字段。
    personaAnalysis: src.personaAnalysis ?? null,
    // OS-331：新概念首现清单是全篇讲法决策，跟 intent 一样原样下发到每一节。
    concepts: Array.isArray(src.concepts) ? src.concepts : [],
    arc: src.arc ?? '',
    voice: src.voice ?? '',
    plan: {
      shape: plan.shape ?? '',
      exit: plan.exit ?? '',
      beats: planBeats.filter(inRange),
      // OS-321：分节编排整段下发（拍怎么装成节是全局决策，不按拍过滤），写手读得到本节功能/情绪走向/交接。
      parts: Array.isArray(plan.parts) ? plan.parts : []
    },
    beats: beats.filter(inRange),
    rubric: Array.isArray(src.rubric) ? src.rubric : [],
    motifs: Array.isArray(src.motifs) ? src.motifs : [],
    knowledge: Array.isArray(src.knowledge) ? src.knowledge : []
  }
}

/**
 * 写手每节委派模板。首行固定 `【写手任务 第 k/N 节】覆盖拍 from–to`（既有正则靠它匹配），
 * `{{targetNote}}` 承接本节写法提示（OS-320b 起是正向的「一小段的量」提示，无数字门槛），
 * `{{hint}}` 紧跟在末行正文之后：调用方传 `''` 时不产生空行，传回批文本时自带前导换行另起一行；
 * 渲染结果不再 trim，保证 `delegation === renderRequirementTemplate(TEMPLATE, slots)` 逐字相等。
 */
export const WRITER_SECTION_TEMPLATE = [
  '【写手任务 第 {{part}}/{{total}} 节】覆盖拍 {{from}}–{{to}}{{targetNote}}',
  '请自行调用工具取上下文（主编单、拍表、事实、前文、文风参考、声音样例、技法），不要等别人把材料贴给你。',
  '先写草稿：写完可以调 check_draft 看一眼读数（只作观察，不设门槛）；最后只交正文：第一行只写小节号「{{part}}、」，换行写正文，不写解释、不写大纲、不加代码围栏。{{hint}}'
].join('\n')
