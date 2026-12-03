import test from 'node:test'
import assert from 'node:assert/strict'
import * as storySourceViews from '../public/views/storySourceViews.mjs'
import { createStorySourceController } from '../public/views/storySourceController.mjs'
import * as storySource from '../public/storySource.mjs'
import * as workbenchViews from '../public/views/workbenchViews.mjs'

const esc = (v) => String(v ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
const text = (v) => (v === null || v === undefined ? '' : String(v))
const truncate = (v, n) => { const s = text(v); return s.length > n ? `${s.slice(0, n)}…` : s }

function sampleEntries() {
  return [
    {
      id: 'plot-1', layer: 'plot', name: '第一回剧情', status: 'active',
      provenance: { chapters: [1], segmentIndex: 1 },
      events: [{ index: 1, who: '洪太尉', content: '误走妖魔' }],
      sources: [{ chapter: 1, quote: '误走妖魔' }]
    },
    {
      id: 'char-1', layer: 'character', name: '林冲', status: 'active',
      identity: '八十万禁军教头', traits: ['隐忍'],
      provenance: { chapters: [1] },
      anchors: { speech: ['休得胡说'], behavior: [], inner: [] },
      sources: []
    }
  ]
}

test('OS-275：形态导航分为「翻账本（大纲｜表格）」与「看结构（图表｜因果）」', () => {
  const html = storySourceViews.ssNavHtml({ view: 'outline' })
  assert.match(html, /data-ss-nav-group="ledger"/)
  assert.match(html, /翻账本/)
  assert.match(html, /data-ss-view="outline"[^>]*>大纲</)
  assert.match(html, /data-ss-view="board"[^>]*>表格</)
  assert.match(html, /data-ss-nav-group="structure"/)
  assert.match(html, /看结构/)
  assert.match(html, /data-ss-view="chart"[^>]*>图表</)
  assert.match(html, /data-ss-view="causal"[^>]*>因果</)
})

test('OS-266：因果形态接真渲染件（注入 causalBodyHtml）；未注入时显示装载占位', () => {
  const entries = sampleEntries()
  const fv = storySourceViews.freshFactView()
  fv.loaded = true
  fv.root = '/tmp/lib'
  fv.bookId = 'book-1'
  fv.entries = entries
  fv.ss.view = 'causal'
  const layout = storySource.layoutStorySource({ entries, wiki: storySourceViews.ssWikiOf(fv), view: 'causal' })
  const commonCtx = {
    current: { name: '水浒', path: '/tmp/lib' },
    fv,
    ssModule: storySource,
    layout,
    ssJump: null,
    esc, text, truncate,
    needLibraryHtml: () => '',
    flowError: (m) => m,
    syncBarHtml: () => '',
    workMods: [],
    activeChartMod: null,
    ssTableHtml: (l, s) => workbenchViews.ssTableHtml(l, s, { esc, text, truncate }),
    ssOutlineSideHtml: (l, s) => workbenchViews.ssOutlineSideHtml(l, s, { esc, text, truncate }),
    ssTraceHtml: (e, l, s) => workbenchViews.ssTraceHtml(e, l, s, { graph: null, esc, text })
  }
  // 注入了 causalBodyHtml（控制器走真实渲染件）→ 因果图本体在位（泳道工具条与画布骨架）
  const html = storySourceViews.factViewHtml({
    ...commonCtx,
    causalBodyHtml: (view) => `<div class="cg-body-stub" data-book="${esc(view.bookId)}">CG</div>`,
    causalSideHtml: () => '<div class="cg-side-stub">CG</div>'
  })
  assert.match(html, /data-ss-view="causal"/)
  assert.match(html, /cg-body-stub/)
  assert.match(html, /cg-side-stub/)
  // 渲染器未注入（视图模块装载中）→ 装载占位，不再有「待 OS-266」的历史占位文案
  const loading = storySourceViews.factViewHtml({ ...commonCtx })
  assert.match(loading, /装载/)
  assert.doesNotMatch(loading, /待 OS-266/)
})

test('OS-275：控制器处理 ssJump、形态切换、按书重载、搜索过滤与图表生命周期', async () => {
  const state = {
    current: { name: '水浒', path: '/tmp/lib' },
    view: 'dir:故事源',
    factView: null,
    ssJump: { module: 'plot-curve' },
    reference: { loaded: true, activePath: '', q: '' }
  }
  let renders = 0
  const calls = []
  let disposed = 0
  let setOptionCalled = 0
  let resizeListeners = 0
  const fakeInstance = {
    setOption: () => { setOptionCalled += 1 },
    on: () => {},
    resize: () => {},
    dispose: () => { disposed += 1 }
  }
  const controller = createStorySourceController({
    state,
    api: async (url) => {
      calls.push(url)
      const isB2 = url.includes('bookId=b2')
      if (url.includes('/api/fact/books')) return { books: [{ bookId: 'b1', title: '水浒' }, { bookId: 'b2', title: '三国' }] }
      if (url.includes('/api/fact/curve')) return { bookId: isB2 ? 'b2' : 'b1', chapters: [{ no: 1, title: '第一回', summary: '引子' }] }
      if (url.includes('/api/fact/entries')) return { entries: sampleEntries(), total: 2, layers: { plot: 1, character: 1 }, revision: isB2 ? 4 : 3 }
      return null
    },
    render: () => { renders += 1 },
    esc, text, truncate,
    go: () => {},
    needLibraryHtml: () => '',
    flowError: (m) => m,
    syncBarHtml: () => '',
    loadSyncCheck: () => {},
    analyzeModulesFor: () => [{ id: 'plot-curve', label: '剧情曲线', hint: '', run: () => ({}), render: () => '<div id="ss-chart"></div>' }],
    findReferenceByRef: () => null,
    openReference: () => {},
    loadReferences: async () => {},
    jumpToWriteChapter: () => {},
    loadEcharts: async () => ({ init: () => fakeInstance }),
    ensureStorySourceModule: async () => storySource,
    workbenchViews: () => workbenchViews,
    storySourceViews: () => storySourceViews
  })

  await controller.load(true)
  assert.equal(state.factView.loaded, true)
  assert.equal(state.factView.entries.length, 2)

  // 首次 html() 触发 ensureStorySourceModule
  controller.html()
  await new Promise((r) => setTimeout(r, 0))
  const rendered = controller.html()
  assert.equal(state.factView.ss.view, 'chart')
  assert.equal(state.factView.ss.chart, 'plot-curve')
  assert.equal(state.ssJump, null)
  assert.match(rendered, /翻账本/)
  assert.match(rendered, /看结构/)

  // 最小覆盖 mountChart / disposeChart（假 DOM + 假 loadEcharts，不真跑 ECharts）
  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  const prevGetComputedStyle = globalThis.getComputedStyle
  const region = { innerHTML: '' }
  const count = { textContent: '' }
  const host = { isConnected: true, innerHTML: '' }
  globalThis.document = {
    documentElement: {},
    getElementById: (id) => (id === 'ss-chart' ? host : id === 'ss-table-region' ? region : id === 'ss-board-count' ? count : null)
  }
  globalThis.window = {
    addEventListener: (ev) => { if (ev === 'resize') resizeListeners += 1 },
    removeEventListener: (ev) => { if (ev === 'resize') resizeListeners -= 1 }
  }
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#111' })
  try {
    await controller.mountChart()
    assert.equal(setOptionCalled, 1)
    assert.equal(resizeListeners, 1)

    // 切换到因果形态会释放图表与 resize 监听
    controller.click({ dataset: { ssView: 'causal' } })
    assert.equal(state.factView.ss.view, 'causal')
    assert.equal(disposed, 1)
    assert.equal(resizeListeners, 0)

    // 搜索框实时过滤（#ss-search）
    assert.equal(controller.input({ id: 'ss-search', value: '林冲' }), true)
    assert.equal(state.factView.ss.q, '林冲')
    assert.equal(count.textContent, '1 / 2 条')
    assert.match(region.innerHTML, /林冲/)

    // 按书重载（#ss-book）
    assert.equal(controller.change({ id: 'ss-book', value: 'b2' }), true)
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(state.factView.pickBookId, 'b2')
    assert.equal(state.factView.bookId, 'b2')
    assert.ok(calls.some((u) => u.includes('bookId=b2')))
    assert.ok(renders > 0)
  } finally {
    globalThis.document = prevDoc
    globalThis.window = prevWin
    globalThis.getComputedStyle = prevGetComputedStyle
  }
})
