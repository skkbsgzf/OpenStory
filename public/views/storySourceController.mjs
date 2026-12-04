/** 故事源工作台控制器（OS-275 自 app.js 迁出；零模块间 import，依赖由 app.js 注入）。 */

const SS_CLICK_SELECTOR = '[data-ss-view], [data-ss-layer], [data-ss-entry], [data-ss-chapter], [data-ss-chart], [data-ss-fold], [data-ss-close], [data-ss-open], [data-ss-ref], [data-ss-radiate], [data-ss-retry-chart], [data-ss-goto-write], [data-cg-mode], [data-cg-chapter], [data-cg-node], [data-cg-edge], [data-cg-ghost], [data-cg-del], [data-cg-cancel], [data-cg-blank], [data-cg-seed], [data-cg-drop-chapter]'

/** /api/fact/entries 读投影会附带这些溯源键；写回（整书替换）前必须剥掉——落盘条目不许带投影字段。 */
const CG_PROJECTION_KEYS = ['bookId', 'bookName', 'sourceFile', 'revision']

const cgTruncForHint = (value, max = 12) => {
  const s = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return s.length > max ? `${Array.from(s).slice(0, max).join('')}…` : s
}

const stripProjection = (entry) => {
  const out = {}
  for (const [key, value] of Object.entries(entry || {})) {
    if (CG_PROJECTION_KEYS.includes(key)) continue
    out[key] = value
  }
  return out
}

/** 图节点 → 整书条目（entryId 来自投影：entry.id || entry.name）。 */
const findEntryForNode = (entries, node) => {
  const wanted = String(node?.entryId ?? '').trim()
  if (!wanted) return null
  return (Array.isArray(entries) ? entries : []).find((entry) => {
    const id = String(entry?.id ?? '').trim()
    const name = String(entry?.name ?? '').trim()
    return id === wanted || (!id && name === wanted)
  }) || null
}

/** causes 应挂在哪：事件级（entries[].events[]）优先；无事件流的条目挂顶层。 */
const causeBucketOf = (entry, node) => {
  if (!entry) return null
  const events = Array.isArray(entry.events) ? entry.events : []
  if (!events.length) return entry
  const byId = events.find((ev) => String(ev?.id ?? '').trim() === String(node.id).trim())
  if (byId) return byId
  const idx = Number(node.index)
  const byIndex = Number.isSafeInteger(idx) ? events.find((ev) => Number(ev?.index) === idx) : null
  if (byIndex) return byIndex
  return events.length === 1 ? events[0] : null
}

export function createStorySourceController(scope) {
  const {
    state, api, render, esc, text, truncate, go,
    needLibraryHtml, flowError, syncBarHtml, loadSyncCheck,
    analyzeModulesFor, findReferenceByRef, openReference, loadReferences,
    jumpToWriteChapter, loadEcharts, ensureStorySourceModule,
    workbenchViews: getWorkbenchViews,
    storySourceViews: getViews,
    causalGraphViews: getCausalViews
  } = scope

  let ssModule = null
  let chartInstance = null
  let chartResize = null
  let chartToken = 0
  let causalKeyBound = null

  const views = () => getViews?.()
  const wbViews = () => getWorkbenchViews?.()
  const causalViews = () => getCausalViews?.()

  /* ---------- OS-266 因果图（章 × 线头泳道 DAG）---------- */

  /** 因果视图态（内存视图；持久界面状态照旧落库内 ui-state，这里只存选中/连线这类临时态）。 */
  const causalState = (fv) => {
    if (!fv.cg) fv.cg = views()?.cgFreshCausalState?.() || { mode: 'swimlane', chapter: 0, chapterSet: false, selected: '', linkFrom: '', hint: '', shake: '', ghost: '', confirmEdge: '' }
    return fv.cg
  }

  const causalOf = (fv) => {
    if (!fv.causal) fv.causal = { key: '', loaded: false, loading: false, error: '', bookId: '', graph: null, validation: null, metrics: null }
    return fv.causal
  }

  const causalKey = (fv) => `${fv.root}|${fv.bookId}|rev${fv.revision}`

  /** 写作前沿＝已写到第几章（章纲的最后一代；没有章纲就随图内最大章）。 */
  const writtenUpToOf = (fv) => {
    const list = Array.isArray(fv?.curve?.chapters) ? fv.curve.chapters.map((c) => Number(c.no)).filter((n) => Number.isInteger(n) && n >= 1) : []
    return list.length ? Math.max(...list) : 0
  }

  /** 读因果图（只读端点 /api/fact/graph）。键＝root|bookId|revision，换书/revision 变更自动重拉。 */
  const ensureCausal = (force = false) => {
    const fv = state.factView
    if (!fv?.loaded || fv.ss?.view !== 'causal' || !fv.bookId || !state.current) return
    const causal = causalOf(fv)
    const key = causalKey(fv)
    if (!force && causal.loaded && causal.key === key) return
    if (causal.loading) return
    causal.loading = true
    causal.error = ''
    render()
    const q = `root=${encodeURIComponent(state.current.path)}&bookId=${encodeURIComponent(fv.bookId)}`
    api(`/api/fact/graph?${q}`).then((payload) => {
      if (state.factView !== fv) return
      causal.graph = payload?.graph || null
      causal.validation = payload?.validation || null
      causal.metrics = payload?.metrics === undefined ? null : payload.metrics
      causal.bookId = text(payload?.bookId) || fv.bookId
      causal.key = key
      causal.loaded = true
      causal.loading = false
      if (state.view === 'dir:故事源') render()
    }).catch((error) => {
      if (state.factView !== fv) return
      causal.loading = false
      causal.loaded = true
      causal.error = text(error?.message || error)
      if (state.view === 'dir:故事源') render()
    })
  }

  const computeCausalLayout = (fv) => {
    const cgv = causalViews()
    if (!cgv || !fv?.causal?.graph) return null
    const cg = causalState(fv)
    // 窗口中心：作者手动选过章就用它；否则优先「最近的边所在章」——刚写完的书
    // writtenUpTo 落在书末，而因果边往往横跨全书，默认窗口若取书末会一条边都看不到。
    const center = (cg.chapterSet && cg.chapter)
      ? cg.chapter
      : (edgeAnchorChapter(fv.causal.graph) || Number(fv.ss.chapter) || writtenUpToOf(fv) || 1)
    return cgv.cgBuildLayout({ graph: fv.causal.graph, mode: cg.mode, windowCenter: center, writtenUpTo: writtenUpToOf(fv) })
  }

  /**
   * 默认窗口锚点：取「第一条 causes 边的 to 端章」，没有边时退回 null。
   * 依据：因果图的第一价值是看结构，默认视野必须落在结构上，不能落在书末空白处。
   */
  const edgeAnchorChapter = (graph) => {
    const edges = Array.isArray(graph?.edges) ? graph.edges : []
    const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
    const byId = new Map(nodes.map((n) => [n.id, n]))
    for (const edge of edges) {
      if (!edge || edge.kind === 'ghost') continue
      const to = byId.get(edge.to)
      const ch = Number(to?.chapter)
      if (Number.isInteger(ch) && ch >= 1) return ch
    }
    return null
  }

  const causalBodyHtml = (fv) => {
    const cgv = causalViews()
    if (!cgv) return views()?.ssCausalBodyHtml() || ''
    return cgv.cgBodyHtml({ fv, layout: computeCausalLayout(fv), esc, text })
  }

  const causalSideHtml = (fv) => {
    const cgv = causalViews()
    if (!cgv) return views()?.ssCausalSideHtml() || ''
    return cgv.cgSideHtml({ fv, esc })
  }

  const ensureModule = () => {
    if (ssModule) return Promise.resolve(ssModule)
    return ensureStorySourceModule().then((mod) => { ssModule = mod; return mod })
  }

  const chartModule = (ss) => {
    const mods = analyzeModulesFor('work')
    return mods.find((mod) => mod.id === ss?.chart) || mods[0] || null
  }

  const layoutOf = (fv) => {
    const v = views()
    if (!fv || !ssModule || !v) return null
    return ssModule.layoutStorySource({ entries: fv.entries, wiki: v.ssWikiOf(fv), view: fv.ss.view })
  }

  const tableHtml = (layout, ss) => wbViews()?.ssTableHtml(layout, ss, { esc, text, truncate }) || ''
  const outlineSideHtml = (layout, ss) => wbViews()?.ssOutlineSideHtml(layout, ss, { esc, text, truncate }) || ''
  const traceHtml = (entry, layout, ss) => wbViews()?.ssTraceHtml(entry, layout, ss, { graph: state.factView?.graph, esc, text }) || ''
  const chartFallbackHtml = (layout, chart, message) => wbViews()?.ssChartFallbackHtml(layout, chart, message, { esc }) || ''

  const controller = {
    async load(force = false, nextBookId) {
      if (!state.current) return
      const v = views()
      if (!v) return
      const fv = state.factView || (state.factView = v.freshFactView())
      if (!fv.ss) fv.ss = v.freshFactView().ss
      const root = state.current.path
      // 换库＝换数据源：整块状态重置，免得拿上本书的条目当这本书的
      if (fv.root && fv.root !== root) Object.assign(fv, v.freshFactView())
      if (nextBookId !== undefined) {
        fv.pickBookId = text(nextBookId)
        fv.ss.entryId = ''
        fv.ss.chapter = 0
      }
      // 两道闸：loading 挡递归 render；loaded 挡重复拉取（换书/换库走 force）
      if (fv.loading) return
      if (!force && fv.loaded && fv.root === root) return
      fv.loading = true
      fv.error = ''
      fv.entriesError = ''
      fv.layout = null
      render()
      try {
        const q = `root=${encodeURIComponent(root)}`
        const pick = text(fv.pickBookId).trim()
        const booksPayload = await api(`/api/fact/books?${q}`).catch(() => null)
        if (Array.isArray(booksPayload?.books)) fv.books = booksPayload.books
        fv.curve = await api(`/api/fact/curve?${q}${pick ? `&bookId=${encodeURIComponent(pick)}` : ''}`).catch(() => null)
        fv.bookId = fv.curve?.bookId || pick || ''
        const bookQuery = fv.bookId ? `&bookId=${encodeURIComponent(fv.bookId)}` : ''
        const [entriesPayload, graphPayload] = await Promise.all([
          api(`/api/fact/entries?${q}${bookQuery}&limit=500`).catch((error) => ({ __error: error })),
          fv.bookId ? api(`/api/enrich/graph?${q}&bookId=${encodeURIComponent(fv.bookId)}`).catch(() => null) : Promise.resolve(null)
        ])
        fv.graph = graphPayload
        if (entriesPayload?.__error) {
          fv.entries = []
          fv.total = 0
          fv.layers = {}
          fv.warnings = []
          fv.entriesError = entriesPayload.__error
        } else {
          fv.entries = Array.isArray(entriesPayload?.entries) ? entriesPayload.entries : []
          fv.total = Number(entriesPayload?.total) || fv.entries.length
          fv.layers = entriesPayload?.layers && typeof entriesPayload.layers === 'object' ? entriesPayload.layers : {}
          fv.warnings = Array.isArray(entriesPayload?.warnings) ? entriesPayload.warnings : []
          fv.book = entriesPayload?.book && typeof entriesPayload.book === 'object' ? entriesPayload.book : null
          fv.revision = Number(entriesPayload?.revision) || 0
          fv.truncated = fv.total > fv.entries.length
        }
        fv.root = root
        fv.loaded = true
      } catch (error) {
        fv.error = text(error?.message || error)
      }
      fv.loading = false
      if (state.view.startsWith('dir:')) render()
    },

    html() {
      const v = views()
      if (!v) return '<div class="loading">故事源载入中…</div>'
      if (!state.current) return needLibraryHtml()
      // 进页面拉一次同源检查（loaded 挡重复；换库由 loadSyncCheck 自己作废重拉）
      loadSyncCheck()
      if (!ssModule) {
        ensureModule()
          .then(() => { if (state.view === 'dir:故事源') render() })
          .catch((error) => {
            if (state.factView) state.factView.error = text(error?.message || error)
            if (state.view === 'dir:故事源') render()
          })
      }
      const fv = state.factView
      let layout = null
      if (ssModule && fv?.loaded && !fv.entriesError && fv.entries.length) {
        layout = layoutOf(fv)
        if (layout) fv.layout = layout
        // 正文页「在故事源中查看」的落点：数据就绪后切到图表形态的指定模块（跨库重置也不丢）
        if (layout && state.ssJump?.module) {
          fv.ss.view = 'chart'
          fv.ss.chart = state.ssJump.module
          fv.ss.chartError = ''
          state.ssJump = null
        }
      }
      // OS-274：剧情体检「因果图」落点复用故事源「看结构 · 因果」形态。
      if (state.ssJump?.form === 'causal' && fv?.ss && fv.loaded) {
        fv.ss.view = 'causal'
        state.ssJump = null
      }
      const workMods = analyzeModulesFor('work')
      const activeChartMod = fv?.ss ? chartModule(fv.ss) : null
      return v.factViewHtml({
        current: state.current,
        fv,
        ssModule,
        layout,
        esc, text, truncate,
        needLibraryHtml, flowError, syncBarHtml,
        workMods, activeChartMod,
        ssTableHtml: tableHtml,
        ssOutlineSideHtml: outlineSideHtml,
        ssTraceHtml: traceHtml,
        causalBodyHtml,
        causalSideHtml
      })
    },

    disposeChart() {
      // 令牌递增：取消还在等 ECharts 脚本的挂载，避免同一 host 上 init 两次
      chartToken += 1
      if (chartResize) {
        window.removeEventListener('resize', chartResize)
        chartResize = null
      }
      if (chartInstance) {
        try { chartInstance.dispose() } catch { /* DOM 已换掉，实例自会失效 */ }
        chartInstance = null
      }
      controller.disposeCausal()
    },

    /** 因果图的键盘监听与 DOM 生命周期（离开页签/切形态时随 disposeChart 释放）。 */
    disposeCausal() {
      if (causalKeyBound) {
        document.removeEventListener('keydown', causalKeyBound)
        causalKeyBound = null
      }
    },

    /** 主题从 :root 令牌取值——皮肤一换，重挂图表就跟着变（不在这里写死任何色值）。 */
    chartTheme() {
      const style = getComputedStyle(document.documentElement)
      const token = (name) => style.getPropertyValue(name).trim()
      return {
        bg: token('--bg'),
        // ECharts 的调色器不认 color-mix 表达式——热力图低端取 --soft（实色令牌）
        card: token('--soft'),
        ink: token('--ink'),
        ink2: token('--ink-2'),
        muted: token('--muted'),
        meta: token('--meta'),
        line: token('--line'),
        hair: token('--hair'),
        accent: token('--accent'),
        ok: token('--ok'),
        warn: token('--warn'),
        danger: token('--danger'),
        font: token('--sans') || 'sans-serif'
      }
    },

    async mountChart() {
      // OS-266：因果形态与图表形态共用这个挂载口（app.js 只认故事源页一个钩子）
      if (state.factView?.ss?.view === 'causal') return controller.mountCausal()
      controller.disposeCausal()
      const token = ++chartToken
      const host = document.getElementById('ss-chart')
      if (!host) return
      const fv = state.factView
      const v = views()
      if (!fv?.layout || fv.ss?.view !== 'chart' || !v) return
      const kind = v.ssChartKind(fv.ss.chart)
      if (fv.ss.chartError) {
        host.innerHTML = chartFallbackHtml(fv.layout, kind, fv.ss.chartError)
        return
      }
      try {
        const echarts = await loadEcharts()
        if (token !== chartToken || !host.isConnected || state.view !== 'dir:故事源' || state.factView !== fv) return
        const option = v.ssChartOption(fv.layout, kind, controller.chartTheme(), { esc })
        if (!option) {
          host.innerHTML = '<div class="ss-empty">这张图还没有数据——entry 事件流或章纲还没铺开。</div>'
          return
        }
        host.innerHTML = ''
        chartInstance = echarts.init(host, null, { renderer: 'canvas' })
        chartInstance.setOption(option)
        chartInstance.on('click', (params) => {
          const layout = fv.layout
          if (!layout) return
          const charts = layout.stats.charts
          let chapter = 0
          if (kind === 'curve') chapter = charts.curve[params.dataIndex]?.chapter
          else if (kind === 'foreshadow') chapter = Number(params.data?.chapter ?? params.value?.[0])
          else if (kind === 'heatmap') chapter = charts.heatmap.xChapters[params.value?.[0]]
          if (!chapter) return
          fv.ss.chapter = chapter
          fv.ss.openChapters[chapter] = true
          // 让 ECharts 先把 click 事件走完，再换 DOM（避免在自己的事件里 dispose 自己）
          setTimeout(() => { if (state.view === 'dir:故事源') render() }, 0)
        })
        chartResize = () => { chartInstance?.resize() }
        window.addEventListener('resize', chartResize)
      } catch (error) {
        fv.ss.chartError = text(error?.message || error)
        host.innerHTML = chartFallbackHtml(fv.layout, kind, fv.ss.chartError)
      }
    },

    /* ---------- OS-266 因果图：挂载、布局应用与手连边（点 A → 点 B 两步，Esc 取消）---------- */

    mountCausal() {
      const fv = state.factView
      if (!fv || fv.ss?.view !== 'causal') return
      causalState(fv)
      ensureCausal()
      if (!fv.causal?.graph) return
      controller.bindCausalKeys()
      controller.applyCausalLayout()
    },

    /** 测试/外部的公开入口（内部闭包 ensureCausal 的转发的同一份实现）。 */
    ensureCausal(force = false) { return ensureCausal(force) },

    bindCausalKeys() {
      if (causalKeyBound || typeof document === 'undefined') return
      causalKeyBound = (event) => {
        if (state.view !== 'dir:故事源') return
        const fv = state.factView
        if (!fv?.cg) return
        if (event.key === 'Escape') {
          if (fv.cg.linkFrom || fv.cg.selected || fv.cg.confirmEdge || fv.cg.ghost || fv.cg.dragEntry) {
            fv.cg.linkFrom = ''
            fv.cg.selected = ''
            fv.cg.confirmEdge = ''
            fv.cg.ghost = ''
            fv.cg.dragEntry = ''
            render()
          }
          return
        }
        if (event.key === 'Enter') {
          const nodeEl = event.target?.closest?.('.cg-node')
          if (nodeEl?.getAttribute('data-node-id')) {
            event.preventDefault()
            controller.causalNodeClick(nodeEl.getAttribute('data-node-id'))
          }
        }
      }
      document.addEventListener('keydown', causalKeyBound)
    },

    /** 把当前布局应用到 SVG。同一节点集只挪 transform（CSS transition 负责位移动画；
     *  prefers-reduced-motion 时浏览器直接跳变）；窗口/数据变了才整层重建。 */
    applyCausalLayout() {
      const fv = state.factView
      const cgv = causalViews()
      if (!cgv || !fv?.causal?.graph || fv.ss?.view !== 'causal') return
      const stage = document.getElementById('cg-stage')
      if (!stage) return
      const cg = causalState(fv)
      // computeCausalLayout 是本文件闭包里的纯函数（约 :119），不是 controller 的方法——
      // 此前写成 controller.computeCausalLayout 会抛 TypeError（页面矩阵 storysource-causal 实测）。
      const layout = computeCausalLayout(fv)
      if (!layout) return
      const svg = stage.querySelector('svg')
      const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html }
      const toolbar = document.getElementById('cg-toolbar')
      const nodeSetKey = `${fv.causal.key}|w${layout.windowCenter}|r${writtenUpToOf(fv)}`
      const fullKey = `${nodeSetKey}|${cg.mode}|sel${cg.selected}|lk${cg.linkFrom}`
      if (svg) {
        svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`)
        svg.setAttribute('width', String(layout.width))
        svg.setAttribute('height', String(layout.height))
      }
      if (stage.dataset.cgRendered === fullKey) {
        controller.scrollCausalStage(layout)
        return
      }
      if (stage.dataset.cgNodeSet === nodeSetKey && stage.dataset.cgRendered) {
        // 同一节点集（同数据同窗口）：只挪位置 → 位移动画；边与静态层重画
        const nodeMap = new Map(layout.nodeById)
        for (const g of stage.querySelectorAll('.cg-node')) {
          const n = nodeMap.get(g.getAttribute('data-node-id'))
          if (n) g.setAttribute('transform', cgv.cgNodeTransform(n))
        }
        set('cg-edges', cgv.cgEdgesHtml(layout, cg, { esc }))
        set('cg-axis', cgv.cgAxisHtml(layout, { esc }))
        set('cg-frontier', cgv.cgFrontierHtml(layout))
        if (toolbar) toolbar.innerHTML = cgv.cgToolbarHtml(cg, layout, { esc, text })
      } else {
        set('cg-frontier', cgv.cgFrontierHtml(layout))
        set('cg-lanes', cgv.cgLanesHtml(layout, { esc }))
        set('cg-axis', cgv.cgAxisHtml(layout, { esc }))
        set('cg-arcs', cgv.cgArcsHtml(layout, { esc }))
        set('cg-edges', cgv.cgEdgesHtml(layout, cg, { esc }))
        set('cg-ghosts', cgv.cgGhostsHtml(layout, cg, { esc }))
        set('cg-clocks', cgv.cgClocksHtml(layout, { esc }))
        set('cg-nodes', cgv.cgNodesHtml(layout, cg, { esc }))
        const zone = stage.parentElement?.querySelector('.cg-cards-zone')
        if (zone) zone.innerHTML = cgv.cgCardsHtml(layout, { esc })
        if (toolbar) toolbar.innerHTML = cgv.cgToolbarHtml(cg, layout, { esc, text })
      }
      stage.dataset.cgNodeSet = nodeSetKey
      stage.dataset.cgRendered = fullKey
      stage.dataset.cgMode = cg.mode
      controller.scrollCausalStage(layout)
    },

    /** 窗口滚动到当前中心章（窗口而非全图：视野跟人走）。 */
    scrollCausalStage(layout) {
      const stage = document.getElementById('cg-stage')
      if (!stage) return
      const cols = layout?.colByChapter ?? []
      const col = cols.find(([ch]) => ch === layout.windowCenter)
      const center = col ? col[1] : (cols.length ? cols[0][1] : 0)
      const target = Math.max(0, center - stage.clientWidth / 2 + 80)
      if (Math.abs(stage.scrollLeft - target) > 8) stage.scrollLeft = target
    },

    /** 节点点击：点第一节点进连线态（同时高亮它的上下游、其余 15%）；点同节点/Esc/空白复位；
     *  连线态下点第二节点 → 成环预检 → 写通道。 */
    causalNodeClick(id) {
      const fv = state.factView
      if (!fv?.causal?.graph) return
      const cg = causalState(fv)
      const node = (fv.causal.graph.nodes || []).find((n) => n.id === id)
      if (!node) return
      if (cg.linkFrom && cg.linkFrom !== id) return controller.attemptLink(cg.linkFrom, id)
      if (cg.linkFrom === id) {
        cg.linkFrom = ''
        cg.hint = ''
        render()
        return
      }
      cg.linkFrom = id
      cg.confirmEdge = ''
      cg.ghost = ''
      cg.hint = ''
      render()
    },

    /** 手连边第二步：前端成环预检（cgDetectCausalCycles，与后端 guardCausalCycles 双保险）→ 写通道落账。 */
    attemptLink(fromId, toId) {
      const fv = state.factView
      const cgv = causalViews()
      const cg = causalState(fv)
      const graph = fv.causal?.graph
      const nodeOf = (id) => (graph?.nodes || []).find((n) => n.id === id)
      const a = nodeOf(fromId)
      const b = nodeOf(toId)
      if (!cgv || !graph || !a || !b || a.kind !== 'event' || b.kind !== 'event') {
        cg.linkFrom = ''
        cg.hint = '手连边只能连「事件 → 事件」——悬念/时钟/账本不是 causal 边的端点。'
        render()
        return
      }
      const proposed = { ...graph, edges: [...(graph.edges || []), { id: '__proposed__', kind: 'causes', from: a.id, to: b.id }] }
      const cycle = cgv.cgDetectCausalCycles(proposed)
      if (!cycle.ok) {
        cg.linkFrom = ''
        cg.hint = `连不上：这条边会成环（${cycle.cycles[0].map((id) => cgTruncForHint(id)).join(' → ')}）。没有写入。`
        cg.shake = toId
        render()
        setTimeout(() => {
          const current = state.factView
          if (current?.cg) current.cg.shake = ''
          if (state.view === 'dir:故事源') render()
        }, 700)
        return
      }
      controller.writeCauseEdge(a, b)
    },

    /** OS-272 设计板：种一个 planned 伏笔（未来区目标章，>写作前沿）。
     *  后端 /api/fact/design/write 走 fact 写三件套；planned 独立键不改 status 枚举。 */
    async seedPlanned() {
      const fv = state.factView
      const cg = causalState(fv)
      if (typeof document !== 'undefined') {
        cg.seedName = document.getElementById('cg-seed-name')?.value || ''
        const sel = document.getElementById('cg-seed-chapter')
        cg.seedChapter = Number(sel?.value) || 0
      }
      const name = text(cg.seedName).trim()
      const chapter = Number(cg.seedChapter)
      if (!name) { cg.designHint = '先填伏笔名，再点种债——没有名字不会写盘。'; render(); return }
      if (!Number.isInteger(chapter) || chapter <= writtenUpToOf(fv)) {
        cg.designHint = '目标章必须在写作前沿之后（未来区）——已写区不能种计划债。'
        render(); return
      }
      cg.designHint = '正在种计划伏笔…'
      render()
      try {
        const payload = await api('/api/fact/design/write', {
          method: 'POST',
          body: JSON.stringify({ root: state.current.path, bookId: fv.bookId, op: 'seed', name, chapter, writtenUpTo: writtenUpToOf(fv) })
        })
        cg.seedName = ''
        cg.designHint = `已种「${cgTruncForHint(name)}」到第 ${chapter} 章${payload?.revision ? `（revision ${payload.revision}，已备份）` : ''}——下一章备课包会列出。`
        await controller.load(true)
        render()
        controller.ensureCausal(true)
      } catch (error) {
        cg.designHint = `种债失败：${text(error?.message || error)}——没有写入。`
        render()
      }
    },

    /** OS-272 设计板：拖计划债改挂载章。后端双拒（planned!==true / chapter<=writtenUpTo）。 */
    async movePlanned(entryId, chapter) {
      const fv = state.factView
      const cg = causalState(fv)
      if (!Number.isInteger(chapter) || chapter <= writtenUpToOf(fv)) {
        cg.designHint = `第 ${chapter} 章属于已写区——计划事件不能拖进已写区，没有写入。`
        render(); return
      }
      cg.designHint = '正在改挂载章…'
      render()
      try {
        const payload = await api('/api/fact/design/write', {
          method: 'POST',
          body: JSON.stringify({ root: state.current.path, bookId: fv.bookId, op: 'move', entryId, chapter, writtenUpTo: writtenUpToOf(fv) })
        })
        cg.designHint = `已把计划伏笔移到第 ${chapter} 章${payload?.revision ? `（revision ${payload.revision}，已备份）` : ''}。`
        await controller.load(true)
        render()
        controller.ensureCausal(true)
      } catch (error) {
        cg.designHint = `拖拽失败：${text(error?.message || error)}——没有写入。`
        render()
      }
    },

    /** 写通道：整书条目读全 → 目标事件的 causes 追加来源引用 → /api/fact/entries/import
     *  （writeFactFile 单实现：原子写＋operationId 幂等＋recordChange 留痕；可逆性由 changelog 兜底，
     *  本通道无 .history 备份——OS-267/272 的 increment/design 写通道才有 .history）。 */
    async writeCauseEdge(fromNode, toNode) {
      const fv = state.factView
      const cg = causalState(fv)
      cg.linkFrom = ''
      cg.hint = '正在写因果边…'
      render()
      try {
        const entries = await controller.loadAllBookEntries(fv.bookId)
        const target = findEntryForNode(entries, toNode)
        if (!target) throw new Error('整书条目里找不到目标事件所在条目')
        const bucket = causeBucketOf(target, toNode)
        if (!bucket) throw new Error('目标节点不是可挂 causes 的事件')
        bucket.causes = Array.isArray(bucket.causes) ? bucket.causes : []
        if (bucket.causes.includes(fromNode.id)) throw new Error('这条因果边已经存在')
        bucket.causes.push(fromNode.id)
        const payload = await api('/api/fact/entries/import', {
          method: 'POST',
          body: JSON.stringify({
            root: state.current.path,
            bookId: fv.bookId,
            ...(fv.book?.title ? { title: fv.book.title } : {}),
            entries: entries.map(stripProjection),
            operationId: `cg-link-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
          })
        })
        cg.hint = `已连「${cgTruncForHint(fromNode.label)}」→「${cgTruncForHint(toNode.label)}」${payload?.revision ? `（revision ${payload.revision}，已备份）` : ''}`
        await controller.load(true)
        render()
        controller.ensureCausal(true)
      } catch (error) {
        cg.hint = `连线失败：${text(error?.message || error)}——没有写入。`
        render()
      }
    },

    /** 删边：causes 存在目标事件上——摘掉来源引用，同样走整书替换写通道。 */
    async deleteEdgeById(edgeId) {
      const fv = state.factView
      const cg = causalState(fv)
      const edge = (fv.causal?.graph?.edges || []).find((e) => e.id === edgeId)
      cg.confirmEdge = ''
      if (!edge || edge.kind !== 'causes') { render(); return }
      cg.hint = '正在删除因果边…'
      render()
      try {
        const entries = await controller.loadAllBookEntries(fv.bookId)
        const toNode = (fv.causal.graph.nodes || []).find((n) => n.id === edge.to)
        const target = toNode ? findEntryForNode(entries, toNode) : null
        if (!target || !toNode) throw new Error('整书条目里找不到这条边的目标事件')
        const bucket = causeBucketOf(target, toNode)
        const list = Array.isArray(bucket?.causes) ? bucket.causes : []
        const at = list.indexOf(edge.from)
        if (at < 0) throw new Error('条目里已经没有这条引用（可能已被别处改过）——刷新后再试')
        list.splice(at, 1)
        bucket.causes = list
        await api('/api/fact/entries/import', {
          method: 'POST',
          body: JSON.stringify({
            root: state.current.path,
            bookId: fv.bookId,
            ...(fv.book?.title ? { title: fv.book.title } : {}),
            entries: entries.map(stripProjection),
            operationId: `cg-unlink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
          })
        })
        cg.hint = '已删除这条因果边（已备份）。'
        await controller.load(true)
        render()
        controller.ensureCausal(true)
      } catch (error) {
        cg.hint = `删除失败：${text(error?.message || error)}——没有写入。`
        render()
      }
    },

    /** 整书条目读全（分页累加到 total）——手连边是整书替换写，漏页＝丢别人的条目，绝不允许。 */
    async loadAllBookEntries(bookId) {
      const root = state.current.path
      const q = `root=${encodeURIComponent(root)}&bookId=${encodeURIComponent(bookId)}`
      const first = await api(`/api/fact/entries?${q}&limit=500`)
      const total = Number(first?.total) || 0
      const entries = [...(first?.entries || [])]
      while (entries.length < total) {
        const page = await api(`/api/fact/entries?${q}&limit=500&offset=${entries.length}`)
        const list = Array.isArray(page?.entries) ? page.entries : []
        if (!list.length) throw new Error(`条目分页中断（${entries.length}/${total}）——放弃写入，不静默丢条目`)
        entries.push(...list)
      }
      return entries
    },

    /** 故事源的右栏关联点击：先在世界书索引里找同名条目，找不到就落到搜索词。 */
    openReference(name) {
      const wanted = text(name).trim()
      if (!wanted) return
      const jump = () => {
        const hit = findReferenceByRef(wanted)
        if (hit) {
          state.reference.activePath = hit.path
          if (state.view !== 'worldbook') go('worldbook')
          openReference(hit.path)
          return
        }
        state.reference.q = wanted
        if (state.view !== 'worldbook') go('worldbook')
        else render()
      }
      if (state.reference.loaded) jump()
      else loadReferences().then(jump).catch(() => {})
    },

    clickTarget(event) {
      return event.target.closest?.(SS_CLICK_SELECTOR) || null
    },

    /** 故事源内部的全部点击（形态/层/条/章/图/折叠/关联/辐射/因果图）。 */
    click(target) {
      const fv = state.factView
      if (!fv?.ss) return
      const ss = fv.ss
      const ds = target.dataset || {}
      /* OS-266 因果图动作（在形态动作之前接住——属性名不与 ss-* 冲突）。 */
      if (ds.cgMode !== undefined || ds.cgChapter !== undefined || ds.cgNode !== undefined
        || ds.cgEdge !== undefined || ds.cgGhost !== undefined || ds.cgDel !== undefined || ds.cgCancel !== undefined
        || ds.cgBlank !== undefined || ds.cgSeed !== undefined || ds.cgDropChapter !== undefined) {
        const cg = causalState(fv)
        if (ds.cgBlank !== undefined) {
          // 点空白复位：连线态/幽灵/删边确认全部清掉
          if (cg.linkFrom || cg.ghost || cg.confirmEdge || cg.dragEntry) {
            cg.linkFrom = ''
            cg.ghost = ''
            cg.confirmEdge = ''
            cg.dragEntry = ''
            cg.hint = ''
            render()
          }
          return
        }
        if (ds.cgMode !== undefined) {
          const cgv = causalViews()
          if (cgv && cgv.CG_MODES.includes(ds.cgMode)) {
            cg.mode = ds.cgMode
            cg.shake = ''
            controller.applyCausalLayout()
          }
          return
        }
        if (ds.cgSeed !== undefined) {
          controller.seedPlanned()
          return
        }
        if (ds.cgDropChapter !== undefined) {
          // OS-272 拖拽落点：只有先选中了 planned 节点才落章；已写事件前端不给拖把，这里再拒一次。
          const entryId = text(cg.dragEntry).trim()
          if (!entryId) {
            cg.designHint = '先点一个带 ⋮⋮ 的计划伏笔，再点目标章的落点。'
            render()
            return
          }
          cg.dragEntry = ''
          controller.movePlanned(entryId, Number(ds.cgDropChapter))
          return
        }
        if (ds.cgChapter !== undefined) {
          cg.chapterSet = true
          cg.chapter = Number(ds.cgChapter) || 0
          render()
          return
        }
        if (ds.cgGhost !== undefined) {
          cg.ghost = cg.ghost === ds.cgGhost ? '' : ds.cgGhost
          render()
          return
        }
        if (ds.cgDel !== undefined) {
          controller.deleteEdgeById(ds.cgDel)
          return
        }
        if (ds.cgCancel !== undefined) {
          cg.confirmEdge = ''
          render()
          return
        }
        if (ds.cgEdge !== undefined) {
          cg.confirmEdge = ds.cgEdge
          cg.ghost = ''
          render()
          return
        }
        if (ds.cgNode !== undefined) {
          // OS-272 设计板：点带 ⋮⋮ 的计划伏笔＝拿起（进拖拽态），不进连线态；点其他照旧。
          if (cg.mode === 'design') {
            const node = (fv.causal?.graph?.nodes || []).find((n) => n.id === ds.cgNode)
            if (node?.planned === true) {
              cg.dragEntry = ds.cgNode
              cg.linkFrom = ''
              cg.ghost = ''
              cg.designHint = `已拿起「${cgTruncForHint(node.label || ds.cgNode)}」——点未来区的目标章落点完成拖拽，Esc 取消。`
              render()
              return
            }
            cg.dragEntry = ''
          }
          controller.causalNodeClick(ds.cgNode)
          return
        }
        return
      }
      if (ds.ssView !== undefined) {
        ss.view = ds.ssView
        ss.chartError = ''
        if (ss.view !== 'chart') controller.disposeChart()
        render()
        return
      }
      if (ds.ssLayer !== undefined) {
        ss.layer = ds.ssLayer
        render()
        return
      }
      if (ds.ssChapter !== undefined) {
        const chapter = Number(ds.ssChapter)
        ss.chapter = chapter
        ss.entryId = ''
        ss.openChapters[chapter] = ss.openChapters[chapter] !== true
        render()
        return
      }
      if (ds.ssEntry !== undefined) {
        ss.entryId = ds.ssEntry
        const meta = fv.layout?.tree?.entryIndex?.[ds.ssEntry]
        if (meta) {
          ss.chapter = meta.chapter
          ss.openChapters[meta.chapter] = true
        }
        render()
        return
      }
      if (ds.ssChart !== undefined) {
        ss.chart = ds.ssChart
        ss.chartError = ''
        render()
        return
      }
      if (ds.ssGotoWrite !== undefined) {
        jumpToWriteChapter(Number(ds.ssGotoWrite))
        return
      }
      if (ds.ssFold !== undefined) {
        ss.folded[ds.ssFold] = ss.folded[ds.ssFold] !== true
        render()
        return
      }
      if (ds.ssClose !== undefined) {
        ss.closed[ds.ssClose] = true
        render()
        return
      }
      if (ds.ssOpen !== undefined) {
        ss.closed[ds.ssOpen] = false
        render()
        return
      }
      if (ds.ssRef !== undefined) {
        controller.openReference(ds.ssRef)
        return
      }
      if (ds.ssRadiate !== undefined) {
        if (ds.ssRadiate === 'chart') {
          ss.view = 'chart'
          ss.chart = 'plot-curve'
          ss.chartError = ''
          render()
        } else if (ds.ssRadiate === 'deduce') {
          go('roleplay')
        } else {
          go('chapters')
        }
        return
      }
      if (ds.ssRetryChart !== undefined) {
        ss.chartError = ''
        controller.mountChart()
      }
    },

    change(target) {
      if (target.id === 'ss-book' && state.view === 'dir:故事源') {
        controller.load(true, target.value)
        return true
      }
      return false
    },

    input(target) {
      if (target.id !== 'ss-search' || state.view !== 'dir:故事源') return false
      const fv = state.factView
      const v = views()
      if (!fv?.layout || !fv.ss || !v) return true
      fv.ss.q = target.value
      const region = document.getElementById('ss-table-region')
      if (region) region.innerHTML = tableHtml(fv.layout, fv.ss)
      const count = document.getElementById('ss-board-count')
      if (count) count.textContent = `${v.ssFilteredRows(fv.layout, fv.ss, text).length} / ${fv.layout.stats.entries} 条`
      return true
    }
  }

  return controller
}
