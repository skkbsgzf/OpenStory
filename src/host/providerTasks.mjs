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

/**
 * 模型上游由**调用方注入**（宿主经 agent.runtime 能力句柄取 chatCompleteViaUpstream 后注入）。
 * provider 不静态依赖 agent-runtime，也不持有任何会话——只借「一次请求一次响应」那条路。
 * 注入形状：{ complete: ({system,user,maxTokens,temperature}) => Promise<{text} | {error}> }
 */
let upstreamRunner = null
export function setProviderUpstreamRunner(runner) { upstreamRunner = runner }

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
  // runtime 后端：走宿主注入的模型上游（dsh-cli / cli / endpoint 三种都收敛在
  // chatCompleteViaUpstream 里），一 run 一响应，不续接会话——同属「单程短任务」。
  if (ready.settings.backend === 'runtime') return runTextViaAgentUpstream(input, ready.settings)
  const { endpoint, apiKey, timeoutMs } = ready.settings
  // OS-330：机械校对之类的短任务可显式指定非思考模型（上游同一 key 下的快模型），没给就用配置模型。
  const model = text(input.model).trim() || text(ready.settings.model).trim()
  const messages = Array.isArray(input.messages) && input.messages.length
    ? input.messages
    : [
        ...(input.system ? [{ role: 'system', content: text(input.system) }] : []),
        { role: 'user', content: text(input.prompt) }
      ]
  const tools = Array.isArray(input.tools) && input.tools.length ? input.tools : null
  // 部分网关要求每次请求带唯一 session 头（opencode 的 /zen/go 会回 400 MissingSessionID）；
  // 无此要求的端点会忽略它，所以统一带上。
  const sessionId = globalThis.crypto?.randomUUID?.() ?? `os-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-opencode-session': sessionId,
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: Number(input.maxTokens) > 0 ? Number(input.maxTokens) : 1024,
      temperature: Number.isFinite(input.temperature) ? input.temperature : 0.2,
      // OS-308：主编段声明 thinkingEffort:'high' 时透传给 OpenAI 兼容上游（如 reasoning_effort）。
      ...(text(input.reasoningEffort).trim() ? { reasoning_effort: text(input.reasoningEffort).trim() } : {}),
      // OS-308 返工：真 agent 工具调用（OpenAI 兼容 tools／tool_calls），不是一次性纯文本。
      ...(tools ? { tools, tool_choice: text(input.toolChoice).trim() || 'auto' } : {}),
      stream: false
    })
  }, timeoutMs)
  if (!response.ok) {
    throw Object.assign(new Error(`text provider HTTP ${response.status}`), { code: 'PROVIDER_UPSTREAM_ERROR', status: response.status })
  }
  const payload = await response.json()
  const message = payload?.choices?.[0]?.message ?? {}
  const finishReason = text(payload?.choices?.[0]?.finish_reason)
  const content = typeof message.content === 'string' ? message.content : ''
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
  if (toolCalls.length) {
    return {
      text: content,
      toolCalls: toolCalls.map((call) => ({
        id: text(call?.id),
        name: text(call?.function?.name || call?.name),
        arguments: text(call?.function?.arguments ?? call?.arguments ?? '')
      })),
      model: text(payload.model || model),
      usage: payload.usage ?? null
    }
  }
  if (!content.trim()) {
    // 带 reasoning 的模型会先花 token 思考：maxTokens 给得太小时 content 会是空串，
    // 报错必须点明这一点，否则只会看到笼统的「空内容」。
    const hint = message.reasoning_content ? '（本次只有 reasoning_content，content 为空——maxTokens 可能太小）' : ''
    throw Object.assign(new Error(`text provider 返回空内容${hint}`), { code: 'PROVIDER_EMPTY_RESULT' })
  }
  // 截断不是「模型不会写」：带 reasoning 的上游把额度先花在思考上，JSON 或正文会半句断掉（finish_reason=length）。
  // 显式报出来，调用方据此翻倍额度重试，而不是把半截产物当正常交卷。
  if (finishReason === 'length') {
    throw Object.assign(new Error(`text provider 输出被额度截断（finish_reason=length，content ${content.length} 字）`), { code: 'PROVIDER_TRUNCATED_RESULT' })
  }
  return { text: content, model: text(payload.model || model), usage: payload.usage ?? null }
}

/**
 * 用本地 `dsh` CLI 跑一次单发补全（短任务）。
 * 每 run 起一个新进程、拿完结果即退；不传 resume_session_id，所以不碰 agent 会话。
 */
async function runTextViaAgentUpstream(input, settings) {
  if (!upstreamRunner) {
    throw Object.assign(new Error('模型上游未接入（provider 不静态依赖 agent-runtime）'), { code: 'PROVIDER_UNAVAILABLE', reason: 'upstream-runner-missing' })
  }
  const result = await upstreamRunner.complete({
    system: text(input.system || ''),
    user: text(input.prompt),
    maxTokens: Number(input.maxTokens) > 0 ? Number(input.maxTokens) : 1024,
    temperature: Number.isFinite(input.temperature) ? input.temperature : 0.2,
    ...(text(input.reasoningEffort).trim() ? { reasoningEffort: text(input.reasoningEffort).trim() } : {}),
    cwd: process.cwd()
  })
  if (!result || result.error) {
    throw Object.assign(new Error(`模型单发失败：${result?.error || '未知原因'}`), { code: 'PROVIDER_UPSTREAM_ERROR' })
  }
  const content = text(result.text || '')
  if (!content.trim()) throw Object.assign(new Error('模型返回空内容'), { code: 'PROVIDER_EMPTY_RESULT' })
  return { text: content, model: settings.model || text(result.runtimeName || 'upstream'), usage: result.usage ?? null }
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
