/**
 * OS-263：hypothesis 唯一收束函数（纯函数，无 I/O）。
 *
 * 规则：
 *   - 仅作用于 layer === 'plot' 且 hypothesis === true 的条目；
 *   - 将 open 置为 false 并写入 resolvedAt（拍号或章号，二选一有值即可）；
 *   - 幂等：对已收束（open === false 且已有 resolvedAt）的条目重复调用，返回等值浅拷贝，不覆盖首次收束锚点；
 *   - 落盘不在此处：调用方把更新后的条目放进本拍写入集，经 writeFactFile 走既有 upsert 路径落盘。
 */

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]'
}

function isValidAnchor(value) {
  if (Number.isInteger(value) && value >= 0) return true
  if (typeof value === 'string' && value.trim().length > 0) return true
  if (isPlainObject(value)) {
    const hasRound = Number.isInteger(value.round) && value.round >= 0
    const hasChapter = Number.isInteger(value.chapter) && value.chapter >= 0
    return hasRound || hasChapter
  }
  return false
}

function cloneAnchor(anchor) {
  return isPlainObject(anchor) ? { ...anchor } : anchor
}

/**
 * 唯一收束函数：旧 hypothesis 条目 + 收束锚点 → 更新后的条目（open:false + resolvedAt）。
 *
 * @param {Object} entry   fact.data/v3 的 plot hypothesis 条目
 * @param {number|string|{round?:number,chapter?:number}} anchor 收束锚点（拍号或章号）
 * @returns {Object} 更新后的新条目（不修改入参）
 */
export function resolveHypothesisEntry(entry, anchor) {
  if (!isPlainObject(entry)) {
    throw new TypeError('resolveHypothesisEntry: entry 必须是对象')
  }
  if (entry.layer !== 'plot' || entry.hypothesis !== true) {
    throw new TypeError('resolveHypothesisEntry: 只能收束 layer="plot" 且 hypothesis=true 的条目')
  }
  if (!isValidAnchor(anchor)) {
    throw new TypeError('resolveHypothesisEntry: anchor 必须是合法的拍号或章号')
  }
  // 幂等：已经收束且有 resolvedAt 时，保留首次收束锚点，重复应用结果完全一致。
  if (entry.open === false && entry.resolvedAt !== undefined && entry.resolvedAt !== null) {
    return {
      ...entry,
      open: false,
      resolvedAt: cloneAnchor(entry.resolvedAt)
    }
  }
  return {
    ...entry,
    open: false,
    resolvedAt: cloneAnchor(anchor)
  }
}
