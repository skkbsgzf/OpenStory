#!/usr/bin/env node
/**
 * OS-278：增量测试入口（**仅开发内循环**，不得作为工单验收口径）。
 *
 *   node tools/test-affected.mjs --dry-run          # 只看选中了哪些测试
 *   node tools/test-affected.mjs                    # 跑「专项＋受影响面」
 *   node tools/test-affected.mjs --json out.json    # 另落机器可读报告
 *
 * fail-open 是硬纪律：映射不到任何测试就跑全量，拿不准也跑全量。
 * 工单验收仍走 `npm run gate:report --layer unit`（全量＋真链路＋HEAD 锚）。
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CROSS_CUTTING = /^src\/(api|host|protocol|kernel)\//u

/** 改动文件 → 测试全文里可命中的 token；匹配不到即 fail-open 全量。 */
export function affectedTests(changedFiles, { repo = REPO, corpus } = {}) {
  const files = (Array.isArray(changedFiles) ? changedFiles : []).map((file) => String(file).replaceAll('\\', '/').trim()).filter(Boolean)
  const tests = corpus ?? readdirSync(join(repo, 'test')).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => ({
    file: `test/${name}`,
    text: readFileSync(join(repo, 'test', name), 'utf8')
  }))
  const all = tests.map((item) => item.file)
  // package.json 不是 .mjs，但改 script/依赖同样跨切面，必须纳入全量判定。
  const code = files.filter((file) => (/\.(?:mjs|js)$/u.test(file) || file.endsWith('package.json')) && !file.startsWith('test/'))
  if (!code.length || code.some((file) => CROSS_CUTTING.test(file) || file === 'public/app.js' || file.endsWith('package.json'))) {
    return { files: all, mode: 'all', reason: code.length ? '跨切面改动' : '无代码改动' }
  }
  const tokens = new Set()
  for (const file of code) {
    tokens.add(file)
    tokens.add(file.split('/').at(-1))
    const module = file.match(/^src\/modules\/([^/]+)\//u)?.[1]
    if (module) tokens.add(module)
  }
  const hit = tests.filter((item) => [...tokens].some((token) => item.text.includes(token))).map((item) => item.file)
  return hit.length
    ? { files: hit, mode: 'affected', reason: `命中 ${tokens.size} 个 token` }
    : { files: all, mode: 'all', reason: '未映射任何测试（fail-open）' }
}

export function changedFiles({ repo = REPO } = {}) {
  const read = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return [
    ...read('diff', '--name-only', 'HEAD').split('\n'),
    ...read('ls-files', '--others', '--exclude-standard').split('\n')
  ].map((line) => line.trim()).filter(Boolean)
}

function parseArgs(argv) {
  const out = { dryRun: false, json: '', all: false }
  for (const token of argv) {
    if (token === '--dry-run') out.dryRun = true
    else if (token === '--all') out.all = true
    else if (token === '--json') continue
    else if (token.startsWith('--json=')) out.json = resolve(token.slice(7))
    else throw new Error(`未知参数：${token}`)
  }
  return out
}

function main(argv) {
  const options = parseArgs(argv)
  const index = argv.indexOf('--json')
  if (index >= 0) options.json = resolve(argv[index + 1] ?? '')
  const changed = changedFiles()
  const files = options.all ? readdirSync(join(REPO, 'test')).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => `test/${name}`) : affectedTests(changed).files
  const total = readdirSync(join(REPO, 'test')).filter((name) => name.endsWith('.test.mjs')).length
  console.log(`增量测试（仅开发内循环；工单验收用 npm run gate:report --layer unit）`)
  console.log(`改动 ${changed.length} 文件 → 选中 ${files.length}/${total} 测试文件${options.all ? '（--all 强制全量）' : ''}`)
  if (options.dryRun) {
    console.log(files.join('\n'))
    return 0
  }
  const started = Date.now()
  let status = 0
  try {
    console.log(execFileSync(process.execPath, ['--test', ...files], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
  } catch (error) {
    status = error.status ?? 1
    console.log(String(error.stdout ?? ''))
    console.error(String(error.stderr ?? ''))
  }
  const report = { schema: 'openstory.test-affected/v1', mode: options.all ? 'all' : affectedTests(changed).mode, changed, files, total, durationMs: Date.now() - started, status }
  if (options.json) writeFileSync(options.json, `${JSON.stringify(report, null, 2)}\n`)
  return status
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
