/**
 * OS-272 设计板写路径（纯服务函数，零 ctx/res 依赖）：种债与拖拽。
 *
 * 纪律（工单 OS-272）：
 *   1. 两条写路径都走 fact 写三件套——复用 OS-162 唯一写通道 writeFactEntries
 *      （writeFactFile 原子写＋revision＋operationId 幂等＋.history 备份＋recordChange）。
 *   2. `planned` 是独立键，不扩 status 枚举；已 resolved 的条目不可回退成 planned。
 *   3. 已写事件不可拖：以写作前沿线（writtenUpTo）为界，已写区事件节点不提供拖把，
 *      后端同口径双拒（本文件第二道闸）。
 */
import { stableEntryId } from './domain/stableId.js'
import { validateFactEntry } from './domain/schema.js'
import { FACT_SCHEMA } from './domain/vocabulary.js'
import { scopedCleanEntries, stripReadProjection } from './domain/readProjection.js'
import { writeFactEntries } from './importWrite.mjs'

const str = (v) => String(v ?? '').trim()
const isChapter = (v) => Number.isInteger(v) && v >= 0
const isPlain = (v) => Object.prototype.toString.call(v) === '[object Object]'
const defaultWrite = (args) => writeFactEntries(args)

/** 挂载章：plannedAt / seededAt / provenance.chapters[0] 三处取最小值（显式章锚点优先）。 */
export function plannedChapterOf(entry) {
  const anchors = []
  for (const v of [entry?.plannedAt, entry?.seededAt]) {
    if (isChapter(v)) anchors.push(v)
    else if (isPlain(v) && isChapter(v.chapter)) anchors.push(v.chapter)
  }
  const chs = Array.isArray(entry?.provenance?.chapters) ? entry.provenance.chapters.filter(isChapter) : []
  if (chs.length) anchors.push(Math.min(...chs))
  return anchors.length ? Math.min(...anchors) : null
}

/** 构造一条 planned hypothesis 条目（未过 validateFactEntry 前先给完整信封）。 */
export function buildPlannedEntry({ bookId, name, chapter, definition = '' } = {}) {
  const id = str(bookId)
  const label = str(name)
  if (!id || !label || !isChapter(chapter)) return null
  // id 必须与校验口径一致：stableEntryId({layer, domain, slot, name}) 用的是 entry.name 本身。
  // 把章号放进 domain 既保证同名不同章的债 id 唯一，又与 validateFactEntry 的复算完全一致。
  const domain = `设计板@${chapter}`
  const generatedId = stableEntryId({ layer: 'plot', domain, slot: '', name: label })
  return {
    schema: FACT_SCHEMA,
    id: generatedId,
    layer: 'plot',
    name: label,
    domain,
    definition: str(definition) || `${label}（计划伏笔，拟挂第 ${chapter} 章）`,
    status: 'draft',
    hypothesis: true,
    open: true,
    planned: true,
    plannedAt: { chapter },
    seededAt: { chapter },
    provenance: { mode: 'author', book: id, book_id: id, chapters: [chapter], scenes: [], extractor: 'design-board' },
    fingerprint: { vec: null, metrics: {} }
  }
}

/**
 * 种债：未来区挂第 chapter 章的 planned hypothesis。
 * 返回 {ok, code?, entry?, entries?, revision?, backup?, ...}；不传 entries 时由调用方先读全量。
 */
export function seedPlannedDebt({ root, bookId, entries, name, chapter, definition = '', operationId = '', write = defaultWrite } = {}) {
  const entry = buildPlannedEntry({ bookId, name, chapter, definition })
  if (!entry) return { ok: false, code: 'INVALID_ENTRY', message: 'bookId/name/chapter 必填（chapter 为非负整数）' }
  const checked = validateFactEntry(entry)
  if (!checked.ok) return { ok: false, code: 'VALIDATION_FAILED', message: '计划伏笔条目信封校验没过', errors: checked.errors }
  const list = Array.isArray(entries) ? entries : []
  if (list.some((item) => str(item?.id) === entry.id)) {
    return { ok: false, code: 'DUPLICATE_ENTRY', message: '同一章已有同名的计划伏笔' }
  }
  // 防线在服务层也落一份：即便调用方绕过 handler 直接传 list() 结果，也不会把读投影写进真源。
  const clean = scopedCleanEntries(list, bookId)
  return write({ root, bookId, entries: [...clean, entry], operationId: str(operationId) || undefined })
}

/**
 * 拖拽：只改「计划事件」的挂载章（plannedAt/seededAt/provenance.chapters），不改其它字段。
 * 三道闸：① 条目存在且是 plot+hypothesis+planned；② 目标章合法；③ 已写事件（planned!==true）
 * 或 chapter<=writtenUpTo 一律拒——前端不给拖把，这里是后端第二道拒。
 */
export function movePlannedDebt({ root, bookId, entries, entryId, chapter, writtenUpTo = 0, operationId = '', write = defaultWrite } = {}) {
  const id = str(entryId)
  const list = Array.isArray(entries) ? entries : []
  const at = list.findIndex((item) => str(item?.id) === id)
  if (at < 0) return { ok: false, code: 'NOT_FOUND', message: `没有这条条目：${id || '（空）'}` }
  const found = list[at]
  if (found.layer !== 'plot' || found.hypothesis !== true || found.planned !== true) {
    return { ok: false, code: 'ALREADY_WRITTEN', message: '只有计划中的伏笔（planned）可以改挂载章；已写事件不可拖' }
  }
  if (!isChapter(chapter)) return { ok: false, code: 'INVALID_ENTRY', message: 'chapter 必须是非负整数' }
  const written = isChapter(writtenUpTo) ? writtenUpTo : 0
  if (chapter <= written) {
    return { ok: false, code: 'ALREADY_WRITTEN', message: `第 ${chapter} 章属于已写区（前沿＝第 ${written} 章），计划事件不能拖进已写区` }
  }
  const next = { ...stripReadProjection(found), plannedAt: { chapter }, seededAt: { chapter } }
  if (isPlain(found.provenance)) {
    // 挂载章是唯一位置语义：旧 chapter 必须摘掉，否则 plannedChapterOf 取最小值会读回旧章。
    next.provenance = { ...found.provenance, chapters: [chapter] }
  }
  const checked = validateFactEntry(next)
  if (!checked.ok) return { ok: false, code: 'VALIDATION_FAILED', message: '改挂载章后的条目信封校验没过', errors: checked.errors }
  const clean = scopedCleanEntries(list, bookId)
  const atClean = clean.findIndex((item) => str(item?.id) === id)
  if (atClean < 0) return { ok: false, code: 'NOT_FOUND', message: '按书过滤后找不到这条计划伏笔' }
  clean[atClean] = next
  return write({ root, bookId, entries: clean, operationId: str(operationId) || undefined })
}
