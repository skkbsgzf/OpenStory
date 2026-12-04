/**
 * OS-267/272 共用防线：整书替换写通道的「剥读投影＋按书过滤」。
 *
 * 背景：factFileStore.list() 给每条 entry 附加四个读投影键
 *   bookId / bookName / sourceFile / revision（见 factFileStore.mjs:246-253）。
 * 它们是展示用的投影，不是条目真源；整份替换（patch.entries）写回时必须剥掉，
 * 否则读投影会被永久写进 json 真源。多书库中 list() 返回所有书的条目，
 * 不按书过滤就把其余书条目整份复制进本书 json——真源污染。
 *
 * 两条写通道都走这里：
 *   · OS-267 factIncrementAdopt（卡片采纳）
 *   · OS-272 factDesignWrite（设计板种债/拖拽）
 * 单书夹具掩盖了这两个 bug，必须有多书库测试钉死。
 */

const PROJECTION_KEYS = Object.freeze(['bookId', 'bookName', 'sourceFile', 'revision'])

/** 剥掉读投影键（返回新对象，不改入参）。 */
export function stripReadProjection(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
  const out = {}
  for (const [key, value] of Object.entries(entry)) {
    if (PROJECTION_KEYS.includes(key)) continue
    out[key] = value
  }
  return out
}

/**
 * 判一条投影条目是否属于目标书。
 * 三口径任一命中即可：sourceFile 的 basename、投影 bookId、条目 provenance.book_id。
 * 注意运算符优先级：先算三口径再比较；写成 `A || B === bookId` 会让任何有 bookId 的
 * 条目都命中（OS-272 实测 bug）。
 */
export function entryBelongsToBook(entry, bookId) {
  const id = String(bookId ?? '').trim()
  if (!id) return false
  const file = String(entry?.sourceFile ?? '').trim()
  if (file && file.replace(/\.json$/u, '') === id) return true
  const projected = String(entry?.bookId ?? '').trim()
  if (projected && projected === id) return true
  const provenance = String(entry?.provenance?.book_id ?? '').trim()
  return Boolean(provenance && provenance === id)
}

/**
 * 整书替换写回前的标准整形：先按书过滤，再逐条剥读投影。
 * 返回新数组；非对象项原样保留（让 writeFactFile 的信封校验去拒，不在这里静默吞）。
 */
export function scopedCleanEntries(entries, bookId) {
  const list = Array.isArray(entries) ? entries : []
  return list.filter((entry) => entryBelongsToBook(entry, bookId)).map(stripReadProjection)
}
