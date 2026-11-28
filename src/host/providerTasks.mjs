/**
 * 能力 provider 单发执行（OS-234）——**所有调用一律经 jobCenter**。
 *
 * 作者立的两条前提在这里落成代码约束：
 *   1. 单程短任务：一次请求一次响应；超过 PROVIDER_SHORT_TASK_LIMIT_MS 直接失败，
 *      不做重试风暴、不排队续跑、不持有会话。
 *   2. 全部进任务中心：runProviderTask() 是唯一入口，内部只用 submitJob；
 *      绝不写 agent sessions / agent-config / SSE 对话流。
 *
 * 因此本模块不 import 任何 agent-runtime 实现——provider 是并列能力，不是 runtime 的一部分。
 */
import { submitJob } from './jobCenter.mjs'
import { purposeReady, PROVIDER_SHORT_TASK_LIMIT_MS, readProviderConfig } from './providerConfig.mjs'

const text = (value) => String(value ?? '')

/** provider 任务的 kind 前缀：任务中心里一眼能分辨「这不是 agent 任务」。 */
export const PROVIDER_KIND_PREFIX = 'provider'

function providerKind(purpose) {
  return `${PROVIDER_KIND_PREFIX}:${purpose}`
}

/** 带超时的 fetch：超时即 abort，不重试（重试属于长任务编排，归 agent runtime）。 */
async function fetchWithTimeout(url, init, timeoutMs) {
  const limit = Math.min(timeoutMs > 0 ? timeoutMs : 30_000, PROVIDER_SHORT_TASK_LIMIT_MS)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), limit)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 单次文本补全（短任务）。
 * @param {{prompt:string, system?:string, maxTokens?:number, temperature?:number}} input
 */
export async function runTextOnce(input, env = process.env) {
  const loaded = await readProviderConfig(env)
  const ready = purposeReady(loaded.config, 'text')
  if (!ready.ok) {
    throw Object.assign(new Error(`text provider 不可用：${ready.reason}`), { code: 'PROVIDER_UNAVAILABLE', reason: ready.reason })
  }
  const { endpoint, model, apiKey, timeoutMs } = ready.settings
  const messages = [
    ...(input.system ? [{ role: 'system', content: text(input.system) }] : []),
    { role: 'user', content: text(input.prompt) }
  ]
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: Number(input.maxTokens) > 0 ? Number(input.maxTokens) : 1024,
      temperature: Number.isFinite(input.temperature) ? input.temperature : 0.2,
      stream: false
    })
  }, timeoutMs)
  if (!response.ok) {
    throw Object.assign(new Error(`text provider HTTP ${response.status}`), { code: 'PROVIDER_UPSTREAM_ERROR', status: response.status })
  }
  const payload = await response.json()
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw Object.assign(new Error('text provider 返回空内容'), { code: 'PROVIDER_EMPTY_RESULT' })
  }
  return { text: content, model: text(payload.model || model), usage: payload.usage ?? null }
}

/**
 * 单次向量化（短任务）。支持 OpenAI 兼容 /v1/embeddings（本地服务与外接都走这条）。
 * @param {{input:string|string[]}} input
 */
export async function runEmbeddingOnce(input, env = process.env) {
  const loaded = await readProviderConfig(env)
  const ready = purposeReady(loaded.config, 'embedding')
  if (!ready.ok) {
    throw Object.assign(new Error(`embedding provider 不可用：${ready.reason}`), { code: 'PROVIDER_UNAVAILABLE', reason: ready.reason })
  }
  const { endpoint, model, apiKey, timeoutMs, dim } = ready.settings
  const values = Array.isArray(input.input) ? input.input.map(text) : [text(input.input)]
  const response = await fetchWithTimeout(`${endpoint.replace(/\/+$/u, '')}/v1/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({ model, input: values })
  }, timeoutMs)
  if (!response.ok) {
    throw Object.assign(new Error(`embedding provider HTTP ${response.status}`), { code: 'PROVIDER_UPSTREAM_ERROR', status: response.status })
  }
  const payload = await response.json()
  const rows = Array.isArray(payload?.data) ? payload.data.slice().sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0)) : []
  if (rows.length !== values.length) {
    throw Object.assign(new Error('embedding provider 返回条数与输入不一致'), { code: 'PROVIDER_EMPTY_RESULT' })
  }
  return { vectors: rows.map((row) => Array.isArray(row.embedding) ? row.embedding : []), model: text(payload.model || model), dim: Number(dim) || null }
}

/**
 * **唯一**向 provider 下发任务的入口：一律进后台任务中心。
 *
 * 刻意不提供「跳过任务中心直接跑」的旁路——这正是作者第 2 条前提的代码化：
 * 只要经 provider 下发，任务球里就一定看得到。
 *
 * @param {{purpose:'text'|'embedding', label?:string, root?:string, input:object}} options
 * @returns {{id:string, state:string}}
 */
export function runProviderTask({ purpose, label = '', root = '', input = {} } = {}) {
  const kind = providerKind(purpose)
  return submitJob({
    kind,
    label: label || `provider:${purpose}`,
    root,
    run: async ({ update }) => {
      update(`provider ${purpose} 单次调用…`)
      const result = purpose === 'text' ? await runTextOnce(input) : await runEmbeddingOnce(input)
      update(`provider ${purpose} 完成`)
      return result
    }
  })
}

export { purposeReady }
