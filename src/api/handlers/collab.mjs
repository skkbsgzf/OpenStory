/**
 * 人机协同端点（OS-304）——提问卡／批注／冻结／改稿。
 *
 * 为什么住宿主：这三样都要落库内文件（`.openstory/collab/*.json` 与 `正文/` 的备份写），
 * 且改稿要调模型——三者都只有宿主能做（边界 R-a/R-b）。**规则**（什么算合法问题、
 * 什么算答完、改稿指令怎么写、输出像不像正文）全部在 `craft.workflow@1` 的纯函数里，
 * 这里只做「读写文件 + 调一次模型」，不自己判对错。
 *
 * 数据放 `.openstory/collab/` 而不是故事源：答案与批注是**过程数据**（人怎么说、怎么改的），
 * 不是作品事实；故事源只收「书里成立的东西」（fact.data/v3 一层不乱塞）。
 */
import { readFile, mkdir, copyFile } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { API_ERROR_CODES } from '../contracts.mjs'
import { sendError, sendJson, text } from '../../host/http.mjs'
import { authorizeRoot } from '../../host/authorize.mjs'
import { resolveCapability } from '../../host/capabilityBindings.mjs'
import { runTextOnce } from '../../host/providerTasks.mjs'
import { atomicWriteFile } from '../../protocol/hostWrite.mjs'
import { recordChange } from '../../protocol/changelog.mjs'

const COLLAB_DIR = ['.openstory', 'collab']
const COLLAB_LOG_MODULE = '协同'
const collabRel = (name) => [...COLLAB_DIR, name].join('/')

/** 取 craft.workflow@1：协同规则（提问卡／批注／改稿指令）的唯一来源。 */
async function craftOf(root) {
  const resolved = await resolveCapability(root, 'craft.workflow', { min: 1 })
  if (!resolved || !resolved.ok) return { ok: false, message: resolved?.message || '能力 craft.workflow 不可用' }
  return { ok: true, craft: resolved.capability }
}

async function loadJson(root, name, fallback) {
  try {
    const raw = await readFile(join(root, ...COLLAB_DIR, name), 'utf-8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch { return fallback }
}

/** OS-319b 收 B8：过程数据也走规范写通道——写前 .history 备份＋写后 recordChange（形状不变）。 */
async function saveJson(root, name, value) {
  const dir = join(root, ...COLLAB_DIR)
  await mkdir(dir, { recursive: true })
  const file = join(dir, name)
  let before = ''
  let backup = ''
  try {
    before = await readFile(file, 'utf-8')
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    const bakName = `${name}.bak-${stamp}`
    await mkdir(join(dir, '.history'), { recursive: true })
    await copyFile(file, join(dir, '.history', bakName))
    backup = `${COLLAB_DIR.join('/')}/.history/${bakName}`
  } catch { /* 首次写没有旧档可备份 */ }
  const after = JSON.stringify(value, null, 2) + '\n'
  await atomicWriteFile(file, after)
  await recordChange({
    root, module: COLLAB_LOG_MODULE, file: collabRel(name),
    op: before ? 'update' : 'create', before, after, actor: 'author', backup
  })
}

/** OS-319b 收 B7：批注改稿复用 prose.write 规范通道，与 workflow 写正文同一实现。 */
async function writeProse(root, file, content) {
  const prose = await resolveCapability(root, 'prose.write', { min: 1 })
  if (!prose || !prose.ok) throw new Error(prose?.message || 'prose.write 不可用')
  return prose.capability.writeChapterWithBackup(root, file, content, { actor: 'workflow' })
}

function joinRoot(root, rel) {
  const abs = resolve(root, rel)
  const back = relative(resolve(root), abs)
  if (!back || back.startsWith('..') || /^[A-Za-z]:/u.test(back)) return null
  return abs
}

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const asksFile = { schema: '', asks: [] }

async function collabAskCreate(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const craft = await craftOf(authorized.root)
  if (!craft.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craft.message)
  const checked = craft.craft.normalizeAskQuestions(request.questions)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, checked.errors.join('；'), { errors: checked.errors })
  const store = await loadJson(authorized.root, 'asks.json', { ...asksFile, schema: craft.craft.collabSchema() })
  const ask = {
    id: uid('ask'),
    bookId,
    title: text(request.title).trim() || '待作者确认',
    questions: checked.questions,
    answers: {},
    status: 'open',
    createdAt: new Date().toISOString()
  }
  store.asks = [...(Array.isArray(store.asks) ? store.asks : []), ask]
  store.schema = craft.craft.collabSchema()
  await saveJson(authorized.root, 'asks.json', store)
  return sendJson(res, 200, { ok: true, ask })
}

async function collabAsksGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const store = await loadJson(authorized.root, 'asks.json', asksFile)
  const bookId = text(request.bookId).trim()
  const status = text(request.status).trim()
  const asks = (Array.isArray(store.asks) ? store.asks : [])
    .filter((ask) => (!bookId || ask.bookId === bookId) && (!status || ask.status === status))
  return sendJson(res, 200, { ok: true, asks })
}

async function collabAnswer(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const askId = text(request.askId).trim()
  if (!askId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'askId 必填')
  const craft = await craftOf(authorized.root)
  if (!craft.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craft.message)
  const store = await loadJson(authorized.root, 'asks.json', asksFile)
  const list = Array.isArray(store.asks) ? store.asks : []
  const index = list.findIndex((ask) => ask.id === askId)
  if (index < 0) return sendError(res, API_ERROR_CODES.NOT_FOUND, '没有这张提问卡：' + askId)
  const merged = craft.craft.applyAnswers(list[index], request.answers, { now: new Date().toISOString() })
  if (!merged.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, merged.errors.join('；'), { errors: merged.errors })
  const asks = list.slice()
  asks[index] = merged.card
  await saveJson(authorized.root, 'asks.json', { ...store, asks })
  return sendJson(res, 200, { ok: true, ask: merged.card })
}

async function collabAnnotationsGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const store = await loadJson(authorized.root, 'annotations.json', { schema: '', annotations: [] })
  const bookId = text(request.bookId).trim()
  const chapterFile = text(request.chapterFile).trim()
  const status = text(request.status).trim()
  const annotations = (Array.isArray(store.annotations) ? store.annotations : [])
    .filter((item) => (!bookId || item.bookId === bookId) && (!chapterFile || item.chapterFile === chapterFile)
      && (!status || (status === 'open' ? item.status !== 'resolved' : item.status === status)))
  return sendJson(res, 200, { ok: true, annotations })
}

async function collabAnnotate(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const craft = await craftOf(authorized.root)
  if (!craft.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craft.message)
  const checked = craft.craft.normalizeAnnotation(request)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, checked.errors.join('；'), { errors: checked.errors })
  const abs = joinRoot(authorized.root, checked.annotation.chapterFile)
  let body = ''
  if (abs) { try { body = await readFile(abs, 'utf-8') } catch { body = '' } }
  if (!body) return sendError(res, API_ERROR_CODES.NOT_FOUND, '正文不存在：' + checked.annotation.chapterFile)
  // 引文核对：作者贴的「原句」必须在正文里真找得到，否则批注锚错地方，改稿会改错段。
  const quote = text(checked.annotation.quote).trim()
  const quoteFound = quote ? body.includes(quote) : undefined
  const store = await loadJson(authorized.root, 'annotations.json', { schema: '', annotations: [] })
  const annotation = {
    id: uid('ann'),
    bookId,
    ...checked.annotation,
    ...(quote ? { quoteFound } : {}),
    createdAt: new Date().toISOString()
  }
  await saveJson(authorized.root, 'annotations.json', {
    schema: craft.craft.collabSchema(),
    annotations: [...(Array.isArray(store.annotations) ? store.annotations : []), annotation]
  })
  return sendJson(res, 200, { ok: true, annotation, ...(quote ? { quoteFound } : {}) })
}

async function collabRevise(ctx) {
  const { res, request, allowlist, context } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const chapterFile = text(request.chapterFile).trim()
  if (!chapterFile) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'chapterFile 必填')
  const craft = await craftOf(authorized.root)
  if (!craft.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craft.message)
  const abs = joinRoot(authorized.root, chapterFile)
  if (!abs) return sendError(res, API_ERROR_CODES.PATH_ESCAPE, 'chapterFile 越出库根')
  let body = ''
  try { body = await readFile(abs, 'utf-8') } catch { body = '' }
  if (!body) return sendError(res, API_ERROR_CODES.NOT_FOUND, '正文不存在：' + chapterFile)

  const store = await loadJson(authorized.root, 'annotations.json', { schema: '', annotations: [] })
  const all = Array.isArray(store.annotations) ? store.annotations : []
  const open = craft.craft.openAnnotations(all, chapterFile)
  if (!open.length) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '这份正文没有待处理的批注（先批注再改稿）')

  const built = craft.craft.buildRevisePrompt({ body, annotations: open, constraints: text(request.constraints) })
  const env = context && context.env ? context.env : process.env
  let raw = ''
  try {
    const out = await runTextOnce({ system: built.system, prompt: built.prompt, maxTokens: built.maxTokens }, env)
    raw = out && typeof out.text === 'string' ? out.text : ''
  } catch (error) {
    const code = error && error.code === 'PROVIDER_UNAVAILABLE' ? API_ERROR_CODES.PROVIDER_UNAVAILABLE : API_ERROR_CODES.AGENT_UPSTREAM_ERROR
    return sendError(res, code, String(error && (error.message || error)).slice(0, 300))
  }
  const checked = craft.craft.checkReviseOutput(raw, { original: body })
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, checked.errors.join('；'), { errors: checked.errors })

  await writeProse(authorized.root, chapterFile, checked.output)
  const revisionId = uid('rev')
  const now = new Date().toISOString()
  const annotations = all.map((item) => (open.some((row) => row.id === item.id)
    ? { ...item, status: 'resolved', resolvedAt: now, revisionId }
    : item))
  await saveJson(authorized.root, 'annotations.json', { ...store, annotations })
  const revised = await loadJson(authorized.root, 'revisions.json', { schema: '', revisions: [] })
  await saveJson(authorized.root, 'revisions.json', {
    schema: store.schema || craft.craft.collabSchema(),
    revisions: [...(Array.isArray(revised.revisions) ? revised.revisions : []), {
      id: revisionId, bookId: text(request.bookId).trim(), chapterFile,
      annotationIds: open.map((item) => item.id), before: body.length, after: checked.output.length, at: now
    }]
  })
  return sendJson(res, 200, {
    ok: true, chapterFile, resolved: open.length, before: body.length, after: checked.output.length, revisionId
  })
}

async function collabFreeze(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  const scope = text(request.scope).trim()
  const target = text(request.target).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  if (!['chapter', 'section'].includes(scope)) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'scope 只能是 chapter／section')
  if (!target) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, scope === 'chapter' ? 'target 必填（正文文件名）' : 'target 必填（正文文件名#节号）')
  const craft = await craftOf(authorized.root)
  if (!craft.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craft.message)
  if (scope === 'chapter') {
    const abs = joinRoot(authorized.root, target)
    let exists = false
    if (abs) { try { await readFile(abs); exists = true } catch { exists = false } }
    if (!exists) return sendError(res, API_ERROR_CODES.NOT_FOUND, '正文不存在：' + target)
  }
  const store = await loadJson(authorized.root, 'freezes.json', { schema: '', freezes: [] })
  const freeze = { id: uid('frz'), bookId, scope, target, note: text(request.note).trim(), frozenAt: new Date().toISOString() }
  const freezes = [...(Array.isArray(store.freezes) ? store.freezes : []).filter((item) => !(item.scope === scope && item.target === target)), freeze]
  await saveJson(authorized.root, 'freezes.json', { schema: craft.craft.collabSchema(), freezes })
  return sendJson(res, 200, { ok: true, freeze })
}

export const handlers = {
  collabAskCreate,
  collabAsksGet,
  collabAnswer,
  collabAnnotationsGet,
  collabAnnotate,
  collabRevise,
  collabFreeze
}
