/**
 * 分支职责的单一真源（作者 2026-12-08 定）。
 *
 * 两个长期分支按**读者**分工，不按「新旧」分工：
 *   `main`    —— 面向用户：已验收的特性、特性规划地图、使用手册、架构与协议、门禁与数字。
 *                不关心「怎么做的」，因此**没有任何施工面文档**（工单、缺陷、遗留、一次性盘点）。
 *   `develop` —— 面向施工：main 的全部 ＋ `docs/workorders/` 等施工面文档。工单只活在这一侧。
 *
 * 这份清单是唯一真源：
 *   · `tools/acceptance/acceptance.mjs` 的 S0.3 门禁按它判分支是否守规矩；
 *   · `tools/number-anchors.mjs` 按它决定「文件不在＝跳过」的锚点；
 *   · `docs/BRANCHING.md` 的人读表格与它一一对应（改这里就要同步那张表）。
 *
 * 只做判定，不写文件、不碰网络。
 */
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export const LAYOUT_SPEC = 'openstory.branch-layout@1'
export const MAIN_BRANCH = 'main'
export const DEV_BRANCH = 'develop'

/**
 * 只在 develop 存在、main 上不许出现的路径。
 * `kind` 决定匹配方式：`dir` 按前缀（含子文件），`file` 按全等。
 * 新增一项前先问：这是「谁做完了什么」的记账，还是「这东西是什么/怎么用」的说明？
 * 前者进这里，后者留 main。
 */
export const DEV_ONLY_PATHS = Object.freeze([
  { path: 'docs/workorders', kind: 'dir', label: '工单体系（看板／工单／归档／交接／公共规则）' },
  { path: 'docs/LEGACY-ITEMS.md', kind: 'file', label: '遗留台账（没做完／明确不做）' },
  { path: 'docs/AUDIT-ARTIFACTS.md', kind: 'file', label: '产物 × 转换关系盘点（一次性施工盘点）' },
  { path: 'docs/AUDIT-SYNC.md', kind: 'file', label: '同源同步盘点（一次性施工盘点）' },
  { path: 'docs/knowledge-experience-gaps.md', kind: 'file', label: '知识库体验缺口（下一轮施工输入）' }
])

/** main 上必须存在的面向用户文档（develop 也必须有——develop ⊃ main）。 */
export const USER_FACING_DOCS = Object.freeze([
  { path: 'docs/FEATURES.md', label: '特性目录（只列已验收通过的能力）' },
  { path: 'docs/ROADMAP.md', label: '特性规划地图（方向与判据，不写工单号）' },
  { path: 'docs/BRANCHING.md', label: '分支与仓库治理（本地＋在线规范）' },
  { path: 'docs/DEMO.md', label: '使用手册／上手演示' },
  { path: 'README.md', label: '产品说明' }
])

export function isDevOnly(relPath) {
  const normalized = String(relPath).replace(/\\/gu, '/')
  return DEV_ONLY_PATHS.some((item) => (item.kind === 'dir'
    ? normalized === item.path || normalized.startsWith(`${item.path}/`)
    : normalized === item.path))
}

export function pathExists(repo, relPath) {
  try {
    statSync(join(repo, relPath))
    return true
  } catch {
    return false
  }
}

/**
 * 当前分支名。CI 的 detached 检出优先读环境变量；读不到返回 null（调用方据此跳过核对，
 * 而不是猜一个分支去判红）。
 */
export function branchName(repo, env = process.env) {
  const fromEnv = String(env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || env.CI_COMMIT_REF_NAME || '').trim()
  if (fromEnv && fromEnv !== 'HEAD') return fromEnv
  try {
    const out = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] })
    const name = out.trim()
    return name && name !== 'HEAD' ? name : null
  } catch {
    return null
  }
}

export function layoutFacts(repo) {
  return {
    spec: LAYOUT_SPEC,
    devOnly: DEV_ONLY_PATHS.map((item) => ({ ...item, present: pathExists(repo, item.path) })),
    userDocs: USER_FACING_DOCS.map((item) => ({ ...item, present: existsSync(join(repo, item.path)) }))
  }
}
