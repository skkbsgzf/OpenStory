/**
 * OS-267 事实增量回写端点（写在 fact 域；与 263 pending 卡同款快照闸语义）。
 *
 * preview：取本章正文＋现有条目＋wiki 旁证，显式 extraction 直接建卡；无 extraction 时
 *         走 providerTasks（runTextOnce 显式传 env）提交 job，不静默降级、不伪造增量。
 * cards  ：读 `.openstory/drafts/<模块>/` 的待确认卡。
 * adopt  ：勾选采纳 → 合并条目 → writeFactIncrement 写三件套；拒收只删卡不落库。
 */
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { API_ERROR_CODES, isPlainObject, validateResponse } from '../contracts.mjs'
import { sendError, sendJson, text } from '../../host/http.mjs'
import { authorizeRoot, resolveInsideRoot } from '../../host/authorize.mjs'
import { resolveFactCapability } from '../../host/capabilityBindings.mjs'
import { submitJob } from '../../host/jobCenter.mjs'
import { runTextOnce } from '../../host/providerTasks.mjs'
import { fileSnapshot, newCardId, snapshotsMatch } from '../../modules/agentbar/agentStore.mjs'
import { LOG_MODULES, namingEntry } from '../../protocol/naming.mjs'

const FACT_DIR = namingEntry('storysource').dir
const DRAFT_DIR = `.openstory/drafts/${LOG_MODULES.storysource}`

async function incrementCap(root) {
  const resolved = await resolveFactCapability(root, 'fact.increment')
  if (!resolved.ok) throw Object.assign(new Error(resolved.message), { code: resolved.code ?? API_ERROR_CODES.PLUGIN_DEGRADED })
  return resolved.capability
}

function draftPath(root, id) {
  return join(root, DRAFT_DIR, `${id}.json`)
}

function parseExtraction(raw) {
  const clean = String(raw || '').replace(/^\s*```(?:json)?\s*/u, '').replace(/\s*```\s*$/u, '').trim()
  const start = clean.search(/[{[]/u)
  const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'))
  // D2：失败必须可诊断——带错误码与**模型原文片段**，否则调用方只看到一句「不是合法 JSON」，
  // 不知道该重试、该改 prompt，还是该怀疑 provider。片段只取 120 字，避免把整段正文写进 job 记录。
  const snippet = (value, limit = 120) => {
    const flat = String(value ?? '').replace(/\s+/gu, ' ').trim()
    return flat.length > limit ? `${flat.slice(0, limit)}…` : flat
  }
  if (start < 0 || end <= start) {
    throw Object.assign(new Error(`模型没有返回 JSON（原文片段：${snippet(clean) || '（空）'}）`), { code: 'AGENT_UPSTREAM_ERROR' })
  }
  try { return JSON.parse(clean.slice(start, end + 1)) } catch (error) {
    throw Object.assign(
      new Error(`抽取结果不是合法 JSON：${error.message}（原文片段：${snippet(clean.slice(start, end + 1))}）`),
      { code: 'AGENT_UPSTREAM_ERROR' }
    )
  }
}

async function buildCard({ root, bookId, file, chapter, extraction }) {
  const resolved = await resolveFactCapability(root, 'fact.store')
  if (!resolved.ok) throw Object.assign(new Error(resolved.message), { code: resolved.code ?? API_ERROR_CODES.PLUGIN_DEGRADED })
  const store = resolved.capability.createFactFileStore({ root })
  const existing = (store.list({})?.entries || []).filter((entry) => !bookId || text(entry?.domain) === bookId || text(entry?.sourceFile) === `${bookId}.json`)
  const raw = await readFile(join(root, FACT_DIR, `${bookId}.json`), 'utf-8').catch(() => '')
  const storeCap = (await resolveFactCapability(root, 'fact.store')).capability
  const wiki = storeCap.readFactWiki({ root, id: bookId, document: raw ? JSON.parse(raw) : null }).wiki || {}
  const built = (await incrementCap(root)).buildIncrementEntries({ extraction, existing, wiki, domain: bookId, chapter })
  if (!built.entries.length) throw Object.assign(new Error('这次抽取没有产生可采纳的条目'), { code: 'INVALID_ENTRY' })
  const targetPath = join(root, FACT_DIR, `${bookId}.json`)
  const card = {
    kind: 'fact-increment', id: newCardId(), state: 'open', bookId,
    file: `${FACT_DIR}/${bookId}.json`, chapter,
    ...(file ? { source: file } : {}),
    snapshot: fileSnapshot(targetPath),
    extraction,
    sourceHash: built.sourceHash,
    entries: built.entries,
    warnings: built.warnings,
    createdAt: new Date().toISOString()
  }
  await mkdir(join(root, DRAFT_DIR), { recursive: true })
  await writeFile(draftPath(root, card.id), JSON.stringify(card, null, 2) + '\n', 'utf-8')
  return card
}

async function readCard(root, id) {
  try { return JSON.parse(await readFile(draftPath(root, id), 'utf-8')) } catch { return null }
}

/** POST /api/fact/increment/preview */
export async function factIncrementPreview(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const file = text(request.file).trim()
  let chapter = Number(request.chapter)
  if (!Number.isInteger(chapter) || chapter < 0) {
    const match = /(\d+)/u.exec(file)
    chapter = match ? Number(match[1]) : 0
  }
  if (!file && !isPlainObject(request.extraction)) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'file 或 extraction 至少给一个')
  }
  const bookCap = (await resolveFactCapability(root, 'fact.books')).capability
  const bookId = await bookCap.resolveFactBookId(root, text(request.bookId).trim())
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '没有可写的事实书，先建一本书或显式指定 bookId')

  // 显式 extraction 是可测试的确定性入口（不是模型失败后的伪造降级）。
  if (isPlainObject(request.extraction)) {
    try {
      const card = await buildCard({ root, bookId, file, chapter, extraction: request.extraction })
      const payload = { ok: true, card, async: false }
      const checked = validateResponse('factIncrementPreview', payload)
      if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '预览响应形状不对', { errors: checked.errors })
      return sendJson(res, 200, payload)
    } catch (error) {
      return sendError(res, error.code ?? API_ERROR_CODES.INVALID_ENTRY, text(error?.message || error))
    }
  }

  // 模型路径：一律提交 job（extraction 在 job 内完成），显式传 env。
  const resolved = await resolveInsideRoot(root, file)
  if (!resolved.ok) return sendError(res, resolved.code, resolved.message, resolved.details)
  const chapterText = await readFile(resolved.path, 'utf-8').catch(() => '')
  if (!chapterText.trim()) return sendError(res, API_ERROR_CODES.NOT_FOUND, `找不到章节正文：${file}`)
  const job = submitJob({
    kind: 'fact:increment',
    label: `事实增量抽取：${file}`,
    root,
    run: async ({ update }) => {
      update('读取事实索引与 enrich 旁证')
      const storeHandle = (await resolveFactCapability(root, 'fact.store')).capability.createFactFileStore({ root })
      const existing = storeHandle.list({}).entries || []
      const wiki = (await resolveFactCapability(root, 'fact.store')).capability.readFactWiki({ root, id: bookId }).wiki || {}
      const prompt = `${(await incrementCap(root)).INCREMENT_EXTRACT_SYSTEM_PROMPT}\n\n现有条目：\n${JSON.stringify(existing.slice(0, 80).map((entry) => ({ name: entry.name, layer: entry.layer, open: entry.open })))}\nenrich 旁证：\n${JSON.stringify((wiki.foreshadows || []).slice(0, 20))}\n\n本章正文：\n${chapterText.slice(0, 12000)}`
      update('调用文本 provider 抽取')
      const env = context?.env ?? process.env
      const raw = await runTextOnce({ prompt, maxTokens: 2200 }, env)
      const extraction = parseExtraction(raw.text)
      const card = await buildCard({ root, bookId, file, chapter, extraction })
      update('增量卡已生成')
      return card
    }
  })
  return sendJson(res, 200, { ok: true, jobId: job.id, async: true })
}

/** GET /api/fact/increment/cards */
export async function factIncrementCards(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const dir = join(authorized.root, DRAFT_DIR)
  if (!existsSync(dir)) return sendJson(res, 200, { ok: true, cards: [] })
  const cards = []
  for (const name of (await readdir(dir)).filter((item) => item.endsWith('.json')).sort()) {
    try {
      const card = JSON.parse(await readFile(join(dir, name), 'utf-8'))
      if (!text(request.bookId) || card.bookId === request.bookId) cards.push(card)
    } catch { /* 坏卡不拦整列 */ }
  }
  return sendJson(res, 200, { ok: true, cards })
}

/** POST /api/fact/increment/adopt */
export async function factIncrementAdopt(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const id = text(request.cardId).trim()
  const card = id ? await readCard(root, id) : null
  if (!card) return sendError(res, API_ERROR_CODES.NOT_FOUND, `找不到增量卡：${id || '（空）'}`)
  if (card.state !== 'open') return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '这张卡已处理过')
  const action = text(request.action || 'adopt')
  if (action === 'reject') {
    await unlink(draftPath(root, id)).catch(() => null)
    return sendJson(res, 200, { ok: true, action: 'reject', cardId: id })
  }
  const allowed = new Set((Array.isArray(request.entryIds) ? request.entryIds : card.entries.map((entry) => entry.id)).map(text))
  const selected = card.entries.filter((entry) => allowed.has(text(entry.id)))
  if (!selected.length) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '没有勾选任何可采纳条目')
  const target = resolveInsideRoot(root, card.file)
  if (!target.ok) return sendError(res, target.code, target.message, target.details)
  const current = fileSnapshot(target.path)
  if (!snapshotsMatch(current, card.snapshot)) {
    return sendError(res, API_ERROR_CODES.REVISION_MISMATCH,
      '事实档在卡片创建后被改过，拒绝覆盖；请重新抽取', { expected: card.snapshot, actual: current })
  }
  const resolved = await resolveFactCapability(root, 'fact.store')
  if (!resolved.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
  // OS-267 返工：list() 返回全库所有书的条目＋四个读投影键。采纳卡只写目标书，
  // 必须按 card.bookId 过滤并剥投影，否则多书库会把其余书条目整份复制进本书 json（真源污染）。
  const domain = (await resolveFactCapability(root, 'fact.domain')).capability
  const existing = domain.scopedCleanEntries(
    resolved.capability.createFactFileStore({ root }).list({}).entries || [], card.bookId
  )
  const merged = [...existing]
  for (const entry of selected) {
    const { bookId: _b, bookName: _bn, sourceFile: _sf, revision: _rev, operationTag: _tag, ...clean } = entry
    const index = merged.findIndex((item) => text(item.id) === text(clean.id))
    if (index >= 0) merged[index] = clean
    else merged.push(clean)
  }
  const written = await (await incrementCap(root)).writeFactIncrement({
    root, bookId: card.bookId, entries: merged,
    operationId: `fact-increment-${card.id}`,
    expectedRevision: Number(JSON.parse(await readFile(target.path, 'utf-8')).revision)
  })
  if (!written.ok) return sendError(res, written.code ?? API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, written.message, written.details)
  await unlink(draftPath(root, id)).catch(() => null)
  return sendJson(res, 200, {
    ok: true, action: 'adopt', cardId: id, entryIds: selected.map((entry) => entry.id),
    revision: written.revision, backup: written.backup,
    ...(written.logError ? { logError: written.logError } : {})
  })
}

export const handlers = { factIncrementPreview, factIncrementCards, factIncrementAdopt }
