/**
 * 分支职责核对（S0.3 门禁的实现，也可以单跑）。
 *
 *   node tools/branch/policy.mjs            # 人读结论
 *   node tools/branch/policy.mjs --json     # 机器读
 *
 * 判据全部来自 `tools/branch/layout.mjs`（唯一真源）与 `src/protocol/modules.mjs`（模块清单）。
 * 不在任何分支上（CI detached、导出 zip）时返回「跳过」，不猜分支、不判红。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { MODULE_MANIFESTS } from '../../src/protocol/modules.mjs'
import {
  LAYOUT_SPEC, MAIN_BRANCH, DEV_BRANCH, DEV_ONLY_PATHS, USER_FACING_DOCS,
  branchName, layoutFacts, pathExists
} from './layout.mjs'

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * FEATURES.md 必须逐个点到模块 id——特性目录是手写的，模块清单是机器真源，
 * 两者对上才算「没有漏记」。
 */
function featureCoverage(repo) {
  const file = join(repo, 'docs', 'FEATURES.md')
  let text
  try {
    text = readFileSync(file, 'utf-8')
  } catch {
    return { ok: false, missing: MODULE_MANIFESTS.map((item) => item.id), total: MODULE_MANIFESTS.length, found: 0 }
  }
  const missing = MODULE_MANIFESTS
    .map((item) => item.id)
    .filter((id) => !text.includes(`\`${id}\``) && !text.includes(`｜${id}｜`) && !text.includes(`| ${id} |`))
  return { ok: missing.length === 0, missing, total: MODULE_MANIFESTS.length, found: MODULE_MANIFESTS.length - missing.length }
}

export function auditBranchLayout({ repo = REPO, branch = branchName(repo) } = {}) {
  const facts = layoutFacts(repo)
  const devPresent = facts.devOnly.filter((item) => item.present)
  const userPresent = facts.userDocs.filter((item) => item.present)
  const coverage = featureCoverage(repo)
  const checks = []

  if (!branch) {
    checks.push({
      id: 'branch.unknown',
      ok: true,
      label: '当前不在具名分支上（detached HEAD / 导出包）——跳过分支归属核对',
      evidence: []
    })
  } else if (branch === MAIN_BRANCH) {
    const strays = devPresent
    checks.push({
      id: 'branch.main.clean',
      ok: strays.length === 0,
      label: `main 不带施工面（${strays.length}/${DEV_ONLY_PATHS.length} 项在仓）`,
      evidence: strays.map((item) => `main 上不该有：${item.path}（${item.label}）`)
    })
  } else if (branch === DEV_BRANCH) {
    const missing = facts.devOnly.filter((item) => !item.present)
    checks.push({
      id: 'branch.develop.complete',
      ok: missing.length === 0,
      label: `develop 带齐施工面（${devPresent.length}/${DEV_ONLY_PATHS.length} 项在仓）`,
      evidence: missing.map((item) => `develop 上缺：${item.path}（${item.label}）`)
    })
  } else {
    // 特性分支：只要求开发面文档齐全，不要求带工单（也从 develop 切）。
    checks.push({
      id: 'branch.feature',
      ok: true,
      label: `特性分支 ${branch}——只核用户文档，不判工单归属`,
      evidence: []
    })
  }

  const missingUserDocs = facts.userDocs.filter((item) => !item.present)
  checks.push({
    id: 'branch.userdocs',
    ok: missingUserDocs.length === 0,
    label: `面向用户的文档齐备（${userPresent.length}/${USER_FACING_DOCS.length} 项在仓）`,
    evidence: missingUserDocs.map((item) => `缺：${item.path}（${item.label}）`)
  })

  checks.push({
    id: 'branch.features-coverage',
    ok: coverage.ok,
    label: `特性目录覆盖模块清单（${coverage.found}/${coverage.total} 个 manifest id 登记）`,
    evidence: coverage.missing.map((id) => `docs/FEATURES.md 没登记模块 ${id}`)
  })

  const failed = checks.filter((item) => !item.ok)
  return {
    spec: LAYOUT_SPEC,
    branch,
    ok: failed.length === 0,
    checks,
    evidence: checks.flatMap((item) => item.evidence).slice(0, 8),
    note: failed.length
      ? failed.map((item) => item.label).join('；')
      : (branch === MAIN_BRANCH
        ? '主线只有产品面：特性／路线图／手册／架构，施工面文档全在 develop'
        : 'develop ⊃ main：工单与遗留台账只在这一侧'),
    devOnlyPresent: devPresent.length,
    devOnlyTotal: DEV_ONLY_PATHS.length,
    userDocsPresent: userPresent.length,
    userDocsTotal: USER_FACING_DOCS.length,
    featureCoverage: coverage
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const result = auditBranchLayout()
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else {
    process.stdout.write(`分支：${result.branch ?? '（未知）'}\n`)
    for (const item of result.checks) process.stdout.write(`${item.ok ? '✓' : '✗'} ${item.label}\n`)
    for (const line of result.evidence) process.stdout.write(`  · ${line}\n`)
    process.stdout.write(`${result.ok ? '✓' : '✗'} ${result.note}\n`)
  }
  process.exit(result.ok ? 0 : 1)
}
