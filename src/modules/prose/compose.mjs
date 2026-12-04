/**
 * 备课包 v2（OS-265 三格＋OS-270 知识格）：写第 N 章之前的**有界上下文**——
 * 大纲格＋世界书格＋前情格＋知识格。
 *
 * 设计口径（工单 OS-265 / 计划 §四）：
 *   · 大纲格：`正文/大纲/part-NN.md` 的 `## 第N章` 一节（OS-260 文件布局，100 章一片），全量不裁；
 *   · 世界书格：图谱邻域（大纲里点到的条目 → 其双链邻域）→ tag 关联补足，≤8 条；
 *     `view='writer'`（默认）只放 firstChapter ≤ N 的条目（防剧透）；`view='author'` 全知，
 *     但**输出恒为 writer 全集 ＋ 未来条目**（只在补足后超 8 条时裁「未来条目」，不挤掉 writer 已有的）；
 *   · 前情格：目标书 `*.wiki.json` 的 `chapterSummaries` 按章拼到 N−1，≤2000 字；
 *     目标书没有 enrich 产物 → 用该书 fact 剧情事件标题兜底并标 `recap.degraded='no-enrich'`；
 *     wiki 有但 N 章之前没有摘要 → 同样 fact 兜底并标 `recap.degraded='no-summary'`。
 *
 * 预算口径（如实）：三格各有**独立预算**，不存在跨格共享总预算或优先级裁剪。
 *   大纲全量（不裁）；世界书 ≤8 条；前情 ≤2000 字。任一格超限按本格规则裁剪，
 *   并把自己的名字记进 `clipped[]`——`clipped[]` 只是**记账**，不表示「先裁谁再裁谁」。
 *
 * 边界（OS-195a）：
 *   · 本文件是 prose 内核件的一部分，只 import `node:` 与 `src/protocol/**`；
 *     不 import `src/modules/worldbook/`、`src/modules/chapters/` 或任何宿主实现
 *     （S2.1 静态边界门禁无白名单：跨模块 import 一律红）。
 *   · 大纲/世界书路径先过 `resolveInsideRoot` 做库根内校验；它挡 `..`/绝对路径/`.openstory`，
 *     **不解析符号链接或 Windows junction**（既有读侧共同缺口，见 LIMITATIONS）。
 *   · 备课包本体不落盘（可重算纯投影）；仅知识格的问答结果按「章 hash＋问题」落
 *     `.openstory/drafts/knowledge/`（OS-270 决策 10），正文变即失效并重问；
 *   · 知识格经宿主工具袋 `invokeEndpoint`（内部 `handlerFor('knowledgeAsk', root)`）
 *     分派端点，不 import knowledge-base 模块内部，也不 import 任何宿主实现；
 *   · 事实只读经 `fact.store` 能力句柄（activate 时注入），不自己拼 `故事源/` 路径。
 *
 * 世界书语义对齐：世界书工作面没有对外能力句柄，跨模块静态 import 被 S2.1 禁止，
 * 因此这里保留**只读最小投影**，但三处判定与 `worldbook/referenceStore.mjs` 逐条对齐：
 *   ① `maskCode`（围栏代码块＋行内码掩码）之后再扫链接与标签；
 *   ② 标签 = frontmatter tags ∪ 行内 `#tag`；
 *   ③ tag 笔记（`kind: tag`）只提供标签定义，不作为候选条目参与图谱节点/邻域。
 * 反例测试（`test/os265Compose.test.mjs`）直接拿 referenceStore 的 `maskCode`／
 * `extractInlineTags` 对本文件导出的同名实现做逐字对照，防止两边语义漂移。
 */
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { resolveInsideRoot } from '../../protocol/rootPath.mjs'
import { namingEntry } from '../../protocol/naming.mjs'
import { loadDraft, saveDraft } from '../../protocol/libState.mjs'

const PART_SIZE = 100
const MAX_WORLDBOOK_ENTRIES = 8
const MAX_RECAP_CHARS = 2000
const OUTLINE_DIR = '正文/大纲'
const WORLDBOOK_DIR = namingEntry('worldbook').dir
const FACT_DIR = namingEntry('storysource').dir
const NOTE_EXTENSIONS = Object.freeze(['.md', '.markdown', '.txt'])
const MAX_SCAN_DEPTH = 4
const MAX_EVENT_LABEL = 40
// OS-270：知识格独立预算——最多 2 问、每格 ≤1200 字；超限裁剪并记 clipped（照 trimNote 口径）。
const MAX_KNOWLEDGE_QUESTIONS = 2
const MAX_KNOWLEDGE_CHARS = 1200
/** 与 OS-264 问答草稿同一目录（`.openstory/drafts/knowledge/`），不另起模块名。 */
const KNOWLEDGE_DRAFT_MODULE = 'knowledge-base'
/** 考据标记：世界书 frontmatter `research: true`、tags/别名命中，或大纲点名这些词。 */
const RESEARCH_TAGS = Object.freeze(['考据', '官礼', '礼制', '典故', '形制', '官职', '礼仪'])

/** 格子预算（只读快照；工单决策 13：超限裁剪不报错，但裁剪要记账）。 */
export const COMPOSE_BUDGET = Object.freeze({
  outline: Object.freeze({ maxChars: null, note: '大纲节全量' }),
  worldbook: Object.freeze({ maxEntries: MAX_WORLDBOOK_ENTRIES }),
  recap: Object.freeze({ maxChars: MAX_RECAP_CHARS }),
  knowledge: Object.freeze({
    maxQuestions: MAX_KNOWLEDGE_QUESTIONS,
    maxChars: MAX_KNOWLEDGE_CHARS,
    note: '知识格 ≤2 问；本地词面匹配抽概念；结果按章 hash＋问题缓存'
  })
})

let handles = null

/**
 * 装载期注入：fact.store 句柄（只经能力句柄取事实链）；ask 是「经 handlerFor 分派
 * knowledgeAsk」的宿主适配（prose/index.mjs 从 context.host.invokeEndpoint 包好后注入）。
 * 未提供的字段保留旧值，便于测试只替换 ask 而不丢 store。
 */
export function setComposeHandles({ store, ask } = {}) {
  handles = Object.freeze({
    store: store === undefined ? handles?.store ?? null : store ?? null,
    ask: ask === undefined ? handles?.ask ?? null : ask ?? null
  })
}

function text(value) {
  return String(value ?? '')
}

function fail(code, message, details) {
  return { ok: false, code, message, ...(details ? { details } : {}) }
}

function partOf(chapter) {
  return Math.max(1, Math.ceil(chapter / PART_SIZE))
}

export function outlineFileOf(chapter) {
  return `${OUTLINE_DIR}/part-${String(partOf(chapter)).padStart(2, '0')}.md`
}

/**
 * `## 第N章` 一节；找不到标题返回 null，节内为空返回空串（标题存在＝取到了）。
 * 章号容忍前导零（`第01章` 与 `第1章` 同章）；右边界沿用 OS-260 的前缀匹配——
 * `## 第1章外传` 视为第 1 章（副标题不单独成章，见 LIMITATIONS 挂账）。
 */
export function outlineSectionOf(fullText, chapter) {
  const lines = text(fullText).replace(/\r\n?/gu, '\n').split('\n')
  const heading = new RegExp(`^##\\s*第\\s*0*${Number(chapter)}\\s*章`, 'u')
  const start = lines.findIndex((line) => heading.test(line))
  if (start < 0) return null
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s/u.test(lines[index])) { end = index; break }
  }
  return lines.slice(start + 1, end).join('\n').replace(/^\n+/u, '').replace(/\s+$/u, '')
}

async function readOutline(root, chapter) {
  const file = outlineFileOf(chapter)
  const resolved = resolveInsideRoot(root, file)
  if (!resolved.ok) return resolved
  let raw
  try {
    raw = await readFile(resolved.path, 'utf-8')
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { ok: true, outline: null, file }
    return fail('WRITE_PROTOCOL_IO_FAILED', `大纲读取失败：${text(error?.message || error)}`, { file })
  }
  const section = outlineSectionOf(raw, chapter)
  if (section === null) return { ok: true, outline: null, file }
  return {
    ok: true,
    file,
    outline: { chapter, part: partOf(chapter), file, text: section, chars: section.length }
  }
}

/* ---------- 世界书只读最小投影（语义对齐 referenceStore，见文件头） ---------- */

/**
 * 掩掉代码围栏与行内码——与 `worldbook/referenceStore.mjs:maskCode` 同一套正则。
 * 先掩后扫是 parse 顺序的关键；不掩会把代码示例里的 `[[链接]]`/`#标签` 当真。
 */
export function maskCodeLocal(source) {
  const raw = text(source)
  const blank = (chunk) => chunk.replace(/[^\n]/gu, ' ')
  return raw
    // 围栏代码块（``` 或 ~~~），跨行整段掩掉
    .replace(/(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2\3\s*(?=\n|$)/gu, (match) => blank(match))
    // 行内码
    .replace(/`[^`\n]+`/gu, (match) => blank(match))
}

/** 行内标签 tokenizer（与 referenceStore.extractInlineTags 同口径，先掩码后扫）。 */
const TAG_BODY = new RegExp('^#[^\\u2000-\\u206F\\u2E00-\\u2E7F\'!"#$%&()*+,.:;<=>?@^`{|}~[\\]\\\\\\s]+', 'u')

export function extractInlineTagsLocal(source) {
  const masked = maskCodeLocal(source)
  const found = new Set()
  for (let index = 0; index < masked.length; index += 1) {
    if (masked[index] !== '#') continue
    // 前一个字符必须是行首或空白
    if (index > 0 && !/\s/u.test(masked[index - 1])) continue
    const match = TAG_BODY.exec(masked.slice(index))
    if (!match) continue
    const body = match[0].slice(1)
    if (!body) continue
    if (/^\d+$/u.test(body)) continue // #123 不是标签
    found.add(body)
    index += match[0].length - 1
  }
  return [...found]
}

/** `[[目标]]` / `[[目标|显示]]` / `[[目标#标题]]` / `![[嵌入]]`（先掩码后扫）。 */
export function extractWikiLinksLocal(source) {
  const masked = maskCodeLocal(source)
  const links = []
  for (const match of masked.matchAll(/!?\[\[([^\]\n]+)\]\]/gu)) {
    const inner = match[1]
    const pipe = inner.indexOf('|')
    const targetPart = pipe === -1 ? inner : inner.slice(0, pipe)
    const hash = targetPart.indexOf('#')
    const target = (hash === -1 ? targetPart : targetPart.slice(0, hash)).trim()
    if (target) links.push(target)
  }
  return links
}

function unquote(value) {
  const raw = text(value).trim()
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1)
  }
  return raw
}

/** 最小 frontmatter 读取（只取 title/tags/tag/kind/firstChapter；不做格式校验、不写回）。 */
function parseNoteFrontmatter(source) {
  const raw = text(source).replace(/\r\n?/gu, '\n')
  if (!raw.startsWith('---\n')) return { data: {}, body: raw }
  const end = raw.indexOf('\n---', 4)
  if (end === -1) return { data: {}, body: raw }
  const block = raw.slice(4, end)
  const body = raw.slice(raw.indexOf('\n', end + 1) + 1 || raw.length)
  const data = {}
  const lines = block.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/u.exec(lines[index])
    if (!match) continue
    const key = match[1]
    const value = match[2].trim()
    if (value === '') {
      const items = []
      for (let next = index + 1; next < lines.length; next += 1) {
        const item = /^\s*-\s+(.*)$/u.exec(lines[next])
        if (!item) break
        items.push(unquote(item[1].trim()))
        index = next
      }
      if (items.length) data[key] = items
      continue
    }
    if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value.slice(1, -1).split(',').map((part) => unquote(part.trim())).filter(Boolean)
      continue
    }
    data[key] = unquote(value)
  }
  return { data, body }
}

function frontmatterTags(value) {
  if (!value) return []
  const list = Array.isArray(value) ? value : [value]
  return list
    .flatMap((item) => text(item).split(/[,，]/u))
    .map((item) => text(item).trim().replace(/^#/u, ''))
    .filter(Boolean)
}

function titleOf(data, body, relPath) {
  const fromMeta = text(data?.title).trim()
  if (fromMeta) return fromMeta
  const heading = /^#\s+(.+)$/mu.exec(text(body))
  if (heading) return heading[1].trim()
  return relPath.split('/').pop().replace(/\.(?:md|markdown|txt)$/iu, '')
}

function excerptOf(body) {
  const chunks = []
  for (const line of text(body).split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('>') || trimmed.startsWith('```')) continue
    chunks.push(trimmed.replace(/^[-*+]\s+/u, ''))
    if (chunks.join(' ').length > 120) break
  }
  const joined = chunks.join(' ').replace(/\s+/gu, ' ').trim()
  return joined.length > 120 ? `${joined.slice(0, 120)}…` : joined
}

async function listNoteFiles(root) {
  const base = resolveInsideRoot(root, WORLDBOOK_DIR)
  if (!base.ok) return []
  const out = []
  const walk = async (dir, depth) => {
    if (depth > MAX_SCAN_DEPTH) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) { await walk(abs, depth + 1); continue }
      if (!entry.isFile()) continue
      if (!NOTE_EXTENSIONS.some((ext) => entry.name.toLowerCase().endsWith(ext))) continue
      out.push(relative(base.path, abs).split(sep).join('/'))
    }
  }
  await walk(base.path, 0)
  return out
}

async function scanWorldbookNotes(root) {
  const notes = []
  for (const rel of await listNoteFiles(root)) {
    const resolved = resolveInsideRoot(root, `${WORLDBOOK_DIR}/${rel}`)
    if (!resolved.ok) continue
    let raw
    try { raw = await readFile(resolved.path, 'utf-8') } catch { continue }
    const { data, body } = parseNoteFrontmatter(raw)
    const firstChapter = Number.isFinite(Number(data.firstChapter)) && Number(data.firstChapter) >= 0
      ? Number(data.firstChapter)
      : 0
    // 标签＝frontmatter ∪ 行内（先掩码，代码示例里的 #tag 不算）。
    const tags = [...new Set([...frontmatterTags(data.tags ?? data.tag), ...extractInlineTagsLocal(body)])]
    // OS-270：概念抽取的召回用条目名＋别名；考据标记让官礼/考据类场景优先问考据。
    const aliases = [...new Set(frontmatterTags(data.aliases ?? data.alias).filter(Boolean))]
    const research = data.research === true || text(data.research).trim().toLowerCase() === 'true'
      || tags.some((tag) => RESEARCH_TAGS.includes(tag))
    notes.push({
      path: `${WORLDBOOK_DIR}/${rel}`,
      rel,
      title: titleOf(data, body, rel),
      aliases,
      tags,
      research,
      firstChapter,
      isTagNote: text(data.kind).trim().toLowerCase() === 'tag',
      links: extractWikiLinksLocal(body),
      excerpt: excerptOf(body)
    })
  }
  return notes
}

/** 双链邻域（无向；只认世界书内部，tag 笔记与产物/条目链接不参与——同 referenceStore）。 */
function buildAdjacency(notes) {
  const byKey = new Map()
  for (const note of notes) {
    if (note.isTagNote) continue
    const rel = text(note.rel)
    if (note.title) byKey.set(note.title, note)
    if (rel) {
      byKey.set(rel, note)
      byKey.set(rel.replace(/\.(?:md|markdown|txt)$/iu, ''), note)
    }
    if (note.path) byKey.set(note.path, note)
  }
  const adjacency = new Map(notes.map((note) => [note.path, new Set()]))
  for (const note of notes) {
    if (note.isTagNote) continue
    for (const target of note.links) {
      const hit = byKey.get(target) ?? byKey.get(target.replace(/\.(?:md|markdown|txt)$/iu, ''))
      if (!hit || hit.path === note.path) continue
      adjacency.get(note.path)?.add(hit.path)
      adjacency.get(hit.path)?.add(note.path)
    }
  }
  return adjacency
}

/**
 * 候选序列表（未截断）。`limitChapter=true` 只从「首现章 ≤ N」的条目里挑（writer 视角），
 * false 时全量（author 视角）。邻域与 tag 关联都按同一可见池取，避免「作者看得见未来条目，
 * 但未来邻域被 writer 池挡住」的错位。
 */
function worldbookCandidates(notes, { outlineText, chapter, limitChapter }) {
  const pool = limitChapter
    ? notes.filter((note) => (Number(note.firstChapter) || 0) <= chapter)
    : notes
  const byPath = new Map(pool.map((note) => [note.path, note]))
  const outline = text(outlineText)
  const seeds = pool
    .filter((note) => note.title && outline.includes(note.title))
    .sort((left, right) => outline.indexOf(left.title) - outline.indexOf(right.title)
      || left.title.localeCompare(right.title, 'zh-Hans-CN'))

  const considered = []
  const seen = new Set()
  const consider = (note, reason) => {
    if (!note || seen.has(note.path)) return
    seen.add(note.path)
    considered.push({ note, reason })
  }

  if (seeds.length) {
    for (const seed of seeds) consider(seed, 'outline')
    const adjacency = buildAdjacency(notes)
    const neighbors = new Set()
    for (const seed of seeds) {
      for (const path of adjacency.get(seed.path) ?? []) neighbors.add(path)
    }
    for (const path of [...neighbors].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))) {
      consider(byPath.get(path), 'graph')
    }
    const seedTags = new Set(seeds.flatMap((seed) => seed.tags))
    const tagged = pool
      .filter((note) => !seen.has(note.path) && note.tags.some((tag) => seedTags.has(tag)))
      .map((note) => ({ note, overlap: note.tags.filter((tag) => seedTags.has(tag)).length }))
      .sort((left, right) => right.overlap - left.overlap
        || (Number(right.note.firstChapter) || 0) - (Number(left.note.firstChapter) || 0)
        || left.note.title.localeCompare(right.note.title, 'zh-Hans-CN'))
    for (const item of tagged) consider(item.note, 'tag')
  } else {
    const recents = [...pool].sort((left, right) => (Number(right.firstChapter) || 0) - (Number(left.firstChapter) || 0)
      || left.title.localeCompare(right.title, 'zh-Hans-CN'))
    for (const note of recents) consider(note, 'recent')
  }
  return considered
}

/**
 * 世界书格选条。**不变量**：`author` 的输出恒包含 `writer` 的全部条目（按 path）；
 * 补足的「未来条目」只在 writer 不足 8 条时进得来，超预算先裁未来条目，不挤掉 writer 已有的。
 *
 * 大纲点名的条目 → 其双链邻域 → 同 tag 条目补足；大纲未点名时退化为「已可见条目按首现章倒序」。
 */
export function selectWorldbook(notes, { outlineText = '', chapter, view = 'writer' } = {}) {
  const all = (Array.isArray(notes) ? notes : []).filter((note) => !note.isTagNote)
  const writerCandidates = worldbookCandidates(all, { outlineText, chapter, limitChapter: true })
  const writerChosen = writerCandidates.slice(0, MAX_WORLDBOOK_ENTRIES)

  let chosen = writerChosen
  // 候选池 = writer 候选 ∪ author 候选（按 path 去重）。author 视角看的是同一批条目加上未来条目，
  // 账目必须报这个并集，否则会出现 count(8) > candidates(1) 这种自相矛盾的响应。
  let candidates = writerCandidates.length
  if (view === 'author') {
    const authorCandidates = worldbookCandidates(all, { outlineText, chapter, limitChapter: false })
    const chosenPaths = new Set(writerChosen.map((item) => item.note.path))
    const extras = authorCandidates.filter((item) => !chosenPaths.has(item.note.path))
    chosen = [...writerChosen, ...extras].slice(0, MAX_WORLDBOOK_ENTRIES)
    const pool = new Set([...writerCandidates, ...authorCandidates].map((item) => item.note.path))
    candidates = pool.size
  }

  return {
    entries: chosen.map(({ note, reason }) => ({
      path: note.path,
      title: note.title,
      tags: note.tags,
      firstChapter: note.firstChapter,
      excerpt: note.excerpt,
      reason
    })),
    count: chosen.length,
    candidates,
    clipped: candidates > MAX_WORLDBOOK_ENTRIES
  }
}

/* ---------- 前情格 ---------- */

function factStoreOf(root) {
  if (!handles?.store?.createFactFileStore) return null
  try { return handles.store.createFactFileStore({ root }) } catch { return null }
}

/** 库内全部事实条目（只读；可用于书名解析与按书过滤）。 */
function listFactEntries(store) {
  try {
    const listed = store.list({})
    return listed?.ok && Array.isArray(listed.entries) ? listed.entries : []
  } catch {
    return []
  }
}

function bookIdsOf(entries) {
  return [...new Set(entries.map((entry) => text(entry?.bookId).trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

/** 章锚点：整数章号，或 `{ chapter }` 对象；`{ round }` 不是章锚点。 */
function anchorChapterOf(value) {
  if (Number.isInteger(value)) return value
  if (value && typeof value === 'object' && Number.isInteger(value.chapter)) return value.chapter
  return null
}

/**
 * 计划中的伏笔债（OS-272）：`layer=plot && hypothesis && planned` 的条目，挂载章等于目标章。
 * 挂载章优先级：`entry.chapter` → `entry.seededAt`（章对象或数字）→ `entry.provenance.chapters[0]`。
 * 只读投影：不改 status 枚举、不改 text、不触碰三格预算。
 */
function plannedDebtsOf(entries, chapterNo) {
  const debts = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || entry.layer !== 'plot' || entry.hypothesis !== true || entry.planned !== true) continue
    const seededAt = entry.seededAt
    const chapter = anchorChapterOf(entry.chapter) ?? anchorChapterOf(seededAt)
      ?? anchorChapterOf(entry.provenance?.chapters?.[0])
    if (chapter !== chapterNo) continue
    debts.push({ id: text(entry.id), name: text(entry.name), chapter, seededAt: seededAt ?? null })
  }
  return debts
}

/**
 * 库内事实书 id（按 `故事源/<id>.json` 文件名枚举）。
 * 与条目推导互补：零条目的书也算「存在」，这样「一本有书没条目、一本有条目」的库
 * 不会因为只看到后者而被误判成「只有一本书」。
 *
 * 判定规则与 `src/modules/fact/fact/books.mjs` 的 `isFactBookFileName` 等价（纯函数按 S2.1
 * 不能跨模块 import，故此处等价实现，由 os265 测试对照钉死）：
 *   · 必须是真实文件（同名目录不算）
 *   · 排除 `.wiki.json`、`.operations`
 *   · 排除旧库旁路档 `拆解汇总.json`／`拆解索引.json`（旧库整目录搬进 `故事源/` 后会原样留下）
 */
async function listBookIds(root) {
  let names = []
  try { names = await readdir(join(root, FACT_DIR), { withFileTypes: true }) } catch { return [] }
  const out = []
  for (const item of names) {
    if (!item.isFile()) continue
    const name = item.name
    const lower = name.toLowerCase()
    if (!lower.endsWith('.json')) continue
    if (lower.endsWith('.wiki.json')) continue
    if (lower.includes('.operations')) continue
    // 点开头的隐藏档（如编辑器临时档、`.hidden.json`）不是书
    if (name.startsWith('.')) continue
    if (name === '拆解汇总.json' || name === '拆解索引.json') continue
    out.push(name.replace(/\.json$/u, ''))
  }
  return out.sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

/** 目标书的 chapterSummaries（只看目标书的 wiki，不混别的书）。 */
function chapterSummariesOf(store, bookId) {
  if (!store || !bookId) return []
  let wiki = null
  try { wiki = store.wikiGet({ bookId }) } catch { wiki = null }
  const list = Array.isArray(wiki?.wiki?.chapterSummaries) ? wiki.wiki.chapterSummaries : []
  const summaries = []
  const seen = new Set()
  for (const item of list) {
    const chapter = Number(item?.chapter)
    const summary = text(item?.summary).trim()
    if (!Number.isInteger(chapter) || chapter < 1 || !summary || seen.has(chapter)) continue
    seen.add(chapter)
    summaries.push({ chapter, title: text(item?.title).trim(), summary })
  }
  return summaries.sort((left, right) => left.chapter - right.chapter)
}

/** 事件标题：`title || content`，两者都有时取短的那个，再截到 40 字。 */
function eventLabelOf(event) {
  const candidates = [text(event?.title).trim(), text(event?.content).trim()].filter(Boolean)
  if (!candidates.length) return ''
  candidates.sort((left, right) => left.length - right.length)
  const label = candidates[0]
  return label.length > MAX_EVENT_LABEL ? `${label.slice(0, MAX_EVENT_LABEL)}…` : label
}

/**
 * fact 剧情事件标题兜底：只看目标书的 `status === 'adopted'` plot 条目；
 * 章锚点取 `min(validity.from, provenance.chapters, chapters)`，只收锚点 < N 的条目。
 *
 * 多章条目（如 `provenance.chapters: [2, 4]`）不能按最小章归位后把整条事件拼进来——
 * 那会把第 4 章的内容漏进「第 3 章之前」的前情（剧透）。所以：
 *   · 事件带整数 `chapter` 时按它裁（`< N` 才收）；
 *   · 事件不带章号且条目跨章时丢弃（宁少不剧透，不猜它属于哪一章）。
 * 文本用 `title || content` 里较短的那个。
 */
function plotFallbackRows(entries, chapter) {
  const rows = []
  for (const entry of entries) {
    if (text(entry?.layer) !== 'plot') continue
    if (text(entry?.status) !== 'adopted') continue
    const anchors = [
      entry?.validity?.from,
      ...(Array.isArray(entry?.provenance?.chapters) ? entry.provenance.chapters : []),
      ...(Array.isArray(entry?.chapters) ? entry.chapters : [])
    ].filter(Number.isInteger)
    if (!anchors.length) continue
    const no = Math.min(...anchors)
    if (no >= chapter) continue
    const multiChapter = new Set(anchors).size > 1
    const labels = (Array.isArray(entry.events) ? entry.events : [])
      // 事件自带章号：以它为准，只收 < N 的（不是 <= 归位章——归位章之后、N 之前的内容也该收）。
      // 不带章号：单章条目安全；跨章条目无法判定归属，丢弃以免剧透。
      .filter((event) => (Number.isInteger(event?.chapter) ? event.chapter < chapter : !multiChapter))
      .map(eventLabelOf)
      .filter(Boolean)
      .slice(0, 3)
    const name = text(entry.name).trim() || text(entry.fact).trim().slice(0, 24) || '剧情事件'
    rows.push({ chapter: no, line: `第${no}章「${name}」${labels.length ? `：${labels.join('、')}` : ''}` })
  }
  rows.sort((left, right) => left.chapter - right.chapter || left.line.localeCompare(right.line, 'zh-Hans-CN'))
  return rows
}

/** 超预算时保留最近章（写作第 N 章最需要的是最近发生的事），裁掉的部分记 clipped。 */
function budgetRows(rows, maxChars) {
  const lines = rows.map((row) => row.line)
  const joined = lines.join('\n')
  if (joined.length <= maxChars) return { rows: rows.slice(), text: joined, clipped: false }
  const kept = []
  let total = 0
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]
    const add = (kept.length ? 1 : 0) + line.length
    if (total + add > maxChars) {
      // 单行就超预算：截断这一行也留一条，保证「最近的一章」不因整行超长而整格空掉。
      if (!kept.length && line.length > maxChars) {
        kept.unshift({ chapter: rows[index].chapter, line: `${line.slice(0, Math.max(0, maxChars - 1))}…` })
      }
      break
    }
    kept.unshift({ chapter: rows[index].chapter, line })
    total += add
  }
  return { rows: kept, text: kept.map((row) => row.line).join('\n'), clipped: true }
}

/**
 * 前情格。`degraded` 按**目标书**判定：
 *   · 目标书没有 chapterSummaries → `no-enrich`（fact 兜底）；
 *   · 目标书有摘要但 N 章之前一条都没有 → `no-summary`（fact 兜底，仍如实标「摘要缺这一段的」）；
 *   · 有可用摘要 → 不标 degraded。
 */
function buildRecap(store, bookId, entries, chapter) {
  const bookEntries = bookId ? entries.filter((entry) => text(entry?.bookId).trim() === bookId) : []
  const summaries = chapterSummariesOf(store, bookId)
  const prior = summaries.filter((item) => item.chapter < chapter)
  if (prior.length) {
    const rows = prior.map((item) => ({
      chapter: item.chapter,
      line: `第${item.chapter}章${item.title ? `「${item.title}」` : ''}：${item.summary}`
    }))
    const budgeted = budgetRows(rows, MAX_RECAP_CHARS)
    return {
      clipped: budgeted.clipped,
      recap: {
        bookId: bookId ?? null,
        text: budgeted.text,
        chars: budgeted.text.length,
        chapters: [...new Set(budgeted.rows.map((row) => row.chapter))],
        source: 'wiki'
      }
    }
  }
  // 无可用摘要（没有 enrich 或摘要不覆盖 N 之前）：fact 兜底，并按原因区分 degraded。
  const fallback = budgetRows(plotFallbackRows(bookEntries, chapter), MAX_RECAP_CHARS)
  return {
    clipped: fallback.clipped,
    recap: {
      bookId: bookId ?? null,
      text: fallback.text,
      chars: fallback.text.length,
      chapters: [...new Set(fallback.rows.map((row) => row.chapter))],
      source: fallback.rows.length ? 'fact' : 'none',
      degraded: summaries.length ? 'no-summary' : 'no-enrich'
    }
  }
}

/* ---------- 知识格（OS-270）：本地抽概念 → ≤2 问 → 端点分派问答 → 按章 hash 缓存 ---------- */

/**
 * 概念抽取：本地词面匹配——世界书条目名（＋别名）对大纲文本做 indexOf，不调模型。
 * 命中按大纲出现次序排；同名条目只留一条（问什么是确定性规则，测试逐字钉住）。
 */
export function extractKnowledgeConcepts({ outlineText = '', notes = [] } = {}) {
  const outline = text(outlineText)
  const out = []
  const seen = new Set()
  for (const note of (Array.isArray(notes) ? notes : [])) {
    if (!note || note.isTagNote) continue
    const names = [note.title, ...(Array.isArray(note.aliases) ? note.aliases : [])]
      .map((name) => text(name).trim()).filter(Boolean)
    let hit = null
    for (const name of names) {
      const at = outline.indexOf(name)
      // 别名命中也算这个概念，但对外一律回条目标题（规范名），不让别名另起一个概念。
      if (at >= 0) { hit = { name: text(note.title).trim() || name, at }; break }
    }
    if (!hit || seen.has(hit.name)) continue
    seen.add(hit.name)
    out.push({ name: hit.name, at: hit.at, research: Boolean(note.research), path: text(note.path) })
  }
  return out.sort((left, right) => left.at - right.at || left.name.localeCompare(right.name, 'zh-Hans-CN'))
}

/**
 * 问什么（写死的确定性规则）：
 *   ① 命中的考据条目（或大纲点名考据词时的首个命中条目）→ 问形制/礼制/典故；
 *   ② 其余命中条目 → 问典籍记载与来历；
 *   ③ 无标记但命中多于 3 条 → 前后各半各问一问；
 *   ④ 命中 0 条 → 0 问（知识格空态，如实标注，不编问题）。
 * 两问上限由 MAX_KNOWLEDGE_QUESTIONS 截死；超限裁剪记账由 clipped 反映。
 */
export function buildKnowledgeQuestions({ outlineText = '', notes = [] } = {}) {
  const outline = text(outlineText)
  const concepts = extractKnowledgeConcepts({ outlineText: outline, notes })
  const outlineResearch = RESEARCH_TAGS.some((word) => outline.includes(word))
  const marked = concepts.filter((item) => item.research)
  // 考据条目优先；大纲点名考据词但没有标记条目时，让第一个命中概念占考据问，
  // 余下的仍走来历问——两问各问各的，不把全部概念挤进一问。
  const first = marked.length ? marked
    : outlineResearch ? concepts.slice(0, concepts.length > 1 ? 1 : concepts.length) : []
  const second = concepts.filter((item) => !first.includes(item))
  const namesOf = (list) => list.slice(0, 3).map((item) => item.name).join('、')
  const questions = []
  if (first.length) questions.push(`${namesOf(first)}的形制、礼制与典故有什么考据？`)
  if (second.length) questions.push(`${namesOf(second)}在典籍中有什么记载与来历？`)
  if (!questions.length && concepts.length > 3) {
    const half = Math.ceil(concepts.length / 2)
    questions.push(`${namesOf(concepts.slice(0, half))}在典籍中有什么记载与来历？`)
    questions.push(`${namesOf(concepts.slice(half))}的形制、礼制与典故有什么考据？`)
  }
  return {
    questions: questions.slice(0, MAX_KNOWLEDGE_QUESTIONS),
    concepts: concepts.map((item) => item.name),
    research: first.length > 0 || outlineResearch
  }
}

/** 章 hash：正文（大纲节）变即失效——hash 不入缓存键就一定会读到旧答案。 */
function knowledgeHashOf({ chapter, view, outlineText, concepts }) {
  return createHash('sha256').update(JSON.stringify({
    chapter, view, outline: text(outlineText), concepts
  })).digest('hex')
}

/**
 * 单问：先按「章 hash＋问题」读草稿；命中且 contentHash 一致才复用（不重调 ask）。
 * 正文变了 hash 就变，旧草稿一律不认，重新问并覆盖；失败不落缓存，下次仍可重试。
 */
async function askWithCache({ root, chapter, view, question, contentHash, ask }) {
  const questionHash = createHash('sha256').update(question).digest('hex').slice(0, 12)
  const id = `compose-${chapter}-${contentHash.slice(0, 16)}-${questionHash}`
  const loaded = await loadDraft(root, KNOWLEDGE_DRAFT_MODULE, id)
  if (loaded?.ok && loaded.draft?.meta?.compose === true && loaded.draft.meta.contentHash === contentHash) {
    const meta = loaded.draft.meta
    return {
      hit: true,
      result: {
        ok: true,
        answer: text(loaded.draft.text),
        citations: Array.isArray(meta.citations) ? meta.citations : [],
        evidence: Array.isArray(meta.evidence) ? meta.evidence : [],
        libraries: Array.isArray(meta.libraries) ? meta.libraries : [],
        noEvidence: meta.noEvidence === true,
        diagnostics: []
      }
    }
  }
  if (typeof ask !== 'function') {
    return { hit: false, result: { ok: false, code: 'KNOWLEDGE_UNAVAILABLE', message: '知识库端点未接入（知识格回空态）' } }
  }
  let result
  try {
    result = await ask(root, { query: question, scope: 'global', wait: true })
  } catch (error) {
    result = { ok: false, code: text(error?.code) || 'PLUGIN_DEGRADED', message: text(error?.message || error) }
  }
  if (result?.ok) {
    // 写盘失败不吞答案：知识格照常返回，下次因无缓存会重问（如实、可重试）。
    await saveDraft(root, {
      module: KNOWLEDGE_DRAFT_MODULE,
      id,
      text: text(result.answer),
      meta: {
        compose: true, chapter, view, contentHash, question,
        citations: Array.isArray(result.citations) ? result.citations : [],
        evidence: Array.isArray(result.evidence) ? result.evidence : [],
        libraries: Array.isArray(result.libraries) ? result.libraries : [],
        noEvidence: result.noEvidence === true
      }
    })
  }
  return { hit: false, result }
}

/** 知识格独立预算：超限先截断最后一条并记账，不报错、不跨格共享预算。 */
function budgetKnowledge(items, maxChars) {
  const kept = []
  let total = 0
  let clipped = false
  for (const item of items) {
    const line = `${item.question}\n${item.answer}`
    const add = (kept.length ? 1 : 0) + line.length
    if (total + add <= maxChars) {
      kept.push(item)
      total += add
      continue
    }
    clipped = true
    const separator = kept.length ? 1 : 0
    const questionCost = text(item.question).length + 1
    const remain = maxChars - total - separator - questionCost
    if (remain > 24 && text(item.answer).length > 24) {
      kept.push({ ...item, answer: `${text(item.answer).slice(0, remain - 1)}…` })
    }
    break
  }
  return {
    items: kept,
    chars: kept.map((item) => `${item.question}\n${item.answer}`).join('\n').length,
    clipped
  }
}

async function buildKnowledge({ root, chapter, view, outlineText, notes, ask }) {
  const { questions, concepts, research } = buildKnowledgeQuestions({ outlineText, notes })
  const contentHash = knowledgeHashOf({ chapter, view, outlineText, concepts })
  const base = {
    enabled: true, questions, concepts, research, items: [], count: 0,
    maxQuestions: MAX_KNOWLEDGE_QUESTIONS, contentHash, chars: 0,
    clipped: false, degraded: null, error: null, note: null
  }
  if (!questions.length) {
    return { ...base, degraded: 'no-concepts', note: '大纲未点名世界书条目，知识格空态（无概念可问）' }
  }
  const items = []
  let error = null
  for (const question of questions) {
    const { result } = await askWithCache({ root, chapter, view, question, contentHash, ask })
    if (!result?.ok) {
      error = { code: text(result?.code) || 'PLUGIN_DEGRADED', message: text(result?.message) || '知识库问答失败' }
      break
    }
    items.push({
      question,
      answer: text(result.answer),
      citations: Array.isArray(result.citations) ? result.citations : [],
      evidence: Array.isArray(result.evidence) ? result.evidence : [],
      noEvidence: result.noEvidence === true
    })
  }
  const budgeted = budgetKnowledge(items, MAX_KNOWLEDGE_CHARS)
  if (error) {
    return {
      ...base, items: budgeted.items, count: budgeted.items.length, chars: budgeted.chars,
      clipped: budgeted.clipped, degraded: 'knowledge-unavailable', error,
      note: `无考据（${error.code}）：${error.message}`
    }
  }
  return {
    ...base, items: budgeted.items, count: budgeted.items.length, chars: budgeted.chars,
    clipped: budgeted.clipped || questions.length > MAX_KNOWLEDGE_QUESTIONS
  }
}

/* ---------- 入口 ---------- */

/**
 * 组装备课包。纯投影：只读库内文件与 fact 句柄，不写盘、不缓存。
 *
 * 书名解析：显式 `bookId` 优先；没给时库里只有一本事实书就自动用它。
 * 库里多于一本却未指定 → **明确报错**（不静默挑一本）：备课包会喂给写章/分析，
 * 悄悄换书比报错更危险；调用方自己知道在替哪本书备课。
 *
 * @param {{ root: string, chapter: number, view?: 'writer'|'author', bookId?: string }} input
 */
export async function compose({ root, chapter, view, bookId } = {}) {
  const projectRoot = text(root).trim()
  if (!projectRoot) return fail('NO_LIBRARY', '备课包需要一个库根（root）')
  const chapterNo = Number(chapter)
  if (!Number.isSafeInteger(chapterNo) || chapterNo <= 0) {
    return fail('INVALID_ENTRY', 'chapter 必须是正整数章号', { chapter })
  }
  const wantedView = text(view).trim() || 'writer'
  if (wantedView !== 'writer' && wantedView !== 'author') {
    return fail('INVALID_ENTRY', 'view 只接受 writer 或 author', { view: wantedView })
  }

  const store = factStoreOf(projectRoot)
  const entries = store ? listFactEntries(store) : []
  const bookIds = [...new Set([...await listBookIds(projectRoot), ...bookIdsOf(entries)])]
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
  const requestedBook = text(bookId).trim()
  let resolvedBook = null
  if (requestedBook) {
    if (!bookIds.includes(requestedBook)) {
      return fail('NOT_FOUND', `故事源里没有这本书：${requestedBook}`, { bookId: requestedBook, books: bookIds })
    }
    resolvedBook = requestedBook
  } else if (bookIds.length === 1) {
    resolvedBook = bookIds[0]
  } else if (bookIds.length > 1) {
    return fail('INVALID_ENTRY', `库里有 ${bookIds.length} 本事实书，请用 bookId 指定备课包按哪本书生成`, { books: bookIds })
  }

  const outlineResult = await readOutline(projectRoot, chapterNo)
  if (!outlineResult.ok) return outlineResult

  const notes = await scanWorldbookNotes(projectRoot)
  const worldbook = selectWorldbook(notes, {
    outlineText: outlineResult.outline?.text ?? '',
    chapter: chapterNo,
    view: wantedView
  })
  const { recap, clipped: recapClipped } = buildRecap(store, resolvedBook, entries, chapterNo)
  const knowledge = await buildKnowledge({
    root: projectRoot, chapter: chapterNo, view: wantedView,
    outlineText: outlineResult.outline?.text ?? '', notes, ask: handles?.ask
  })

  const clipped = []
  if (recapClipped) clipped.push('recap')
  if (worldbook.clipped) clipped.push('worldbook')
  if (!outlineResult.outline) clipped.push('outline')
  if (knowledge.clipped) clipped.push('knowledge')

  // OS-272：大纲格带出挂在本章的计划债；大纲节缺失时 outline 仍为 null，不动既有形状。
  const plannedDebts = plannedDebtsOf(entries, chapterNo)
  return {
    ok: true,
    chapter: chapterNo,
    view: wantedView,
    ...(resolvedBook ? { bookId: resolvedBook } : {}),
    outline: outlineResult.outline ? { ...outlineResult.outline, plannedDebts } : null,
    worldbook: {
      entries: worldbook.entries,
      count: worldbook.count,
      candidates: worldbook.candidates,
      maxEntries: MAX_WORLDBOOK_ENTRIES,
      filtered: wantedView !== 'author'
    },
    recap,
    knowledge,
    budget: {
      outline: { maxChars: null, chars: outlineResult.outline?.chars ?? 0 },
      worldbook: { maxEntries: MAX_WORLDBOOK_ENTRIES, count: worldbook.count },
      recap: { maxChars: MAX_RECAP_CHARS, chars: recap.chars },
      knowledge: {
        enabled: true,
        maxQuestions: MAX_KNOWLEDGE_QUESTIONS,
        count: knowledge.count,
        maxChars: MAX_KNOWLEDGE_CHARS,
        chars: knowledge.chars
      }
    },
    clipped
  }
}
