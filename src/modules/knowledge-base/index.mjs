import { workbenchEntry } from '../../protocol/moduleEntry.mjs'
import { createHandlers } from './handlers.mjs'
import { KnowledgeSearchService } from './knowledgeSearchService.mjs'

const services = new WeakMap()
let activationSerial = 0
let activeService = null

export function workbenchKnowledgeService() { return activeService }

export const activate = workbenchEntry({
  requires: [{ id: 'base.write', min: 1 }],
  pages: { 'knowledge-base': { id: 'knowledge-base', label: '知识库' } },
  handlers: (context) => {
    const serial = ++activationSerial
    let runtime = null
    try {
      const resolved = context.resolve('knowledge.retrieval', { min: 1, maxExclusive: 2 })
      runtime = resolved?.capability || resolved
    } catch { runtime = null }
    // 一个激活层只创建一个 service；API handler 与 Agent promptContext 钩子共享同一实例。
    // 固定 python/worker 与真实 provider 都经 context.host 异步读取，模块不 import src/host/**。
    const service = new KnowledgeSearchService({
      env: context.host?.env,
      host: context.host,
      resolveCapability: () => runtime,
      runtimeOptionsProvider: context.host?.knowledgeRuntimeOptions
        ? () => context.host.knowledgeRuntimeOptions({ env: context.host.env, repoRoot: context.host.repoRoot })
        : null,
      providerOptionsProvider: null
    })
    activeService = service
    // OS-319d：人格库是可选依赖（agent 内核可被停用，知识库工作台仍要能用）。
    // 缺句柄不抛错——只在作家书表的两个端点被调时才回 PLUGIN_DEGRADED。
    let personaStore = null
    try {
      const resolved = context.resolve('persona.store', { min: 1 })
      if (resolved?.ok !== false) personaStore = resolved?.capability || resolved
    } catch { personaStore = null }
    const handlers = createHandlers({ host: context.host, service, personaStore })
    if (runtime) services.set(runtime, { service, serial })
    return handlers
  },
  hooks: (context) => {
    let runtime = null
    try {
      const resolved = context.resolve('knowledge.retrieval', { min: 1, maxExclusive: 2 })
      runtime = resolved?.capability || resolved
    } catch { /* 无运行时仍保留浏览端点 */ }
    const bound = runtime ? services.get(runtime) : null
    const service = bound?.service || activeService
    return {
      promptContext: {
        knowledgeBase: async (_root, _genre, options = {}) => {
          if (!service || !String(options?.query ?? options?.brief ?? '').trim()) return null
          const result = await service.search({ ...options, scope: options.scope || (options.libraryId ? 'active' : 'global'), query: options.query ?? options.brief })
          if (!result.ok) return null
          return result.hits.map((hit) => ({
            ...hit,
            libraryName: result.libraries?.find((library) => library.libraryId === hit.libraryId)?.libraryName || hit.libraryId,
            contentRevision: hit.provenance?.contentRevision || result.provenance?.contentRevision || ''
          }))
        }
      },
      startup: {
        knowledgeBase: () => () => {
          if (bound && bound.serial !== activationSerial) return
          service?.invalidate()
          if (activeService === service) activeService = null
        }
      }
    }
  }
})
