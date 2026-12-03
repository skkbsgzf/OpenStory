/**
 * OS-267 事实增量采纳写通道：fact 写三件套（writeFactFile ＋ `.history` 备份 ＋ recordChange）。
 *
 * 复用内核 factFileStore.writeFactFile（原子写/revision/operationId），只补工单要求的
 * `.history` 备份与日志 backup 字段；不另写第二套原子写。
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { writeFactFile } from './factFileStore.mjs'
import { recordChange } from '../../../protocol/changelog.mjs'
import { LOG_MODULES, namingEntry } from '../../../protocol/naming.mjs'

const FACT_DIR = namingEntry('storysource').dir
const HISTORY_DIR = `${FACT_DIR}/.history`

function text(value) { return String(value ?? '') }

function backupPath(root, bookId, stamp) {
  return `${HISTORY_DIR}/${bookId}.json.bak-${stamp}`
}

/**
 * 采纳一批增量条目（整份 entries 由调用方合并好）。
 * @returns {Promise<{ok, code?, message?, revision?, backup?, duplicate?, logError?}>}
 */
export async function writeFactIncrement({
  root, bookId, entries, operationId, expectedRevision = null, now = new Date(), factStore
} = {}) {
  const id = text(bookId).trim()
  const list = Array.isArray(entries) ? entries : []
  const opId = text(operationId).trim()
  if (!root || !id || !list.length || !opId) {
    return { ok: false, code: 'INVALID_ENTRY', message: 'root/bookId/entries/operationId 必填' }
  }
  const file = join(root, FACT_DIR, `${id}.json`)
  const existed = existsSync(file)
  let before = ''
  let revision = Number(expectedRevision)
  try {
    if (existed) {
      before = await readFile(file, 'utf-8')
      const parsed = JSON.parse(before)
      if (!Number.isFinite(revision)) revision = Number(parsed?.revision)
    }
  } catch (error) {
    return { ok: false, code: 'WRITE_PROTOCOL_IO_FAILED', message: `读事实档失败：${text(error?.message || error)}` }
  }

  let backup = ''
  if (existed) {
    const stamp = now.toISOString().replace(/[:.]/gu, '-')
    const rel = backupPath(root, id, stamp)
    const dir = join(root, HISTORY_DIR)
    try {
      await mkdir(dir, { recursive: true })
      await copyFile(file, join(root, rel))
      backup = rel
    } catch (error) {
      return { ok: false, code: 'WRITE_PROTOCOL_IO_FAILED', message: `备份事实档失败：${text(error?.message || error)}` }
    }
  }

  const written = await (factStore?.writeFactFile ?? writeFactFile)({
    root, bookId: id,
    patch: { book: { id, title: id }, entries: list },
    operationId: opId,
    ...(Number.isSafeInteger(revision) && revision >= 0 ? { expectedRevision: revision } : {})
  })
  if (!written.ok) {
    return { ok: false, code: written.code ?? 'WRITE_PROTOCOL_IO_FAILED', message: written.message ?? '事实增量写入失败', details: written.details ?? written.error?.details }
  }
  if (written.duplicate === true) {
    return { ok: true, duplicate: true, revision: written.revision ?? revision, backup: '' }
  }

  let logError = ''
  try {
    const after = await readFile(file, 'utf-8')
    const logged = await recordChange({
      root, module: LOG_MODULES.storysource, file: `${FACT_DIR}/${id}.json`,
      op: existed ? 'update' : 'create',
      before, after, actor: 'author', backup,
      meta: { bookId: id, operationId: opId, entryCount: list.length, revision: written.revision ?? null, source: 'fact-increment' }
    })
    if (logged.ok === false) logError = logged.message
  } catch (error) {
    logError = `读回事实档失败：${text(error?.message || error)}`
  }
  return { ok: true, revision: written.revision ?? null, backup, logError }
}
