/** KnowledgeSearchService：API/MCP/Agent 唯一检索与生产索引编排。 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import {
  knowledgeCacheRoot, publicKnowledgeLibrary, readKnowledgeLibraries, updateKnowledgeLibraryIndex
} from './knowledgeLibraryStore.mjs'
import { computeIndexHash, loadKnowledgeManifest, scanKnowledgeDocuments } from './knowledgeScanner.mjs'
import { deriveKnowledgeIndexState } from './knowledgeIndexState.mjs'
import { resolveKnowledgeDocument } from './knowledgePaths.mjs'

const MAX_HITS = 50
const PROFILE_VERSION = 'knowledge-search@1'
const cache = new Map()
let generation = 0

function fail(code, message, details) { return { ok: false, code, message, ...(details ? { details } : {}) } }
function text(value) { return String(value ?? '') }
function hasLibraryTarget(value) { return value !== undefined && value !== null && text(value).trim() !== '' }
function clip(value, max) {
  const body = text(value)
  if (body.length <= max) return body
  if (max <= 0) return ''
  return body.slice(0, max)
}
function throwIfAborted(signal) {
  if (signal?.aborted) throw Object.assign(new Error('知识库索引任务已取消'), { code: 'REQUEST_CANCELLED' })
}
function inside(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}
function operationFailure(result, fallback) {
  return fail(result?.code || result?.error?.code || 'RUNTIME_CRASHED', text(result?.message || result?.error?.message || fallback || '知识库运行时操作失败'), result?.details || result?.error?.details)
}

function canonicalHit(hit, context) {
  const ref = text(hit?.ref ?? hit?.documentRef ?? hit?.meta?.documentRef ?? hit?.provenance?.documentRef)
  const chunkId = text(hit?.chunkId ?? hit?.meta?.chunkId ?? hit?.provenance?.chunkId ?? hit?.id)
  const rawProvenance = hit?.provenance && typeof hit.provenance === 'object' ? hit.provenance : {}
  return {
    libraryId: context.record.id,
    ref,
    title: text(hit?.title ?? hit?.source ?? ref),
    libraryName: text(context.record.name || context.record.id),
    libraryVersion: text(context.manifest?.version || ''),
    contentRevision: context.contentRevision,
    text: text(hit?.text ?? hit?.content),
    score: Number(hit?.score ?? hit?.distance ?? 0) || 0,
    source: text(hit?.source ?? context.provider),
    hash: text(hit?.hash ?? hit?.documentHash ?? hit?.meta?.documentHash),
    tags: Array.isArray(hit?.tags) ? hit.tags.map(text) : [],
    ...(hit?.selection ? { selection: hit.selection } : rawProvenance.selection ? { selection: rawProvenance.selection } : {}),
    provenance: {
      ...rawProvenance,
      contentRevision: context.contentRevision,
      indexHash: context.indexHash,
      engineVersion: context.runtimeVersion,
      documentRef: ref,
      chunkId,
      locator: text(hit?.locator ?? hit?.meta?.locator ?? rawProvenance.locator ?? chunkId),
      documentHash: text(hit?.documentHash ?? hit?.meta?.documentHash ?? hit?.hash ?? rawProvenance.documentHash)
    }
  }
}

function hitKey(hit) {
  return `${hit.libraryId}\0${hit.ref}\0${hit.provenance.chunkId || hit.provenance.locator}`
}

function roundRobin(queues) {
  const output = []
  const offsets = queues.map(() => 0)
  let remaining = true
  while (remaining) {
    remaining = false
    for (let index = 0; index < queues.length; index++) {
      const hit = queues[index][offsets[index]++]
      if (hit === undefined) continue
      output.push(hit)
      remaining = true
    }
  }
  return output
}

function dedupeAndBudget(hits, budgetChars) {
  const seen = new Set()
  const output = []
  let used = 0
  for (const hit of hits) {
    const key = hitKey(hit)
    if (seen.has(key)) continue
    seen.add(key)
    const separator = output.length ? 1 : 0
    const remaining = Math.max(0, budgetChars - used - separator)
    if (!remaining) continue
    const next = { ...hit, text: clip(hit.text, remaining) }
    used += separator + next.text.length
    output.push(next)
  }
  return output
}

function normalizeFilter(value, field) {
  if (value === undefined || value === null) return { ok: true, values: [] }
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return fail('INVALID_ENTRY', `${field} 必须是字符串数组`)
    const values = value.map((item) => item.trim()).filter(Boolean)
  if (values.length !== value.length || values.some((item, index) => values.indexOf(item) !== index)) {
    return fail('INVALID_ENTRY', `${field} 不能含空值或重复项`)
  }
  return { ok: true, values }
}

function classificationOf(record) {
  const value = record?.classification || {}
  return {
    category: text(value.category),
    categories: [...new Set([
      ...(text(value.category).trim() ? [text(value.category).trim()] : []),
      ...(Array.isArray(value.categories) ? value.categories.map((item) => text(item).trim()).filter(Boolean) : [])
    ])]
  }
}

function matchesCategories(record, categories) {
  if (!categories.length) return true
  const classification = classificationOf(record)
  const values = new Set([...(classification.category ? [classification.category] : []), ...classification.categories])
  return categories.some((category) => values.has(category))
}

function libraryDiagnostic(record, extra = {}) {
  const classification = classificationOf(record)
  return {
    libraryId: record.id, libraryName: text(record.name || record.id), libraryVersion: '',
    classification, enabled: record.enabled !== false,
    contentRevision: text(record.contentRevision), indexStatus: text(record.index?.status || 'never-indexed'),
    status: 'searched', ...extra
  }
}

function failedDiagnostic(record, result) {
  const status = ['INDEX_NOT_READY', 'STALE_INDEX'].includes(result?.code) ? 'unavailable' : 'error'
  return libraryDiagnostic(record, { status, error: { code: text(result?.code || 'RUNTIME_CRASHED'), message: text(result?.message || '知识库检索失败') } })
}

export class KnowledgeSearchService {
  constructor({
    env = process.env, host = null, resolveCapability = null, now = () => new Date().toISOString(),
    runtimeOptionsProvider = null, providerOptionsProvider = null, cacheRootProvider = null,
    operationIdProvider = () => `kb-${randomUUID()}`
  } = {}) {
    this.env = env || process.env
    this.host = host || null
    this.resolveCapability = resolveCapability
    this.runtimeOptionsProvider = runtimeOptionsProvider
    this.providerOptionsProvider = typeof providerOptionsProvider === 'function' && !host?.providerConfigForModules ? providerOptionsProvider : null
    this.cacheRootProvider = cacheRootProvider
    this.operationIdProvider = operationIdProvider
    this.now = now
  }

  invalidate() { cache.clear(); generation += 1 }

  async library(libraryId = '') {
    const current = await readKnowledgeLibraries(this.host?.env || this.env)
    if (!current.ok) return current
    const record = libraryId
      ? current.table.libraries.find((item) => item.id === libraryId)
      : current.table.libraries.find((item) => item.id === current.table.activeLibraryId)
    if (!record) return fail('NOT_FOUND', libraryId ? `知识库不存在：${libraryId}` : '还没有激活知识库')
    if (!record.enabled) return fail('INVALID_ENTRY', `知识库已停用：${record.id}`)
    return { ok: true, record, table: current.table }
  }

  async runtimeOptions(capability = null) {
    const runtime = capability || (typeof this.resolveCapability === 'function' ? this.resolveCapability() : null)
    if (!runtime) return fail('PLUGIN_DEGRADED', '知识库检索运行时未启用或不可用')
    let supplied = null
    try {
      if (typeof this.runtimeOptionsProvider === 'function') supplied = await this.runtimeOptionsProvider()
      else if (this.host?.knowledgeRuntimeOptions) supplied = await this.host.knowledgeRuntimeOptions({ env: this.host.env || this.env, repoRoot: this.host.repoRoot })
    } catch (error) { return fail(error?.code || 'RUNTIME_MISSING', text(error?.message || error)) }
    const options = supplied?.runtime || supplied
    if (!options?.python || !options?.worker) return fail('RUNTIME_MISSING', '宿主未提供固定 HyperGraphRAG Python/worker')
    const hostPython = text(this.host?.knowledgeRuntimeOptions?.python || '')
    const hostWorker = text(this.host?.knowledgeRuntimeOptions?.worker || '')
    if (hostPython && options.python !== hostPython) return fail('RUNTIME_VERSION_MISMATCH', 'runtime Python 与宿主固定路径不一致')
    if (hostWorker && options.worker !== hostWorker) return fail('RUNTIME_VERSION_MISMATCH', 'worker 与宿主固定路径不一致')
    let health = null
    try {
      const response = await runtime.health({ runtime: options })
      health = response?.health && response.ok !== false ? { ...response.health, ok: true } : response
    } catch (error) { health = { ok: false, code: error?.code || 'RUNTIME_MISSING', message: text(error?.message || error) } }
    if (!health || health.ok === false) return fail(health?.code || 'RUNTIME_MISSING', text(health?.message || '知识库运行时不可用'))
    return {
      ok: true, runtime, health,
      runtimeVersion: text(health?.engineVersion ?? health?.version ?? health?.runtimeVersion ?? ''),
      runtime: options,
      runtimeCommit: text(supplied?.runtimeCommit || ''),
      runtimeLockSha256: text(supplied?.runtimeLockSha256 || '')
    }
  }

  async providerOptions() {
    try {
      if (typeof this.providerOptionsProvider === 'function') return await this.providerOptionsProvider()
      if (!this.host?.providerConfigForModules) return null
      const config = await this.host.providerConfigForModules({ env: this.host.env || this.env, repoRoot: this.host.repoRoot })
      const embedding = config?.embedding
      const llm = config?.text
      const options = {}
      if (embedding?.enabled && embedding.provider === 'local' && embedding.endpoint) {
        options.embeddingModule = 'openstory_local_embedding'
        options.embeddingFactory = 'make_embedding'
        options.embeddingConfig = {
          endpoint: embedding.endpoint, model: embedding.model, dim: embedding.dim,
          timeoutMs: embedding.timeoutMs, maxTokenSize: embedding.maxTokenSize,
          batchSize: embedding.batchSize, concurrency: embedding.concurrency
        }
      }
      if (llm?.enabled) {
        if (llm.backend === 'runtime') {
          options.llmModule = 'openstory_dsh_llm'
          options.llmFactory = 'make_llm'
          options.llmConfig = {
            dshCmd: llm.dshCmd, profile: llm.profile, model: llm.model,
            timeoutMs: llm.timeoutMs, repoRoot: llm.repoRoot
          }
        } else if (llm.endpoint && llm.model) {
          options.llmModule = 'openstory_http_llm'
          options.llmFactory = 'make_llm'
          options.llmConfig = {
            endpoint: llm.endpoint, model: llm.model, apiKey: llm.apiKey,
            timeoutMs: llm.timeoutMs, systemPrompt: llm.systemPrompt
          }
        }
      }
      return Object.keys(options).length ? options : null
    } catch { return null }
  }

  async cacheRoot(record) {
    let root
    try {
      root = typeof this.cacheRootProvider === 'function' ? await this.cacheRootProvider() : knowledgeCacheRoot(this.host?.env || this.env)
    } catch { root = '' }
    if (!root) return fail('NO_COURTYARD', '找不到本机知识库缓存院子')
    const cache = resolve(root)
    const source = resolve(record.realRoot)
    if (inside(source, cache) || cache === source) return fail('INVALID_ENTRY', '知识库缓存不得写在源包内')
    return { ok: true, cacheRoot: cache }
  }

  async context(libraryId = '', { capability = null } = {}) {
    const found = await this.library(libraryId)
    if (!found.ok) return found
    const record = found.record
    const loaded = await loadKnowledgeManifest(record.realRoot, record.manifest)
    if (!loaded.ok) return loaded
    const scanned = await scanKnowledgeDocuments(record.realRoot, loaded.manifest, record.customization)
    if (!scanned.ok && scanned.errors.some((error) => error.code === 'PATH_ESCAPE')) return fail('PATH_ESCAPE', '知识库源树含符号链接', { errors: scanned.errors })
    const runtime = capability || (typeof this.resolveCapability === 'function' ? this.resolveCapability() : null)
    const fixtureVersion = text(runtime?.version || runtime?.fixtureVersion || '')
    const fixtureRuntime = Boolean(runtime && runtime.fixture === true && !this.host?.knowledgeRuntimeOptions)
    const runtimeState = fixtureRuntime
      ? { ok: true, runtime, health: { ok: true, engine: runtime.fixtureProvider || 'injected-fixture', engineVersion: fixtureVersion }, runtimeVersion: fixtureVersion, runtime: {}, runtimeCommit: '', runtimeLockSha256: '' }
      : await this.runtimeOptions(runtime)
    const runtimeVersion = runtimeState.ok ? runtimeState.runtimeVersion : ''
    const index = deriveKnowledgeIndexState(record.index, { contentRevision: scanned.revision, runtimeVersion, runtimeAvailable: Boolean(runtime && runtimeState.ok) })
    const customizationHash = createHash('sha256').update(JSON.stringify(record.customization)).digest('hex')
    const indexHash = index.indexHash || computeIndexHash({ contentRevision: scanned.revision, manifestHash: loaded.hash, customizationHash, runtimeVersion, profileVersion: PROFILE_VERSION })
    return {
      ok: true, record, manifest: loaded.manifest, manifestHash: loaded.hash, customizationHash,
      scanned, runtime, runtimeState, runtimeVersion, index, indexHash, contentRevision: scanned.revision
    }
  }

  async searchScope({ scope = 'active', libraryId = '', libraryIds, categories, signal = null } = {}) {
    if (!['global', 'active'].includes(scope)) return fail('INVALID_ENTRY', 'scope 必须是 global 或 active')
    const selected = normalizeFilter(libraryIds, 'libraryIds')
    if (!selected.ok) return selected
    const categoryFilter = normalizeFilter(categories, 'categories')
    if (!categoryFilter.ok) return categoryFilter
    const hasLibraryId = hasLibraryTarget(libraryId)
    if (hasLibraryId && libraryIds !== undefined) {
      return fail('INVALID_ENTRY', 'libraryId 与 libraryIds 不能同时使用')
    }
    const current = await readKnowledgeLibraries(this.host?.env || this.env)
    if (!current.ok) return current
    let records
    if (hasLibraryId) {
      const target = current.table.libraries.find((item) => item.id === text(libraryId).trim())
      if (!target) return fail('NOT_FOUND', `知识库不存在：${text(libraryId).trim()}`)
      records = [target]
    } else if (scope === 'active') {
      const active = current.table.libraries.find((item) => item.id === current.table.activeLibraryId)
      if (!active) return fail('NOT_FOUND', '还没有激活知识库')
      records = [active]
    } else if (selected.values.length) {
      records = selected.values.map((id) => current.table.libraries.find((item) => item.id === id))
      const invalidIndex = records.findIndex((record) => !record)
      if (invalidIndex >= 0) return fail('NOT_FOUND', `知识库不存在：${selected.values[invalidIndex]}`)
      const disabledIndex = records.findIndex((record) => !record.enabled)
      if (disabledIndex >= 0) return fail('INVALID_ENTRY', `知识库已停用：${records[disabledIndex].id}`)
    } else {
      records = current.table.libraries.filter((item) => item.enabled)
    }
    return { ok: true, scope, records, categories: categoryFilter.values, signal }
  }

  async search({ libraryId = '', libraryIds, scope, categories, query, topK, minScore, budgetChars, signal = null } = {}) {
    const q = text(query).trim()
    if (!q) return fail('INVALID_ENTRY', 'query 必填')
    const hasSelectionArguments = libraryIds !== undefined || categories !== undefined
    const effectiveScope = scope ?? (hasSelectionArguments ? 'global' : 'active')
    const selection = await this.searchScope({ scope: effectiveScope, libraryId, libraryIds, categories, signal })
    if (!selection.ok) return selection
    const singleTarget = hasLibraryTarget(libraryId) || effectiveScope === 'active'
    const records = singleTarget
      ? [selection.records.find((record) => record.id === (hasLibraryTarget(libraryId) ? text(libraryId).trim() : selection.records[0]?.id))].filter(Boolean)
      : selection.records.filter((record) => matchesCategories(record, selection.categories))
    if (!records.length) return fail('NOT_FOUND', '没有符合范围与分类条件的知识库')
    const providers = await this.providerOptions()
    const results = []
    const libraries = []
    for (const record of records) {
      if (!record.enabled) {
        const failure = fail('INVALID_ENTRY', `知识库已停用：${record.id}`)
        if (singleTarget) return failure
        libraries.push(failedDiagnostic(record, failure))
        continue
      }
      const result = await this.searchOne({ libraryId: record.id, query: q, topK, minScore, budgetChars: budgetChars ?? 1000, signal, providers, internal: !singleTarget })
      if (!result.ok) {
        libraries.push(failedDiagnostic(record, result))
        if (singleTarget) return result
        continue
      }
      const context = await this.context(record.id)
      libraries.push(libraryDiagnostic(record, {
        libraryVersion: text(context.ok ? context.manifest.version : ''), contentRevision: result.provenance.contentRevision,
        indexStatus: 'fresh', status: 'searched', hitCount: result.hits.length
      }))
      results.push(result)
    }
    if (!results.length) {
      const firstError = libraries.find((library) => library.error)?.error
      return fail(firstError?.code || 'PLUGIN_DEGRADED', firstError?.message || '所选知识库均不可用')
    }
    const budget = Number.isInteger(budgetChars) && budgetChars > 0 ? budgetChars : null
    const merged = dedupeAndBudget(roundRobin(results.map((result) => result.hits)), budget ?? results.reduce((total, result) => total + result.hits.reduce((sum, hit) => sum + hit.text.length, 0) + Math.max(0, result.hits.length - 1), 0))
    return {
      ok: true, scope: effectiveScope, hits: merged, libraries,
      ...(results.length === 1 ? { provenance: results[0].provenance } : {}),
      provider: [...new Set(results.map((result) => result.provider))].join(', ')
    }
  }

  async searchOne({ libraryId = '', query, topK, minScore, budgetChars, signal = null, providers: suppliedProviders } = {}) {
    const q = text(query).trim()
    if (!q) return fail('INVALID_ENTRY', 'query 必填')
    const ctx = await this.context(libraryId)
    if (!ctx.ok) return ctx
    if (!ctx.runtimeState.ok) return ctx.runtimeState
    const retrieval = { ...ctx.manifest.retrievalDefaults, ...ctx.record.customization.retrieval }
    const k = Math.min(MAX_HITS, Number.isInteger(topK) && topK > 0 ? topK : retrieval.topK)
    const threshold = Number.isFinite(minScore) ? minScore : retrieval.minScore
    const budget = Number.isInteger(budgetChars) && budgetChars > 0 ? budgetChars : retrieval.budgetChars
    if (ctx.index.status !== 'fresh') return fail(ctx.index.status === 'never-indexed' ? 'INDEX_NOT_READY' : 'STALE_INDEX', '知识库索引尚未就绪或已过期')
    const cacheLocation = await this.cacheRoot(ctx.record)
    if (!cacheLocation.ok) return cacheLocation
    const key = createHash('sha256').update(JSON.stringify({
      generation, provider: 'hypergraphrag', libraryId: ctx.record.id, revision: ctx.contentRevision,
      indexHash: ctx.indexHash, profile: ctx.record.customization.retrieval, q, k, threshold, budget
    })).digest('hex')
    if (cache.has(key)) return cache.get(key)
    let pointer
    try {
      pointer = await ctx.runtime.readIndex({ cacheRoot: cacheLocation.cacheRoot, libraryId: ctx.record.id, contentRevision: ctx.contentRevision })
    } catch (error) { return fail(error?.code || 'RUNTIME_CRASHED', text(error?.message || error)) }
    if (!pointer?.ok) return operationFailure(pointer, '读取知识库索引失败')
    if (pointer.libraryId !== ctx.record.id || pointer.indexHash !== ctx.indexHash || pointer.contentRevision !== ctx.contentRevision || !isAbsolute(pointer.indexPath)) {
      return fail('STALE_INDEX', 'readIndex 返回的身份与当前库/索引不一致')
    }
    const providers = suppliedProviders === undefined ? await this.providerOptions() : suppliedProviders
    let raw
    try {
      throwIfAborted(signal)
      raw = await ctx.runtime.query({
        libraryId: ctx.record.id, indexPath: pointer.indexPath, indexHash: pointer.indexHash,
        contentRevision: ctx.contentRevision, query: q, topK: k, minScore: threshold,
        ...(providers || {})
      }, { runtime: ctx.runtimeState.runtime, signal })
    } catch (error) {
      return fail(error?.code || 'RUNTIME_CRASHED', text(error?.message || error))
    }
    if (!raw?.ok) return raw
    const provider = text(raw.provider || ctx.runtimeState.health?.engine || 'hypergraphrag')
    const hits = dedupeAndBudget((Array.isArray(raw.hits) ? raw.hits : []).map((hit) => canonicalHit(hit, { ...ctx, provider })), budget)
    const result = {
      ok: true, hits, provider,
      provenance: { libraryId: ctx.record.id, contentRevision: ctx.contentRevision, indexHash: ctx.indexHash, engineVersion: ctx.runtimeVersion }
    }
    if (hits.length || !cache.has(key)) cache.set(key, result)
    return result
  }

  async syncIndex({ libraryId = '', signal = null, update = () => {} } = {}) {
    const ctx = await this.context(libraryId)
    if (!ctx.ok) return ctx
    if (!ctx.runtimeState.ok) return ctx.runtimeState
    const { runtimeCommit, runtimeLockSha256 } = ctx.runtimeState
    if (!runtimeCommit || !runtimeLockSha256) return fail('RUNTIME_VERSION_MISMATCH', '宿主未提供固定 runtime commit/dependency lock')
    const fixtureProviders = !this.host?.providerConfigForModules && typeof this.providerOptionsProvider === 'function'
      ? await this.providerOptionsProvider() : null
    const providers = fixtureProviders || await this.providerOptions()
    if (!providers?.embeddingModule || !providers?.llmModule) {
      const index = { status: 'failed', contentRevision: ctx.contentRevision, indexHash: null, runtimeVersion: ctx.runtimeVersion, builtAt: null, error: 'PROVIDER_UNAVAILABLE' }
      const failedOperationId = text(this.operationIdProvider()).replace(/[^A-Za-z0-9_-]/gu, '')
      if (failedOperationId) await updateKnowledgeLibraryIndex(ctx.record.id, index, this.host?.env || this.env, { operationId: failedOperationId, expectedManifestHash: ctx.manifestHash }).catch(() => {})
      return fail('PROVIDER_UNAVAILABLE', 'embedding 与 text/LLM provider 必须同时配置')
    }
    const cacheLocation = await this.cacheRoot(ctx.record)
    if (!cacheLocation.ok) return cacheLocation
    const operationId = text(this.operationIdProvider()).replace(/[^A-Za-z0-9_-]/gu, '')
    if (!operationId) return fail('INVALID_ENTRY', '索引 operationId 非法')
    const identity = {
      cacheRoot: cacheLocation.cacheRoot, libraryId: ctx.record.id, operationId,
      contentRevision: ctx.contentRevision, manifestHash: ctx.manifestHash,
      customizationHash: ctx.customizationHash, runtimeCommit, runtimeLockSha256,
      engineVersion: ctx.runtimeVersion, profileVersion: PROFILE_VERSION
    }
    let staged = null
    try {
      throwIfAborted(signal)
      update('创建只读文档快照…')
      staged = await ctx.runtime.createIndexStaging({
        ...identity, sourceRoot: ctx.record.realRoot,
        documents: await Promise.all(ctx.scanned.files.map(async (file) => ({
          documentRef: file.ref, title: file.title, tags: file.tags,
          content: await readFile(resolve(ctx.record.realRoot, ...file.ref.split('/')), 'utf8')
        })))
      })
      if (!staged?.ok) return operationFailure(staged, '索引 staging 创建失败')
      throwIfAborted(signal)
      update(`构建索引（${ctx.scanned.files.length} 篇文档）…`)
      let inserted
      try {
        inserted = await ctx.runtime.insert({
          inputDir: staged.inputDir, outputDir: staged.outputDir, libraryId: ctx.record.id,
          operationId, contentRevision: ctx.contentRevision, ...providers
        }, { runtime: ctx.runtimeState.runtime, signal })
      } finally {
        // insert 会污染 worker 的 sys.path/distribution 解析；构建后必须换干净进程。
        try { await ctx.runtime.stop() } catch { /* 发布/读指针不依赖 sidecar */ }
      }
      if (!inserted?.ok) return operationFailure(inserted, '索引构建失败')
      throwIfAborted(signal)
      update('发布索引…')
      const published = await ctx.runtime.publishIndex(identity)
      if (!published?.ok) return operationFailure(published, '索引发布失败')
      update('校验已发布索引…')
      const pointer = await ctx.runtime.readIndex({ cacheRoot: cacheLocation.cacheRoot, libraryId: ctx.record.id, contentRevision: ctx.contentRevision })
      if (!pointer?.ok) return operationFailure(pointer, '读取已发布索引失败')
      if (pointer.libraryId !== ctx.record.id || pointer.indexHash !== staged.indexHash || pointer.contentRevision !== ctx.contentRevision || !isAbsolute(pointer.indexPath)) {
        return fail('STALE_INDEX', '已发布索引身份与本次构建不一致')
      }
      throwIfAborted(signal)
      const index = {
        status: 'fresh', contentRevision: ctx.contentRevision, indexHash: pointer.indexHash,
        runtimeVersion: ctx.runtimeVersion, builtAt: this.now(), error: null
      }
      const saved = await updateKnowledgeLibraryIndex(ctx.record.id, index, this.host?.env || this.env, {
        operationId, expectedManifestHash: ctx.manifestHash
      })
      if (!saved.ok) return saved
      this.invalidate()
      update('索引同步完成')
      return { ok: true, operationId, index, indexPath: pointer.indexPath }
    } catch (error) {
      return fail(error?.code || 'RUNTIME_CRASHED', text(error?.message || error))
    } finally {
      if (staged?.ok) {
        try { await ctx.runtime.cleanupStaging({ cacheRoot: cacheLocation.cacheRoot, libraryId: ctx.record.id, operationId }) } catch { /* 清理失败不改写 fresh */ }
      }
    }
  }

  async catalog({ libraryId = '', libraryIds, categories, scope } = {}) {
    const selection = await this.searchScope({ scope: scope ?? (hasLibraryTarget(libraryId) ? 'active' : 'global'), libraryId, libraryIds, categories })
    if (!selection.ok) return selection
    const items = []
    const libraries = []
    for (const record of selection.records) {
      if (!matchesCategories(record, selection.categories)) continue
      try {
        const ctx = await this.context(record.id)
        if (!ctx.ok) {
          libraries.push(failedDiagnostic(record, ctx))
          continue
        }
        const library = libraryDiagnostic(record, {
          libraryVersion: text(ctx.manifest.version), contentRevision: ctx.contentRevision,
          indexStatus: ctx.index.status, status: 'cataloged', documentCount: ctx.scanned.files.length
        })
        libraries.push(library)
        for (const file of ctx.scanned.files) {
          items.push({
            libraryId: record.id, libraryName: text(record.name || record.id), libraryVersion: library.libraryVersion,
            classification: ctx.scanned.classification, documentRef: file.ref, ref: file.ref, title: file.title,
            excerpt: file.excerpt, tags: file.tags, chars: file.chars, contentHash: file.contentHash,
            contentRevision: ctx.contentRevision, indexStatus: ctx.index.status
          })
        }
      } catch (error) {
        libraries.push(failedDiagnostic(record, { code: error?.code || 'RUNTIME_CRASHED', message: text(error?.message || error) }))
      }
    }
    return { ok: true, scope: selection.scope, items, libraries }
  }

  async read({ libraryId = '', documentRef } = {}) {
    const ctx = await this.context(libraryId)
    if (!ctx.ok) return ctx
    const located = await resolveKnowledgeDocument(ctx.record.realRoot, documentRef)
    if (!located.ok) return located
    const document = ctx.scanned.files.find((file) => file.ref === located.ref)
    if (!document) return fail('NOT_FOUND', `知识库文档不存在：${located.ref}`)
    return { ok: true, document, backlinks: ctx.scanned.backlinks[located.ref] || { linked: [], unlinked: [] }, errors: ctx.scanned.errors, warnings: ctx.scanned.warnings }
  }

  async list() {
    const env = this.host?.env || this.env
    const current = await readKnowledgeLibraries(env)
    if (!current.ok) return current
    return { ok: true, libraries: current.table.libraries.map(publicKnowledgeLibrary), activeLibraryId: current.table.activeLibraryId }
  }
}
