/** 故事源工作台控制器（OS-275 自 app.js 迁出；零模块间 import，依赖由 app.js 注入）。 */

const SS_CLICK_SELECTOR = '[data-ss-view], [data-ss-layer], [data-ss-entry], [data-ss-chapter], [data-ss-chart], [data-ss-fold], [data-ss-close], [data-ss-open], [data-ss-ref], [data-ss-radiate], [data-ss-retry-chart], [data-ss-goto-write]'

export function createStorySourceController(scope) {
  const {
    state, api, render, esc, text, truncate, go,
    needLibraryHtml, flowError, syncBarHtml, loadSyncCheck,
    analyzeModulesFor, findReferenceByRef, openReference, loadReferences,
    jumpToWriteChapter, loadEcharts, ensureStorySourceModule,
    workbenchViews: getWorkbenchViews,
    storySourceViews: getViews
  } = scope

  let ssModule = null
  let chartInstance = null
  let chartResize = null
  let chartToken = 0

  const views = () => getViews?.()
  const wbViews = () => getWorkbenchViews?.()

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
        ssTraceHtml: traceHtml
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
      controller.disposeChart()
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

    /** 故事源内部的全部点击（形态/层/条/章/图/折叠/关联/辐射）。 */
    click(target) {
      const fv = state.factView
      if (!fv?.ss) return
      const ss = fv.ss
      const ds = target.dataset || {}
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
