/**
 * 检测项：分维绝对评分（kind = 'llm-rubric'，单稿，依赖 provider）。
 *
 * 维度、负向旗标、权重、提示词、分值域全部从检测项配置（suite.json 的 checks[id]）读取；
 * 本文件不内置任何具体维度名、旗标名或模型。维度可增删、可改权重（只影响 aggregate.average，
 * 不改原始 scores）；旗标只是布尔读数，要进回归门禁由 gate.checkRules 决定。
 */
import { askJson, textOf } from '../lib/ask.mjs'

export const requiresProvider = true

function paramsOf(check) {
  return check?.params && typeof check.params === 'object' ? check.params : {}
}

export function dimensionsOf(check) {
  const dims = Array.isArray(check?.dimensions) ? check.dimensions : []
  if (!dims.length) throw Object.assign(new Error(`检测项 ${check?.id || '（未命名）'} 缺 dimensions 配置`), { code: 'QUALITY_CHECK_CONFIG' })
  return dims
}

export function flagsOf(check) {
  return Array.isArray(check?.flags) ? check.flags : []
}

function limitsOf(check) {
  const p = paramsOf(check)
  const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 1
  const max = Number.isFinite(Number(p.max)) ? Number(p.max) : 10
  const overallMin = Number.isFinite(Number(p.overallMin)) ? Number(p.overallMin) : 0
  const overallMax = Number.isFinite(Number(p.overallMax)) ? Number(p.overallMax) : 100
  return { min, max: max > min ? max : min + 1, overallMin, overallMax: overallMax > overallMin ? overallMax : overallMin + 1 }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function flagLineOf(flag) {
  const label = textOf(flag?.label || flag?.key)
  const desc = textOf(flag?.desc).trim()
  return desc ? `${label}：${desc}` : label
}

/** 由配置生成裁判提示（纯函数，方便测试「改配置就改题面」）。 */
export function buildRequest(check, { text = '', title = '', context = '' } = {}) {
  const dims = dimensionsOf(check)
  const flags = flagsOf(check)
  const limits = limitsOf(check)
  const prompt = check?.prompt && typeof check.prompt === 'object' ? check.prompt : {}
  const system = (Array.isArray(prompt.system) ? prompt.system : []).map(textOf).filter(Boolean).join('\n')
    || '你是资深文学编辑与创意写作评测裁判。你不改稿，只按维度给一篇中文短篇正文打分。'
  const user = [
    `【待评正文】${title ? '（' + title + '）' : ''}`,
    ...(context ? [`${textOf(prompt.contextIntro) || '【本题背景（裁判参考，不是加分项）】'}\n${context}`] : []),
    '```text',
    textOf(text).trim(),
    '```',
    '',
    textOf(prompt.dimensionsIntro) || '【评分维度】',
    dims.map((dim, index) => `${index + 1}. **${dim.key}（${textOf(dim.label)}）**：${textOf(dim.desc)}`).join('\n'),
    '',
    textOf(prompt.flagsIntro) || '【负向旗标（命中就置 true，并在理由里点出）】',
    flags.length ? flags.map((flag) => `- ${flag.key}：${flagLineOf(flag)}`).join('\n') : '（无负向旗标）',
    '',
    textOf(prompt.outputNote) || '只输出 JSON：',
    `{"scores":{${dims.map((dim) => `"${dim.key}":${limits.min}-${limits.max}`).join(',')}},`,
    `"overall":${limits.overallMin}-${limits.overallMax},`,
    `"flags":{${flags.map((flag) => `"${flag.key}":false`).join(',')}},`,
    `"strongest":${JSON.stringify(textOf(prompt.strongestLabel) || '最打动你的一处（引用原句）')},`,
    `"weakest":${JSON.stringify(textOf(prompt.weakestLabel) || '最干/最假的一处（引用原句）')},`,
    '"revise_notes":["改稿建议1","建议2","建议3"],',
    `"rationale":${JSON.stringify(textOf(prompt.rationaleLabel) || '一段总评')}}`
  ].join('\n')
  return { system, user }
}

/** 规整裁判返回：只认配置里声明的维度/旗标，分值夹到配置区间，缺项显式置 0/false。 */
export function normalizeScoreResult(parsed, check) {
  const dims = dimensionsOf(check)
  const flags = flagsOf(check)
  const limits = limitsOf(check)
  const rawScores = parsed?.scores && typeof parsed.scores === 'object' && !Array.isArray(parsed.scores) ? parsed.scores : {}
  const scores = {}
  for (const dim of dims) {
    const value = Number(rawScores[dim.key])
    scores[dim.key] = Number.isFinite(value) ? clamp(value, limits.min, limits.max) : 0
  }
  const rawFlags = parsed?.flags
  const flagList = Array.isArray(rawFlags) ? rawFlags.map((item) => textOf(item).trim()) : []
  const normalizedFlags = {}
  for (const flag of flags) {
    normalizedFlags[flag.key] = Array.isArray(rawFlags)
      ? flagList.includes(flag.key)
      : Boolean(rawFlags && typeof rawFlags === 'object' ? rawFlags[flag.key] : false)
  }
  const overallRaw = Number(parsed?.overall)
  const overall = Number.isFinite(overallRaw) ? clamp(overallRaw, limits.overallMin, limits.overallMax) : 0
  return {
    scores,
    overall,
    flags: normalizedFlags,
    strongest: textOf(parsed?.strongest),
    weakest: textOf(parsed?.weakest),
    revise_notes: Array.isArray(parsed?.revise_notes) ? parsed.revise_notes.map(textOf).filter(Boolean) : [],
    rationale: textOf(parsed?.rationale)
  }
}

/** 按配置权重求均分（默认等权；权重不影响各维原始分）。 */
export function aggregateScores(scoreResult, check) {
  const dims = dimensionsOf(check)
  let weighted = 0
  let totalWeight = 0
  for (const dim of dims) {
    const weight = Number.isFinite(Number(dim.weight)) && Number(dim.weight) > 0 ? Number(dim.weight) : 1
    weighted += (Number(scoreResult?.scores?.[dim.key]) || 0) * weight
    totalWeight += weight
  }
  const average = totalWeight > 0 ? +(weighted / totalWeight).toFixed(2) : 0
  const overall = Number(scoreResult?.overall) || 0
  return { average, overall }
}

export async function run({ check, provider, text = '', title = '', context = '' }) {
  if (!provider || typeof provider.complete !== 'function') {
    throw Object.assign(new Error('分维绝对评分检测项需要 provider'), { code: 'QUALITY_PROVIDER_MISSING' })
  }
  const p = paramsOf(check)
  const { system, user } = buildRequest(check, { text, title, context })
  const { parsed, meta } = await askJson({
    provider,
    system,
    user,
    maxTokens: Number(p.maxTokens) > 0 ? Number(p.maxTokens) : 3000,
    retry: Number.isInteger(Number(p.maxRetries)) ? Number(p.maxRetries) : 1,
    retryBudgetCap: Number(p.retryBudgetCap) > 0 ? Number(p.retryBudgetCap) : 12000
  })
  const normalized = normalizeScoreResult(parsed, check)
  const aggregate = aggregateScores(normalized, check)
  return {
    checkId: check.id,
    kind: 'llm-rubric',
    ok: true,
    ...normalized,
    aggregate,
    meta
  }
}
