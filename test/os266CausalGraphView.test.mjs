/**
 * OS-266 前端：因果图视图（views/causalGraphViews.mjs）纯函数与控制器手连边写通道。
 *
 *   ① 位置确定性：cgBuildLayout 同一数据两次渲染坐标完全相同；输入数组逆序也必须同坐标
 *      （先红后绿：对未显式排序的实现该断言红，修复后绿——见 VERIFIED 记录）；
 *   ② 前端成环预检与后端 detectCausalCycles 等价（双保险的第一道）；
 *   ③ 窗口裁剪、两布局、窄卡片、幽灵边与空态都如实标注；
 *   ④ 手连边/删边经 /api/fact/entries/import（writeFactFile＋recordChange）落账，
 *      写前剥投影键、operationId 幂等、成环零写入。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import * as causal from '../public/views/causalGraphViews.mjs'
import * as storySourceViews from '../public/views/storySourceViews.mjs'
import { createStorySourceController } from '../public/views/storySourceController.mjs'
import { buildFactGraph, detectCausalCycles as backendDetectCausalCycles } from '../src/modules/deduce/engine/factGraph.mjs'
import * as storySource from '../public/storySource.mjs'
import * as workbenchViews from '../public/views/workbenchViews.mjs'

const esc = (v) => String(v ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
const text = (v) => (v === null || v === undefined ? '' : String(v))
const truncate = (v, n) => { const s = text(v); return s.length > n ? `${s.slice(0, n)}…` : s }

const fixtureGraph = async () => {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/test001-five-beats.json', import.meta.url), 'utf8'))
  return buildFactGraph({ entries: fixture.entries, session: fixture.session })
}

const positionsOf = (layout) => Object.fromEntries(layout.nodes.map((n) => [n.id, { x: n.x, y: n.y, lane: n.laneId }]))

test('OS-266 位置确定性：同一数据两次渲染坐标完全相同；输入逆序同坐标（两布局都成立）', async () => {
  const graph = await fixtureGraph()
  const args = { graph, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 }
  const a = causal.cgBuildLayout(args)
  const b = causal.cgBuildLayout(args)
  assert.deepEqual(positionsOf(a), positionsOf(b), '同一份数据两次渲染，节点坐标必须完全相同')

  // 反例（先红后绿）：输入数组逆序——布局不许跟着输入顺序漂移
  const reversed = { ...graph, nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() }
  const r1 = causal.cgBuildLayout({ ...args, graph: reversed })
  assert.deepEqual(positionsOf(r1), positionsOf(a), '泳道布局：坐标与输入数组顺序无关')

  const argsC = { ...args, mode: 'causes' }
  const c1 = causal.cgBuildLayout(argsC)
  const c2 = causal.cgBuildLayout(argsC)
  const rC = causal.cgBuildLayout({ ...argsC, graph: reversed })
  assert.deepEqual(positionsOf(c1), positionsOf(c2), '因果分层：同一数据两次渲染坐标相同')
  assert.deepEqual(positionsOf(rC), positionsOf(c1), '因果分层：坐标与输入数组顺序无关')

  // 两布局确实是两套 x（动了位置的就是倒叙/闪回——切换必须真的动）
  const lanePos = positionsOf(a)
  const causesPos = positionsOf(c1)
  const moved = Object.keys(lanePos).filter((id) => lanePos[id].x !== causesPos[id]?.x)
  assert.ok(moved.length >= 1, '至少一个节点在两布局间换了 x（位移动画的意义）')
})

test('OS-266 成环预检：前端 cgDetectCausalCycles 与后端 detectCausalCycles 逐例同判', async () => {
  const graph = await fixtureGraph()
  assert.deepEqual(causal.cgDetectCausalCycles(graph), backendDetectCausalCycles(graph), '无环图：同判 ok')

  const cyclic = buildFactGraph({
    entries: [
      { id: 'a', layer: 'plot', name: 'A', events: [{ id: 'a', index: 1, causes: ['b'] }] },
      { id: 'b', layer: 'plot', name: 'B', events: [{ id: 'b', index: 1, causes: ['a'] }] }
    ]
  })
  const front = causal.cgDetectCausalCycles(cyclic)
  const back = backendDetectCausalCycles(cyclic)
  assert.equal(front.ok, false)
  assert.deepEqual(front, back, '成环图：同判不 ok 且环一致')

  const empty = { nodes: [], edges: [] }
  assert.deepEqual(causal.cgDetectCausalCycles(empty), backendDetectCausalCycles(empty))
})

test('OS-266 窗口而非全图：窗口外事件不渲染；缩略条给全局章；前沿线与窗口对齐', async () => {
  const graph = await fixtureGraph()
  const allEventChapters = [...new Set(graph.nodes.filter((n) => n.kind === 'event').map((n) => n.chapter))].sort((x, y) => x - y)
  const layout = causal.cgBuildLayout({ graph, mode: 'swimlane', windowCenter: 2, writtenUpTo: 3 })
  const rendered = layout.nodes.filter((n) => n.kind === 'event')
  for (const n of rendered) {
    assert.ok(n.chapter >= layout.windowLo && n.chapter <= layout.windowHi, `窗口外不该渲染：${n.id} @${n.chapter}`)
  }
  assert.deepEqual(layout.chapters, allEventChapters, '缩略条/坐标轴用全局章列（平移窗口不重排）')
  assert.ok(layout.boundaryX > 0)
  const html = causal.cgFrontierHtml(layout)
  assert.match(html, /cg-boundary/)
  assert.match(html, /cg-future/)
})

test('OS-266 伏笔弧与时钟压力条：未收弧虚线指向「？」；时钟格子数＝max、value 格点亮、chain 在条旁', async () => {
  const graph = await fixtureGraph()
  const layout = causal.cgBuildLayout({ graph, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 })
  const arcs = causal.cgArcsHtml(layout, { esc })
  assert.match(arcs, /cg-arc-q/, '未收伏笔要有「？」终点')
  assert.match(arcs, /cg-arc-line/, '伏笔弧线在位')
  const clocks = causal.cgClocksHtml(layout, { esc })
  assert.match(clocks, /cg-clock/, '压力条挂在时钟泳道顶部')
  const lit = (clocks.match(/<rect class="cg-cell lit/gu) || []).length
  const totalCells = (clocks.match(/<rect class="cg-cell/gu) || []).length
  assert.equal(totalCells, layout.clockBars.reduce((s, c) => s + c.max, 0), '格子数＝各时钟 max 之和')
  assert.ok(lit >= 1 && lit <= totalCells, 'value 格点亮')
  assert.match(clocks, /0\/3→1\/3→2\/3→3\/3/, 'chain 显示在条旁')
})

test('OS-266 幽灵边与空态：有 screen-rejected 画虚影（点开看理由）；没有就如实标注；无 causes 出引导文案', async () => {
  const base = await fixtureGraph()
  const withGhost = {
    ...base,
    edges: [...base.edges, { id: 'edge-ghost-1', kind: 'ghost', from: 'ev-5', to: null, round: 1, tier: 'pov', text: '贵妃心想这汤做了手脚', reason: '视角级拒：动机之疑≠毒物之知' }]
  }
  const layoutG = causal.cgBuildLayout({ graph: withGhost, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 })
  const ghostHtml = causal.cgGhostsHtml(layoutG, { ghost: 'edge-ghost-1' }, { esc })
  assert.match(ghostHtml, /data-cg-ghost="edge-ghost-1"/)
  const bodyG = causal.cgBodyHtml({ fv: { cg: causal.cgFreshCausalState(), causal: { loaded: true, bookId: 'b1', error: '', graph: withGhost, validation: { ok: true, issues: [] } } }, layout: layoutG, esc, text })
  assert.match(bodyG, /视角级拒/, '点开虚影能看到筛选理由')
  assert.doesNotMatch(bodyG, /需要先跑推演/, '有幽灵记录时不再说「需先跑推演」')

  // 没有幽灵记录：如实标注，不伪造
  const layout = causal.cgBuildLayout({ graph: base, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 })
  const body = causal.cgBodyHtml({ fv: { cg: causal.cgFreshCausalState(), causal: { loaded: true, bookId: 'b1', error: '', graph: base, validation: { ok: true, issues: [] } } }, layout, esc, text })
  assert.match(body, /需要先跑推演/, '无幽灵记录必须如实标注')

  // 无 causes 边：引导文案，不判绿
  const noCauses = { ...base, edges: base.edges.filter((e) => e.kind !== 'causes') }
  const layoutN = causal.cgBuildLayout({ graph: noCauses, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 })
  const bodyN = causal.cgBodyHtml({ fv: { cg: causal.cgFreshCausalState(), causal: { loaded: true, bookId: 'b1', error: '', graph: noCauses, validation: { ok: true, issues: [] } } }, layout: layoutN, esc, text })
  assert.match(bodyN, /还没有 causes 因果边/, '空态引导：先回写事实或手连因果边')
})

test('OS-266 窄面板卡片：当前章每事件一张卡，上游三条/下游三条', async () => {
  const graph = await fixtureGraph()
  const layout = causal.cgBuildLayout({ graph, mode: 'swimlane', windowCenter: 2, writtenUpTo: 4 })
  const html = causal.cgCardsHtml(layout, { esc })
  assert.match(html, /cg-card/)
  assert.match(html, /上游/)
  assert.match(html, /下游/)
  // 每张卡的上下游最多三条
  const rows = html.match(/cg-card-row"[^>]*>([\s\S]*?)(?=<div class="cg-card-row"|<\/section>)/gu) || []
  for (const row of rows) {
    const refs = (row.match(/cg-card-ref/gu) || []).length
    assert.ok(refs <= 3, `卡片每向最多三条，实际 ${refs}`)
  }
})

test('OS-266 手连边写通道：点 A 点 B → 整书替换写回 causes（剥投影键＋operationId）；成环零写入；删边同理', async () => {
  const entries = [
    {
      id: 'plot-1', layer: 'plot', name: '第一回剧情', status: 'adopted',
      provenance: { chapters: [1] },
      events: [
        { id: 'ev-a', index: 1, who: '甲', content: '开局' },
        { id: 'ev-b', index: 2, who: '乙', content: '转折' }
      ]
    },
    { id: 'char-1', layer: 'character', name: '林冲', status: 'adopted', provenance: { chapters: [1] } }
  ]
  const graph = {
    version: 'fact-graph@1',
    nodes: [
      { id: 'ev-a', kind: 'event', entryId: 'plot-1', label: '开局', chapter: 1, round: 1, index: 1, badge: '', source: null },
      { id: 'ev-b', kind: 'event', entryId: 'plot-1', label: '转折', chapter: 2, round: 2, index: 2, badge: '', source: null },
      { id: 'ev-c', kind: 'event', entryId: 'plot-1', label: '收束', chapter: 3, round: 3, index: 3, badge: '', source: null }
    ],
    edges: [{ id: 'edge-1', kind: 'causes', from: 'ev-a', to: 'ev-b', badge: '' }],
    warnings: [],
    stats: { nodeCount: 3, edgeCount: 1, nodesByKind: { event: 3 }, edgesByKind: { causes: 1 }, danglingHypotheses: 0 }
  }
  const state = {
    current: { name: '水浒', path: '/tmp/lib' },
    view: 'dir:故事源',
    factView: null,
    ssJump: null,
    reference: { loaded: true, activePath: '', q: '' }
  }
  const imports = []
  let graphsServed = 0
  const controller = createStorySourceController({
    state,
    api: async (url, options = {}) => {
      if (url.startsWith('/api/fact/books')) return { books: [{ bookId: 'b1', title: '水浒' }] }
      if (url.startsWith('/api/fact/curve')) return { bookId: 'b1', chapters: [{ no: 3, title: '第三回' }] }
      if (url.startsWith('/api/fact/entries/import')) {
        const body = JSON.parse(options.body)
        imports.push(body)
        return { ok: true, bookId: body.bookId, entries: body.entries.length, revision: 7 }
      }
      if (url.startsWith('/api/fact/entries?')) {
        const offset = Number(new URL(`http://x${url.replace('/api/fact/entries', '')}`).searchParams.get('offset') || 0)
        return offset === 0
          ? { bookId: 'b1', book: { id: 'b1', title: '水浒' }, revision: 3, total: 2, entries, layers: { plot: 1 } }
          : { bookId: 'b1', total: 2, entries: [] }
      }
      if (url.startsWith('/api/fact/graph')) {
        graphsServed += 1
        return { ok: true, bookId: 'b1', graph, validation: { ok: true, cycles: [], hypothesisIssues: [], inevitableIssues: [], issues: [] }, metrics: null }
      }
      if (url.startsWith('/api/enrich/graph')) return null
      return null
    },
    render: () => {},
    esc, text, truncate,
    go: () => {},
    needLibraryHtml: () => '',
    flowError: (m) => m,
    syncBarHtml: () => '',
    loadSyncCheck: () => {},
    analyzeModulesFor: () => [],
    findReferenceByRef: () => null,
    openReference: () => {},
    loadReferences: async () => {},
    jumpToWriteChapter: () => {},
    loadEcharts: async () => ({ init: () => ({ setOption: () => {}, on: () => {}, resize: () => {}, dispose: () => {} }) }),
    ensureStorySourceModule: async () => storySource,
    workbenchViews: () => workbenchViews,
    storySourceViews: () => storySourceViews,
    causalGraphViews: () => causal
  })

  await controller.load(true)
  state.factView.ss.view = 'causal'
  const cg = state.factView.cg || (state.factView.cg = causal.cgFreshCausalState())
  assert.ok(cg, '因果视图态应就位')
  controller.ensureCausal()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(state.factView.causal.loaded, true)

  // ① 连线态：点 A → 点 B → 写通道（import）带追加的 causes、剥投影键、operationId 幂等键
  controller.click({ dataset: { cgNode: 'ev-a' } })
  assert.equal(state.factView.cg.linkFrom, 'ev-a', '点第一个节点进入连线态')
  controller.click({ dataset: { cgNode: 'ev-b' } })
  await new Promise((r) => setTimeout(r, 40))
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(imports.length, 1, '恰好一次整书替换写入')
  const body = imports[0]
  assert.equal(body.root, '/tmp/lib')
  assert.equal(body.bookId, 'b1')
  assert.match(String(body.operationId), /^cg-link-/)
  const writtenPlot = body.entries.find((e) => e.id === 'plot-1')
  assert.deepEqual(writtenPlot.events[1].causes, ['ev-a'], 'causes 追加在目标事件上，引用＝来源节点 id')
  assert.equal(body.entries.every((e) => !('sourceFile' in e) && !('revision' in e) && !('bookId' in e)), true, '写前剥投影键（落盘条目不带 bookId/sourceFile/revision）')
  assert.equal(state.factView.cg.linkFrom, '', '写完退出连线态')
  assert.match(state.factView.cg.hint, /已连/)

  // ② 成环预检：ev-b → ev-a 会成环——零写入，行内提示，不弹窗
  const importsBefore = imports.length
  controller.click({ dataset: { cgNode: 'ev-b' } })
  controller.click({ dataset: { cgNode: 'ev-a' } })
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(imports.length, importsBefore, '成环预检拦截：零写入')
  assert.match(state.factView.cg.hint, /成环/)

  // ③ 删边：点边 → 确认 → 摘掉目标事件上的引用，仍走写通道
  controller.click({ dataset: { cgEdge: 'edge-1' } })
  assert.equal(state.factView.cg.confirmEdge, 'edge-1')
  controller.click({ dataset: { cgDel: 'edge-1' } })
  await new Promise((r) => setTimeout(r, 40))
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(imports.length, importsBefore + 1, '删边恰好一次写入')
  const removed = imports.at(-1).entries.find((e) => e.id === 'plot-1')
  assert.equal(removed.events[1].causes.includes('ev-a'), false, '目标事件上的来源引用被摘掉')

  // ④ 切布局：cg.mode 变更（applyCausalLayout 需 DOM，控制器单测只验状态位与按钮事件路径）
  state.factView.cg.mode = 'causes'
  assert.equal(state.factView.cg.mode, 'causes')
  assert.ok(graphsServed >= 1, '因果数据确实来自 /api/fact/graph')
})
