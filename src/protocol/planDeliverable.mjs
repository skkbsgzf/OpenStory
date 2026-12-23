/**
 * 方案交付件纯函数（openstory.plan-deliverable@1）——格式名与批次渲染的单一真源。
 * 不碰磁盘：读写由 plan 模块经 prose.write 做；这里只管路径、摘要、diff 与 Markdown 渲染。
 */
const t = (v) => String(v ?? '').trim()
export const PLAN_SPEC = 'openstory.plan-deliverable@1'
export const PLAN_DELIVERABLE = Object.freeze({
  dir: '方案',
  indexPath: (bookId) => `方案/${safeSegment(bookId)}/index.json`,
  sectionPath: (bookId, no) => `方案/${safeSegment(bookId)}/sections/${String(no).padStart(2, '0')}.md`,
  batchPath: (bookId, batchId) => `方案/${safeSegment(bookId)}/batches/${safeSegment(batchId)}.md`,
  runPath: (bookId, runId) => `方案/${safeSegment(bookId)}/runs/${safeSegment(runId)}.md`,
  // OS-344：唯一归档交付件（总方案＋逐节方案＋变更历史）；sections/batches/runs 是内部件。
  deliverablePath: (bookId) => `方案/${safeSegment(bookId)}/方案.md`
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

/** 节方案要点摘要（批次页首屏可读；从节文本抽功能/情绪/题名等要点）。 */
export function summarizeSectionMarkdown(markdown = '') {
  const lines = String(markdown ?? '').split(/\r?\n/u)
  const beats = lines.filter((line) => /^#{3,4}\s*拍\s*\d+/u.test(line)).length
  const pick = []
  for (const line of lines) {
    const m = line.match(/^[-*]\s*(题名|切口|承诺|这一篇真正想说的|节奏骨架|叙述基调|谋篇|退场与收束|本节功能|情绪走向|交给下一节)[：:]\s*(.+)$/u)
    if (m) pick.push(m[1] + '：' + m[2].replace(/\*\*/gu, '').trim().slice(0, 80))
    if (pick.length >= 4 && beats) break
  }
  const parts = []
  if (beats) parts.push('涵盖 ' + beats + ' 拍')
  if (pick.length) parts.push(pick.join('；'))
  return parts.join('｜') || '（无摘要）'
}

function demoteHeadings(markdown = '', by = 2) {
  return String(markdown ?? '').split(/\r?\n/u).map((line) => {
    const m = line.match(/^(#{1,4})\s+(.+)$/u)
    if (!m) return line
    return '#'.repeat(Math.min(6, m[1].length + by)) + ' ' + m[2]
  }).join('\n')
}

/**
 * OS-344：方案交付件唯一归档全文（openstory.plan-deliverable@1）。
 * 一份文件里是：总方案＋逐节方案＋变更历史表（哪批动了哪几节）。
 * 不再把整节全文复制进批次；过程与工具轨迹不在方案里，见 runs/ 附卷。
 */
export function renderPlanDeliverableMarkdown({ bookId = '', title = '', updatedAt = '', sections = [], batches = [] } = {}) {
  const lines = []
  lines.push('# 方案 · ' + (title || bookId || '未命名'))
  lines.push('')
  lines.push('> 作品 `' + bookId + '` · 更新：' + (updatedAt || '—') + ' · 当前 ' + sections.length + ' 节 · 历史 ' + batches.length + ' 批')
  lines.push('> 本文件是方案交付件的唯一归档全文（总方案＋逐节方案＋变更历史）。`sections/`、`batches/`、`runs/` 是内部件，不另算第二份交付。')
  lines.push('')
  lines.push('## 变更历史')
  lines.push('')
  if (!batches.length) {
    lines.push('（尚未立批）')
  } else {
    lines.push('| 批次 | 时间 | 新增 | 改写 |')
    lines.push('|---|---|---|---|')
    for (const batch of batches.slice().reverse()) {
      const add = (Array.isArray(batch.added) ? batch.added : []).map((n) => String(n).padStart(2, '0')).join('、') || '—'
      const rev = (Array.isArray(batch.revised) ? batch.revised : []).map((n) => String(n).padStart(2, '0')).join('、') || '—'
      lines.push('| ' + (batch.id || '—') + ' | ' + String(batch.at || '').replace('T', ' ').slice(0, 19) + ' | ' + add + ' | ' + rev + ' |')
    }
  }
  lines.push('')
  const ordered = sections.slice().sort((a, b) => Number(a.no) - Number(b.no))
  for (const sec of ordered) {
    const md = String(sec.markdown ?? '').trim()
    if (!md) continue
    lines.push('---')
    lines.push('')
    lines.push(demoteHeadings(md, 1))
    lines.push('')
  }
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}

/** 批次文档（可读历史）：变更节＋未变节＋参数快照；新增节给要点摘要与方案全文，改写节给行级 diff；不含工具轨迹。 */
export function renderBatchMarkdown({ bookId = '', title = '', batchId = '', at = '', runId = '', params = null, runAppendix = '', sections = [], changes = [] } = {}) {
  const byNo = new Map(sections.map((s) => [Number(s.no), s]))
  const added = changes.filter((c) => c.kind === 'added')
  const revised = changes.filter((c) => c.kind === 'revised')
  const lines = []
  lines.push('# 方案批次 · ' + (title || bookId || '未命名'))
  lines.push('')
  lines.push('- 批次：`' + batchId + '`')
  lines.push('- 时间：' + (at || '—'))
  if (runId) lines.push('- 运行：`' + runId + '`')
  if (params && typeof params === 'object' && Object.keys(params).length) lines.push('- 作者参数：' + JSON.stringify(params))
  if (t(runAppendix)) lines.push('- 运行附卷：`' + t(runAppendix) + '`（人格/查书/主编轨迹/写手每节执行与回批/审计）')
  lines.push('- 方案全文（唯一归档）：`' + PLAN_DELIVERABLE.deliverablePath(bookId || 'book') + '`')
  lines.push('- 本节方案：' + sections.length + ' 节（新增 ' + added.length + '／改写 ' + revised.length + '）')
  const changeParts = []
  if (added.length) changeParts.push('新增 ' + added.map((c) => String(c.no).padStart(2, '0')).join('、'))
  if (revised.length) changeParts.push('改写 ' + revised.map((c) => String(c.no).padStart(2, '0')).join('、'))
  lines.push('- 本批变更：' + (changeParts.join('；') || '无'))
  lines.push('')
  if (!changes.length) {
    lines.push('本次没有改动任何一节，不单立批次。')
    return lines.join('\n') + '\n'
  }
  lines.push('## 本批变更')
  lines.push('')
  for (const change of changes) {
    const sec = byNo.get(Number(change.no)) || {}
    const markdown = String(change.markdown ?? sec.markdown ?? '').trim()
    lines.push('### ' + String(change.no).padStart(2, '0') + '｜' + (sec.title || '未命名') + '（' + (change.kind === 'added' ? '新增' : '改写') + '）')
    lines.push('')
    lines.push('- 要点：' + (change.summary || summarizeSectionMarkdown(markdown)))
    lines.push('')
    if (change.kind === 'revised' && change.diff) {
      const rows = change.diff.flatMap((op) => String(op.text ?? '').split('\n').map((row) => ({ op: op.op, row })))
      const del = rows.filter((r) => r.op === 'del').length
      const add = rows.filter((r) => r.op === 'add').length
      lines.push('差异（-' + del + ' 行／+' + add + ' 行；同批旧文见 sections 的 .history）：')
      lines.push('')
      lines.push('```diff')
      for (const { op: kind, row } of rows) lines.push((kind === 'add' ? '+ ' : '- ') + row)
      lines.push('```')
      lines.push('')
    } else if (change.kind === 'added') {
      lines.push('本批首次建立；方案全文见 `' + PLAN_DELIVERABLE.deliverablePath(bookId || 'book') + '`（本节原件 `' + PLAN_DELIVERABLE.sectionPath(bookId || 'book', change.no) + '`）。')
      lines.push('')
    } else {
      lines.push('本节方案未变。')
      lines.push('')
    }
  }
  const changedNos = new Set(changes.map((c) => Number(c.no)))
  const untouched = sections.map((s) => Number(s.no)).filter((no) => !changedNos.has(no))
  if (untouched.length) lines.push('未改动：' + untouched.map((no) => '第 ' + no + ' 节').join('、'))
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}
