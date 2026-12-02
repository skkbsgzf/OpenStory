/**
 * 工作台右栏（OS-251/252/253 + 2026-11-30 作者裁定：竖排按钮列 + tab 切换）。
 *
 * 结构（作者口径）：
 *   ┌──────────────┐
 *   │  顶部：折叠键  │  ← 只保留一枚折叠/展开按钮
 *   ├────┬─────────┤
 *   │分析│         │
 *   │章节│  当前    │  ← 按钮列：每个插件一枚，点击切换
 *   │图谱│  插件    │     同一时刻只显示一个（tab 语义）
 *   │摘要│  前端    │
 *   │修改│         │
 *   ├────┤         │
 *   │ ⚙ │         │  ← 底部设置：编辑各插件的启用/顺序
 *   └────┴─────────┘
 *
 * 硬约束：
 *   · 零 import（门禁 S2.2）——卡片内容由壳注入的 render 回调给出；
 *   · 收起/选中状态只落库内 ui-state（OS-89），不碰浏览器存储；
 *   · OS-48：栏是绝对定位浮层。**收起＝完全不占位**（摘 .has-analyze，让位还给正文）；
 *   · 卡片 id 不得与页签 id 同名（S2.12），故一律 `rail-*` 前缀。
 */
export function createWorkbenchRail(scope) {
  const { state, uiGet, uiSet, esc, docScroller, docLoaded, badgeText, annotate, cards = [], title = '右栏', foldAttrs = '' } = scope
  // 折叠键是右栏唯一的通用入口，也是模块降级闸的挂点（OS-203：入口须经 slotAction）。
  // 延迟到渲染时求值：构造期 registryModule / plugins 投影可能还没就位，早求值会拿到 null。
  const gateAttrs = () => (typeof foldAttrs === 'function' ? String(foldAttrs() ?? '') : String(foldAttrs ?? ''))
  const COLLAPSE_KEY = 'workbenchRailCollapsed'
  const CARDS_KEY = 'workbenchRailCards'   // 被作者关掉的卡 id
  const ACTIVE_KEY = 'workbenchRailActive' // 当前选中的卡 id（按库记忆）
  const ORDER_KEY = 'workbenchRailOrder'   // 作者自定义顺序（卡 id 数组）
  const escHtml = typeof esc === 'function' ? esc : (value) => String(value ?? '')

  const railEl = () => (typeof document === 'undefined' ? null : document.getElementById('analyze-panel'))
  const isCollapsed = () => uiGet(COLLAPSE_KEY, false) === true
  const docReady = () => (typeof docLoaded !== 'function' ? true : docLoaded() === true)
  const isOpen = () => state.analyze.open === true && docReady() && !isCollapsed()

  /* ---------- 按库记忆的三个小表 ---------- */

  function perLib(key, fallback) {
    const root = state.current?.path || ''
    if (!state.__railMem) state.__railMem = {}
    if (!state.__railMem[key]) {
      state.__railMem[key] = {}
    }
    if (!(root in state.__railMem[key])) {
      const saved = uiGet(key, null)
      state.__railMem[key][root] = saved ?? fallback
    }
    return state.__railMem[key][root]
  }
  function setPerLib(key, value) {
    const root = state.current?.path || ''
    if (!state.__railMem) state.__railMem = {}
    if (!state.__railMem[key]) state.__railMem[key] = {}
    state.__railMem[key][root] = value
    uiSet(key, value, { immediate: true })
  }

  /** 被关掉的卡（默认无＝全开）。 */
  const offCards = () => perLib(CARDS_KEY, [])
  const isCardOn = (card) => !offCards().includes(card.id)

  /** 作者自定义顺序；缺省按注册表 order。 */
  function orderedAll() {
    const custom = perLib(ORDER_KEY, null)
    const base = cards.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    if (!Array.isArray(custom) || !custom.length) return base
    const rank = new Map(custom.map((id, index) => [id, index]))
    return base.slice().sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id) : 9999
      const rb = rank.has(b.id) ? rank.get(b.id) : 9999
      return ra - rb || (Number(a.order) || 0) - (Number(b.order) || 0)
    })
  }

  /** 当前页面能出现的卡（按 scope/forms 过滤 + 未关闭 + 已排序）。 */
  function visibleCards() {
    return orderedAll().filter(cardInScope).filter(isCardOn)
  }

  /** 当前选中的卡：记忆里有且仍可见就用它，否则退回第一张。 */
  function activeCard() {
    const list = visibleCards()
    if (!list.length) return null
    const saved = perLib(ACTIVE_KEY, '')
    return list.find((card) => card.id === saved) ?? list[0]
  }

  /* ---------- 形态判定 ---------- */

  /**
   * 当前形态名：carrier → structure.form → project.kind → 库内目录，四级回退。
   * 不引入新真源——libDirs 是宿主已在维护的目录事实。
   */
  function currentForm() {
    const primary = String(state.current?.carriers?.primary ?? '')
    if (primary.endsWith('.short')) return 'short'
    if (primary.endsWith('.script')) return 'script'
    if (primary.endsWith('.novel')) return 'novel'
    const form = String(state.current?.structure?.form ?? '')
    if (form === 'short' || form === 'script' || form === 'novel') return form
    const kind = String(state.current?.kind ?? '')
    if (kind === 'short') return 'short'
    if (kind === 'screenplay' || kind === 'script') return 'script'
    if (kind === 'novel') return 'novel'
    const dirs = Array.isArray(state.libDirs) ? state.libDirs : []
    if (dirs.includes('短篇')) return 'short'
    if (dirs.includes('剧本')) return 'script'
    return 'novel'
  }

  /** 卡是否属于当前页面范围（scope 页面语义 / forms 库形态 / views 精确页签，全部取「与」）。 */
  function cardInScope(card) {
    // OS-258：插件集合与体裁无关——小说/短篇/剧本共用同一组卡，只有内容按体裁取数。
    return !Array.isArray(card.views) || card.views.includes(state.view)
  }

  /* ---------- 视图 ---------- */

  function badgeFile() {
    const raw = typeof badgeText === 'function' ? badgeText() : ''
    return String(raw ?? '').split('/').pop() || ''
  }

  /**
   * 竖排按钮列（贴屏幕右边缘，作者 2026-12-01 裁定）：
   *   ┌────┐
   *   │ ⧉ │ ← 第一枚＝折叠/展开
   *   │分析│
   *   │章节│ ← 每个插件一枚，点击切换
   *   │图谱│
   *   │摘要│
   *   │修改│
   *   │ ⚙ │ ← 最后一枚＝设置
   *   └────┘
   * 这一列是右栏的**唯一导航**：功能区和它并排在同一栏内，不是两块分离的组件。
   */
  function railNavHtml({ compact = false } = {}) {
    const list = visibleCards()
    const active = activeCard()
    const items = list.map((card) => {
      const on = active && card.id === active.id
      const badge = typeof card.badge === 'function' ? String(card.badge() ?? '') : ''
      return `<button class="rail-nav-item${on ? ' on' : ''}" data-rail-go="${escHtml(card.id)}"`
        + ` title="${escHtml(card.label || card.id)}${card.hint ? ` · ${escHtml(card.hint)}` : ''}"`
        + ` aria-pressed="${on ? 'true' : 'false'}">`
        + (card.icon ? `<span class="rail-nav-ic" aria-hidden="true">${card.icon}</span>` : '')
        + (badge ? `<span class="rail-nav-badge">${escHtml(badge)}</span>` : '')
        + '</button>'
    }).join('')
    const panelIcon = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">'
      + '<rect x="2.2" y="3" width="11.6" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/>'
      + '<path d="M6.2 3v10" stroke="currentColor" stroke-width="1.4"/></svg>'
    const fold = compact
      ? '<button class="rail-collapse rail-nav-fold rail-nav-expand" data-action="rail-collapse" title="展开右栏" aria-label="展开右栏" aria-expanded="false"' + gateAttrs() + '>' + panelIcon + '</button>'
      : '<button class="rail-collapse rail-nav-fold" data-action="rail-collapse" title="收起右栏" aria-label="收起右栏" aria-expanded="true"' + gateAttrs() + '>' + panelIcon + '</button>'
    return '<nav class="rail-nav' + (compact ? ' rail-nav-compact' : '') + '" aria-label="右栏插件">'
      + fold
      + `<div class="rail-nav-list">${items}</div>`
      + (compact ? '' : '<button class="rail-nav-settings" data-action="rail-settings" title="设置插件" aria-label="设置插件">⚙</button>')
      + '</nav>'
  }

  /** 当前插件的前端（同一时刻只渲染一张，tab 语义）。
   *  不再重复插件名——按钮列已经高亮标出当前是哪一个，标题只留文件名。 */
  function railBodyHtml() {
    const card = activeCard()
    if (!card) {
      return '<div class="rail-body"><div class="rail-note">这一形态还没有可显示的插件。到 ⚙ 里打开。</div></div>'
    }
    const body = typeof card.render === 'function' ? card.render() : ''
    const file = card.noFile ? '' : badgeFile()
    return `<div class="rail-body" data-rail-card="${escHtml(card.id)}">`
      + (file ? `<div class="rail-body-head"><span class="rail-body-file">${escHtml(file)}</span></div>` : '')
      + body + '</div>'
  }

  /** 设置面板：勾选启用、上下调序。 */
  function settingsHtml() {
    const list = orderedAll()
    const rows = list.map((card, index) => {
      const on = isCardOn(card)
      const inScope = cardInScope(card)
      return `<div class="rail-set-row${inScope ? '' : ' out'}">`
        + `<label class="rail-set-check"><input type="checkbox" data-rail-on="${escHtml(card.id)}"${on ? ' checked' : ''}>`
        + `<span>${escHtml(card.label || card.id)}</span></label>`
        + `<span class="rail-set-hint">${escHtml(inScope ? (card.hint || '') : '当前形态不显示')}</span>`
        + `<span class="rail-set-move">`
        + `<button data-rail-up="${escHtml(card.id)}" title="上移" aria-label="上移"${index === 0 ? ' disabled' : ''}>↑</button>`
        + `<button data-rail-down="${escHtml(card.id)}" title="下移" aria-label="下移"${index === list.length - 1 ? ' disabled' : ''}>↓</button>`
        + '</span></div>'
    }).join('')
    return '<div class="rail-settings" hidden><div class="rail-settings-head">插件设置（拖动顺序用 ↑↓）</div>'
      + `<div class="rail-settings-list">${rows}</div></div>`
  }

  /* ---------- 交互 ---------- */

  /** 卡片内容超出可视高度时，底部渐隐提示「还有」，滚到底自动消失。 */
  function updateFade(panel) {
    panel.querySelectorAll('.rail-body').forEach((body) => {
      const more = body.scrollHeight - body.scrollTop - body.clientHeight > 4
      body.classList.toggle('fade-bottom', more)
    })
  }

  function bindPanel(panel) {
    panel.querySelectorAll('.rail-body').forEach((body) => {
      body.addEventListener('scroll', () => updateFade(panel), { passive: true })
    })
    panel.querySelector('[data-action="rail-collapse"]')?.addEventListener('click', toggleCollapse)
    panel.querySelector('[data-action="rail-settings"]')?.addEventListener('click', () => {
      const box = panel.querySelector('.rail-settings')
      if (!box) return
      box.hidden = !box.hidden
    })
    panel.querySelectorAll('[data-rail-go]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setPerLib(ACTIVE_KEY, btn.dataset.railGo)
        if (isCollapsed()) { expand(); state.analyze.open = true }
        paint()
      })
    })
    panel.querySelectorAll('[data-rail-on]').forEach((input) => {
      input.addEventListener('change', (event) => {
        const id = event.currentTarget.dataset.railOn
        const on = event.currentTarget.checked
        const list = offCards().filter((item) => item !== id)
        if (!on) list.push(id)
        setPerLib(CARDS_KEY, list)
        paint()
      })
    })
    const move = (id, delta) => {
      const ids = orderedAll().map((card) => card.id)
      const at = ids.indexOf(id)
      const to = at + delta
      if (at < 0 || to < 0 || to >= ids.length) return
      const [item] = ids.splice(at, 1)
      ids.splice(to, 0, item)
      setPerLib(ORDER_KEY, ids)
      paint()
    }
    panel.querySelectorAll('[data-rail-up]').forEach((btn) => {
      btn.addEventListener('click', () => move(btn.dataset.railUp, -1))
    })
    panel.querySelectorAll('[data-rail-down]').forEach((btn) => {
      btn.addEventListener('click', () => move(btn.dataset.railDown, 1))
    })
  }

  function toggleCollapse() {
    uiSet(COLLAPSE_KEY, !isCollapsed() || null, { immediate: true })
    paint()
  }
  function expand() {
    if (isCollapsed()) uiSet(COLLAPSE_KEY, null, { immediate: true })
  }
  function toggleOpen() {
    if (isCollapsed()) {
      expand()
      state.analyze.open = true
      return true
    }
    state.analyze.open = state.analyze.open !== true
    return state.analyze.open === true
  }

  /** 容器投影：栏体开合、让位类、页头键态一起算。 */
  function paint() {
    const panel = railEl()
    if (!panel) return
    panel.classList.add('workbench-rail')
    const open = isOpen()
    panel.classList.toggle('open', open)
    panel.closest('.doc-workspace-sticky')?.classList.toggle('has-analyze', open)
    document.querySelector('[data-action="analyze-toggle"]')?.classList.toggle('on', open)
    if (!open) {
      panel.classList.add('rail-collapsed')
      panel.innerHTML = railNavHtml({ compact: true })
      bindPanel(panel)
      document.querySelector('.doc-workspace-sticky')?.classList.remove('has-analyze')
      return
    }
    panel.classList.remove('rail-collapsed')
    // 功能区在左、按钮列在右（贴屏幕边缘）——同一栏内的两块，不是一个栏加一条独立导航
    panel.innerHTML = '<div class="rail-main">' + railBodyHtml() + settingsHtml() + '</div>' + railNavHtml()
    bindPanel(panel)
    updateFade(panel)
    if (typeof annotate === 'function' && activeCard()) annotate()
    syncScroll({ force: true })
  }

  /** 吸顶同步（OS-33）：正文滚动时只重画当前插件里与段落相关的内容。 */
  function syncScroll({ force = false } = {}) {
    const scroller = typeof docScroller === 'function' ? docScroller() : null
    const panel = railEl()
    if (!scroller || !panel || !panel.classList.contains('open') || isCollapsed()) return
    if (!visibleCards().length) return
    const lines = [...scroller.querySelectorAll('.doc-line')]
    if (!lines.length) return
    const scrollerRect = scroller.getBoundingClientRect()
    const anchor = scrollerRect.top + scrollerRect.height / 3
    let viewTop = 0
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].getBoundingClientRect().top <= anchor) viewTop = i
      else break
    }
    const nextLine = lines[viewTop + 1]
    if (nextLine && nextLine.getBoundingClientRect().top <= scrollerRect.top + 120) viewTop += 1
    if (!force && state.analyze.activePara === viewTop) return
    state.analyze.activePara = viewTop
    // 只重画当前插件正文，不动按钮列与折叠键
    const card = activeCard()
    const body = panel.querySelector('.rail-body')
    if (body && card) {
      const keepTop = body.scrollTop
      const file = card.noFile ? '' : badgeFile()
      body.innerHTML = (file ? `<div class="rail-body-head"><span class="rail-body-file">${escHtml(file)}</span></div>` : '')
        + (typeof card.render === 'function' ? card.render() : '')
      body.scrollTop = keepTop
    }
    scroller.querySelectorAll('.doc-gutter.has-issue').forEach((bar) => {
      bar.classList.toggle('on', Number(bar.dataset.blockIndex) === viewTop)
    })
  }

  const hasCards = () => visibleCards().length > 0
  return { render: paint, syncScroll, toggleCollapse, toggleOpen, expand, isCollapsed, hasCards }
}
