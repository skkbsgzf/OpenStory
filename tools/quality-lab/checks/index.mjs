/**
 * 检测项注册表：每种 kind 对应一个独立模块文件。
 * 新增检测项 = 写一个 checks/<name>.mjs 并在这里登记 kind；不改核心 runner，
 * 也不碰别的检测项（是否启用、跑什么、用哪个 provider/模型全在 suite.json 配置）。
 */
import * as dimensions from './dimensions.mjs'
import * as pairwise from './pairwise.mjs'
import * as aiPattern from './aiPattern.mjs'

export const CHECK_KINDS = Object.freeze({
  'llm-rubric': dimensions,
  'llm-pairwise': pairwise,
  deterministic: aiPattern
})

export const SUPPORTED_KINDS = Object.freeze(Object.keys(CHECK_KINDS))

export function moduleFor(check) {
  const mod = CHECK_KINDS[check?.kind]
  if (!mod) {
    throw Object.assign(new Error(`未知检测项类型：${check?.kind || '（空）'}（支持：${SUPPORTED_KINDS.join('、')}）`), { code: 'QUALITY_CHECK_KIND_UNKNOWN' })
  }
  return mod
}

export function requiresProviderOf(check) {
  const mod = moduleFor(check)
  return typeof mod.requiresProvider === 'function' ? Boolean(mod.requiresProvider(check)) : Boolean(mod.requiresProvider)
}
