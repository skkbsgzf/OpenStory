/**
 * OS-274：剧情标准线（五硬伤＋五区间＋四象限＋只读下钻）。
 *
 * 纯函数、零 I/O、零模型、零浏览器存储：只吃 buildFactGraph 的图对象。
 * 定位是「宽线」——只回答有没有结构性的坏，不回答好不好；不产总分、不产等级。
 *
 * 复用纪律：收了没种复用 auditHypothesisBalance、必然无因复用 auditInevitableRoots、
 * 因果成环复用 detectCausalCycles；本文件只新写「孤岛事件」与「时钟违例」两项。
 * 五区间按常量表分档，按章/拍窗口报最差窗口，不报全书均分。
 * 无 causes 边或没有 hypothesis 时相关区间如实报「数据不足」，不判绿也不判红。
 */

import { auditHypothesisBalance, auditInevitableRoots, detectCausalCycles } from './factGraph.mjs'

export const PLOT_STANDARD_VERSION = 'plot-standard-line@1'
export const PLOT_INSUFFICIENT_TEXT = '数据不足（先回写事实或手连因果边）'

/** 带宽常量表（起始值，待回测校准；题材差异留后续，不进设置页）。 */
export const PLOT_BAND_TABLE = Object.freeze({
  deadNodeRate: Object.freeze({ label: '死节点率', unit: '%', better: 'lower', green: 5, yellow: 15 }),
  uncollectedRate: Object.freeze({ label: '应收未收率', unit: '%', better: 'lower', green: 15, yellow: 30 }),
  coincidenceResolveRate: Object.freeze({ label: '巧合解题率', unit: '%', better: 'lower', green: 20, yellow: 35 }),
  concurrentThreads: Object.freeze({ label: '同时在线线头数', unit: '个', better: 'lower', green: 6, yellow: 9 }),
  reuseRate: Object.freeze({ label: '复用率', unit: '%', better: 'higher', green: 25, yellow: 10 })
})

/** 种收悬龄窗口：有章锚点按章，否则按拍（取有锚点的那个）。 */
export const PLOT_SEED_WINDOW = Object.freeze({ chapters: 10, rounds: 30 })
/** 四象限组织度的中线；只是落点提示，不判好坏。 */
export const PLOT_ORGANIZATION_CENTER = 60

export const PLOT_HARD_DEFECTS = Object.freeze([
  Object.freeze({ id: 'revealWithoutSeed', label: '收了没种', needs: 'hypothesis', source: 'auditHypothesisBalance' }),
  Object.freeze({ id: 'inevitableWithoutRoot', label: '必然无因', needs: 'causes', source: 'auditInevitableRoots' }),
  Object.freeze({ id: 'causalCycle', label: '因果成环', needs: 'causes', source: 'detectCausalCycles' }),
  Object.freeze({ id: 'isolatedEvent', label: '孤岛事件', needs: 'causes', source: 'auditIsolatedEvents' }),
  Object.freeze({ id: 'clockViolation', label: '时钟违例', needs: 'clock', source: 'auditClockViolations' })
])

export const PLOT_INTERVALS = Object.freeze([
  Object.freeze({ id: 'deadNodeRate', label: '死节点率', needs: ['causes'], jump: 'causal', formula: '入度＝0 且出度＝0 的事件／事件总数（排除叙事前沿）' }),
  Object.freeze({ id: 'uncollectedRate', label: '应收未收率', needs: ['hypothesis'], jump: 'ledger', formula: '悬龄超窗的 open hypothesis／曾种下的 hypothesis' }),
  Object.freeze({ id: 'coincidenceResolveRate', label: '巧合解题率', needs: ['causes'], jump: 'causal', formula: '收束前线事件里，入边全是 ✦ 或没有入边的占比' }),
  Object.freeze({ id: 'concurrentThreads', label: '同时在线线头数', needs: ['causes', 'hypothesis'], jump: 'ledger', formula: '章窗口内未收悬念＋活跃前线＋未闭合脉络的峰值' }),
  Object.freeze({ id: 'reuseRate', label: '复用率', needs: ['causes'], jump: 'causal', formula: '承担 ≥2 种边角色的事件占比' })
])

const EDGE_KINDS = Object.freeze(['causes', 'reveals', 'advances', 'resolves'])
const BAND_RANK = Object.freeze({ insufficient: 0, green: 1, yellow: 2, red: 3 })

function intOf(value) {
  return Number.isInteger(value) ? value : null
}

function nodesOf(graph, kind) {
  return (Array.isArray(graph?.nodes) ? graph.nodes : [])
    .filter((node) => node && node.id && (kind === undefined || node.kind === kind))
}

function edgesOf(graph, kind) {
  return (Array.isArray(graph?.edges) ? graph.edges : []).filter((edge) => edge && (kind === undefined || edge.kind === kind))
}

function chapterOf(node) {
  return intOf(node?.chapter) ?? intOf(node?.seededAt?.chapter)
}

function roundOf(node) {
  return intOf(node?.round) ?? intOf(node?.seededAt?.round)
    ?? (chapterOf(node) === null && Number.isInteger(node?.seededAt) ? node.seededAt : null)
}

function seedChapterOf(node) {
  return chapterOf(node)
}

function seedRoundOf(node) {
  return roundOf(node)
}

function windowKeyOf(node) {
  const chapter = chapterOf(node)
  if (chapter !== null) return `ch:${chapter}`
  const round = roundOf(node)
  if (round !== null) return `rd:${round}`
  return 'na'
}

function windowLabelOf(key) {
  const match = /^(ch|rd):(-?\d+)$/u.exec(String(key))
  if (!match) return '未锚定'
  return match[1] === 'ch' ? `第${match[2]}章` : `第${match[2]}拍`
}

function windowOrderOf(key) {
  if (key === 'na') return [2, 0]
  const match = /^(ch|rd):(-?\d+)$/u.exec(String(key))
  if (!match) return [2, 0]
  return [match[1] === 'ch' ? 0 : 1, Number(match[2])]
}

function maxOf(nodes, pick) {
  let max = null
  for (const node of nodes) {
    const value = pick(node)
    if (value !== null) max = Math.max(max ?? value, value)
  }
  return max
}

function percent(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null
}

function groupBy(items, keyOf) {
  const groups = new Map()
  for (const item of items) {
    const key = keyOf(item)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return groups
}

/** 绿/黄/红分档：lower 越低越好（≤绿绿、≤黄黄），higher 越高越好（≥绿绿、≥黄黄）。 */
export function plotBandOf(id, value) {
  const band = PLOT_BAND_TABLE[id]
  if (!band || !Number.isFinite(value)) return 'insufficient'
  if (band.better === 'higher') {
    if (value >= band.green) return 'green'
    if (value >= band.yellow) return 'yellow'
    return 'red'
  }
  if (value <= band.green) return 'green'
  if (value <= band.yellow) return 'yellow'
  return 'red'
}

function sortWindows(id, windows) {
  const band = PLOT_BAND_TABLE[id]
  return [...windows].sort((left, right) => {
    const rank = (BAND_RANK[right.band] ?? 0) - (BAND_RANK[left.band] ?? 0)
    if (rank) return rank
    if (left.value !== null && right.value !== null && left.value !== right.value) {
      return band?.better === 'higher' ? left.value - right.value : right.value - left.value
    }
    if (left.value === null && right.value !== null) return 1
    if (left.value !== null && right.value === null) return -1
    const [leftKind, leftNo] = windowOrderOf(left.key)
    const [rightKind, rightNo] = windowOrderOf(right.key)
    return leftKind - rightKind || leftNo - rightNo
  })
}

function finalizeInterval(id, windows) {
  const sorted = sortWindows(id, windows)
  const worst = sorted.find((item) => item.value !== null) ?? null
  return {
    value: worst?.value ?? null,
    band: worst?.band ?? 'insufficient',
    worstWindow: worst ? { key: worst.key, label: worst.label, value: worst.value, band: worst.band } : null,
    windows: sorted
  }
}

function emptyWindow(id, key, extra = {}) {
  return {
    key, label: windowLabelOf(key), value: null, band: 'insufficient', ...extra
  }
}

function isFrontier(event, maxChapter, maxRound) {
  const chapter = chapterOf(event)
  if (chapter !== null && maxChapter !== null && chapter === maxChapter) return true
  const round = intOf(event.round)
  return round !== null && maxRound !== null && round >= maxRound - 2
}

/* ---------- 五区间（各自按窗口算，finalize 只报最差窗口）---------- */

function deadNodeRate(graph) {
  const events = nodesOf(graph, 'event')
  const maxChapter = maxOf(events, chapterOf)
  const maxRound = maxOf(events, (node) => intOf(node.round))
  const degree = new Map(events.map((event) => [event.id, { in: 0, out: 0 }]))
  for (const edge of edgesOf(graph)) {
    if (!edge.from || !edge.to) continue
    if (degree.has(edge.from)) degree.get(edge.from).out += 1
    if (degree.has(edge.to)) degree.get(edge.to).in += 1
  }
  const windows = [...groupBy(events, windowKeyOf).entries()].map(([key, list]) => {
    const scoped = list.filter((event) => !isFrontier(event, maxChapter, maxRound))
    const dead = scoped.filter((event) => {
      const value = degree.get(event.id)
      return value && value.in === 0 && value.out === 0
    }).length
    const value = percent(dead, scoped.length)
    return { ...emptyWindow('deadNodeRate', key, { total: scoped.length, dead }), value, band: plotBandOf('deadNodeRate', value) }
  })
  return finalizeInterval('deadNodeRate', windows)
}

function uncollectedRate(graph) {
  const hypotheses = nodesOf(graph, 'hypothesis')
  const eventIds = new Set(nodesOf(graph, 'event').map((event) => event.id))
  const seedEdges = new Set(edgesOf(graph, 'reveals')
    .filter((edge) => eventIds.has(edge.from) && edge.to)
    .map((edge) => edge.to))
  const seeded = hypotheses.filter((hyp) =>
    intOf(hyp.seededAt) !== null || seedChapterOf(hyp) !== null || seedRoundOf(hyp) !== null || seedEdges.has(hyp.id))
  const maxChapter = maxOf(nodesOf(graph), chapterOf)
  const maxRound = maxOf(nodesOf(graph), roundOf)
  let overdueTotal = 0
  const windows = [...groupBy(seeded, windowKeyOf).entries()].map(([key, list]) => {
    let overdue = 0
    for (const hyp of list) {
      const chapter = seedChapterOf(hyp)
      const round = seedRoundOf(hyp)
      let age = null
      let limit = 0
      let metric = ''
      if (chapter !== null && maxChapter !== null) {
        age = maxChapter - chapter
        limit = PLOT_SEED_WINDOW.chapters
        metric = 'chapter'
      } else if (round !== null && maxRound !== null) {
        age = maxRound - round
        limit = PLOT_SEED_WINDOW.rounds
        metric = 'round'
      }
      if (hyp.open === true && age !== null && age > limit) overdue += 1
    }
    overdueTotal += overdue
    const value = percent(overdue, list.length)
    return { ...emptyWindow('uncollectedRate', key, { total: list.length, overdue, metric: list[0] ? (seedChapterOf(list[0]) !== null ? 'chapter' : 'round') : '' }), value, band: plotBandOf('uncollectedRate', value) }
  })
  return { ...finalizeInterval('uncollectedRate', windows), globalOverdue: overdueTotal, seededTotal: seeded.length }
}

function coincidenceResolveRate(graph) {
  const events = nodesOf(graph, 'event')
  const byId = new Map(events.map((event) => [event.id, event]))
  const incoming = new Map()
  for (const edge of edgesOf(graph, 'causes')) {
    if (!edge.to || !edge.from) continue
    if (!incoming.has(edge.to)) incoming.set(edge.to, [])
    incoming.get(edge.to).push(edge)
  }
  const resolving = events.filter((event) =>
    event.function === '揭示' || edgesOf(graph, 'resolves').some((edge) => edge.from === event.id))
  const windows = [...groupBy(resolving, windowKeyOf).entries()].map(([key, list]) => {
    const coincidence = list.filter((event) => {
      const parents = incoming.get(event.id) ?? []
      // 「入边全是 ✦」看的是上游事件的来源徽章，不是 causes 边继承的目标徽章。
      return parents.length === 0 || parents.every((edge) => (byId.get(edge.from)?.badge ?? edge.badge) === '✦')
    }).length
    const value = percent(coincidence, list.length)
    return { ...emptyWindow('coincidenceResolveRate', key, { total: list.length, coincidence }), value, band: plotBandOf('coincidenceResolveRate', value) }
  })
  return finalizeInterval('coincidenceResolveRate', windows)
}

function concurrentThreads(graph) {
  const clocks = nodesOf(graph, 'clock')
  const hypotheses = nodesOf(graph, 'hypothesis')
  const byId = new Map(nodesOf(graph).map((node) => [node.id, node]))
  const advances = edgesOf(graph, 'advances')
  const resolvedClocks = new Set(edgesOf(graph, 'resolves').filter((edge) => edge.to).map((edge) => edge.to))
  const windows = [...groupBy(nodesOf(graph), windowKeyOf).entries()]
    .filter(([key]) => key.startsWith('ch:') || key.startsWith('rd:'))
    .map(([key]) => {
      const match = /^(ch|rd):(-?\d+)$/u.exec(key)
      const at = Number(match[2])
      const openHyp = hypotheses.filter((hyp) => {
        const seed = key.startsWith('ch:') ? seedChapterOf(hyp) : seedRoundOf(hyp)
        return hyp.open === true && (seed === null || seed <= at)
      }).length
      const upTo = (eventId) => {
        const event = byId.get(eventId)
        if (!event) return true
        const anchor = key.startsWith('ch:') ? chapterOf(event) : intOf(event.round)
        return anchor === null || anchor <= at
      }
      const active = clocks.filter((clock) =>
        !clock.fromHypothesis && clock.status !== 'resolved' && clock.filled !== true
        && Number(clock.value) < Number(clock.max)
        && advances.some((edge) => edge.to === clock.id && upTo(edge.from))).length
      const unclosed = clocks.filter((clock) =>
        Boolean(clock.fromHypothesis) && !resolvedClocks.has(clock.id)
        && advances.some((edge) => edge.to === clock.id && upTo(edge.from))).length
      const value = openHyp + active + unclosed
      return { ...emptyWindow('concurrentThreads', key, { openHyp, active, unclosed }), value, band: plotBandOf('concurrentThreads', value) }
    })
  return finalizeInterval('concurrentThreads', windows)
}

function reuseRate(graph) {
  const events = nodesOf(graph, 'event')
  const roles = new Map(events.map((event) => [event.id, new Set()]))
  for (const edge of edgesOf(graph)) {
    if (!EDGE_KINDS.includes(edge.kind)) continue
    if (roles.has(edge.from)) roles.get(edge.from).add(edge.kind)
    if (roles.has(edge.to)) roles.get(edge.to).add(edge.kind)
  }
  const windows = [...groupBy(events, windowKeyOf).entries()].map(([key, list]) => {
    const multi = list.filter((event) => (roles.get(event.id)?.size ?? 0) >= 2).length
    const value = percent(multi, list.length)
    return { ...emptyWindow('reuseRate', key, { total: list.length, multi }), value, band: plotBandOf('reuseRate', value) }
  })
  return finalizeInterval('reuseRate', windows)
}

/* ---------- 两个新判定：孤岛事件、时钟违例 ---------- */

/**
 * 孤岛事件：causes 无向连通分量里没有任何「根前提」（isRoot 事件）的事件节点。
 * 只走 causes 子图，不碰 detectCausalCycles 的三色算法；根口径取 factGraph 的 isRoot 标记。
 */
export function auditIsolatedEvents(graph) {
  const events = nodesOf(graph, 'event')
  const parent = new Map(events.map((event) => [event.id, event.id]))
  const find = (id) => {
    let cur = id
    while (parent.get(cur) !== cur) cur = parent.get(cur)
    return cur
  }
  const union = (left, right) => {
    const a = find(left)
    const b = find(right)
    if (a !== b) parent.set(b, a)
  }
  const ids = new Set(parent.keys())
  for (const edge of edgesOf(graph, 'causes')) {
    if (ids.has(edge.from) && ids.has(edge.to)) union(edge.from, edge.to)
  }
  const groups = new Map()
  for (const event of events) {
    const root = find(event.id)
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(event)
  }
  const issues = []
  for (const members of groups.values()) {
    if (members.some((event) => event.isRoot === true)) continue
    for (const event of [...members].sort((left, right) => String(left.id).localeCompare(String(right.id), 'zh-Hans-CN'))) {
      issues.push({
        code: 'ISOLATED_EVENT',
        nodeId: event.id,
        message: `孤岛事件：事件 ${event.id} 所在连通分量不含任何根前提`
      })
    }
  }
  return { ok: issues.length === 0, issues }
}

/** 时钟违例：advances 走格倒退，或满格（filled）却没有 resolves 触发边。 */
export function auditClockViolations(graph) {
  const clocks = nodesOf(graph, 'clock')
  const resolved = new Set(edgesOf(graph, 'resolves').filter((edge) => edge.to).map((edge) => edge.to))
  const issues = []
  for (const clock of [...clocks].sort((left, right) => String(left.id).localeCompare(String(right.id), 'zh-Hans-CN'))) {
    const steps = edgesOf(graph, 'advances')
      .filter((edge) => edge.to === clock.id && Number.isFinite(Number(edge.value)))
      .sort((left, right) => (intOf(left.round) ?? 0) - (intOf(right.round) ?? 0)
        || String(left.from).localeCompare(String(right.from), 'zh-Hans-CN'))
    let previous = null
    let backwards = false
    for (const step of steps) {
      const value = Number(step.value)
      if (previous !== null && value < previous) backwards = true
      previous = value
    }
    if (backwards) {
      issues.push({ code: 'CLOCK_BACKWARD', nodeId: clock.id, message: `时钟违例：时钟 ${clock.id} 的走格出现倒退` })
    }
    const full = clock.filled === true || steps.some((step) => step.filled === true)
    if (full && !resolved.has(clock.id)) {
      issues.push({ code: 'CLOCK_FULL_NOT_TRIGGERED', nodeId: clock.id, message: `时钟违例：时钟 ${clock.id} 已满格却没有触发（缺 resolves 边）` })
    }
  }
  return { ok: issues.length === 0, issues }
}

/* ---------- 四象限与只读下钻 ---------- */

function drilldownsOf(graph) {
  const events = nodesOf(graph, 'event')
  const clocks = nodesOf(graph, 'clock')
  const hypotheses = nodesOf(graph, 'hypothesis')
  const advances = edgesOf(graph, 'advances')
  const byId = new Map(nodesOf(graph).map((node) => [node.id, node]))
  const advancingEvents = new Map()
  for (const edge of advances) {
    if (!advancingEvents.has(edge.to)) advancingEvents.set(edge.to, new Set())
    if (edge.from) advancingEvents.get(edge.to).add(edge.from)
  }
  const interweaved = clocks.filter((clock) => (advancingEvents.get(clock.id)?.size ?? 0) >= 2).length
  const interweaveRate = percent(interweaved, clocks.length)

  const distances = []
  const advancesBetween = []
  for (const hyp of [...hypotheses].sort((left, right) => String(left.id).localeCompare(String(right.id), 'zh-Hans-CN'))) {
    const seed = hyp.seededAt
    const done = hyp.resolvedAt
    if (seed === null || seed === undefined || done === null || done === undefined) continue
    const seedChapter = intOf(seed) ?? intOf(seed?.chapter)
    const doneChapter = intOf(done) ?? intOf(done?.chapter)
    const chapters = seedChapter !== null && doneChapter !== null ? doneChapter - seedChapter : null
    const seedRound = intOf(seed?.round) ?? (seedChapter === null && Number.isInteger(seed) ? seed : null)
    const doneRound = intOf(done?.round) ?? (doneChapter === null && Number.isInteger(done) ? done : null)
    const rounds = seedRound !== null && doneRound !== null ? doneRound - seedRound : null
    distances.push({ id: hyp.id, chapters, rounds, hint: chapters !== null && chapters < 2 ? '＜2 章像预告' : chapters !== null && chapters > PLOT_SEED_WINDOW.chapters ? '超窗像烂尾' : '' })
    const pushes = advances.filter((edge) => {
      const event = byId.get(edge.from)
      if (!event) return false
      const chapter = chapterOf(event)
      if (chapters !== null && chapter !== null && seedChapter !== null) return chapter >= seedChapter && chapter <= doneChapter
      const round = intOf(event.round)
      return rounds !== null && round !== null && seedRound !== null && round >= seedRound && round <= doneRound
    }).length
    advancesBetween.push({ id: hyp.id, pushes, hint: pushes === 0 ? '0＝突然收' : '' })
  }

  const chapters = [...new Set(events.map(chapterOf).filter((value) => value !== null))].sort((a, b) => a - b)
  let noConflictRun = 0
  let longest = 0
  for (const chapter of chapters) {
    const hasConflict = advances.some((edge) => {
      const event = byId.get(edge.from)
      return event && chapterOf(event) === chapter
    })
    if (hasConflict) { longest = Math.max(longest, noConflictRun); noConflictRun = 0 }
    else noConflictRun += 1
  }
  longest = Math.max(longest, noConflictRun)

  const outcomes = { 触发: 0, 纾解: 0, 弃置: 0 }
  for (const clock of clocks) {
    if (clock.status === 'resolved') outcomes.纾解 += 1
    else if (clock.status === 'abandoned' || clock.status === 'discarded') outcomes.弃置 += 1
    else if (clock.status === 'triggered' || clock.filled === true) outcomes.触发 += 1
  }

  const resolving = events.filter((event) => event.function === '揭示' || edgesOf(graph, 'resolves').some((edge) => edge.from === event.id))
  const costly = resolving.filter((event) => event.cost !== null && event.cost !== undefined && event.cost !== '').length

  const indegrees = new Map()
  for (const edge of edgesOf(graph, 'causes')) {
    if (edge.to) indegrees.set(edge.to, (indegrees.get(edge.to) ?? 0) + 1)
  }
  const maxInDegree = [...indegrees.values()].reduce((max, value) => Math.max(max, value), 0)

  const sourceMix = { '▮': 0, '⚙': 0, '✦': 0 }
  for (const event of events) if (event.badge in sourceMix) sourceMix[event.badge] += 1

  const ordered = [...events].sort((left, right) =>
    (chapterOf(left) ?? Number.MAX_SAFE_INTEGER) - (chapterOf(right) ?? Number.MAX_SAFE_INTEGER)
    || (intOf(left.round) ?? Number.MAX_SAFE_INTEGER) - (intOf(right.round) ?? Number.MAX_SAFE_INTEGER)
    || (intOf(left.index) ?? 0) - (intOf(right.index) ?? 0)
    || String(left.id).localeCompare(String(right.id), 'zh-Hans-CN'))
  let sameFunctionRun = 0
  let currentRun = 0
  for (let index = 0; index < ordered.length; index += 1) {
    const fn = ordered[index].function
    if (fn && fn === ordered[index - 1]?.function) currentRun += 1
    else currentRun = fn ? 1 : 0
    sameFunctionRun = Math.max(sameFunctionRun, currentRun)
  }

  return {
    plantResolveDistance: distances,
    pushesBetweenSeedAndResolve: advancesBetween,
    noConflictChapters: longest,
    clockOutcomes: outcomes,
    convergenceRate: percent(interweaved, clocks.length),
    costlyResolveRate: percent(costly, resolving.length),
    threadInterweaveRate: interweaveRate,
    maxInDegree,
    sourceMix,
    sameFunctionRun
  }
}

function quadrantOf(intervals, drilldowns) {
  const threads = intervals.get('concurrentThreads')?.value ?? null
  const reuse = intervals.get('reuseRate')?.value ?? null
  if (threads === null || reuse === null) {
    return { x: null, y: null, organization: null, label: PLOT_INSUFFICIENT_TEXT }
  }
  const x = threads <= PLOT_BAND_TABLE.concurrentThreads.green ? '少' : '多'
  const organization = Math.round(((reuse ?? 0) + (drilldowns.threadInterweaveRate ?? 0)) / 2 * 10) / 10
  const y = organization >= PLOT_ORGANIZATION_CENTER ? '高' : '低'
  const labels = {
    '少-低': '简而浅（温吞）',
    '少-高': '简而深（暗藏玄机）',
    '多-低': '繁而乱（凌乱）',
    '多-高': '繁而清（鸿篇）'
  }
  return { x, y, organization, label: labels[`${x}-${y}`] }
}

function hardDefectsOf(graph, dataStatus) {
  const balance = auditHypothesisBalance(graph)
  const roots = auditInevitableRoots(graph)
  const cycles = detectCausalCycles(graph)
  const isolated = auditIsolatedEvents(graph)
  const clock = auditClockViolations(graph)
  const sources = {
    revealWithoutSeed: balance.issues.filter((issue) => issue.code === 'REVEAL_WITHOUT_HYPOTHESIS'),
    inevitableWithoutRoot: roots.issues,
    causalCycle: cycles.cycles.map((cycle) => ({ code: 'CAUSAL_CYCLE', cycle })),
    isolatedEvent: isolated.issues,
    clockViolation: clock.issues
  }
  return PLOT_HARD_DEFECTS.map((defect) => {
    const skipped = (defect.needs === 'causes' && !dataStatus.causes)
      || (defect.needs === 'hypothesis' && !dataStatus.hypothesis)
      || (defect.needs === 'clock' && !dataStatus.clocks)
    const issues = skipped ? [] : sources[defect.id]
    return {
      id: defect.id,
      label: defect.label,
      source: defect.source,
      skipped,
      hit: !skipped && issues.length > 0,
      count: skipped ? 0 : issues.length,
      issues
    }
  })
}

/** 图 → 标准线指标；同一份图两次调用逐字节一致（无 Date／无遍历序依赖）。 */
export function computePlotMetrics(graph) {
  const causes = edgesOf(graph, 'causes').some((edge) => edge.from && edge.to)
  const hypothesis = nodesOf(graph, 'hypothesis').length > 0
  const clocks = nodesOf(graph, 'clock').length > 0
  const dataStatus = { causes, hypothesis, clocks }
  const calculations = {
    deadNodeRate,
    uncollectedRate,
    coincidenceResolveRate,
    concurrentThreads,
    reuseRate
  }
  const intervals = PLOT_INTERVALS.map((meta) => {
    const missing = meta.needs.filter((key) => !dataStatus[key])
    const computed = missing.length ? null : calculations[meta.id](graph)
    return {
      id: meta.id,
      label: meta.label,
      unit: PLOT_BAND_TABLE[meta.id].unit,
      formula: meta.formula,
      jump: meta.jump,
      value: computed?.value ?? null,
      band: computed?.band ?? 'insufficient',
      worstWindow: computed?.worstWindow ?? null,
      windows: computed?.windows ?? [],
      reason: missing.length ? PLOT_INSUFFICIENT_TEXT : ''
    }
  })
  const byId = new Map(intervals.map((interval) => [interval.id, interval]))
  const drilldowns = drilldownsOf(graph)
  const hardDefects = hardDefectsOf(graph, dataStatus)
  return {
    version: PLOT_STANDARD_VERSION,
    dataStatus,
    hardDefects,
    intervals,
    quadrants: quadrantOf(byId, drilldowns),
    drilldowns
  }
}
