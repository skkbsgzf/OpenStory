/**
 * 能力 provider 配置（OS-234）——与 agent runtime **完全分离**的短任务上游。
 *
 * 作者立的两条前提（2026-11-28）：
 *   1. **定位区分**：provider 只做**单程短任务**（一次请求一次响应，秒级到分钟级），
 *      不做任何长任务、不持有会话、不跑工具循环。agent runtime 才管多轮对话与 skill 编排。
 *   2. **系统契合**：所有经 provider 下发的任务**必须**进后台任务中心（jobCenter），
 *      在任务球里可见；这些任务**绝不**出现在 agent sessions / agent runtime 里。
 *
 * 因此配置真源与 agent-config.json 分开：
 *   %LOCALAPPDATA%/OpenStory/openstory/provider-config.json
 * 文件里只有 endpoint/model/两个用途的开关，不存任何 agent 会话或 skill 信息。
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { courtyardPath } from './courtyard.mjs'

const PROVIDER_FILE = 'provider-config.json'
const text = (value) => String(value ?? '')

/**
 * provider 用途枚举。**只允许这两类**：
 *   text      → 单次补全（关键词抽取、精排、短结构化产出）
 *   embedding → 向量化
 * 新增用途必须同时满足「单程短任务」，否则应走 agent runtime。
 */
export const PROVIDER_PURPOSES = Object.freeze(['text', 'embedding'])

/** 单次调用的硬上限：超过这时间就不是「短任务」了，应该换路径。 */
export const PROVIDER_SHORT_TASK_LIMIT_MS = 120_000

export function providerConfigPath(env = process.env) {
  return courtyardPath(env, PROVIDER_FILE)
}

/** 默认值：embedding 走仓内本地服务；text 留空（未配即不可用，不假装）。 */
export function defaultProviderConfig() {
  return {
    schema: 'openstory.provider@1',
    // backend：'http' → OpenAI 兼容 HTTP；'runtime' → 借用 agent 运行时的单发通道（同样一次一响应）。
    // 两种都是一次请求一次响应，符合「单程短任务」定位；不带会话续接。
    text: { enabled: false, backend: 'http', endpoint: '', model: '', apiKey: '', timeoutMs: 60_000 },
    embedding: { enabled: true, provider: 'local', endpoint: 'http://127.0.0.1:8808', model: 'Xenova/bge-small-zh-v1.5', dim: 512, timeoutMs: 30_000 },
    updatedAt: null
  }
}

function normalizeOne(value, fallback) {
  const input = value && typeof value === 'object' ? value : {}
  return {
    ...fallback,
    enabled: input.enabled === true,
    ...(fallback.backend ? { backend: text(input.backend).trim() || fallback.backend } : {}),
    endpoint: text(input.endpoint).trim(),
    model: text(input.model).trim(),
    timeoutMs: Math.min(Number(input.timeoutMs) > 0 ? Number(input.timeoutMs) : fallback.timeoutMs, PROVIDER_SHORT_TASK_LIMIT_MS),
    ...(fallback.provider ? { provider: text(input.provider).trim() || fallback.provider } : {}),
    ...(fallback.dim ? { dim: Number(input.dim) > 0 ? Number(input.dim) : fallback.dim } : {}),
    ...(input.apiKey !== undefined ? { apiKey: text(input.apiKey) } : {})
  }
}

export function normalizeProviderConfig(value) {
  const fallback = defaultProviderConfig()
  const input = value && typeof value === 'object' ? value : {}
  return {
    schema: 'openstory.provider@1',
    text: normalizeOne(input.text, fallback.text),
    embedding: normalizeOne(input.embedding, fallback.embedding),
    updatedAt: input.updatedAt ?? null
  }
}

/** 读配置：缺文件回默认；坏档如实报，不静默吞。 */
export async function readProviderConfig(env = process.env) {
  const path = providerConfigPath(env)
  if (!path) return { ok: false, code: 'NO_COURTYARD', message: '找不到本机院子', config: defaultProviderConfig(), path: '' }
  if (!existsSync(path)) return { ok: true, config: defaultProviderConfig(), path, missing: true }
  try {
    return { ok: true, config: normalizeProviderConfig(JSON.parse(await readFile(path, 'utf-8'))), path }
  } catch (error) {
    return { ok: false, code: 'PROVIDER_CONFIG_CORRUPT', message: `provider 配置不是合法 JSON：${text(error?.message || error)}`, config: defaultProviderConfig(), path }
  }
}

/** context.host 只读视图：返回纯配置（含本机 key），不经 HTTP/MCP 外泄。 */
export async function providerConfigForModules({ env = process.env, repoRoot = '' } = {}) {
  const loaded = await readProviderConfig(env)
  if (!loaded.ok) throw Object.assign(new Error(loaded.message), { code: loaded.code })
  const textProvider = loaded.config.text
  const dshRuntime = textProvider.backend === 'runtime'
  // dshCmd/profile 是工具配置；真正模型仍取 daemon 解析后的 agent 配置。
  // 缺 daemon 上游时由 worker 的 openstory_dsh_llm 明确报错，绝不静默换模型。
  const dshCmd = text(env.DSH_CLI || process.env.DSH_CLI || 'dsh')
  const profile = text(env.DSH_PROFILE || process.env.DSH_PROFILE || 'openstory')
  return {
    ...loaded.config,
    text: dshRuntime ? { ...textProvider, dshCmd, profile, repoRoot } : textProvider
  }
}

/** 写配置：整份覆盖，只落机器级院子。API key 只在本机，响应侧由调用方掩码。 */
export async function writeProviderConfig(next, env = process.env) {
  const path = providerConfigPath(env)
  if (!path) return { ok: false, code: 'NO_COURTYARD', message: '找不到本机院子，无法保存 provider 配置' }
  const normalized = normalizeProviderConfig({ ...next, updatedAt: new Date().toISOString() })
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(normalized, null, 2)}\n`, 'utf-8')
  return { ok: true, path, config: normalized }
}

/** 对外形状：apiKey 一律掩码，只回「配没配」。 */
export function publicProviderConfig(config) {
  const mask = (one) => {
    const out = { ...one }
    if (one?.apiKey) out.apiKey = '***'
    delete out.apiKeySet
    out.apiKeySet = Boolean(one?.apiKey)
    if (!one?.apiKey) out.apiKey = ''
    return out
  }
  return { schema: config.schema, text: mask(config.text), embedding: mask(config.embedding), updatedAt: config.updatedAt }
}

/**
 * 可用性判定：某个用途能不能真的发请求。
 * 明确区分「没启用」「缺 endpoint/model」两种原因，前端才能给出可执行提示。
 */
export function purposeReady(config, purpose) {
  if (!PROVIDER_PURPOSES.includes(purpose)) return { ok: false, reason: 'unknown-purpose' }
  const one = config?.[purpose]
  if (!one?.enabled) return { ok: false, reason: 'disabled' }
  // text 的 runtime 后端借用 agent 运行时（不收 endpoint）；http 后端才要求地址与模型。
  const isRuntime = purpose === 'text' && one.backend === 'runtime'
  if (!isRuntime && !one.endpoint) return { ok: false, reason: 'missing-endpoint' }
  if (!isRuntime && purpose === 'text' && !one.model) return { ok: false, reason: 'missing-model' }
  return { ok: true, settings: one }
}
