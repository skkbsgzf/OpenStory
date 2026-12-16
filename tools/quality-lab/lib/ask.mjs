/**
 * 裁判 JSON 问答的公共层：抠 JSON、格式重试、空回复（答案落在 reasoning_content）兜底。
 * 不直接碰网络——所有模型调用都经注入的 `provider.complete(...)`，所以检测项可以离线单测。
 */

export function textOf(value) {
  return value === null || value === undefined ? '' : String(value)
}

/** 从模型回复里抠 JSON（允许代码围栏、前后废话）。 */
export function parseJsonFromText(raw) {
  const body = textOf(raw).replace(/```(?:json)?/giu, '').trim()
  const start = body.search(/[{[]/u)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  if (start < 0 || end <= start) return null
  try { return JSON.parse(body.slice(start, end + 1)) } catch { return null }
}

function providerMissing() {
  return Object.assign(new Error('检测项需要裁判 provider，但没有可用的 provider.complete'), { code: 'QUALITY_PROVIDER_MISSING' })
}

/**
 * 问一次带 JSON 结构的裁判题；输出不是 JSON 时追加格式提醒重试，空 content 时先从
 * reasoning_content 里抠 JSON、再翻倍 max_tokens 预算重试（预算上限来自检测项配置）。
 * @param {{ provider: { complete: Function }, system?: string, user: string, maxTokens?: number, retry?: number, retryBudgetCap?: number }} input
 */
export async function askJson({ provider, system = '', user, maxTokens = 1800, retry = 1, retryBudgetCap = 12000 }) {
  if (!provider || typeof provider.complete !== 'function') throw providerMissing()
  const retries = Number.isInteger(Number(retry)) && Number(retry) >= 0 ? Number(retry) : 1
  const cap = Number(retryBudgetCap) > 0 ? Number(retryBudgetCap) : 12000
  let lastError = null
  let budget = maxTokens
  let formatHint = false
  for (let attempt = 0; attempt <= retries + 1; attempt += 1) {
    try {
      const result = await provider.complete({
        system,
        user: formatHint ? user + '\n\n【格式提醒】上一次输出不是合法 JSON。请只输出一个 JSON 对象，不要解释、不要代码围栏。' : user,
        maxTokens: budget
      })
      const parsed = parseJsonFromText(result.content)
      if (parsed && typeof parsed === 'object') {
        return { parsed, meta: { model: result.model, usage: result.usage || null, ...(result.fromReasoning ? { fromReasoning: true } : {}) } }
      }
      lastError = textOf(result.content).slice(0, 200)
      formatHint = true
    } catch (error) {
      if (error.code !== 'JUDGE_EMPTY') throw error
      const fromReasoning = parseJsonFromText(error.reasoning)
      if (fromReasoning && typeof fromReasoning === 'object') {
        return { parsed: fromReasoning, meta: { model: error.model || provider.model, usage: error.usage || null, fromReasoning: true } }
      }
      lastError = '裁判返回空内容'
      budget = Math.min(budget * 2, cap)
    }
  }
  throw Object.assign(new Error('裁判输出无法解析为 JSON：' + textOf(lastError)), { code: 'JUDGE_BAD_JSON' })
}
