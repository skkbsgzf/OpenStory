/**
 * plot 拍表 → 故事源条目（G7 的生产者，纯函数零 I/O）。
 *
 * 为什么要有它：`plot.rhythmSpec` 与 `plot.readerCognition` 在 schema 里有一等位置、
 * 有校验器，却一直**没有生产者**（KNOWN-GAPS G7）——作者流程 v4 的 S3.5「信息差账本」
 * 与 S4「12 拍」都写在这两个字段上，于是那些判断只能停在文档里，进不了库、查不了、对不了账。
 *
 * 本文件只做一件事：把「拍表 + 每拍的信息差标记」确定性地变成**过校验的** plot 条目。
 * 不写盘、不读盘、不调模型；写回仍走既有的 `openstory_fact_entries_import`（整份替换＋备份＋日志）。
 *
 * 确定性：id = sha1(layer|domain|slot|name)[:12]（与 fact 域稳定 id 同口径），
 * 同一份拍表跑两遍得到逐字节相同的条目。
 */
import { sha1Hex } from './domain/stableId.js'
import { validateFactEntry } from './domain/schema.js'

export const PLOT_PLAN_BUILDER = 'plot.plan@1'

/** plot.function 是枚举，不是自由文本（校验器 PLOT_EVENT_FUNCTION 钉死的七值）。 */
export const PLOT_EVENT_FUNCTIONS = Object.freeze(['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物'])

function text(value) {
  return String(value ?? '').trim()
}

/** 拍名必须唯一（id 由名字派生）；重名自动补序号，不静默覆盖。 */
function uniqueName(base, index, seen) {
  const head = text(base) || `第 ${index} 拍`
  let name = head
  let n = 2
  while (seen.has(name)) {
    name = `${head}（${n}）`
    n += 1
  }
  seen.add(name)
  return name
}

/**
 * @param {object} input
 * @param {string} input.bookId     事实书 id（与故事源文件名同源）
 * @param {string} [input.book]     书名（写进 provenance.book）
 * @param {string} [input.domain]   领域名（缺省同 book）
 * @param {number} [input.chapter]  章号（缺省 1）
 * @param {Array}  input.beats      拍表：[{ i?, function, prop?, who?, cost?, chars?, noveltyTags?, firstMention?, supplementNeeded? }]
 * @param {string} [input.plannedAt] 生成时间（缺省 new Date().toISOString()，便于测试固定）
 * @returns {{ ok:boolean, builder:string, entries:Array, validation:Array, errors:Array }}
 */
export function buildPlotPlanEntries({
  bookId,
  book = '',
  domain = '',
  chapter = 1,
  beats = [],
  plannedAt = new Date().toISOString()
} = {}) {
  const id = text(bookId)
  if (!id) return { ok: false, builder: PLOT_PLAN_BUILDER, entries: [], validation: [], errors: [{ code: 'MISSING_REQUIRED', field: 'bookId', message: 'bookId 必填' }] }
  const list = Array.isArray(beats) ? beats : []
  if (!list.length) return { ok: false, builder: PLOT_PLAN_BUILDER, entries: [], validation: [], errors: [{ code: 'MISSING_REQUIRED', field: 'beats', message: 'beats 至少一拍' }] }

  const bookName = text(book) || id
  const domainName = text(domain) || bookName
  const chapterNo = Number.isInteger(Number(chapter)) && Number(chapter) > 0 ? Number(chapter) : 1
  const seen = new Set()
  const entries = []
  const errors = []
  let window = 0

  list.forEach((beat, position) => {
    const index = Number.isInteger(Number(beat?.i)) && Number(beat?.i) > 0 ? Number(beat.i) : position + 1
    const fn = text(beat?.function)
    const fnType = PLOT_EVENT_FUNCTIONS.includes(text(beat?.functionType)) ? text(beat.functionType) : '推进'
    if (!fn) {
      errors.push({ code: 'MISSING_REQUIRED', field: `beats[${position}].function`, message: '每拍必须有 function（这一拍必须发生什么）' })
      return
    }
    const chars = Number(beat?.chars)
    // windowChars 必须严格递增：预算缺省按 600 字累加，保证单调。
    window += Number.isFinite(chars) && chars > 0 ? Math.round(chars) : 600
    const name = uniqueName(`第 ${index} 拍·${fn}`, index, seen)
    const tags = Array.isArray(beat?.noveltyTags) ? beat.noveltyTags.map(text).filter(Boolean) : []
    const cognition = {}
    if (beat?.firstMention !== undefined) cognition.firstMention = beat.firstMention === true
    if (beat?.supplementNeeded !== undefined) cognition.supplementNeeded = beat.supplementNeeded === true

    const entry = {
      schema: 'fact.data/v3',
      id: sha1Hex(['plot', domainName, '', name].join('|')).slice(0, 12),
      layer: 'plot',
      name,
      domain: domainName,
      status: 'proposed',
      provenance: {
        mode: 'author',
        book: bookName,
        book_id: id,
        chapters: [chapterNo],
        scenes: [],
        extractor: PLOT_PLAN_BUILDER
      },
      fingerprint: { vec: null, metrics: {} },
      function: fnType,
      index,
      chapter: chapterNo,
      ...(text(beat?.who) ? { who: text(beat.who) } : {}),
      fact: [fn, text(beat?.prop) ? `物证：${text(beat.prop)}` : ''].filter(Boolean).join('；'),
      rhythmSpec: { windowChars: [window], noveltyTags: tags.length ? tags : [fnType] },
      ...(Object.keys(cognition).length ? { readerCognition: cognition } : {}),
      planned: true,
      plannedAt
    }
    const check = validateFactEntry(entry)
    if (!check?.ok) {
      for (const err of check?.errors ?? []) errors.push({ code: err.code, field: err.field, message: err.message, beat: index })
      return
    }
    entries.push(entry)
  })

  const validation = entries.map((entry) => {
    const check = validateFactEntry(entry)
    return { name: entry.name, ok: check?.ok === true, errors: check?.errors ?? [], warnings: check?.warnings ?? [] }
  })

  return { ok: errors.length === 0 && entries.length === list.length, builder: PLOT_PLAN_BUILDER, entries, validation, errors }
}
