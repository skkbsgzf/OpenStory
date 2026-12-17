/**
 * OS-318 创作流水线的「书架」纯函数：主编查资料（记要）→ 主编单 knowledge 字段 → 写手只读。
 *
 * 为什么单独一件（且是纯函数）：
 *   · 召回排序必须确定性、可单测（同 query 同结果，像 persona recall 一样零依赖、不联网）；
 *   · 真正取数（catalog／读文档）在宿主适配器里，经 endpoint 分派到 knowledge-base 模块——
 *     编排器不静态 import 知识库内部（R-b），书架不可用时不抛、不假装查过；
 *   · 「查什么、记什么」是主编的事：知识库只在主编手里有工具；写手通过 `read_editor_order`
 *     拿主编写进 `knowledge` 的出处与要点，自己没有查资料的工具。
 */
const KNOWLEDGE_LIMITS = Object.freeze({
  /** recall 一次最多回几条摘要（像「翻两三篇就够」）。 */
  recallLimit: 4,
  /** read 一次最多回多少字（与 L2 工具结果上限同量级；可续读）。 */
  readChars: 1600,
  /** 主编单 knowledge 字段最多保留几条（防上下文膨胀）。 */
  notesMax: 12
})

function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

function codePoints(value) {
  return Array.from(String(value ?? ''))
}

function clip(value, max) {
  const body = text(value)
  if (max <= 0) return ''
  return body.length <= max ? body : body.slice(0, max) + '…'
}

const SPLIT_RE = /[\s,，。、；;：:？?！!「」『』"'“”‘’（）()【】\[\]…·—\-_/\\|]+/u

/** query → 词（与 persona recall 同口径：空白/标点切词，小写归一）。 */
export function knowledgeTerms(query) {
  return text(query).toLowerCase().split(SPLIT_RE).map((item) => item.trim()).filter(Boolean)
}

function bigrams(terms) {
  const set = new Set()
  for (const term of terms) {
    const list = codePoints(term)
    if (list.length <= 1) {
      if (term) set.add(term)
      continue
    }
    set.add(term)
    for (let i = 0; i < list.length - 1; i += 1) set.add(list[i] + list[i + 1])
  }
  return [...set]
}

function hitsIn(haystack, grams) {
  let n = 0
  for (const gram of grams) if (haystack.includes(gram)) n += 1
  return n
}

/**
 * 给目录条目打分：标签命中最重（作者写 tag 就是给检索用的），其次篇名，再其次摘要。
 * 条目形状来自 `knowledgeDocumentsGet` 的 catalog：{ libraryId, documentRef, title, excerpt, tags, ... }。
 */
export function scoreKnowledgeItem(item, terms, grams) {
  if (!item || typeof item !== 'object') return 0
  const tags = (Array.isArray(item.tags) ? item.tags : []).map((tag) => text(tag).toLowerCase())
  const joined = [text(item.title), text(item.excerpt), ...tags].join(' ').toLowerCase()
  let tagHit = 0
  for (const tag of tags) {
    if (!tag) continue
    if (joined.includes(tag) && terms.some((term) => tag.includes(term) || term.includes(tag))) tagHit += 1
  }
  const title = text(item.title).toLowerCase()
  const excerpt = text(item.excerpt).toLowerCase()
  return tagHit * 3 + hitsIn(title, grams) * 2 + hitsIn(excerpt, grams) * 1
}

/** 目录条目 → 摘要（两段式第一段：只给「哪本、哪篇、一句摘要、标签」，不给正文）。 */
export function knowledgeSummaryOf(item) {
  return {
    libraryId: text(item?.libraryId),
    libraryName: text(item?.libraryName || item?.libraryId),
    documentRef: text(item?.documentRef ?? item?.ref),
    title: text(item?.title),
    tags: (Array.isArray(item?.tags) ? item.tags : []).slice(0, 6).map(text),
    excerpt: clip(item?.excerpt, 120)
  }
}

/**
 * 召回：目录条目按 query 打分 → 过滤 0 分 → 同分按 title/documentRef 升序 → 取前 limit。
 * 确定性、零依赖；空 query 返回空（不拿整柜书糊上下文）。
 */
export function rankKnowledgeItems(items, query, { limit = KNOWLEDGE_LIMITS.recallLimit } = {}) {
  const terms = knowledgeTerms(query)
  if (!terms.length) return []
  const grams = bigrams(terms)
  const pool = Array.isArray(items) ? items.filter((item) => item && (item.title || item.documentRef)) : []
  return pool
    .map((item, index) => ({ item, index, score: scoreKnowledgeItem(item, terms, grams) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const ak = `${text(a.item.libraryId)}:${text(a.item.documentRef ?? a.item.ref)}`
      const bk = `${text(b.item.libraryId)}:${text(b.item.documentRef ?? b.item.ref)}`
      if (ak !== bk) return ak < bk ? -1 : 1
      return a.index - b.index
    })
    .slice(0, Math.max(1, Math.trunc(Number(limit)) || KNOWLEDGE_LIMITS.recallLimit))
    .map(({ item, score }) => ({ ...knowledgeSummaryOf(item), score: Math.round(score * 100) / 100 }))
}

/** 读原文的分段：offset + maxChars，回 {text,total,offset,nextOffset,hasMore}（超长不静默丢，给续读位）。 */
export function sliceKnowledgeText(body, { offset = 0, maxChars = KNOWLEDGE_LIMITS.readChars } = {}) {
  const all = codePoints(body)
  const start = Math.max(0, Math.min(all.length, Math.trunc(Number(offset)) || 0))
  const size = Math.max(200, Math.min(4000, Math.trunc(Number(maxChars)) || KNOWLEDGE_LIMITS.readChars))
  const part = all.slice(start, start + size)
  const hasMore = start + part.length < all.length
  return {
    text: part.join(''),
    total: all.length,
    offset: start,
    nextOffset: hasMore ? start + part.length : null,
    hasMore
  }
}

/**
 * 主编单 `knowledge` 字段归一：只留 {libraryId, documentRef, title, points[], revision}。
 * 缺 libraryId/documentRef 的条目丢掉（没有出处的「知识」等于模型自己的编造，不入单）。
 */
export function normalizeKnowledgeNotes(raw) {
  const rows = Array.isArray(raw) ? raw : []
  const out = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const libraryId = text(row.libraryId).trim()
    const documentRef = text(row.documentRef).trim()
    if (!libraryId || !documentRef) continue
    const points = (Array.isArray(row.points) ? row.points : (row.point !== undefined ? [row.point] : []))
      .map((item) => text(item).trim()).filter(Boolean)
    const title = text(row.title).trim() || documentRef
    const revision = text(row.revision ?? row.contentRevision).trim()
    out.push({ libraryId, documentRef, title, ...(points.length ? { points } : {}), ...(revision ? { revision } : {}) })
    if (out.length >= KNOWLEDGE_LIMITS.notesMax) break
  }
  return out
}

/** 主编单分发合并：同 (libraryId, documentRef) 只留一条，points 去重合并、顺序保先出现的。 */
export function mergeKnowledgeNotes(lists) {
  const byKey = new Map()
  for (const list of Array.isArray(lists) ? lists : []) {
    for (const row of normalizeKnowledgeNotes(list)) {
      const key = `${row.libraryId}\u0000${row.documentRef}`
      const prev = byKey.get(key)
      if (!prev) { byKey.set(key, { ...row, points: [...(row.points || [])] }); continue }
      const points = [...new Set([...(prev.points || []), ...(row.points || [])])]
      byKey.set(key, { ...prev, points, ...(row.revision ? { revision: row.revision } : {}) })
    }
  }
  return [...byKey.values()].slice(0, KNOWLEDGE_LIMITS.notesMax)
}

/**
 * 按作品体裁/题材挑书：libraries 来自 catalog 的逐库诊断（libraryId/libraryName/classification）。
 * 命中（名称或分类里出现 token，子串双向）→ 返回命中的 libraryId 列表；一个都没命中返回空数组
 * （调用方据此不筛，保留全部已装库）。轻量版：不做作品级引用配置。
 */
export function pickGenreLibraries(libraries, tokens) {
  const terms = (Array.isArray(tokens) ? tokens : [])
    .map((item) => text(item).trim().toLowerCase())
    .filter((item) => item && item !== '*')
  if (!terms.length) return []
  const ids = []
  for (const lib of Array.isArray(libraries) ? libraries : []) {
    const cls = lib?.classification && typeof lib.classification === 'object' ? lib.classification : {}
    const hay = [lib?.libraryId, lib?.libraryName, cls.category, ...(Array.isArray(cls.categories) ? cls.categories : [])]
      .map((part) => text(part).toLowerCase()).join(' ')
    if (!hay.trim()) continue
    if (terms.some((term) => hay.includes(term) || (hay.length >= 2 && term.includes(hay.trim())))) ids.push(text(lib?.libraryId))
  }
  return [...new Set(ids.filter(Boolean))]
}

export { KNOWLEDGE_LIMITS }
