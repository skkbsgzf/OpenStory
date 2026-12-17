/**
 * OS-319b 工具归属翻译（纯函数，零 I/O）。
 *
 * 口径（作者痛点）：工具不再由宿主写死名单硬塞，而是「人格声明工具习惯 → workflow 只翻译」。
 * 一条清单 = 角色基座 ∪ (人格声明 ∩ 宿主可用工具)：
 *   · 角色基座（editor/writer 各自必须能用的那几把）永远保留，任何声明都缩不掉——写手基座尤其不可被缩；
 *   · 人格声明里宿主没有的工具：忽略，并回一条告警（透明包如实显示一行）；
 *   · 宿主有、声明里没写的工具：只告警、不加进清单（角色基座除外——基座本来就在清单里）；
 *   · 同名只出现一次；输出顺序确定（基座顺序在前，声明按给定顺序补）。
 *
 * 本文件不 import 任何模块实现（宿主/契约之外零依赖），只做名字集合运算；
 * 调用点在 src/host/workflowRunner.mjs（生成 editor/writer 的 toolManifest）。
 */

const asText = (value) => String(value ?? '')

/** 人格 tools[] 可能是字符串数组，也可能是 {name, defaultArgs, when, wants} 对象数组。 */
export function declaredToolNames(declared) {
  const rows = Array.isArray(declared) ? declared : []
  const out = []
  for (const row of rows) {
    const name = typeof row === 'string' ? asText(row).trim() : asText(row?.name).trim()
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/**
 * 翻译一份角色工具清单。
 * @param {object} input
 * @param {string[]} input.roleBase   角色基座（不可被缩；editor/writer 分别传）
 * @param {Array<string|object>} input.declared 人格 tools[] 声明
 * @param {string[]} input.available  宿主这一侧真正备得出来的工具名
 * @returns {{manifest:string[], warnings:Array<{code:string,tool:string,message:string}>}}
 */
export function translateToolBelonging({ roleBase = [], declared = [], available = [] } = {}) {
  const base = Array.isArray(roleBase) ? roleBase.map((name) => asText(name).trim()).filter(Boolean) : []
  const avail = Array.isArray(available) ? available.map((name) => asText(name).trim()).filter(Boolean) : []
  const names = declaredToolNames(declared)
  const manifest = []
  const seen = new Set()
  const push = (name) => {
    if (seen.has(name)) return
    seen.add(name)
    manifest.push(name)
  }
  // 基座先行、且永不被删（写手 WRITER_TOOL_NAMES 靠这条保住）。
  for (const name of base) push(name)
  const warnings = []
  for (const name of names) {
    if (!avail.includes(name)) {
      warnings.push({ code: 'DECLARED_NOT_AVAILABLE', tool: name, message: `人格声明的工具「${name}」宿主没有，已忽略` })
      continue
    }
    push(name)
  }
  const baseSet = new Set(base)
  for (const name of avail) {
    if (seen.has(name) || baseSet.has(name)) continue
    warnings.push({ code: 'AVAILABLE_NOT_DECLARED', tool: name, message: `宿主可用工具「${name}」人格未声明，未加进清单` })
  }
  return { manifest, warnings }
}

/** 便捷口：只取清单（调用方多数只要 manifest）。 */
export function toolManifestFor(input = {}) {
  return translateToolBelonging(input).manifest
}
