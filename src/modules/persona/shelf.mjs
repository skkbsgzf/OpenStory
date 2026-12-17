/**
 * OS-319b 人格书架（persona.shelf@1）：`query({owner, kind, q, limit})` 的只读实现。
 *
 * 设计口径（规划底稿 §3）：recall_persona 与 recall_knowledge 收进同一个「书架」抽象——
 * 同一个 query，只是缺省 owner 不同（人格库＝persona:<id>；知识库＝全局已启用库，
 * owner 为 null 或 workflow:<bookId>）。书架本身只做「owner 过滤 + kind 过滤 + 场景词打分 + 限幅」，
 * 不写盘、不联网；读旧 JSON 双读直接复用 personaStore.list（Markdown 为源、旧 JSON 缺 id 才补读）。
 *
 * 归属隔离是硬口径：传了 owner 就必须只回这个 owner 的篇目，跨 owner 一律不进结果。
 */
import { list as storeList, PERSONA_KINDS } from './personaStore.mjs'

const text = (value) => String(value ?? '')
const SPLIT_RE = /[\s,，。、；;：:？?！!「」『』"'“”‘’（）()【】\[\]…·—\-_/\\|]+/u

function termsOf(query) {
  return text(query).toLowerCase().replace(/\s+/gu, ' ').trim().split(SPLIT_RE).filter(Boolean)
}

function gramsOf(terms) {
  const set = new Set()
  for (const term of terms) {
    set.add(term)
    const chars = Array.from(term)
    for (let i = 0; i < chars.length - 1; i += 1) set.add(chars[i] + chars[i + 1])
  }
  return [...set]
}

/** owner 过滤：undefined＝不限；null＝全局/workflow 域；字符串＝精确匹配。 */
export function matchesOwner(item, owner) {
  if (owner === undefined) return true
  // 旧 JSON 兼容层只有 from:[owner] 没有 owner 字段（personaStore.loadLegacyItems），
  // 缺 owner 时从 from 取第一项，避免双读条目被误判成别的归属。
  const actual = item?.owner ?? (Array.isArray(item?.from) && item.from.length ? item.from[0] : undefined)
  if (owner === null) return actual === null || actual === undefined || text(actual).startsWith('workflow:')
  return text(actual) === text(owner)
}

function score(item, terms, grams) {
  const joined = text(item?.title) + ' ' + text(item?.digest) + ' ' + text(item?.body ?? item?.detail) + ' ' + text(item?.use)
  const norm = joined.toLowerCase()
  const tags = Array.isArray(item?.tags) ? item.tags.map((tag) => text(tag).toLowerCase()) : []
  let points = 0
  for (const tag of tags) {
    if (tag && (norm.includes(tag) || terms.some((term) => term.length >= 2 && (tag.includes(term) || term.includes(tag))))) points += 3
  }
  for (const gram of grams) {
    if (!gram) continue
    if (text(item?.title).toLowerCase().includes(gram)) points += 2
    if (text(item?.use).toLowerCase().includes(gram)) points += 1
    if (text(item?.digest).toLowerCase().includes(gram)) points += 1
    if (text(item?.body ?? item?.detail).toLowerCase().includes(gram)) points += 0.5
  }
  return Math.round(points * 100) / 100
}

function clampLimit(limit, fallback = 3, max = 50) {
  const n = Number(limit)
  const base = Number.isFinite(n) ? Math.trunc(n) : fallback
  return Math.min(max, Math.max(1, base))
}

/**
 * 书架查询（只读）。
 * @param {object} input
 * @param {string} [input.root]        库根；有则读 Markdown 源+旧 JSON 双读
 * @param {string} [input.id]          人格 id（缺省 xiaoman）
 * @param {string|null} [input.owner]  undefined＝不限；null＝全局/workflow；字符串＝精确
 * @param {string} [input.kind]        kind 硬过滤（persona 域用 PERSONA_KINDS 校验）
 * @param {string} [input.q]           场景词
 * @param {number} [input.limit]       命中上限（1–50，缺省 3）
 * @param {Array} [input.items]        外部传入的篇目池（知识库目录复用同一抽象时可传）
 * @returns {Promise<object>}          { ok, hits, items, owner, kind, query, limit, counts }
 */
export async function query({
  root = '', id = 'xiaoman', owner, kind = '', q = '', limit = 3,
  items: supplied = null, includeLegacy = true, legacyRoot
} = {}) {
  const pid = text(id).trim()
  const wantKind = text(kind).trim()
  if (wantKind && !PERSONA_KINDS.includes(wantKind) && !supplied) {
    return { ok: false, code: 'PERSONA_KIND_INVALID', message: `kind 只能是：${PERSONA_KINDS.join('、')}`, kind: wantKind }
  }
  let pool
  if (Array.isArray(supplied)) {
    pool = supplied
  } else {
    const listed = await storeList(root, { id: pid, ...(wantKind ? { kind: wantKind } : {}), includeLegacy, legacyRoot })
    if (!listed.ok) return listed
    pool = listed.items
  }
  // owner 过滤先于一切——跨 owner 的篇目绝不进入打分与结果。
  const owned = (Array.isArray(pool) ? pool : []).filter((item) => matchesOwner(item, owner))
  const scoped = wantKind ? owned.filter((item) => text(item?.kind) === wantKind || text(item?.legacyKind) === wantKind) : owned
  const terms = termsOf(q)
  const grams = gramsOf(terms)
  const ranked = scoped.map((item, index) => ({
    item, index,
    score: terms.length ? score(item, terms, grams) : 0
  }))
  if (terms.length) {
    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return text(a.item?.id).localeCompare(text(b.item?.id)) || a.index - b.index
    })
  }
  const cap = clampLimit(limit)
  const picked = ranked.slice(0, cap)
  const hits = picked.filter((row) => terms.length === 0 || row.score > 0).map(({ item, score: points }) => ({
    id: text(item?.id),
    kind: text(item?.kind) || text(item?.legacyKind) || '',
    title: text(item?.title),
    digest: text(item?.digest ?? item?.body ?? item?.detail).slice(0, 80),
    tags: Array.isArray(item?.tags) ? item.tags.slice(0, 4) : [],
    owner: item?.owner ?? (Array.isArray(item?.from) && item.from.length ? item.from[0] : null),
    source: text(item?.source) || 'persona.shelf',
    score: points
  }))
  return {
    ok: true,
    owner: owner === undefined ? null : owner,
    ownerFilterApplied: owner !== undefined,
    kind: wantKind || null,
    query: text(q),
    limit: cap,
    hits,
    // 原条目（带 owner/kind 等字段）回传，供 recall_knowledge 的既有排序器复用同一过滤结果。
    items: picked.map(({ item }) => item),
    counts: { total: scoped.length, matched: hits.length }
  }
}

export const shelfCapability = Object.freeze({
  'persona.shelf': Object.freeze({ query })
})
