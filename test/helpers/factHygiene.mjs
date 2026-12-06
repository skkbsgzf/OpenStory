/**
 * 真源卫生探针（OS-278）：不写具体用例，只钉「写完之后真源不许长成这样」。
 * 背景：OS-267/272 三个真源级缺陷在七层门禁全绿时漏网——门禁只跑作者想到的用例，
 * 这类探针钉的是类别级不变量：投影键、跨书归属、信封形状、planned 语义、revision 单调。
 * 调用方：写完 fact 真源后，把磁盘读回的 entries 原样交给 assertFactHygiene。
 */
import assert from 'node:assert/strict'
import { validateFactEntry } from '../../src/modules/fact/fact/domain/schema.js'
import { entryBelongsToBook } from '../../src/modules/fact/fact/domain/readProjection.js'

export const READ_PROJECTION_KEYS = Object.freeze(['bookId', 'bookName', 'sourceFile', 'revision'])

/** 与 factGraph/sceneContext 同口径：「已种未收」不含设计板计划债。 */
export function seededOpenEntries(entries) {
  return (Array.isArray(entries) ? entries : []).filter((entry) =>
    entry && entry.layer === 'plot' && entry.hypothesis === true && entry.open === true && entry.planned !== true)
}

/**
 * 真源卫生断言。issues 一次列全（不是撞到第一条就停），便于返工时一次看清污染面。
 * bookId 省略时只查投影与信封；给定时同时查跨书归属。
 */
export function assertFactHygiene(entries, { bookId = '', label = 'fact 真源' } = {}) {
  const list = Array.isArray(entries) ? entries : []
  const issues = []
  for (const [index, entry] of list.entries()) {
    const where = `${label}[${index}]`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      issues.push(`${where} 非对象条目`)
      continue
    }
    for (const key of READ_PROJECTION_KEYS) {
      if (Object.hasOwn(entry, key)) issues.push(`${where} 混入读投影键 ${key}`)
    }
    if (bookId && !entryBelongsToBook(entry, bookId)) issues.push(`${where} 不属于 ${bookId}`)
    const checked = validateFactEntry(entry)
    if (!checked.ok) issues.push(`${where} 信封不合法：${checked.errors.map((error) => error.code).join(',')}`)
    if (entry.planned === true && !entry.plannedAt) issues.push(`${where} planned 条目缺 plannedAt`)
  }
  const seededIds = new Set(seededOpenEntries(list).map((entry) => entry.id))
  for (const entry of list) {
    if (entry?.planned === true && seededIds.has(entry.id)) issues.push(`${label} planned 条目 ${entry.id} 被算作已种未收`)
  }
  assert.deepEqual(issues, [], `${label} 真源卫生探针（${list.length} 条）`)
  return list.length
}

/** 整书替换写回后的 revision 只许递增，不许回退。 */
export function assertRevisionMonotonic(before, after, label = 'revision') {
  assert.ok(Number(after) >= Number(before), `${label} 回退：${before} → ${after}`)
  return Number(after)
}
