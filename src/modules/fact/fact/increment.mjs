/**
 * OS-267 事实增量回写——纯计算层（零 I/O、零网络）。
 *
 * 输入是「模型抽取结果」与「当前事实条目／wiki 旁证」，输出只进待确认卡：
 *   · 条目构造走 fact.data/v3 现有 schema 词表；
 *   · hypothesis 收束只调 domain.resolveHypothesisEntry（OS-263 唯一收束函数）；
 *   · 对账是确定性的（决策 18-③）：模型只抽取，不裁判；只提示，不写数据。
 */
import { createHash } from 'node:crypto'
import { FACT_SCHEMA, DRAMATIC_FUNCTIONS, WORLDVIEW_SLOTS } from './domain/vocabulary.js'
import { stableEntryId } from './domain/stableId.js'
import { resolveHypothesisEntry } from './domain/hypothesis.js'

const text = (value) => String(value ?? '').trim()
const list = (value) => (Array.isArray(value) ? value : [])

export function hashOf(value) {
  return createHash('sha1').update(String(value ?? '')).digest('hex').slice(0, 16)
}

function provenanceOf({ domain, chapter, extractor = 'fact-increment@1' }) {
  return {
    mode: 'author',
    book: domain,
    chapters: [chapter],
    scenes: [],
    extractor
  }
}

function fingerprint() {
  return { vec: null, metrics: {} }
}

function entryId({ layer, domain, slot = '', name }) {
  return stableEntryId({ layer, domain, slot, name })
}

/** 世界观条目：slot 必须落词表；unknown 落 other（不发明新槽位）。 */
function worldviewEntry({ domain, chapter, row }) {
  const name = text(row?.name || row?.title)
  if (!name) return null
  const requested = text(row?.slot)
  const slot = WORLDVIEW_SLOTS[requested] ? requested : 'other'
  return {
    schema: FACT_SCHEMA,
    id: row?.id || entryId({ layer: 'worldview', domain, slot, name }),
    layer: 'worldview',
    name,
    domain,
    slot,
    definition: text(row?.definition || row?.summary || row?.text) || name,
    status: 'proposed',
    provenance: provenanceOf({ domain, chapter }),
    fingerprint: fingerprint(),
    ...(row?.aliases ? { aliases: list(row.aliases).map(text).filter(Boolean) } : {}),
    ...(row?.readerCognition ? { readerCognition: row.readerCognition } : {})
  }
}

function characterEntry({ domain, chapter, row }) {
  const name = text(row?.name || row?.title)
  if (!name) return null
  return {
    schema: FACT_SCHEMA,
    id: row?.id || entryId({ layer: 'character', domain, name }),
    layer: 'character',
    name,
    domain,
    status: 'proposed',
    provenance: provenanceOf({ domain, chapter }),
    fingerprint: fingerprint(),
    ...(row?.readerCognition ? { readerCognition: row.readerCognition } : {}),
    ...(row?.knowledge ? { knowledge: row.knowledge } : {})
  }
}

function plotEntry({ domain, chapter, row }) {
  const name = text(row?.name || row?.title || row?.text)
  if (!name) return null
  const fn = text(row?.function)
  const causes = list(row?.causes).map(text).filter(Boolean)
  return {
    schema: FACT_SCHEMA,
    id: row?.id || entryId({ layer: 'plot', domain, name }),
    layer: 'plot',
    name,
    domain,
    status: 'proposed',
    provenance: provenanceOf({ domain, chapter }),
    fingerprint: fingerprint(),
    ...(row?.hypothesis ? { hypothesis: true, open: row.open !== false, seededAt: chapter } : {}),
    ...(row?.resolvedAt !== undefined ? { resolvedAt: row.resolvedAt } : {}),
    ...(causes.length ? { causes } : {}),
    ...(DRAMATIC_FUNCTIONS.includes(fn) ? { function: fn } : {}),
    ...(row?.readerCognition ? { readerCognition: row.readerCognition } : {})
  }
}

/** enrich 旁证（wiki.foreshadows[]/threads[]）→ 建议 hypothesis 条目；enrich 产物本身不改。 */
export function enrichCandidates({ wiki = {}, domain, chapter } = {}) {
  const items = [
    ...list(wiki.foreshadows).map((row) => ({ ...row, _kind: 'foreshadow' })),
    ...list(wiki.causalGraph?.threads).map((row) => ({ ...row, _kind: 'thread' })),
    ...list(wiki.threads).map((row) => ({ ...row, _kind: 'thread' }))
  ]
  const out = []
  for (const row of items) {
    const name = text(row.text || row.name || row.title || row.description)
    if (!name) continue
    const closed = /^(closed|resolved|done|已了结|已收束)$/iu.test(text(row.status))
    const resolvedAt = closed ? (Number.isInteger(row.byChapter) ? row.byChapter : text(row.byChapter) || chapter) : undefined
    out.push({
      schema: FACT_SCHEMA,
      id: entryId({ layer: 'plot', domain, name }),
      layer: 'plot',
      name,
      domain,
      status: 'proposed',
      hypothesis: true,
      open: !closed,
      seededAt: Number.isInteger(row.chapter) ? row.chapter : chapter,
      ...(resolvedAt !== undefined ? { resolvedAt } : {}),
      provenance: provenanceOf({ domain, chapter, extractor: 'enrich-wiki@1' }),
      fingerprint: fingerprint(),
      ...(row.target ? { relationTarget: text(row.target) } : {}),
      ...(row._kind ? { sourceKind: row._kind } : {})
    })
  }
  return out
}

/** 确定性对账：三类疑似问题只在卡上提示，绝不改数据。 */
export function reconcileIncrement({ existing = [], newEntries = [], revealed = [], resolved = [], edges = [] } = {}) {
  const warnings = []
  const byName = new Map(list(existing).map((entry) => [text(entry?.name), entry]))
  const newNames = new Set(list(newEntries).map((entry) => text(entry?.name)))
  const known = (name) => byName.has(name) || newNames.has(name)

  for (const name of list(revealed).map(text).filter(Boolean)) {
    if (!known(name)) warnings.push({ kind: 'pov-leak', target: name, message: `疑似穿帮：本章揭示「${name}」，但账本里查不到它` })
  }
  for (const item of list(resolved)) {
    const name = text(item?.name || item?.target || item)
    if (!name) continue
    const entry = byName.get(name)
    if (!entry) warnings.push({ kind: 'resolve-missing', target: name, message: `疑似穿帮：正文了结「${name}」，账本里没有这条悬念` })
    else if (entry.open !== false) warnings.push({ kind: 'resolve-open', target: name, message: `正文看似了结「${name}」，账本仍是 open` })
  }
  for (const edge of list(edges)) {
    for (const ref of list(edge?.refs || edge?.nodes).map(text).filter(Boolean)) {
      if (!known(ref)) warnings.push({ kind: 'unknown-ref', target: ref, message: `因果边引用了账本里没有的实体「${ref}」` })
    }
  }
  return warnings
}

/**
 * 抽取结果 → 待确认卡的 entries。
 * 去重：同一 stable id 已存在或同一卡内重复都不再生成；「别名＋正文 hash」另算指纹。
 */
export function buildIncrementEntries({ extraction = {}, existing = [], wiki = {}, domain, chapter = 0 } = {}) {
  const seen = new Set(list(existing).map((entry) => text(entry?.id)))
  const aliasSeen = new Set(list(existing).flatMap((entry) => [text(entry?.name), ...list(entry?.aliases).map(text)]).filter(Boolean))
  const sourceHash = hashOf(JSON.stringify({ extraction, chapter, domain }))
  const out = []
  const add = (entry) => {
    if (!entry || seen.has(entry.id)) return
    const alias = text(entry.name)
    if (aliasSeen.has(alias)) return
    seen.add(entry.id)
    aliasSeen.add(alias)
    out.push({ ...entry, provenance: { ...entry.provenance, operationTag: sourceHash } })
  }
  // 收束是「更新既有条目」：不能走新建的去重闸，否则也没法更新本人。
  const upsert = (entry) => {
    if (!entry) return
    const index = out.findIndex((item) => item.id === entry.id)
    if (index >= 0) out[index] = entry
    else { seen.add(entry.id); out.push(entry) }
  }

  for (const row of list(extraction.entities)) add(worldviewEntry({ domain, chapter, row }))
  for (const row of list(extraction.characters)) add(characterEntry({ domain, chapter, row }))
  for (const row of list(extraction.events)) add(plotEntry({ domain, chapter, row }))
  for (const row of list(extraction.hypotheses)) add(plotEntry({ domain, chapter, row: { ...row, hypothesis: true } }))
  for (const row of enrichCandidates({ wiki, domain, chapter })) add(row)

  // 了结走唯一收束函数：只收已存在的 hypothesis 条目，绝不自行写 open/resolvedAt。
  for (const row of list(extraction.resolved)) {
    const name = text(row?.name || row?.target || row)
    const found = list(existing).find((entry) => text(entry?.name) === name && entry.layer === 'plot' && entry.hypothesis === true)
    if (!found) continue
    upsert(resolveHypothesisEntry(found, row?.at ?? chapter))
  }

  const warnings = reconcileIncrement({
    existing,
    newEntries: out,
    revealed: extraction.revealed,
    resolved: extraction.resolved,
    edges: extraction.causalEdges
  })
  return { entries: out, warnings, sourceHash }
}

export const INCREMENT_EXTRACT_SYSTEM_PROMPT = [
  '你是小说事实增量抽取器。只输出 JSON，不写叙述。',
  '输入是本章正文与现有事实条目索引，输出字段：',
  '{"entities":[],"characters":[],"events":[],"hypotheses":[],"resolved":[],"revealed":[],"causalEdges":[]}',
  '1) events 每条带 name/text/function/causes（function 只能取：推进/转折/揭示/压制/缓冲/铺垫/人物）；',
  '2) revealed＝本章向读者揭示的事实名；resolved＝本章了结的 hypothesis 名（可带 at）；',
  '3) causalEdges 每条带 refs 数组；',
  '4) 所有判断给章号依据；引用原文≤40 字；区分原文事实/合理推断/暂时无法确认。'
].join('\n')
