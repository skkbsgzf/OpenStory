/**
 * OS-271：结构 lint 四夹具＋复用自环、伏笔 fact 双向三态、负债表与「标记了结」写路径。
 *
 * 纪律（OS-169）：lint 纯函数测试直接喂图对象，不经 daemon；
 * 端点测试用临时库＋临时 LOCALAPPDATA，不连 8807、不碰作者真库。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildFactGraph,
  detectCausalCycles,
  lintFactGraph,
  lintDeadBranches,
  lintSinglePointDependencies,
  lintOverdueDangling,
  LINT_IN_DEGREE_LIMIT
} from '../src/modules/deduce/engine/factGraph.mjs'
import {
  ANALYSIS_MODULES,
  modulesFor,
  moduleById,
  runModule,
  __setFactGraphProvider
} from '../public/analysisModules.mjs'
import { createAnalysisViews } from '../public/views/analysisViews.mjs'
import { FACT_SCHEMA, stableEntryId } from '../src/modules/fact/fact/domain/index.mjs'

/* ---------- 夹具 ---------- */

function eventEntry(id, overrides = {}) {
  return { layer: 'plot', id, name: id, events: [{ id, title: id, ...overrides }] }
}

function hypothesisEntry(id, overrides = {}) {
  return {
    layer: 'plot', id, name: id, hypothesis: true, open: true,
    seededAt: 2, provenance: { chapters: [2] }, ...overrides
  }
}

function cycleGraph() {
  return buildFactGraph({
    entries: [
      eventEntry('a', { causes: ['b'] }),
      eventEntry('b', { causes: ['a'] })
    ]
  })
}

function deadBranchGraph() {
  return buildFactGraph({ entries: [eventEntry('isolated'), eventEntry('linked', { causes: [] }), eventEntry('root')] })
}

function singlePointGraph() {
  const leaves = Array.from({ length: 6 }, (_, index) => eventEntry(`leaf-${index}`))
  return buildFactGraph({ entries: [...leaves, eventEntry('hub', { causes: leaves.map((item) => item.id) })] })
}

function overdueGraph() {
  const entries = [hypothesisEntry('old-seed', { seededAt: 1, provenance: { chapters: [1] } })]
  for (let chapter = 2; chapter <= 8; chapter += 1) {
    entries.push(eventEntry(`beat-${chapter}`, { chapter }))
  }
  return buildFactGraph({ entries })
}

function cleanGraph() {
  return buildFactGraph({ entries: [eventEntry('a'), eventEntry('b', { causes: ['a'] })] })
}

function codesOf(result, code) {
  return result.issues.filter((issue) => issue.code === code)
}

/* ---------- ① 四项必报夹具＋全净图零误报 ---------- */

test('OS-271 ① lint 四项各有必报夹具：自环/死支线/单点依赖/悬空超龄', () => {
  assert.equal(codesOf(lintFactGraph(cycleGraph()), 'CAUSAL_CYCLE').length > 0, true)
  assert.equal(codesOf(lintFactGraph(deadBranchGraph()), 'DEAD_BRANCH').some((issue) => issue.nodeId === 'isolated'), true)
  const single = codesOf(lintFactGraph(singlePointGraph()), 'SINGLE_POINT_DEPENDENCY')
  assert.equal(single.length, 1)
  assert.equal(single[0].nodeId, 'hub')
  assert.equal(single[0].inDegree > LINT_IN_DEGREE_LIMIT, true)
  const overdue = codesOf(lintFactGraph(overdueGraph()), 'OVERDUE_DANGLING')
  assert.equal(overdue.length, 1)
  assert.equal(overdue[0].metric, 'chapter')
  assert.equal(overdue[0].age > overdue[0].threshold, true)
})

test('OS-271 ① 全净图零误报；阈值可配置，章锚点用章、无章用拍', () => {
  const clean = lintFactGraph(cleanGraph())
  assert.deepEqual(clean.issues, [])
  assert.equal(clean.ok, true)
  assert.deepEqual(clean.counts, { causalCycle: 0, deadBranch: 0, singlePointDependency: 0, overdueDangling: 0 })

  // 入度 6 默认报，阈值抬到 6 就不报（严格大于才起报）
  assert.equal(lintSinglePointDependencies(singlePointGraph(), { inDegreeLimit: 6 }).ok, true)
  // 无章锚点改按拍计
  const roundOnly = buildFactGraph({
    entries: [hypothesisEntry('round-seed', { seededAt: 1, provenance: {} }), ...Array.from({ length: 5 }, (_, i) => eventEntry(`r-${i}`, { round: i + 2 }))]
  })
  const byRound = codesOf(lintOverdueDangling(roundOnly, { maxRounds: 3 }), 'OVERDUE_DANGLING')
  assert.equal(byRound[0].metric, 'round')
  assert.equal(byRound[0].age > byRound[0].threshold, true)
})

/* ---------- ② 复用而非重写：同一图结论一致、源码只有一份环检测 ---------- */

test('OS-271 ② 自环复用 detectCausalCycles：同图同结论、无第二份环检测', async () => {
  const graph = cycleGraph()
  const cycles = detectCausalCycles(graph).cycles
  assert.deepEqual(lintFactGraph(graph).cycles, cycles)
  assert.notDeepEqual(cycles, [])
  const { readFile: read } = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const source = await read(fileURLToPath(new URL('../src/modules/deduce/engine/factGraph.mjs', import.meta.url)), 'utf-8')
  assert.equal((source.match(/export function detectCausalCycles\s*\(/gu) ?? []).length, 1)
  assert.match(source, /lintFactGraph[\s\S]*?detectCausalCycles\(graph\)/u)
})

/* ---------- ③ 负债表：全列 open、点行跳既有目标、空态 ---------- */

const ledgerGraph = () => buildFactGraph({
  entries: [
    hypothesisEntry('open-1', { name: '金光散去', seededAt: 2, provenance: { chapters: [2] }, round: 2 }),
    hypothesisEntry('open-2', { name: '八仙过海', seededAt: 5, provenance: { chapters: [5] }, round: 5 }),
    hypothesisEntry('closed-1', { name: '已收的悬念', open: false, resolvedAt: 6, seededAt: 2, provenance: { chapters: [2] } }),
    eventEntry('last-beat', { round: 9 })
  ]
})

test('OS-271 ③ 负债表全列 open hypothesis（悬拍/章节/来源），点行复用既有跳转', async () => {
  __setFactGraphProvider(null)
  const graph = ledgerGraph()
  const entries = [
    { id: 'open-1', name: '金光散去', provenance: { source: '必然', chapters: [2] } },
    { id: 'open-2', name: '八仙过海', provenance: { source: '戏剧', chapters: [5] } }
  ]
  const result = await runModule('foreshadow-ledger', { graph, entries, layout: {} })
  assert.equal(result.empty, false)
  assert.equal(result.rows.length, 2)
  assert.deepEqual(result.rows.map((row) => row.id), ['open-2', 'open-1'])
  assert.equal(result.rows[0].danglingRounds, 4)
  assert.equal(result.rows[0].source, '戏剧')
  assert.deepEqual(result.rows[0].chapters, [5])
  const html = moduleById('foreshadow-ledger').render(result)
  assert.match(html, /data-action="analyze-to-source"/u)
  assert.match(html, /data-ss-entry="open-1"/u)
  assert.match(html, /已悬 7 拍/u)

  const { readFile: read } = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const appJs = await read(fileURLToPath(new URL('../public/app.js', import.meta.url)), 'utf-8')
  assert.match(appJs, /action === 'analyze-to-source'/u)
  const controller = await read(fileURLToPath(new URL('../public/views/storySourceController.mjs', import.meta.url)), 'utf-8')
  assert.match(controller, /data-ss-entry/u)
})

test('OS-271 ③ 没有 open hypothesis 时负债表显示空态，不报错', async () => {
  const graph = buildFactGraph({ entries: [hypothesisEntry('done', { open: false, resolvedAt: 3 })] })
  const result = await runModule('foreshadow-ledger', { graph, entries: [], layout: {} })
  assert.equal(result.empty, true)
  assert.match(moduleById('foreshadow-ledger').render(result), /没有 open 的悬念/u)
})

/* ---------- ④ 三态对照：三夹具各命中一态；时点靠锚点不靠文本 ---------- */

function crossLayout() {
  return { stats: { charts: { foreshadows: { detail: true, points: [
    { id: 'h-open', text: '金光散去', chapter: 2, resolved: false, payoffChapter: null },
    { id: 't-resolved', text: '八仙过海', chapter: 6, resolved: true, payoffChapter: 7 },
    { id: 'h-suspicious', text: '正文说已收', chapter: 4, resolved: true, payoffChapter: 5 }
  ], counts: [] } } } }
}

function crossGraph() {
  return buildFactGraph({ entries: [
    hypothesisEntry('h-open', { name: '金光散去', seededAt: 2, provenance: { chapters: [2] } }),
    hypothesisEntry('h-order', { name: '先收后种', open: false, seededAt: 8, resolvedAt: 4, provenance: { chapters: [8] } }),
    hypothesisEntry('h-suspicious', { name: '正文说已收', seededAt: 4, provenance: { chapters: [4] } })
  ] })
}

test('OS-271 ④ fact×正文双向三态：种了没收／收了没种／时点错乱各自命中', async () => {
  __setFactGraphProvider(null)
  const result = await runModule('foreshadow-audit', { layout: crossLayout(), graph: crossGraph() })
  assert.equal(result.mode, 'fact')
  assert.deepEqual(result.cross.unharvested.map((item) => item.id), ['h-open'])
  assert.deepEqual(result.cross.unplanted.map((item) => item.id), ['t-resolved'])
  assert.deepEqual(result.cross.outOfOrder.map((item) => item.id), ['h-order'])
  const html = moduleById('foreshadow-audit').render(result)
  assert.match(html, /种了没收/u)
  assert.match(html, /收了没种/u)
  assert.match(html, /时点错乱/u)
  // P1：按钮必须落「正文收点章」而不是种点章——种点第 4 章，收点第 5 章。
  const action = moduleById('foreshadow-ledger').render(await runModule('foreshadow-ledger', { layout: crossLayout(), graph: crossGraph() }))
  assert.match(action, /data-entry-id="h-suspicious"[^>]*data-chapter="5"/u)
  assert.doesNotMatch(action, /data-entry-id="h-suspicious"[^>]*data-chapter="4"/u)
})

test('OS-271 ④ 时点错乱只靠 seededAt/resolvedAt＋章锚点，不靠正文文本猜', async () => {
  const layout = { stats: { charts: { foreshadows: { detail: true, points: [
    { id: 'h-order', text: '先收后种', chapter: 8, resolved: false, payoffChapter: null }
  ], counts: [] } } } }
  const graph = buildFactGraph({ entries: [
    hypothesisEntry('h-order', { name: '先收后种', open: false, seededAt: 8, resolvedAt: { chapter: 4 }, provenance: { chapters: [8] } })
  ] })
  const result = await runModule('foreshadow-audit', { layout, graph })
  assert.deepEqual(result.cross.outOfOrder.map((item) => item.id), ['h-order'])
  assert.deepEqual(result.cross.unplanted, [], '正文说没收也不影响锚点判定')
})

/* ---------- ⑤ 写路径：只有点击才落盘；三件套齐全；幂等 ---------- */

test('OS-271 ⑤ 「标记了结」端点：open:false＋resolvedAt＋.history＋recordChange，不点不写', async () => {
  const { withTempDaemon } = await import('./helpers/tempDaemon.mjs')
  await withTempDaemon(async (fx) => {
    const file = join(fx.root, '故事源', 'shuihu.json')
    const beforeDoc = JSON.parse(await readFile(file, 'utf-8'))
    const hyp = {
      schema: FACT_SCHEMA,
      id: stableEntryId({ layer: 'plot', domain: '水浒传', slot: '', name: 'OS271测试悬念' }),
      layer: 'plot', name: 'OS271测试悬念', domain: '水浒传', status: 'adopted',
      hypothesis: true, open: true, seededAt: 2,
      provenance: { mode: 'author', book: '水浒传', book_id: 'shuihu', chapters: [2], scenes: [], extractor: 'test@1' },
      fingerprint: { vec: null, metrics: {} }
    }
    beforeDoc.entries.push(hyp)
    beforeDoc.revision = Number(beforeDoc.revision || 0) + 1
    await writeFile(file, JSON.stringify(beforeDoc, null, 2), 'utf-8')

    // 不点就不写：跑两卡只读投影，文件与备份目录都不动。
    await runModule('foreshadow-ledger', { layout: {}, entries: [] })
    await runModule('foreshadow-audit', { layout: {} })
    assert.deepEqual(JSON.parse(await readFile(file, 'utf-8')), beforeDoc)
    const historyDir = join(fx.root, '故事源', '.history')
    assert.equal(existsSync(historyDir), false)

    const posted = await fx.json('/api/fact/hypothesis/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fx.root, bookId: 'shuihu', entryId: hyp.id, chapter: 5 })
    })
    assert.equal(posted.payload.ok, true, JSON.stringify(posted.payload))
    assert.equal(posted.payload.entryId, hyp.id)
    assert.match(posted.payload.backup, /^故事源\/\.history\/shuihu\.json\.bak-/u)

    const afterDoc = JSON.parse(await readFile(file, 'utf-8'))
    const saved = afterDoc.entries.find((entry) => entry.id === hyp.id)
    assert.equal(saved.open, false)
    assert.deepEqual(saved.resolvedAt, { chapter: 5 })
    assert.deepEqual(JSON.parse(await readFile(join(fx.root, posted.payload.backup), 'utf-8')), beforeDoc)

    const month = new Date().toISOString().slice(0, 7)
    const logPath = join(fx.root, '.openstory', 'log', '故事源', `${month}.jsonl`)
    assert.equal(existsSync(logPath), true)
    const logs = await readFile(logPath, 'utf-8')
    assert.match(logs, new RegExp(hyp.id, 'u'))
    assert.match(logs, /foreshadow-ledger/u)

    const again = await fx.json('/api/fact/hypothesis/resolve', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fx.root, bookId: 'shuihu', entryId: hyp.id, chapter: 9 })
    })
    assert.equal(again.payload.duplicate, true)
    assert.deepEqual(JSON.parse(await readFile(file, 'utf-8')).entries.find((entry) => entry.id === hyp.id).resolvedAt, { chapter: 5 })
  }, {})
})

/* ---------- ⑥ 回退：无 fact 库 / 图不可达，两卡都标「无 fact 库，仅文本扫描」 ---------- */

test('OS-271 ⑥ 无 fact 库回退文本扫描，两卡如实标注且不报红', async () => {
  __setFactGraphProvider(null)
  const layout = { stats: { charts: { foreshadows: { detail: true, points: [
    { id: 'p1', text: '未收伏笔', chapter: 3, resolved: false, payoffChapter: null }
  ], counts: [] } } } }
  const fa = await runModule('foreshadow-audit', { layout })
  const lint = await runModule('structure-lint', { layout })
  const ledger = await runModule('foreshadow-ledger', { layout })
  for (const result of [fa, lint, ledger]) {
    assert.equal(result.mode, 'text')
    assert.equal(result.notice, '无 fact 库，仅文本扫描')
  }
  assert.match(moduleById('foreshadow-audit').render(fa), /无 fact 库，仅文本扫描/u)
  assert.match(moduleById('structure-lint').render(lint), /无 fact 库，仅文本扫描/u)
  assert.match(moduleById('foreshadow-ledger').render(ledger), /无 fact 库，仅文本扫描/u)
})

test('OS-271 ⑥ GET /api/fact/graph 报错时提供者返回 null，仍回退不报红', async () => {
  __setFactGraphProvider(async () => null)
  try {
    const result = await runModule('structure-lint', { layout: {} })
    assert.equal(result.mode, 'text')
    assert.equal(result.notice, '无 fact 库，仅文本扫描')
  } finally {
    __setFactGraphProvider(null)
  }
})

/* ---------- ⑦ 卡级开关：两卡沿用 id/run/render＋analyzeEnabled＋模块级启停 ---------- */

test('OS-271 ⑦ 两卡继承既有注册与双闸：work 作用域、卡级 enabled、模块级 hidden', async () => {
  const ids = ANALYSIS_MODULES.map((mod) => mod.id)
  for (const id of ['structure-lint', 'foreshadow-ledger']) {
    assert.equal(ids.includes(id), true)
    const mod = moduleById(id)
    assert.equal(mod.scope, 'work')
    assert.equal(typeof mod.run, 'function')
    assert.equal(typeof mod.render, 'function')
    assert.equal(modulesFor('work').some((item) => item.id === id), true)
  }
  const esc = (value) => String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;')
  const state = {
    current: { path: '' },
    analyze: {
      pickerOpen: false, dismissed: {}, activePara: -1, expandOthers: false, modOpen: {},
      result: null, busy: false, fact: null, factTab: 'emotion',
      work: {
        'structure-lint': { result: { notice: '', mode: 'fact', counts: {}, issues: [] } },
        'foreshadow-ledger': { result: { notice: '', mode: 'fact', empty: true, rows: [] } }
      }
    }
  }
  const enabledMods = ANALYSIS_MODULES.filter((mod) => mod.scope === 'work')
  const makeViews = ({ enabled, moduleCard }) => createAnalysisViews({
    state, esc, hiddenModules: () => new Set(), chapterNoFromFile: () => 1,
    analyzeEnabled: () => enabled,
    analyzeModulesFor: (scope) => enabledMods.filter((mod) => mod.scope === scope),
    analyzeModuleById: (id) => enabledMods.find((mod) => mod.id === id) ?? null,
    chartsModule: () => null, analysisModules: () => ({}), moduleCard
  })
  // 闸一：卡级 analyzeEnabled 只开结构 lint。
  const enabledHtml = makeViews({ enabled: ['structure-lint'], moduleCard: () => null }).analyzePanelHtml()
  assert.match(enabledHtml, /结构 lint/u)
  assert.doesNotMatch(enabledHtml, /伏笔负债表/u, '卡级 enabled 关掉的第二张卡不出现')
  // 闸二：分析模块降级时整块不出卡（模块级闸）。
  const degradedHtml = makeViews({
    enabled: ['structure-lint'],
    moduleCard: () => ({ status: 'degraded', missing: ['text.analyze'], requires: ['text.analyze'] })
  }).analyzePanelHtml()
  assert.match(degradedHtml, /data-degraded="1"/u)
  assert.doesNotMatch(degradedHtml, /结构 lint/u, '模块级降级闸生效')
  assert.doesNotMatch(degradedHtml, /伏笔负债表/u)
})

test('OS-271 ⑦ 新端点已在 moduleCoverage 登记归属', async () => {
  const { HOST_OWNED_ENDPOINTS } = await import('../tools/acceptance/moduleCoverage.mjs')
  const all = Object.values(HOST_OWNED_ENDPOINTS).flat()
  assert.equal(all.includes('factHypothesisResolve'), true)
})
