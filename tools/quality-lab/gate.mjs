#!/usr/bin/env node
/**
 * quality-lab 回归门（OS-310 · AQL Phase 3）——改技能/提示词/工作流后，先跑评测再合入：
 *   node tools/quality-lab/eval.mjs --tag cand [--cases jia-yan,lao-wu]
 *   node tools/quality-lab/gate.mjs --candidate tmp/quality-lab/eval-cand.json
 *
 * 判定只读离线评测结果（不进 `npm test`，不占运行时预算）：
 *   · 绝对底线：单稿均分 ≥ minAverage、overall ≥ minOverall；
 *   · 相对基线（`tools/quality-lab/baseline.json` 已登记案例）：不允许均分/overall 跌超阈值，
 *     不允许新增 `forbidNewFlags` 里的负向旗标（slop/purple/overwrought）；
 *   · 未登记基线的案例只查绝对底线并标注「未比较基线」，不伪造对比。
 *
 * 退出码：0 通过；1 有违规（打印逐条原因）。
 */
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

export const DEFAULT_RULES = Object.freeze({
  minAverage: 7.5,
  minOverall: 75,
  maxAverageDrop: 0.5,
  maxOverallDrop: 5,
  forbidNewFlags: Object.freeze(['slop', 'purple', 'overwrought'])
})

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10
}

/**
 * 纯函数：比较候选评测摘要与基线。
 * @param {{ baseline?: object, candidate?: object, rules?: object }} input
 * @returns {{ ok: boolean, rules: object, cases: Array<object>, violations: string[] }}
 */
export function evaluateGate({ baseline = {}, candidate = {}, rules = {} } = {}) {
  const merged = {
    ...DEFAULT_RULES,
    ...(baseline.rules && typeof baseline.rules === 'object' ? baseline.rules : {}),
    ...rules
  }
  const baseCases = baseline.cases && typeof baseline.cases === 'object' ? baseline.cases : {}
  const candCases = candidate.cases && typeof candidate.cases === 'object' ? candidate.cases : {}
  const violations = []
  const rows = []
  for (const [id, got] of Object.entries(candCases)) {
    const average = Number(got?.average ?? got?.aggregate?.average)
    const overall = Number(got?.overall ?? got?.aggregate?.overall)
    const flags = Array.isArray(got?.flags) ? got.flags : []
    const row = { id, average, overall, flags: [...flags], baseline: baseCases[id] || null, status: 'ok', issues: [] }
    const issue = (message) => { row.issues.push(message); violations.push(id + '：' + message) }
    if (!Number.isFinite(average)) issue('缺均分（average）')
    else if (average < merged.minAverage) issue(`均分 ${round1(average)} 低于底线 ${merged.minAverage}`)
    if (!Number.isFinite(overall)) issue('缺 overall')
    else if (overall < merged.minOverall) issue(`overall ${overall} 低于底线 ${merged.minOverall}`)
    const base = baseCases[id]
    if (base) {
      if (Number.isFinite(average) && Number.isFinite(Number(base.average))) {
        const drop = round1(Number(base.average) - average)
        row.averageDrop = drop
        if (drop > merged.maxAverageDrop) issue(`均分较基线跌 ${drop}（> ${merged.maxAverageDrop}）`)
      }
      if (Number.isFinite(overall) && Number.isFinite(Number(base.overall))) {
        const drop = Number(base.overall) - overall
        row.overallDrop = drop
        if (drop > merged.maxOverallDrop) issue(`overall 较基线跌 ${drop}（> ${merged.maxOverallDrop}）`)
      }
      const baseFlags = new Set(Array.isArray(base.flags) ? base.flags : [])
      const introduced = flags.filter((flag) => merged.forbidNewFlags.includes(flag) && !baseFlags.has(flag))
      row.introducedFlags = introduced
      if (introduced.length) issue('新增负向旗标：' + introduced.join('、'))
    }
    if (row.issues.length) row.status = 'violation'
    rows.push(row)
  }
  if (!Object.keys(candCases).length) violations.push('候选评测结果里没有任何案例')
  return { ok: violations.length === 0, rules: merged, cases: rows, violations }
}

function arg(argv, name, fallback = null) {
  const index = argv.indexOf('--' + name)
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : fallback
}

async function main() {
  const argv = process.argv.slice(2)
  const candidatePath = arg(argv, 'candidate')
  if (!candidatePath) throw new Error('用法：node tools/quality-lab/gate.mjs --candidate <eval.json> [--baseline <baseline.json>]')
  const baselinePath = arg(argv, 'baseline', join(HERE, 'baseline.json'))
  const candidate = JSON.parse(await readFile(candidatePath, 'utf-8'))
  const baseline = existsSync(baselinePath) ? JSON.parse(await readFile(baselinePath, 'utf-8')) : {}
  const result = evaluateGate({ baseline, candidate })
  console.log(`[quality-lab gate] 候选 ${candidatePath}（${candidate.tag || '未命名'}）vs 基线 ${baselinePath}`)
  for (const row of result.cases) {
    const base = row.baseline ? `基线 ${round1(row.baseline.average)}/${row.baseline.overall}` : '基线未登记（只查底线）'
    console.log(`  ${row.status === 'ok' ? '✓' : '✗'} ${row.id}：均分 ${round1(row.average)}／overall ${row.overall}｜${base}${row.issues.length ? '｜' + row.issues.join('；') : ''}`)
  }
  if (result.ok) {
    console.log(`通过（${result.cases.length} 案例；底线 均分≥${result.rules.minAverage}／overall≥${result.rules.minOverall}）`)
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
