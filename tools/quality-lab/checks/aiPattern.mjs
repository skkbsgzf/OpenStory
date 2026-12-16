/**
 * 检测项：去 AI 味读数（kind = 'deterministic'，单稿，不依赖 provider）。
 *
 * 确定性扫描，供「去 AI 味」在评测侧有独立读数可看、可配置、可单独运行：
 *   · 套词/直陈心理：复用运行时质感读数唯一实现 `src/protocol/textProbes.mjs` 的同一词表
 *     （也可用配置 `params.slopPhrases` / `params.tellingPhrases` 覆盖词表）；
 *   · 句长均匀度（CV）、段长均匀度（CV）：每句/每段一个速度是 AI 味的典型指纹；
 *   · 可配置正则：对称连接/排比、书面连接词、段末/文末升华等（`params.patterns`）；
 *   · 可配置旗标规则（`params.flagRules`）：按 metric/op/value 判定，阈值全在套件配置里。
 * 本文件只返回读数与旗标，不判生死、不设「通过/失败」分。
 */
import { textureProbes, paragraphStats } from '../../../src/protocol/textProbes.mjs'
import { textOf } from '../lib/ask.mjs'

export const requiresProvider = false

const OPS = {
  '>=': (a, b) => a >= b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '<': (a, b) => a < b,
  '==': (a, b) => a === b
}

function round(value, digits = 3) {
  const base = 10 ** digits
  return Math.round((Number(value) || 0) * base) / base
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0
  let count = 0
  let from = 0
  while (true) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    count += 1
    from = at + needle.length
  }
  return count
}

function totalOf(body, phrases) {
  return phrases.reduce((sum, phrase) => sum + countOccurrences(body, textOf(phrase)), 0)
}

function coefficientOfVariation(values) {
  const nums = values.map(Number).filter((value) => Number.isFinite(value) && value >= 0)
  if (!nums.length) return 0
  const mean = nums.reduce((sum, value) => sum + value, 0) / nums.length
  if (!mean) return 0
  const variance = nums.reduce((sum, value) => sum + (value - mean) ** 2, 0) / nums.length
  return round(Math.sqrt(variance) / mean, 3)
}

/** 纯函数：由正文算出全部读数与命中旗标（不读写外部状态，方便测试）。 */
export function measureAiPattern(text, check = {}) {
  const params = check?.params && typeof check.params === 'object' ? check.params : {}
  const body = textOf(text).trim()
  const probe = textureProbes(body)
  const chars = probe.chars || body.replace(/\s/gu, '').length
  const per1000 = (count) => (chars ? round((count / chars) * 1000, 1) : 0)
  const slopTotal = Array.isArray(params.slopPhrases) ? totalOf(body, params.slopPhrases) : probe.slop.total
  const tellingTotal = Array.isArray(params.tellingPhrases) ? totalOf(body, params.tellingPhrases) : probe.telling.total
  const paraLens = paragraphStats(body).paras
  const metrics = {
    chars,
    paragraphs: paraLens.length,
    sentences: probe.sentence?.count || 0,
    sentenceMean: probe.sentence?.mean ?? 0,
    sentenceStd: probe.sentence?.std ?? 0,
    sentenceCv: probe.sentence?.mean > 0 ? round((probe.sentence.std || 0) / probe.sentence.mean, 3) : 0,
    paragraphCv: coefficientOfVariation(paraLens),
    slopTotal,
    slopPer1000: per1000(slopTotal),
    tellingTotal,
    tellingPer1000: per1000(tellingTotal)
  }
  const patterns = Array.isArray(params.patterns) ? params.patterns : []
  const patternDetails = {}
  for (const pattern of patterns) {
    const key = textOf(pattern?.key).trim()
    if (!key) continue
    const regex = new RegExp(textOf(pattern.regex), 'gu')
    const matches = body.match(regex) || []
    metrics[`${key}Count`] = matches.length
    metrics[`${key}Per1000`] = per1000(matches.length)
    patternDetails[key] = {
      label: textOf(pattern.label || key),
      count: matches.length,
      per1000: per1000(matches.length),
      samples: matches.slice(0, 5)
    }
  }
  const minChars = Number.isFinite(Number(params.minChars)) ? Number(params.minChars) : 120
  const tooShort = chars < minChars
  const flags = []
  const flagDetails = []
  if (!tooShort) {
    for (const rule of Array.isArray(params.flagRules) ? params.flagRules : []) {
      const metric = textOf(rule?.metric).trim()
      const op = textOf(rule?.op).trim()
      if (!(metric in metrics)) {
        throw Object.assign(new Error(`检测项 ${check?.id || 'ai-pattern'} 的旗标规则引用了不存在的指标：${metric}`), { code: 'QUALITY_CHECK_CONFIG' })
      }
      if (!OPS[op]) {
        throw Object.assign(new Error(`检测项 ${check?.id || 'ai-pattern'} 的旗标规则 op 不支持：${op}`), { code: 'QUALITY_CHECK_CONFIG' })
      }
      const actual = Number(metrics[metric])
      const target = Number(rule.value)
      if (OPS[op](actual, target)) {
        const flag = textOf(rule.flag).trim()
        if (flag && !flags.includes(flag)) flags.push(flag)
        flagDetails.push({
          flag,
          metric,
          op,
          value: target,
          actual,
          label: textOf(rule.label)
        })
      }
    }
  }
  const observations = [
    `套词 ${slopTotal} 处（${metrics.slopPer1000}‰）；直陈心理 ${tellingTotal} 处（${metrics.tellingPer1000}‰）；句长CV ${metrics.sentenceCv}；段长CV ${metrics.paragraphCv}`
  ]
  for (const [key, detail] of Object.entries(patternDetails)) {
    if (detail.count > 0) {
      observations.push(`${detail.label} ${detail.count} 处${detail.samples.length ? '：' + detail.samples.slice(0, 3).join('、') : ''}`)
    }
  }
  if (tooShort) observations.push(`正文不足 ${minChars} 字，未评旗标（只出读数）`)
  for (const detail of flagDetails) {
    observations.push(`命中旗标 ${detail.flag}：${detail.metric}=${detail.actual}（${detail.op} ${detail.value}）${detail.label ? '——' + detail.label : ''}`)
  }
  return { metrics, flags, flagDetails, patterns: patternDetails, observations, tooShort }
}

export function run({ check, text = '' }) {
  const measured = measureAiPattern(text, check)
  return {
    checkId: check.id,
    kind: 'deterministic',
    ok: true,
    ...measured,
    provider: null
  }
}
