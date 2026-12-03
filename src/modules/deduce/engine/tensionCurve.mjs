/**
 * OS-273：fronts 时钟 → 逐章张力曲线（纯函数，零依赖、零 I/O）。
 *
 * 吃的是 buildFactGraph 投影出的图对象：clock 节点的 value/max 与 advances 边的
 * value/round（即 front.trace 的走格记录）。只从图读数，不碰 state、不碰文件，
 * Node 测试直接喂对象、浏览器侧由分析卡读 graph.tensionCurve 的投影结果。
 * 张力＝最紧那条 active clock 的 value/max（0..100）；按章取该章末的最大值。
 */

export const TENSION_CURVE_VERSION = 'fronts-tension@1'

function intOf(value) {
  return Number.isInteger(value) ? value : null
}

/** 图对象 → { points:[{chapter,tension,source:'deduce'}] }；无 clock 时 points 空，调用方回退文本情绪。 */
export function clockTensionCurve(graph = {}) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const byId = new Map()
  for (const node of nodes) {
    if (node && node.id != null) byId.set(node.id, node)
  }
  const roundToChapter = new Map()
  for (const node of nodes) {
    const round = intOf(node?.round)
    const chapter = intOf(node?.chapter)
    if (round !== null && chapter !== null && !roundToChapter.has(round)) roundToChapter.set(round, chapter)
  }

  const perChapter = new Map()
  for (const clock of nodes) {
    if (!clock || clock.kind !== 'clock') continue
    const max = Number(clock.max)
    if (!Number.isFinite(max) || max <= 0) continue
    const chapterOf = (round, fromId) => {
      const source = fromId != null ? byId.get(fromId) : null
      return intOf(source?.chapter) ?? (round !== null ? roundToChapter.get(round) ?? null : null) ?? intOf(clock.chapter)
    }
    const steps = edges
      .filter((edge) => edge && edge.kind === 'advances' && edge.to === clock.id && Number.isFinite(Number(edge.value)))
      .sort((left, right) => (intOf(left.round) ?? 0) - (intOf(right.round) ?? 0))
    let value = 0
    let anchored = false
    for (const step of steps) {
      value = Math.max(value, Math.min(max, Number(step.value)))
      const chapter = chapterOf(intOf(step.round), step.from)
      if (chapter === null) continue
      const tension = Math.round(Math.min(1, value / max) * 100)
      perChapter.set(chapter, Math.max(perChapter.get(chapter) ?? 0, tension))
      anchored = true
    }
    // 没有 advances 明细但有章锚点时，用时钟终态补一点（trace 缺失不把曲线画成空）。
    if (!anchored && Number.isFinite(Number(clock.value))) {
      const chapter = intOf(clock.chapter)
      if (chapter !== null) {
        const tension = Math.round(Math.min(1, Math.max(0, Number(clock.value)) / max) * 100)
        perChapter.set(chapter, Math.max(perChapter.get(chapter) ?? 0, tension))
      }
    }
  }

  const points = [...perChapter.entries()]
    .sort(([a], [b]) => a - b)
    .map(([chapter, tension]) => ({ chapter, tension, source: 'deduce' }))
  return { version: TENSION_CURVE_VERSION, points, chapters: points.length }
}
