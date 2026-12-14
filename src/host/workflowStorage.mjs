/**
 * 工作流的落盘位置（OS-298）——定义与运行态各住哪，只有这一处说了算。
 *
 * 作者口径（2026-12-14）：**「储存在指定的位置，默认别放到代码根目录下」**。
 * 于是：
 *   · 默认落在**库内** `<库>/.openstory/`：定义 `workflows/`、运行态 `workflow/`（沿用既有路径，老记录照读）；
 *   · 想放别处就设 `OPENSTORY_WORKFLOW_DIR`（绝对路径），两者一起搬，不拆成两个变量；
 *   · 配到**代码根目录里面**直接拒（`INVALID_ENTRY`）——那不是数据，是污染仓库；
 *     库根恰好落在仓内（作者的 `tmp/` 实验库）不算违规，它是被 .gitignore 收走的临时库。
 *
 * 纯路径运算，零 I/O：本文件不建目录、不读盘，调用方自己决定何时 mkdir。
 */
import { isAbsolute, join, relative, resolve } from 'node:path'
import { text } from '../protocol/rootPath.mjs'
import { WORKFLOW_DIR_ENV } from '../protocol/workflowSpec.mjs'

export { WORKFLOW_DIR_ENV }

/** child 是否在 parent 之下（含相等）。跨盘／相对路径一律判 false。 */
export function isInside(parent, child) {
  const from = text(parent).trim()
  const to = text(child).trim()
  if (!from || !to) return false
  if (!isAbsolute(from) || !isAbsolute(to)) return false
  const rel = relative(resolve(from), resolve(to))
  if (!rel) return true
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * 解析工作流的两处落点。
 * @param {object} input
 * @param {string} input.root     库根（授权后）
 * @param {string} [input.codeRoot] 代码仓根（宿主注入；用于拦「别放代码根目录」）
 * @param {object} [input.env]
 * @returns {{ok:boolean, code?:string, message?:string, source:string, base:string, definitions:string, runs:string}}
 */
export function workflowStorage({ root, codeRoot = '', env = process.env } = {}) {
  const custom = text(env?.[WORKFLOW_DIR_ENV]).trim()
  if (custom) {
    if (!isAbsolute(custom)) {
      return {
        ok: false,
        code: 'INVALID_ENTRY',
        message: `${WORKFLOW_DIR_ENV} 必须是绝对路径（读到 ${custom}）`,
        source: 'env',
        base: custom,
        definitions: '',
        runs: ''
      }
    }
    const base = resolve(custom)
    if (codeRoot && isInside(codeRoot, base)) {
      return {
        ok: false,
        code: 'INVALID_ENTRY',
        message: `${WORKFLOW_DIR_ENV} 指到了代码仓里（${base}）——工作流数据不许落在代码根目录下，请改到库内或独立目录`,
        source: 'env',
        base,
        definitions: '',
        runs: ''
      }
    }
    return { ok: true, source: 'env', base, definitions: join(base, 'definitions'), runs: join(base, 'runs') }
  }
  const base = join(text(root).trim(), '.openstory')
  return { ok: true, source: 'library', base, definitions: join(base, 'workflows'), runs: join(base, 'workflow') }
}

/**
 * 定义文件路径（按 id）：第一参可以是 `workflowStorage()` 的返回值，也可以直接是定义目录。
 * 早先写成「base ＋ definitions/」是错的：库内分支的定义目录叫 `workflows/`，
 * 两处各算一遍路径迟早对不上（判据：`test/workflowStorage.test.mjs`）。
 */
export function definitionPath(storageOrDir, id) {
  const dir = storageOrDir && typeof storageOrDir === 'object'
    ? text(storageOrDir.definitions).trim()
    : text(storageOrDir).trim()
  return join(dir, `${text(id).trim()}.json`)
}
