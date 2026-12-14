/**
 * fact 域 handler（OS-141 daemon 拆分）——契约域共 29 个端点，本文件实现其中宿主自有的
 * 10 个（故事源条目层 4＋enrich 3＋本机文件面 2＋OS-266 因果图 1）；deduce/roleplay 独占
 * 端点的 handler 在 src/modules/roleplay/handlers.mjs 经 activate() 贡献登记。
 * factCurveGet/factEntriesGet/factBooksGet/factGraphGet/factEntriesImport（故事源条目层）、
 * deduceOpeningGet/deducePresent/deduceSettle/deduceTurn/deduceBranch/deduceArchive/
 * deduceSessionGet/deduceSessionPut/deduceSessionsGet/deduceSessionManage/deduceExport/
 * deducePromote/deducePendingSettle/deduceImage/deduceAssets/deduceAssetFile（推演文游层）、
 * roleplayOpeningGet/roleplayTurn（扮演层）、enrichRun/enrichStatus/enrichGraph（语义增补）、
 * nativePick/nativeReveal（本机文件面，契约归本域）。
 *
 * 统一签名 `async handler(ctx)`：除 enrichStatus（job 即身份，内存 Map，契约只声明
 * NOT_FOUND，不校验 root）、nativePick/nativeReveal（纯对话框/资源管理器，不读库）外，
 * 第一件事 authorizeRoot。
 */
import { readFileSync, statSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { API_ERROR_CODES, isPlainObject, validateResponse } from '../contracts.mjs'
import { sendError, sendJson, text } from '../../host/http.mjs'
import { authorizeRoot, resolveInsideRoot } from '../../host/authorize.mjs'
import {
  resolveFactCapability, resolveAgentRuntimeCapability, resolveDeduceCapability, resolveProseCapability
} from '../../host/capabilityBindings.mjs'
import { appendSession, createSession, fileSnapshot, listSessions, newCardId, readSession } from '../../modules/agentbar/agentStore.mjs'
import { pickFile, pickFolder, revealPath, readBrowseMemory, writeBrowseMemory, nativeDialogUnusable, markNativeDialogUnusable, NATIVE_DIALOG_TIMEOUT_MS } from '../../host/nativePicker.mjs'
import { submitJob } from '../../host/jobCenter.mjs'
import { recordChange } from '../../protocol/changelog.mjs'
import { LOG_MODULES, namingEntry } from '../../protocol/naming.mjs'
const FACT_DIR = namingEntry('storysource').dir
async function factCapabilityOrError(res, root, id = 'fact.store', range) {
  const resolved = await resolveFactCapability(root, id, range)
  if (!resolved.ok) {
    sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
    return null
  }
  return resolved.capability
}

/** OS-195a：模型配置与上游通道经 agent.runtime 句柄取，契约层不 import 兼容叶。 */
async function agentRuntimeOrError(res) {
  const resolved = await resolveAgentRuntimeCapability('')
  if (!resolved.ok) {
    sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
    return null
  }
  return resolved.capability
}

/* ---------- 分析面板 fact 曲线（KB-ARCH 对齐故事源曲线算法）---------- */

// 分析面板 fact 曲线：读库内 故事源/ 的 fact+wiki，给章级曲线数据。
// 无故事源数据时返回 ok:true + chapters:[]（前端降级到本地词典近似），绝不报错。
export async function factCurveGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const dir = join(authorized.root, FACT_DIR)
  let files = []
  try {
    files = (await readdir(dir)).filter((name) => name.endsWith('.json')
      && !name.endsWith('.wiki.json') && !name.includes('.operations')
      // 旧目录名旁路档只作兼容排除，不重新生成旧布局。
      && name !== '拆解汇总.json' && name !== '拆解索引.json')
  } catch { files = [] }
  const wanted = text(request.bookId).trim()
  const pickPath = wanted
    ? (files.find((name) => name.replace(/\.json$/, '') === wanted) ? join(dir, wanted + '.json') : null)
    : files.map((name) => ({ path: join(dir, name), mtime: statSync(join(dir, name)).mtimeMs }))
      .sort((left, right) => right.mtime - left.mtime)[0]?.path ?? null
  if (!pickPath) {
    return sendJson(res, 200, { ok: true, bookId: '', title: '', words: 0, chapters: [], foreshadows: [], books: files.map((name) => name.replace(/\.json$/, '')) })
  }
  const bookId = basename(pickPath).replace(/\.json$/, '')
  let document = null
  try { document = JSON.parse(readFileSync(pickPath, 'utf8')) } catch { document = null }
  if (!document) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `故事源文件读不了：${bookId}`)
  const factStore = await factCapabilityOrError(res, authorized.root)
  if (!factStore) return null
  const { wiki } = factStore.readFactWiki({ root: authorized.root, id: bookId, document })
  // 事件密度：plot 条目按 provenance.chapters 首章归组计数
  const eventsByChapter = new Map()
  for (const entry of document.entries ?? []) {
    if ((entry.layer ?? entry.type) !== 'plot') continue
    const no = Number(entry.provenance?.chapters?.[0] ?? 0)
    if (!no) continue
    eventsByChapter.set(no, (eventsByChapter.get(no) ?? 0) + (entry.events?.length ?? 1))
  }
  const foreshadowsByChapter = new Map()
  for (const f of wiki?.foreshadows ?? []) {
    const no = Number(f.chapter ?? 0)
    if (!no) continue
    foreshadowsByChapter.set(no, (foreshadowsByChapter.get(no) ?? 0) + 1)
  }
  const chapters = (wiki?.chapterSummaries ?? []).map((c) => ({
    no: Number(c.chapter ?? 0),
    title: text(c.title ?? ''),
    summary: text(c.summary ?? '').slice(0, 120),
    function: text(c.function ?? ''),
    emotion: text(c.emotion ?? ''),
    beats: Number(c.beats ?? 0),
    events: eventsByChapter.get(Number(c.chapter ?? 0)) ?? 0,
    foreshadows: foreshadowsByChapter.get(Number(c.chapter ?? 0)) ?? 0
  }))
  // OS-74：伏笔明细透传（埋/收/未收）——前端「伏笔回收」图需要 plantedAt/payoffAt 才能画点，
  // 只有每章计数画不出埋-收连线。字段宽松：老数据没有 plantedAt 就只用 chapter 归章。
  const foreshadowList = (wiki?.foreshadows ?? []).map((f, index) => ({
    id: text(f.id) || `f-${index}`,
    text: text(f.text),
    chapter: Number(f.chapter ?? 0) || null,
    plantedAt: Number.isFinite(Number(f.plantedAt)) ? Number(f.plantedAt) : null,
    payoffAt: Number.isFinite(Number(f.payoffAt)) ? Number(f.payoffAt) : null,
    status: text(f.status) || 'unresolved',
    note: text(f.note)
  }))
  return sendJson(res, 200, {
    ok: true,
    bookId,
    title: text(document.book?.title ?? ''),
    words: Number(document.book?.word_count ?? 0),
    chapters,
    foreshadows: foreshadowList,
    books: files.map((name) => name.replace(/\.json$/, ''))
  })
}

// 故事源条目层（S1）：条目本体＋溯源＋层筛选。数据只经内核 createFactFileStore().list() 读，
// 不在这里 readdir+JSON.parse 绕过内核（FACT-FIRST 规则 1）；过滤与分页全在服务端。
export async function factEntriesGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const factBooks = await factCapabilityOrError(res, authorized.root, 'fact.books')
  if (!factBooks) return null
  const { listFactBooks, factOffsetOf, factLimitOf } = factBooks
  const books = await listFactBooks(authorized.root)
  const wantedBookId = text(request.bookId).trim()
  let book = null
  if (wantedBookId) {
    book = books.find((item) => item.bookId === wantedBookId) ?? null
    if (!book) return sendError(res, API_ERROR_CODES.NOT_FOUND, `故事源里没有这本书：${wantedBookId}`)
  } else {
    // 缺省书＝mtime 最新的可读一本（坏档不参与兜底，免得兜底到一本永远读不出条目的书）。
    book = books.filter((item) => !item.error).sort((left, right) => right.mtime - left.mtime)[0] ?? null
  }
  // OS-150a：库里还没有故事源书＝合法空态（前端故事源页据此摆引导空态）。
  // OS-150b：有档但一本都读不出来＝坏档，必须与空态分开报（前端显示告警，不摆「还没有故事源」）。
  // 两种判定都只认 error.code，页面不认文案。不能落下去拼 bookId:'' 的响应——契约要求非空。
  if (!book) {
    const unreadable = books.filter((item) => item.error)
    if (unreadable.length) {
      return sendError(res, API_ERROR_CODES.FACT_UNREADABLE, '故事源档读不出来', {
        books: unreadable.map((item) => ({ bookId: item.bookId, file: item.file, error: item.error }))
      })
    }
    return sendError(res, API_ERROR_CODES.FACT_EMPTY, '这个库还没有故事源条目')
  }
  const factStore = await factCapabilityOrError(res, authorized.root)
  if (!factStore) return null
  const listed = factStore.createFactFileStore({ root: authorized.root }).list({})
  if (!listed.ok) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, listed?.error?.message ?? '故事源数据读不了', listed?.error?.details)
  }
  // 书的身份按文件名算（与 factCurveGet／推演同口径）；条目溯源里 file 是内核透传的原档名，
  // bookId 可能来自档内 book.id 而与文件名不同——两种都对得上才收进这本书。
  const scoped = book
    ? listed.entries.filter((entry) => (entry.sourceFile
      ? text(entry.sourceFile) === book.file
      : text(entry.bookId) === book.bookId))
    : []
  // layers 是「层/q 过滤前」的全量计数（前端层筛选器的数字来源）。
  const layers = {}
  for (const entry of scoped) {
    const key = text(entry.layer).trim()
    if (!key) continue
    layers[key] = (layers[key] ?? 0) + 1
  }
  const layer = text(request.layer).trim()
  const needle = text(request.q).trim().toLowerCase()
  const filtered = scoped.filter((entry) => {
    if (layer && text(entry.layer).trim() !== layer) return false
    if (needle && !text(entry.name).toLowerCase().includes(needle)) return false
    return true
  })
  const offset = factOffsetOf(request.offset)
  const limit = factLimitOf(request.limit)
  const payload = {
    ok: true,
    bookId: book?.bookId ?? '',
    ...(isPlainObject(book?.book) ? { book: book.book } : {}),
    revision: book?.revision ?? 0,
    total: filtered.length,
    entries: filtered.slice(offset, offset + limit),
    layers,
    ...(listed.warnings?.length ? { warnings: listed.warnings } : {})
  }
  const checked = validateResponse('factEntriesGet', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '条目清单响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/* ---------- 拍表 → plot 条目（G7 生产者，纯投影零写入）---------- */

export async function factPlan(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  // 只把拍表变成**过校验的** plot 条目；写回仍由 factEntriesImport 负责（整份替换＋备份＋日志），
  // 这里绝不新增写通道（R-b：本模块 handler 只做授权与整形）。
  const domain = await factCapabilityOrError(res, authorized.root, 'fact.domain')
  if (!domain) return null
  const built = domain.buildPlotPlanEntries({
    bookId: text(request.bookId),
    book: text(request.book),
    domain: text(request.domain),
    chapter: Number(request.chapter) || 1,
    beats: Array.isArray(request.beats) ? request.beats : []
  })
  if (!built.ok) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '拍表还不成形，未生成条目', { errors: built.errors })
  }
  const payload = {
    ok: true,
    builder: built.builder,
    entries: built.entries,
    validation: built.validation.map((row) => ({ name: row.name, ok: row.ok }))
  }
  const checked = validateResponse('factPlan', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '预览响应形状不对', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

export async function factBooksGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const factBooks = await factCapabilityOrError(res, authorized.root, 'fact.books')
  if (!factBooks) return null
  const books = await factBooks.listFactBooks(authorized.root)
  const payload = {
    ok: true,
    books: books.map((item) => ({
      bookId: item.bookId,
      title: item.title,
      revision: item.revision,
      entries: item.entries,
      hasWiki: item.hasWiki,
      ...(item.error ? { error: item.error } : {})
    }))
  }
  const checked = validateResponse('factBooksGet', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '书目清单响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/**
 * OS-266：因果图（章 × 线头泳道 DAG 的数据面）。
 * 只读：deduce.factGraphState（条目＋fronts 原样账本＋session）→ buildFactGraph 纯投影
 * → validateFactGraph 三条结构校验；投影本身附带 OS-274 标准线读数。不写盘、不落日志。
 * metrics 由 OS-274 纯函数填实：只替换原来的 null 占位，响应形状与其余字段一个不动。
 */
export async function factGraphGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const resolved = await resolveDeduceCapability(authorized.root)
  if (!resolved.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
  const { readFactGraphState, buildFactGraph, validateFactGraph } = resolved.capability
  if (typeof readFactGraphState !== 'function' || typeof buildFactGraph !== 'function' || typeof validateFactGraph !== 'function') {
    return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, 'deduce.engine 缺 factGraph 只读能力（readFactGraphState／buildFactGraph／validateFactGraph）')
  }
  const state = readFactGraphState({ root: authorized.root, bookId: request.bookId })
  if (!state?.ok) {
    // 多书未指定 bookId → details.books 列出书名（与 compose 同口径），前端据此让作者选书。
    return sendError(res, state?.code ?? API_ERROR_CODES.INVALID_ENTRY, state?.message ?? '因果图状态读不了', state?.details)
  }
  const graph = buildFactGraph({ entries: state.entries, session: state.session, fronts: state.fronts })
  const validation = validateFactGraph(graph)
  // OS-274：metrics 由 buildFactGraph 的纯函数投影附加在图上，端点只填已有占位。
  const metrics = graph.metrics ?? null
  const payload = { ok: true, graph, validation, metrics, bookId: state.bookId }
  const checked = validateResponse('factGraphGet', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '因果图响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/**
 * OS-280：伏笔负债只读投影（分析页负债卡与推演同一实现）。
 *
 * 为什么在端点里补一条 official：实现登记表可能还是旧版（没有 readForeshadowDebt），
 * 这时**不许**退化成本端点自己再算一套账——那正是要消灭的第二套口径。
 * 所以缺能力就如实回 official:'analysis'，前端据此标「存根（口径可能与推演不一致）」，不静默。
 */
export async function factDebtGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  // 先做书目解析（与因果图同口径）：多书未指定要给作者选书，而不是笼统报「读不了」。
  const factStore = await factCapabilityOrError(res, root)
  if (!factStore) return null
  const listed = factStore.createFactFileStore({ root }).list({})
  if (!listed?.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, listed?.error?.message ?? '故事源条目读不了')
  const wanted = text(request.bookId).trim()
  if (!wanted) {
    const books = [...new Set(listOfEntries(listed.entries).map((entry) => bookIdOfEntry(entry)).filter(Boolean))].sort()
    if (books.length === 0) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '这个库还没有故事源条目')
    if (books.length > 1) {
      return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `库里有 ${books.length} 本事实书，请用 bookId 指定按哪本算负债`, { books })
    }
  }
  // 单书库：取第一条条目的归属书（只用来过滤，判断仍按 sourceFile／bookId 原值）。
  const bookId = wanted || bookIdOfEntry(listOfEntries(listed.entries)[0]) || ''
  if (wanted && !listOfEntries(listed.entries).some((entry) => bookIdOfEntry(entry) === wanted)) {
    const books = [...new Set(listOfEntries(listed.entries).map((entry) => bookIdOfEntry(entry)).filter(Boolean))].sort()
    return sendError(res, API_ERROR_CODES.NOT_FOUND, `故事源里没有这本书：${wanted}`, { bookId: wanted, books })
  }
  const entries = listOfEntries(listed.entries).filter((entry) => bookIdOfEntry(entry) === bookId)
  const resolved = await resolveDeduceCapability(root)
  const capability = resolved.ok ? resolved.capability : null
  if (capability && typeof capability.readForeshadowDebt === 'function') {
    const debt = capability.readForeshadowDebt({ root, bookId, entries })
    if (!debt?.ok) return sendError(res, debt?.code ?? API_ERROR_CODES.INVALID_ENTRY, debt?.message ?? '负债读不了', debt?.details)
    const payload = { ...debt, bookId, official: 'deduce' }
    const checked = validateResponse('factDebtGet', payload)
    if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '伏笔负债响应形状不符合契约', { errors: checked.errors })
    return sendJson(res, 200, payload)
  }
  // 旧登记表：如实退到分析页那套（前端标存根）。
  const capabilityLedger = capability && typeof capability.foreshadowDebtLedger === 'function'
  if (capabilityLedger) {
    const ledger = capability.foreshadowDebtLedger(entries, { round: 0 })
    const payload = { ok: true, bookId, round: 0, dueCount: 0, ledger, due: [], fronts: [], official: 'analysis' }
    return sendJson(res, 200, payload)
  }
  return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, 'deduce.engine 缺伏笔负债只读能力（readForeshadowDebt）')
}

/**
 * OS-271 唯一写路径：伏笔负债表「标记了结」按钮 → fact hypothesis 收束。
 * 作者没点就不会走到这里；收束本身只调 OS-263 的 resolveHypothesisEntry，
 * 落盘走 writeFactFile ＋ 故事源/.history 备份 ＋ recordChange 三件套。
 */
export async function factHypothesisResolve(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const entryId = text(request.entryId).trim()
  if (!entryId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'entryId 必填')
  const chapter = Number.isInteger(request.chapter) ? request.chapter : null
  const round = Number.isInteger(request.round) ? request.round : null
  if (chapter === null && round === null) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '收束锚点 chapter 或 round 至少给一个')
  }

  const factStore = await factCapabilityOrError(res, root)
  if (!factStore) return null
  const factDomain = await factCapabilityOrError(res, root, 'fact.domain')
  if (!factDomain) return null
  if (typeof factDomain.resolveHypothesisEntry !== 'function') {
    return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, 'fact.domain 缺 resolveHypothesisEntry（OS-263 唯一收束函数）')
  }

  const listed = factStore.createFactFileStore({ root }).list({})
  if (!listed?.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, listed?.error?.message ?? '故事源条目读不了')
  const wantedBookId = text(request.bookId).trim()
  const found = listOfEntries(listed.entries).find((entry) => text(entry?.id) === entryId
    && (!wantedBookId || bookIdOfEntry(entry) === wantedBookId)) ?? null
  if (!found) return sendError(res, API_ERROR_CODES.NOT_FOUND, `没有这条 hypothesis：${entryId}`)
  if (found.layer !== 'plot' || found.hypothesis !== true) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '只有 plot 层的 hypothesis 条目可以标记了结')
  }
  if (found.open === false && found.resolvedAt !== undefined && found.resolvedAt !== null) {
    // 幂等：已收束的条目不再写盘，也不重复留痕。
    return sendJson(res, 200, { ok: true, entryId, revision: null, backup: '', changeId: null, duplicate: true })
  }
  const bookId = wantedBookId || bookIdOfEntry(found)
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '定位不到这条 hypothesis 所属的故事源文件')

  const relative = `${FACT_DIR}/${bookId}.json`
  const file = join(root, FACT_DIR, `${bookId}.json`)
  let before = ''
  let revision = null
  try {
    before = await readFile(file, 'utf-8')
    revision = Number(JSON.parse(before)?.revision)
    if (!Number.isFinite(revision)) revision = null
  } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, `读事实档失败：${text(error?.message || error)}`)
  }

  const anchor = chapter !== null ? { chapter } : { round }
  let resolved
  try {
    resolved = factDomain.resolveHypothesisEntry(found, anchor)
  } catch (error) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `收束失败：${text(error?.message || error)}`)
  }

  const operationId = `hypothesis-resolve-${entryId}-${Date.now().toString(36)}`
  // .history 备份沿用增量写的命名规则（故事源/.history/<bookId>.json.bak-<stamp>）。
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const backup = `${FACT_DIR}/.history/${bookId}.json.bak-${stamp}`
  try {
    await mkdir(join(root, FACT_DIR, '.history'), { recursive: true })
    await copyFile(file, join(root, backup))
  } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, `备份事实档失败：${text(error?.message || error)}`)
  }
  const written = await factStore.writeFactFile({
    root, bookId, entry: resolved, operationId,
    ...(revision !== null ? { expectedRevision: revision } : {})
  })
  if (!written?.ok) {
    return sendError(res, written?.code ?? API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED,
      written?.message ?? '了结写入失败', written?.details ?? written?.error?.details)
  }

  let logError = ''
  let changeId = null
  try {
    const after = await readFile(file, 'utf-8')
    const logged = await recordChange({
      root, module: LOG_MODULES.storysource, file: relative, op: 'update',
      before, after, actor: 'author', backup,
      meta: { bookId, entryId, operationId, revision: written.revision ?? revision, source: 'foreshadow-ledger' }
    })
    if (logged.ok === false) logError = logged.message
    else changeId = logged.record?.at ?? logged.path ?? null
  } catch (error) {
    logError = `读回事实档失败：${text(error?.message || error)}`
  }
  const payload = {
    ok: true, entryId,
    revision: written.revision ?? null,
    backup, changeId,
    ...(logError ? { logError } : {})
  }
  const checked = validateResponse('factHypothesisResolve', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '了结响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/**
 * OS-272 设计板唯一写路径：op='seed'（未来区种 planned 伏笔）/ op='move'（拖计划事件改挂载章）。
 * 两种写都经 fact.write 的 writeFactEntries（writeFactFile＋.history＋recordChange 三件套）；
 * 服务函数在 fact.design 能力面（纯函数，可单测），这里只做授权/取数/响应。
 */
export async function factDesignWrite(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const op = text(request.op).trim()
  if (op !== 'seed' && op !== 'move') return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'op 必须是 seed（种债）或 move（拖拽）')

  const design = await factCapabilityOrError(res, root, 'fact.design')
  if (!design) return null
  const factStore = await factCapabilityOrError(res, root)
  if (!factStore) return null
  const listed = factStore.createFactFileStore({ root }).list({})
  if (!listed?.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, listed?.error?.message ?? '故事源条目读不了')
  // OS-272 返工：整书替换前必须按书过滤＋剥四个读投影键（bookId/bookName/sourceFile/revision）。
  // 原实现的 `A || B === bookId` 优先级 bug 让任何有 bookId 的条目都命中——多书库必跨书污染。
  const domain = await factCapabilityOrError(res, root, 'fact.domain')
  if (!domain) return null
  const entries = domain.scopedCleanEntries(listed.entries ?? [], bookId)
  const operationId = text(request.operationId).trim()
    || `design-${op}-${bookId}-${Date.now().toString(36)}`

  // OS-278 返工：设计板两条服务函数都经 writeFactEntries 异步落盘，必须 await。
  // 原来漏 await，把 Promise 当结果判 ok——真链路上种债/拖拽一律 400，且后台仍在写。
  const result = op === 'seed'
    ? await design.seedPlannedDebt({ root, bookId, entries, name: request.name, chapter: request.chapter, definition: request.definition, operationId })
    : await design.movePlannedDebt({ root, bookId, entries, entryId: request.entryId, chapter: request.chapter, writtenUpTo: request.writtenUpTo ?? 0, operationId })
  if (!result.ok) {
    const mapped = result.code === 'VALIDATION_FAILED' ? API_ERROR_CODES.WRITE_PROTOCOL_VALIDATION_FAILED
      : result.code === 'NOT_FOUND' ? API_ERROR_CODES.NOT_FOUND
        : result.code === 'ALREADY_WRITTEN' || result.code === 'DUPLICATE_ENTRY' ? API_ERROR_CODES.INVALID_ENTRY
          : API_ERROR_CODES.INVALID_ENTRY
    return sendError(res, mapped, result.message ?? '设计板写入失败', result)
  }
  const payload = {
    ok: true,
    ...(result.entryId ? { entryId: result.entryId } : {}),
    ...(result.revision ? { revision: result.revision } : {}),
    ...(result.backup ? { backup: result.backup } : {}),
    ...(result.duplicate === true ? { duplicate: true } : {}),
    ...(result.logError ? { logError: result.logError } : {})
  }
  const checked = validateResponse('factDesignWrite', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '设计板写响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

function listOfEntries(entries) {
  return Array.isArray(entries) ? entries : []
}

function bookIdOfEntry(entry) {
  const file = text(entry?.sourceFile)
  if (file) return basename(file).replace(/\.json$/u, '')
  return text(entry?.bookId) || text(entry?.provenance?.book_id)
}

/* ---------- 推演引擎层（OS-54/61/86/93/96）---------- */

/**
 * OS-268 ✦ 草稿（宿主端点，契约归 fact 域）：
 * 取本拍候选 → deduce.engine.generateCandidateDraft（成书叙述体）→ 落一张 Agent 待确认卡
 * （建卡时取目标正文快照；作者在 Agent 栏采纳＝快照闸重读比对，被改过就拒写）。
 * 模型不可用＝AGENT_UPSTREAM_ERROR，不建空卡、不伪造正文。
 */
export async function deduceDraft(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  // OS-283 P2：本次草稿的一次性传参（agent 说「这条候选写锋利一点」）。写侧拒收越界值——
  // 悄悄夹紧会让调用方以为参数生效了。
  const callParams = request.params
  if (callParams !== undefined) {
    const runtime = await agentRuntimeOrError(res)
    if (!runtime) return null
    const paramErrors = runtime.validateCallSiteParams('deduce.draft', callParams)
    if (paramErrors.length) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '创作参数不符合契约', { errors: paramErrors })
  }
  const resolved = await resolveDeduceCapability(root)
  if (!resolved.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
  const { readLastTurn, generateCandidateDraft } = resolved.capability
  if (typeof readLastTurn !== 'function' || typeof generateCandidateDraft !== 'function') {
    return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, 'deduce.engine 缺草稿能力（readLastTurn／generateCandidateDraft）')
  }
  const bookId = text(request.bookId).trim() || 'default'
  const sid = text(request.sessionId).trim()
  const lastTurn = readLastTurn(root, bookId, sid)
  const candidates = Array.isArray(lastTurn?.candidates) ? lastTurn.candidates : []
  const round = Number(lastTurn?.round) || 0
  const candidateId = text(request.candidateId).trim()
  // 候选 id 可以带映射后缀（deducePresent 映射为 `${id}-${index}`）——两种匹配都认。
  const candidate = candidates.find((item) => text(item?.id) === candidateId)
    ?? candidates.find((item) => text(item?.id).startsWith(`${candidateId}-`))
    ?? null
  if (!candidate) return sendError(res, API_ERROR_CODES.NOT_FOUND, `本拍没有这条候选：${candidateId || '（空）'}`)
  if (text(candidate.source) !== '戏剧') {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '只有「戏剧✦」候选才有正文草稿：必然/命运候选直接结算即可')
  }
  const drafted = await generateCandidateDraft({
    context,
    root,
    candidate,
    round,
    pov: text(request.pov).trim(),
    params: callParams
  })
  if (!drafted.prose) return sendError(res, API_ERROR_CODES.AGENT_UPSTREAM_ERROR, drafted.proseError || '模型不可用：草稿没有产出正文')
  // 目标正文快照 + 待确认卡（与 Agent 栏建卡同一份快照闸实现）。
  const proseResult = await resolveProseCapability(root)
  if (!proseResult.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, proseResult.message, proseResult.details)
  // file 缺省＝正文目录最后一章（纯视图按钮不带文件路径）；一章都没有＝明说，不凭空造文件。
  let targetFile = text(request.file).trim()
  if (!targetFile) {
    const listing = await proseResult.capability.listChapters(root, '正文')
    if (!listing.ok) return sendError(res, listing.code ?? API_ERROR_CODES.INVALID_ENTRY, listing.message)
    const last = (listing.chapters ?? []).at(-1)
    if (!last?.file) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '正文里还没有章节——先建一章，草稿才有地方落')
    targetFile = last.file
  }
  const carrier = proseResult.capability.assertCarrierWrite(targetFile)
  if (!carrier.ok) return sendError(res, carrier.code, carrier.message, carrier.details)
  const resolvedFile = resolveInsideRoot(root, targetFile)
  if (!resolvedFile.ok) return sendError(res, resolvedFile.code, resolvedFile.message, resolvedFile.details)
  let snapshot
  try { snapshot = fileSnapshot(resolvedFile.path) } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, `目标文件快照失败：${text(error?.message || error)}`, { file: request.file })
  }
  // 一个库对应一个「推演草稿」Agent 会话：不存在就建；卡落这条会话（作者在 Agent 栏看得见、能采纳）。
  const agentDir = context.agentSessionsDir
  let sessionId = text(request.agentSessionId).trim()
  if (!sessionId) {
    const sessions = await listSessions(agentDir, root)
    const found = sessions.find((item) => text(item.title) === '推演草稿')
    sessionId = found ? found.id : (await createSession(agentDir, root, '推演草稿')).id
  } else if (!(await readSession(agentDir, root, sessionId))) {
    return sendError(res, API_ERROR_CODES.NOT_FOUND, `Agent 会话不存在：${sessionId}`)
  }
  const card = {
    t: 'card',
    id: newCardId(),
    state: 'open',
    file: resolvedFile.relative,
    text: drafted.prose,
    note: `推演第 ${round} 拍 · 戏剧✦ 草稿${candidate.cost ? ` · 代价：${candidate.cost}` : ''}`,
    chars: drafted.prose.length,
    snapshot,
    createdAt: new Date().toISOString()
  }
  await appendSession(agentDir, root, sessionId, [card])
  return sendJson(res, 200, {
    ok: true,
    card: {
      kind: 'card', id: card.id, state: card.state, file: card.file, text: card.text,
      note: card.note, chars: card.chars, snapshot: card.snapshot, createdAt: card.createdAt
    },
    agentSessionId: sessionId,
    prose: drafted.prose,
    // 调参回执（OS-283 P2）：sources 说明这次温度来自哪一层，emulated 说明通道有没有真发出去。
    ...(drafted.applied ? { applied: drafted.applied } : {})
  })
}

/* 推演会话存储层（OS-61）：「文游」容器——读/整存会话、归档一章。 */

/* 推演回合层（OS-61 P2）：选候选/自定义 → 结算 → 成文草稿 → 拍进会话缓存区。
 * regenerate:true 只重写最后一拍的正文（覆盖 node.prose），不结算、不新增节点。 */
/* ---------- 扮演层（OS-96/97/100/102）---------- */

/* ---------- 推演导出 / 转正 / 待确认卡落库（OS-94/OS-82）---------- */

/* 剧情树分支（OS-61 P3）：从某一拍开新分支。只动 branchId/cursor 与分叉溯源，
 * nodes 全量保留；缓存区沿用 switchBranch 语义不动（归档仍按缓存区里的拍走）。 */
/* ---------- 本机文件面（契约归本域）：原生选择器／资源管理器 ---------- */

export async function nativePick(ctx) {
  const { res, request, context } = ctx
  // OS-108：原生选择器——浏览器拿不到绝对路径，由 daemon 弹 Windows 原生对话框。
  // kind: 'folder'（默认）/ 'file'；取消＝ok:false + CANCELLED（前端静默处理）。
  // 不读库、不写盘，纯对话框；非 Windows 如实报 UNSUPPORTED_PLATFORM。
  const kind = text(request.kind || 'folder').trim()
  const title = text(request.title).trim() || (kind === 'file' ? '选择文件' : '选择文件夹')
  const initialDir = text(request.initialDir).trim()
  // OS-118/119：本机上次已判定弹不出原生框——立刻降级，不让前端白等探测超时。
  // 判定落在 fs-browse.json（跨 daemon 重启复用）：删掉那行 nativeDialog 即可重试。
  if (nativeDialogUnusable(context.env)) {
    markNativeDialogUnusable()
    return sendJson(res, 400, { ok: false, error: { code: 'NO_DESKTOP', message: '服务进程没有交互桌面，显示内建浏览器' } })
  }
  const result = kind === 'file'
    ? await pickFile({ title, initialDir, filter: text(request.filter).trim() || undefined, timeoutMs: NATIVE_DIALOG_TIMEOUT_MS })
    : await pickFolder({ title, initialDir, timeoutMs: NATIVE_DIALOG_TIMEOUT_MS })
  if (!result.ok) {
    // 取消不是错误：200 + ok:false + code，前端据此静默
    if (result.code === 'CANCELLED') return sendJson(res, 200, { ok: false, code: 'CANCELLED', message: '已取消' })
    // NO_DESKTOP：服务进程没有交互桌面（被后台/子进程启动）——400 并把 code 透传，
    // 前端据此提示「请手动启动 daemon 或手填路径」，而不是当成服务器故障
    if (result.code === 'NO_DESKTOP') {
      // 记住：本进程＋本机后续请求直接降级，不再等超时
      markNativeDialogUnusable()
      writeBrowseMemory({ nativeDialog: 'NO_DESKTOP' }, context.env)
      return sendJson(res, 400, { ok: false, error: { code: 'NO_DESKTOP', message: result.message } })
    }
    return sendError(res, result.code === 'UNSUPPORTED_PLATFORM' ? API_ERROR_CODES.INVALID_ENTRY : API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, result.message)
  }
  // 真弹出了（说明有桌面）→ 清掉「弹不出」的记忆，下次 daemon 重启也照样走原生框
  if (readBrowseMemory(context.env).nativeDialog) writeBrowseMemory({ nativeDialog: '' }, context.env)
  return sendJson(res, 200, { ok: true, path: result.path })
}

export async function nativeReveal(ctx) {
  const { res, request } = ctx
  // OS-109：在资源管理器里打开路径（文件夹＝打开；文件＝选中）。路径不存在如实报。
  const p = text(request.path).trim()
  if (!p) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'path 必填')
  const result = await revealPath(p)
  if (!result.ok) {
    const code = result.code === 'NOT_FOUND' ? API_ERROR_CODES.NOT_FOUND : API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED
    return sendError(res, code, result.message)
  }
  return sendJson(res, 200, { ok: true })
}

/* ---------- 故事源整包导入（OS-78/OS-135 修）---------- */

export async function factEntriesImport(ctx) {
  // OS-162/OS-195a：写逻辑在 fact 内核件的 fact.write 能力面（exchange 适配器共用同一份）——
  // 这里只做授权、参数整形与响应，不再自己碰 writeFactFile。
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const operationId = text(request.operationId).trim()
    || `screenplay-import-${text(request.bookId).trim()}-${Date.now().toString(36)}`
  const factStore = await factCapabilityOrError(res, authorized.root)
  if (!factStore) return null
  const factWrite = await factCapabilityOrError(res, authorized.root, 'fact.write')
  if (!factWrite) return null
  // OS-266 返工：后端成环闸（与前端 cgDetectCausalCycles 同算法）。写前从 entries 的
  // causes 引用构造边集，环则拒绝——前端预检只是体验，这里是真源的第二道防线。
  if (Array.isArray(request.entries)) {
    const domain = await factCapabilityOrError(res, authorized.root, 'fact.domain')
    if (!domain) return null
    const deduce = await resolveDeduceCapability(authorized.root)
    if (!deduce.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, deduce.message, deduce.details)
    const guard = domain.guardCausalCycles(request.entries, deduce.capability.detectCausalCycles)
    if (!guard.ok) {
      return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '手连边会形成因果环，已拒绝写入', { cycles: guard.cycles })
    }
  }
  const result = await factWrite.writeFactEntries({
    root: authorized.root,
    factStore,
    bookId: request.bookId,
    entries: request.entries,
    title: request.title,
    wiki: request.wiki,
    operationId
  })
  if (!result.ok) return sendError(res, API_ERROR_CODES[result.code] ?? result.code, result.message, result.details)
  return sendJson(res, 200, {
    ok: true, bookId: result.bookId, entries: result.entries,
    ...(result.revision ? { revision: result.revision } : {}),
    ...(result.backup ? { backup: result.backup } : {}),
    ...(result.logError ? { logError: result.logError } : {}),
    ...(result.wikiError ? { wikiError: result.wikiError } : {})
  })
}

/* ---------- 语义增补（FACT-FIRST 供给端，叙事架构 v2 第一期）---------- */

/** enrich 异步 job 注册表：job 即身份（内存 Map），daemon 重启即清空（与任务中心同口径）。 */
const enrichJobs = new Map()

// enrichStatus 在兜底 root 闸之前接走：job 即身份（内存 Map），契约只声明 NOT_FOUND，不校验 root。
export async function enrichStatus(ctx) {
  const { res, request } = ctx
  const job = enrichJobs.get(text(request.jobId))
  if (!job) return sendError(res, API_ERROR_CODES.NOT_FOUND, `job 不存在：${request.jobId}`)
  return sendJson(res, 200, { ok: true, jobId: job.jobId, state: job.state, progress: job.progress, summary: job.summary, error: job.error })
}

export async function enrichRun(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const runtime = await agentRuntimeOrError(res)
  if (!runtime) return null
  const { loadConfigV2, resolveChatUpstream, chatCompleteViaUpstream } = runtime
  const { config } = await loadConfigV2(context.agentConfigPath)
  const upstream = await resolveChatUpstream(config, { ...context, root })
  if (!upstream.ok) return sendError(res, API_ERROR_CODES.AGENT_UPSTREAM_ERROR, upstream.message)
  // llmPort：把「活动运行时」包成引擎要的 prompt→text 形状（OS-58）。
  // 作者裁定：**不接受接口直接接入**，统一走 CLI 子 agent 模式。
  // OS-283：三通道分派本来在这里复制了一份，现已归 chatCompleteViaUpstream；温度/字数
  // 取创作工具参数面 fact.enrich（抽事实要冷，默认 0.4/2000，用户在设置页可覆盖）。
  // enrich 每窗都要结构化 JSON，所以这里对子 agent 额外下硬约束：只输出 JSON。
  const llmPort = async ({ prompt, maxTokens, params }) => {
    const strict = `${prompt}\n\n【输出约束】只输出符合要求的 JSON，不要 markdown 代码围栏，不要任何解释文字。`
    const out = await chatCompleteViaUpstream({
      upstream,
      toolId: 'fact.enrich',
      params,
      system: strict,
      ...(maxTokens === undefined ? {} : { maxTokens }),
      cwd: root
    })
    if (out.error) throw new Error(`模型不可用：${out.error}`)
    return { text: text(out.text) }
  }
  const jobId = `enrich-${bookId}-${Date.now().toString(36)}`
  // 事实条目与书元数据：factFileStore 取 entries（与 /api/entries 同源），book 从故事源文件读
  const factStore = await factCapabilityOrError(res, authorized.root)
  if (!factStore) return null
  const store = factStore.createFactFileStore({ root: authorized.root })
  const listed = await store.list({})
  if (!listed.ok || !listed.entries.length) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '事实链为空——先导入或生成故事源条目，再运行 enrich')
  }
  let book = { id: bookId, title: bookId }
  try {
    const dataset = JSON.parse(readFileSync(join(authorized.root, FACT_DIR, `${bookId}.json`), 'utf8'))
    if (dataset.book) book = dataset.book
  } catch { /* 元数据缺失就用 bookId 兜底 */ }
  const job = { jobId, bookId, root: authorized.root, state: 'running', progress: [], summary: null, error: null, startedAt: new Date().toISOString() }
  enrichJobs.set(jobId, job)
  // OS-80 一致性：enrich 也进全局任务中心，否则左下角任务球永远「暂无后台任务」，
  // 而界面提示却说「进度看左下角任务球」——两处对不上。enrichJobs 保留给 enrichStatus 兼容读。
  const factEngine = await factCapabilityOrError(res, root, 'fact.engine')
  if (!factEngine) return null
  const centerJob = submitJob({
    kind: 'enrich',
    label: `语义富化：${text(book.title) || bookId}`,
    root: authorized.root,
    run: async ({ update }) => {
      update('开始语义富化（6 窗）…')
      const result = await factEngine.enrichBook({
        root: authorized.root,
        bookId,
        entries: listed.entries,
        book,
        llmPort,
        onProgress: (note) => {
          job.progress.push(note)
          // 引擎给的是 {stage, detail}；任务球只吃一行人话，别把对象直接塞进去。
          const line = [note?.stage, note?.detail].filter(Boolean).join(' · ')
          if (line) update(line)
        },
      })
      job.state = result.ok ? 'done' : 'failed'
      job.summary = result.summary ?? null
      job.error = result.ok ? null : (result.failures?.map((f) => `${f.stage}:${f.reason}`).join('；') || 'failed')
      if (!result.ok) throw new Error(job.error)
      return job.summary
    }
  })
  // submitJob 同步返回 {id,state}，执行失败写在任务本身；这里只留一个回指便于核对两处状态。
  if (centerJob?.id) job.centerJobId = centerJob.id
  return sendJson(res, 200, { ok: true, jobId })
}

export async function enrichGraph(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const factEngine = await factCapabilityOrError(res, authorized.root, 'fact.engine')
  if (!factEngine) return null
  const result = await factEngine.enrichGraph({ root: authorized.root, bookId })
  if (!result.ok) return sendError(res, result.code ?? API_ERROR_CODES.INVALID_ENTRY, result.message)
  return sendJson(res, 200, { ok: true, ...result })
}

/** fact 域端点 → handler 注册表片段（registry.mjs 聚合）。 */
export const handlers = {

  factCurveGet,
  factEntriesGet,
  factBooksGet,
  factGraphGet,
  // OS-280：伏笔负债只读投影（分析页负债卡与推演同一实现）
  factDebtGet,
  factHypothesisResolve,
  factDesignWrite,
  factEntriesImport,
  factPlan,
  deduceDraft,
  enrichRun,
  enrichStatus,
  enrichGraph,
  nativePick,
  nativeReveal
}
