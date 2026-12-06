/**
 * OS-278 不变量探针：不 predictive 地测某个 bug，而是钉死「任何写通道写完后真源的形状」。
 * 反证三态（投影键/跨书/坏信封）＋确定性模糊子集走真 daemon 的整份替换写通道。
 * 跑法：node --test test/factHygieneProbe.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { factDesignWrite } from '../src/api/handlers/fact.mjs'
import { buildFactGraph } from '../src/modules/deduce/engine/factGraph.mjs'
import { buildPlannedEntry } from '../src/modules/fact/fact/designBoardWrite.mjs'
import { stableEntryId } from '../src/modules/fact/fact/domain/stableId.js'
import { assertFactHygiene, assertRevisionMonotonic, seededOpenEntries } from './helpers/factHygiene.mjs'

const entryOf = (bookId, index) => {
  const name = `探针事件${index}`
  return {
    schema: 'fact.data/v3',
    id: stableEntryId({ layer: 'plot', domain: '真源探针', slot: '', name }),
    layer: 'plot', name, domain: '真源探针', status: 'adopted',
    definition: `${name}（夹具）`,
    hypothesis: true, open: true,
    provenance: { mode: 'author', book: bookId, book_id: bookId, chapters: [index + 1], scenes: [], extractor: 'hygiene@1' },
    fingerprint: { vec: null, metrics: {} }
  }
}

test('探针反证：干净真源过、三种污染必红', () => {
  const clean = [entryOf('probe', 1)]
  assert.equal(assertFactHygiene(clean, { bookId: 'probe', label: '干净样本' }), 1)

  assert.throws(() => assertFactHygiene([{ ...clean[0], revision: 7 }], { bookId: 'probe' }), /混入读投影键 revision/u)
  assert.throws(() => assertFactHygiene([entryOf('other', 1)], { bookId: 'probe' }), /不属于 probe/u)
  assert.throws(() => assertFactHygiene([{ ...clean[0], layer: '不存在的层' }], { bookId: 'probe' }), /信封不合法/u)
})

test('探针反证：planned 缺章锚必须红', () => {
  const planned = buildPlannedEntry({ bookId: 'probe', name: '未来债', chapter: 9 })
  assert.ok(planned)
  assert.equal(assertFactHygiene([planned], { bookId: 'probe', label: 'planned' }), 1)
  const broken = { ...planned }
  delete broken.plannedAt
  assert.throws(() => assertFactHygiene([broken], { bookId: 'probe' }), /planned 条目缺 plannedAt/u)
})

test('探针与 factGraph 共口径：planned 不算已种未收', () => {
  const entries = [entryOf('probe', 1), buildPlannedEntry({ bookId: 'probe', name: '未来债', chapter: 9 })]
  const graph = buildFactGraph({ entries })
  assert.equal(graph.stats.danglingHypotheses, seededOpenEntries(entries).length)
  assert.equal(graph.stats.danglingHypotheses, 1)
})

test('设计板真 handler 多书写：种债与拖拽后两书真源都卫生', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os278-design-'))
  try {
    const factDir = join(base, '故事源')
    await mkdir(join(factDir, '.history'), { recursive: true })
    const bookOf = (id, title) => ({ schema: 'fact.data/v3', book: { id, title }, revision: 1, entries: [entryOf(id, 1)] })
    await writeFile(join(factDir, 'bookA.json'), JSON.stringify(bookOf('bookA', '甲书')))
    await writeFile(join(factDir, 'bookB.json'), JSON.stringify(bookOf('bookB', '乙书')))
    const res = () => ({ statusCode: 0, body: null, headers: {}, writeHead(code) { this.statusCode = code }, end(body) { this.body = typeof body === 'string' ? JSON.parse(body) : body } })
    const ctx = (request) => ({ res: res(), request: { root: base, ...request }, allowlist: { allows: () => true, resolve: () => base } })
    const call = async (label, request) => {
      const context = ctx(request)
      await factDesignWrite(context)
      assert.equal(context.res.statusCode, 200, `${label}：${JSON.stringify(context.res.body).slice(0, 2000)}`)
      return context.res.body
    }
    await call('种债', { bookId: 'bookA', op: 'seed', name: '井底计划债', chapter: 9, operationId: 'probe-seed' })
    const read = async (id) => JSON.parse(await readFile(join(factDir, `${id}.json`), 'utf8'))
    const a = await read('bookA')
    assertFactHygiene(a.entries, { bookId: 'bookA', label: '设计板种债后甲书' })
    assert.equal(a.entries.some((entry) => entry.planned === true), true)
    const b = await read('bookB')
    assertFactHygiene(b.entries, { bookId: 'bookB', label: '设计板种债后乙书' })
    assert.equal(b.entries.length, 1, '乙书真源不得被甲书写入夹带')
    const planned = a.entries.find((entry) => entry.planned === true)
    await call('拖拽', { bookId: 'bookA', op: 'move', entryId: planned.id, chapter: 12, operationId: 'probe-move' })
    const moved = (await read('bookA')).entries.find((entry) => entry.id === planned.id)
    assert.equal(moved.plannedAt.chapter, 12)
    assertFactHygiene((await read('bookA')).entries, { bookId: 'bookA', label: '设计板拖拽后甲书' })
    assert.equal((await read('bookB')).entries.length, 1, '拖拽同样不得跨书污染')
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 })
  }
})

test('真 daemon 模糊写：任意条目子集经整份替换后真源仍卫生', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os278-hygiene-'))
  let daemon = null
  try {
    const root = join(base, 'lib')
    await mkdir(join(root, '故事源'), { recursive: true })
    await mkdir(join(base, 'appdata'), { recursive: true })
    daemon = await startDaemon({
      port: 0, root,
      preferencesPath: join(base, 'prefs.json'),
      env: { ...process.env, LOCALAPPDATA: join(base, 'appdata') },
      logger: { log: () => {} }
    })
    const port = await Promise.resolve(daemon.port)
    const pool = Array.from({ length: 9 }, (_, index) => entryOf('probe', index))
    const file = join(root, '故事源', 'probe.json')
    let revision = 0
    for (let round = 0; round < 8; round += 1) {
      const seed = 0x5bd1 + round * 977
      const chosen = pool.filter((_, index) => ((seed >>> index) & 1) === 1)
      if (!chosen.length) continue
      const response = await fetch(`http://127.0.0.1:${port}/api/fact/entries/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ root, bookId: 'probe', entries: chosen, operationId: `hygiene-${round}` })
      })
      assert.equal(response.status, 200, await response.text())
      const saved = JSON.parse(await readFile(file, 'utf8'))
      assertFactHygiene(saved.entries, { bookId: 'probe', label: `模糊写第 ${round} 轮` })
      revision = assertRevisionMonotonic(revision, saved.revision, `模糊写第 ${round} 轮`)
      assert.equal(saved.entries.length, chosen.length, '整份替换不得夹带他轮条目')
    }
    assert.ok(revision >= 4, '至少跑了 4 轮有效写入')
  } finally {
    if (daemon) await daemon.close()
    await rm(base, { recursive: true, force: true })
  }
})
