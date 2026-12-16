#!/usr/bin/env node
/**
 * quality-lab 批量评测（OS-310；OS-314 改为独立套件驱动）：对指定（或全部）固定案例跑
 * 「默认工作流真跑 → 套件内启用的检测项评分」，汇总成一份 eval-<tag>.json 供 `gate.mjs` 做回归门。
 *
 * 用法：node tools/quality-lab/eval.mjs --model <裁判模型> [--tag cand] [--cases jia-yan,lao-wu]
 *        [--effort low] [--provider <profile>] [--checks dimensions,ai-pattern] [--suite <套件配置>]
 * 说明：
 *   · 裁判模型不写死：由 --model、QUALITY_JUDGE_MODEL 或套件/检测项配置显式给出；缺失直接报错。
 *   · 检测项各自独立：默认跑套件里 enabled 的 single 检测项；`--checks` 可只跑其中几项
 *     （例如只跑确定性 `ai-pattern`，不需要 provider/模型）。
 *   · 每个案例真跑约 10–15 分钟（默认工作流 S4.8 主编＋S5 写手改稿＋主编回批），全量 8 例请留足时间；
 *   · 真跑复用 `run-case.mjs`（隔离临时库/端口，不碰本机库），结果落 `tmp/quality-lab/`；
 *   · 只在研发/验收用，不跑进 `npm test`。
 */
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSuiteConfig, selectChecks, previewProviders, runChecks } from './suite.mjs'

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
  const overrides = { model: arg('model', ''), effort: arg('effort', ''), provider: arg('provider', '') }
  const { path: suitePath, config: suite } = loadSuiteConfig({ configPath: arg('suite', '') })
  const checks = selectChecks(suite, { checks: arg('checks', ''), skip: arg('skip-checks', ''), mode: 'single' })
  const all = (await readdir(join(HERE, 'cases'))).filter((name) => name.endsWith('.json')).map((name) => name.replace(/\.json$/u, '')).sort()
  const ids = casesArg ? casesArg.split(',').map((item) => item.trim()).filter(Boolean) : all
  const providers = previewProviders({ suite, checks, overrides, env: process.env })
  const providerInfos = Object.entries(providers)
  const firstProvider = providerInfos.length ? providerInfos[0][1] : null
  console.log('[quality-lab eval] suite =', suite.id, '| tag =', tag, '| cases =', ids.join(', '), '| checks =', checks.map((check) => check.id).join(', '))
  if (providerInfos.length) {
    for (const [checkId, info] of providerInfos) {
      console.log(`[quality-lab eval] 检测项 ${checkId} 的裁判 provider=${info.id} (${info.type}) model=${info.model}${info.reasoningEffort ? ' effort=' + info.reasoningEffort : ''}`)
    }
  } else {
    console.log('[quality-lab eval] 所选检测项都是确定性读数（不需要 provider/模型）')
  }

  const summary = {
    tag,
    suite: { id: suite.id, name: suite.name, spec: suite.spec, path: suitePath },
    model: firstProvider?.model || null,
    reasoningEffort: firstProvider?.reasoningEffort || '',
    provider: firstProvider?.id || null,
    checks: checks.map((check) => check.id),
    generatedAt: new Date().toISOString(),
    cases: {}
  }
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
    console.log(`[quality-lab eval] ${id} 正文 ${text.length} 字，检测项 ${checks.map((check) => check.id).join('、')} 打分…`)
    const checkResults = await runChecks({ suite, checks, input: { text, title: caseData.title, context: '' }, overrides, env: process.env })
    const caseSummary = { title: caseData.title, runDir, file, chars: text.length, checks: checkResults }
    const dimensionsResult = checkResults.dimensions && checkResults.dimensions.kind === 'llm-rubric' ? checkResults.dimensions : null
    if (dimensionsResult) {
      caseSummary.average = dimensionsResult.aggregate?.average
      caseSummary.overall = dimensionsResult.aggregate?.overall
      caseSummary.flags = Object.entries(dimensionsResult.flags || {}).filter(([, value]) => value).map(([key]) => key)
      caseSummary.scores = dimensionsResult.scores || {}
      caseSummary.rationale = dimensionsResult.rationale || ''
      console.log(`[quality-lab eval] ${id}：均分 ${caseSummary.average} / overall ${caseSummary.overall}｜旗标 ${caseSummary.flags.join('、') || '无'}`)
    }
    for (const result of Object.values(checkResults)) {
      if (result.checkId === 'dimensions') continue
      if (result.kind === 'deterministic') {
        console.log(`[quality-lab eval] ${id}：检测项 ${result.checkId} 旗标 ${(result.flags || []).join('、') || '无'}｜${(result.observations || [])[0] || ''}`)
      } else {
        console.log(`[quality-lab eval] ${id}：检测项 ${result.checkId} 完成`)
      }
    }
    summary.cases[id] = caseSummary
  }
  const out = join(REPO, 'tmp', 'quality-lab', `eval-${tag}.json`)
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(summary, null, 2) + '\n', 'utf-8')
  console.log('\n[quality-lab eval] 汇总已保存：' + out)
  if (!existsSync(out)) throw new Error('汇总写出失败')
}

main().catch((error) => {
  console.error('[quality-lab eval] 失败：' + (error?.message || error))
  process.exitCode = 1
})
