/**
 * OS-319a 人格自有库（persona.store@1）：Markdown 篇目的唯一读写口。
 *
 * 库内位置：`<库>/.openstory/persona/<id>/<kind>/<docId>.md`，一篇一文件，
 * front matter 为 `openstory-persona-doc@1`（id/owner/kind/source/revision 等）。
 *
 * 写闭环（作者立宪 AGENTS.md 硬规则 9–12）：
 *   · 归属一致：put 必须同时给出文档 owner 与操作者声明 declaredOwner，二者不等即拒收、不落盘；
 *     缺 owner、owner 非 `persona:<id>`、kind 越界一律拒收。
 *   · 原子写只经 src/protocol/hostWrite.mjs（tmp＋fsync＋rename＋目录 fsync）。
 *   · 写前把旧文件复制到同目录 `.history/<file>.bak-<stamp>`（可逆语义）。
 *   · 每次写都经 src/protocol/changelog.mjs 的 recordChange() 记 unified diff，
 *     日志落到 `<库>/.openstory/log/人格/<yyyy-mm>.jsonl`（模块名取命名表 LOG_MODULES.persona）。
 *   · revision 单调递增（新建＝1，更新＝旧值＋1）。
 *
 * 双读：库内 Markdown 为源；仓根 `personas/<id>/` 的旧 memories.json／persona.json
 * 的 taste[]/stance[] 作只读兼容层——只在「Markdown 无此 id」时补读，绝不合并覆盖。
 * 旧文件改为 `.legacy.json` 留档后，读侧也能从留档名补读。
 *
 * 本文件是内核实现，只能通过 src/modules/persona/index.mjs 的 personaCapability 暴露，
 * 由 src/protocol/capabilityImplementations.mjs 登记（R-a）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicWriteFile } from '../../protocol/hostWrite.mjs'
import { recordChange } from '../../protocol/changelog.mjs'
import { LOG_MODULES, namingEntry } from '../../protocol/naming.mjs'

export const PERSONA_DOC_SPEC = 'openstory-persona-doc@1'
export const PERSONA_STORE_SPEC = 'openstory-persona-store@1'
export const PERSONA_STORE_DIR = `${namingEntry('libraryStorage').metadataDir}/persona`
export const PERSONA_KINDS = Object.freeze(['memory', 'taste', 'stance', 'study', 'habit'])
export const PERSONA_LOG_MODULE = LOG_MODULES.persona

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const OWNER_RE = /^persona:([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/u
const DEFAULT_PERSONAS_ROOT = resolve(fileURLToPath(new URL('../../../personas/', import.meta.url)))
const FRONT_KEYS = Object.freeze(['spec', 'id', 'owner', 'kind', 'title', 'when', 'tags', 'from', 'source', 'runId', 'at', 'revision'])

const text = (value) => String(value ?? '')
const error = (code, message, extra = {}) => ({ ok: false, code, message, ...extra })

export function ownerOf(id) { return `persona:${id}` }

function personasRoot(explicit) {
  return explicit ? resolve(String(explicit)) : DEFAULT_PERSONAS_ROOT
}

function personaAbs(root, id) {
  return join(root, ...PERSONA_STORE_DIR.split('/'), id)
}

export function docRel(id, kind, docId) {
  return `${PERSONA_STORE_DIR}/${id}/${kind}/${docId}.md`
}

function docAbs(root, id, kind, docId) {
  return join(root, ...docRel(id, kind, docId).split('/'))
}

function readText(file) {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

/* ───────────── front matter（零依赖，单文件自洽） ───────────── */

function unquote(value) {
  return value.replace(/^["']|["']$/gu, '')
}

function parseFrontMatter(raw) {
  const source = text(raw).replace(/\r\n/gu, '\n')
  if (!source.startsWith('---\n')) return null
  const end = source.indexOf('\n---\n', 4)
  if (end < 0) return null
  const meta = {}
  for (const line of source.slice(4, end).split('\n')) {
    if (!line.trim()) continue
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim()
    if (!key) continue
    meta[key] = value.startsWith('[') && value.endsWith(']')
      ? value.slice(1, -1).split(',').map((item) => unquote(item.trim())).filter(Boolean)
      : unquote(value)
  }
  return { meta, body: source.slice(end + 5).replace(/^\n+/u, '') }
}

function fieldValue(value) {
  if (Array.isArray(value)) return `[${value.map((item) => text(item).replace(/[\[\],]/gu, ' ').trim()).filter(Boolean).join(', ')}]`
  return text(value).replace(/\n/gu, ' ').trim()
}

function serializeDoc(doc) {
  const lines = []
  for (const key of FRONT_KEYS) {
    if (doc[key] === undefined || doc[key] === null || doc[key] === '') continue
    lines.push(`${key}: ${fieldValue(doc[key])}`)
  }
  return `---\n${lines.join('\n')}\n---\n\n${text(doc.body)}\n`
}

/* ───────────── 归属校验（写之前，不合即拒收、不落盘） ───────────── */

/**
 * 校验一篇写请求。declaredOwner 是「操作者声明自己是谁」，必须与文档 owner 完全相等；
 * 二者不等＝跨归属写，直接拒收。缺 owner / kind 越界 / id 非法同样拒收。
 */
export function validateDocInput(input) {
  const id = text(input?.id).trim()
  const kind = text(input?.kind).trim()
  const docId = text(input?.docId).trim()
  const owner = text(input?.owner).trim()
  const declaredOwner = text(input?.declaredOwner).trim()
  if (!ID_RE.test(id)) return error('PERSONA_ID_INVALID', `人格 id 非法：${id || '(空)'}`)
  if (!PERSONA_KINDS.includes(kind)) return error('PERSONA_KIND_INVALID', `kind 只能是：${PERSONA_KINDS.join('、')}`, { kind })
  if (!ID_RE.test(docId)) return error('PERSONA_DOC_ID_INVALID', `篇目 id 非法：${docId || '(空)'}`)
  if (!owner) return error('PERSONA_OWNER_MISSING', '篇目缺 owner（不做归属猜测）')
  if (!OWNER_RE.test(owner) || owner !== ownerOf(id)) {
    return error('PERSONA_OWNER_INVALID', `owner 必须是 ${ownerOf(id)}：${owner}`, { owner })
  }
  if (!declaredOwner) return error('PERSONA_DECLARED_OWNER_MISSING', '写请求必须声明操作者 owner')
  if (declaredOwner !== owner) {
    return error('PERSONA_OWNER_MISMATCH', `操作者声明 ${declaredOwner} 与目标 owner ${owner} 不一致，拒收`, { owner, declaredOwner })
  }
  return { ok: true, id, kind, docId, owner }
}

/* ───────────── 写：原子写＋.history 备份＋recordChange＋revision ───────────── */

async function backupBefore(abs, stamp) {
  if (!existsSync(abs)) return null
  const name = abs.split(/[\\/]/u).pop()
  const backup = join(dirname(abs), '.history', `${name}.bak-${stamp}`)
  await mkdir(dirname(backup), { recursive: true })
  await copyFile(abs, backup)
  return backup
}

/**
 * put(root, { id, docId, kind, owner, declaredOwner, title?, when?, tags?, from?, source?, runId?, body? })
 * 返回 { ok, doc, file, revision, backup?, change? }；校验失败返回 error 信封且零落盘。
 */
export async function put(root, input = {}) {
  // 经 persona.domain 归属校验（同一函数的能力面句柄，写入路径的真实消费者）
  const checked = personaDomain.validate(input)
  if (!checked.ok) return checked
  const { id, kind, docId, owner } = checked
  const abs = docAbs(root, id, kind, docId)
  const before = existsSync(abs) ? await readFile(abs, 'utf8') : null
  const previous = before ? parseFrontMatter(before) : null
  const revision = previous ? (Number(previous.meta.revision) || 0) + 1 : 1
  const at = new Date().toISOString()
  const doc = {
    spec: PERSONA_DOC_SPEC,
    id: docId,
    owner,
    kind,
    title: text(input.title).trim(),
    when: text(input.when).trim(),
    tags: Array.isArray(input.tags) ? input.tags.map(text).filter(Boolean) : [],
    from: Array.isArray(input.from) ? input.from.map(text).filter(Boolean) : [owner],
    source: text(input.source).trim() || 'persona.store.put',
    runId: text(input.runId).trim(),
    at,
    revision,
    body: text(input.body)
  }
  const after = serializeDoc(doc)
  const rel = docRel(id, kind, docId)
  const stamp = at.replace(/[:.]/gu, '-')
  try {
    const backup = await backupBefore(abs, stamp)
    await mkdir(dirname(abs), { recursive: true })
    await atomicWriteFile(abs, after)
    const change = await recordChange({
      root,
      module: PERSONA_LOG_MODULE,
      file: rel,
      op: before === null ? 'create' : 'update',
      before: before ?? '',
      after,
      actor: 'author',
      ...(backup ? { backup: backup.split(/[\\/]/u).slice(-3).join('/') } : {}),
      meta: { owner, kind, docId, revision, source: doc.source, ...(doc.runId ? { runId: doc.runId } : {}) }
    })
    return {
      ok: true,
      doc,
      file: rel,
      revision,
      ...(backup ? { backup } : {}),
      change,
      ...(change.ok ? {} : { warning: change.message })
    }
  } catch (cause) {
    return error('PERSONA_WRITE_FAILED', `人格篇目写入失败：${text(cause?.message || cause)}`, { file: rel })
  }
}

/* ───────────── 读：单篇 / 清单（Markdown 为源，旧 JSON 缺 id 才补读） ───────────── */

export async function get(root, id, docId) {
  const pid = text(id).trim()
  const did = text(docId).trim()
  if (!ID_RE.test(pid) || !ID_RE.test(did)) return error('PERSONA_ID_INVALID', 'id / docId 非法')
  for (const kind of PERSONA_KINDS) {
    const abs = docAbs(root, pid, kind, did)
    if (!existsSync(abs)) continue
    const parsed = parseFrontMatter(await readFile(abs, 'utf8'))
    if (!parsed) return error('PERSONA_DOC_CORRUPT', `篇目 front matter 损坏：${did}`, { file: docRel(pid, kind, did) })
    return { ok: true, doc: { ...parsed.meta, body: parsed.body }, file: docRel(pid, kind, did) }
  }
  return error('PERSONA_DOC_NOT_FOUND', `没有这条人格篇目：${did}`, { id: pid, docId: did })
}

/** 旧 JSON 只读兼容层：仓根 personas/<id>/，每项归一成与 Markdown 篇目同形。 */
export function loadLegacyItems(id, legacyRoot) {
  const dir = join(personasRoot(legacyRoot), text(id).trim())
  if (!existsSync(dir)) return []
  const out = []
  const owner = ownerOf(id)
  let memRaw = readText(join(dir, 'memories.json')) ?? readText(join(dir, 'memories.legacy.json'))
  if (memRaw) {
    try {
      const parsed = JSON.parse(memRaw)
      for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
        if (!item || !item.id) continue
        out.push({
          id: String(item.id), kind: 'memory', title: text(item.title), when: text(item.when),
          tags: Array.isArray(item.tags) ? item.tags.map(text) : [],
          from: [owner], source: `legacy:memories.json#${item.id}`,
          digest: text(item.digest), body: text(item.detail), legacyKind: text(item.kind),
          revision: 0, at: '', legacy: true
        })
      }
    } catch { /* 坏旧档不阻断 Markdown 源 */ }
  }
  const personaRaw = readText(join(dir, 'persona.json'))
  if (personaRaw) {
    try {
      const parsed = JSON.parse(personaRaw)
      ;(Array.isArray(parsed?.taste) ? parsed.taste : []).forEach((item, index) => {
        out.push({
          id: `taste_${index + 1}`, kind: 'taste', title: text(item?.work), when: text(item?.kind),
          tags: [text(item?.kind)].filter(Boolean), from: [owner],
          source: `legacy:persona.json#taste[${index}]`, body: text(item?.took),
          revision: 0, at: '', legacy: true
        })
      })
      ;(Array.isArray(parsed?.stance) ? parsed.stance : []).forEach((item, index) => {
        const sid = text(item?.id) || String(index + 1)
        out.push({
          id: `stance_${sid}`, kind: 'stance', title: text(item?.text),
          when: (Array.isArray(item?.when) ? item.when : []).map(text).join('、'),
          tags: [], from: Array.isArray(item?.from) ? item.from.map(text) : [],
          source: `legacy:persona.json#stance[${sid}]`, body: text(item?.text),
          revision: 0, at: '', legacy: true
        })
      })
    } catch { /* 坏旧档不阻断 Markdown 源 */ }
  }
  return out
}

/**
 * list(root, { id, kind?, includeLegacy?, legacyRoot? })
 * 先扫 Markdown 源；再按 id 补读旧 JSON（Markdown 已命中同 id 则跳过，不合并、不覆盖）。
 */
export async function list(root, { id = 'xiaoman', kind = '', includeLegacy = true, legacyRoot } = {}) {
  const pid = text(id).trim()
  if (!ID_RE.test(pid)) return error('PERSONA_ID_INVALID', `人格 id 非法：${pid || '(空)'}`)
  const kinds = kind ? [text(kind).trim()] : [...PERSONA_KINDS]
  const items = []
  for (const k of kinds) {
    if (!PERSONA_KINDS.includes(k)) return error('PERSONA_KIND_INVALID', `kind 非法：${k}`, { kind: k })
    const dir = join(personaAbs(root, pid), k)
    if (!existsSync(dir)) continue
    for (const name of (await readdir(dir)).filter((file) => file.endsWith('.md')).sort()) {
      const parsed = parseFrontMatter(await readFile(join(dir, name), 'utf8'))
      if (!parsed) continue
      items.push({ ...parsed.meta, body: parsed.body, file: docRel(pid, k, name), fromStore: true })
    }
  }
  const seen = new Set(items.map((item) => text(item.id)))
  let legacyCount = 0
  if (includeLegacy) {
    for (const item of loadLegacyItems(pid, legacyRoot)) {
      if (seen.has(text(item.id))) continue
      items.push(item)
      seen.add(text(item.id))
      legacyCount += 1
    }
  }
  items.sort((left, right) => {
    const a = `${left.kind ?? ''}/${left.id ?? ''}`
    const b = `${right.kind ?? ''}/${right.id ?? ''}`
    return a < b ? -1 : a > b ? 1 : 0
  })
  return {
    ok: true,
    id: pid,
    items,
    counts: { markdown: items.length - legacyCount, legacy: legacyCount, total: items.length }
  }
}

/* ───────────── 图谱数据面（记忆 ↔ 立场 ↔ 习惯，经 from 关联） ───────────── */

export function buildGraph(items) {
  const list = Array.isArray(items) ? items : []
  const byId = new Map(list.map((item) => [text(item?.id), item]))
  const nodes = list.map((item) => ({ id: text(item?.id), kind: text(item?.kind), title: text(item?.title) || text(item?.id) }))
  const edges = []
  for (const item of list) {
    for (const ref of Array.isArray(item?.from) ? item.from : []) {
      const target = byId.get(text(ref)) ?? byId.get(text(ref).split(':').pop())
      if (target && text(target.id) !== text(item?.id)) {
        edges.push({ from: text(item.id), to: text(target.id), type: 'from' })
      }
    }
  }
  return { ok: true, nodes, edges }
}

export async function graph(root, id, options = {}) {
  const listed = await list(root, { id, ...options })
  if (!listed.ok) return listed
  return buildGraph(listed.items)
}

/** persona.domain：L0 身份区＋kind 目录＋归属校验（纯函数集合，put 内部复用 validateDocInput）。 */
export const personaDomain = Object.freeze({
  spec: PERSONA_DOC_SPEC,
  storeSpec: PERSONA_STORE_SPEC,
  dir: PERSONA_STORE_DIR,
  kinds: PERSONA_KINDS,
  ownerOf,
  docRel,
  validate: validateDocInput
})

/** 唯一对外形态：经 index.mjs 合入 personaCapability，再经能力登记表登记。 */
export const personaStoreCapability = Object.freeze({
  'persona.store': Object.freeze({ put, get, list, graph }),
  'persona.domain': personaDomain,
  'persona.graph': Object.freeze({ build: buildGraph, load: graph })
})
