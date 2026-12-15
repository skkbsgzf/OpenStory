#!/usr/bin/env node
/**
 * quality-lab 案例真跑（OS-309）：用**当前默认工作流**的 S4.8／S5 跑一个固定案例。
 *
 * 隔离方式与 tmp/os308-blueprint/run.mjs 一致：临时 LOCALAPPDATA（拷本机 provider-config.json）
 * ＋临时库＋随机端口，不碰 8807 与作者真库。种子是 case.json 里的 S3/S3.5/S4 产物，
 * S5 节数按 case.sections（2 节，对齐 6 拍素材），其余（S4.8 思考档/技能/split、S5 revise）取生产定义。
 *
 * 用法：node tools/quality-lab/run-case.mjs <caseId> [--tag name]
 * 产物：tmp/quality-lab/runs/<stamp>-<caseId>/result.json + lib/正文/*.透明交付.md
 */
import { mkdir, writeFile, readFile, readdir, copyFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDaemon } from '../../src/host/daemon.mjs'
import { DEFAULT_WORKFLOW } from '../../src/modules/craft/defaultWorkflow.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

function arg(name, fallback = '') {
  const index = process.argv.indexOf('--' + name)
  return index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith('--') ? process.argv[index + 1] : fallback
}

const caseId = process.argv[2]
if (!caseId || caseId.startsWith('--')) throw new Error('用法：node tools/quality-lab/run-case.mjs <caseId> [--tag name]')
const CASE = JSON.parse(await readFile(join(HERE, 'cases', caseId + '.json'), 'utf-8'))
const tag = arg('tag', '')
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
const outDir = join(REPO, 'tmp', 'quality-lab', 'runs', stamp + '-' + CASE.id + (tag ? '-' + tag : ''))
await mkdir(outDir, { recursive: true })
console.log('[qlab] case =', CASE.id, CASE.title)
console.log('[qlab] outDir =', outDir)

const pickStage = (id) => DEFAULT_WORKFLOW.stages.find((stage) => stage.id === id)
const s48 = pickStage('S4.8')
const s5base = pickStage('S5')
const sections = Math.max(1, Number(CASE.sections) || 2)
const DEFINITION = {
  spec: 'openstory.workflow-def@1',
  id: 'qlab-' + CASE.id,
  name: 'quality-lab · ' + CASE.title,
  description: '默认工作流 S4.8（主编）＋S5（写手，含 OS-309 改稿轮），节数按案例',
  onError: 'stop',
  thresholds: {
    wordsMin: CASE.thresholds?.wordsMin ?? 1600,
    wordsMax: CASE.thresholds?.wordsMax ?? 2000,
    sectionsMin: 1,
    sectionsMax: sections,
    formTarget: 0,
    craftTarget: 0,
    maxAttempts: 1,
    maxRounds: 1,
    deadlineMs: 2700000
  },
  stages: [s48, { ...s5base, sections }]
}

const seedStages = Object.entries(CASE.seed || {}).map(([id, output]) => ({
  id,
  status: 'passed',
  attempt: 0,
  score: { form: 0, craft: 0, total: 0, degraded: false, notes: [], scored: false },
  artifacts: [],
  at: new Date().toISOString(),
  output
}))

const realConfig = join(process.env.LOCALAPPDATA, 'OpenStory', 'provider-config.json')
if (!existsSync(realConfig)) throw new Error('本机没有 provider-config.json：' + realConfig)
const lp = join(outDir, 'lp')
await mkdir(join(lp, 'OpenStory'), { recursive: true })
await copyFile(realConfig, join(lp, 'OpenStory', 'provider-config.json'))
const env = { ...process.env, LOCALAPPDATA: lp }

const root = join(outDir, 'lib')
await mkdir(join(root, '正文'), { recursive: true })
const preferencesPath = join(outDir, 'libraries.json')
await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: 'qlab' }] }), 'utf-8')
const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
const base = `http://127.0.0.1:${daemon.port}`

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })
  let payload = null
  try { payload = await res.json() } catch { payload = null }
  return { status: res.status, payload }
}
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
const chapterFiles = async () => (await readdir(join(root, '正文')).catch(() => [])).filter((name) => name.endsWith('.md') && !name.includes('透明交付'))
const transparencyFiles = async () => (await readdir(join(root, '正文')).catch(() => [])).filter((name) => name.endsWith('.透明交付.md'))

const results = {
  case: { id: CASE.id, title: CASE.title, styleId: CASE.styleId, idea: CASE.idea, sections, literary: CASE.literary || null },
  model: JSON.parse(await readFile(realConfig, 'utf-8')).text?.model || ''
}
try {
  const saved = await api('/api/workflow/definitions', { method: 'POST', body: { root, id: DEFINITION.id, definition: DEFINITION } })
  if (saved.status !== 200 || !saved.payload?.ok) throw new Error('定义保存失败：' + JSON.stringify(saved.payload))
  const bookId = CASE.bookId
  const record = {
    spec: 'openstory.craft-workflow@1',
    bookId,
    runId: 'seed-' + bookId,
    input: { idea: CASE.idea, style: CASE.styleId, characters: CASE.cast || [], tropes: [] },
    stages: seedStages,
    status: 'partial',
    events: [],
    attempt: 0
  }
  await mkdir(join(root, '.openstory', 'workflow'), { recursive: true })
  await writeFile(join(root, '.openstory', 'workflow', bookId + '.json'), JSON.stringify(record, null, 2), 'utf-8')

  const before = new Set(await chapterFiles())
  const started = await api('/api/workflow/start', {
    method: 'POST',
    body: {
      root,
      bookId,
      idea: CASE.idea,
      style: CASE.styleId,
      literary: CASE.literary || null,
      workflowId: DEFINITION.id,
      resume: true,
      wordsMin: CASE.thresholds?.wordsMin ?? 1600,
      wordsMax: CASE.thresholds?.wordsMax ?? 2000,
      maxAttempts: 1,
      maxRounds: 1,
      deadlineMs: 2700000
    }
  })
  console.log('[qlab] start', started.status, JSON.stringify(started.payload).slice(0, 200))
  if (started.status !== 200 || !started.payload?.ok) throw new Error('workflow start 失败：' + JSON.stringify(started.payload))

  const deadline = Date.now() + 55 * 60 * 1000
  let final = null
  while (Date.now() < deadline) {
    await sleep(4000)
    const got = await api('/api/workflow?root=' + encodeURIComponent(root) + '&bookId=' + encodeURIComponent(bookId))
    const rec = got.payload?.record
    if (!rec) continue
    if (rec.status && rec.status !== 'running') { final = rec; break }
  }
  if (!final) throw new Error('工作流超时未结束')
  console.log('[qlab] 结束 status=' + final.status)

  const created = (await chapterFiles()).filter((name) => !before.has(name))
  const file = created[0] || (await chapterFiles()).sort().at(-1) || ''
  const text = file ? (await readFile(join(root, '正文', file), 'utf-8')).trim() : ''
  const s5Row = (final.stages || []).find((stage) => stage.id === 'S5')
  const s48Row = (final.stages || []).find((stage) => stage.id === 'S4.8')
  results.run = {
    file: file || '',
    transparencyFiles: await transparencyFiles(),
    text,
    rhythm: s48Row?.output?.rhythm || null,
    check: s5Row?.output?.check || null,
    metrics: s5Row?.output?.metrics || null,
    stageScore: s5Row?.score || null,
    process: final.process || null,
    events: (final.events || []).slice(-24),
    summary: final.summary || null,
    durationMs: null
  }
  console.log('[qlab] 产出', file, '字数 ' + text.length)
  console.log('[qlab] audit', final.process?.ok, 'feel', final.process?.director?.fields?.feel, 'art', JSON.stringify(final.process?.art?.revision || null))
} catch (error) {
  console.error('[qlab] FAILED:', error?.stack || error)
  await writeFile(join(outDir, 'error.txt'), String(error?.stack || error), 'utf-8')
  process.exitCode = 1
} finally {
  await writeFile(join(outDir, 'result.json'), JSON.stringify(results, null, 2), 'utf-8')
  await daemon.close()
  console.log('[qlab] 写出', join(outDir, 'result.json'))
}
