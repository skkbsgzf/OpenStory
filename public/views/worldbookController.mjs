/**
 * 世界书插件（OS-259 v2）：一级＝品类货架，二级＝条目详情；底部知识图谱常驻。
 *
 * 作者口径（2026-12-01）：
 *   · 顶部右上角一个筛选键：默认「截止当前」，可切「全局世界书」；
 *   · 中部按品类分块，每块一行标题＋横向陈列的词条缩略（图标＋名称），块叠块撑满；
 *   · 底部知识图谱固定大小、锁死在下方（方形格子），一级/二级都在；
 *   · 二级页＝详情，正文走原生 Markdown 渲染。
 *
 * 数据仍复用 /api/reference（索引，currentChapter 过滤）、/api/reference/graph（关系）、
 * /api/reference/note（正文）。
 */
const KINDS = ['人物', '场景', '道具', '事件', '设定']
const kindOf = (tags = []) => {
  const first = String(tags?.[0] ?? '')
  return KINDS.find((kind) => first === kind || first.startsWith(`${kind}/`)) || '其他'
}

export function createWorldbookController({ state, api, render, esc, text, renderMd = (value) => esc(value), currentChapter = () => null }) {
  const s = {
    scope: 'current', chapter: 0,
    loaded: false, loading: false, error: '',
    notes: [], visiblePaths: [], nodes: [], edges: [], adj: new Map(), degree: new Map(),
    query: '', expanded: new Set(), openPath: '', detail: '', detailLoading: false
  }
  const root = () => state.current?.path || ''
  const fail = (error) => `${error?.code ? `${error.code} · ` : ''}${text(error?.message || error)}`

  async function load() {
    if (s.loading || !root()) return
    s.loading = true
    s.error = ''
    render()
    try {
      const chapter = s.scope === 'current' ? Number(currentChapter()) : NaN
      s.chapter = Number.isFinite(chapter) ? chapter : 0
      const query = new URLSearchParams({ root: root() })
      if (s.scope === 'current' && Number.isFinite(chapter) && chapter > 0) query.set('currentChapter', String(chapter))
      const [index, graph, full] = await Promise.all([
        api(`/api/reference?${query.toString()}`),
        api(`/api/reference/graph?root=${encodeURIComponent(root())}`).catch(() => null),
        api(`/api/reference?root=${encodeURIComponent(root())}`).catch(() => null)
      ])
      s.allNotes = (Array.isArray(full?.notes) ? full.notes : []).filter((note) => !note.isTagNote)
      const notes = (Array.isArray(index.notes) ? index.notes : []).filter((note) => !note.isTagNote)
      s.notes = notes
      s.nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
      s.edges = Array.isArray(graph?.edges) ? graph.edges : []
      // 只取世界书条目之间的边：图谱常驻的是「世界书域内」的关系，不含标签/事实节点
      // 图谱也必须遵守「截止当前」：只保留当前可见条目的节点与边，否则图谱会漏剧透
      const visiblePaths = new Set(s.notes.map((note) => note.path))
      s.visiblePaths = [...visiblePaths]
      const wbIds = new Set(s.nodes.filter((node) => node.kind === 'worldbook' && visiblePaths.has(node.id)).map((node) => node.id))
      s.adj = new Map()
      s.degree = new Map()
      for (const edge of s.edges) {
        if (!wbIds.has(edge.a) || !wbIds.has(edge.b)) continue
        for (const [from, to] of [[edge.a, edge.b], [edge.b, edge.a]]) {
          if (!s.adj.has(from)) s.adj.set(from, [])
          s.adj.get(from).push(to)
          s.degree.set(from, (s.degree.get(from) || 0) + 1)
        }
      }
    } catch (error) {
      s.error = fail(error)
    }
    s.loaded = true
    s.loading = false
    render()
  }

  async function open(path) {
    if (!path) return
    s.openPath = path
    s.detail = ''
    s.detailLoading = true
    render()
    try {
      const payload = await api(`/api/reference/note?root=${encodeURIComponent(root())}&path=${encodeURIComponent(path)}`)
      s.detail = String(payload?.note?.text ?? '').replace(/^---[\s\S]*?---\s*/u, '')
    } catch (error) {
      s.detail = `读不到条目：${text(error?.message || error)}`
    }
    s.detailLoading = false
    render()
    lockDoc()
  }

  /** 详情是只读快照：正文渲染器产出的是可编辑块，这里统一锁掉，避免在插件里误改条目。 */
  const lockDoc = () => { if (typeof document === 'undefined') return; requestAnimationFrame(() => { document.querySelectorAll('#view .wb-doc [contenteditable]').forEach((el) => el.setAttribute('contenteditable', 'false')) }) }
  const noteOf = (path) => s.notes.find((note) => note.path === path) || s.nodes.find((node) => node.id === path) || null
  const titleOf = (path) => s.nodes.find((node) => node.id === path)?.label || noteOf(path)?.title || String(path).split('/').pop()

  function grouped() {
    const q = s.query.trim().toLowerCase()
    const map = new Map()
    for (const note of s.notes) {
      if (q && !`${note.title} ${(note.tags || []).join(' ')} ${note.excerpt || ''}`.toLowerCase().includes(q)) continue
      const kind = kindOf(note.tags)
      if (!map.has(kind)) map.set(kind, [])
      map.get(kind).push(note)
    }
    for (const list of map.values()) list.sort((a, b) => (s.degree.get(b.path) || 0) - (s.degree.get(a.path) || 0))
    return map
  }

  function tileHtml(note) {
    const kind = kindOf(note.tags)
    return `<button class="wb-tile" data-action="wb-open" data-path="${esc(note.path)}" title="${esc(note.path)}">
      <span class="wb-tile-ic" data-kind="${esc(kind)}">${esc((note.title || '?').slice(0, 1))}</span>
      <span class="wb-tile-name">${esc(note.title)}</span>
    </button>`
  }

  function shelfHtml() {
    const map = grouped()
    const order = [...KINDS, '其他']
    const sections = order.filter((kind) => map.has(kind)).map((kind) => {
      const list = map.get(kind)
      const expanded = s.expanded.has(kind)
      const shown = expanded ? list : list.slice(0, 9)
      const more = list.length > shown.length || expanded
      return `<section class="wb-cat">
        <header class="wb-cat-head"><span class="wb-cat-name">${esc(kind)}</span><span class="wb-cat-n">${list.length}</span>
          ${more ? `<button class="wb-cat-more" data-action="wb-cat-toggle" data-kind="${esc(kind)}">${expanded ? '收起' : `全部 ${list.length}`}</button>` : ''}
        </header>
        <div class="wb-tiles">${shown.map(tileHtml).join('')}</div>
      </section>`
    }).join('')
    return sections || '<div class="rail-note">这个筛选下没有条目。</div>'
  }

  function graphHtml() {
    const w = 210
    const h = 158
    const cx = w / 2
    const cy = h / 2
    const ranked = [...s.degree.entries()].sort((a, b) => b[1] - a[1])
    const focus = s.openPath && s.adj.has(s.openPath)
      ? s.openPath
      : (ranked.find(([id]) => String(id).includes('/人物/')) || ranked[0])?.[0]
    const focusPath = focus || s.visiblePaths[0]
    if (!focusPath) return '<div class="wb-graph-empty">世界书还没有可显示的条目。</div>'
    let around = [...new Set((s.adj.get(focusPath) || []).filter((id) => !String(id).startsWith('tag:')))].slice(0, 6)
    let linked = around.length > 0
    if (!linked) {
      around = s.visiblePaths.filter((path) => path !== focusPath).slice(0, 6)
      linked = false
    }
    const points = around.map((id, index) => {
      const angle = (Math.PI * 2 * index) / Math.max(around.length, 1) - Math.PI / 2
      const r = 62
      return { id, x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r * 0.82 }
    })
    const lines = linked ? points.map((p) => `<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" />`).join('') : ''
    const dots = points.map((p) => `<g class="wb-gnode" data-action="wb-open" data-path="${esc(p.id)}" role="button" tabindex="0">
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="var(--accent)" />
        <text x="${p.x.toFixed(1)}" y="${(p.y + 13).toFixed(1)}" text-anchor="middle" class="wb-glabel">${esc(titleOf(p.id).slice(0, 6))}</text>
      </g>`).join('')
    return `<div class="wb-graph-head">知识图谱${s.openPath ? ' · 当前条目邻接' : ' · 全局摘要'}</div>
      <svg class="wb-graph-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="世界书知识图谱">
        ${lines}
        <circle cx="${cx}" cy="${cy}" r="7" fill="var(--ink)" />
        <text x="${cx}" y="${(cy + 20).toFixed(1)}" text-anchor="middle" class="wb-glabel wb-glabel-self">${esc(titleOf(focusPath).slice(0, 8))}</text>
        ${dots}
      </svg>`
  }

  /** [[双链]]：可见条目→行内链接；存在但被本口径筛掉→纯文本并记入「尚未登场」。 */
  function linkified(markdown) {
    s.hidden = []
    return String(markdown).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/gu, (all, target, alias) => {
      const name = String(alias || target).trim()
      const visible = s.notes.find((note) => note.title === name.trim() || note.path.endsWith("/" + name.trim() + ".md"))
      if (visible) return "[" + name + "](#wb:" + encodeURIComponent(visible.path) + ")"
      const exists = (s.allNotes || []).find((note) => note.title === name.trim() || note.path.endsWith("/" + name.trim() + ".md"))
      if (exists && !s.hidden.includes(name.trim())) s.hidden.push(name.trim())
      return name
    })
  }

  /** 被口径筛掉的双链目标：在正文末尾用 > 区块说明，框架不变、只是降格。 */
  function unseenHtml() {
    const hidden = s.hidden || []
    if (!hidden.length) return ""
    return '<blockquote class="wb-unseen">尚未登场的词条：' + hidden.map((name) => esc(name)).join("、") + "</blockquote>"
  }



  function html() {
    if (!s.loaded && !s.loading) load()
    if (s.loading) return '<div class="rail-note">正在读世界书…</div>'
    const scopeLabel = s.scope === 'current' ? (s.chapter > 0 ? `当前 · 第 ${s.chapter} 章` : '当前') : '全局'
    const top = `<div class="wb-top">
      ${s.openPath
        ? `<button class="wb-back" data-action="wb-back" aria-label="返回">←</button><span class="wb-crumb">条目</span>`
        : `<input class="wb-search" data-wb-q placeholder="搜条目…" value="${esc(s.query)}" aria-label="搜索世界书条目">`}
      <button class="wb-scope" data-action="wb-scope" title="切换筛选范围" aria-pressed="${s.scope === 'all' ? 'true' : 'false'}">${esc(scopeLabel)}<span class="wb-scope-caret">▾</span></button>
    </div>`
    const body = s.openPath
      ? `<div class="wb-doc">${s.detailLoading ? '<div class="loading">读取条目…</div>' : (lockDoc(), '<h1 class="wb-detail-title">' + esc(titleOf(s.openPath)) + '</h1>' + renderMd(linkified(s.detail || '')) + unseenHtml())}</div>`
      : `<div class="wb-shelf">${shelfHtml()}</div>`
    return `<div class="wb ${s.openPath ? 'wb-detail-mode' : ''}">
      ${top}
      ${s.error ? `<div class="outline-err">${esc(s.error)}</div>` : ''}
      ${body}
      <div class="wb-graph">${graphHtml()}</div>
    </div>`
  }

  function handle(action, target) {
    if (action === 'wb-open') return open(target?.dataset?.path || '')
    if (action === 'wb-back') { s.openPath = ''; s.detail = ''; render(); return undefined }
    if (action === 'wb-scope') {
      s.scope = s.scope === 'current' ? 'all' : 'current'
      s.loaded = false
      s.openPath = ''
      s.detail = ''
      return load()
    }
    if (action === 'wb-cat-toggle') {
      const kind = target?.dataset?.kind || ''
      if (s.expanded.has(kind)) s.expanded.delete(kind)
      else s.expanded.add(kind)
      render()
      return undefined
    }
    return undefined
  }

  // 搜索：只重绘货架，不动整页
  if (typeof document !== 'undefined' && !globalThis.__wbSearchBound) {
    globalThis.__wbSearchBound = true
    document.addEventListener('input', (event) => {
      const box = event.target?.closest?.('[data-wb-q]')
      if (!box) return
      s.query = box.value
      const shelf = document.querySelector('#view .wb-shelf')
      if (shelf && s.loaded) shelf.innerHTML = shelfHtml()
    })
  }

  if (typeof document !== "undefined" && !globalThis.__wbLinkBound) {
    globalThis.__wbLinkBound = true
    document.addEventListener("click", (event) => {
      const anchor = event.target && event.target.closest ? event.target.closest('a[href^="#wb:"]') : null
      if (!anchor) return
      event.preventDefault()
      const path = decodeURIComponent(anchor.getAttribute("href").slice(4))
      if (path) open(path)
    })
  }

  return { html, handle, load }
}
