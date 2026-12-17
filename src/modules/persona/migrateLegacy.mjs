/**
 * OS-319a 一次性迁移：把仓根 `personas/<id>/memories.json`＋persona.json 的
 * taste[]/stance[] 写成 Markdown 篇目（经 persona.store.put 的规范写通道），
 * 旧 memories.json 改名为 memories.legacy.json 留档（原内容不删）。
 *
 * 幂等：目标篇目若已存在且 front matter.source 与本次迁移的 source 一致即跳过，
 * 重复运行不会新增篇目、不会重复递增 revision；旧文件已改名则不再动。
 *
 * 只在本脚本显式调用时执行——不是 daemon 启动钩子，也不经任何端点/MCP。
 */
import { existsSync } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { docRel, loadLegacyItems, ownerOf, PERSONA_KINDS, put } from './personaStore.mjs'

const DEFAULT_PERSONAS_ROOT = resolve(fileURLToPath(new URL('../../../personas/', import.meta.url)))

function sourceOf(raw) {
  const source = String(raw ?? '').replace(/\r\n/gu, '\n')
  const end = source.indexOf('\n---\n', 4)
  if (!source.startsWith('---\n') || end < 0) return null
  for (const line of source.slice(4, end).split('\n')) {
    if (line.startsWith('source:')) return line.slice(7).trim().replace(/^["']|["']$/gu, '')
  }
  return null
}

async function alreadyMigrated(root, id, kind, docId, expectedSource) {
  if (!PERSONA_KINDS.includes(kind)) return false
  const abs = join(root, ...docRel(id, kind, docId).split('/'))
  if (!existsSync(abs)) return false
  try {
    return sourceOf(await readFile(abs, 'utf8')) === expectedSource
  } catch {
    return false
  }
}

/**
 * migrateLegacy(root, { id, legacyRoot, dryRun })
 * @returns {Promise<{ok, id, total, written, skipped, renamed, items}>}
 */
export async function migrateLegacy(root, { id = 'xiaoman', legacyRoot, dryRun = false } = {}) {
  const pid = String(id ?? '').trim()
  const owner = ownerOf(pid)
  const base = join(legacyRoot ? resolve(String(legacyRoot)) : DEFAULT_PERSONAS_ROOT, pid)
  const legacy = loadLegacyItems(pid, legacyRoot)
  if (!legacy.length) return { ok: false, code: 'PERSONA_LEGACY_MISSING', message: `没有可迁移的旧人格数据：${base}`, id: pid }

  let written = 0
  let skipped = 0
  const items = []
  for (const item of legacy) {
    const file = docRel(pid, item.kind, item.id)
    if (await alreadyMigrated(root, pid, item.kind, item.id, item.source)) {
      skipped += 1
      items.push({ id: item.id, kind: item.kind, file, skipped: true })
      continue
    }
    if (dryRun) {
      items.push({ id: item.id, kind: item.kind, file, dryRun: true })
      continue
    }
    const result = await put(root, {
      id: pid,
      docId: item.id,
      kind: item.kind,
      owner,
      declaredOwner: owner,
      title: item.title,
      when: item.when,
      tags: item.tags,
      from: item.from,
      source: item.source,
      body: item.body
    })
    if (!result.ok) return { ok: false, code: result.code, message: result.message, id: pid, docId: item.id }
    written += 1
    items.push({ id: item.id, kind: item.kind, file: result.file, revision: result.revision })
  }

  let renamed = false
  const original = join(base, 'memories.json')
  const archived = join(base, 'memories.legacy.json')
  if (!dryRun && existsSync(original) && !existsSync(archived)) {
    await rename(original, archived)
    renamed = true
  }
  return { ok: true, id: pid, total: legacy.length, written, skipped, renamed, items }
}

export default migrateLegacy
