/**
 * OS-314：文字质量评测套件的配置层（`openstory.quality-suite@1`）。
 *
 * 套件长什么样、有哪些检测项、每个检测项的维度/旗标/提示词/阈值、gate 规则，
 * 全部写在 `suite.json`（或 `--suite` / `QUALITY_SUITE_CONFIG` 指向的同规格文件）里；
 * 本文件只负责加载、校验、选择，不内置任何维度、旗标、模型名或端点。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SUITE_SPEC = 'openstory.quality-suite@1'
export const QUALITY_LAB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_SUITE_PATH = resolve(QUALITY_LAB_DIR, 'suite.json')

const ALLOWED_MODES = ['single', 'pairwise']
const ALLOWED_OPS = ['>=', '>', '<=', '<', '==']

function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function defaultMode(kind) {
  return kind === 'llm-pairwise' ? 'pairwise' : 'single'
}

/** 套件配置校验（纯函数，不读盘）。返回 `{ ok, errors }`。 */
export function validateSuiteConfig(config) {
  const errors = []
  if (!isObject(config)) return { ok: false, errors: ['套件配置必须是一个 JSON 对象'] }
  if (config.spec !== SUITE_SPEC) errors.push(`spec 必须是 ${SUITE_SPEC}（实际：${text(config.spec) || '缺失'}）`)
  if (!text(config.id).trim()) errors.push('缺套件 id')
  if (!Array.isArray(config.checks) || config.checks.length === 0) {
    errors.push('checks 必须是非空数组')
  }
  const ids = new Set()
  for (const [index, check] of (Array.isArray(config.checks) ? config.checks : []).entries()) {
    const where = `checks[${index}]${check?.id ? '(' + check.id + ')' : ''}`
    if (!isObject(check)) {
      errors.push(`${where} 必须是对象`)
      continue
    }
    const id = text(check.id).trim()
    if (!id) errors.push(`${where} 缺 id`)
    else if (ids.has(id)) errors.push(`${where} id 重复：${id}`)
    else ids.add(id)
    if (!text(check.kind).trim()) errors.push(`${where} 缺 kind`)
    if (!text(check.name).trim()) errors.push(`${where} 缺 name`)
    if (check.mode !== undefined && !ALLOWED_MODES.includes(check.mode)) errors.push(`${where}.mode 只能是 ${ALLOWED_MODES.join('|')}`)
    if (check.enabled !== undefined && typeof check.enabled !== 'boolean') errors.push(`${where}.enabled 必须是布尔值`)

    if (check.dimensions !== undefined) {
      if (!Array.isArray(check.dimensions) || check.dimensions.length === 0) {
        errors.push(`${where}.dimensions 必须是非空数组`)
      } else {
        const dimKeys = new Set()
        for (const [i, dim] of check.dimensions.entries()) {
          const key = text(dim?.key).trim()
          if (!key) errors.push(`${where}.dimensions[${i}] 缺 key`)
          else if (dimKeys.has(key)) errors.push(`${where}.dimensions key 重复：${key}`)
          else dimKeys.add(key)
          if (!text(dim?.label).trim()) errors.push(`${where}.dimensions[${i}] 缺 label`)
          if (dim?.weight !== undefined && (!Number.isFinite(Number(dim.weight)) || Number(dim.weight) <= 0)) {
            errors.push(`${where}.dimensions[${i}].weight 必须是正数`)
          }
        }
      }
    }
    if (check.flags !== undefined) {
      if (!Array.isArray(check.flags)) errors.push(`${where}.flags 必须是数组`)
      else {
        const flagKeys = new Set()
        for (const [i, flag] of check.flags.entries()) {
          const key = text(flag?.key).trim()
          if (!key) errors.push(`${where}.flags[${i}] 缺 key`)
          else if (flagKeys.has(key)) errors.push(`${where}.flags key 重复：${key}`)
          else flagKeys.add(key)
        }
      }
    }
    const params = isObject(check.params) ? check.params : {}
    if (params.patterns !== undefined) {
      if (!Array.isArray(params.patterns)) errors.push(`${where}.params.patterns 必须是数组`)
      else {
        for (const [i, pattern] of params.patterns.entries()) {
          if (!text(pattern?.key).trim()) errors.push(`${where}.params.patterns[${i}] 缺 key`)
          if (!text(pattern?.regex).trim()) errors.push(`${where}.params.patterns[${i}] 缺 regex`)
          else {
            try { new RegExp(pattern.regex, 'gu') } catch (error) {
              errors.push(`${where}.params.patterns[${i}].regex 无法编译：${error.message}`)
            }
          }
        }
      }
    }
    if (params.flagRules !== undefined) {
      if (!Array.isArray(params.flagRules)) errors.push(`${where}.params.flagRules 必须是数组`)
      else {
        for (const [i, rule] of params.flagRules.entries()) {
          if (!text(rule?.flag).trim()) errors.push(`${where}.params.flagRules[${i}] 缺 flag`)
          if (!text(rule?.metric).trim()) errors.push(`${where}.params.flagRules[${i}] 缺 metric`)
          if (!ALLOWED_OPS.includes(rule?.op)) errors.push(`${where}.params.flagRules[${i}].op 不支持：${text(rule?.op)}`)
          if (!Number.isFinite(Number(rule?.value))) errors.push(`${where}.params.flagRules[${i}].value 必须是数字`)
        }
      }
    }
  }

  if (config.provider !== undefined) {
    if (!isObject(config.provider)) errors.push('provider 必须是对象')
    else {
      const profiles = isObject(config.provider.profiles) ? config.provider.profiles : {}
      if (!Object.keys(profiles).length) errors.push('provider.profiles 不能为空')
      if (config.provider.default && !profiles[config.provider.default]) errors.push(`provider.default 指向不存在的 profile：${config.provider.default}`)
      for (const [id, profile] of Object.entries(profiles)) {
        if (!isObject(profile)) errors.push(`provider.profiles.${id} 必须是对象`)
        else if (!text(profile.type).trim()) errors.push(`provider.profiles.${id} 缺 type`)
      }
    }
  }
  if (config.gate !== undefined) {
    if (!isObject(config.gate)) errors.push('gate 必须是对象')
    else {
      if (config.gate.rules !== undefined && !isObject(config.gate.rules)) errors.push('gate.rules 必须是对象')
      if (config.gate.checkRules !== undefined && !isObject(config.gate.checkRules)) errors.push('gate.checkRules 必须是对象')
    }
  }
  return { ok: errors.length === 0, errors }
}

/** 读套件配置并校验；`--suite` > `QUALITY_SUITE_CONFIG` > 仓内 `tools/quality-lab/suite.json`。 */
export function loadSuiteConfig({ configPath = '', env = process.env, fallbackPath = DEFAULT_SUITE_PATH } = {}) {
  const path = resolve(text(configPath).trim() || text(env.QUALITY_SUITE_CONFIG).trim() || fallbackPath)
  if (!existsSync(path)) {
    throw Object.assign(new Error('找不到套件配置：' + path), { code: 'QUALITY_SUITE_MISSING' })
  }
  let config
  try {
    config = JSON.parse(readFileSync(path, 'utf-8'))
  } catch (error) {
    throw Object.assign(new Error('套件配置不是合法 JSON（' + path + '）：' + error.message), { code: 'QUALITY_SUITE_INVALID' })
  }
  const validation = validateSuiteConfig(config)
  if (!validation.ok) {
    throw Object.assign(new Error('套件配置校验失败：' + validation.errors.join('；')), { code: 'QUALITY_SUITE_INVALID', errors: validation.errors })
  }
  return { path, config }
}

export function findCheck(config, id) {
  return (Array.isArray(config?.checks) ? config.checks : []).find((check) => check.id === text(id).trim()) || null
}

export function normalizeList(value) {
  if (Array.isArray(value)) return value.map((item) => text(item).trim()).filter(Boolean)
  return text(value).split(',').map((item) => item.trim()).filter(Boolean)
}

/**
 * 选本次要跑的检测项（纯函数）：
 *   · 不给 `checks` → 取配置里 `enabled !== false` 的项（配置是唯一开关来源）；
 *   · 给 `checks`（CLI `--checks`）→ 从全部已声明项里显式挑（可临时跑被配置禁用的项）；
 *   · `skip` 再排除；`mode` 只保留单稿（single）或对比（pairwise）模式的项。
 */
export function selectChecks(config, { checks, skip, mode } = {}) {
  const all = Array.isArray(config?.checks) ? config.checks : []
  const wanted = normalizeList(checks)
  const skipped = new Set(normalizeList(skip))
  let selected = all
  if (wanted.length) {
    const known = new Set(all.map((check) => check.id))
    const unknown = wanted.filter((id) => !known.has(id))
    if (unknown.length) {
      throw Object.assign(new Error('未知检测项：' + unknown.join('、') + '（可用：' + [...known].join('、') + '）'), { code: 'QUALITY_CHECK_UNKNOWN' })
    }
    selected = selected.filter((check) => wanted.includes(check.id))
  } else {
    selected = selected.filter((check) => check.enabled !== false)
  }
  if (mode) selected = selected.filter((check) => (check.mode || defaultMode(check.kind)) === mode)
  selected = selected.filter((check) => !skipped.has(check.id))
  if (!selected.length) {
    throw Object.assign(new Error('没有可运行的检测项（检查配置的 enabled / --checks / --skip-checks / mode）'), { code: 'QUALITY_NO_CHECKS' })
  }
  return selected
}
