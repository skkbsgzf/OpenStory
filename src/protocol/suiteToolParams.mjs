/**
 * 套件声明的创作工具参数（OS-283 P1）——「这支笔在这套书里该多热」可以由套件自带。
 *
 * 套件在自己包里多放一份 `tools.json`：`{ "<toolId>": { temperature: 0.8, … } }`，
 * 与 `rules.json`（引擎怎么推）、`SKILL.md`（意图层怎么想）并列，凑成创作套件三件套：
 *   · SKILL.md  —— agent 层：什么时候该叫哪支笔、叫的时候怎么描述需求
 *   · rules.json —— 引擎层：推演按什么规则算
 *   · tools.json —— 执行层：这支笔默认多热、写多长
 *
 * 覆盖链里的位置：目录默认（`CRAFT_TOOL_CATALOG`）**<** 套件声明 **<** 用户全局 **<** 调用点传参。
 * 套件声明就是「它自己那套默认」，比宿主兜底更贴近这本书的文体，但作者仍然能盖。
 *
 * 为什么住在底座而不在 agent-runtime：读盘要经 `services/suites` 的货架装载，而模块不许反向
 * 依赖 services（R-b）。因此与 `deduceRules.mjs` 同型——只读、零副作用、坏文件降级成 warning
 * 而不是抛。**这一层不认识工具目录**：键名、区间、哪些键被引擎钉死，全部由消费方
 * （`modules/agent-runtime/toolParams.mjs`）判，协议层不替它判合法性。
 *
 * 停用即失效：套件被停用（`suite-state.json` 里 `enabled:false`）就不贡献参数，与「模块停用＝
 * 钩子消失」同一口径。启停状态的读法照 `resolveSuiteStatePath` 的既有规则——传了 `root` 读库内，
 * 没传回落机器级。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadSuites, loadSuiteState } from '../services/suites.mjs'

/** 套件声明「我这一支笔的默认参数」的供给名（module@2 `supplies`/`entries` 的键）。 */
export const SUITE_TOOL_PARAMS_SUPPLY = 'tool-params'

const DEFAULT_ENTRY = 'tools.json'
const text = (value) => String(value ?? '')

/**
 * 装载全部已启用套件的工具参数声明。
 *
 * @returns {Promise<{ok: boolean, declarations: Array<{id: string, name: string, entry: string, params: object}>, warnings: object[]}>}
 *   declarations 按装载顺序（内置目录在前、本机目录在后；同 id 本机覆盖内置，由 loadSuites 决定），
 *   冲突裁决与逐键合并归消费方——这里只保证「谁声明了什么」可复现。
 *   单个套件读不了/形状不对只跳过它，其余照常（一个坏包不该让整条创作链没有默认参数）。
 */
export async function loadSuiteToolParams({ suitesDirs = [], suiteStatePath = '', root = '' } = {}) {
  const warnings = []
  let suites = []
  try {
    const shelf = loadSuites(suitesDirs)
    suites = Array.isArray(shelf.suites) ? shelf.suites : []
    for (const warning of shelf.warnings ?? []) warnings.push(warning)
  } catch (error) {
    return {
      ok: false,
      code: 'SUITES_UNREADABLE',
      message: `套件清单读不了：${text(error?.message ?? error)}`,
      declarations: [],
      warnings
    }
  }
  const declared = suites.filter((suite) => Array.isArray(suite.supplies) && suite.supplies.includes(SUITE_TOOL_PARAMS_SUPPLY))
  if (!declared.length) return { ok: true, declarations: [], warnings }
  let state = { suites: {} }
  try {
    const loaded = await loadSuiteState(suiteStatePath, root)
    state = loaded.state ?? state
    for (const warning of loaded.warnings ?? []) warnings.push(warning)
  } catch (error) {
    // 状态读不了＝按全启用处理（与 loadSuiteState 自己的 fail-open 口径一致），不当成错误。
    warnings.push({ code: 'SUITE_STATE_UNREADABLE', message: `套件状态读不了，参数声明按启用处理：${text(error?.message ?? error)}` })
  }
  const declarations = []
  for (const suite of declared) {
    if (state.suites?.[suite.id]?.enabled === false) continue
    const entry = text(suite.entries?.[SUITE_TOOL_PARAMS_SUPPLY]).trim() || DEFAULT_ENTRY
    const file = join(text(suite.dir), ...entry.split('/'))
    let parsed = null
    try {
      parsed = JSON.parse(await readFile(file, 'utf8'))
    } catch (error) {
      warnings.push({
        code: 'SUITE_TOOL_PARAMS_UNREADABLE',
        suiteId: suite.id,
        message: `套件 ${suite.id} 的 ${entry} 读不了（按没有声明处理）：${text(error?.message ?? error)}`
      })
      continue
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      warnings.push({
        code: 'SUITE_TOOL_PARAMS_SHAPE',
        suiteId: suite.id,
        message: `套件 ${suite.id} 的 ${entry} 必须是对象（toolId → 参数）：现在的形状是 ${Array.isArray(parsed) ? 'array' : typeof parsed}`
      })
      continue
    }
    declarations.push({ id: suite.id, name: text(suite.name), entry, params: parsed })
  }
  return { ok: true, declarations, warnings }
}
