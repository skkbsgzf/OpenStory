/**
 * OS-314：文字质量评测套件运行层。
 *
 * 只做三件事：按配置挑选检测项 → 给需要裁判的检测项解析 provider/模型（不写死）→ 逐项独立执行。
 * 每个检测项的产出带自己的 `checkId` 与 `provider`（确定性检测项为 null），互不覆盖；
 * 单稿批次里 `dimensions` 检测项的 aggregate 会由 eval.mjs 升为 case 顶层 average/overall 以兼容回归门，
 * 其余检测项结果原样落在 `case.checks[<id>]`。
 */
import { selectChecks, validateSuiteConfig, loadSuiteConfig, findCheck, defaultMode } from './lib/config.mjs'
import { resolveProvider } from './lib/providers.mjs'
import { moduleFor, requiresProviderOf } from './checks/index.mjs'

export { validateSuiteConfig, loadSuiteConfig, findCheck, defaultMode, selectChecks }

/** 发请求前的 provider 预览：解析每个需要 provider 的检测项用什么 profile/模型，失败即早失败。 */
export function previewProviders({ suite, checks, overrides = {}, env = process.env } = {}) {
  const out = {}
  for (const check of checks) {
    if (!requiresProviderOf(check)) continue
    const provider = resolveProvider({ suite, check, overrides, env })
    out[check.id] = {
      id: provider.id,
      type: provider.type,
      model: provider.model,
      reasoningEffort: provider.reasoningEffort || ''
    }
  }
  return out
}

/** 跑单个检测项；需要 provider 的检测项按套件配置/CLI 覆盖解析，或直接注入现成 provider（测试用）。 */
export async function runCheck({ suite, check, input = {}, overrides = {}, env = process.env, provider = null, fetchImpl } = {}) {
  const mod = moduleFor(check)
  const needsProvider = requiresProviderOf(check)
  const resolved = needsProvider
    ? (provider || resolveProvider({ suite, check, overrides, env, fetchImpl }))
    : null
  const result = await mod.run({ check, provider: resolved, ...input })
  return {
    ...result,
    checkId: result.checkId || check.id,
    name: check.name || check.id,
    provider: resolved
      ? { id: resolved.id, type: resolved.type, model: resolved.model, reasoningEffort: resolved.reasoningEffort || '' }
      : null
  }
}

/** 按顺序跑多个检测项，返回 `{ [checkId]: result }`。前一个失败直接抛出（不吞错、不伪造结果）。 */
export async function runChecks({ suite, checks, input = {}, overrides = {}, env = process.env, fetchImpl } = {}) {
  const results = {}
  for (const check of checks) {
    results[check.id] = await runCheck({ suite, check, input, overrides, env, fetchImpl })
  }
  return results
}
