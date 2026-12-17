/** 知识库工作台端点；handler 只做 HTTP/模块边界，业务留在同一个激活 service。 */
import { createHash } from 'node:crypto'
import {
  createEmptyKnowledgeLibrary, previewKnowledgeLibrary, publicKnowledgeLibrary,
  readKnowledgeLibraries, registerKnowledgeLibrary, setKnowledgeLibraryState
} from './knowledgeLibraryStore.mjs'
import { loadKnowledgeManifest, scanKnowledgeDocuments } from './knowledgeScanner.mjs'
import { resolveKnowledgeDocument } from './knowledgePaths.mjs'
import { deriveKnowledgeIndexState } from './knowledgeIndexState.mjs'
import { askKnowledge } from './askService.mjs'
import { listProductPacks, resolvePackRoot } from './knowledgeShelf.mjs'
// 草稿落盘走底座契约（模块允许 import src/protocol/**）：与「未保存编辑草稿」同一位置与同一写通道。
import { saveDraft, loadDraft } from '../../protocol/libState.mjs'

/**
 * 问答结果作为「已产生未采纳」的内容落草稿目录。
 * 模块名取命名表里的概念 id（`knowledge-base` 的 logModule 是 null——它是全局库、不落库内日志），
 * 不另造中文正名：`drafts/` 的目录名沿用概念 id，与其它模块同一口径。
 */
const ASK_DRAFT_MODULE = 'knowledge-base'
/** 等结果模式的默认上限：与 provider 短任务上限同量级（问答是十秒级单次调用）。 */
const DEFAULT_WAIT_MS = 60_000

/** OS-319d：作家书桌的人/id 与笔记子类口径；persona 域内部实现只经 persona.store 句柄取用。 */
const PERSONA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const PERSONA_NOTE_KINDS = ['note', 'appreciation', 'theory']
const PERSONA_DESK_KINDS = ['memory', 'taste', 'stance', 'study', 'habit']
const stringArray = (value, limit) => Array.isArray(value) ? value.map((item) => String(item ?? '')).filter(Boolean).slice(0, limit) : []
function personaDeskDocId() {
  const suffix = createHash('sha256').update(`${Date.now()}:${Math.random()}`).digest('hex').slice(0, 4)
  return `study_desk_${Date.now().toString(36)}_${suffix}`
}

function askDraftId(query, scopeKey) {
  return `ask-${createHash('sha256').update(`${scopeKey}\u0000${query}`).digest('hex').slice(0, 24)}`
}

function sendFailure(res, sendError, failure) {
  return sendError(res, failure.code || 'INVALID_ENTRY', failure.message || '知识库操作失败', failure.details)
}

export function createHandlers({ host, service, personaStore = null }) {
  const { sendError, sendJson, text } = host

  async function activeLibrary(ctx, libraryId) {
    const table = await readKnowledgeLibraries(ctx.context?.env ?? process.env)
    if (!table.ok) return table
    const record = table.table.libraries.find((item) => item.id === libraryId)
    if (!record) return { ok: false, code: 'NOT_FOUND', message: `知识库不存在：${libraryId}` }
    if (!record.enabled) return { ok: false, code: 'INVALID_ENTRY', message: `知识库已停用：${record.id}` }
    return { ok: true, record }
  }

  async function scanLibrary(ctx, libraryId) {
    const found = await activeLibrary(ctx, libraryId)
    if (!found.ok) return found
    const loaded = await loadKnowledgeManifest(found.record.realRoot, found.record.manifest)
    if (!loaded.ok) return loaded
    const scanned = await scanKnowledgeDocuments(found.record.realRoot, loaded.manifest, found.record.customization)
    if (!scanned.ok && scanned.errors.some((error) => error.code === 'PATH_ESCAPE')) return { ok: false, code: 'PATH_ESCAPE', message: '知识库源树含符号链接', errors: scanned.errors }
    return { ok: true, record: found.record, loaded, scanned }
  }

  async function runtimeState(ctx, libraryId) {
    const context = await service.context(libraryId)
    return context.ok ? { ok: true, ...context.runtimeState } : context
  }

  async function knowledgeLibrariesGet(ctx) {
    const result = await service.list()
    if (!result.ok) return sendFailure(ctx.res, sendError, result)
    // OS-282：产品货架与已登记清单一并回。货架读不到（部署缺目录、包坏）只是少了 shelf，
    // 不该让「列已登记库」这个核心读面跟着失败——所以这里降级成空数组。
    const shelf = await listProductPacks({ repoRoot: host.repoRoot, registered: result.libraries ?? [] })
      .catch(() => ({ ok: false, packs: [] }))
    return sendJson(ctx.res, 200, { ...result, shelf: shelf.ok ? shelf.packs : [] })
  }

  /**
   * OS-282：装一个产品知识包。走既有「预览→确认」唯一写路径，不另开写盘口子。
   * `confirm !== true` 一律拒——装库是动清单的操作，Agent 必须显式带确认位。
   */
  async function knowledgePackInstall(ctx) {
    const env = ctx.context?.env ?? process.env
    if (ctx.request?.confirm !== true) return sendFailure(ctx.res, sendError, { code: 'CONFIRM_REQUIRED', message: '装产品知识包必须明确确认（confirm: true）' })
    const root = resolvePackRoot(host.repoRoot, ctx.request?.id)
    if (!root) return sendFailure(ctx.res, sendError, { code: 'NOT_FOUND', message: `产品货架没有这个包：${String(ctx.request?.id ?? '')}` })
    const preview = await previewKnowledgeLibrary({ root }, env)
    if (!preview.ok) return sendFailure(ctx.res, sendError, preview)
    const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true, source: 'seed' }, env)
    if (!registered.ok) return sendFailure(ctx.res, sendError, registered)
    service.invalidate()
    return sendJson(ctx.res, 200, { ok: true, library: publicKnowledgeLibrary(registered.library), operationId: registered.operationId })
  }

  async function knowledgeLibraryPreview(ctx) {
    const result = await previewKnowledgeLibrary(ctx.request, ctx.context?.env ?? process.env)
    return result.ok ? sendJson(ctx.res, 200, result) : sendFailure(ctx.res, sendError, result)
  }

  async function knowledgeLibraryRegister(ctx) {
    const result = await registerKnowledgeLibrary(ctx.request, ctx.context?.env ?? process.env)
    if (!result.ok) return sendFailure(ctx.res, sendError, result)
    service.invalidate()
    return sendJson(ctx.res, 200, { ok: true, library: publicKnowledgeLibrary(result.library), operationId: result.operationId })
  }

  async function knowledgeLibraryCreate(ctx) {
    const result = await createEmptyKnowledgeLibrary(ctx.request, ctx.context?.env ?? process.env)
    if (!result.ok) return sendFailure(ctx.res, sendError, result)
    service.invalidate()
    const record = result.table.libraries.find((item) => item.id === ctx.request.id)
    return sendJson(ctx.res, 200, { ok: true, library: publicKnowledgeLibrary(record), operationId: result.operationId })
  }

  async function knowledgeLibraryStatePut(ctx) {
    const result = await setKnowledgeLibraryState(ctx.request.libraryId, { enabled: ctx.request.enabled, activate: ctx.request.activate }, ctx.context?.env ?? process.env)
    if (!result.ok) return sendFailure(ctx.res, sendError, result)
    service.invalidate()
    const record = result.table.libraries.find((item) => item.id === ctx.request.libraryId)
    return sendJson(ctx.res, 200, { ok: true, library: publicKnowledgeLibrary(record), activeLibraryId: result.table.activeLibraryId })
  }

  async function knowledgeLibraryCustomizationPut(ctx) {
    const result = await setKnowledgeLibraryState(ctx.request.libraryId, { customization: ctx.request.customization }, ctx.context?.env ?? process.env)
    if (!result.ok) return sendFailure(ctx.res, sendError, result)
    service.invalidate()
    const record = result.table.libraries.find((item) => item.id === ctx.request.libraryId)
    return sendJson(ctx.res, 200, { ok: true, library: publicKnowledgeLibrary(record) })
  }

  async function knowledgeDocumentsGet(ctx) {
    if (!ctx.request.libraryId) {
      const categories = typeof ctx.request.categories === 'string'
        ? ctx.request.categories.split(',').map((item) => item.trim()).filter(Boolean)
        : ctx.request.categories
      const result = await service.catalog({ ...ctx.request, categories })
      return result.ok ? sendJson(ctx.res, 200, result) : sendFailure(ctx.res, sendError, result)
    }
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = await runtimeState(ctx, scanned.record.id)
    const runtimeVersion = runtime.ok ? runtime.runtimeVersion : ''
    const index = deriveKnowledgeIndexState(scanned.record.index, {
      contentRevision: scanned.scanned.revision, runtimeVersion,
      runtimeAvailable: Boolean(runtime.ok && runtime.runtime)
    })
    return sendJson(ctx.res, 200, {
      ok: true, libraryId: scanned.record.id, documents: scanned.scanned.files,
      classification: scanned.scanned.classification, tags: scanned.scanned.tags,
      contentRevision: scanned.scanned.revision, indexStatus: index.status,
      graph: scanned.scanned.graph, errors: scanned.scanned.errors, warnings: scanned.scanned.warnings,
      ...(runtime.ok ? {} : { runtimeError: { code: runtime.code, message: runtime.message } })
    })
  }

  async function knowledgeDocumentGet(ctx) {
    const env = ctx.context?.env || process.env
    const current = await readKnowledgeLibraries(env)
    if (!current.ok) return sendFailure(ctx.res, sendError, current)
    const record = current.table.libraries.find((item) => item.id === ctx.request.libraryId)
    if (!record) return sendError(ctx.res, 'NOT_FOUND', `知识库不存在：${ctx.request.libraryId}`)
    if (!record.enabled) return sendError(ctx.res, 'INVALID_ENTRY', `知识库已停用：${record.id}`)
    const loaded = await loadKnowledgeManifest(record.realRoot, record.manifest)
    if (!loaded.ok) return sendFailure(ctx.res, sendError, loaded)
    const scanned = await scanKnowledgeDocuments(record.realRoot, loaded.manifest, record.customization)
    const located = await resolveKnowledgeDocument(record.realRoot, ctx.request.documentRef)
    if (!located.ok) return sendFailure(ctx.res, sendError, located)
    const document = scanned.files.find((file) => file.ref === located.ref)
    if (!document) return sendError(ctx.res, 'NOT_FOUND', `知识库文档不存在：${located.ref}`)
    return sendJson(ctx.res, 200, {
      ok: true, document, classification: scanned.classification,
      backlinks: scanned.backlinks[located.ref] || { linked: [], unlinked: [] },
      errors: scanned.errors, warnings: scanned.warnings
    })
  }

  async function knowledgeGraphGet(ctx) {
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    return sendJson(ctx.res, 200, { ok: true, graph: scanned.scanned.graph, classification: scanned.classification, errors: scanned.scanned.errors, warnings: scanned.scanned.warnings })
  }

  async function knowledgeSearch(ctx) {
    const result = await service.search(ctx.request)
    return result.ok ? sendJson(ctx.res, 200, result) : sendFailure(ctx.res, sendError, result)
  }

  /**
   * 问答（OS-264）：检索 → 组装 → 模型单次 → 答案＋引用。
   * 两种模式：wait:true 等任务结束直接回结果；缺省立刻回 jobId，前端走任务球。
   * 空命中不调模型；检索不可用/模型不可用都回类型化错误，不回空答案。
   */
  async function knowledgeAsk(ctx) {
    const request = ctx.request && typeof ctx.request === 'object' ? ctx.request : {}
    const query = text(request.query).trim()
    if (!query) return sendError(ctx.res, 'INVALID_ENTRY', 'query 必填')
    // 范围口径统一：问答默认全局（与知识库「全局文档」定位一致）；给了 libraryId 就只问那一个库。
    // 不能沿用检索的「什么都不传＝active」默认——那会让 active 的结果写进 global 的缓存键。
    const scope = text(request.scope).trim() || 'global'
    const categories = Array.isArray(request.categories) ? request.categories : undefined
    const libraryIds = Array.isArray(request.libraryIds) ? request.libraryIds : undefined
    const libraryId = text(request.libraryId).trim() || undefined
    // 显式 active 与单库参数互斥：search 的 active 分支只认活动库、会忽略 libraryIds，
    // 两者同发会「答成活动库」。宁可拒绝，也不给静默答错库的机会。
    if (scope === 'active' && (libraryId || libraryIds)) {
      return sendError(ctx.res, 'INVALID_ENTRY', "scope:'active' 不能与 libraryId／libraryIds 同用；要指定库请用 scope:'global'")
    }
    // root 必须先过库清单授权：否则任意可写目录都能被写入草稿，且未授权 root 会让模块停用闸失效。
    let root = ''
    const requestedRoot = text(request.root).trim()
    if (requestedRoot) {
      const authorized = host.authorizeRoot(ctx.allowlist, requestedRoot)
      if (!authorized.ok) return sendError(ctx.res, authorized.code, authorized.message, authorized.details)
      root = authorized.root
    }
    const wait = request.wait === true
    // runText 是宿主注入的单发模型端口（provider 短任务通道）。
    if (typeof host.runText !== 'function') return sendError(ctx.res, 'PROVIDER_UNAVAILABLE', '宿主未提供文本模型通道')
    // env 必须用宿主环境（测试注入的临时 LOCALAPPDATA），不许回落 process.env。
    const llm = async (prompt) => host.runText({ prompt, maxTokens: 1600 }, host.env)

    // 范围键只有一个来源：catalog 的库 revision 快照。问答侧不再自己拼一套
    // （首版两侧算法不同，二次提问永远不命中缓存）。
    const scopeKeyOf = async () => {
      const selection = libraryId ? { libraryIds: [libraryId] } : libraryIds ? { libraryIds } : {}
      const catalog = await service.catalog({ scope, ...(categories ? { categories } : {}), ...selection })
      const libraries = catalog?.ok
        ? (Array.isArray(catalog.libraries) ? catalog.libraries : []).map((item) => [item.libraryId || item.id, item.contentRevision || '']).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
        : []
      return { scopeKey: JSON.stringify({ scope, categories: categories || [], libraryIds: libraryId ? [libraryId] : libraryIds || [], libraries }), libraries }
    }

    const runAsk = async () => {
      const out = await askKnowledge({ service, query, scope, categories, libraryIds: libraryId ? [libraryId] : libraryIds, llm })
      if (!out.ok) return out
      const scopeKey = (await scopeKeyOf()).scopeKey
      const payload = { ...out, queriedAt: new Date().toISOString(), scopeKey }
      if (root) {
        const draftId = askDraftId(query, scopeKey)
        const saved = await saveDraft(root, {
          module: ASK_DRAFT_MODULE,
          id: draftId,
          text: out.answer,
          meta: { ask: true, query, scopeKey, citations: out.citations, evidence: out.evidence, noEvidence: out.noEvidence }
        })
        if (saved.ok) payload.draftId = draftId
      }
      return payload
    }

    // 缓存：同一 root + 同一范围 + 同一问题，且各库 revision 未变 → 命中上一次的草稿。
    if (root) {
      const { scopeKey, libraries } = await scopeKeyOf()
      const probe = await askKnowledgeCacheProbe({ query, scopeKey, libraries, root })
      if (probe.hit) return sendJson(ctx.res, 200, { ...probe.hit, cached: true, async: false })
    }

    if (wait) {
      const result = await runAsk()
      if (!result.ok) return sendFailure(ctx.res, sendError, result)
      return sendJson(ctx.res, 200, { ...result, async: false })
    }

    const job = host.submitJob({
      kind: 'provider:text',
      label: `知识库问答：${query.slice(0, 24)}`,
      root,
      run: async ({ update }) => {
        update('正在检索知识库')
        const result = await runAsk()
        // 失败要抛：jobCenter 只有 catch 到才把任务标成 failed。若 return {ok:false}，
        // 任务会显示成「完成」而结果里才是失败——任务球上读不出来（OS-264 自审发现）。
        if (!result.ok) {
          update('问答失败')
          throw Object.assign(new Error(result.message || '问答失败'), { code: result.code })
        }
        update(result.noEvidence ? '没有找到依据' : '已生成答案与引用')
        return result
      }
    })
    if (!job?.id) return sendError(ctx.res, 'PLUGIN_DEGRADED', '任务中心不可用，无法提交问答任务')
    return sendJson(ctx.res, 200, { ok: true, async: true, jobId: job.id, job })
  }

  /**
   * 缓存探测：同一 root + 同一范围 + 同一问题，且**各库 contentRevision 未变** → 复用上次答案。
   * 只读 catalog 拿 revision，不触发检索与模型；范围或 revision 变了就当没有缓存。
   */
  async function askKnowledgeCacheProbe({ query, scopeKey, libraries, root }) {
    if (!root) return { hit: null }
    const draftId = askDraftId(query, scopeKey)
    const loaded = await loadDraft(root, ASK_DRAFT_MODULE, draftId)
    if (!loaded?.ok || !loaded.draft) return { hit: null }
    const meta = loaded.draft.meta
    if (!meta || meta.ask !== true || meta.scopeKey !== scopeKey) return { hit: null }
    return {
      hit: {
        ok: true,
        answer: text(loaded.draft.text),
        citations: Array.isArray(meta.citations) ? meta.citations : [],
        evidence: Array.isArray(meta.evidence) ? meta.evidence : [],
        libraries: libraries.map(([libraryId]) => ({ libraryId })),
        noEvidence: meta.noEvidence === true,
        diagnostics: [],
        draftId
      }
    }
  }

  async function knowledgeIndexStatusGet(ctx) {
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = await runtimeState(ctx, scanned.record.id)
    const runtimeVersion = runtime.ok ? runtime.runtimeVersion : ''
    const index = deriveKnowledgeIndexState(scanned.record.index, {
      contentRevision: scanned.scanned.revision, runtimeVersion,
      runtimeAvailable: Boolean(runtime.ok && runtime.runtime)
    })
    return sendJson(ctx.res, 200, {
      ok: true, libraryId: scanned.record.id, index, contentRevision: scanned.scanned.revision,
      runtime: runtime.ok
        ? { available: true, version: runtimeVersion, health: runtime.health }
        : { available: false, version: runtimeVersion, health: { ok: false, code: runtime.code, message: runtime.message } }
    })
  }

  /** 索引同步是长任务：请求线程只提交，service 持有 staging→publish→read→fresh 全流程。 */
  async function knowledgeIndexSync(ctx) {
    if (ctx.request.confirm !== true) return sendError(ctx.res, 'CONFIRM_REQUIRED', '同步知识库索引必须明确确认')
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = await runtimeState(ctx, scanned.record.id)
    if (!runtime.ok) return sendFailure(ctx.res, sendError, runtime)
    const providers = await service.providerOptions()
    if (!providers?.embeddingModule || !providers?.llmModule) {
      return sendError(ctx.res, 'PROVIDER_UNAVAILABLE', 'embedding 与 text/LLM provider 必须同时配置')
    }
    const job = host.submitJob({
      kind: 'knowledge:index',
      label: `建索引：${text(scanned.record.name || scanned.record.id)}`,
      root: scanned.record.realRoot,
      run: async ({ update, signal }) => service.syncIndex({ libraryId: scanned.record.id, signal, update })
    })
    if (!job?.id) return sendError(ctx.res, 'PLUGIN_DEGRADED', '任务中心不可用，无法提交索引任务')
    return sendJson(ctx.res, 200, { ok: true, async: true, jobId: job.id, job })
  }

  /**
   * OS-319d 作家书桌·读：小满人格库篇目（Markdown 为源＋旧 JSON 双读）。
   * 只做 HTTP/模块边界：root 先过库清单授权，列表交给 persona.store 句柄；
   * 条目自带已剥 front matter 的 body，handler 不再解析文件。
   */
  async function knowledgePersonaDeskGet(ctx) {
    const authorized = host.authorizeRoot(ctx.allowlist, text(ctx.request?.root).trim())
    if (!authorized.ok) return sendError(ctx.res, authorized.code, authorized.message, authorized.details)
    const id = text(ctx.request?.id).trim() || 'xiaoman'
    if (!PERSONA_ID_RE.test(id)) return sendError(ctx.res, 'INVALID_ENTRY', `人格 id 非法：${id}`)
    if (!personaStore || typeof personaStore.list !== 'function') {
      return sendError(ctx.res, 'PLUGIN_DEGRADED', '人格库不可用：persona.store 未登记')
    }
    let listed
    try {
      listed = await personaStore.list(authorized.root, { id, includeLegacy: true })
    } catch (error) {
      return sendError(ctx.res, 'PLUGIN_DEGRADED', `人格库读取失败：${text(error?.message || error)}`)
    }
    if (!listed?.ok) return sendError(ctx.res, 'PLUGIN_DEGRADED', text(listed?.message || '人格库不可用'))
    const items = Array.isArray(listed.items) ? listed.items : []
    const counts = { total: items.length }
    for (const kind of PERSONA_DESK_KINDS) counts[kind] = 0
    for (const item of items) {
      const kind = text(item?.kind)
      if (Object.prototype.hasOwnProperty.call(counts, kind)) counts[kind] += 1
    }
    return sendJson(ctx.res, 200, { ok: true, id: text(listed.id || id), items, counts })
  }

  /**
   * OS-319d 作家书桌·写：经 persona.store.put 写一条 study 笔记，不在 handler 拼路径/写文件。
   * docId 服务端生成（稳定合法且不覆盖）；owner 与 declaredOwner 同值以过归属校验。
   */
  async function knowledgePersonaNotePut(ctx) {
    const authorized = host.authorizeRoot(ctx.allowlist, text(ctx.request?.root).trim())
    if (!authorized.ok) return sendError(ctx.res, authorized.code, authorized.message, authorized.details)
    const id = text(ctx.request?.id).trim() || 'xiaoman'
    if (!PERSONA_ID_RE.test(id)) return sendError(ctx.res, 'INVALID_ENTRY', `人格 id 非法：${id}`)
    const title = text(ctx.request?.title).trim()
    const body = text(ctx.request?.body).trim()
    if (!title || !body) return sendError(ctx.res, 'INVALID_ENTRY', '标题与正文不能为空')
    const noteKind = PERSONA_NOTE_KINDS.includes(ctx.request?.kind) ? ctx.request.kind : 'note'
    const tags = stringArray(ctx.request?.tags, 4)
    const from = stringArray(ctx.request?.from)
    if (!personaStore || typeof personaStore.put !== 'function') {
      return sendError(ctx.res, 'PLUGIN_DEGRADED', '人格库不可用：persona.store 未登记')
    }
    const docId = personaDeskDocId()
    const saved = await personaStore.put(authorized.root, {
      id,
      docId,
      kind: 'study',
      owner: `persona:${id}`,
      declaredOwner: `persona:${id}`,
      title,
      when: noteKind,
      tags,
      from,
      source: 'knowledgePersonaNotePut',
      body
    })
    if (!saved?.ok) return sendFailure(ctx.res, sendError, saved)
    return sendJson(ctx.res, 200, {
      ok: true,
      file: saved.file,
      revision: saved.revision,
      doc: {
        id: docId, kind: 'study', noteKind, title, tags, from,
        owner: `persona:${id}`, revision: saved.revision
      }
    })
  }

  return {
    knowledgeLibrariesGet, knowledgeLibraryPreview, knowledgeLibraryRegister, knowledgeLibraryCreate,
    knowledgePackInstall,
    knowledgeLibraryStatePut, knowledgeLibraryCustomizationPut, knowledgeDocumentsGet,
    knowledgeDocumentGet, knowledgeGraphGet, knowledgeSearch, knowledgeAsk, knowledgeIndexStatusGet, knowledgeIndexSync,
    knowledgePersonaDeskGet, knowledgePersonaNotePut
  }
}
