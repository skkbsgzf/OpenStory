/**
 * OS-263：factGraph 因果图投影与结构校验（纯函数、零 I/O，照 sceneContext 门风）。
 *
 * 节点四类：
 *   - event      事件节点（来源徽章 ▮必然/⚙命运/✦戏剧 + 戏剧功能 function）
 *   - clock      时钟节点（fronts 账本：状态链 0/3→3/3）
 *   - hypothesis 悬念节点（hypothesis 账本：seededAt/resolvedAt，open===true 为悬空）
 *   - ledger     账本写入节点（三本账：pov / reader / world）
 *
 * 边五类（方向＝因果方向）：
 *   - causes     事件A → 事件B（实线，继承来源徽章；指向不存在的条目时跳过并计入 warnings）
 *   - reveals    节点 → 账本写入节点 或 事件 → 悬念节点
 *   - advances   事件/拍 → 时钟节点（来自 front.trace 走格记录）
 *   - resolves   事件/导演动作 → 时钟节点 或 悬念节点
 *   - ghost      被筛掉的候选虚影（本单留空位；session.log 有筛除留痕时自动投影）
 *
 * 纪律（三条纯函数校验）：
 *   1. detectCausalCycles     因果无环
 *   2. auditHypothesisBalance 种收对账（铺垫必挂 hypothesis，揭示必挂靠已有 hypothesis）
 *   3. auditInevitableRoots   ▮ 必然节点可沿 causes 边回放到根
 */

import { clockTensionCurve } from './tensionCurve.mjs'
// OS-274：标准线读数作为投影的附加字段（同 OS-273 的 tensionCurve 口径），
// 端点从图里读 metrics，不必让契约壳直连引擎内部实现（S2.1/S2.11 边界）。
import { computePlotMetrics } from './plotStandardLine.mjs'

export const FACT_GRAPH_VERSION = 'fact-graph@1'

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]'
}

function str(value) {
  return String(value ?? '')
}

function trimmed(value) {
  return str(value).trim()
}

function badgeForSource(source) {
  const s = trimmed(source)
  if (s === '必然' || s === '▮') return '▮'
  if (s === '命运' || s === '⚙') return '⚙'
  if (s === '戏剧' || s === '✦') return '✦'
  return ''
}

function firstChapterOf(entry) {
  const chapters = Array.isArray(entry?.provenance?.chapters)
    ? entry.provenance.chapters.filter((n) => Number.isInteger(n))
    : []
  return chapters.length ? Math.min(...chapters) : null
}

function roundOf(obj) {
  if (Number.isInteger(obj?.round)) return obj.round
  if (Number.isInteger(obj?.provenance?.round)) return obj.provenance.round
  if (isPlainObject(obj?.seededAt) && Number.isInteger(obj.seededAt.round)) return obj.seededAt.round
  if (Number.isInteger(obj?.seededAt)) return obj.seededAt
  return null
}

/**
 * 纯函数投影：fact 条目 + 推演会话状态 → 因果图（四类节点、五类边、warnings、stats）。
 * 旧库没有任何新键（causes/function/seededAt/resolvedAt）时返回「有节点、无边」且不报错。
 */
export function buildFactGraph({ entries = [], session = null, fronts = null } = {}) {
  const list = Array.isArray(entries) ? entries.filter(isPlainObject) : []
  const state = isPlainObject(session) ? session : {}
  const frontList = Array.isArray(fronts)
    ? fronts.filter(isPlainObject)
    : (Array.isArray(state.fronts) ? state.fronts.filter(isPlainObject) : [])
  const logList = Array.isArray(state.log) ? state.log.filter(isPlainObject) : []

  const nodes = []
  const edges = []
  const warnings = []
  const nodeById = new Map()
  const entryIdToNodeId = new Map()
  const roundToEventNodeId = new Map()
  const hypothesisNodeIds = new Set()

  const addNode = (node) => {
    if (!node?.id) return
    if (nodeById.has(node.id)) {
      warnings.push({
        code: 'DUPLICATE_NODE_ID',
        nodeId: node.id,
        message: `因果图存在重复节点 id：${node.id}（已保留首个节点）`
      })
      return
    }
    nodeById.set(node.id, node)
    nodes.push(node)
  }

  let edgeSeq = 0
  const addEdge = (edge) => {
    edgeSeq += 1
    edges.push({ id: `edge-${edgeSeq}`, ...edge })
  }

  // 1. 悬念节点（hypothesis）与事件节点（event）
  const pendingCauses = []
  const pendingReveals = []

  for (const entry of list) {
    if (entry.layer !== 'plot') continue
    const eId = trimmed(entry.id) || trimmed(entry.name)
    if (!eId) continue

    if (entry.hypothesis === true) {
      const open = entry.open !== false
      addNode({
        id: eId,
        kind: 'hypothesis',
        entryId: eId,
        label: trimmed(entry.name) || trimmed(entry.definition) || eId,
        definition: trimmed(entry.definition),
        open,
        dangling: open,
        // OS-272：planned 是独立键（不改 status 枚举）；设计板未来区种的债不算「已种未收」。
        planned: entry.planned === true,
        plannedAt: isPlainObject(entry.plannedAt) || entry.plannedAt !== undefined ? entry.plannedAt : null,
        seededAt: entry.seededAt ?? null,
        resolvedAt: entry.resolvedAt ?? null,
        chapter: firstChapterOf(entry),
        round: roundOf(entry)
      })
      entryIdToNodeId.set(eId, eId)
      hypothesisNodeIds.add(eId)
      continue
    }

    const events = Array.isArray(entry.events) && entry.events.length
      ? entry.events.filter(isPlainObject)
      : null

    if (events) {
      events.forEach((ev, idx) => {
        const evId = trimmed(ev.id) || (events.length === 1 ? eId : `${eId}#${ev.index ?? idx}`)
        const source = trimmed(ev.source) || trimmed(entry.provenance?.source)
        const fn = trimmed(ev.function) || trimmed(entry.function) || null
        const evRound = Number.isInteger(ev.round) ? ev.round : roundOf(entry)
        const evChapter = Number.isInteger(ev.chapter) ? ev.chapter : firstChapterOf(entry)
        addNode({
          id: evId,
          kind: 'event',
          entryId: eId,
          label: trimmed(ev.title) || trimmed(ev.content) || trimmed(entry.name) || evId,
          source: source || null,
          badge: badgeForSource(source),
          function: fn,
          // OS-274 下钻读数「有代价的收束占比」只从图读 OS-268 写下的 cost，不另算一套。
          cost: ev.cost ?? null,
          isRoot: ev.isRoot === true || entry.isRoot === true,
          chapter: evChapter,
          round: evRound,
          index: Number.isInteger(ev.index) ? ev.index : idx
        })
        if (!entryIdToNodeId.has(eId)) entryIdToNodeId.set(eId, evId)
        if (evRound !== null && !roundToEventNodeId.has(evRound)) roundToEventNodeId.set(evRound, evId)

        if (Array.isArray(ev.causes)) {
          for (const causeRef of ev.causes) {
            pendingCauses.push({ fromRef: trimmed(causeRef), toId: evId, source, badge: badgeForSource(source) })
          }
        }
        if (Array.isArray(ev.reveals)) {
          for (const targetRef of ev.reveals) {
            pendingReveals.push({ fromId: evId, toRef: trimmed(targetRef) })
          }
        } else if (typeof ev.reveals === 'string' && ev.reveals.trim()) {
          pendingReveals.push({ fromId: evId, toRef: trimmed(ev.reveals) })
        }
        if (ev.track === 'hypothesis' && trimmed(ev.hypothesisId)) {
          pendingReveals.push({ fromId: evId, toRef: trimmed(ev.hypothesisId), isSeed: true })
        }
      })
    } else {
      const source = trimmed(entry.provenance?.source)
      const fn = trimmed(entry.function) || null
      const evRound = roundOf(entry)
      addNode({
        id: eId,
        kind: 'event',
        entryId: eId,
        label: trimmed(entry.name) || trimmed(entry.definition) || eId,
        source: source || null,
        badge: badgeForSource(source),
        function: fn,
        cost: entry.cost ?? null,
        isRoot: entry.isRoot === true,
        chapter: firstChapterOf(entry),
        round: evRound,
        index: 0
      })
      entryIdToNodeId.set(eId, eId)
      if (evRound !== null && !roundToEventNodeId.has(evRound)) roundToEventNodeId.set(evRound, eId)
      if (Array.isArray(entry.causes)) {
        for (const causeRef of entry.causes) {
          pendingCauses.push({ fromRef: trimmed(causeRef), toId: eId, source, badge: badgeForSource(source) })
        }
      }
      if (Array.isArray(entry.reveals)) {
        for (const targetRef of entry.reveals) {
          pendingReveals.push({ fromId: eId, toRef: trimmed(targetRef) })
        }
      } else if (typeof entry.reveals === 'string' && entry.reveals.trim()) {
        pendingReveals.push({ fromId: eId, toRef: trimmed(entry.reveals) })
      }
    }
  }

  // 2. 时钟节点（fronts）与 advances / resolves 边
  for (const front of frontList) {
    const fId = trimmed(front.id)
    if (!fId) continue
    const clock = isPlainObject(front.clocks?.impending) ? front.clocks.impending : { value: 0, max: 6, filled: false }
    const trace = Array.isArray(front.trace) ? front.trace.filter(isPlainObject) : []
    const steps = trace
      .filter((t) => Number.isInteger(t.value))
      .map((t) => `${t.value}/${clock.max}`)
    const chain = steps.length ? `0/${clock.max}→${steps.join('→')}` : `${clock.value ?? 0}/${clock.max}`

    addNode({
      id: fId,
      kind: 'clock',
      label: trimmed(front.name) || fId,
      value: Number(clock.value) || 0,
      max: Number(clock.max) || 6,
      filled: clock.filled === true,
      status: trimmed(front.status) || 'active',
      fromHypothesis: trimmed(front.fromHypothesis) || null,
      resolvedAtRound: Number.isInteger(front.resolvedAtRound) ? front.resolvedAtRound : null,
      chain
    })

    for (const step of trace) {
      const round = Number.isInteger(step.atRound) ? step.atRound : null
      const sourceNodeId = trimmed(step.eventId)
        || (round !== null ? roundToEventNodeId.get(round) : null)
      if (step.clock === 'none' && front.status === 'resolved') {
        if (sourceNodeId && nodeById.has(sourceNodeId)) {
          addEdge({ kind: 'resolves', from: sourceNodeId, to: fId, round, note: trimmed(step.note) })
        }
        const hypRef = trimmed(front.fromHypothesis)
        if (hypRef && hypothesisNodeIds.has(hypRef) && sourceNodeId && nodeById.has(sourceNodeId)) {
          addEdge({ kind: 'resolves', from: sourceNodeId, to: hypRef, round, note: trimmed(step.note) })
        }
      } else if (Number.isInteger(step.value)) {
        if (sourceNodeId && nodeById.has(sourceNodeId)) {
          addEdge({
            kind: 'advances',
            from: sourceNodeId,
            to: fId,
            round,
            value: step.value,
            max: Number(clock.max) || 6,
            filled: step.filled === true,
            note: trimmed(step.note)
          })
        }
      }
    }
  }

  // 3. 账本写入节点（ledger：POV 知情 / 读者知情 / 世界事实）与 reveals 边
  let ledgerSeq = 0
  for (const record of logList) {
    if (record.kind === 'ledger-write' || record.kind === 'knowledge-delta') {
      ledgerSeq += 1
      const lId = trimmed(record.id) || `ledger-${ledgerSeq}`
      const book = trimmed(record.book) || (record.pov ? 'pov' : 'world')
      addNode({
        id: lId,
        kind: 'ledger',
        book,
        label: trimmed(record.label) || trimmed(record.text) || lId,
        pov: trimmed(record.pov) || null,
        round: Number.isInteger(record.round) ? record.round : null
      })
      const fromId = trimmed(record.eventId)
        || (Number.isInteger(record.round) ? roundToEventNodeId.get(record.round) : null)
      if (fromId && nodeById.has(fromId)) {
        addEdge({ kind: 'reveals', from: fromId, to: lId, book })
      }
    }
    // 幽灵边（被筛掉的候选虚影；本单留空位，有数据就投）
    if (record.kind === 'screen-rejected' || record.kind === 'ghost') {
      const fromId = trimmed(record.fromEventId)
        || (Number.isInteger(record.round) ? roundToEventNodeId.get(record.round) : null)
      addEdge({
        kind: 'ghost',
        from: fromId && nodeById.has(fromId) ? fromId : null,
        to: null,
        round: Number.isInteger(record.round) ? record.round : null,
        tier: trimmed(record.tier) || 'unknown',
        text: trimmed(record.text),
        reason: trimmed(record.reason)
      })
    }
  }

  // 3b. 读者知情账本（OS-276）：条目级 readerCognition.firstMention === true ＝「读者在此已知这条」。
  // 这是第三本账（读者），与 POV 知情（character.knowledge／book:'pov'）严格分开：
  // 节点 book 固定 'reader'、pov 恒为 null——不许把它当 POV 知情用。
  // supplementNeeded === true 表示「读者只知道个引子，还差补叙」→ 标成未完成（complete:false）。
  // 旧条目没有 readerCognition ＝ 不生成任何节点（零影响）。
  for (const entry of list) {
    const cognition = isPlainObject(entry.readerCognition) ? entry.readerCognition : null
    if (!cognition || cognition.firstMention !== true) continue
    const eId = trimmed(entry.id) || trimmed(entry.name)
    if (!eId) continue
    const lId = `reader-${eId}`
    addNode({
      id: lId,
      kind: 'ledger',
      book: 'reader',
      entryId: eId,
      label: trimmed(entry.name) || trimmed(entry.definition) || eId,
      pov: null,
      supplementNeeded: cognition.supplementNeeded === true,
      complete: cognition.supplementNeeded !== true,
      chapter: firstChapterOf(entry),
      round: roundOf(entry)
    })
  }

  // 4. 解析 causes 边（悬空引用跳过并计入 warnings，不做级联）
  for (const item of pendingCauses) {
    const resolvedFrom = nodeById.has(item.fromRef)
      ? item.fromRef
      : (entryIdToNodeId.get(item.fromRef) ?? null)
    if (!resolvedFrom || !nodeById.has(resolvedFrom)) {
      warnings.push({
        code: 'DANGLING_CAUSE_REF',
        fromRef: item.fromRef,
        toId: item.toId,
        message: `事件 ${item.toId} 的 causes 引用了不存在的条目或事件：${item.fromRef}`
      })
      continue
    }
    addEdge({
      kind: 'causes',
      from: resolvedFrom,
      to: item.toId,
      source: item.source || null,
      badge: item.badge || ''
    })
  }

  // 5. 解析 reveals 边（事件 → 悬念 / 账本节点）
  for (const item of pendingReveals) {
    const resolvedTo = nodeById.has(item.toRef)
      ? item.toRef
      : (entryIdToNodeId.get(item.toRef) ?? null)
    if (!resolvedTo || !nodeById.has(resolvedTo)) {
      warnings.push({
        code: 'DANGLING_REVEAL_REF',
        fromId: item.fromId,
        toRef: item.toRef,
        message: `事件 ${item.fromId} 的 reveals 引用了不存在的目标：${item.toRef}`
      })
      continue
    }
    addEdge({ kind: 'reveals', from: item.fromId, to: resolvedTo })
  }

  const countBy = (arr, key) => {
    const out = {}
    for (const item of arr) {
      const k = item[key] || 'unknown'
      out[k] = (out[k] || 0) + 1
    }
    return out
  }

  const graph = {
    version: FACT_GRAPH_VERSION,
    nodes,
    edges,
    warnings,
    stats: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodesByKind: countBy(nodes, 'kind'),
      edgesByKind: countBy(edges, 'kind'),
      // OS-272：planned（设计板未来区的计划债）不算「已种未收」。
      danglingHypotheses: nodes.filter((n) => n.kind === 'hypothesis' && n.open === true && n.planned !== true).length
    },
    // OS-273：fronts 时钟张力的服务端投影（分析卡只读它，不在浏览器侧另算一套）。
    // 纯函数、无 clock 时 points 为空；lint 结构与既有字段一个不动。
    tensionCurve: clockTensionCurve({ nodes, edges })
  }
  // OS-274：只附加一个 metrics 字段；版本/节点/边/警告/统计/tensionCurve 形状一个不动。
  graph.metrics = computePlotMetrics(graph)
  return graph
}

/**
 * 校验规则 1：因果无环检测（仅检查 causes 子图）。
 * 返回 { ok, cycles }，每个 cycle 为成环节点 id 数组。
 */
export function detectCausalCycles(graph) {
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const adj = new Map()
  const allNodes = new Set()
  for (const edge of edges) {
    if (edge.kind !== 'causes' || !edge.from || !edge.to) continue
    allNodes.add(edge.from)
    allNodes.add(edge.to)
    if (!adj.has(edge.from)) adj.set(edge.from, [])
    adj.get(edge.from).push(edge.to)
  }

  const WHITE = 0
  const GRAY = 1
  const BLACK = 2
  const color = new Map()
  const stack = []
  const cycles = []

  const dfs = (u) => {
    color.set(u, GRAY)
    stack.push(u)
    for (const v of adj.get(u) ?? []) {
      const state = color.get(v) ?? WHITE
      if (state === GRAY) {
        const start = stack.indexOf(v)
        cycles.push([...stack.slice(start), v])
      } else if (state === WHITE) {
        dfs(v)
      }
    }
    stack.pop()
    color.set(u, BLACK)
  }

  for (const id of allNodes) {
    if ((color.get(id) ?? WHITE) === WHITE) dfs(id)
  }

  return { ok: cycles.length === 0, cycles }
}

/**
 * 校验规则 2：种收对账。
 *   - 「铺垫」类事件必须挂 hypothesis（存在从该事件指向 hypothesis 的真实边）；
 *   - 「揭示」类事件必须挂靠已有 hypothesis（存在 reveals/resolves 边指向已存在的 hypothesis 节点）。
 */
export function auditHypothesisBalance(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const warnings = Array.isArray(graph?.warnings) ? graph.warnings : []
  const hypIds = new Set(nodes.filter((n) => n.kind === 'hypothesis').map((n) => n.id))

  const issues = []
  for (const node of nodes) {
    if (node.kind !== 'event') continue
    if (node.function === '铺垫') {
      const linkedHyp = edges.some((e) => e.from === node.id && hypIds.has(e.to))
      if (!linkedHyp) {
        issues.push({
          code: 'FORESHADOW_WITHOUT_HYPOTHESIS',
          nodeId: node.id,
          message: `铺垫类事件 ${node.id} 未挂靠任何 hypothesis 条目`
        })
      }
    }
    if (node.function === '揭示') {
      const linkedHyp = edges.some((e) =>
        (e.kind === 'reveals' || e.kind === 'resolves' || e.kind === 'causes')
        && e.from === node.id
        && hypIds.has(e.to)
      )
      const hasDanglingReveal = warnings.some((w) => w.code === 'DANGLING_REVEAL_REF' && w.fromId === node.id)
      if (!linkedHyp || hasDanglingReveal) {
        issues.push({
          code: 'REVEAL_WITHOUT_HYPOTHESIS',
          nodeId: node.id,
          message: `揭示类事件 ${node.id} 未挂靠已存在的 hypothesis 条目`
        })
      }
    }
  }

  return { ok: issues.length === 0, issues }
}

/**
 * 校验规则 3：▮ 必然节点可沿 causes 边回放到根（无入边的前提/根事件）。
 */
export function auditInevitableRoots(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const parents = new Map()
  for (const edge of edges) {
    if (edge.kind !== 'causes' || !edge.from || !edge.to) continue
    if (!parents.has(edge.to)) parents.set(edge.to, [])
    parents.get(edge.to).push(edge.from)
  }

  const canReachRoot = (startId) => {
    const visited = new Set()
    const queue = [startId]
    while (queue.length) {
      const cur = queue.shift()
      if (visited.has(cur)) continue
      visited.add(cur)
      const ps = parents.get(cur) ?? []
      if (ps.length === 0) {
        // 到达一个无入边节点；只有它是根前提或不是 startId 自身（或者 startId 本身标了 isRoot）才算有因
        if (cur !== startId || nodeMap.get(cur)?.isRoot === true) return true
        continue
      }
      for (const p of ps) {
        if (!visited.has(p)) queue.push(p)
      }
    }
    return false
  }

  const issues = []
  for (const node of nodes) {
    if (node.kind !== 'event') continue
    const isInevitable = node.badge === '▮' || node.source === '必然'
    if (!isInevitable || node.isRoot === true) continue
    if (!canReachRoot(node.id)) {
      issues.push({
        code: 'INEVITABLE_WITHOUT_ROOT',
        nodeId: node.id,
        message: `▮ 必然节点 ${node.id} 无法沿 causes 边回放到根节点`
      })
    }
  }

  return { ok: issues.length === 0, issues }
}

/* ---------- OS-271 结构 lint（四项：自环复用上面 detectCausalCycles）---------- */

/** 单点依赖入度阈值：严格大于 5 起报（可经 options.inDegreeLimit 覆盖）。 */
export const LINT_IN_DEGREE_LIMIT = 5
/** 悬空超龄阈值：有章锚点按章计、否则按拍计（可经 options 覆盖）。 */
export const LINT_OVERDUE_CHAPTERS = 3
export const LINT_OVERDUE_ROUNDS = 10

function lintEdges(graph) {
  return (Array.isArray(graph?.edges) ? graph.edges : [])
    .filter((edge) => edge && typeof edge.from === 'string' && edge.from && typeof edge.to === 'string' && edge.to)
}

function lintNodes(graph) {
  return Array.isArray(graph?.nodes) ? graph.nodes.filter((node) => node && typeof node.id === 'string' && node.id) : []
}

function integerOf(value) {
  return Number.isInteger(value) ? value : null
}

/**
 * lint ① 死支线：入度出度双零（整张图里既不指向别人、也没人指向它的孤立节点）。
 */
export function lintDeadBranches(graph) {
  const edges = lintEdges(graph)
  const connected = new Set()
  for (const edge of edges) { connected.add(edge.from); connected.add(edge.to) }
  const issues = lintNodes(graph)
    .filter((node) => !connected.has(node.id))
    .map((node) => ({
      code: 'DEAD_BRANCH',
      nodeId: node.id,
      kind: node.kind ?? 'unknown',
      message: `死支线：节点 ${node.id} 入度与出度均为 0`
    }))
  return { ok: issues.length === 0, issues }
}

/**
 * lint ② 单点依赖：某节点入度爆高（strictly > 阈值，默认 5）。
 */
export function lintSinglePointDependencies(graph, options = {}) {
  const limit = Number.isInteger(options?.inDegreeLimit) ? options.inDegreeLimit : LINT_IN_DEGREE_LIMIT
  const indegree = new Map()
  for (const edge of lintEdges(graph)) indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1)
  const issues = lintNodes(graph)
    .filter((node) => (indegree.get(node.id) ?? 0) > limit)
    .map((node) => ({
      code: 'SINGLE_POINT_DEPENDENCY',
      nodeId: node.id,
      inDegree: indegree.get(node.id),
      threshold: limit,
      message: `单点依赖：节点 ${node.id} 入度 ${indegree.get(node.id)} > ${limit}`
    }))
  return { ok: issues.length === 0, issues, threshold: limit }
}

/**
 * lint ③ 悬空超龄：open hypothesis 挂得太久。
 * 有章锚点（chapter 或 seededAt.chapter）用章计，否则用拍计；
 * 参照点取图中最大章号/拍号（纯函数，不读当前库与时钟）。
 */
export function lintOverdueDangling(graph, options = {}) {
  const chapterLimit = Number.isInteger(options?.maxChapters) ? options.maxChapters : LINT_OVERDUE_CHAPTERS
  const roundLimit = Number.isInteger(options?.maxRounds) ? options.maxRounds : LINT_OVERDUE_ROUNDS
  const nodes = lintNodes(graph)
  let maxChapter = null
  let maxRound = null
  for (const node of nodes) {
    const chapter = integerOf(node.chapter) ?? integerOf(node.seededAt?.chapter)
    if (chapter !== null) maxChapter = Math.max(maxChapter ?? chapter, chapter)
    const round = integerOf(node.round) ?? integerOf(node.seededAt?.round)
    if (round !== null) maxRound = Math.max(maxRound ?? round, round)
    // seededAt 的裸数字也是锚点：本节点有章按章计，否则按拍计
    const bare = integerOf(node.seededAt)
    if (bare !== null) {
      if (chapter !== null) maxChapter = Math.max(maxChapter ?? bare, bare)
      else maxRound = Math.max(maxRound ?? bare, bare)
    }
  }
  const issues = []
  for (const node of nodes) {
    // OS-272：设计板种的计划债不算逾期悬空——它们本来就没写进正文，不参与超龄判定。
    if (node.kind !== 'hypothesis' || node.open !== true || node.planned === true) continue
    const seeded = node.seededAt
    const seededChapter = integerOf(node.chapter) ?? integerOf(seeded?.chapter)
    const seededRound = integerOf(seeded?.round) ?? integerOf(node.round)
      ?? (seededChapter === null ? integerOf(seeded) : null)
    let age = null
    let metric = ''
    let limit = 0
    if (seededChapter !== null && maxChapter !== null) {
      age = maxChapter - seededChapter
      metric = 'chapter'
      limit = chapterLimit
    } else if (seededRound !== null && maxRound !== null) {
      age = maxRound - seededRound
      metric = 'round'
      limit = roundLimit
    }
    if (age !== null && age > limit) {
      issues.push({
        code: 'OVERDUE_DANGLING',
        nodeId: node.id,
        age,
        metric,
        threshold: limit,
        message: `悬空超龄：悬念 ${node.id} 已悬 ${age} ${metric === 'chapter' ? '章' : '拍'}（阈值 ${limit}）`
      })
    }
  }
  return { ok: issues.length === 0, issues, thresholds: { chapters: chapterLimit, rounds: roundLimit } }
}

/**
 * 结构 lint 综合投影：自环直接调 detectCausalCycles（无第二份环检测），
 * 另加死支线 / 单点依赖 / 悬空超龄三项纯函数。
 */
export function lintFactGraph(graph, options = {}) {
  const cycles = detectCausalCycles(graph).cycles
  const dead = lintDeadBranches(graph)
  const single = lintSinglePointDependencies(graph, options)
  const overdue = lintOverdueDangling(graph, options)
  const issues = [
    ...cycles.map((cycle) => ({
      code: 'CAUSAL_CYCLE', cycle,
      message: `检测到因果环：${cycle.join(' → ')}`
    })),
    ...dead.issues,
    ...single.issues,
    ...overdue.issues
  ]
  return {
    ok: issues.length === 0,
    issues,
    cycles,
    counts: {
      causalCycle: cycles.length,
      deadBranch: dead.issues.length,
      singlePointDependency: single.issues.length,
      overdueDangling: overdue.issues.length
    },
    thresholds: single.threshold !== undefined
      ? { inDegreeLimit: single.threshold, ...overdue.thresholds }
      : overdue.thresholds
  }
}

/** 综合校验：无环 + 种收对账 + 必然回放（lint 另附，不混入 ok/issues 语义）。 */
export function validateFactGraph(graph) {
  const cycleResult = detectCausalCycles(graph)
  const balanceResult = auditHypothesisBalance(graph)
  const rootResult = auditInevitableRoots(graph)
  const issues = [
    ...cycleResult.cycles.map((cycle) => ({
      code: 'CAUSAL_CYCLE',
      cycle,
      message: `检测到因果环：${cycle.join(' → ')}`
    })),
    ...balanceResult.issues,
    ...rootResult.issues
  ]
  return {
    ok: issues.length === 0,
    cycles: cycleResult.cycles,
    hypothesisIssues: balanceResult.issues,
    inevitableIssues: rootResult.issues,
    issues,
    // OS-271：结构 lint 是只读附加投影，四条各自计数；不改变上面三条的 ok/issues 口径。
    lint: lintFactGraph(graph)
  }
}
