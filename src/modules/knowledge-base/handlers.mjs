/** 知识库工作台端点；handler 只做 HTTP/模块边界，业务留在本模块 store/scanner/service。 */
import { KnowledgeSearchService } from './knowledgeSearchService.mjs'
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
function runtimeHealth(runtime) {
  try { return runtime?.health?.() ?? null } catch (error) { return { ok: false, code: error?.code || 'RUNTIME_MISSING', message: error?.message || 'runtime health failed' } }
}

export function createHandlers({ host, service, runtimeProvider = () => null, providerOptions = () => null }) {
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
    if (!scanned.ok && scanned.errors.some((error) => error.code === 'PATH_ESCAPE')) return { ok: false, code: 'PATH_ESCAPE', message: '知识库源树含符号链接' }
    return { ok: true, record: found.record, loaded, scanned }
  }

  async function knowledgeLibrariesGet(ctx) {
    const env = ctx.context?.env || process.env
    const current = await readKnowledgeLibraries(env)
    const result = current.ok ? { ok: true, libraries: current.table.libraries.map(publicKnowledgeLibrary), activeLibraryId: current.table.activeLibraryId } : current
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
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = runtimeProvider()
    const health = runtimeHealth(runtime)
    const index = deriveKnowledgeIndexState(scanned.record.index, { contentRevision: scanned.scanned.revision, runtimeVersion: text(health?.version ?? health?.runtimeVersion ?? ''), runtimeAvailable: Boolean(runtime && health?.ok !== false) })
    return sendJson(ctx.res, 200, { ok: true, libraryId: scanned.record.id, documents: scanned.scanned.files, tags: scanned.scanned.tags, contentRevision: scanned.scanned.revision, indexStatus: index.status, graph: scanned.scanned.graph })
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
    return sendJson(ctx.res, 200, { ok: true, document, backlinks: scanned.backlinks[located.ref] || { linked: [], unlinked: [] } })
  }

  async function knowledgeGraphGet(ctx) {
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    return sendJson(ctx.res, 200, { ok: true, graph: scanned.scanned.graph })
  }

  async function knowledgeSearch(ctx) {
    const env = ctx.context?.env || process.env
    const current = await readKnowledgeLibraries(env)
    if (!current.ok) return sendFailure(ctx.res, sendError, current)
    const libraryId = text(ctx.request.libraryId || current.table.activeLibraryId || '')
    const runtime = runtimeProvider()
    if (!runtime) return sendError(ctx.res, 'PLUGIN_DEGRADED', '知识库检索运行时未启用或不可用')
    const service = new KnowledgeSearchService({ env, resolveCapability: () => runtime })
    const result = await service.search({ ...ctx.request, libraryId })
    return result.ok ? sendJson(ctx.res, 200, result) : sendFailure(ctx.res, sendError, result)
  }

  async function knowledgeIndexStatusGet(ctx) {
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = runtimeProvider()
    let health = null
    try { health = runtime?.health?.() ?? null } catch (error) { health = { ok: false, code: error?.code || 'RUNTIME_MISSING', message: error?.message || 'runtime health failed' } }
    const runtimeVersion = text(health?.version ?? health?.runtimeVersion ?? '')
    const index = deriveKnowledgeIndexState(scanned.record.index, { contentRevision: scanned.scanned.revision, runtimeVersion, runtimeAvailable: Boolean(runtime && health?.ok !== false) })
    return sendJson(ctx.res, 200, { ok: true, libraryId: scanned.record.id, index, contentRevision: scanned.scanned.revision, runtime: { available: Boolean(runtime), version: runtimeVersion, health } })
  }

  /**
   * 索引同步＝**长任务**（几十次 LLM/embedding 调用），一律进后台任务中心。
   * 与 provider 的分工：provider 只提供单次 LLM/向量能力（120s 上限），
   * 这里负责编排——循环调用、进度上报、失败恢复，全在 jobCenter 里跑。
   */
  async function knowledgeIndexSync(ctx) {
    if (ctx.request.confirm !== true) return sendError(ctx.res, 'CONFIRM_REQUIRED', '同步知识库索引必须明确确认')
    const scanned = await scanLibrary(ctx, ctx.request.libraryId)
    if (!scanned.ok) return sendFailure(ctx.res, sendError, scanned)
    const runtime = runtimeProvider()
    if (!runtime) return sendError(ctx.res, 'PLUGIN_DEGRADED', '知识库检索运行时未启用或不可用')
    const health = runtime.health?.()
    if (health?.ok === false) return sendError(ctx.res, 'RUNTIME_MISSING', text(health.message || '知识库运行时不可用'))
    // 预检 provider：缺配置就当场报，不建一个注定失败的任务。
    const options = providerOptions() || undefined
    if (!options?.embedding) {
      return sendError(ctx.res, 'PROVIDER_UNAVAILABLE', 'embedding provider 未配置：先在「设置 · 能力 provider」里启用向量化')
    }
    const job = ctx.host?.submitJob?.({
      kind: 'knowledge:index',
      label: `建索引：${text(scanned.record.name || scanned.record.id)}`,
      root: scanned.record.realRoot,
      run: async ({ update }) => {
        update(`开始建索引（${scanned.scanned.files.length} 篇文档）…`)
        const tick = setInterval(() => update('索引构建中…'), 30_000)
        try {
          const result = await runtime.insert(
            { libraryId: scanned.record.id, root: scanned.record.realRoot, manifest: scanned.loaded.manifest, documents: scanned.scanned.files, contentRevision: scanned.scanned.revision },
            options
          )
          if (!result?.ok) {
            const detail = result?.error?.message || result?.message || '未知原因'
            update(`索引构建失败：${detail}`)
            throw new Error(detail)
          }
          update('索引构建完成')
          return { operationId: text(result.operationId), index: result.index || { status: 'fresh', contentRevision: scanned.scanned.revision } }
        } finally { clearInterval(tick) }
      }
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
