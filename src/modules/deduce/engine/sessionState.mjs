/** 推演会话状态容器（M1-a）：回合数／AI 动作预算／事件日志（replay 源）。
 * fronts/clocks 见 ./fronts.js（P-M4）：这里持有数组，推进由引擎按确定性源驱动。 */

export function createSessionState({ runId, pov, worldHash, budgetMax = 8, fronts = [] } = {}) {
  return {
    version: 'deduce-session/v1',
    runId,
    pov,
    worldHash,
    budgetMax,
    round: 0,
    aiActionsLeft: budgetMax,
    // P-M4：威胁前线／压力时钟（从世界书 rules 预埋模板立起；空数组＝这一局没有累积压力）
    fronts: Array.isArray(fronts) ? fronts : [],
    // P-WIRE：本局结算累积的知情增量（不含条目级 ledger 里的原始记录）。
    // 局面卡与候选的可见域＝ledger ∪ knownExtra——两处同源，才不会「情报面板知道、局面卡不知道」。
    knownExtra: [],
    // OS-268：本拍请求的功能分布（占位字段——OS-273 才按近 N 拍自动计算；空对象＝不指定）。
    functionRecipe: {},
    log: [] // 事件日志：{round, kind, ...}——replay 与成书渲染的数据源
  }
}

/** 结算知情增量并入本局已知（幂等：重复并入不重复计数）。 */
export function addKnownExtra(state, names = []) {
  const merged = new Set(Array.isArray(state.knownExtra) ? state.knownExtra : [])
  for (const raw of Array.isArray(names) ? names : []) {
    const name = String(raw ?? '').trim()
    if (name) merged.add(name)
  }
  state.knownExtra = [...merged]
  return state.knownExtra
}

export function beginRound(state) {
  state.round += 1
  state.log.push({ round: state.round, kind: 'round-begin' })
  return state.round
}

/** 消耗 AI 动作预算（L-戏剧候选每个耗 1）。预算尽＝本回合只剩必然/命运候选。 */
export function spendAi(state, n = 1) {
  const spend = Math.max(0, Math.min(n, state.aiActionsLeft))
  state.aiActionsLeft -= spend
  return spend
}

export function pushLog(state, kind, data = {}) {
  const row = { round: state.round, kind, ...data }
  state.log.push(row)
  return row
}

/** OS-268：筛除留痕上限（每拍）——只留候选文本与理由，不留推演展开。 */
export const SCREEN_REJECT_LIMIT_PER_ROUND = 8

/**
 * OS-268：落一条筛除留痕（kind='screen-rejected' 是 factGraph ghost 边的唯一数据源）。
 * 档位只有 world／pov／author 三档；每拍最多 SCREEN_REJECT_LIMIT_PER_ROUND 条，
 * 超限不再写（先到先留，不挤掉已有留痕）。字段名照 factGraph.mjs 的 ghost 分支读取
 * （round／fromEventId／tier／text／reason），不另造第二套。
 */
export function pushScreenRejected(state, { tier, text, reason, fromEventId = '' } = {}) {
  const safeTier = tier === 'pov' || tier === 'author' ? tier : 'world'
  const round = state.round
  const used = (Array.isArray(state.log) ? state.log : [])
    .filter((item) => item && item.kind === 'screen-rejected' && item.round === round)
    .length
  if (used >= SCREEN_REJECT_LIMIT_PER_ROUND) return null
  const row = {
    round,
    kind: 'screen-rejected',
    tier: safeTier,
    text: String(text ?? '').slice(0, 120),
    reason: String(reason ?? '').slice(0, 160)
  }
  if (fromEventId) row.fromEventId = String(fromEventId)
  state.log.push(row)
  return row
}
