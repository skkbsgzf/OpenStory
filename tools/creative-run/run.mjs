/**
 * 真跑：默认创作工作流（craft-default 逐字，14 段）在隔离临时库跑一篇短篇。
 * 产出目录 tmp/creative-runs/<case>-<tag>-<stamp>/（临时工作区，可清理）；归档交付件另存 output/。
 *
 * 目标（对作者 2026-12-18 口径的落地验证，不设阈值只看事实）：
 *   · 真的全程独立跑完（S0→S6 十四段），记录每段耗时与总耗时；
 *   · 人格分析（S4.8 第 1 发前置）真的调了人格工具（transparency.persona.calls ≥ 1、analysis 非空）；
 *   · 知识库桥（主编 recall_knowledge/read_knowledge → 主编单 knowledge）；
 *   · 写手每节走需求模板/切片（transparency.writer.sections 的 checks、delegation 不含字数）；
 *   · 透明包与 process 落盘；
 *   · 不设阈值：S5 只改 sections=3（短篇档位），请求体不带 wordsMin/wordsMax。
 *
 * 隔离：临时 LOCALAPPDATA（拷本机 provider-config.json）＋临时库＋port 0；
 * 不碰 8807、不碰作者真库与真实院子。
 *
 * 用法：node tools/creative-run/run.mjs [--prompt k3-sword] [--tag osNNN] [--sections 2] [--params '{...}'] [--ideation '{...}'] [--deadline 2400000]
 */
import { mkdir, writeFile, readFile, readdir, copyFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDaemon } from '../../src/host/daemon.mjs'
import { DEFAULT_WORKFLOW } from '../../src/modules/craft/defaultWorkflow.mjs'
import { previewKnowledgeLibrary, registerKnowledgeLibrary } from '../../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')
const outArg = (name, fallback = '') => {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback
}
const PROMPTS = {
  'k1-dumb': {
    bookId: 'creative-k1-dumb',
    title: '填空① 哑巴·灵草·坠崖·第一句话',
    idea: '你是个哑巴，被叫上山去摘灵草，失足坠崖时忽然觉得自己能说话了——你喊出的第一句话是：____',
    cast: []
  },
  'k2-power': {
    bookId: 'creative-k2-power',
    title: '填空② 末世·巨屏·任选异能·无任何限制',
    idea: '末世，天上落下一块巨屏：每个人可以任选一种异能，没有任何限制。你选：____',
    cast: []
  },
  'k3-sword': {
    bookId: 'creative-k3-sword',
    title: '填空③ 外门弟子·最强对手·剑碎·你____',
    idea: '你是外门弟子，台上对上宗门最强的对手。他说「我从不向弱者出手」，话音刚落，他的剑碎成了一地。你：____',
    cast: []
  },
  'k4-loop': {
    bookId: 'creative-k4-loop',
    title: '填空④ 无限流·好友死·通关可复活·系统不出现·你____',
    idea: '无限流，你的好友死在这个副本里，系统说通关就能复活他。你杀完了 BOSS，系统再也没有出现。你：____',
    cast: []
  }
}
const promptId = outArg('prompt', 'k1-dumb')
const P = PROMPTS[promptId]
if (!P) throw new Error('未知 prompt：' + promptId)
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
const tag = outArg('tag', '')
const paramsArg = outArg('params', '')
const PARAMS = paramsArg ? JSON.parse(paramsArg) : undefined
// OS-329：交互式分岔（作者选定的灵感＋亲手补的细节）——由 --ideation JSON 传入。
const ideationArg = outArg('ideation', '')
const IDEATION = ideationArg ? JSON.parse(ideationArg) : null
const outDir = join(REPO, 'tmp', 'creative-runs', promptId + (tag ? '-' + tag : '') + '-' + stamp)
await mkdir(outDir, { recursive: true })
console.log('[creative] outDir =', outDir)

const sections = Number(outArg('sections', '2')) || 2
const deadlineMs = Number(outArg('deadline', '2400000')) || 2400000

const CASE = {
  bookId: P.bookId,
  title: P.title,
  idea: P.idea,
  styleId: 'style-wangbuliao-baiyue',
  cast: P.cast,
  literary: {
    brief: '命题创意练习：以命题为起点，写出人、处境与一个看得见的选择；不要套模板，不要解释设定。',
    pacing: '陈述为主，关键处留白与深入由主编按题分配。',
    devices: []
  }
}

const REAL_PROVIDER = join(process.env.LOCALAPPDATA || '', 'OpenStory', 'provider-config.json')
if (!existsSync(REAL_PROVIDER)) throw new Error('本机没有 provider-config.json：' + REAL_PROVIDER)
const lp = join(outDir, 'lp')
await mkdir(join(lp, 'OpenStory'), { recursive: true })
await copyFile(REAL_PROVIDER, join(lp, 'OpenStory', 'provider-config.json'))
// OS-330：全篇一致性校对是机械活，点名同一 key 下的非思考快模型；未配置时编排器退回配置模型。
const env = { ...process.env, LOCALAPPDATA: lp, APPDATA: lp, OPENSTORY_CHECK_MODEL: 'deepseek-chat' }

const root = join(outDir, 'lib')
await mkdir(join(root, '正文'), { recursive: true })
await mkdir(join(root, '.openstory'), { recursive: true })
const now = new Date().toISOString()
await writeFile(join(root, '.openstory', 'project.json'), JSON.stringify({
  spec: 'openstory-project@4', schemaVersion: 4, projectId: 'proj_ss320', name: '短篇测试库', kind: 'novel',
  createdAt: now, updatedAt: now,
  carriers: { primary: 'openstory.carrier.novel', enabled: ['openstory.carrier.novel'], revision: 1 }
}, null, 2), 'utf-8')
await writeFile(join(root, '.openstory', 'ui-state.json'), '{}', 'utf-8')
const preferencesPath = join(outDir, 'libraries.json')
await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '短篇测试库' }] }), 'utf-8')

const packRoot = join(REPO, 'knowledge-packs', 'official-starter')
const preview = await previewKnowledgeLibrary({ root: packRoot }, env)
if (!preview.ok) throw new Error('知识库预览失败：' + JSON.stringify(preview))
const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true, source: 'seed' }, env)
if (!registered.ok) throw new Error('知识库登记失败：' + JSON.stringify(registered))
console.log('[creative] 已登记知识库 official-starter（docs=' + preview.preview.documentCount + '）')

// 默认工作流（14 段、无字数/小节阈值）＋短篇档位：S5 只改 sections=3（其余逐字）
const base = DEFAULT_WORKFLOW
const defId = 'creative-' + promptId
const DEFINITION = {
  spec: base.spec,
  version: base.version,
  id: defId,
  name: '创意填空 · ' + CASE.title + '（OS-326）',
  description: '默认工作流逐字（14 段）创意填空；S5 分 ' + sections + ' 节；默认参数面板',
  builtin: false,
  onError: 'stop',
  thresholds: {
    maxAttempts: 2,
    maxRounds: 1,
    deadlineMs,
    tokenBudget: 480000
  },
  stages: base.stages.map((stage) => stage.id === 'S5' ? { ...stage, sections } : stage)
}

const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
const baseUrl = `http://127.0.0.1:${daemon.port}`
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })
  let payload = null
  try { payload = await res.json() } catch { payload = null }
  return { status: res.status, payload }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const chapterFiles = async () => (await readdir(join(root, '正文')).catch(() => []))
  .filter((name) => name.endsWith('.md') && !name.startsWith('.') && !name.includes('.透明交付'))

const result = { promptId, tag, params: PARAMS || null, ideation: IDEATION || null, case: CASE, styleId: CASE.styleId, sections, definitionId: defId, startedAt: new Date().toISOString() }
try {
  const saved = await api('/api/workflow/definitions', { method: 'POST', body: { root, id: defId, definition: DEFINITION } })
  if (saved.status !== 200 || !saved.payload?.ok) throw new Error('定义保存失败：' + JSON.stringify(saved.payload))

  const before = new Set(await chapterFiles())
  const started = await api('/api/workflow/start', {
    method: 'POST',
    body: {
      root,
      bookId: CASE.bookId,
      idea: CASE.idea,
      characters: CASE.cast,
      genre: '短篇',
      style: CASE.styleId,
      literary: CASE.literary,
      workflowId: defId,
      ...(PARAMS ? { params: PARAMS } : {}),
      ...(IDEATION ? { ideation: IDEATION } : {}),
      maxAttempts: 2,
      maxRounds: 1,
      deadlineMs,
      tokenBudget: 480000
    }
  })
  console.log('[creative] 起跑', started.status, JSON.stringify(started.payload).slice(0, 240))
  if (started.status !== 200 || !started.payload?.ok) throw new Error('workflow start 失败：' + JSON.stringify(started.payload))

  const deadline = Date.now() + deadlineMs + 180000
  let final = null
  let lastProgress = 0
  while (Date.now() < deadline) {
    await sleep(5000)
    const got = await api('/api/workflow?root=' + encodeURIComponent(root) + '&bookId=' + encodeURIComponent(CASE.bookId))
    const rec = got.payload?.record
    if (!rec) continue
    if (Date.now() - lastProgress > 30000) {
      lastProgress = Date.now()
      const done = (rec.stages || []).filter((s) => s.status === 'passed').map((s) => s.id).join(',')
      console.log('[creative] 进度', new Date().toISOString().slice(11, 19), rec.status, 'stages:', done || '(none)', 'events:', (rec.events || []).length)
    }
    if (rec.status && rec.status !== 'running') { final = rec; break }
  }
  if (!final) throw new Error('工作流超时未结束')
  console.log('[creative] 结束 status=' + final.status)

  const after = await chapterFiles()
  const created = after.filter((name) => !before.has(name))
  const file = created[0] || after.sort().at(-1) || ''
  const text = file ? (await readFile(join(root, '正文', file), 'utf-8')).trim() : ''
  const transparencyFile = (await readdir(join(root, '正文')).catch(() => [])).find((n) => n.includes('.透明交付.md')) || ''
  const transparency = transparencyFile ? await readFile(join(root, '正文', transparencyFile), 'utf-8') : ''
  const studyDir = join(root, '.openstory', 'persona', 'xiaoman', 'study')
  const studyFiles = existsSync(studyDir) ? (await readdir(studyDir)).filter((n) => n.endsWith('.md')) : []
  const studyDocs = []
  for (const name of studyFiles) studyDocs.push({ name, text: await readFile(join(studyDir, name), 'utf-8') })

  // 每段耗时：按段行 at 时间差（首段从 startedAt 起算）
  const stages = (final.stages || []).map((s) => ({ id: s.id, status: s.status, attempts: s.attempts, at: s.at, review: s.review || null, notes: s.notes || [] }))
  const t0 = Date.parse(result.startedAt)
  const timings = []
  let prev = t0
  for (const s of stages) {
    const at = Date.parse(s.at || '')
    if (Number.isFinite(at)) { timings.push({ id: s.id, status: s.status, ms: at - prev, sec: Math.round((at - prev) / 100) / 10 }); prev = at }
  }
  const finishedAt = final.updatedAt || ''
  const durationMs = finishedAt ? Date.parse(finishedAt) - t0 : null

  const s48 = final.stages?.find((s) => s.id === 'S4.8')?.output?.rhythm || null
  const tp = final.transparency || {}
  result.run = {
    file,
    text,
    textChars: text.length,
    transparencyFile,
    transparency,
    stageTimings: timings,
    durationMs,
    durationMin: durationMs ? +(durationMs / 60000).toFixed(1) : null,
    status: final.status,
    summary: final.summary || null,
    stages,
    process: final.process || null,
    rhythm: s48,
    transparencySummary: {
      persona: { calls: (tp.persona?.calls || []).length, analysis: tp.persona?.analysis || null, available: tp.persona?.available },
      knowledge: { calls: (tp.knowledge?.calls || []).length, notes: (tp.knowledge?.notes || []).length },
      studyNotes: (tp.studyNotes || []).map((n) => n.title),
      editor: tp.editor ? { stages: (tp.editor.stageTraces || []).length, turns: tp.editor.turns, toolCalls: tp.editor.toolCalls } : null,
      writer: tp.writer ? { sections: (tp.writer.sections || []).length, totalTurns: tp.writer.totalTurns, toolCalls: tp.writer.totalToolCalls } : null,
      agents: tp.agents ? tp.agents.blueprint || null : null
    },
    events: (final.events || []).slice(-50)
  }
  await writeFile(join(outDir, 'result.json'), JSON.stringify(result, null, 2), 'utf-8')
  console.log('[creative] 产出', file, '字符数 ' + text.length, '透明包', transparencyFile || '（无）', 'study 笔记', studyFiles.length)
  console.log('[creative] 总耗时(分)', result.run.durationMin, '状态', final.status)
  console.log('[creative] 段耗时', timings.map((t) => t.id + ':' + t.sec + 's').join(' '))
  console.log('[creative] 人格调用', result.run.transparencySummary.persona.calls, 'analysis?', Boolean(result.run.transparencySummary.persona.analysis))
  console.log('[creative] 知识库调用', result.run.transparencySummary.knowledge.calls, 'notes', result.run.transparencySummary.knowledge.notes)
  console.log('[creative] 写手节', JSON.stringify(result.run.transparencySummary.writer))
  console.log('[creative] 写出', join(outDir, 'result.json'))
} catch (error) {
  console.error('[creative] FAILED:', error?.stack || error)
  result.error = String(error?.stack || error)
  await writeFile(join(outDir, 'result.json'), JSON.stringify(result, null, 2), 'utf-8')
  process.exitCode = 1
} finally {
  await daemon.close()
}
