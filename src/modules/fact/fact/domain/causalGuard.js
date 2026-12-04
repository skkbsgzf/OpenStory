/**
 * OS-266 返工：整书替换写通道的后端成环闸（第二道，与前端 cgDetectCausalCycles 同算法口径）。
 *
 * 原实现只有读侧 factGraph 的 lint 报警，写路径（/api/fact/entries/import）无环检测——
 * 「前端预检＋后端拒写双保险」的声称不实。这里在写入前从 entries 的 causes 引用构造
 * {edges}，复用 deduce.engine.detectCausalCycles 的同一 DFS 三色算法（不另写第二份）。
 * 纯函数、零 I/O；环检测由调用方通过 deduce.engine 能力面注入，避免跨层静态 import。
 */

const str = (v) => String(v ?? '').trim()

/**
 * 条目集 → causes 边集（与 factGraph 产 causes 边的口径一致）。
 * 每条 entry 的顶层 causes 或 events[].causes 都是「来源引用 → 本条目/本事件」。
 */
export function causesEdgesOf(entries) {
  const edges = []
  const list = Array.isArray(entries) ? entries : []
  for (const entry of list) {
    const eid = str(entry?.id)
    if (!eid) continue
    const refs = Array.isArray(entry?.causes) ? entry.causes : []
    for (const ref of refs) {
      if (str(ref)) edges.push({ kind: 'causes', from: str(ref), to: eid })
    }
    const events = Array.isArray(entry?.events) ? entry.events : []
    for (const ev of events) {
      const vid = str(ev?.id) || (events.length === 1 ? eid : '')
      if (!vid) continue
      const evRefs = Array.isArray(ev?.causes) ? ev.causes : []
      for (const ref of evRefs) {
        if (str(ref)) edges.push({ kind: 'causes', from: str(ref), to: vid })
      }
    }
  }
  return edges
}

/**
 * 写入前成环预检：有环返回 {ok:false, cycles}，无环 {ok:true}。
 * @param detect 注入的环检测函数（deduce.engine.detectCausalCycles），签名 ({edges}) => {ok, cycles}
 */
export function guardCausalCycles(entries, detect) {
  if (typeof detect !== 'function') return { ok: true, skipped: true }
  const edges = causesEdgesOf(entries)
  if (!edges.length) return { ok: true, cycles: [] }
  return detect({ edges })
}
