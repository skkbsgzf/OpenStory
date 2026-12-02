/**
 * artifacts 端点 handler（OS-194 从 src/api/handlers/system.mjs 归位；OS-257 扩成版本中心）。
 * 宿主工具经 context.host 注入；库内盘点经 storage.inventory 句柄（OS-195a：跨模块只走句柄）。
 * 日志读取走 protocol/changelog（底座契约，模块允许 import）；本模块不写盘。
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { readLog } from '../../protocol/changelog.mjs'
import { countNovelChars } from '../../protocol/textMetrics.mjs'
import { extractDocumentText } from './docText.mjs'

const MAX_CHARS_BYTES = 2 * 1024 * 1024
const RECENT_LIMIT = 60
const PREVIEW_BYTES = 512 * 1024
const DOC_BYTES = 8 * 1024 * 1024
/** 预览类型：markdown 原生渲染、html 走沙箱 iframe、doc 类不渲染、其余按纯文本。 */
const PREVIEW_KIND = Object.freeze({
  md: 'markdown', markdown: 'markdown', html: 'html', htm: 'html',
  txt: 'text', json: 'text', doc: 'document', docx: 'document', odt: 'document', rtf: 'document', pdf: 'document'
})
/** 从统一 diff 里数「加了多少字、删了多少字」（不含 +++/--- 头）。 */
function diffStat(diff) {
  let added = 0, deleted = 0
  for (const line of String(diff ?? '').split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue
    if (line.startsWith('+')) added += countNovelChars(line.slice(1))
    else if (line.startsWith('-')) deleted += countNovelChars(line.slice(1))
  }
  return { added, deleted }
}
const kindOfFile = (name) => PREVIEW_KIND[String(name).toLowerCase().split('.').pop()] ?? 'binary'
const metadataPath = (rel) => String(rel ?? '').split('/').some((part) => part.startsWith('.'))

export function createHandlers({ host, inventory }) {
  const { listArtifacts } = inventory
  const { apiErrors, sendError, sendJson, authorizeRoot } = host

  async function artifactsGet(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const reported = await listArtifacts(authorized.root)
    if (!reported.ok) return sendError(res, reported.code ?? apiErrors.INVALID_ENTRY, reported.message)
    return sendJson(res, 200, { ok: true, groups: reported.groups, totals: reported.totals })
  }

  /** 路径归一与越界拒绝：只认库内相对路径，`..`/绝对路径一律拒。 */
  function insideRoot(root, relPath) {
    const rel = String(relPath ?? '').replaceAll('\\', '/').trim()
    if (!rel || rel.startsWith('/') || /^[A-Za-z]:/u.test(rel) || rel.split('/').includes('..')) {
      return { ok: false, code: apiErrors.PATH_ESCAPE, message: `路径越界：${relPath}` }
    }
    return { ok: true, abs: join(root, ...rel.split('/')), rel }
  }

  async function readChars(abs, size) {
    if (size > MAX_CHARS_BYTES) return null
    try { return countNovelChars(await readFile(abs, 'utf-8')) } catch { return null }
  }

  /** 单文件版本链：当前状态 ＋ changelog 版本 ＋ .history 档，时间倒序。 */
  async function artifactsFile(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    if (metadataPath(request.file)) return sendError(res, apiErrors.INVALID_ENTRY, `元数据不是产物：${request.file}`)
    const target = insideRoot(authorized.root, request.file)
    if (!target.ok) return sendError(res, target.code, target.message)
    let stats
    try { stats = await stat(target.abs) } catch { return sendError(res, apiErrors.NOT_FOUND, `文件不存在：${target.rel}`) }
    if (!stats.isFile()) return sendError(res, apiErrors.INVALID_ENTRY, `不是文件：${target.rel}`)

    const kind = kindOfFile(target.rel)
    const ext = String(target.rel).toLowerCase().split('.').pop()
    let previewText = null
    let approximate = false
    if ((kind === 'markdown' || kind === 'html' || kind === 'text') && stats.size <= PREVIEW_BYTES) {
      try { previewText = await readFile(target.abs, 'utf-8') } catch { previewText = null }
    } else if (kind === 'document' && stats.size <= DOC_BYTES) {
      // OS-257 追加：doc 类也要能看到开头——docx/odt 解包取正文，rtf 剥控制字，doc 粗略提取。
      try {
        const parsed = extractDocumentText(await readFile(target.abs), ext)
        if (parsed) { previewText = parsed.text; approximate = parsed.approximate }
      } catch { previewText = null }
    }
    const file = {
      file: target.rel,
      name: basename(target.rel),
      size: stats.size,
      mtime: stats.mtime.toISOString(),
      chars: await readChars(target.abs, stats.size),
      preview: { kind, text: previewText, approximate, truncated: previewText === null && (kind === 'markdown' || kind === 'html' || kind === 'text' || kind === 'document') }
    }

    const logs = await readLog({ root: authorized.root, file: target.rel, limit: 200 })
    const backupPaths = new Set()
    const versions = (logs.entries ?? []).map((entry) => {
      if (entry.backup) backupPaths.add(String(entry.backup).replaceAll('\\', '/'))
      const stat = diffStat(entry.diff)
      return {
        source: 'log',
        added: stat.added,
        deleted: stat.deleted,
        module: entry.module,
        at: entry.at,
        op: entry.op,
        actor: entry.actor,
        beforeChars: entry.beforeTextLength ?? null,
        afterChars: entry.afterTextLength ?? null,
        beforeBytes: entry.beforeChars ?? null,
        afterBytes: entry.afterChars ?? null,
        diff: entry.diff ?? '',
        diffTruncated: Boolean(entry.diffTruncated),
        hash: entry.afterHash ?? '',
        backup: entry.backup ?? ''
      }
    })

    const historyDir = join(dirname(target.abs), '.history')
    const prefix = `${basename(target.abs)}.`
    let names = []
    try { names = (await readdir(historyDir)).filter((name) => name.startsWith(prefix)) } catch { /* 没有历史目录＝空 */ }
    for (const name of names) {
      const abs = join(historyDir, name)
      let historyStats
      try { historyStats = await stat(abs) } catch { continue }
      const relPath = relative(authorized.root, abs).split('\\').join('/')
      if (backupPaths.has(relPath)) continue // 同一次变更的日志已收录，不重复
      versions.push({
        source: 'history',
        module: '',
        at: historyStats.mtime.toISOString(),
        op: name.includes('.deleted-') ? 'deleted' : 'version',
        actor: 'author',
        chars: await readChars(abs, historyStats.size),
        bytes: historyStats.size,
        diff: '',
        path: relPath
      })
    }
    versions.sort((left, right) => String(right.at).localeCompare(String(left.at)))
    return sendJson(res, 200, { ok: true, file, versions })
  }

  /** 跨模块最近修改：每个文件只取最新一条 changelog，带字数与增量。 */
  async function artifactsRecent(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const limit = Math.max(1, Math.min(200, Number(request.limit) || RECENT_LIMIT))
    const logs = await readLog({ root: authorized.root, limit: 500 })
    const latest = new Map()
    for (const entry of logs.entries ?? []) {
      if (!entry?.file || latest.has(entry.file) || metadataPath(entry.file)) continue
      latest.set(entry.file, entry)
    }
    const items = []
    for (const entry of [...latest.values()].slice(0, limit)) {
      const target = insideRoot(authorized.root, entry.file)
      if (!target.ok) continue
      let stats
      try { stats = await stat(target.abs) } catch { continue }
      items.push({
        file: entry.file,
        name: basename(entry.file),
        module: entry.module,
        op: entry.op,
        actor: entry.actor,
        at: entry.at,
        mtime: stats.mtime.toISOString(),
        chars: await readChars(target.abs, stats.size),
        delta: Number.isFinite(entry.beforeTextLength) && Number.isFinite(entry.afterTextLength)
          ? entry.afterTextLength - entry.beforeTextLength
          : null,
        size: stats.size
      })
    }
    return sendJson(res, 200, { ok: true, items, truncated: Boolean(logs.truncated) })
  }

  return { artifactsGet, artifactsFile, artifactsRecent }
}
