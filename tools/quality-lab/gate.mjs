#!/usr/bin/env node
/**
 * quality-lab 回归门（OS-310 · AQL Phase 3；OS-314 规则改为从套件配置读，不再写死在代码里）——改技能/提示词/工作流后，先跑评测再合入：
 *   node tools/quality-lab/eval.mjs --model <模型> --tag cand [--cases jia-yan,lao-wu]
 *   node tools/quality-lab/gate.mjs --candidate tmp/quality-lab/eval-cand.json
 *
 * 判定只读离线评测结果（不进 `npm test`，不占运行时预算）：
 *   · 绝对底线：单稿均分 ≥ minAverage、overall ≥ minOverall（规则来自 suite.json 的 gate.rules，
 *     baseline.json 的 rules 可覆盖，CLI 也可再覆盖）；
 *   · 相对基线（`tools/quality-lab/baseline.json` 已登记案例）：不允许均分/overall 跌超阈值，
 *     不允许新增 `forbidNewFlags` 里的负向旗标；
 *   · 独立检测项：`suite.json` 的 `gate.checkRules` 按检测项配 `enforce`（false＝只报建议不拦）、
 *     `forbidFlags`（绝对禁止）、`forbidNewFlags`（相对基线新增才禁）、`minMetrics`（指标下限）；
 *   · 未登记基线的案例只查绝对底线并标注「未比较基线」，不伪造对比。
 *
 * 退出码：0 通过；1 有违规（打印逐条原因）。
 */
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSuiteConfig } from './suite.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10
}

function flagsArrayOf(value) {
  if (Array.isArray(value)) return value.map((item) => String(item))
  if (isObject(value)) return Object.entries(value).filter(([, hit]) => hit).map(([key]) => key)
  return []
}

/**
 * 纯函数：比较候选评测摘要与基线。所有阈值都由入参给（defaultRules/defaultCheckRules 来自套件配置），
 * 函数内不内置任何数值或检测项默认值。
 * @param {{ baseline?: object, candidate?: object, rules?: object, defaultRules?: object, checkRules?: object, defaultCheckRules?: object }} input
 * @returns {{ ok: boolean, rules: object, checkRules: object, cases: Array<object>, violations: string[], advisories: string[] }}
 */
export function evaluateGate({ baseline = {}, candidate = {}, rules = {}, defaultRules = {}, checkRules = {}, defaultCheckRules = {} } = {}) {
  const merged = {
    ...(isObject(defaultRules) ? defaultRules : {}),
    ...(isObject(baseline?.rules) ? baseline.rules : {}),
    ...(isObject(rules) ? rules : {})
  }
  const mergedCheckRules = {
    ...(isObject(defaultCheckRules) ? defaultCheckRules : {}),
    ...(isObject(baseline?.checkRules) ? baseline.checkRules : {}),
    ...(isObject(checkRules) ? checkRules : {})
  }
  const baseCases = isObject(baseline?.cases) ? baseline.cases : {}
  const candCases = isObject(candidate?.cases) ? candidate.cases : {}
  const violations = []
  const advisories = []
  const rows = []
  const forbidNewFlags = Array.isArray(merged.forbidNewFlags) ? merged.forbidNewFlags : []
  for (const [id, got] of Object.entries(candCases)) {
    const average = Number(got?.average ?? got?.aggregate?.average)
    const overall = Number(got?.overall ?? got?.aggregate?.overall)
    const flags = flagsArrayOf(got?.flags)
    const base = baseCases[id] || null
    const row = { id, average, overall, flags: [...flags], baseline: base, status: 'ok', issues: [], advisories: [] }
    const push = (message, enforce) => {
      if (enforce) {
        row.issues.push(message)
        violations.push(id + '：' + message)
      } else {
        row.advisories.push(message)
        advisories.push(id + '：' + message)
      }
    }
    const issue = (message) => push(message, true)
    if (!Number.isFinite(average)) {
      if (flaggedCheckOnlyEnabled(mergedCheckRules, got)) {
        // 只跑确定性检测项时没有分维均分：不伪造均分，交给 gate.checkRules 判定。
        row.average = null
        row.overall = null
      } else {
        issue('缺均分（average）')
      }
    } else if (Number.isFinite(Number(merged.minAverage)) && average < Number(merged.minAverage)) {
      issue(`均分 ${round1(average)} 低于底线 ${merged.minAverage}`)
    }
    if (Number.isFinite(overall) && Number.isFinite(Number(merged.minOverall)) && overall < Number(merged.minOverall)) {
      issue(`overall ${overall} 低于底线 ${merged.minOverall}`)
    } else if (!Number.isFinite(overall) && row.average !== null) {
      issue('缺 overall')
    } else if (!Number.isFinite(overall) && row.average === null && !flaggedCheckOnlyEnabled(mergedCheckRules, got)) {
      issue('缺 overall')
    }
    if (base) {
      if (Number.isFinite(average) && Number.isFinite(Number(base.average))) {
        const drop = round1(Number(base.average) - average)
        row.averageDrop = drop
        if (drop > Number(merged.maxAverageDrop)) issue(`均分较基线跌 ${drop}（> ${merged.maxAverageDrop}）`)
      }
      if (Number.isFinite(overall) && Number.isFinite(Number(base.overall))) {
        const drop = Number(base.overall) - overall
        row.overallDrop = drop
        if (drop > Number(merged.maxOverallDrop)) issue(`overall 较基线跌 ${drop}（> ${merged.maxOverallDrop}）`)
      }
      const baseFlags = new Set(flagsArrayOf(base.flags))
      const introduced = flags.filter((flag) => forbidNewFlags.includes(flag) && !baseFlags.has(flag))
      row.introducedFlags = introduced
      if (introduced.length) issue('新增负向旗标：' + introduced.join('、'))
    }
    // 独立检测项的规则：每项各自看自己的结果，不混进分维旗标。
    for (const [checkId, rawRule] of Object.entries(mergedCheckRules)) {
      const rule = isObject(rawRule) ? rawRule : {}
      const enforce = rule.enforce === true
      const result = isObject(got?.checks) ? got.checks[checkId] : null
      if (!result) {
        if (enforce) push(`缺检测项结果 ${checkId}`, true)
        continue
      }
      const checkFlags = flagsArrayOf(result.flags)
      const baseCheck = isObject(base?.checks) ? base.checks[checkId] : null
      const baseCheckFlags = new Set(flagsArrayOf(baseCheck?.flags))
      const forbidFlags = Array.isArray(rule.forbidFlags) ? rule.forbidFlags : []
      const forbidCheckNew = Array.isArray(rule.forbidNewFlags) ? rule.forbidNewFlags : []
      const offending = checkFlags.filter((flag) => forbidFlags.includes(flag) || (forbidCheckNew.includes(flag) && !baseCheckFlags.has(flag)))
      if (offending.length) push(`检测项 ${checkId} 命中禁用旗标：${offending.join('、')}`, enforce)
      const minMetrics = isObject(rule.minMetrics) ? rule.minMetrics : {}
      for (const [metric, threshold] of Object.entries(minMetrics)) {
        const actual = Number(result?.metrics?.[metric])
        if (!Number.isFinite(actual)) push(`检测项 ${checkId} 缺指标 ${metric}`, enforce)
        else if (actual < Number(threshold)) push(`检测项 ${checkId} 指标 ${metric}=${actual} 低于 ${threshold}`, enforce)
      }
    }
    if (row.issues.length) row.status = 'violation'
    else if (row.advisories.length) row.status = 'advisory'
    rows.push(row)
  }
  if (!Object.keys(candCases).length) violations.push('候选评测结果里没有任何案例')
  return { ok: violations.length === 0, rules: merged, checkRules: mergedCheckRules, cases: rows, violations, advisories }
}

/** 候选案例是否只带非分维检测项（没有 dimensions 结果）：此时不把「缺均分」当违规，由 checkRules 决定。 */
function flaggedCheckOnlyEnabled(checkRules, got) {
  const checkIds = Object.keys(checkRules || {})
  if (!checkIds.length) return false
  const checks = isObject(got?.checks) ? got.checks : {}
  return checkIds.every((id) => checks[id] && !(checks[id].kind === 'llm-rubric'))
}

function arg(argv, name, fallback = '') {
  const index = argv.indexOf('--' + name)
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : fallback
}

async function main() {
  const argv = process.argv.slice(2)
  const candidatePath = arg(argv, 'candidate')
  if (!candidatePath) throw new Error('用法：node tools/quality-lab/gate.mjs --candidate <eval.json> [--baseline <baseline.json>] [--suite <suite.json>]')
  const baselinePath = arg(argv, 'baseline', join(HERE, 'baseline.json'))
  const { config: suite } = loadSuiteConfig({ configPath: arg(argv, 'suite') })
  const candidate = JSON.parse(await readFile(candidatePath, 'utf-8'))
  const baseline = existsSync(baselinePath) ? JSON.parse(await readFile(baselinePath, 'utf-8')) : {}
  const result = evaluateGate({
    baseline,
    candidate,
    defaultRules: suite.gate?.rules || {},
    defaultCheckRules: suite.gate?.checkRules || {}
  })
  console.log(`[quality-lab gate] 候选 ${candidatePath}（${candidate.tag || '未命名'}）vs 基线 ${baselinePath}`)
  for (const row of result.cases) {
    const base = row.baseline ? `基线 ${round1(row.baseline.average)}/${row.baseline.overall}` : '基线未登记（只查底线）'
    const score = row.average === null ? '无分维均分' : `均分 ${round1(row.average)}／overall ${row.overall}`
    console.log(`  ${row.status === 'ok' ? '✓' : row.status === 'advisory' ? 'ℹ' : '✗'} ${row.id}：${score}｜${base}${row.issues.length ? '｜' + row.issues.join('；') : ''}`)
    for (const note of row.advisories) console.log(`      · 建议：${note}`)
  }
  const rulesLine = `底线 均分≥${result.rules.minAverage}／overall≥${result.rules.minOverall}`
  if (result.ok) {
    console.log(`通过（${result.cases.length} 案例；${rulesLine}${result.advisories.length ? `；${result.advisories.length} 条建议（未拦截）` : ''}）`)
  } else {
    console.log('未通过：')
    for (const message of result.violations) console.log('  - ' + message)
    process.exitCode = 1
  }
  return result
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('[quality-lab gate] 失败：' + (error?.message || error))
    process.exitCode = 1
  })
}

/** 把一份 eval 摘要落盘（eval.mjs 共用）。 */
export async function saveEval(tag, payload) {
  const dir = join(REPO, 'tmp', 'quality-lab')
  const file = join(dir, `eval-${tag || 'latest'}.json`)
  await writeFile(file, JSON.stringify(payload, null, 2) + '\n', 'utf-8')
  return file
}
