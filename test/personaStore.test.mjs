/**
 * OS-319a 人格自有库数据层（agentic 单测，临时夹具库＋临时 personas 兜底目录）。
 *
 * 覆盖工单 §2 验收点 1/2/3/6：
 *   1. put 经规范写通道：人格日志有 recordChange、.history 备份、revision 递增，
 *      跨 owner／缺 owner／kind 越界拒收且不落盘；
 *   2. 旧 memories.json／taste[]／stance[] 在未迁移时可被 list 双读到；
 *   3. 迁移一次性：篇目数＝34＋taste＋stance，front matter 含 owner/kind/source，
 *      旧文件改 .legacy.json 留档，重复运行幂等；
 *   6. 双读优先级：Markdown 命中同 id 时以其为准，旧 JSON 不再合并。
 *
 * 绝不碰真实 %LOCALAPPDATA% / D:/Projects，不连 8807。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  docRel, list, loadLegacyItems, PERSONA_KINDS, personaStoreCapability, put
} from '../src/modules/persona/personaStore.mjs'
import { personaCapability } from '../src/modules/persona/index.mjs'
import { migrateLegacy } from '../src/modules/persona/migrateLegacy.mjs'
import { KERNEL_CAPABILITIES } from '../src/protocol/capabilityImplementations.mjs'

const REAL_PERSONA = resolve(fileURLToPath(new URL('../personas/xiaoman/', import.meta.url)))

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'openstory-persona-'))
  const root = join(base, 'library')
  const legacyRoot = join(base, 'personas')
  await mkdir(join(legacyRoot, 'xiaoman'), { recursive: true })
  await mkdir(root, { recursive: true })
  for (const name of ['memories.json', 'persona.json']) {
    await writeFile(join(legacyRoot, 'xiaoman', name), await readFile(join(REAL_PERSONA, name)))
  }
  return { base, root, legacyRoot }
}

function expectedLegacyCounts(legacyRoot) {
  const persona = JSON.parse(readFileSync(join(legacyRoot, 'xiaoman', 'persona.json'), 'utf8'))
  return { memory: 34, taste: persona.taste.length, stance: persona.stance.length }
}

async function countMarkdown(root) {
  let count = 0
  for (const kind of PERSONA_KINDS) {
    const dir = join(root, ...docRel('xiaoman', kind, 'x').split('/').slice(0, -1))
    if (!existsSync(dir)) continue
    count += (await readdir(dir)).filter((name) => name.endsWith('.md')).length
  }
  return count
}

test('put：写 Markdown；人格日志有 recordChange；.history 备份；revision 递增', async () => {
  const { base, root } = await fixture()
  try {
    const input = {
      id: 'xiaoman', docId: 'm_test_1', kind: 'memory',
      owner: 'persona:xiaoman', declaredOwner: 'persona:xiaoman',
      title: '测试篇目', tags: ['测试'], body: '正文第一版'
    }
    const first = await put(root, input)
    assert.equal(first.ok, true, JSON.stringify(first))
    assert.equal(first.revision, 1)
    const abs = join(root, ...docRel('xiaoman', 'memory', 'm_test_1').split('/'))
    const raw = await readFile(abs, 'utf8')
    assert.match(raw, /^---\n/u)
    assert.match(raw, /^source: persona\.store\.put$/mu)
    assert.match(raw, /^revision: 1$/mu)

    const month = new Date().toISOString().slice(0, 7)
    const logAbs = join(root, '.openstory', 'log', '人格', `${month}.jsonl`)
    const created = await readFile(logAbs, 'utf8')
    const createRecord = created.trim().split('\n').map(JSON.parse).find((row) => row.file.endsWith('/memory/m_test_1.md'))
    assert.ok(createRecord, '日志里应有 create 记录')
    assert.equal(createRecord.module, '人格')
    assert.equal(createRecord.op, 'create')
    assert.ok(createRecord.diff.length > 0, 'diff 非空')

    const second = await put(root, { ...input, body: '正文第二版' })
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.equal(second.revision, 2)
    assert.ok(second.backup, '第二次写应有 .history 备份路径')
    const backups = (await readdir(join(dirname(abs), '.history'))).filter((name) => name.includes('.bak-'))
    assert.ok(backups.length >= 1, '.history 下应有 .bak-* 备份')

    const updated = (await readFile(logAbs, 'utf8')).trim().split('\n').map(JSON.parse)
      .filter((row) => row.file.endsWith('/memory/m_test_1.md'))
    assert.ok(updated.some((row) => row.op === 'update' && row.diff.length > 0))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('跨 owner、缺 owner、kind 越界一律拒收且不落盘', async () => {
  const { base, root } = await fixture()
  try {
    const input = {
      id: 'xiaoman', docId: 'm_reject', kind: 'memory',
      owner: 'persona:xiaoman', declaredOwner: 'persona:xiaoman', body: '不该落盘'
    }
    const mismatch = await put(root, { ...input, declaredOwner: 'persona:other' })
    assert.equal(mismatch.ok, false)
    assert.equal(mismatch.code, 'PERSONA_OWNER_MISMATCH')

    const missing = await put(root, { ...input, owner: '' })
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'PERSONA_OWNER_MISSING')

    const badKind = await put(root, { ...input, kind: 'unknown' })
    assert.equal(badKind.ok, false)
    assert.equal(badKind.code, 'PERSONA_KIND_INVALID')

    const abs = join(root, ...docRel('xiaoman', 'memory', 'm_reject').split('/'))
    assert.equal(existsSync(abs), false, '拒收的请求不应产生任何文件')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('双读：未迁移时 list 读到 34 条记忆＋taste[]/stance[]', async () => {
  const { base, root, legacyRoot } = await fixture()
  try {
    const expected = expectedLegacyCounts(legacyRoot)
    const result = await list(root, { id: 'xiaoman', legacyRoot })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.items.filter((item) => item.kind === 'memory').length, 34)
    assert.equal(result.items.filter((item) => item.kind === 'taste').length, expected.taste)
    assert.equal(result.items.filter((item) => item.kind === 'stance').length, expected.stance)
    assert.equal(result.items.length, 34 + expected.taste + expected.stance)
    assert.equal(result.counts.markdown, 0)
    assert.equal(result.counts.legacy, result.items.length)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('迁移：篇目数＝34＋taste＋stance，front matter 齐备，旧文件改名留档，重复运行幂等', async () => {
  const { base, root, legacyRoot } = await fixture()
  try {
    const expected = expectedLegacyCounts(legacyRoot)
    const total = 34 + expected.taste + expected.stance
    const first = await migrateLegacy(root, { id: 'xiaoman', legacyRoot })
    assert.equal(first.ok, true, JSON.stringify(first))
    assert.equal(first.total, total)
    assert.equal(first.written, total)
    assert.equal(await countMarkdown(root), total)

    // 抽查每类一篇：front matter 含 owner / kind / source
    for (const kind of ['memory', 'taste', 'stance']) {
      const dir = join(root, ...docRel('xiaoman', kind, 'x').split('/').slice(0, -1))
      const files = (await readdir(dir)).filter((name) => name.endsWith('.md'))
      assert.ok(files.length > 0, `${kind} 目录应有篇目`)
      const raw = await readFile(join(dir, files[0]), 'utf8')
      assert.match(raw, /^owner: persona:xiaoman$/mu)
      assert.match(raw, new RegExp(`^kind: ${kind}$`, 'mu'))
      assert.match(raw, /^source: legacy:/mu)
    }

    assert.equal(existsSync(join(legacyRoot, 'xiaoman', 'memories.json')), false)
    assert.equal(existsSync(join(legacyRoot, 'xiaoman', 'memories.legacy.json')), true, '旧文件改名留档，原内容不删')
    assert.equal(existsSync(join(legacyRoot, 'xiaoman', 'persona.json')), true, 'persona.json 仍是 L0 身份卡，不删')

    const second = await migrateLegacy(root, { id: 'xiaoman', legacyRoot })
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.equal(second.written, 0, '第二次不新增篇目')
    assert.equal(second.skipped, total)
    assert.equal(second.renamed, false)
    assert.equal(await countMarkdown(root), total, '重复运行后篇目数不变')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('双读优先级：Markdown 命中同 id 时以其为准，旧 JSON 不合并', async () => {
  const { base, root, legacyRoot } = await fixture()
  try {
    const putResult = await put(root, {
      id: 'xiaoman', docId: 'm_family_1', kind: 'memory',
      owner: 'persona:xiaoman', declaredOwner: 'persona:xiaoman',
      title: '我自己的版本', body: '来自 Markdown 源'
    })
    assert.equal(putResult.ok, true)
    const result = await list(root, { id: 'xiaoman', legacyRoot })
    const hits = result.items.filter((item) => item.id === 'm_family_1')
    assert.equal(hits.length, 1, '同 id 只保留一条')
    assert.equal(hits[0].fromStore, true, '命中 Markdown 源')
    assert.equal(hits[0].title, '我自己的版本')
    assert.equal(result.items.length, 34 + expectedLegacyCounts(legacyRoot).taste + expectedLegacyCounts(legacyRoot).stance)
    assert.equal(loadLegacyItems('xiaoman', legacyRoot).some((item) => item.id === 'm_family_1'), true, '旧源仍在，只是不合并')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('能力登记：persona.store/domain/graph 经 index 与能力表登记，runtime 原样保留', () => {
  for (const id of ['persona.store', 'persona.domain', 'persona.graph']) {
    assert.ok(personaCapability[id], `personaCapability 缺 ${id}`)
    assert.equal(Object.isFrozen(personaCapability[id]), true)
  }
  assert.equal(typeof personaCapability['persona.runtime'].core, 'function')
  assert.equal(personaStoreCapability['persona.store'].put, put)
  assert.equal(KERNEL_CAPABILITIES.personaStore, personaCapability['persona.store'])
  assert.equal(KERNEL_CAPABILITIES.personaGraph, personaCapability['persona.graph'])
})
