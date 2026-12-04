/**
 * OS-266：因果图视图（章 × 线头泳道 DAG）——纯视图模块，零 import（依赖由控制器注入）。
 *
 * 数据源：GET /api/fact/graph（deduce.factGraphState 只读能力 ＋ buildFactGraph 投影）。
 * 响应不含 fronts/trace 原文：时钟折算进 clock 节点的 chain/value/max，走格折算进 advances 边。
 *
 * 两条设计前提（工单纪律）：
 *   1) **位置确定性**：cgBuildLayout 是纯函数，同一份 graph＋同一组视图参数（mode/window/
 *      writtenUpTo）两次计算，节点坐标必须完全相同——输入数组的顺序不得影响结果
 *      （全部分组与排序用显式 key：数字比大小、字符串 localeCompare，不许依赖遍历序）。
 *   2) **没有数据就画空，不许编**：幽灵边没有 screen-rejected 记录就如实标注
 *      「被筛候选需先跑推演」；库没有 causes 边就出引导文案，不伪造节点。
 *
 * SVG＋CSS 令牌，零依赖：不用 canvas / ECharts，不改 public/graph.mjs。
 */

// OS-272：新增第三段「设计板」模式（未来区种债/拖计划事件），复用同一份 SVG 渲染件。
export const CG_MODES = Object.freeze(['swimlane', 'causes', 'design'])
export const CG_WINDOW_RADIUS = 2

/* 布局常量（几何值不是颜色/字号令牌；颜色字号一律走 CSS 令牌类）。 */
export const CG_GEOMETRY = Object.freeze({
  padL: 150, padT: 64, padR: 48, padB: 28,
  colW: 132, laneH: 56, nodeW: 118, nodeH: 40,
  minCols: 3
})

const num = (value) => Number(value)
const int = (value) => (Number.isInteger(value) && value >= 0 ? value : null)
const byLocale = (a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN')
const escAttr = (value) => String(value ?? '')
  .replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')

/** 事件名截断（SVG text 不换行，按字数截）。 */
export function cgTruncateLabel(value, max = 9) {
  const s = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return s.length > max ? `${Array.from(s).slice(0, max).join('')}…` : s
}

/** 因果图视图的内存态（浏览器内存视图；持久界面状态一律落库内 ui-state，这里只存视图态）。 */
export function cgFreshCausalState() {
  return {
    mode: 'swimlane',        // swimlane＝章 × 线头泳道；causes＝因果分层
    chapter: 0,              // 窗口中心章（chapterSet=false 时跟随写作前沿）
    chapterSet: false,
    selected: '',            // 选中的节点 id（高亮上下游）
    linkFrom: '',            // 手连边起点（连线态）
    hint: '',                // 顶部提示条（连线指引/成环提示/写回结果）
    shake: '',               // 成环时抖动的节点 id
    ghost: '',               // 点开的幽灵边 id（理由显示在状态行）
    confirmEdge: '',         // 待删除的边 id
    seedChapter: 0,          // OS-272 设计板：种债的目标章（未来区，>writtenUpTo）
    seedName: '',            // OS-272 设计板：种债名称输入
    dragEntry: '',           // OS-272 设计板：正在拖的计划事件 entryId
    mismatch: '',            // OS-272 知情视图：点开的错位节点 id
    designHint: ''           // OS-272 设计板：种债/拖拽结果提示
  }
}

/**
 * 成环预检（前端第一道闸；后端写协议是第二道）。与
 * `src/modules/deduce/engine/factGraph.mjs` 的 detectCausalCycles 同一算法口径
 * （只看 causes 子图、DFS 三色、找回边）——纯函数按视图纪律不能跨层 import，
 * 等价性由 os266CausalGraphView.test.mjs 对真实实现钉死。
 */
export function cgDetectCausalCycles(graph) {
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const adj = new Map()
  const all = new Set()
  for (const edge of edges) {
    if (edge?.kind !== 'causes' || !edge.from || !edge.to) continue
    all.add(edge.from); all.add(edge.to)
    if (!adj.has(edge.from)) adj.set(edge.from, [])
    adj.get(edge.from).push(edge.to)
  }
  const WHITE = 0, GRAY = 1, BLACK = 2
  const color = new Map()
  const stack = []
  const cycles = []
  const dfs = (u) => {
    color.set(u, GRAY)
    stack.push(u)
    for (const v of adj.get(u) ?? []) {
      const state = color.get(v) ?? WHITE
      if (state === GRAY) cycles.push([...stack.slice(stack.indexOf(v)), v])
      else if (state === WHITE) dfs(v)
    }
    stack.pop()
    color.set(u, BLACK)
  }
  // 遍历序与后端 detectCausalCycles 完全一致（Set 插入序）——两边对同一张图同判同报。
  for (const id of all) {
    if ((color.get(id) ?? WHITE) === WHITE) dfs(id)
  }
  return { ok: cycles.length === 0, cycles }
}

/** 节点归章：chapter 缺省按 1（序幕 0 也保留）。 */
function chapterOfNode(node) {
  const c = int(node?.chapter)
  return c === null ? 1 : c
}

function chapterOfAnchor(anchor, roundCh) {
  const direct = int(anchor)
  if (direct !== null) return roundCh.get(direct) ?? direct
  if (anchor && typeof anchor === 'object') {
    const c = int(anchor.chapter)
    if (c !== null) return c
    const r = int(anchor.round)
    if (r !== null && roundCh.has(r)) return roundCh.get(r)
  }
  return null
}

/**
 * 纯函数布局。输入 graph（/api/fact/graph 的 graph）＋视图参数，输出确定的几何：
 *   chapters    全部事件章（升序，含窗口外——缩略条与坐标轴用全局列，平移窗口不重排）
 *   colByChapter 章 → 列 x（泳道模式）；causes 模式 x 另按层级
 *   lanes       泳道（时钟 → 悬念 → 脉络，每组内按显式 key 排序）
 *   nodes       可渲染节点（窗口内事件/账本；时钟与悬念恒渲染），x/y 即最终坐标
 *   edges       可渲染边（两端都可见才画）；ghost 单独列表
 *   arcs        伏笔弧（种→收；未收虚线到右端「？」）
 *   boundaryX   写作前沿竖虚线 x；futureX0 斜纹起点
 */
export function cgBuildLayout({ graph, mode = 'swimlane', windowCenter = 1, windowRadius = CG_WINDOW_RADIUS, writtenUpTo = 0 } = {}) {
  const g = graph && typeof graph === 'object' ? graph : {}
  const nodesIn = Array.isArray(g.nodes) ? g.nodes.filter((n) => n && n.id) : []
  const edgesIn = Array.isArray(g.edges) ? g.edges.filter((e) => e && e.kind) : []
  const geo = CG_GEOMETRY
  const causesMode = mode === 'causes'
  const designMode = mode === 'design'

  /* 0. 全量排序（一切分组的输入先排定，遍历序不再影响结果）。 */
  const allNodes = [...nodesIn].sort((a, b) => byLocale(a.id, b.id))
  const allEdges = [...edgesIn].sort((a, b) => byLocale(a.id, b.id) || byLocale(a.kind, b.kind))
  const nodeById = new Map(allNodes.map((n) => [n.id, n]))

  const events = allNodes.filter((n) => n.kind === 'event')
  const hyps = allNodes.filter((n) => n.kind === 'hypothesis')
  const clocks = allNodes.filter((n) => n.kind === 'clock')
  const ledgers = allNodes.filter((n) => n.kind === 'ledger')

  /* 1. 章×列（全局）。round→章 映射（同拍取最小心）。 */
  const chapterSet = new Set(events.map(chapterOfNode))
  const chapters = [...chapterSet].sort((a, b) => a - b)
  if (!chapters.length) chapters.push(1)
  const colByChapter = new Map(chapters.map((ch, i) => [ch, geo.padL + i * geo.colW]))
  const roundCh = new Map()
  for (const n of events) {
    const r = int(n.round)
    if (r === null) continue
    const c = chapterOfNode(n)
    const cur = roundCh.get(r)
    if (cur === undefined || c < cur) roundCh.set(r, c)
  }
  const chapterX = (ch) => colByChapter.get(ch) ?? (geo.padL + (chapters.length - 1) * geo.colW)

  /* 2. 脉络分组：causes 边（事件↔事件）连通分量；并查集根取成员中最小 id。 */
  const parent = new Map(events.map((n) => [n.id, n.id]))
  const find = (x) => {
    // 两段式迭代（先找根、再压缩）——单循环里忘记上移 x 会死循环，这里以迭代保证终止。
    let root = x
    while (parent.get(root) !== root) root = parent.get(root)
    while (parent.get(x) !== root) { const next = parent.get(x); parent.set(x, root); x = next }
    return root
  }
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) { const [keep, drop] = [ra, rb].sort(byLocale); parent.set(drop, keep) } }
  for (const e of allEdges) {
    if (e.kind !== 'causes' || !e.from || !e.to) continue
    if (nodeById.get(e.from)?.kind === 'event' && nodeById.get(e.to)?.kind === 'event') union(e.from, e.to)
  }
  const compMembers = new Map()
  for (const n of events) {
    const root = find(n.id)
    if (!compMembers.has(root)) compMembers.set(root, [])
    compMembers.get(root).push(n)
  }
  const comps = [...compMembers.values()].map((list) => {
    const sorted = [...list].sort((a, b) => chapterOfNode(a) - chapterOfNode(b) || byLocale(a.id, b.id))
    return { key: `${sorted[0] && chapterOfNode(sorted[0])}:${sorted[0].id}`, minCh: chapterOfNode(sorted[0]), list: sorted }
  }).sort((a, b) => a.minCh - b.minCh || byLocale(a.key, b.key))
  const laneOfEvent = new Map()
  comps.forEach((comp, i) => { for (const n of comp.list) laneOfEvent.set(n.id, i) })

  /* 3. 泳道：时钟 → 悬念 → 脉络。 */
  const lanes = []
  for (const c of [...clocks].sort((a, b) => byLocale(a.id, b.id))) lanes.push({ id: `clock:${c.id}`, kind: 'front', label: c.label || c.id, refId: c.id })
  for (const h of [...hyps].sort((a, b) => byLocale(a.id, b.id))) lanes.push({ id: `hyp:${h.id}`, kind: 'hypothesis', label: h.label || h.id, refId: h.id })
  comps.forEach((comp, i) => lanes.push({ id: `thread:${i}`, kind: 'thread', label: comp.list.length > 1 ? `脉络 ${i + 1}` : `散件 ${i + 1}`, refId: comp.list[0].id }))
  const laneY = new Map(lanes.map((lane, i) => [lane.id, geo.padT + i * geo.laneH + geo.laneH / 2]))

  /* 4. causes 分层（第二布局）：沿 causes 边最长路径定级，根级 0。 */
  const level = new Map()
  const causesAdj = new Map()
  for (const e of allEdges) {
    if (e.kind !== 'causes' || !nodeById.get(e.from) || !nodeById.get(e.to)) continue
    if (!causesAdj.has(e.from)) causesAdj.set(e.from, new Set())
    causesAdj.get(e.from).add(e.to)
  }
  const levelOf = (id, seen) => {
    if (level.has(id)) return level.get(id)
    if (seen.has(id)) return 0
    seen.add(id)
    let depth = 0
    for (const next of causesAdj.get(id) ?? []) depth = Math.max(depth, levelOf(next, seen) + 1)
    seen.delete(id)
    level.set(id, depth)
    return depth
  }
  for (const n of events) levelOf(n.id, new Set())
  const maxLevel = events.reduce((m, n) => Math.max(m, level.get(n.id) ?? 0), 0)

  /* 5. 节点几何。窗口：事件/账本按章过滤；时钟/悬念恒渲染。 */
  const lo = windowCenter - windowRadius
  const hi = windowCenter + windowRadius
  const inWindow = (ch) => ch >= lo && ch <= hi
  const outNodes = []
  const pushNode = (n, laneId, ch, xOverride = null) => {
    const laneIndex = lanes.findIndex((lane) => lane.id === laneId)
    const cy = laneY.get(laneId) ?? geo.padT + geo.laneH / 2
    const cx = xOverride ?? (causesMode && n.kind === 'event'
      ? geo.padL + 40 + (level.get(n.id) ?? 0) * geo.colW
      : chapterX(ch))
    outNodes.push({
      id: n.id, kind: n.kind, entryId: n.entryId || n.id, label: n.label || n.id,
      chapter: ch, laneIndex, laneId,
      x: Math.round(cx * 10) / 10,
      y: Math.round((cy - geo.nodeH / 2) * 10) / 10,
      w: geo.nodeW, h: geo.nodeH,
      badge: n.badge || '', fn: n.function || '', source: n.source || null,
      open: n.kind === 'hypothesis' ? n.open !== false : null,
      // OS-272：设计板计划债（planned）与读者账本节点（book:'reader'）透出到渲染层。
      planned: n.planned === true,
      plannedAt: n.plannedAt ?? null,
      book: n.book || '',
      value: n.value, max: n.max, chain: n.chain || '', status: n.status || ''
    })
  }
  for (const n of events) {
    const ch = chapterOfNode(n)
    if (!inWindow(ch)) continue
    pushNode(n, `thread:${laneOfEvent.get(n.id)}`, ch)
  }
  for (const h of hyps) {
    const seedEdges = allEdges.filter((e) => e.to === h.id && (e.kind === 'reveals' || e.kind === 'resolves') && nodeById.get(e.from)?.kind === 'event')
    const seedChs = seedEdges.map((e) => chapterOfNode(nodeById.get(e.from))).filter((ch) => ch !== null)
    const seedCh = seedChs.length ? Math.min(...seedChs) : (chapterOfAnchor(h.seededAt, roundCh) ?? chapters[0])
    pushNode(h, `hyp:${h.id}`, seedCh, causesMode ? chapterX(seedCh) : null)
  }
  for (const l of ledgers) {
    const r = int(l.round)
    const ch = int(l.chapter) ?? (r !== null && roundCh.has(r) ? roundCh.get(r) : null)
    if (ch === null || !inWindow(ch)) continue
    // 账本节点归入「与其同拍事件」的脉络泳道；同拍多事件取（章，id）最小者——与输入顺序无关。
    const sameRound = events.filter((e) => int(e.round) !== null && int(e.round) === r)
      .sort((a, b) => chapterOfNode(a) - chapterOfNode(b) || byLocale(a.id, b.id))[0]
    pushNode(l, sameRound ? `thread:${laneOfEvent.get(sameRound.id)}` : 'thread:0', ch)
  }
  outNodes.sort((a, b) => a.laneIndex - b.laneIndex || (a.chapter ?? 0) - (b.chapter ?? 0) || byLocale(a.id, b.id))
  const nodeByIdOut = new Map(outNodes.map((n) => [n.id, n]))

  /* 6. 边（两端可见才画）。 */
  const edges = []
  for (const e of allEdges) {
    if (e.kind === 'ghost') continue
    const from = nodeByIdOut.get(e.from)
    const to = nodeByIdOut.get(e.to)
    if (!from || !to) continue
    edges.push({
      id: e.id, kind: e.kind, from: e.from, to: e.to,
      badge: e.badge || '', source: e.source || null,
      value: int(e.value), note: e.note || '',
      d: edgePath(from, to), midX: Math.round(((from.x + to.x) / 2) * 10) / 10, midY: Math.round((from.y + to.y) / 2 * 10) / 10
    })
  }
  edges.sort((a, b) => byLocale(a.id, b.id))

  /* 7. 幽灵边（被筛候选虚影）：有记录画虚影，没记录如实标注。 */
  const ghosts = []
  for (const e of allEdges) {
    if (e.kind !== 'ghost') continue
    const from = e.from ? nodeByIdOut.get(e.from) : null
    const ch = from ? from.chapter : (int(e.round) !== null && roundCh.has(int(e.round)) ? roundCh.get(int(e.round)) : windowCenter)
    ghosts.push({
      id: e.id, from: e.from || '', tier: e.tier || 'unknown', text: e.text || '', reason: e.reason || '',
      x: Math.round(chapterX(inWindow(ch) ? ch : windowCenter) * 10) / 10,
      y: Math.round((geo.padT + geo.laneH / 2) * 10) / 10,
      anchored: Boolean(from)
    })
  }
  ghosts.sort((a, b) => a.x - b.x || byLocale(a.id, b.id))

  /* 8. 伏笔弧：种→收；未收虚线伸向「？」。 */
  const arcs = []
  const width = geo.padL + Math.max(geo.minCols, chapters.length) * geo.colW + geo.padR
  for (const h of hyps) {
    const laneId = `hyp:${h.id}`
    const cy = laneY.get(laneId) ?? geo.padT + geo.laneH / 2
    const seedEdges = allEdges.filter((e) => e.to === h.id && e.kind === 'reveals' && nodeById.get(e.from)?.kind === 'event')
    const seedChs = seedEdges.map((e) => chapterOfNode(nodeById.get(e.from)))
    const resolveEdges = allEdges.filter((e) => e.to === h.id && e.kind === 'resolves' && nodeById.get(e.from)?.kind === 'event')
    const resolveChs = resolveEdges.map((e) => chapterOfNode(nodeById.get(e.from)))
    const open = h.open !== false
    const seedCh = seedChs.length ? Math.min(...seedChs) : (chapterOfAnchor(h.seededAt, roundCh) ?? chapters[0])
    const endCh = open ? null : (resolveChs.length ? Math.min(...resolveChs) : (chapterOfAnchor(h.resolvedAt, roundCh) ?? chapters[chapters.length - 1]))
    const x1 = chapterX(seedCh)
    const x2 = open ? width - geo.padR + 26 : chapterX(endCh ?? seedCh)
    arcs.push({
      id: `arc:${h.id}`, hypId: h.id, label: h.label || h.id, open,
      x1: Math.round(x1 * 10) / 10, x2: Math.round(Math.max(x2, x1 + 24) * 10) / 10,
      y: Math.round((cy - geo.laneH / 2 + 10) * 10) / 10,
      d: `M ${Math.round(x1 * 10) / 10} ${Math.round(cy * 10) / 10} C ${Math.round(((x1 + x2) / 2) * 10) / 10} ${Math.round((cy - geo.laneH / 2) * 10) / 10}, ${Math.round(((x1 + x2) / 2) * 10) / 10} ${Math.round((cy - geo.laneH / 2) * 10) / 10}, ${Math.round(Math.max(x2, x1 + 24) * 10) / 10} ${Math.round(cy * 10) / 10}`
    })
  }
  arcs.sort((a, b) => a.x1 - b.x1 || byLocale(a.hypId, b.hypId))

  /* 9. 时钟压力条（泳道顶部区）：格子数＝max，value 格点亮，chain 显示在条旁。 */
  const clockBars = [...clocks].sort((a, b) => byLocale(a.id, b.id)).map((c) => ({
    id: c.id, label: c.label || c.id, value: Math.max(0, num(c.value) || 0), max: Math.max(1, num(c.max) || 6),
    filled: c.filled === true, status: c.status || 'active', chain: c.chain || '',
    x: geo.padL + 4, y: Math.round((laneY.get(`clock:${c.id}`) ?? geo.padT) * 10) / 10
  }))

  /* 10. 写作前沿线与未来斜纹。 */
  const written = int(writtenUpTo) ?? chapters[chapters.length - 1]
  const boundaryCol = colByChapter.get(written) ?? chapterX(chapters[chapters.length - 1])
  const boundaryX = Math.round((boundaryCol + geo.colW / 2 + 10) * 10) / 10
  const height = geo.padT + lanes.length * geo.laneH + geo.padB

  /* 11. OS-272 读者知情视图：读者账本节点早于同名 POV 写入点＝错位（倒叙/误导）。
   *  book:'reader' 的 label 与 POV 节点 label 对齐；读者章/拍 < POV 章/拍即标 mismatch。
   *  纯函数比对，输入顺序无关（两边都按 id 排序后取首次命中）。 */
  const readerNodes = nodesIn.filter((n) => n.kind === 'ledger' && n.book === 'reader')
    .sort((a, b) => byLocale(a.id, b.id))
  const povNodes = nodesIn.filter((n) => n.kind === 'ledger' && (n.book === 'pov' || (n.book !== 'reader' && n.pov)))
    .sort((a, b) => byLocale(a.id, b.id))
  // 章↔拍双向折算：POV 账本常只有 round（没 chapter），读者账本常只有 chapter（没 round）。
  const chapterToRound = new Map()
  for (const n of events) {
    const ch = chapterOfNode(n)
    const r = int(n.round)
    if (r !== null && (chapterToRound.get(ch) === undefined || r < chapterToRound.get(ch))) chapterToRound.set(ch, r)
  }
  const timeOf = (n) => {
    const r0 = int(n?.round)
    const ch = int(n?.chapter) ?? (r0 !== null && roundCh.has(r0) ? roundCh.get(r0) : null)
    const r = r0 ?? (ch !== null && chapterToRound.has(ch) ? chapterToRound.get(ch) : null)
    return { ch, r }
  }
  const mismatches = []
  for (const reader of readerNodes) {
    const label = String(reader.label || '').trim()
    const rt = timeOf(reader)
    const pov = povNodes.find((n) => String(n.label || '').trim() === label) || null
    if (!pov) continue
    const pt = timeOf(pov)
    const earlier = (pt.ch !== null && rt.ch !== null && rt.ch < pt.ch)
      || (pt.ch === rt.ch && pt.r !== null && rt.r !== null && rt.r < pt.r)
      || (pt.ch === null && rt.ch === null && pt.r !== null && rt.r !== null && rt.r < pt.r)
      // 一边只有章、另一边只有拍：用折算后的拍号兜底（读者第1章 早于 POV 第3拍）。
      || (pt.ch === null && rt.ch !== null && pt.r !== null && rt.r !== null && rt.r < pt.r)
      || (pt.ch !== null && rt.ch === null && pt.r !== null && rt.r !== null && rt.r < pt.r)
    if (earlier) mismatches.push({ readerId: reader.id, povId: pov.id, label, reader: rt, pov: pt })
  }
  mismatches.sort((a, b) => byLocale(a.readerId, b.readerId))
  const mismatchReaderIds = new Set(mismatches.map((m) => m.readerId))
  const mismatchPovIds = new Set(mismatches.map((m) => m.povId))
  for (const n of outNodes) {
    n.readerMismatch = mismatchReaderIds.has(n.id) || mismatchPovIds.has(n.id)
    // OS-272 设计板：draggable 仅给计划债（planned:true）；已写事件和真伏笔一律不给拖把。
    n.draggable = designMode && n.kind === 'hypothesis' && n.planned === true
  }

  /* 12. OS-272 设计板未来区可落章列（写作前沿之后的章）。 */
  const futureChapters = designMode ? chapters.filter((ch) => ch > written) : []

  return {
    mode: designMode ? 'design' : (causesMode ? 'causes' : 'swimlane'),
    windowCenter, windowRadius, windowLo: lo, windowHi: hi,
    chapters, colByChapter: [...colByChapter.entries()],
    lanes, nodes: outNodes, nodeById: [...nodeByIdOut.entries()],
    edges, ghosts, arcs, clockBars,
    causesLevels: maxLevel + 1,
    boundaryX, futureX0: boundaryX, width: Math.round(width * 10) / 10, height,
    ghostNote: ghosts.length === 0,
    hasCauses: edges.some((e) => e.kind === 'causes'),
    writtenUpTo: written, futureChapters, mismatches
  }
}

/** 边的贝塞尔路径（左→右）。 */
function edgePath(from, to) {
  const x1 = Math.round((from.x + from.w / 2) * 10) / 10
  const y1 = Math.round((from.y + from.h / 2) * 10) / 10
  const x2 = Math.round((to.x - 2) * 10) / 10
  const y2 = Math.round((to.y + to.h / 2) * 10) / 10
  const mid = Math.round(((x1 + x2) / 2) * 10) / 10
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`
}

export function cgNodeTransform(node) {
  return `translate(${node.x}, ${node.y})`
}

const BADGE_CLASS = Object.freeze({ '▮': 'cg-e-inev', '⚙': 'cg-e-fate', '✦': 'cg-e-drama' })
const FN_CLASS = Object.freeze({
  推进: 'cg-fn-push', 转折: 'cg-fn-turn', 揭示: 'cg-fn-reveal',
  压制: 'cg-fn-press', 缓冲: 'cg-fn-ease', 铺垫: 'cg-fn-plant', 人物: 'cg-fn-person'
})

/** SVG 图层片段：节点（含功能色条、来源徽章、窗口外不渲染）。
 *  交互口径：点节点＝连线态起点（同时高亮它的上下游）；点空白/Esc 复位。 */
export function cgNodesHtml(layout, state = {}, { esc = escAttr } = {}) {
  return (layout?.nodes ?? []).map((n) => {
    const active = state.linkFrom === n.id
    const dim = state.linkFrom && !active
    const shake = state.shake === n.id
    const fnClass = n.fn && FN_CLASS[n.fn] ? FN_CLASS[n.fn] : ''
    const badge = n.badge || ''
    const title = `${n.label}${badge ? `（${badge}）` : ''}${n.fn ? ` · ${n.fn}` : ''}${Number.isInteger(n.chapter) ? ` · 第${n.chapter}章` : ''}`
    return `      <g class="cg-node${active ? ' on linking' : ''}${dim ? ' dim' : ''}${shake ? ' shake' : ''}${n.kind === 'ledger' ? ' ledger' : ''}${n.kind === 'hypothesis' ? ' hyp' : ''}${n.open === true ? ' open' : ''}${n.planned ? ' planned' : ''}${n.readerMismatch ? ' reader-mismatch' : ''}${n.draggable ? ' draggable' : ''}"
      data-cg-node="${escAttr(n.id)}" data-node-id="${escAttr(n.id)}"${n.planned ? ` data-cg-planned="1" data-entry-id="${escAttr(n.id)}"` : ''}${n.draggable ? ' draggable="true"' : ''} tabindex="0" role="button"
      aria-label="${escAttr(title)}" transform="${cgNodeTransform(n)}">
      <title>${escAttr(title)}</title>
      <rect class="cg-node-box" x="0" y="0" width="${n.w}" height="${n.h}" rx="6"/>
      ${n.draggable ? '<text class="cg-drag-handle" x="106" y="12" title="拖到其他章">⋮⋮</text>' : ''}
      <rect class="cg-node-fn ${fnClass}" x="0" y="0" width="4" height="${n.h}" rx="2"/>
      <text class="cg-node-badge" x="10" y="15">${escAttr(badge || (n.kind === 'hypothesis' ? (n.open ? '？悬' : '伏') : n.kind === 'ledger' ? '知' : '·'))}</text>
      <text class="cg-node-label" x="26" y="17">${esc(cgTruncateLabel(n.label))}</text>
      <text class="cg-node-meta" x="10" y="${n.h - 8}">${escAttr(n.kind === 'clock' ? (n.chain || `${n.value}/${n.max}`) : (n.fn || (Number.isInteger(n.chapter) ? `第${n.chapter}章` : '')))}</text>
    </g>`
  }).join('')
}

/** SVG 图层片段：边（三色继承来源；数据属性供选中/删除）。 */
export function cgEdgesHtml(layout, state = {}, { esc = escAttr } = {}) {
  return (layout?.edges ?? []).map((e) => {
    const dim = state.linkFrom && !(state.linkFrom === e.from || state.linkFrom === e.to)
    const cls = [
      'cg-edge', `cg-k-${e.kind}`, BADGE_CLASS[e.badge] || 'cg-e-neutral',
      dim ? ' dim' : '', state.linkFrom === e.from || state.linkFrom === e.to ? ' hot' : ''
    ].join(' ')
    const label = `${e.kind}${e.badge ? ` ${e.badge}` : ''}${e.value ? ` →${e.value}格` : ''}`
    return `<path class="${cls}" data-cg-edge="${escAttr(e.id)}" data-edge-id="${escAttr(e.id)}" data-from="${escAttr(e.from)}" data-to="${escAttr(e.to)}"
      d="${escAttr(e.d)}" tabindex="0" role="button" aria-label="${escAttr(label)}"><title>${escAttr(label)}</title></path>`
  }).join('')
}

/** SVG 图层片段：时钟压力条（格子数＝max，value 格点亮，chain 在条旁）。 */
export function cgClocksHtml(layout, { esc = escAttr } = {}) {
  return (layout?.clockBars ?? []).map((c) => {
    const cell = 12
    const cells = Array.from({ length: c.max }, (_, i) =>
      `<rect class="cg-cell${i < c.value ? ' lit' : ''}${c.filled && i === c.max - 1 ? ' full' : ''}" x="${i * (cell + 3)}" y="0" width="${cell}" height="9" rx="2"/>`).join('')
    return `<g class="cg-clock" transform="translate(${c.x}, ${Math.round((c.y - 18) * 10) / 10})">
      <title>${escAttr(`${c.label} ${c.value}/${c.max}${c.status === 'resolved' ? '（已结）' : ''} · ${c.chain}`)}</title>
      <text class="cg-clock-label" x="0" y="20">${esc(cgTruncateLabel(c.label, 8))}</text>
      <g class="cg-cells" transform="translate(${Math.round((CG_GEOMETRY.padL - 120) * 10) / 10}, 12)">${cells}</g>
      <text class="cg-clock-chain" x="${CG_GEOMETRY.padL - 120 + c.max * (cell + 3) + 8}" y="21">${escAttr(c.chain)}${c.status === 'resolved' ? ' ·已结' : ''}</text>
    </g>`
  }).join('')
}

/** SVG 图层片段：伏笔弧（未收虚线→「？」）。 */
export function cgArcsHtml(layout, { esc = escAttr } = {}) {
  return (layout?.arcs ?? []).map((a) => `<g class="cg-arc${a.open ? ' open' : ''}">
    <path class="cg-arc-line" d="${escAttr(a.d)}"/>
    ${a.open ? `<circle class="cg-arc-q" cx="${a.x2}" cy="${a.y + 14}" r="9"/><text class="cg-arc-qtext" x="${a.x2}" y="${a.y + 18}">?</text>` : `<circle class="cg-arc-end" cx="${a.x2}" cy="${a.y + 14}" r="4"/>`}
    <title>${escAttr(`${a.label} · ${a.open ? '未收（虚线指向？）' : '已收'}`)}</title>
  </g>`).join('')
}

/** SVG 图层片段：幽灵边虚影（点开看理由）。 */
export function cgGhostsHtml(layout, state = {}, { esc = escAttr } = {}) {
  return (layout?.ghosts ?? []).map((gh) => `<g class="cg-ghost${state.ghost === gh.id ? ' on' : ''}" data-cg-ghost="${escAttr(gh.id)}" tabindex="0" role="button" aria-label="被筛候选（${escAttr(gh.tier)}）" transform="translate(${gh.x}, ${gh.y - 34})">
    <title>${escAttr(gh.reason || gh.text || gh.tier)}</title>
    <line class="cg-ghost-line" x1="0" y1="0" x2="${gh.anchored ? 26 : 0}" y2="${gh.anchored ? -18 : 0}"/>
    <circle class="cg-ghost-dot" cx="${gh.anchored ? 26 : 0}" cy="${gh.anchored ? -18 : 0}" r="5"/>
    <text class="cg-ghost-t" x="${gh.anchored ? 32 : 8}" y="${gh.anchored ? -14 : 4}">幽灵</text>
  </g>`).join('')
}

/** OS-272 幽灵边下钻：一条被筛候选的完整只读详情面板（无按钮、无写操作、不截断）。
 *  档位中文名：world→世界级拒／pov→视角级拒／author→作者否决／其它→未知档位；
 *  text/reason/round 缺失各自落空态文案。 */
export function cgGhostDetailHtml(ghost, { esc = escAttr } = {}) {
  const gh = ghost && typeof ghost === 'object' ? ghost : {}
  const tier = { world: '世界级拒', pov: '视角级拒', author: '作者否决' }[gh.tier] || '未知档位'
  const has = (v) => v !== undefined && v !== null && v !== ''
  const text = has(gh.text) ? gh.text : '（无候选文本）'
  const reason = has(gh.reason) ? gh.reason : '（无理由记录）'
  const round = has(gh.round) ? gh.round : '未记拍'
  const row = (k, v) => `<div class="cg-ghost-detail-row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`
  return `<div class="cg-ghost-detail-panel">
    ${row('档位', tier)}
    ${row('被筛候选', text)}
    ${row('理由', reason)}
    ${row('来源拍', round)}
  </div>`
}

/** SVG 图层片段：泳道底纹与线头名（时钟/悬念/脉络；确定性排序后的行序）。 */
export function cgLanesHtml(layout, { esc = escAttr } = {}) {
  return (layout?.lanes ?? []).map((lane, i) => {
    const y = CG_GEOMETRY.padT + i * CG_GEOMETRY.laneH + CG_GEOMETRY.laneH / 2
    return `<g class="cg-lane ${lane.kind}">
      <line class="cg-lane-line" x1="${CG_GEOMETRY.padL - 8}" y1="${y}" x2="${Math.max(0, (layout.width ?? 0) - 16)}" y2="${y}"/>
      <text class="cg-lane-label" x="8" y="${y + 4}">${esc(cgTruncateLabel(lane.label, 7))}</text>
    </g>`
  }).join('')
}

/** SVG 图层片段：章轴（泳道＝章；因果分层＝层级）。 */
export function cgAxisHtml(layout, { esc = escAttr } = {}) {
  if (layout?.mode === 'causes') {
    return Array.from({ length: layout.causesLevels }, (_, i) => {
      const x = CG_GEOMETRY.padL + 40 + i * CG_GEOMETRY.colW
      return `<text class="cg-axis" x="${x}" y="${CG_GEOMETRY.padT - 14}">L${i}</text>`
    }).join('')
  }
  return (layout?.chapters ?? []).map((ch) => {
    const col = (layout.colByChapter ?? []).find(([c]) => c === ch)
    const x = col ? col[1] : CG_GEOMETRY.padL
    const inWindow = ch >= layout.windowLo && ch <= layout.windowHi
    return `<text class="cg-axis${inWindow ? ' in-window' : ''}" x="${x}" y="${CG_GEOMETRY.padT - 14}">第${ch}章</text>`
  }).join('')
}

/** 写作前沿：竖虚线＋未来区斜纹（CSS 令牌）。 */
export function cgFrontierHtml(layout) {
  const h = Math.max(0, (layout?.height ?? 0) - CG_GEOMETRY.padT - CG_GEOMETRY.padB)
  return `<g class="cg-frontier">
    <rect class="cg-future" x="${layout.futureX0}" y="${CG_GEOMETRY.padT - 6}" width="${Math.max(0, layout.width - layout.futureX0 - 16)}" height="${h + 12}"/>
    <line class="cg-boundary" x1="${layout.boundaryX}" y1="${CG_GEOMETRY.padT - 6}" x2="${layout.boundaryX}" y2="${CG_GEOMETRY.padT + h + 6}"/>
    <text class="cg-boundary-t" x="${layout.boundaryX + 6}" y="${CG_GEOMETRY.padT + 6}">已写｜未写</text>
    ${(layout?.futureChapters ?? []).map((ch) => {
      const col = (layout.colByChapter ?? []).find(([c]) => c === ch)
      if (!col) return ''
      return `<rect class="cg-drop-chapter" data-cg-drop-chapter="${ch}" x="${col[1] - CG_GEOMETRY.nodeW / 2}" y="${CG_GEOMETRY.padT}" width="${CG_GEOMETRY.colW}" height="${Math.max(0, (layout.height ?? 200) - CG_GEOMETRY.padT - CG_GEOMETRY.padB)}" rx="4"><title>拖计划伏笔到第 ${ch} 章</title></rect><text class="cg-drop-label" x="${col[1]}" y="${CG_GEOMETRY.padT + 24}">第${ch}章 · 落点</text>`
    }).join('')}
  </g>`
}

/** 工具条：两布局切换＋章缩略条＋提示/状态行＋幽灵与空态如实标注。 */
export function cgToolbarHtml(state, layout, { esc = escAttr, text = (v) => String(v ?? '') } = {}) {
  const modes = [
    ['swimlane', '泳道（章×线头）'],
    ['causes', '因果分层'],
    ['design', '设计板（种债/拖拽）']
  ].map(([id, label]) => `<button class="ss-tab cg-mode${state.mode === id ? ' on' : ''}" data-cg-mode="${id}" aria-pressed="${state.mode === id ? 'true' : 'false'}">${esc(label)}</button>`).join('')
  const chapters = layout?.chapters ?? []
  const thumb = chapters.length ? `<div class="cg-thumb" role="tablist" aria-label="章窗口">${chapters.map((ch) => {
    const active = ch === state.chapter && state.chapterSet
    return `<button class="cg-thumb-btn${active ? ' on' : ''}${ch >= (layout?.windowLo ?? 0) && ch <= (layout?.windowHi ?? 0) ? ' in-win' : ''}" data-cg-chapter="${ch}" aria-label="跳到第${ch}章">第${ch}章</button>`
  }).join('')}</div>` : '<span class="cg-note">还没有可定位的章。</span>'
  const hint = state.linkFrom
    ? `<span class="cg-hint linking">连线中：已选「${esc(cgTruncateLabel(state.linkFrom, 12))}」——点第二个事件完成连线，Esc 取消</span>`
    : (state.hint ? `<span class="cg-hint">${esc(state.hint)}</span>` : '<span class="cg-note">点节点看上下游；点两个事件手连因果边；点边可删。</span>')
  const ghostLine = layout?.ghostNote
    ? '<span class="cg-note cg-ghost-note">幽灵边：本图暂无被筛候选记录——被筛候选需要先跑推演才会产生，这里不伪造。</span>'
    : `<span class="cg-note">幽灵边 ${layout.ghosts.length} 条${state.ghost ? ' · 已选中，理由见状态行' : '（点虚影看筛选理由）'}</span>`
  // OS-272：点开的幽灵边命中记录时下钻成只读详情面板；未命中保持空态，不再显示截断的「最近幽灵：…」。
  const pickedGhost = state.ghost && layout ? (layout.ghosts ?? []).find((gh) => gh.id === state.ghost) : null
  const ghostDetail = pickedGhost ? cgGhostDetailHtml(pickedGhost, { esc }) : ''
  const noCauses = layout && !layout.hasCauses
    ? '<div class="cg-guide">这张图还没有 causes 因果边：先回写事实，或点两个事件手连一条因果边（写通道有备份与日志）。线头与时钟已就位。</div>'
    : ''
  // OS-272 设计板：未来区种债（名称＋目标章，仅 > 写作前沿的章可落）；已写事件不给拖把。
  const designPanel = state.mode === 'design' ? `<div class="cg-design-bar" id="cg-design-bar">
    <span class="cg-design-t">设计板 · 写作前沿第 ${escAttr(layout?.writtenUpTo ?? 0)} 章</span>
    <input class="cg-seed-name" id="cg-seed-name" type="text" maxlength="40" placeholder="伏笔名（如：井底的信）" value="${escAttr(state.seedName || '')}" aria-label="计划伏笔名称"/>
    <select class="cg-seed-chapter" id="cg-seed-chapter" aria-label="挂到第几章">${(layout?.futureChapters ?? []).map((ch) => `<option value="${ch}"${Number(state.seedChapter) === ch ? ' selected' : ''}>第 ${ch} 章</option>`).join('') || '<option value="">（未来区没有可选章）</option>'}</select>
    <button class="cg-seed-btn" data-cg-seed="1"${(layout?.futureChapters ?? []).length ? '' : ' disabled'}>＋种一个伏笔</button>
    <span class="cg-design-hint">${esc(state.designHint || '计划债不算已种未收；下一章备课包会列出。拖计划债 ⋮⋮ 到其他章可改挂载（已写事件不可拖）。')}</span>
  </div>` : ''
  const mismatchLine = (layout?.mismatches ?? []).length
    ? `<span class="cg-mismatch-note">读者知情/POV 错位 ${layout.mismatches.length} 处（图中高亮）：${esc(layout.mismatches.slice(0, 2).map((m) => m.label).join('、'))}</span>`
    : ''
  return `<div class="cg-toolbar" id="cg-toolbar">
    <div class="cg-toolbar-row">
      <div class="ss-tabs cg-modes">${modes}</div>
      ${thumb}
    </div>
    ${designPanel}
    <div class="cg-toolbar-row cg-status">
      ${hint}
      <span class="cg-status-right">${ghostLine}${ghostDetail}${mismatchLine}</span>
    </div>
    ${noCauses}
  </div>`
}

/** 窄面板（≤675px）：当前章因果卡片——每事件一张卡，列上游三条/下游三条。 */
export function cgCardsHtml(layout, { esc = escAttr } = {}) {
  const nodes = layout?.nodes ?? []
  const events = nodes.filter((n) => n.kind === 'event')
  if (!events.length) return '<div class="cg-cards-empty">当前章窗口内没有事件节点——用顶部缩略条换一章。</div>'
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const label = (id) => cgTruncateLabel(byId.get(id)?.label || id, 14)
  return `<div class="cg-cards">${events.map((n) => {
    const ups = (layout.edges ?? []).filter((e) => e.to === n.id).slice(0, 3)
    const downs = (layout.edges ?? []).filter((e) => e.from === n.id).slice(0, 3)
    return `<section class="cg-card" data-cg-node="${escAttr(n.id)}">
      <div class="cg-card-head"><span class="cg-card-badge">${escAttr(n.badge || '·')}</span><b>${esc(cgTruncateLabel(n.label, 16))}</b>${n.fn ? `<span class="cg-card-fn">${escAttr(n.fn)}</span>` : ''}</div>
      <div class="cg-card-row"><span class="k">上游</span>${ups.length ? ups.map((e) => `<span class="cg-card-ref">${esc(label(e.from))}</span>`).join('') : '<span class="cg-card-none">无</span>'}</div>
      <div class="cg-card-row"><span class="k">下游</span>${downs.length ? downs.map((e) => `<span class="cg-card-ref">${esc(label(e.to))}</span>`).join('') : '<span class="cg-card-none">无</span>'}</div>
    </section>`
  }).join('')}</div>`
}

/** 因果图主区（工具条＋SVG 骨架＋窄面板卡片）。 */
export function cgBodyHtml({ fv, layout, esc = escAttr, text = (v) => String(v ?? '') } = {}) {
  const cg = fv?.cg || cgFreshCausalState()
  const causal = fv?.causal || {}
  if (causal.error) {
    return `<section class="surface-card ss-card ss-main-card">
      <div class="ss-card-head"><h3>因果</h3><span class="sub">读图失败</span></div>
      <div class="cg-guide">${esc(causal.error)}——数据端点 /api/fact/graph 不可达时这里如实报错，不画假图。</div>
    </section>`
  }
  if (!causal.loaded) {
    return `<section class="surface-card ss-card ss-main-card">
      <div class="ss-card-head"><h3>因果</h3><span class="sub">读图中…</span></div>
      <div class="loading" id="cg-loading">正在读因果图（条目＋推演账本投影）…</div>
    </section>`
  }
  return `<section class="surface-card ss-card ss-main-card ss-main-causal">
    <div class="ss-card-head"><h3>因果</h3><span class="sub">${esc(causal.bookId || '')} · ${layout ? `${layout.nodes.length} 节点 / ${layout.edges.length} 边` : ''}${causal.validation && causal.validation.ok === false ? ' · 结构校验有问题' : ''}</span></div>
    ${cgToolbarHtml(cg, layout, { esc, text })}
    <div class="cg-stage-wrap">
      <div class="cg-stage" id="cg-stage" data-cg-blank="1" data-cg-mode="${escAttr(cg.mode)}">
        <svg class="cg-svg" viewBox="0 0 ${layout ? layout.width : 800} ${layout ? layout.height : 200}" width="${layout ? layout.width : 800}" height="${layout ? layout.height : 200}" role="img" aria-label="因果图（${escAttr(cg.mode === 'causes' ? '因果分层' : '章×线头泳道')}）">
          <defs>
            <pattern id="cg-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" class="cg-hatch-line"/>
            </pattern>
          </defs>
          <g id="cg-frontier">${layout ? cgFrontierHtml(layout) : ''}</g>
          <g id="cg-lanes">${layout ? cgLanesHtml(layout, { esc }) : ''}</g>
          <g id="cg-axis">${layout ? cgAxisHtml(layout, { esc }) : ''}</g>
          <g id="cg-arcs">${layout ? cgArcsHtml(layout, { esc }) : ''}</g>
          <g id="cg-edges">${layout ? cgEdgesHtml(layout, cg, { esc }) : ''}</g>
          <g id="cg-ghosts">${layout ? cgGhostsHtml(layout, cg, { esc }) : ''}</g>
          <g id="cg-clocks">${layout ? cgClocksHtml(layout, { esc }) : ''}</g>
          <g id="cg-nodes">${layout ? cgNodesHtml(layout, cg, { esc }) : ''}</g>
        </svg>
      </div>
      <div class="cg-cards-zone">${layout ? cgCardsHtml(layout, { esc }) : ''}</div>
    </div>
    <p class="ss-chart-note">位置是确定性的：同一份数据每次渲染坐标完全相同；动了位置的就是倒叙/闪回。手连边经 fact 写通道（整书替换＋备份＋修改日志），成环在前端预检＋写协议后端闸双重拦截。</p>
  </section>`
}

/** 因果图右栏：图例＋结构校验＋数据来源。 */
export function cgSideHtml({ fv, esc = escAttr } = {}) {
  const causal = fv?.causal || {}
  const stats = causal.graph?.stats || null
  const validation = causal.validation || null
  const kv = (k, v) => `<div class="cg-side-row"><span>${esc(k)}</span><b>${escAttr(v)}</b></div>`
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>因果 · 读数</h3><span class="sub">${escAttr(causal.bookId || '')}</span></div>
    ${stats ? `${kv('节点', stats.nodeCount)}${kv('边', stats.edgeCount)}${kv('悬空悬念', stats.danglingHypotheses)}${kv('幽灵', causal.graph?.edges?.filter((e) => e.kind === 'ghost').length ?? 0)}` : '<p class="ss-side-note">还没有读到图。</p>'}
    ${validation ? (validation.ok
      ? '<p class="ss-side-note ok">结构校验：无环 ✓ 种收对账 ✓ 必然回放 ✓</p>'
      : `<div class="cg-side-warn">结构校验有 ${validation.issues.length} 条问题：<br>${validation.issues.slice(0, 3).map((i) => esc(cgTruncateLabel(i.message || i.code, 30))).join('<br>')}</div>`) : ''}
    <div class="cg-legend">
      <span><i class="cg-l inex"></i>▮ 必然</span>
      <span><i class="cg-l fate"></i>⚙ 命运</span>
      <span><i class="cg-l drama"></i>✦ 戏剧</span>
      <span><i class="cg-l neut"></i>无来源</span>
    </div>
    <p class="ss-side-note">泳道＝章×线头；伏笔是横跨多章的弧，未收的虚线指向「？」；时钟在泳道顶部，格子数＝max、点亮数＝value。</p>
  </section>`
}
