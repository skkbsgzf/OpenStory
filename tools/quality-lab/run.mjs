#!/usr/bin/env node
/**
 * quality-lab CLI（OS-309）——离线艺术质量评测：分维打分 / 双序 pairwise / 案例清单。
 *
 * 用法：
 *   node tools/quality-lab/run.mjs list-cases
 *   node tools/quality-lab/run.mjs score <正文.md> [--title "..."] [--model minimax-m4] [--effort low]
 *   node tools/quality-lab/run.mjs compare <A.md> <B.md> [--a-name baseline] [--b-name aql] [--title "..."]
 *
 * 需要本机 provider-config.json（网关地址与密钥）；默认裁判 minimax-m4（作者指定）。
 * 结果写入 tmp/quality-lab/ 并打印摘要；这是研发/验收工具，不参与运行时、不跑进 npm test。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scoreText, compareTexts, aggregateScores, DIMENSIONS, DEFAULT_JUDGE_MODEL, DEFAULT_JUDGE_EFFORT } from './judge.mjs'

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

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const command = args._[0]
  const model = args.model || DEFAULT_JUDGE_MODEL
  const reasoningEffort = args.effort || DEFAULT_JUDGE_EFFORT
  if (command === 'list-cases') {
    const dir = join(HERE, 'cases')
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
      const data = JSON.parse(await readFile(join(dir, name), 'utf-8'))
      console.log(`${data.id}\t${data.title}\tstyle=${data.styleId}\tsections=${data.sections ?? 2}`)
    }
    return
  }
  if (command === 'score') {
    const file = args._[1]
    if (!file) throw new Error('用法：score <正文.md>')
    const text = (await readFile(file, 'utf-8')).trim()
    const title = typeof args.title === 'string' ? args.title : file.replace(/^.*[\\/]/u, '').replace(/\.md$/u, '')
    console.log(`[quality-lab] 裁判 ${model}（effort=${reasoningEffort}）打分：${file}（${text.length} 字）…`)
    const result = await scoreText({ text, title, model, reasoningEffort })
    const agg = aggregateScores(result)
    console.log(`\n${title}：均分 ${agg.average} / overall ${agg.overall}`)
    for (const dim of DIMENSIONS) console.log(`  ${dim.label}（${dim.key}）：${result?.scores?.[dim.key] ?? '—'}`)
    const flags = Object.entries(result?.flags || {}).filter(([, v]) => v).map(([k]) => k)
    console.log(`  负向旗标：${flags.join('、') || '无'}`)
    console.log(`  最强：${result?.strongest || '—'}`)
    console.log(`  最干：${result?.weakest || '—'}`)
    console.log(`  总评：${result?.rationale || '—'}`)
    const saved = await save('score', { file, model, title, result, aggregate: agg })
    console.log(`\n已保存：${saved}`)
    return
  }
  if (command === 'compare') {
    const fileA = args._[1]
    const fileB = args._[2]
    if (!fileA || !fileB) throw new Error('用法：compare <A.md> <B.md>')
    const a = (await readFile(fileA, 'utf-8')).trim()
    const b = (await readFile(fileB, 'utf-8')).trim()
    const aName = typeof args['a-name'] === 'string' ? args['a-name'] : 'A'
    const bName = typeof args['b-name'] === 'string' ? args['b-name'] : 'B'
    const title = typeof args.title === 'string' ? args.title : ''
    console.log(`[quality-lab] 裁判 ${model}（effort=${reasoningEffort}）双序对比：${aName}（${a.length} 字） vs ${bName}（${b.length} 字）…`)
    const result = await compareTexts({ a, b, aName, bName, title, model, reasoningEffort })
    const dims = Object.entries(result.dimensionWinners || {}).map(([k, v]) => `${k}=${v}`).join(' ')
    console.log(`\n胜者：${result.winner}（正序 ${result.orders.forward.winner}／逆序 ${result.orders.backward.winner}）`)
    console.log(`分维胜者：${dims}`)
    console.log(`理由（正序）：${result.orders.forward.raw?.reason || '—'}`)
    console.log(`理由（逆序）：${result.orders.backward.raw?.reason || '—'}`)
    const saved = await save('compare', { fileA: fileA, fileB: fileB, aName, bName, model, title, result })
    console.log(`\n已保存：${saved}`)
    return
  }
  console.log('用法：list-cases | score <file> | compare <A.md> <B.md>')
}

main().catch((error) => {
  console.error('[quality-lab] 失败：' + (error?.message || error))
  process.exitCode = 1
})
