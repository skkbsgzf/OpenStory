/** 机器级知识库清单、预览/确认、定制与元数据日志（OS-226）。 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, win32 } from 'node:path'
import { courtyardPath } from '../../protocol/courtyard.mjs'
import { atomicWriteFile } from '../../protocol/hostWrite.mjs'
import { canonicalKnowledgeRoot } from './knowledgePaths.mjs'
import { loadKnowledgeManifest, scanKnowledgeDocuments } from './knowledgeScanner.mjs'
import { validateKnowledgeBaseManifest } from './knowledgeManifest.mjs'
import { emptyKnowledgeIndex, validateKnowledgeIndexState } from './knowledgeIndexState.mjs'

export const KNOWLEDGE_LIBRARY_SPEC = 'openstory.knowledge-library@1'
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
/** OS-319a：只有 persona:<id> 自有库可经人格写路径写内容；其余库一律只读。 */
const PERSONA_OWNER_RE = /^persona:[A-Za-z0-9][A-Za-z0-9_-]*$/u
const text = (value) => String(value ?? '')
const previews = new Map()

/** owner 归一：旧清单没有该字段＝null；只认 `persona:<id>`，其余未知取值按既有规则丢弃。 */
function normalizeOwner(value) {
  const owner = typeof value === 'string' ? value.trim() : ''
  return PERSONA_OWNER_RE.test(owner) ? owner : null
}

/** 该库是否允许人格写路径落内容（非 persona: 前缀＝只读，拒收）。 */
export function personaWriteAllowed(record) {
  return !!record && typeof record.owner === 'string' && PERSONA_OWNER_RE.test(record.owner.trim())
}

export function knowledgeLibrariesPath(env = process.env) { return courtyardPath(env, 'openstory', 'knowledge-libraries.json') }
export function knowledgeHistoryDir(env = process.env) { return courtyardPath(env, 'openstory', 'knowledge', 'history') }
export function knowledgeLogDir(env = process.env) { return courtyardPath(env, 'openstory', 'knowledge', 'log') }
export function knowledgeCacheRoot(env = process.env) { return courtyardPath(env, 'openstory', 'knowledge', 'cache') }

function fail(code, message, details) { return { ok: false, code, message, ...(details ? { details } : {}) } }
function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function normalizedPath(value) { return text(value).replaceAll('\\', '/').replace(/\/+$/u, '').toLowerCase() }
function now() { return new Date().toISOString() }

function normalizeCustomization(value) {
  const input = plain(value) ? value : {}
  const retrieval = plain(input.retrieval) ? input.retrieval : {}
  return {
    displayName: text(input.displayName).trim(),
    description: text(input.description).trim(),
    tags: Array.isArray(input.tags) ? input.tags.map(text).filter(Boolean) : [],
    nodeMap: plain(input.nodeMap) ? Object.fromEntries(Object.entries(input.nodeMap).filter(([, v]) => typeof v === 'string')) : {},
    edgeMap: plain(input.edgeMap) ? Object.fromEntries(Object.entries(input.edgeMap).filter(([, v]) => typeof v === 'string')) : {},
    exclude: Array.isArray(input.exclude) ? input.exclude.map(text).filter(Boolean) : [],
    retrieval: {
      topK: Number.isInteger(retrieval.topK) && retrieval.topK > 0 && retrieval.topK <= 50 ? retrieval.topK : 6,
      minScore: Number.isFinite(retrieval.minScore) && retrieval.minScore >= 0 && retrieval.minScore <= 1 ? retrieval.minScore : 0.3,
      budgetChars: Number.isInteger(retrieval.budgetChars) && retrieval.budgetChars > 0 ? retrieval.budgetChars : 6000
    }
  }
}

export function normalizeKnowledgeLibraries(raw) {
  if (!plain(raw) || raw.schema !== KNOWLEDGE_LIBRARY_SPEC || raw.schemaVersion !== 1 || !Array.isArray(raw.libraries)) {
    return fail('KNOWLEDGE_LIBRARY_CORRUPT', '知识库清单形状损坏，拒绝覆盖')
  }
  const libraries = []
  const ids = new Set()
  const roots = new Set()
  for (const item of raw.libraries) {
    if (!plain(item) || typeof item.id !== 'string' || !ID_RE.test(item.id) || !text(item.root).trim()) return fail('KNOWLEDGE_LIBRARY_CORRUPT', '知识库清单条目形状损坏')
    if (ids.has(item.id)) return fail('KNOWLEDGE_LIBRARY_CORRUPT', `重复知识库 id：${item.id}`)
    const realKey = normalizedPath(item.realRoot || item.root)
    if (roots.has(realKey)) return fail('KNOWLEDGE_LIBRARY_CORRUPT', `重复知识库根：${item.root}`)
    ids.add(item.id)
    roots.add(realKey)
    libraries.push({
      id: item.id, name: text(item.name).trim(), description: text(item.description).trim(),
      source: ['seed', 'local'].includes(item.source) ? item.source : 'local',
      root: text(item.root), realRoot: text(item.realRoot || item.root), manifest: text(item.manifest || 'knowledge.base.json'),
      manifestSha256: text(item.manifestSha256), contentRevision: text(item.contentRevision), classification: knowledgeClassification({ classification: item.classification, manifest: item.manifest }), enabled: item.enabled !== false,
      fixture: item.fixture === true,
      owner: normalizeOwner(item.owner),
      createdAt: text(item.createdAt), updatedAt: text(item.updatedAt),
      customization: normalizeCustomization(item.customization),
      index: validateKnowledgeIndexState(item.index) ? { ...emptyKnowledgeIndex(), ...item.index } : emptyKnowledgeIndex()
    })
  }
  const active = raw.activeLibraryId ?? null
  if (active !== null && !libraries.some((item) => item.id === active && item.enabled)) return fail('KNOWLEDGE_LIBRARY_CORRUPT', 'activeLibraryId 指向不存在或停用的知识库')
  return { ok: true, table: { schema: KNOWLEDGE_LIBRARY_SPEC, schemaVersion: 1, activeLibraryId: active, libraries } }
}

export async function readKnowledgeLibraries(env = process.env, { path = knowledgeLibrariesPath(env) } = {}) {
  if (!existsSync(path)) return { ok: true, path, table: { schema: KNOWLEDGE_LIBRARY_SPEC, schemaVersion: 1, activeLibraryId: null, libraries: [] } }
  let raw
  try { raw = JSON.parse(await readFile(path, 'utf8')) } catch (error) { return fail('KNOWLEDGE_LIBRARY_CORRUPT', `知识库清单读不了：${error.message}`) }
  const normalized = normalizeKnowledgeLibraries(raw)
  return normalized.ok ? { ok: true, path, table: normalized.table } : normalized
}

export async function snapshotKnowledgeLibraries(path, env = process.env, operationId = randomUUID()) {
  const target = `${knowledgeHistoryDir(env)}/${operationId}`
  await mkdir(target, { recursive: true })
  const backup = `${target}/knowledge-libraries.before.json`
  try { await writeFile(backup, await readFile(path)) } catch (error) { if (error?.code !== 'ENOENT') throw error }
  return backup
}

/** OS-319b 收 B10：actor 可由调用方传入（缺省仍是 'author'，旧调用不变）。 */
export async function appendKnowledgeLog(env, entry, { actor = 'author' } = {}) {
  const dir = knowledgeLogDir(env)
  await mkdir(dir, { recursive: true })
  const file = `${dir}/${now().slice(0, 7)}.jsonl`
  const who = text(entry?.actor || actor || 'author')
  await writeFile(file, `${JSON.stringify({ at: now(), ...entry, actor: who })}\n`, { flag: 'a' })
}

export async function writeKnowledgeLibraries(next, env = process.env, { operationId = randomUUID(), actor = 'author' } = {}) {
  const normalized = normalizeKnowledgeLibraries(next)
  if (!normalized.ok) return normalized
  const path = knowledgeLibrariesPath(env)
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  await snapshotKnowledgeLibraries(path, env, operationId)
  await mkdir(dirname(path), { recursive: true })
  await atomicWriteFile(path, `${JSON.stringify(normalized.table, null, 2)}\n`)
  await appendKnowledgeLog(env, { op: 'write', operationId, activeLibraryId: normalized.table.activeLibraryId, libraries: normalized.table.libraries.map((item) => item.id) }, { actor })
  return { ok: true, path, table: normalized.table, operationId }
}

export async function previewKnowledgeLibrary(input, env = process.env) {
  const root = await canonicalKnowledgeRoot(input?.root)
  if (!root.ok) return root
  const loaded = await loadKnowledgeManifest(root.path, input?.manifest || 'knowledge.base.json')
  if (!loaded.ok) return loaded
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  if (current.table.libraries.some((item) => normalizedPath(item.realRoot) === normalizedPath(root.realRoot))) return fail('INVALID_ENTRY', '这个知识库根已经登记')
  const customization = normalizeCustomization(input?.customization)
  const scanned = await scanKnowledgeDocuments(root.realRoot, loaded.manifest, customization)
  if (!scanned.ok && scanned.errors.some((error) => error.code === 'PATH_ESCAPE')) return fail('PATH_ESCAPE', '知识库源树含符号链接，拒绝登记', { errors: scanned.errors })
  const documentEntry = scanned.files.find((file) => file.ref === loaded.manifest.documentEntry)
  if (!documentEntry) return fail('INVALID_ENTRY', 'manifest.documentEntry 不在可扫描文档中')
  const id = text(input?.id || loaded.manifest.id).trim()
  if (!ID_RE.test(id)) return fail('INVALID_ENTRY', '知识库 id 必须是稳定小写 slug')
  if (current.table.libraries.some((item) => item.id === id)) return fail('INVALID_ENTRY', `知识库 id 已存在：${id}`)
  const previewId = randomUUID()
  const fingerprint = createHash('sha256').update(JSON.stringify({ root: root.realRoot, manifest: loaded.hash, revision: scanned.revision, exclude: customization.exclude })).digest('hex')
  previews.set(previewId, { env, fingerprint, id, root, manifest: loaded.manifest, manifestSha256: loaded.hash, customization, revision: scanned.revision, documentCount: scanned.files.length, createdAt: now() })
  return {
    ok: true, previewId, fingerprint,
    preview: { id, name: text(input?.name || loaded.manifest.name), description: text(input?.description || ''), root: root.path, realRoot: root.realRoot, manifest: loaded.manifest, documentCount: scanned.files.length, contentRevision: scanned.revision, errors: scanned.errors }
  }
}

/**
 * 确认登记。`source` 只区分「作者自己指目录装的」（local）与「装的是应用自带产品货架包」（seed）——
 * 后者不是特权，只用于让界面与 Agent 说得清这库从哪来；两种都走同一条写路径、同样进 .history。
 */
export async function registerKnowledgeLibrary({ previewId, confirm = false, source = 'local' } = {}, env = process.env) {
  if (confirm !== true) return fail('CONFIRM_REQUIRED', '登记知识库必须明确确认')
  const pending = previews.get(String(previewId || ''))
  if (!pending || pending.env !== env) return fail('PLAN_NOT_FOUND', '登记预览不存在或已过期')
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  const loaded = await loadKnowledgeManifest(pending.root.path, 'knowledge.base.json')
  if (!loaded.ok || loaded.hash !== pending.manifestSha256) return fail('PLAN_STALE', '预览后 manifest 已变化')
  const scanned = await scanKnowledgeDocuments(pending.root.realRoot, pending.manifest, pending.customization)
  if (scanned.revision !== pending.revision) return fail('PLAN_STALE', '预览后知识库内容已变化')
  if (current.table.libraries.some((item) => item.id === pending.id || normalizedPath(item.realRoot) === normalizedPath(pending.root.realRoot))) return fail('PLAN_STALE', '预览后知识库清单已变化')
  const at = now()
  const record = {
    id: pending.id, name: text(pending.manifest.name), description: '', source: source === 'seed' ? 'seed' : 'local',
    root: pending.root.path, realRoot: pending.root.realRoot, manifest: 'knowledge.base.json',
    manifestSha256: pending.manifestSha256, contentRevision: pending.revision, classification: scanned.classification, enabled: true,
    fixture: pending.manifest.fixture === true,
    createdAt: at, updatedAt: at, customization: pending.customization, index: emptyKnowledgeIndex()
  }
  const table = { ...current.table, activeLibraryId: current.table.activeLibraryId ?? record.id, libraries: [...current.table.libraries, record] }
  const written = await writeKnowledgeLibraries(table, env)
  if (written.ok) previews.delete(previewId)
  return written.ok ? { ok: true, library: written.table.libraries.find((item) => item.id === record.id), operationId: written.operationId } : written
}

/** 只回写已 readIndex 验证过的 fresh 身份；manifest 漂移时拒绝覆盖。 */
export async function updateKnowledgeLibraryIndex(id, index, env = process.env, { operationId = randomUUID(), expectedManifestHash = '' } = {}) {
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  const record = current.table.libraries.find((item) => item.id === id)
  if (!record) return fail('NOT_FOUND', `知识库不存在：${id}`)
  if (!validateKnowledgeIndexState(index) || index.status !== 'fresh' || !index.indexHash || !index.contentRevision || !index.runtimeVersion || !index.builtAt) {
    return fail('INVALID_ENTRY', '只允许回写完整的 fresh 索引身份')
  }
  if (expectedManifestHash) {
    const loaded = await loadKnowledgeManifest(record.realRoot, record.manifest)
    if (!loaded.ok) return loaded
    if (loaded.hash !== expectedManifestHash) return fail('PLAN_STALE', '回写前 manifest 已变化')
  }
  const libraries = current.table.libraries.map((item) => item.id === id ? { ...item, index: { ...index }, updatedAt: now() } : item)
  return writeKnowledgeLibraries({ ...current.table, libraries }, env, { operationId })
}

export async function setKnowledgeLibraryState(id, patch, env = process.env) {
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  const index = current.table.libraries.findIndex((item) => item.id === id)
  if (index < 0) return fail('NOT_FOUND', `知识库不存在：${id}`)
  const libraries = current.table.libraries.map((item) => ({ ...item, customization: { ...item.customization } }))
  const record = libraries[index]
  if (patch.enabled !== undefined) record.enabled = patch.enabled === true
  if (patch.activate === true) record.enabled = true
  if (patch.customization !== undefined) record.customization = normalizeCustomization({ ...record.customization, ...patch.customization, retrieval: { ...record.customization.retrieval, ...(patch.customization?.retrieval || {}) } })
  record.updatedAt = now()
  let activeLibraryId = current.table.activeLibraryId
  if (patch.activate === true) activeLibraryId = id
  if (record.enabled === false && activeLibraryId === id) activeLibraryId = libraries.find((item) => item.id !== id && item.enabled)?.id ?? null
  return writeKnowledgeLibraries({ ...current.table, activeLibraryId, libraries }, env)
}

function knowledgeClassification(record) {
  const value = record?.classification ?? record?.manifest?.classification ?? (record?.manifest?.category !== undefined || record?.manifest?.categories !== undefined ? record.manifest : {})
  const category = String(value.category || '').trim()
  const categories = [...new Set([
    ...(category ? [category] : []),
    ...(Array.isArray(value.categories) ? value.categories.map(text).map((item) => item.trim()).filter(Boolean) : [])
  ])]
  return { category, categories }
}

export function publicKnowledgeLibrary(record) {
  if (!record) return null
  const { root: _root, realRoot: _realRoot, ...safe } = record
  return { ...safe, classification: knowledgeClassification(record), rootRegistered: true }
}

function inside(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

async function createExclusiveFile(path, content) {
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(path, content, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if (error?.code === 'EEXIST') return fail('INVALID_ENTRY', '目标文件已存在，拒绝覆盖', { path })
    return fail('WRITE_PROTOCOL_IO_FAILED', `知识库脚手架写入失败：${error?.message || error}`)
  }
  return { ok: true }
}

/** 新空库只写明确请求的 root；manifest/documentEntry 逐文件独占创建，失败回滚本轮新文件。 */
export async function createEmptyKnowledgeLibrary({ id, name, root, category, categories }, env = process.env) {
  if (!ID_RE.test(text(id))) return fail('INVALID_ENTRY', '知识库 id 必须是稳定小写 slug')
  const located = await canonicalKnowledgeRoot(root)
  if (!located.ok) return located
  const current = await readKnowledgeLibraries(env)
  if (!current.ok) return current
  if (current.table.libraries.some((item) => item.id === id || normalizedPath(item.realRoot) === normalizedPath(located.realRoot))) return fail('INVALID_ENTRY', '知识库 id 或根已存在')
  const classificationInput = { category, categories }
  if (category !== undefined && (typeof category !== 'string' || !category.trim())) return fail('INVALID_ENTRY', 'category 必须是非空字符串')
  if (categories !== undefined && (!Array.isArray(categories) || !categories.every((item) => typeof item === 'string' && item.trim()))) return fail('INVALID_ENTRY', 'categories 必须是非空字符串数组')
  const manifestPath = resolve(located.realRoot, 'knowledge.base.json')
  const documentRef = 'docs/index.md'
  const documentPath = resolve(located.realRoot, ...documentRef.split('/'))
  if (!inside(located.realRoot, manifestPath) || !inside(located.realRoot, documentPath) || win32.isAbsolute(documentRef)) return fail('PATH_ESCAPE', '知识库脚手架路径越界')
  for (const cursor of [manifestPath, dirname(documentPath), documentPath]) {
    try {
      const info = await lstat(cursor)
      if (info.isSymbolicLink()) return fail('PATH_ESCAPE', '知识库脚手架路径不能含符号链接')
      if (cursor === documentPath && !info.isFile()) return fail('INVALID_ENTRY', 'documentEntry 已存在但不是文件')
      if (cursor !== documentPath && !info.isDirectory()) return fail('INVALID_ENTRY', '知识库脚手架父路径不是目录')
    } catch (error) { if (error?.code !== 'ENOENT') return fail('PATH_ESCAPE', `知识库脚手架路径不可访问：${error?.message || error}`) }
  }
  const classification = {
    category: text(classificationInput.category).trim(),
    categories: [...new Set([
      ...(text(classificationInput.category).trim() ? [text(classificationInput.category).trim()] : []),
      ...(Array.isArray(classificationInput.categories) ? classificationInput.categories.map(text).map((item) => item.trim()).filter(Boolean) : [])
    ])]
  }
  const manifest = {
    schema: 'openstory.knowledge-base@1', schemaVersion: 1, id, name: text(name || id).trim() || id,
    version: '1.0.0', vendor: 'OpenStory', license: 'UNLICENSED', documentEntry: documentRef,
    ...(classification.category || classification.categories.length ? { ...classification } : {}),
    formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 },
    tagMap: {}, nodeMap: {}, edgeMap: {}
  }
  const checked = validateKnowledgeBaseManifest(manifest)
  if (!checked.ok) return fail('INVALID_ENTRY', checked.errors.join('；'))
  const created = []
  let failure = null
  for (const [path, content] of [
    [manifestPath, `${JSON.stringify(manifest, null, 2)}\n`],
    [documentPath, `# ${manifest.name}\n\n知识库入口。\n`]
  ]) {
    const written = await createExclusiveFile(path, content)
    if (!written.ok) { failure = written; break }
    created.push(path)
  }
  if (failure) {
    await Promise.all(created.reverse().map((path) => rm(path, { force: true }).catch(() => {})))
    return failure
  }
  const loaded = await loadKnowledgeManifest(located.realRoot)
  const scanned = loaded.ok ? await scanKnowledgeDocuments(located.realRoot, loaded.manifest) : loaded
  if (!loaded.ok || !scanned.ok || !scanned.files.some((file) => file.ref === documentRef)) {
    await Promise.all(created.reverse().map((path) => rm(path, { force: true }).catch(() => {})))
    return fail('INVALID_ENTRY', '新建知识库未能通过 manifest/documentEntry 校验', { errors: scanned.errors })
  }
  const at = now()
  const record = {
    id, name: manifest.name, description: '', source: 'local', root: located.path, realRoot: located.realRoot,
    manifest: 'knowledge.base.json', manifestSha256: loaded.hash, contentRevision: scanned.revision,
    classification: scanned.classification, enabled: true, createdAt: at, updatedAt: at,
    customization: normalizeCustomization({}), index: emptyKnowledgeIndex()
  }
  const table = { ...current.table, activeLibraryId: current.table.activeLibraryId ?? id, libraries: [...current.table.libraries, record] }
  const written = await writeKnowledgeLibraries(table, env)
  if (!written.ok) await Promise.all(created.reverse().map((path) => rm(path, { force: true }).catch(() => {})))
  return written
}
