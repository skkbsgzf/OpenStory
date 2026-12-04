/**
 * OS-267/272 返工专项：整书替换写通道的两道防线（多书污染＋读投影污染）。
 * 两个 bug 都被单书夹具掩盖，这里用双书夹具＋真实落盘端到端钉死。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { entryBelongsToBook, scopedCleanEntries, stripReadProjection } from '../src/modules/fact/fact/domain/readProjection.js'
import { movePlannedDebt, seedPlannedDebt } from '../src/modules/fact/fact/designBoardWrite.mjs'
import { writeFactEntries } from '../src/modules/fact/fact/importWrite.mjs'
import { stableEntryId } from '../src/modules/fact/fact/domain/stableId.js'

const entry = (id, name, bookId) => ({
  schema: 'fact.data/v3', id: stableEntryId({ layer: 'plot', domain: '测试', name }), layer: 'plot', name,
  domain: '测试', status: 'adopted', definition: `${name}（测试夹具）`,
  provenance: { mode: 'author', book: bookId, book_id: bookId, chapters: [], scenes: [], extractor: 'crossbook-guard@1' },
  fingerprint: { vec: null, metrics: {} }
})

test('① 读投影剥离：四个展示键不进真源', () => {
  const dirty = { ...entry('aaaaaaaaaaaa', '甲', 'b1'), bookId: 'b1', bookName: '书一', sourceFile: 'b1.json', revision: 7 }
  const clean = stripReadProjection(dirty)
  for (const key of ['bookId', 'bookName', 'sourceFile', 'revision']) assert.equal(key in clean, false)
  assert.equal(clean.name, '甲')
  assert.equal('bookId' in dirty, true, '不改入参')
})

test('② 按书过滤：优先级 bug 回归（A || B===bookId 会让所有有 bookId 的条目命中）', () => {
  const book1 = { ...entry('aaaaaaaaaaaa', '甲', 'b1'), bookId: 'b1', sourceFile: 'b1.json', revision: 1 }
  const book2 = { ...entry('bbbbbbbbbbbb', '乙', 'b2'), bookId: 'b2', sourceFile: 'b2.json', revision: 1 }
  const noProject = { ...entry('cccccccccccc', '丙', 'b2'), sourceFile: 'b2.json' }
  assert.equal(entryBelongsToBook(book1, 'b1'), true)
  assert.equal(entryBelongsToBook(book2, 'b1'), false, '其余书条目不得命中')
  assert.equal(entryBelongsToBook(noProject, 'b2'), true, '无投影 bookId 时走 sourceFile 口径')
  assert.equal(entryBelongsToBook(noProject, 'b1'), false)
  const scoped = scopedCleanEntries([book1, book2, noProject], 'b1')
  assert.equal(scoped.length, 1)
  assert.equal(scoped[0].name, '甲')
  assert.equal('bookId' in scoped[0], false)
})

test('③ 设计板种债/拖拽：传入 list() 形态（全库＋投影）也只写本书且不带投影键', async () => {
  const writes = []
  const fakeWrite = async (args) => { writes.push(args); return { ok: true, revision: 2 } }
  const mine = { ...entry('aaaaaaaaaaaa', '甲', 'b1'), bookId: 'b1', bookName: '书一', sourceFile: 'b1.json', revision: 3 }
  const other = { ...entry('bbbbbbbbbbbb', '乙', 'b2'), bookId: 'b2', bookName: '书二', sourceFile: 'b2.json', revision: 3 }
  const listShape = [mine, other] // factFileStore.list({}) 的真实形态：全库＋四投影键

  const seeded = await seedPlannedDebt({ root: '/r', bookId: 'b1', entries: listShape, name: '井底的信', chapter: 12, write: fakeWrite })
  assert.equal(seeded.ok, true)
  const written = writes.at(-1).entries
  assert.equal(written.length, 2, '本书 1 条原有＋1 条新债；他书条目不得混入')
  assert.equal(written.filter((e) => e.bookId || e.bookName || e.sourceFile || e.revision !== undefined).length, 0, '投影键不得写进真源')
  assert.ok(written.some((e) => e.planned === true))

  const planned = written.find((e) => e.planned === true)
  const moved = await movePlannedDebt({ root: '/r', bookId: 'b1', entries: [planned, other], entryId: planned.id, chapter: 14, writtenUpTo: 4, write: fakeWrite })
  assert.equal(moved.ok, true)
  assert.equal(writes.at(-1).entries.length, 1, '拖拽同样只写本书')
})

test('④ 端到端落盘：双书库经 import 整份替换后，本书 json 不含他书条目或投影键', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os272-crossbook-'))
  try {
    await mkdir(join(base, '故事源'), { recursive: true })
    const b1 = { schema: 'fact.data/v3', book: { id: 'b1', title: '书一' }, revision: 1, entries: [entry('aaaaaaaaaaaa', '甲', 'b1')] }
    const b2 = { schema: 'fact.data/v3', book: { id: 'b2', title: '书二' }, revision: 1, entries: [entry('bbbbbbbbbbbb', '乙', 'b2')] }
    await writeFile(join(base, '故事源', 'b1.json'), JSON.stringify(b1))
    await writeFile(join(base, '故事源', 'b2.json'), JSON.stringify(b2))
    const listShape = [
      { ...b1.entries[0], bookId: 'b1', bookName: '书一', sourceFile: 'b1.json', revision: 1 },
      { ...b2.entries[0], bookId: 'b2', bookName: '书二', sourceFile: 'b2.json', revision: 1 }
    ]
    const scoped = scopedCleanEntries(listShape, 'b1')
    const out = await writeFactEntries({ root: base, bookId: 'b1', entries: scoped, operationId: 'os272-crossbook-guard' })
    assert.equal(out.ok, true, JSON.stringify(out))
    const saved = JSON.parse(await readFile(join(base, '故事源', 'b1.json'), 'utf-8'))
    assert.equal(saved.entries.length, 1)
    assert.equal(saved.entries[0].name, '甲')
    for (const key of ['bookId', 'bookName', 'sourceFile', 'revision']) assert.equal(key in saved.entries[0], false)
    const otherSaved = JSON.parse(await readFile(join(base, '故事源', 'b2.json'), 'utf-8'))
    assert.equal(otherSaved.entries[0].name, '乙', '他书档未被改')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('⑤ OS-266 后端成环闸：causes 构造的边集有环时拒绝，无环放行', async () => {
  const { causesEdgesOf, guardCausalCycles } = await import('../src/modules/fact/fact/domain/causalGuard.js')
  const { detectCausalCycles } = await import('../src/modules/deduce/engine/factGraph.mjs')
  const e = (id, causes) => ({ id, layer: 'plot', causes })
  // A→B→C→A 成环
  const cyclic = [e('aaaaaaaaaaaa', ['cccccccccccc']), e('bbbbbbbbbbbb', ['aaaaaaaaaaaa']), e('cccccccccccc', ['bbbbbbbbbbbb'])]
  assert.equal(causesEdgesOf(cyclic).length, 3)
  const bad = guardCausalCycles(cyclic, detectCausalCycles)
  assert.equal(bad.ok, false)
  assert.ok(bad.cycles.length >= 1)
  // A→B→C 不成环
  const acyclic = [e('aaaaaaaaaaaa', []), e('bbbbbbbbbbbb', ['aaaaaaaaaaaa']), e('cccccccccccc', ['bbbbbbbbbbbb'])]
  assert.equal(guardCausalCycles(acyclic, detectCausalCycles).ok, true)
})
