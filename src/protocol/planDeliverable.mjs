/**
 * 方案交付件纯函数（openstory.plan-deliverable@1）——格式名与批次渲染的单一真源。
 * 不碰磁盘：读写由 plan 模块经 prose.write 做；这里只管路径、摘要、diff 与 Markdown 渲染。
 */
export const PLAN_SPEC = 'openstory.plan-deliverable@1'
export const PLAN_DELIVERABLE = Object.freeze({
  dir: '方案',
  indexPath: (bookId) => `方案/${safeSegment(bookId)}/index.json`,
  sectionPath: (bookId, no) => `方案/${safeSegment(bookId)}/sections/${String(no).padStart(2, '0')}.md`,
  batchPath: (bookId, batchId) => `方案/${safeSegment(bookId)}/batches/${safeSegment(batchId)}.md`
})

export function safeSegment(value) {
  return String(value ?? '').trim().replace(/[\\/:*?"<>|]/gu, '').replace(/^\.+/, '') || 'book'
}

/** 行级 LCS diff（确定性；方案节文本都不长，O(n*m) 可接受；超长截断防爆）。 */
export function lineDiff(before = '', after = '', { maxLines = 240 } = {}) {
  const a = String(before ?? '').split('\n')
  const b = String(after ?? '').split('\n')
  if (a.length > maxLines || b.length > maxLines) {
    return [{ op: 'replace', text: `（原文 ${a.length} 行 → 新文 ${b.length} 行，仅记摘要）` }]
  }
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  }
  const ops = []
  let i = 0, j = 0
  const push = (op, line) => {
    const last = ops[ops.length - 1]
    if (last && last.op === op) last.lines.push(line)
    else ops.push({ op, lines: [line] })
  }
  while (i < n && j < m) {
    if (a[i] === b[j]) { i += 1; j += 1; continue }
    if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', a[i]); i += 1 } else { push('add', b[j]); j += 1 }
  }
  while (i < n) { push('del', a[i]); i += 1 }
  while (j < m) { push('add', b[j]); j += 1 }
  return ops.map((group) => ({ op: group.op, text: group.lines.join('\n') }))
}

/** 节文本规范化（统一换行、去尾空行、末尾一个 \n），digest 基于它算。 */
export function normalizeSectionText(markdown = '') {
  return String(markdown ?? '').replace(/\r\n/gu, '\n').replace(/\s+$/u, '') + '\n'
}

/** 批次文档（可读历史）：变更节＋未变节＋参数快照；不含工具轨迹。 */
export function renderBatchMarkdown({ bookId = '', title = '', batchId = '', at = '', runId = '', params = null, sections = [], changes = [] } = {}) {
  const byNo = new Map(sections.map((s) => [Number(s.no), s]))
  const lines = []
  lines.push(`# 方案批次 · ${title || bookId || '未命名'}`)
  lines.push('')
  lines.push(`- 批次：\`${batchId}\``)
  lines.push(`- 时间：${at || '—'}`)
  if (runId) lines.push(`- 运行：\`${runId}\``)
  if (params && typeof params === 'object' && Object.keys(params).length) lines.push(`- 作者参数：${JSON.stringify(params)}`)
  lines.push(`- 本节方案：${sections.length} 节（新增 ${changes.filter((c) => c.kind === 'added').length}／改写 ${changes.filter((c) => c.kind === 'revised').length}）`)
  lines.push('')
  if (!changes.length) {
    lines.push('本次没有改动任何一节，不单立批次。')
    return lines.join('\n') + '\n'
  }
  lines.push('## 本批变更')
  lines.push('')
  for (const change of changes) {
    const sec = byNo.get(Number(change.no)) || {}
    lines.push(`### ${String(change.no).padStart(2, '0')}｜${sec.title || '未命名'}（${change.kind === 'added' ? '新增' : '改写'}）`)
    lines.push('')
    if (change.kind === 'revised' && change.diff) {
      lines.push('```diff')
      for (const op of change.diff) {
        const prefix = op.op === 'add' ? '+' : op.op === 'del' ? '-' : ' '
        for (const row of String(op.text ?? '').split('\n')) lines.push(prefix + ' ' + row)
      }
      lines.push('```')
      lines.push('')
    } else {
      lines.push('本节方案为本批新增。')
      lines.push('')
    }
  }
  const changedNos = new Set(changes.map((c) => Number(c.no)))
  const untouched = sections.map((s) => Number(s.no)).filter((no) => !changedNos.has(no))
  if (untouched.length) lines.push(`未改动：${untouched.map((no) => '第 ' + no + ' 节').join('、')}`)
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}
