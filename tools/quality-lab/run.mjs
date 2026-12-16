#!/usr/bin/env node
/**
 * quality-lab CLI（OS-309；OS-314 改为独立套件驱动）——离线文字质量评测：
 * 列出检测项/案例、单稿跑启用的检测项、两稿跑双序 blind 对比。
 *
 * 用法：
 *   node tools/quality-lab/run.mjs list-cases
 *   node tools/quality-lab/run.mjs list-checks [--suite <套件配置>]
 *   node tools/quality-lab/run.mjs score <正文.md> --model <裁判模型> [--title "..."] [--effort low]
 *        [--checks dimensions,ai-pattern] [--provider <profile>] [--suite <套件配置>]
 *   node tools/quality-lab/run.mjs compare <A.md> <B.md> --model <裁判模型> [--a-name baseline] [--b-name aql] [--title "..."]
 *
 * 模型、provider、检测项都不写死：模型由 --model / QUALITY_JUDGE_MODEL / 套件配置显式给出；
 * 需要裁判的检测项从 provider 取地址与凭据；确定性检测项（如 ai-pattern）不需要模型也能跑。
 * 结果写入 tmp/quality-lab/ 并打印摘要；这是研发/验收工具，不参与运行时、不跑进 npm test。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSuiteConfig, selectChecks, previewProviders, runCheck, runChecks, findCheck, defaultMode } from './suite.mjs'
import { requiresProviderOf } from './checks/index.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = argv[i + 1]
      out[key] = next !== undefined && !next.startsWith('--') ? argv[++i] : true
    } else out._.push(arg)
  }
  return out
}

function strArg(args, key) {
  return typeof args[key] === 'string' ? args[key] : ''
}

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
}

async function save(command, payload) {
  const dir = join(REPO, 'tmp', 'quality-lab')
  await mkdir(dir, { recursive: true })
  const file = join(dir, `${stamp()}-${command}.json`)
  await writeFile(file, JSON.stringify(payload, null, 2), 'utf-8')
  return file
}

function printDimensionsResult(result, check) {
  const aggregate = result.aggregate || { average: 0, overall: 0 }
  console.log(`\n检测项 ${result.checkId}（${result.name || ''}）：均分 ${aggregate.average} / overall ${aggregate.overall}`)
  for (const dim of check?.dimensions || []) {
    console.log(`  ${dim.label}（${dim.key}）：${result.scores?.[dim.key] ?? '—'}`)
  }
  const flags = Object.entries(result.flags || {}).filter(([, value]) => value).map(([key]) => key)
  console.log(`  负向旗标：${flags.join('、') || '无'}`)
  console.log(`  最强：${result.strongest || '—'}`)
  console.log(`  最干：${result.weakest || '—'}`)
  console.log(`  总评：${result.rationale || '—'}`)
}

function printDeterministicResult(result) {
  console.log(`\n检测项 ${result.checkId}（${result.name || ''}）：旗标 ${(result.flags || []).join('、') || '无'}`)
  for (const line of result.observations || []) console.log('  ' + line)
}

function printProviderPreview(providers) {
  const entries = Object.entries(providers || {})
  if (!entries.length) {
    console.log('[quality-lab] 所选检测项都是确定性读数（不需要 provider/模型）')
    return
  }
  for (const [checkId, info] of entries) {
    console.log(`[quality-lab] 检测项 ${checkId} 的裁判 provider=${info.id}（${info.type}）model=${info.model}${info.reasoningEffort ? ' effort=' + info.reasoningEffort : ''}`)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const command = args._[0]
  if (!command || command === 'help' || command === '--help') {
    console.log('用法：list-cases | list-checks | score <file> | compare <A.md> <B.md>')
    return
  }
  if (command === 'list-cases') {
    const dir = join(HERE, 'cases')
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
      const data = JSON.parse(await readFile(join(dir, name), 'utf-8'))
      console.log(`${data.id}\t${data.title}\tstyle=${data.styleId}\tsections=${data.sections ?? 2}`)
    }
    return
  }
  const { path: suitePath, config: suite } = loadSuiteConfig({ configPath: strArg(args, 'suite') })
  if (command === 'list-checks') {
    console.log(`[quality-lab] 套件 ${suite.id}（${suite.spec}）配置：${suitePath}`)
    for (const check of suite.checks) {
      const requiresProvider = requiresProviderOf(check)
      console.log([
        check.id,
        check.kind,
        check.mode || defaultMode(check.kind),
        check.enabled === false ? 'disabled' : 'enabled',
        requiresProvider ? 'provider' : 'no-provider',
        check.name
      ].join('\t'))
    }
    return
  }
  const overrides = { model: strArg(args, 'model'), effort: strArg(args, 'effort'), provider: strArg(args, 'provider') }
  const selection = { checks: strArg(args, 'checks'), skip: strArg(args, 'skip-checks') }
  if (command === 'score') {
    const file = args._[1]
    if (!file) throw new Error('用法：score <正文.md> --model <裁判模型>')
    const text = (await readFile(file, 'utf-8')).trim()
    const title = typeof args.title === 'string' ? args.title : file.replace(/^.*[\\/]/u, '').replace(/\.md$/u, '')
    const selected = selectChecks(suite, { ...selection, mode: 'single' })
    printProviderPreview(previewProviders({ suite, checks: selected, overrides, env: process.env }))
    console.log(`[quality-lab] 套件 ${suite.id} 检测项 ${selected.map((check) => check.id).join('、')} 打分：${file}（${text.length} 字）…`)
    const results = await runChecks({ suite, checks: selected, input: { text, title, context: strArg(args, 'context') }, overrides, env: process.env })
    for (const result of Object.values(results)) {
      const check = findCheck(suite, result.checkId)
      if (result.kind === 'llm-rubric') printDimensionsResult(result, check)
      else if (result.kind === 'deterministic') printDeterministicResult(result)
      else console.log(JSON.stringify(result, null, 2))
    }
    const dimensionsResult = results.dimensions?.kind === 'llm-rubric' ? results.dimensions : null
    const saved = await save('score', {
      suite: { id: suite.id, name: suite.name, spec: suite.spec, path: suitePath },
      file,
      title,
      model: dimensionsResult?.provider?.model || Object.values(results).find((item) => item.provider)?.provider?.model || null,
      checks: results,
      ...(dimensionsResult ? { result: dimensionsResult, aggregate: dimensionsResult.aggregate } : {})
    })
    console.log(`\n已保存：${saved}`)
    return
  }
  if (command === 'compare') {
    const fileA = args._[1]
    const fileB = args._[2]
    if (!fileA || !fileB) throw new Error('用法：compare <A.md> <B.md> --model <裁判模型>')
    const a = (await readFile(fileA, 'utf-8')).trim()
    const b = (await readFile(fileB, 'utf-8')).trim()
    const aName = typeof args['a-name'] === 'string' ? args['a-name'] : 'A'
    const bName = typeof args['b-name'] === 'string' ? args['b-name'] : 'B'
    const title = typeof args.title === 'string' ? args.title : ''
    const selected = selectChecks(suite, { ...selection, mode: 'pairwise' })
    const check = selected[0]
    printProviderPreview(previewProviders({ suite, checks: [check], overrides, env: process.env }))
    console.log(`[quality-lab] 套件 ${suite.id} 检测项 ${check.id} 双序对比：${aName}（${a.length} 字） vs ${bName}（${b.length} 字）…`)
    const result = await runCheck({ suite, check, input: { a, b, aName, bName, title }, overrides, env: process.env })
    const dims = Object.entries(result.dimensionWinners || {}).map(([key, value]) => `${key}=${value}`).join(' ')
    console.log(`\n胜者：${result.winner}（正序 ${result.orders.forward.winner}／逆序 ${result.orders.backward.winner}）`)
    console.log(`分维胜者：${dims}`)
    console.log(`理由（正序）：${result.orders.forward.raw?.reason || '—'}`)
    console.log(`理由（逆序）：${result.orders.backward.raw?.reason || '—'}`)
    const saved = await save('compare', {
      suite: { id: suite.id, name: suite.name, spec: suite.spec, path: suitePath },
      fileA,
      fileB,
      aName,
      bName,
      title,
      model: result.provider?.model || null,
      check: result,
      result
    })
    console.log(`\n已保存：${saved}`)
    return
  }
  console.log('用法：list-cases | list-checks | score <file> | compare <A.md> <B.md>')
}

main().catch((error) => {
  console.error('[quality-lab] 失败：' + (error?.message || error))
  process.exitCode = 1
})
