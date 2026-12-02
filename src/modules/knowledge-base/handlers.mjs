/** 知识库工作台端点；handler 只做 HTTP/模块边界，业务留在同一个激活 service。 */
import {
  createEmptyKnowledgeLibrary, previewKnowledgeLibrary, publicKnowledgeLibrary,
  readKnowledgeLibraries, registerKnowledgeLibrary, setKnowledgeLibraryState
} from './knowledgeLibraryStore.mjs'
import { loadKnowledgeManifest, scanKnowledgeDocuments } from './knowledgeScanner.mjs'
import { resolveKnowledgeDocument } from './knowledgePaths.mjs'
import { deriveKnowledgeIndexState } from './knowledgeIndexState.mjs'

function sendFailure(res, sendError, failure) {
  return sendError(res, failure.code || 'INVALID_ENTRY', failure.message || '知识库操作失败', failure.details)
}

export function createHandlers({ host, service }) {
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
    return result.ok ? sendJson(ctx.res, 200, result) : sendFailure(ctx.res, sendError, result)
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

  return {
    knowledgeLibrariesGet, knowledgeLibraryPreview, knowledgeLibraryRegister, knowledgeLibraryCreate,
    knowledgeLibraryStatePut, knowledgeLibraryCustomizationPut, knowledgeDocumentsGet,
    knowledgeDocumentGet, knowledgeGraphGet, knowledgeSearch, knowledgeIndexStatusGet, knowledgeIndexSync
  }
}
