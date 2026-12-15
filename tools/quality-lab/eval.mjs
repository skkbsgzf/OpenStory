#!/usr/bin/env node
/**
 * quality-lab 批量评测（OS-310）：对指定（或全部）固定案例跑「默认工作流真跑 → 强模型裁判打分」，
 * 汇总成一份 eval-<tag>.json 供 `gate.mjs` 做回归门。
 *
 * 用法：node tools/quality-lab/eval.mjs [--tag cand] [--cases jia-yan,lao-wu] [--model minimax-m4] [--effort low]
 * 说明：
 *   · 每个案例真跑约 10–15 分钟（默认工作流 S4.8 主编＋S5 写手改稿＋主编回批），全量 8 例请留足时间；
 *   · 真跑复用了 `run-case.mjs`（隔离临时库/端口，不碰本机库），裁判实时打分落 `tmp/quality-lab/`；
 *   · 只在研发/验收用，不跑进 `npm test`。
 */
import { readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scoreText, aggregateScores, DEFAULT_JUDGE_MODEL, DEFAULT_JUDGE_EFFORT } from './judge.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

function arg(name, fallback = '') {
  const index = process.argv.indexOf('--' + name)
  return index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith('--') ? process.argv[index + 1] : fallback
}

function runNode(script, args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(HERE, script), ...args], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => { out += chunk; process.stdout.write(chunk) })
    child.stderr.on('data', (chunk) => { err += chunk; process.stderr.write(chunk) })
    child.on('error', rejectRun)
    child.on('exit', (code) => {
      if (code === 0) resolveRun({ out, err })
      else rejectRun(new Error(`${script} ${args.join(' ')} 退出码 ${code}：${String(err || out).slice(-500)}`))
    })
  })
}

async function latestRunDir(caseId, tag) {
  const runsDir = join(REPO, 'tmp', 'quality-lab', 'runs')
  const names = (await readdir(runsDir).catch(() => [])).filter((name) => name.endsWith(`-${caseId}${tag ? '-' + tag : ''}`))
  if (!names.length) throw new Error('找不到真跑目录：' + caseId + (tag ? ' tag=' + tag : ''))
  names.sort()
  return join(runsDir, names[names.length - 1])
}

async function main() {
  const tag = arg('tag', 'cand')
  const casesArg = arg('cases', '')
  const model = arg('model', DEFAULT_JUDGE_MODEL)
  const reasoningEffort = arg('effort', DEFAULT_JUDGE_EFFORT)
  const all = (await readdir(join(HERE, 'cases'))).filter((name) => name.endsWith('.json')).map((name) => name.replace(/\.json$/u, '')).sort()
  const ids = casesArg ? casesArg.split(',').map((item) => item.trim()).filter(Boolean) : all
  console.log('[quality-lab eval] tag =', tag, '| cases =', ids.join(', '), '| judge =', model, 'effort=' + reasoningEffort)

  const summary = { tag, model, reasoningEffort, generatedAt: new Date().toISOString(), cases: {} }
  for (const id of ids) {
    const caseData = JSON.parse(await readFile(join(HERE, 'cases', id + '.json'), 'utf-8'))
    console.log(`\n[quality-lab eval] === ${id} ${caseData.title} ===`)
    await runNode('run-case.mjs', [id, '--tag', tag])
    const runDir = await latestRunDir(id, tag)
    const bodyDir = join(runDir, 'lib', '正文')
    const files = (await readdir(bodyDir).catch(() => [])).filter((name) => name.endsWith('.md') && !name.includes('透明交付'))
    if (!files.length) throw new Error('真跑目录里没有正文：' + runDir)
    const file = join(bodyDir, files[0])
    const text = (await readFile(file, 'utf-8')).trim()
    console.log(`[quality-lab eval] ${id} 正文 ${text.length} 字，裁判 ${model} 打分…`)
    const result = await scoreText({ text, title: caseData.title, model, reasoningEffort })
    const agg = aggregateScores(result)
    const flags = Object.entries(result?.flags || {}).filter(([, value]) => value).map(([key]) => key)
    summary.cases[id] = { title: caseData.title, runDir, file, chars: text.length, average: agg.average, overall: agg.overall, flags, scores: result?.scores || {}, rationale: result?.rationale || '' }
    console.log(`[quality-lab eval] ${id}：均分 ${agg.average} / overall ${agg.overall}｜旗标 ${flags.join('、') || '无'}`)
  }
  const out = join(REPO, 'tmp', 'quality-lab', `eval-${tag}.json`)
  const { writeFile, mkdir } = await import('node:fs/promises')
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(summary, null, 2) + '\n', 'utf-8')
  console.log('\n[quality-lab eval] 汇总已保存：' + out)
  if (!existsSync(out)) throw new Error('汇总写出失败')
}

main().catch((error) => {
  console.error('[quality-lab eval] 失败：' + (error?.message || error))
  process.exitCode = 1
})
