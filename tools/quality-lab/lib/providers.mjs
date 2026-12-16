/**
 * OS-314：裁判 provider 适配层。
 *
 * 套件不写死模型、端点、密钥或推理档位：
 *   · 模型：`--model` > 检测项 `model` > 环境变量（套件 `model.env`，默认 QUALITY_JUDGE_MODEL）> 套件 `model.name`；
 *     全都没有就抛 `QUALITY_MODEL_MISSING`，绝不静默回落到某个临时选型（M4 只是历史测试选型）。
 *   · 推理档位：`--effort` > 检测项 `reasoningEffort` > 环境变量（套件 `reasoningEffort.env`）> 套件默认（默认空＝不发该字段）。
 *   · 地址与凭据：`--provider` > 检测项 `provider` > 环境变量 QUALITY_PROVIDER > 套件 `provider.default`，
 *     再按 profile.type 读（openstory-provider-config 读 provider-config.json；openai-compatible 读环境变量）。
 *
 * 调用入口统一成 `provider.complete({ system, user, maxTokens })`，检测项只依赖这个接口，方便离线注入假 provider。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

function textOf(value) {
  return text(value)
}

function fail(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

/** provider-config.json 的位置：显式环境变量 > %LOCALAPPDATA%/OpenStory/ > ~/.config/openstory/。 */
export function resolveProviderConfigPath(env = process.env, envName = 'QUALITY_PROVIDER_CONFIG') {
  const explicit = envName ? text(env[envName]).trim() : ''
  if (explicit) return explicit
  if (env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'OpenStory', 'provider-config.json')
  return join(homedir(), '.config', 'openstory', 'provider-config.json')
}

function credentialsOf({ profile, profileId, env }) {
  const type = text(profile?.type).trim()
  if (type === 'openstory-provider-config') {
    const envName = text(profile.configPathEnv).trim() || 'QUALITY_PROVIDER_CONFIG'
    const file = resolveProviderConfigPath(env, envName)
    if (!existsSync(file)) throw fail('QUALITY_PROVIDER_CONFIG_MISSING', `provider profile「${profileId}」找不到 provider 配置：${file}`)
    let parsed
    try { parsed = JSON.parse(readFileSync(file, 'utf-8')) } catch (error) {
      throw fail('QUALITY_PROVIDER_CONFIG_INVALID', `provider 配置不是合法 JSON（${file}）：${error.message}`)
    }
    const gateway = parsed?.text
    if (!gateway?.endpoint || !gateway?.apiKey) {
      throw fail('QUALITY_PROVIDER_CREDENTIALS_MISSING', `provider 配置 ${file} 缺 text.endpoint 或 text.apiKey`)
    }
    return { endpoint: text(gateway.endpoint), apiKey: text(gateway.apiKey) }
  }
  if (type === 'openai-compatible') {
    const endpointEnv = text(profile.endpointEnv).trim() || 'QUALITY_PROVIDER_ENDPOINT'
    const apiKeyEnv = text(profile.apiKeyEnv).trim() || 'QUALITY_PROVIDER_API_KEY'
    const endpoint = text(env[endpointEnv] || profile.endpoint).trim()
    const apiKey = text(env[apiKeyEnv] || profile.apiKey).trim()
    if (!endpoint) {
      throw fail('QUALITY_PROVIDER_ENDPOINT_MISSING', `provider profile「${profileId}」缺 endpoint（请设环境变量 ${endpointEnv} 或 profile.endpoint）`)
    }
    if (profile.apiKeyRequired !== false && !apiKey) {
      throw fail('QUALITY_PROVIDER_KEY_MISSING', `provider profile「${profileId}」缺 apiKey（请设环境变量 ${apiKeyEnv}）`)
    }
    return { endpoint, apiKey }
  }
  throw fail('QUALITY_PROVIDER_TYPE_UNKNOWN', `provider profile「${profileId}」的 type 不支持：${type || '（空）'}`)
}

/** 解析本次调用的裁判模型；没有任何显式来源就直接报错，不设代码内默认模型。 */
export function resolveModel({ suite, check = {}, overrides = {}, env = process.env }) {
  const envName = text(suite?.model?.env).trim() || 'QUALITY_JUDGE_MODEL'
  const model = text(overrides.model).trim() || text(check.model).trim() || text(env[envName]).trim() || text(suite?.model?.name).trim()
  if (!model) {
    throw fail('QUALITY_MODEL_MISSING',
      `未指定裁判模型：本套件不设默认模型。请用 --model <模型>、环境变量 ${envName}，或在套件/检测项的 model 字段显式配置。`)
  }
  return model
}

/** 解析推理档位；空字符串表示不向 provider 发送 reasoning_effort 字段。 */
export function resolveEffort({ suite, check = {}, overrides = {}, env = process.env }) {
  const fromOverride = text(overrides.effort).trim()
  if (fromOverride) return fromOverride
  const fromCheck = text(check.reasoningEffort).trim()
  if (fromCheck) return fromCheck
  const envName = text(suite?.reasoningEffort?.env).trim()
  if (envName && text(env[envName]).trim()) return text(env[envName]).trim()
  return text(suite?.reasoningEffort?.default).trim()
}

/** 用 profile 的凭据与显式模型构造 provider 对象；`fetchImpl` 可注入用于离线测试。 */
export function createProvider({ profileId, profile = {}, credentials = {}, model, reasoningEffort = '', checkId = '', fetchImpl } = {}) {
  const doFetch = fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') throw fail('QUALITY_FETCH_MISSING', '当前 Node 运行时没有可用的 fetch')
  if (!text(credentials.endpoint).trim()) throw fail('QUALITY_PROVIDER_ENDPOINT_MISSING', `provider profile「${profileId}」没有 endpoint`)
  const defaultTimeoutMs = Number(profile.timeoutMs) > 0 ? Number(profile.timeoutMs) : 240000
  return {
    id: profileId,
    type: text(profile.type),
    checkId,
    model,
    reasoningEffort,
    endpoint: text(credentials.endpoint),
    async complete({ system = '', user = '', maxTokens = 1600, timeoutMs, model: callModel, reasoningEffort: callEffort } = {}) {
      const effectiveModel = text(callModel).trim() || model
      const effort = callEffort === undefined ? text(reasoningEffort).trim() : text(callEffort).trim()
      const body = {
        model: effectiveModel,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: user }
        ],
        max_tokens: maxTokens,
        stream: false
      }
      if (effort) body.reasoning_effort = effort
      const headers = {
        'content-type': 'application/json',
        ...(credentials.apiKey ? { authorization: `Bearer ${credentials.apiKey}` } : {}),
        'x-opencode-session': 'quality-suite-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        ...(profile.headers && typeof profile.headers === 'object' ? profile.headers : {})
      }
      const res = await doFetch(credentials.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(timeoutMs) > 0 ? Number(timeoutMs) : defaultTimeoutMs)
      })
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw fail('JUDGE_HTTP', `裁判 HTTP ${res.status}：${text(detail).slice(0, 200)}`, { status: res.status })
      }
      const payload = await res.json()
      const message = payload?.choices?.[0]?.message || {}
      const content = textOf(message.content)
      const reasoning = textOf(message.reasoning_content)
      const usage = payload?.usage || null
      if (!content.trim()) {
        // 推理模型偶尔把答案写在 reasoning_content 里，或被 max_tokens 截空；
        // 带回 reasoning 让 askJson 先抠 JSON、再翻倍预算重试。
        throw fail('JUDGE_EMPTY', '裁判返回空内容（可能只回了 reasoning_content）', {
          usage, reasoning, model: payload?.model || effectiveModel
        })
      }
      return { content, reasoning, model: payload?.model || effectiveModel, usage, reasoningChars: reasoning.length }
    }
  }
}

/** 解析某个检测项要用的 provider（含模型/凭据校验），返回可直接注入检测项的实例。 */
export function resolveProvider({ suite, check = {}, overrides = {}, env = process.env, fetchImpl } = {}) {
  const profiles = suite?.provider?.profiles && typeof suite.provider.profiles === 'object' ? suite.provider.profiles : {}
  const profileId = text(overrides.provider).trim()
    || text(check.provider).trim()
    || text(env.QUALITY_PROVIDER).trim()
    || text(suite?.provider?.default).trim()
  const profile = profileId ? profiles[profileId] : null
  if (!profile) {
    throw fail('QUALITY_PROVIDER_UNKNOWN', '未知 provider profile：' + (profileId || '（未配置）') + '（可用：' + (Object.keys(profiles).join('、') || '无') + '）')
  }
  const credentials = credentialsOf({ profile, profileId, env })
  const model = resolveModel({ suite, check, overrides, env })
  const reasoningEffort = resolveEffort({ suite, check, overrides, env })
  return createProvider({ profileId, profile, credentials, model, reasoningEffort, checkId: check.id || '', fetchImpl })
}
