/** 故事源纯视图与图表配置（OS-275 自 app.js 迁出；零模块间 import，依赖由控制器注入）。 */

export const SS_CHART_KIND = Object.freeze({
  'plot-curve': 'curve',
  'foreshadow-audit': 'foreshadow',
  'plot-density': 'heatmap',
  timeline: 'timeline'
})

export function freshFactView() {
  return {
    root: '', bookId: '', pickBookId: '', book: null, revision: 0,
    loaded: false, loading: false, error: '', entriesError: '',
    curve: null, graph: null, books: [], entries: [], layers: {}, total: 0,
    warnings: [], truncated: false, layout: null,
    // OS-266：因果图视图态（cg）与只读图数据（causal）——内存视图，界面持久态照旧落库内 ui-state。
    cg: null, causal: null,
    ss: {
      view: 'outline', layer: 'all', q: '', entryId: '', chapter: 0,
      chart: 'plot-curve', openChapters: {}, folded: {}, closed: {},
      chartError: ''
    }
  }
}

/** 嵌套槽位值拍平成人话（OS-66 补）：structure={main:...,subplot:...} 这类对象逐键展开。 */
export function fvFlatten(value, depth = 0, text = String) {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.map((item) => fvFlatten(item, depth + 1, text)).filter(Boolean).join('；')
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([k, v]) => `${k}：${fvFlatten(v, depth + 1, text)}`)
      .filter((line) => line.trim().length > 2)
      .join('；')
  }
  return text(value)
}

/** 故事源数据装配：storySource.mjs 的纯函数只认 entries ＋ wiki 章纲。 */
export function ssWikiOf(fv) {
  return {
    chapterSummaries: (fv?.curve?.chapters || []).map((chapter) => ({
      chapter: chapter.no,
      title: chapter.title,
      summary: chapter.summary,
      function: chapter.function,
      emotion: chapter.emotion,
      beats: chapter.beats,
      events: chapter.events,
      foreshadows: chapter.foreshadows
    })),
    // OS-74：伏笔明细（含 plantedAt/payoffAt/status）——伏笔回收图靠它画埋-收连线
    foreshadows: Array.isArray(fv?.curve?.foreshadows) ? fv.curve.foreshadows : []
  }
}

export function ssChartKind(id) {
  if (SS_CHART_KIND[id]) return SS_CHART_KIND[id]
  return ['curve', 'foreshadow', 'heatmap', 'timeline'].includes(id) ? id : 'curve'
}

export function ssSelectedEntry(layout, ss) {
  if (!layout || !ss?.entryId) return null
  return layout.tree.byKey?.[ss.entryId] || null
}

/** 条目短名：剧情条目用「段N · 首事件」；其余用 name。 */
export function ssEntryLabel(entry, { text, truncate }) {
  const name = text(entry?.name).trim()
  if (text(entry?.layer) === 'plot') {
    const segment = Number(entry?.provenance?.segmentIndex) || 0
    const first = text(entry?.events?.[0]?.content).replace(/\s+/gu, ' ').trim()
    if (segment) return first ? `段${segment} · ${truncate(first, 20)}` : `段${segment}`
  }
  return name || '(未命名)'
}

export function ssLayerLabel(value, ssModule, text) {
  const key = text(value).trim().toLowerCase()
  return ssModule?.STORY_LAYER_LABELS?.[key] || (key || '其他')
}

export function ssLayerClass(value, text) {
  const key = text(value).trim().toLowerCase()
  return ['plot', 'character', 'worldview'].includes(key) ? key : 'other'
}

export function ssAlignLabel(alignment) {
  return alignment === 'approximate' ? '对齐近似' : '对齐精确'
}

export function ssFilteredRows(layout, ss, text) {
  const q = text(ss.q).trim().toLowerCase()
  return layout.board.rows.filter((row) => {
    if (ss.layer !== 'all' && row.layer !== ss.layer) return false
    if (!q) return true
    return text(row.name).toLowerCase().includes(q) || text(row.cast).toLowerCase().includes(q)
  })
}

export function ssLayerSideHtml(layout, ss, { ssModule, esc, text }) {
  const layers = layout.stats.layers
  const entries = [{ key: 'all', label: '全部', n: layout.stats.entries }]
  for (const key of ['plot', 'character', 'worldview', 'other']) {
    if (!layers[key]) continue
    entries.push({ key, label: ssLayerLabel(key, ssModule, text), n: layers[key] })
  }
  const rows = entries.map((item) => `<button class="ss-layer${ss.layer === item.key ? ' on' : ''}" data-ss-layer="${item.key}">
    <span class="ss-layer-dot ${item.key}"></span>
    <span>${esc(item.label)}</span>
    <span class="n">${item.n}</span>
  </button>`).join('')
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>按层筛选</h3><span class="sub">${layout.stats.entries} 条</span></div>
    <div class="ss-layers">${rows}</div>
  </section>`
}

export function ssChartSideHtml(layout, ss, { mods, current, esc }) {
  const rows = mods.map((mod) => `<button class="ss-chart-btn${current?.id === mod.id ? ' on' : ''}" data-ss-chart="${esc(mod.id)}">
    ${esc(mod.label)}<span class="sub">${esc(mod.hint || '')}</span>
  </button>`).join('')
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>分析模块</h3><span class="sub">${mods.length} 个 · 可插拔</span></div>
    <div class="ss-chart-list">${rows || '<p class="ss-side-note">分析模块装载中…</p>'}</div>
    <p class="ss-side-note">列表来自分析模块注册表；图色取自 :root 令牌，换皮肤后重绘。</p>
  </section>`
}

/** 因果形态占位（渲染器未注入＝视图模块装载中；真正的画面在 views/causalGraphViews.mjs，经控制器注入）。 */
export function ssCausalSideHtml() {
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>因果 · 读数</h3><span class="sub">装载中…</span></div>
    <p class="ss-side-note">因果图视图模块正在装载…</p>
  </section>`
}

export function ssCausalBodyHtml() {
  return `<section class="surface-card ss-card ss-main-card">
    <div class="ss-card-head"><h3>因果</h3><span class="sub">装载中…</span></div>
    <div class="loading">因果图视图模块正在装载…</div>
  </section>`
}

/** 图表形态的主体：模块切换条 + 选中模块的 render()。 */
export function ssModuleBodyHtml(layout, ss, { fv, mods, mod, esc, text }) {
  if (!mods.length) {
    return `<section class="surface-card ss-card ss-main-card">
      <div class="ss-card-head"><h3>分析模块</h3><span class="sub">装载中…</span></div>
      <div class="loading">正在装载分析模块…</div>
    </section>`
  }
  if (!mod) return '<section class="surface-card ss-card ss-main-card"><div class="ss-empty">没有可用的作品级分析模块。</div></section>'
  if (ss.chart !== mod.id) ss.chart = mod.id
  const tabs = mods.map((item) => `<button class="ss-tab${item.id === mod.id ? ' on' : ''}" data-ss-chart="${esc(item.id)}">${esc(item.label)}</button>`).join('')
  let body
  try {
    const result = mod.run({ entries: fv?.entries || [], wiki: ssWikiOf(fv), layout })
    body = mod.render(result, { plot: true })
  } catch (error) {
    body = `<div class="ss-empty">${esc(text(error?.message || error))}</div>`
  }
  return `<section class="surface-card ss-card ss-main-card">
    <div class="ss-card-head"><h3>${esc(mod.label)}</h3><span class="sub">${esc(mod.hint || '')}</span></div>
    <div class="ss-tabs ss-module-tabs">${tabs}</div>
    <div class="ss-module-body">${body}</div>
  </section>`
}

export function ssPlotBody(entry, { esc, text }) {
  const events = Array.isArray(entry.events) ? entry.events : []
  const list = events.map((event, index) => `<article class="ss-event">
    <div class="ss-event-head">
      <span class="ss-event-no">#${esc(event.index ?? index + 1)}</span>
      ${text(event.who).trim() ? `<span class="ss-event-who">${esc(event.who)}</span>` : ''}
      ${text(event.channel).trim() ? `<span class="ss-event-channel">${esc(event.channel)}</span>` : ''}
    </div>
    <p class="ss-event-text">${esc(event.content)}</p>
  </article>`).join('')
  return list || '<div class="ss-empty">这条剧情条目还没有事件流。</div>'
}

export function ssCharacterBody(entry, { esc, text }) {
  const anchors = entry.anchors && typeof entry.anchors === 'object' ? entry.anchors : {}
  const traits = Array.isArray(entry.traits) ? entry.traits : []
  const aliases = Array.isArray(entry.aliases) ? entry.aliases : []
  const lines = (title, values) => {
    const list = Array.isArray(values) ? values.filter(Boolean) : []
    if (!list.length) return ''
    return `<h4 class="ss-subhead">${esc(title)} <span>${list.length}</span></h4>
      <div class="ss-anchor-list">${list.map((value) => `<blockquote class="ss-anchor">${esc(value)}</blockquote>`).join('')}</div>`
  }
  return `${text(entry.identity).trim() ? `<p class="ss-prose">${esc(entry.identity)}</p>` : ''}
    ${traits.length ? `<div class="ss-chip-row"><span class="ss-field-k">特质</span>${traits.map((trait) => `<span class="ss-chip">${esc(trait)}</span>`).join('')}</div>` : ''}
    ${text(entry.personality).trim() ? `<p class="ss-prose">${esc(entry.personality)}</p>` : ''}
    ${aliases.length ? `<div class="ss-chip-row"><span class="ss-field-k">别名</span>${aliases.map((alias) => `<span class="ss-chip">${esc(alias)}</span>`).join('')}</div>` : ''}
    ${lines('台词锚点', anchors.speech)}
    ${lines('行为锚点', anchors.behavior)}
    ${lines('内心锚点', anchors.inner)}
    ${!anchors.speech?.length && !anchors.behavior?.length && !anchors.inner?.length ? '<div class="ss-empty">这位角色还没有台词/行为锚点。</div>' : ''}`
}

export function ssFieldBody(entry, { esc, text }) {
  const skip = new Set(['schema', 'id', 'layer', 'name', 'status', 'domain', 'sources', 'provenance', 'fingerprint', 'events', 'relations', 'anchors', 'aliases', 'notes'])
  const fields = Object.entries(entry).filter(([key, value]) => {
    if (skip.has(key) || key === '_storyKey') return false
    if (value === null || value === undefined || value === '') return false
    if (Array.isArray(value) && !value.length) return false
    return true
  })
  if (!fields.length) return '<div class="ss-empty">这条条目还没有可展示的字段。</div>'
  return `<div class="ss-fields">${fields.map(([key, value]) => `<div class="ss-field">
    <span class="ss-field-k">${esc(key)}</span>
    <span class="ss-field-v">${esc(fvFlatten(value, 0, text))}</span>
  </div>`).join('')}</div>`
}

export function ssEntryDetailHtml(entry, layout, { ssModule, esc, text, truncate }) {
  const meta = layout.tree.entryIndex[entry._storyKey] || {}
  const layer = text(entry.layer)
  const notes = text(entry.notes).trim()
  const body = layer === 'plot'
    ? ssPlotBody(entry, { esc, text })
    : (layer === 'character' ? ssCharacterBody(entry, { esc, text }) : ssFieldBody(entry, { esc, text }))
  return `<div class="ss-detail-head">
      <span class="ss-chip layer-${ssLayerClass(layer, text)}">${esc(ssLayerLabel(layer, ssModule, text))}</span>
      <h2>${esc(ssEntryLabel(entry, { text, truncate }))}</h2>
      <span class="ss-align ${meta.alignment === 'approximate' ? 'approximate' : ''}">${esc(ssAlignLabel(meta.alignment))}</span>
    </div>
    <div class="ss-meta-line">
      <span>第 ${meta.chapter || '—'} 章${meta.chapterTitle ? `「${esc(meta.chapterTitle)}」` : ''}</span>
      <span>${esc(meta.beat || '—')}</span>
      <span>状态 ${esc(entry.status || '—')}</span>
      <span>${(entry.sources || []).length} 条溯源</span>
      <span>${(entry.events || []).length} 事件</span>
    </div>
    ${body}
    ${notes ? `<div class="ss-note"><b>备注</b>${esc(notes)}</div>` : ''}`
}

export function ssChapterOverviewHtml(chapter, { esc }) {
  return `<div class="ss-detail-head">
      <span class="ss-chip">第 ${chapter.chapter} 章</span>
      <h2>${esc(chapter.title || `第${chapter.chapter}章`)}</h2>
      ${chapter.function ? `<span class="ss-tag">${esc(chapter.function)}</span>` : ''}
      ${chapter.emotion ? `<span class="ss-tag emo">${esc(chapter.emotion)}</span>` : ''}
    </div>
    <div class="ss-meta-line">
      <span>${chapter.beats.length} 段</span>
      <span>${chapter.entries.length} 条目</span>
      <span>${chapter.eventCount} 事件</span>
      <span>${chapter.exact} 条精确 · ${chapter.approximate} 条近似</span>
    </div>
    ${chapter.summary ? `<p class="ss-ch-summary">${esc(chapter.summary)}</p>` : '<p class="ss-ch-summary empty">这一章还没有摘要——跑 enrich 会补。</p>'}
    <div class="ss-callout">左侧点一条条目，中栏换成它的详情（剧情=事件流 / 角色=台词·行为锚点 / 世界观=字段表）。</div>`
}

export function ssBookOverviewHtml(fv, layout, { esc }) {
  const title = fv.book?.title || fv.curve?.title || fv.bookId || '这本书'
  return `<div class="ss-detail-head"><h2>《${esc(title)}》</h2><span class="ss-align ${layout.stats.alignment === 'approximate' ? 'approximate' : ''}">${esc(ssAlignLabel(layout.stats.alignment))}</span></div>
    <p class="ss-prose">这是 Fact 链的可视化工作面：左栏按章／层／图切换，中栏读条目，右栏看溯源、世界书关联与扮演/分析消费点。</p>
    <div class="ss-stat-grid">
      <div class="ss-stat"><b>${layout.stats.entries}</b><span>条目</span></div>
      <div class="ss-stat"><b>${layout.stats.events}</b><span>事件</span></div>
      <div class="ss-stat"><b>${layout.stats.chapters}</b><span>章</span></div>
      <div class="ss-stat"><b>${layout.stats.sources}</b><span>溯源</span></div>
    </div>
    <div class="ss-callout">${layout.stats.approximate ? `有 ${layout.stats.approximate} 条只能按段号近似归章——页头标了「对齐近似」。` : '章号来自 provenance.chapters，全部精确对齐。'} 左侧选一章或一条条目开始。</div>`
}

export function ssNavHtml(ss) {
  const groups = [
    { key: 'ledger', label: '翻账本', items: [['outline', '大纲'], ['board', '表格']] },
    { key: 'structure', label: '看结构', items: [['chart', '图表'], ['causal', '因果']] }
  ]
  const blocks = groups.map((group) => {
    const tabs = group.items
      .map(([key, label]) => `<button class="ss-tab${ss.view === key ? ' on' : ''}" data-ss-view="${key}">${label}</button>`)
      .join('')
    return `<div class="ss-nav-group" data-ss-nav-group="${group.key}">
      <div class="ss-nav-label">${group.label}</div>
      <div class="ss-tabs">${tabs}</div>
    </div>`
  }).join('')
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>形态</h3><span class="sub">翻账本 · 看结构</span></div>
    <div class="ss-nav-groups">${blocks}</div>
  </section>`
}

export function factViewHtml(ctx) {
  const {
    current, fv, ssModule, layout,
    esc, text, truncate,
    needLibraryHtml, flowError, syncBarHtml,
    workMods, activeChartMod,
    ssTableHtml, ssOutlineSideHtml, ssTraceHtml,
    causalBodyHtml, causalSideHtml
  } = ctx
  const headKick = `<div class="kick">${esc(current?.name || '')} / 故事源</div>`
  if (!current) return needLibraryHtml()
  if (!ssModule) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1></div><div class="loading">正在装载故事源…</div>`
  }
  if (!fv) return `<div class="doc-head">${headKick}<h1>故事源</h1></div><div class="loading">…</div>`
  if (fv.loading && !fv.loaded) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1><div class="doc-meta"><span class="b">Fact 链</span><span>正在读条目与章纲…</span></div></div><div class="loading">正在读 Fact 链…</div>`
  }
  if (fv.error && !fv.loaded) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1></div>${flowError(fv.error)}`
  }
  if (fv.entriesError && ssModule.isFactUnreadableError(fv.entriesError)) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1><div class="doc-meta"><span class="b">Fact 链</span><span>故事源档读不出来</span></div></div><div class="warn-box">${esc(ssModule.factUnreadableText(fv.entriesError))}——这不是「还没有故事源」：故事源/ 下有档但读不出来，修好档或删掉坏档再回来。</div>`
  }
  if (fv.entriesError && !ssModule.isFactEmptyError(fv.entriesError)) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1><div class="doc-meta"><span class="b">Fact 链</span><span>条目读不了</span></div></div>${flowError(`条目读不了：${text(fv.entriesError?.message || fv.entriesError)}`)}`
  }
  if (!fv.loaded) return `<div class="doc-head">${headKick}<h1>故事源</h1></div><div class="loading">…</div>`
  if (!fv.entries.length) {
    return `<div class="doc-head">${headKick}<h1>故事源</h1><div class="doc-meta"><span class="b">Fact 链</span><span>还没有条目</span></div>${syncBarHtml()}</div>
      <div class="empty-state"><h2>还没有故事源</h2>
      <p>故事源/ 目录下没有可读的 fact 条目（或这本书只有章纲没有条目）。先在「世界书/条目」侧产出条目，跑一次 enrich，再回来。</p></div>`
  }
  if (!layout) return `<div class="doc-head">${headKick}<h1>故事源</h1></div><div class="loading">正在排版…</div>`

  const ss = fv.ss
  const stats = layout.stats
  const title = fv.book?.title || fv.curve?.title || fv.bookId || '未命名'
  const bookOptions = (fv.books || []).map((book) => `<option value="${esc(book.bookId)}"${book.bookId === fv.bookId ? ' selected' : ''}>${esc(book.title || book.bookId)}${book.error ? '（坏档）' : ''}</option>`).join('')
  const currentListed = (fv.books || []).some((book) => book.bookId === fv.bookId)
  const currentOption = fv.bookId && !currentListed ? `<option value="${esc(fv.bookId)}" selected>${esc(fv.bookId)}</option>` : ''
  const pickOptions = `<option value=""${fv.bookId ? '' : ' selected'}>最新（自动）</option>${currentOption}${bookOptions}`
  const head = `<div class="doc-head ss-doc-head">
      ${headKick}
      <h1>故事源</h1>
      <div class="doc-meta">
        <span class="b">Fact 链</span>
        <span>《${esc(title)}》${fv.revision ? ` · revision ${fv.revision}` : ''}</span>
        <select class="select" id="ss-book" title="换一本故事源数据">${pickOptions}</select>
        <span class="ss-align ${stats.alignment === 'approximate' ? 'approximate' : ''}">${esc(ssAlignLabel(stats.alignment))}</span>
        <span class="count">${stats.entries} 条目 · ${stats.chapters} 章 · ${stats.events} 事件</span>
        ${fv.truncated ? `<span class="count">只读了前 ${fv.entries.length} / ${fv.total} 条</span>` : ''}
        ${fv.warnings.length ? `<span class="count">${fv.warnings.length} 条读档警告</span>` : ''}
      </div>
      ${syncBarHtml()}
    </div>`

  // 默认展开第一段有内容的章；选中条目所在章保持展开
  if (!Object.keys(ss.openChapters).length) {
    const first = layout.tree.chapters.find((chapter) => chapter.beats.length) || layout.tree.chapters[0]
    if (first) ss.openChapters[first.chapter] = true
  }
  const selected = ssSelectedEntry(layout, ss)
  if (selected) {
    const meta = layout.tree.entryIndex[selected._storyKey]
    if (meta) ss.openChapters[meta.chapter] = true
  } else if (ss.chapter) {
    ss.openChapters[ss.chapter] = true
  }

  const left = `<aside class="ss-col ss-left">
    ${ssNavHtml(ss)}
    ${ss.view === 'outline' ? ssOutlineSideHtml(layout, ss) : ''}
    ${ss.view === 'board' ? ssLayerSideHtml(layout, ss, { ssModule, esc, text }) : ''}
    ${ss.view === 'chart' ? ssChartSideHtml(layout, ss, { mods: workMods, current: activeChartMod, esc }) : ''}
    ${ss.view === 'causal' ? (causalSideHtml ? causalSideHtml(fv) : ssCausalSideHtml()) : ''}
  </aside>`

  let middle
  if (ss.view === 'board') {
    const count = ssFilteredRows(layout, ss, text).length
    const layerTabs = ['all', 'plot', 'character', 'worldview', 'other']
      .filter((key) => key === 'all' || layout.stats.layers[key])
      .map((key) => `<button class="ss-tab${ss.layer === key ? ' on' : ''}" data-ss-layer="${key}">${key === 'all' ? '全部' : esc(ssLayerLabel(key, ssModule, text))} ${key === 'all' ? layout.stats.entries : layout.stats.layers[key]}</button>`)
      .join('')
    middle = `<section class="surface-card ss-card ss-main-card">
      <div class="ss-card-head"><h3>条目表</h3><span class="sub" id="ss-board-count">${count} / ${stats.entries} 条</span></div>
      <div class="ss-tabs ss-layer-tabs">${layerTabs}</div>
      <div class="ss-board-toolbar">
        <input id="ss-search" class="ss-search" value="${esc(ss.q)}" placeholder="按名称搜索…" autocomplete="off" spellcheck="false">
        <span class="ss-board-hint">只读 · 点行选中</span>
      </div>
      <div id="ss-table-region">${ssTableHtml(layout, ss)}</div>
    </section>`
  } else if (ss.view === 'chart') {
    middle = ssModuleBodyHtml(layout, ss, { fv, mods: workMods, mod: activeChartMod, esc, text })
  } else if (ss.view === 'causal') {
    middle = causalBodyHtml ? causalBodyHtml(fv) : ssCausalBodyHtml()
  } else if (selected) {
    middle = `<section class="surface-card ss-card ss-main-card">${ssEntryDetailHtml(selected, layout, { ssModule, esc, text, truncate })}</section>`
  } else {
    const chapter = ss.chapter ? layout.tree.chapters.find((item) => item.chapter === Number(ss.chapter)) : null
    middle = `<section class="surface-card ss-card ss-main-card">${chapter ? ssChapterOverviewHtml(chapter, { esc }) : ssBookOverviewHtml(fv, layout, { esc })}</section>`
  }

  const right = `<aside class="ss-col ss-right">${ssTraceHtml(selected, layout, ss)}</aside>`

  return `<div class="ss-wrap">${head}
    <div class="ss-grid">${left}${middle}${right}</div>
  </div>`
}

export function ssChartOption(layout, chart, theme, { esc }) {
  const data = layout.stats.charts
  const axis = {
    axisLine: { lineStyle: { color: theme.line } },
    axisTick: { show: false },
    axisLabel: { color: theme.muted },
    splitLine: { lineStyle: { color: theme.hair } }
  }
  const base = {
    backgroundColor: 'transparent',
    textStyle: { color: theme.ink, fontFamily: theme.font },
    animationDuration: 260,
    tooltip: {
      trigger: 'axis',
      backgroundColor: theme.bg,
      borderColor: theme.line,
      textStyle: { color: theme.ink }
    }
  }

  if (chart === 'foreshadow') {
    const foreshadow = data.foreshadows
    if (!foreshadow.detail && !foreshadow.counts.some((item) => item.planted > 0)) return null
    if (foreshadow.detail) {
      const points = foreshadow.points.slice(0, 90)
      const lastChapter = foreshadow.maxChapter || (data.curve.length ? data.curve[data.curve.length - 1].chapter : 1)
      const unresolved = points.filter((point) => !point.resolved)
      return {
        ...base,
        tooltip: {
          ...base.tooltip,
          trigger: 'item',
          formatter: (params) => {
            const item = params?.data
            if (!item || !item.text) return ''
            const tail = item.payoffChapter ? ` · 第${item.payoffChapter}章回收` : ' · 未收'
            return `第${item.chapter}章${tail}<br>${esc(item.text)}`
          }
        },
        grid: { left: 40, right: 24, top: 34, bottom: 34 },
        legend: { data: ['埋', '收'], top: 2, textStyle: { color: theme.muted } },
        xAxis: { type: 'value', min: 1, max: lastChapter, ...axis },
        yAxis: {
          type: 'value',
          min: -1,
          max: Math.max(1, points.length),
          name: '伏笔线',
          nameTextStyle: { color: theme.meta },
          axisLabel: { show: false },
          splitLine: { show: false },
          axisLine: { show: false }
        },
        series: [
          {
            name: '埋',
            type: 'scatter',
            symbolSize: 8,
            data: points.map((point) => ({ value: [point.chapter, point.index], chapter: point.chapter, text: point.text })),
            itemStyle: { color: theme.accent }
          },
          {
            name: '收',
            type: 'scatter',
            symbol: 'circle',
            symbolSize: 10,
            data: points.filter((point) => point.resolved).map((point) => ({
              value: [point.payoffChapter || point.chapter, point.index],
              chapter: point.payoffChapter || point.chapter,
              text: point.text,
              payoffChapter: point.payoffChapter
            })),
            itemStyle: { color: theme.bg, borderColor: theme.ok, borderWidth: 2 }
          },
          {
            name: '未收',
            type: 'lines',
            coordinateSystem: 'cartesian2d',
            silent: true,
            polyline: false,
            lineStyle: { color: theme.meta, width: 1, type: 'dashed', opacity: 0.55 },
            data: unresolved.map((point) => ({ coords: [[point.chapter, point.index], [lastChapter, point.index]] }))
          }
        ]
      }
    }
    return {
      ...base,
      grid: { left: 42, right: 24, top: 34, bottom: 34 },
      legend: { data: ['埋（条）', '累计未收'], top: 2, textStyle: { color: theme.muted } },
      xAxis: { type: 'category', data: foreshadow.counts.map((item) => item.chapter), ...axis },
      yAxis: { type: 'value', name: '伏笔', nameTextStyle: { color: theme.meta }, ...axis },
      series: [
        {
          name: '埋（条）',
          type: 'bar',
          barMaxWidth: 18,
          data: foreshadow.counts.map((item) => ({ value: item.planted, chapter: item.chapter })),
          itemStyle: { color: theme.accent, borderRadius: [3, 3, 0, 0] }
        },
        {
          name: '累计未收',
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: foreshadow.counts.map((item) => ({ value: item.cumulative, chapter: item.chapter })),
          lineStyle: { color: theme.warn, width: 1.5, type: 'dashed' },
          itemStyle: { color: theme.warn }
        }
      ]
    }
  }

  if (chart === 'heatmap') {
    const heatmap = data.heatmap
    if (!heatmap.data.length) return null
    return {
      ...base,
      tooltip: {
        ...base.tooltip,
        trigger: 'item',
        formatter: (params) => {
          const value = params?.value || []
          const chapter = heatmap.xChapters[value[0]] ?? '—'
          return `第${chapter}章 · 第${Number(value[1]) + 1}段<br>${value[2]} 事件`
        }
      },
      // OS-112：格子按数据量留白——1 行数据不该撑满 420px 高，否则格子变成大色块
      grid: {
        left: 52, right: 24, top: 24,
        bottom: 58,
        containLabel: true,
        // 高度按行数自适应：每行 44px，最少 80px
        height: Math.max(80, Math.min(280, heatmap.yLabels.length * 44))
      },
      xAxis: { type: 'category', data: heatmap.xLabels, ...axis },
      yAxis: { type: 'category', data: heatmap.yLabels, ...axis },
      // OS-112：离散分档——事件数通常只有 0–5 几档，连续渐变会糊成一片同色
      visualMap: {
        min: 0,
        max: Math.max(1, heatmap.max),
        type: 'piecewise',
        pieces: Array.from({ length: Math.max(1, heatmap.max) + 1 }, (_, i) => ({ value: i, label: String(i) })),
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemWidth: 16,
        itemHeight: 12,
        textStyle: { color: theme.muted, fontSize: 10 },
        inRange: { color: [theme.card, theme.accent] }
      },
      series: [{
        name: '事件数',
        type: 'heatmap',
        data: heatmap.data,
        itemStyle: { borderColor: theme.bg, borderWidth: 1 },
        emphasis: { itemStyle: { shadowBlur: 6, shadowColor: theme.line } }
      }]
    }
  }

  if (!data.curve.length) return null
  return {
    ...base,
    grid: { left: 44, right: 48, top: 38, bottom: 32 },
    legend: { data: ['张力', '事件密度'], top: 2, textStyle: { color: theme.muted } },
    xAxis: { type: 'category', boundaryGap: false, data: data.curve.map((item) => item.chapter), ...axis },
    yAxis: [
      { type: 'value', name: '张力', min: 0, max: 100, nameTextStyle: { color: theme.meta }, ...axis },
      {
        type: 'value',
        name: '事件',
        nameTextStyle: { color: theme.meta },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: theme.muted },
        splitLine: { show: false }
      }
    ],
    series: [
      {
        name: '张力',
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: data.curve.map((item) => item.tension),
        lineStyle: { color: theme.accent, width: 2 },
        itemStyle: { color: theme.accent },
        areaStyle: { color: theme.accent, opacity: 0.12 }
      },
      {
        name: '事件密度',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        showSymbol: false,
        data: data.curve.map((item) => item.density),
        lineStyle: { color: theme.ok, width: 1.5, type: 'dashed' },
        itemStyle: { color: theme.ok },
        areaStyle: { color: theme.ok, opacity: 0.08 }
      }
    ]
  }
}
