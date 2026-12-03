/**
 * OS-274：剧情标准线——五硬伤近邻夹具、五区间最差窗口、带宽常量、无数据不判绿、
 * 端点 metrics、界面无总分与双闸。纪律：纯函数直接喂图；端点用临时库＋临时 LOCALAPPDATA。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  buildFactGraph,
  auditHypothesisBalance,
  auditInevitableRoots,
  detectCausalCycles
} from '../src/modules/deduce/engine/factGraph.mjs'
import {
  computePlotMetrics,
  plotBandOf,
  auditIsolatedEvents,
  auditClockViolations,
  PLOT_BAND_TABLE,
  PLOT_HARD_DEFECTS,
  PLOT_INTERVALS,
  PLOT_INSUFFICIENT_TEXT,
  PLOT_STANDARD_VERSION
} from '../src/modules/deduce/engine/plotStandardLine.mjs'
import {
  ANALYSIS_MODULES,
  modulesFor,
  moduleById,
  runModule,
  __setFactGraphProvider
} from '../public/analysisModules.mjs'
import { createAnalysisViews } from '../public/views/analysisViews.mjs'
import { validateResponse } from '../src/api/contracts.mjs'
import { MCP_TOOL_NAMES } from '../src/host/mcp.mjs'

const fixture = async (name) => JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf-8'))
const graphOf = (doc) => buildFactGraph({ entries: doc.entries, session: doc.session })
const metricsOf = async (name) => computePlotMetrics(graphOf(await fixture(name)))
const hitsOf = (metrics) => metrics.hardDefects.filter((item) => item.hit).map((item) => item.id)

/** 近邻对照：只数「新增条目 / 改动事件 / 改动时钟」三类顶层变更，每份坏图必须恰好一处。 */
function changeSummary(clean, bad) {
  const cleanEntries = new Map(clean.entries.map((entry) => [entry.id, entry]))
  const badEntries = new Map(bad.entries.map((entry) => [entry.id, entry]))
  let addedEntries = 0
  let changedEvents = 0
  for (const [id, entry] of badEntries) {
    const before = cleanEntries.get(id)
    if (!before) { addedEntries += 1; continue }
    const eventsBefore = new Map((before.events ?? []).map((event) => [event.id, JSON.stringify(event)]))
    for (const event of entry.events ?? []) {
      if (eventsBefore.get(event.id) !== JSON.stringify(event)) changedEvents += 1
    }
  }
  let changedFronts = 0
  const frontsBefore = new Map((clean.session?.fronts ?? []).map((front) => [front.id, JSON.stringify(front)]))
  for (const front of bad.session?.fronts ?? []) {
    if (frontsBefore.get(front.id) !== JSON.stringify(front)) changedFronts += 1
  }
  return { addedEntries, changedEvents, changedFronts }
}

/* ---------- ① 五硬伤各有一个必报夹具；完好图零硬伤 ---------- */

test('OS-274 ① 五份只改一处的坏图各命中一个硬伤，完好图零命中', async () => {
  const clean = await fixture('os274-clean')
  assert.deepEqual(hitsOf(computePlotMetrics(graphOf(clean))), [], 'TEST-001 投影基线零硬伤')
  const cases = [
    ['os274-defect-reveal-without-seed', 'revealWithoutSeed'],
    ['os274-defect-inevitable-without-root', 'inevitableWithoutRoot'],
    ['os274-defect-causal-cycle', 'causalCycle'],
    ['os274-defect-isolated-event', 'isolatedEvent'],
    ['os274-defect-clock-violation', 'clockViolation']
  ]
  for (const [name, expected] of cases) {
    const bad = await fixture(name)
    const summary = changeSummary(clean, bad)
    assert.equal(summary.addedEntries + summary.changedEvents + summary.changedFronts, 1, `${name} 必须只改一处：${JSON.stringify(summary)}`)
    const metrics = computePlotMetrics(graphOf(bad))
    assert.deepEqual(hitsOf(metrics), [expected], `${name} 必须恰好命中 ${expected}`)
  }
})

/* ---------- ② 复用不重写 ---------- */

test('OS-274 ② 三既有审计函数原样复用，新判定不重写环/根', async () => {
  const source = await readFile(new URL('../src/modules/deduce/engine/plotStandardLine.mjs', import.meta.url), 'utf-8')
  for (const name of ['auditHypothesisBalance', 'auditInevitableRoots', 'detectCausalCycles']) {
    assert.match(source, new RegExp(`import \\{[^}]*${name}`, 'u'), `${name} 必须直接 import 复用`)
  }
  assert.doesNotMatch(source, /const GRAY|WHITE = 0|canReachRoot/u, '不许有第二份环检测或必然根实现')
  assert.deepEqual(PLOT_HARD_DEFECTS.map((item) => item.source), [
    'auditHypothesisBalance', 'auditInevitableRoots', 'detectCausalCycles', 'auditIsolatedEvents', 'auditClockViolations'
  ])

  for (const name of [
    'os274-clean', 'os274-defect-reveal-without-seed', 'os274-defect-inevitable-without-root',
    'os274-defect-causal-cycle', 'os274-defect-isolated-event', 'os274-defect-clock-violation'
  ]) {
    const graph = graphOf(await fixture(name))
    const direct = {
      revealWithoutSeed: auditHypothesisBalance(graph).issues.filter((issue) => issue.code === 'REVEAL_WITHOUT_HYPOTHESIS').length,
      inevitableWithoutRoot: auditInevitableRoots(graph).issues.length,
      causalCycle: detectCausalCycles(graph).cycles.length,
      isolatedEvent: auditIsolatedEvents(graph).issues.length,
      clockViolation: auditClockViolations(graph).issues.length
    }
    const metrics = computePlotMetrics(graph)
    for (const defect of metrics.hardDefects) {
      assert.equal(defect.count, direct[defect.id], `${name}/${defect.id} 指标计数必须等于直接调用结论`)
    }
  }
})

/* ---------- ③ 无数据不判绿 ---------- */

test('OS-274 ③ 水浒样本 0 causes：五区间全报数据不足，UI 与 metrics 双面一致', async () => {
  const sample = JSON.parse(await readFile(new URL('../samples/水浒传/故事源/shuihu.json', import.meta.url), 'utf-8'))
  const graph = buildFactGraph({ entries: sample.entries })
  const metrics = computePlotMetrics(graph)
  assert.equal(metrics.dataStatus.causes, false)
  assert.equal(metrics.dataStatus.hypothesis, false)
  for (const interval of metrics.intervals) {
    assert.equal(interval.band, 'insufficient', `${interval.id} 不许默认绿`)
    assert.equal(interval.value, null)
    assert.equal(interval.reason, PLOT_INSUFFICIENT_TEXT)
  }
  assert.equal(metrics.hardDefects.some((item) => item.hit), false, '无数据不进硬伤统计')
  assert.ok(metrics.hardDefects.every((item) => item.skipped && item.count === 0))

  const mod = moduleById('plot-standard-check')
  const result = await runModule('plot-standard-check', { graph: { ...graph, metrics } })
  assert.equal(result.empty, false)
  const html = mod.render(result)
  assert.match(html, /数据不足（先回写事实或手连因果边）/u)
  assert.doesNotMatch(html, />红</u, '水浒样本不出现红色区间')
})

/* ---------- ④ 五区间报最差窗口；带宽常量可单测 ---------- */

test('OS-274 ④ 五区间按常量表分档，绿/黄/红边界各测一档', () => {
  assert.equal(Object.keys(PLOT_BAND_TABLE).length, 5)
  const cases = [
    ['deadNodeRate', 5, 'green'], ['deadNodeRate', 5.1, 'yellow'],
    ['deadNodeRate', 15, 'yellow'], ['deadNodeRate', 15.1, 'red'],
    ['uncollectedRate', 15, 'green'], ['uncollectedRate', 15.1, 'yellow'], ['uncollectedRate', 30.1, 'red'],
    ['coincidenceResolveRate', 20, 'green'], ['coincidenceResolveRate', 20.1, 'yellow'], ['coincidenceResolveRate', 35.1, 'red'],
    ['concurrentThreads', 6, 'green'], ['concurrentThreads', 7, 'yellow'], ['concurrentThreads', 10, 'red'],
    ['reuseRate', 25, 'green'], ['reuseRate', 10, 'yellow'], ['reuseRate', 9.9, 'red']
  ]
  for (const [id, value, band] of cases) {
    assert.equal(plotBandOf(id, value), band, `${id}=${value} 应为 ${band}`)
  }
  assert.equal(plotBandOf('reuseRate', 25.01), 'green')
  assert.equal(PLOT_INTERVALS.length, 5)
})

test('OS-274 ④ 多窗口夹具报最差窗口，不是全书均分', async () => {
  const metrics = await metricsOf('os274-multi-window')
  const interval = metrics.intervals.find((item) => item.id === 'deadNodeRate')
  assert.equal(interval.worstWindow.key, 'ch:1')
  assert.equal(interval.value, interval.worstWindow.value)
  assert.deepEqual(interval.windows[0].key, interval.worstWindow.key, '最差窗口置顶')
  const counted = interval.windows.filter((window) => window.value !== null)
  const dead = counted.reduce((sum, window) => sum + window.dead, 0)
  const total = counted.reduce((sum, window) => sum + window.total, 0)
  const average = Math.round((dead / total) * 1000) / 10
  assert.notEqual(interval.value, average, '不许报全书均分')
})

/* ---------- ⑤ 界面无总分、跳转目标存在性 ---------- */

test('OS-274 ⑤ 剧情体检卡无总分/等级/评分字样，区间行可跳且目标不存在即禁用', async () => {
  const metrics = await metricsOf('os274-clean')
  const mod = moduleById('plot-standard-check')
  const result = await runModule('plot-standard-check', { graph: { metrics } })
  const html = mod.render(result, { jumpTargets: { ledger: true, causal: true } })
  assert.doesNotMatch(html, /总分|等级|评分|得分/u)
  assert.match(html, /五硬伤（只判结构性坏）/u)
  assert.match(html, /五区间（最差窗口置顶）/u)
  assert.match(html, /四象限（落点读数）/u)
  assert.match(html, /data-action="plot-standard-jump"/u)
  assert.match(html, /data-target="ledger"/u)
  assert.match(html, /data-target="causal"/u)

  const disabled = mod.render(result, { jumpTargets: { ledger: false, causal: false } })
  assert.match(disabled, /disabled aria-disabled="true"/u)
  assert.match(disabled, /跳转目标不可用：伏笔负债表未启用/u)
  assert.match(disabled, /跳转目标不可用：因果图目标不存在/u)
})

test('OS-274 ⑤ 作品级卡继承 analyzeEnabled 与模块级启停双闸', async () => {
  assert.equal(moduleById('plot-standard-check').scope, 'work')
  assert.equal(modulesFor('work').some((mod) => mod.id === 'plot-standard-check'), true)
  assert.equal(ANALYSIS_MODULES.some((mod) => mod.id === 'plot-standard-check'), true)
  const state = {
    current: { path: '' },
    analyze: {
      pickerOpen: false, dismissed: {}, activePara: -1, expandOthers: false, modOpen: {},
      result: null, busy: false, fact: null, factTab: 'emotion',
      work: { 'plot-standard-check': { result: { empty: false, notice: '', metrics: await metricsOf('os274-clean') } } }
    }
  }
  const esc = (value) => String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;')
  const enabledMods = [moduleById('plot-standard-check')]
  const makeViews = ({ enabled, moduleCard }) => createAnalysisViews({
    state, esc, hiddenModules: () => new Set(), chapterNoFromFile: () => 1,
    analyzeEnabled: () => enabled,
    analyzeModulesFor: (scope) => (scope === 'work' ? enabledMods : []),
    analyzeModuleById: (id) => enabledMods.find((mod) => mod.id === id) ?? null,
    chartsModule: () => null, analysisModules: () => ({}), moduleCard
  })
  const on = makeViews({ enabled: ['plot-standard-check'], moduleCard: () => null }).analyzePanelHtml()
  assert.match(on, /剧情体检/u)
  const off = makeViews({ enabled: [], moduleCard: () => null }).analyzePanelHtml()
  assert.doesNotMatch(off, /剧情体检/u)
  const degraded = makeViews({
    enabled: ['plot-standard-check'],
    moduleCard: () => ({ status: 'degraded', missing: ['text.analyze'], requires: ['text.analyze'] })
  }).analyzePanelHtml()
  assert.doesNotMatch(degraded, /剧情体检/u, '模块级降级闸生效')
})

test('OS-274 ③ 端点 provider 带 metrics 时，卡直接读服务端读数不另算', async () => {
  const metrics = await metricsOf('os274-clean')
  __setFactGraphProvider(async () => ({
    graph: { version: 'fact-graph@1', nodes: [], edges: [] },
    validation: { ok: true }, metrics, bookId: 'test001'
  }))
  try {
    const result = await runModule('plot-standard-check', { layout: {} })
    assert.equal(result.empty, false)
    assert.equal(result.metrics.version, PLOT_STANDARD_VERSION)
  } finally {
    __setFactGraphProvider(null)
  }
})

/* ---------- ⑥ 端点 metrics + MCP 工具数不变 ---------- */

test('OS-274 ⑥ GET /api/fact/graph 填实 metrics，不改旧形状；MCP 仍 72 工具', async () => {
  const { withTempDaemon } = await import('./helpers/tempDaemon.mjs')
  await withTempDaemon(async (fx) => {
    const { status, payload } = await fx.json(`/api/fact/graph?root=${encodeURIComponent(fx.root)}&bookId=shuihu`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(validateResponse('factGraphGet', payload).ok, true, JSON.stringify(validateResponse('factGraphGet', payload).errors))
    // 旧消费方断言的字段一个不动。
    assert.equal(payload.bookId, 'shuihu')
    assert.equal(payload.graph.version, 'fact-graph@1')
    assert.ok(payload.graph.stats.nodeCount > 0)
    assert.equal(typeof payload.validation.ok, 'boolean')
    // OS-274：metrics 从 null 占位换成对象，水浒当前态如实报数据不足。
    assert.equal(typeof payload.metrics, 'object')
    assert.equal(payload.metrics.version, PLOT_STANDARD_VERSION)
    assert.equal(payload.metrics.dataStatus.causes, false)
    assert.equal(payload.metrics.intervals.every((interval) => interval.band === 'insufficient'), true)
    assert.equal(MCP_TOOL_NAMES.length, 72)
    assert.equal(MCP_TOOL_NAMES.includes('openstory_fact_graph'), true)
  }, {})
})

/* ---------- 纪律：确定性、零模型 ---------- */

test('OS-274 纪律：同一图两次计算逐字节一致，源码无模型/随机调用', async () => {
  const doc = await fixture('os274-clean')
  const graph = graphOf(doc)
  const once = computePlotMetrics(graph)
  const twice = computePlotMetrics(graph)
  assert.equal(JSON.stringify(once), JSON.stringify(twice))
  const source = await readFile(new URL('../src/modules/deduce/engine/plotStandardLine.mjs', import.meta.url), 'utf-8')
  assert.doesNotMatch(source, /\bllm\b|fetch\(|Math\.random|new Date\(/iu, '度量纯函数不许调用模型/网络/随机/时钟')
})
