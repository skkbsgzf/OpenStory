/**
 * 方案交付件读写（plan 模块内部实现）。
 * 落盘走 prose.write 规范通道（原子写＋.history＋changelog），不直写文件。
 * OS-339：写入时可带「运行附卷」（runAppendix）→ 方案/<bookId>/runs/<runId>.md，记进 index.runs；
 * 节内容未变也写本次附卷（每次运行一份），但不因此单立批次。
 * OS-344：唯一归档交付件 = 方案/<bookId>/方案.md（总方案＋逐节方案＋变更历史），每次写入后重算；
 * sections/ 与 batches/ 降为内部件（逐节原件供 diff，批次只记变更要点/diff，不再重印全文）。
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { PLAN_SPEC, PLAN_DELIVERABLE, normalizeSectionText, lineDiff, renderBatchMarkdown, renderPlanDeliverableMarkdown, summarizeSectionMarkdown, safeSegment } from '../../protocol/planDeliverable.mjs'
import { namingEntry } from '../../protocol/naming.mjs'

const PLAN_DIR = namingEntry('plan')?.dir || PLAN_DELIVERABLE.dir
const sha256 = (s) => createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex').slice(0, 24)

function indexPathOf(bookId) { return PLAN_DELIVERABLE.indexPath(bookId).replace(/^方案\//u, PLAN_DIR + '/') }
function sectionPathOf(bookId, no) { return PLAN_DELIVERABLE.sectionPath(bookId, no).replace(/^方案\//u, PLAN_DIR + '/') }
function batchPathOf(bookId, id) { return PLAN_DELIVERABLE.batchPath(bookId, id).replace(/^方案\//u, PLAN_DIR + '/') }
function runPathOf(bookId, id) { return PLAN_DELIVERABLE.runPath(bookId, id).replace(/^方案\//u, PLAN_DIR + '/') }
function deliverablePathOf(bookId) { return PLAN_DELIVERABLE.deliverablePath(bookId).replace(/^方案\//u, PLAN_DIR + '/') }

export async function readPlanIndex(root, bookId) {
  const file = indexPathOf(bookId)
  try {
    const raw = await readFile(join(root, ...file.split('/')), 'utf-8')
    const parsed = JSON.parse(raw)
    if (parsed && parsed.spec === PLAN_SPEC) return { ok: true, index: parsed, file }
  } catch (error) {
    if (error?.code !== 'ENOENT') return { ok: false, code: 'INVALID_ENTRY', message: '方案索引读不了：' + String(error?.message || error), file }
  }
  return { ok: true, index: null, file }
}

/** 列出库里全部方案交付件（方案/<bookId>/index.json）。 */
export async function listPlans(root) {
  const base = join(root, PLAN_DIR)
  if (!existsSync(base)) return { ok: true, plans: [] }
  let entries = []
  try { entries = await readdir(base, { withFileTypes: true }) } catch { return { ok: true, plans: [] } }
  const plans = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const loaded = await readPlanIndex(root, entry.name)
    if (loaded.ok && loaded.index) plans.push(loaded.index)
  }
  plans.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  return { ok: true, plans }
}

async function readTextIfAny(root, rel) {
  try { return await readFile(join(root, ...rel.split('/')), 'utf-8') } catch { return '' }
}

/**
 * 写入一次批次：节内容与现有 index 对比 → 只重写变更节；有变更才立批次；
 * 无论是否有变更，都把当前的「方案.md」归档全文重算（内容相同则不重写）。
 * @param {object} prose prose.write 能力句柄
 */
export async function writePlanBatch(root, payload, prose) {
  const bookId = safeSegment(payload?.bookId)
  if (!bookId) return { ok: false, code: 'INVALID_ENTRY', message: 'planWrite 需要 bookId' }
  const incoming = (Array.isArray(payload?.sections) ? payload.sections : [])
    .filter((s) => s && Number.isFinite(Number(s.no)))
    .map((s) => ({
      no: Math.trunc(Number(s.no)),
      title: String(s.title ?? '').trim() || `第 ${Number(s.no)} 节`,
      markdown: normalizeSectionText(s.markdown)
    }))
  if (!incoming.length) return { ok: false, code: 'INVALID_ENTRY', message: 'planWrite 需要至少一节方案（sections）' }

  const loaded = await readPlanIndex(root, bookId)
  if (!loaded.ok) return loaded
  const prev = loaded.index
  const prevSections = new Map((Array.isArray(prev?.sections) ? prev.sections : []).map((s) => [Number(s.no), s]))
  const prevBatches = Array.isArray(prev?.batches) ? prev.batches : []
  const prevRuns = Array.isArray(prev?.runs) ? prev.runs : []
  const at = new Date().toISOString()
  const batchNo = prevBatches.length + 1
  const batchId = `b${String(batchNo).padStart(3, '0')}`
  const title = String(payload?.title ?? prev?.title ?? bookId).trim() || bookId
  const runId = String(payload?.runId ?? '').trim()

  // OS-339：运行附卷（每次运行一份；不混进方案节）。
  const appendixInput = payload?.runAppendix && typeof payload.runAppendix === 'object' && String(payload.runAppendix.markdown ?? '').trim()
    ? payload.runAppendix : null
  const appendixRunId = safeSegment(appendixInput?.runId || runId || 'run')
  let runFile = ''
  let runEntry = null
  if (appendixInput) {
    runFile = runPathOf(bookId, appendixRunId)
    const picked = await prose.writeChapterWithBackup(root, runFile, normalizeSectionText(appendixInput.markdown), {
      module: namingEntry('plan')?.logModule || PLAN_DIR,
      actor: 'workflow:' + bookId,
      meta: { kind: 'plan-run-appendix', bookId, runId: appendixRunId }
    })
    if (!picked || picked.ok === false) return { ok: false, code: picked?.code || 'WRITE_PROTOCOL_IO_FAILED', message: picked?.message || '运行附卷写入失败' }
    runEntry = { runId: appendixRunId, at, file: runFile, chars: String(appendixInput.markdown).replace(/\s/gu, '').length }
  }

  const changes = []
  const files = []
  const nextSections = []
  for (const sec of incoming) {
    const digest = sha256(sec.markdown)
    const old = prevSections.get(sec.no)
    const file = sectionPathOf(bookId, sec.no)
    const changed = !old || old.digest !== digest || old.title !== sec.title
    if (changed) {
      const before = old ? await readTextIfAny(root, old.file || file) : ''
      const saved = await prose.writeChapterWithBackup(root, file, sec.markdown, {
        module: namingEntry('plan')?.logModule || PLAN_DIR,
        actor: 'workflow:' + bookId,
        meta: { kind: 'plan-section', bookId, batchId: batchId }
      })
      if (!saved || saved.ok === false) return { ok: false, code: saved?.code || 'WRITE_PROTOCOL_IO_FAILED', message: saved?.message || '方案节写入失败' }
      files.push(file)
      changes.push({ no: sec.no, kind: old ? 'revised' : 'added', digest, diff: old && old.digest !== digest ? lineDiff(before, sec.markdown) : null, markdown: sec.markdown, summary: summarizeSectionMarkdown(sec.markdown) })
    }
    nextSections.push({ no: sec.no, title: sec.title, file, digest, chars: sec.markdown.replace(/\s/gu, '').length, batchId: changed ? batchId : (old?.batchId || batchId), updatedAt: changed ? at : (old?.updatedAt || at) })
  }
  // 本次未提供的旧节：保留（不删历史节；节集合以最新一次提交为准，旧节仍可查）
  for (const [no, old] of prevSections.entries()) {
    if (!incoming.some((s) => s.no === no)) nextSections.push(old)
  }
  nextSections.sort((a, b) => a.no - b.no)
  const added = changes.filter((c) => c.kind === 'added').map((c) => c.no)
  const revised = changes.filter((c) => c.kind === 'revised').map((c) => c.no)
  const noChange = Boolean(prev) && changes.length === 0
  const nextRuns = runEntry ? [...prevRuns, runEntry] : prevRuns
  const deliverableFile = deliverablePathOf(bookId)

  /** OS-344：重算唯一归档全文 方案.md（未变不重写）。 */
  const writeDeliverable = async (batchesForDoc) => {
    const fullSections = []
    for (const sec of nextSections) {
      const inItem = incoming.find((x) => x.no === sec.no)
      fullSections.push({
        no: sec.no,
        title: sec.title,
        markdown: inItem ? inItem.markdown : await readTextIfAny(root, sec.file || sectionPathOf(bookId, sec.no))
      })
    }
    const md = renderPlanDeliverableMarkdown({ bookId, title, updatedAt: at, sections: fullSections, batches: batchesForDoc })
    const prevText = await readTextIfAny(root, deliverableFile)
    if (prevText === md) return { ok: true, wrote: false }
    const saved = await prose.writeChapterWithBackup(root, deliverableFile, md, {
      module: namingEntry('plan')?.logModule || PLAN_DIR,
      actor: 'workflow:' + bookId,
      meta: { kind: 'plan-deliverable', bookId }
    })
    if (!saved || saved.ok === false) return { ok: false, error: saved }
    return { ok: true, wrote: true }
  }

  if (noChange) {
    // 节没变：不立批次；本次运行附卷照记；归档全文按需重写。
    const d = await writeDeliverable(prevBatches)
    if (!d.ok) return { ok: false, code: d.error?.code || 'WRITE_PROTOCOL_IO_FAILED', message: d.error?.message || '方案全文写入失败' }
    if (d.wrote) files.push(deliverableFile)
    if (runEntry) {
      const index = {
        ...(prev && typeof prev === 'object' ? prev : { spec: PLAN_SPEC, bookId, title, sections: nextSections, batches: prevBatches }),
        updatedAt: at,
        ...(payload?.params && typeof payload.params === 'object' ? { params: payload.params } : {}),
        sections: nextSections,
        batches: prevBatches,
        runs: nextRuns,
        deliverable: deliverableFile
      }
      const savedIdx = await prose.writeChapterWithBackup(root, indexPathOf(bookId), JSON.stringify(index, null, 2) + '\n', {
        module: namingEntry('plan')?.logModule || PLAN_DIR,
        actor: 'workflow:' + bookId,
        meta: { kind: 'plan-index', bookId }
      })
      if (!savedIdx || savedIdx.ok === false) return { ok: false, code: savedIdx?.code || 'WRITE_PROTOCOL_IO_FAILED', message: savedIdx?.message || '方案索引写入失败' }
      files.push(runFile, indexPathOf(bookId))
      return { ok: true, noChange: true, batchId: prev?.batches?.slice(-1)?.[0]?.id || '', file: '', added: [], revised, unchanged: nextSections.map((s) => s.no), index, files, runFile, deliverable: deliverableFile }
    }
    return { ok: true, noChange: true, batchId: prev?.batches?.slice(-1)?.[0]?.id || '', file: '', added: [], revised, unchanged: nextSections.map((s) => s.no), index: prev, files, deliverable: deliverableFile }
  }

  const batchFile = batchPathOf(bookId, batchId)
  const batchMd = renderBatchMarkdown({
    bookId, title, batchId, at, runId, params: payload?.params ?? null,
    runAppendix: runFile,
    sections: nextSections.map((s) => ({ no: s.no, title: s.title, markdown: (incoming.find((x) => x.no === s.no) || {}).markdown || '' })),
    changes: changes.map((c) => ({ ...c }))
  })
  const savedBatch = await prose.writeChapterWithBackup(root, batchFile, batchMd, {
    module: namingEntry('plan')?.logModule || PLAN_DIR,
    actor: 'workflow:' + bookId,
    meta: { kind: 'plan-batch', bookId, batchId }
  })
  if (!savedBatch || savedBatch.ok === false) return { ok: false, code: savedBatch?.code || 'WRITE_PROTOCOL_IO_FAILED', message: savedBatch?.message || '方案批次写入失败' }
  files.push(batchFile)

  const batchEntry = {
    id: batchId,
    at,
    ...(runId ? { runId } : {}),
    ...(runFile ? { runFile } : {}),
    file: batchFile,
    added,
    revised,
    unchanged: nextSections.map((s) => s.no).filter((no) => !added.includes(no) && !revised.includes(no))
  }
  const nextBatches = [...prevBatches, batchEntry]
  const d = await writeDeliverable(nextBatches)
  if (!d.ok) return { ok: false, code: d.error?.code || 'WRITE_PROTOCOL_IO_FAILED', message: d.error?.message || '方案全文写入失败' }
  if (d.wrote) files.push(deliverableFile)

  const index = {
    spec: PLAN_SPEC,
    bookId,
    title,
    updatedAt: at,
    ...(payload?.params && typeof payload.params === 'object' ? { params: payload.params } : {}),
    deliverable: deliverableFile,
    sections: nextSections,
    batches: nextBatches,
    ...(nextRuns.length ? { runs: nextRuns } : {})
  }
  const savedIndex = await prose.writeChapterWithBackup(root, indexPathOf(bookId), JSON.stringify(index, null, 2) + '\n', {
    module: namingEntry('plan')?.logModule || PLAN_DIR,
    actor: 'workflow:' + bookId,
    meta: { kind: 'plan-index', bookId }
  })
  if (!savedIndex || savedIndex.ok === false) return { ok: false, code: savedIndex?.code || 'WRITE_PROTOCOL_IO_FAILED', message: savedIndex?.message || '方案索引写入失败' }
  files.push(indexPathOf(bookId))
  return { ok: true, noChange: false, batchId, file: batchFile, added, revised, unchanged: batchEntry.unchanged, index, files, runFile, deliverable: deliverableFile }
}
