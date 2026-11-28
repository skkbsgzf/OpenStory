import { workbenchEntry } from '../../protocol/moduleEntry.mjs'
import { createHandlers } from './handlers.mjs'
import { KnowledgeSearchService } from './knowledgeSearchService.mjs'

let activeService = null

export function workbenchKnowledgeService() { return activeService }

export const activate = workbenchEntry({
  requires: [{ id: 'base.write', min: 1 }],
  pages: { 'knowledge-base': { id: 'knowledge-base', label: '知识库' } },
  handlers: (context) => {
    let runtime = null
    try { runtime = context.resolve('knowledge.retrieval', { min: 1, maxExclusive: 2 }) } catch { runtime = null }
    activeService = new KnowledgeSearchService({ env: context.host?.env, host: context.host, resolveCapability: () => runtime })
    // OS-234 体验缺口 3：把「设置页配置」变成能力句柄 options——检索调用才真的用得上 provider。
    // 工作台不 import src/host/**，只经 context.host 只读取。
    const providerOptions = () => {
      try {
        const cfg = context.host?.readProviderConfig?.()
        const embed = cfg?.config?.embedding
        if (!embed?.enabled || !embed.endpoint) return null
        return {
          embedding: { endpoint: embed.endpoint, model: embed.model, dim: embed.dim }
        }
      } catch { return null }
    }
    return createHandlers({ host: context.host, service: activeService, runtimeProvider: () => runtime, providerOptions })
  },
  hooks: {
    promptContext: {
      knowledgeBase: async (root, genre, options = {}) => {
        if (!activeService || !text(options?.query ?? options?.brief ?? genre).trim()) return null
        const result = await activeService.search({ query: options.query ?? options.brief ?? genre, ...options })
        return result.ok ? result.hits : null
      }
    },
    startup: {
      knowledgeBase: () => () => { activeService?.invalidate(); activeService = null }
    }
  }
})

function text(value) { return String(value ?? '') }
