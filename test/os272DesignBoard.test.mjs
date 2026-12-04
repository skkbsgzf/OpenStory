/** OS-272 设计板专项：写路径纯函数（种债/拖拽双拒）＋设计板模式布局＋知情错位。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlannedEntry, plannedChapterOf, seedPlannedDebt, movePlannedDebt } from '../src/modules/fact/fact/designBoardWrite.mjs'
import { validateFactEntry } from '../src/modules/fact/fact/domain/schema.js'
import { buildFactGraph } from '../src/modules/deduce/engine/factGraph.mjs'
import { CG_MODES, cgBuildLayout, cgFreshCausalState, cgNodesHtml, cgToolbarHtml } from '../public/views/causalGraphViews.mjs'

const fakeWrite = (writes) => async (args) => { writes.push(args); return { ok: true, revision: 4, backup: 'ba', entries: args.entries.length } }

/** 图里的 chapters 从 event 节点推——夹具必须有事件，否则只有默认第 1 章。 */
const eventEntry = (id, chapter, round) => ({
  schema: 'fact.data/v3', id, layer: 'plot', name: `事件${chapter}`, domain: '设计板', status: 'adopted',
  provenance: { mode: 'author', book: 'b1', book_id: 'b1', chapters: [chapter], scenes: [] },
  fingerprint: { vec: null, metrics: {} },
  events: [{ id: `ev${chapter}`, index: 1, title: `事件${chapter}`, content: `第${chapter}章事件`, chapter, round, function: '推进' }]
})

test('1 planned 条目：独立键、信封合法、不改 status 枚举', () => {
  const e = buildPlannedEntry({ bookId: 'b1', name: '井底的信', chapter: 9 })
  assert.equal(e.planned, true)
  assert.equal(e.status, 'draft')
  assert.deepEqual(e.plannedAt, { chapter: 9 })
  assert.equal(validateFactEntry(e).ok, true)
  assert.equal(plannedChapterOf(e), 9)
  // resolved 的条目不可回退成 planned
  assert.match(validateFactEntry({ ...e, open: false, resolvedAt: 10 }).errors.map((x) => x.code).join(','), /HYPOTHESIS_PLANNED_RESOLVED/)
})

test('2 种债闭环：条目落盘、走三件套写通道', async () => {
  const writes = []
  const r = await seedPlannedDebt({ root: '/r', bookId: 'b1', entries: [], name: '井底的信', chapter: 9, write: fakeWrite(writes) })
  assert.equal(r.ok, true)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].entries.length, 1)
  assert.equal(writes[0].entries[0].planned, true)
})

test('3 拖拽纪律：计划事件改挂载章；已写事件双拒', async () => {
  const entry = buildPlannedEntry({ bookId: 'b1', name: '井底的信', chapter: 9 })
  const writes = []
  const ok = await movePlannedDebt({ root: '/r', bookId: 'b1', entries: [entry], entryId: entry.id, chapter: 12, writtenUpTo: 4, write: fakeWrite(writes) })
  assert.equal(ok.ok, true)
  assert.equal(plannedChapterOf(writes[0].entries[0]), 12)
  assert.equal(writes[0].entries[0].name, entry.name)
  // 已写区目标章拒
  const written = await movePlannedDebt({ root: '/r', bookId: 'b1', entries: [entry], entryId: entry.id, chapter: 3, writtenUpTo: 4, write: fakeWrite(writes) })
  assert.equal(written.ok, false)
  assert.equal(written.code, 'ALREADY_WRITTEN')
  // 非 planned（已写事件）拒
  const notPlanned = await movePlannedDebt({ root: '/r', bookId: 'b1', entries: [{ ...entry, planned: false }], entryId: entry.id, chapter: 12, writtenUpTo: 0, write: fakeWrite(writes) })
  assert.equal(notPlanned.ok, false)
  assert.equal(notPlanned.code, 'ALREADY_WRITTEN')
  assert.equal(writes.length, 1)
})

test('4 planned 不进负债表口径：图节点 planned 透出，stats 排除', () => {
  const planned = buildPlannedEntry({ bookId: 'b1', name: '计划债', chapter: 9 })
  const real = buildPlannedEntry({ bookId: 'b1', name: '已种债', chapter: 2 })
  real.planned = false; real.provenance.chapters = [2]; real.seededAt = 2
  const graph = buildFactGraph({ entries: [planned, real], session: {}, fronts: [] })
  const hyp = graph.nodes.filter((n) => n.kind === 'hypothesis')
  assert.equal(hyp.length, 2)
  assert.equal(hyp.find((n) => n.label.includes('计划债')).planned, true)
  assert.equal(graph.stats.danglingHypotheses, 1)
})

test('5 设计板模式：CG_MODES 三段、布局 draggable 只给 planned、工具条种债区', () => {
  assert.deepEqual([...CG_MODES], ['swimlane', 'causes', 'design'])
  const entry = buildPlannedEntry({ bookId: 'b1', name: '计划债', chapter: 9 })
  const graph = buildFactGraph({ entries: [eventEntry('bbbbbbbbbbbb', 9, 1), entry], session: {}, fronts: [] })
  const layout = cgBuildLayout({ graph, mode: 'design', windowCenter: 9, writtenUpTo: 4 })
  assert.equal(layout.mode, 'design')
  assert.equal(layout.writtenUpTo, 4)
  const node = layout.nodes.find((n) => n.planned)
  assert.equal(node.draggable, true)
  assert.ok(layout.futureChapters.includes(9))
  const html = cgToolbarHtml({ ...cgFreshCausalState(), mode: 'design', seedChapter: 9 }, layout, {})
  assert.match(html, /data-cg-seed="1"/)
  assert.match(html, /设计板/)
  const nodeHtml = cgNodesHtml(layout, {}, {})
  assert.match(nodeHtml, /draggable="true"/)
  assert.match(nodeHtml, /data-cg-planned="1"/)
})

test('6 知情错位：reader 先于 POV 的条目高亮，正常顺序不高亮', () => {
  const entry = {
    schema: 'fact.data/v3', id: 'aaaaaaaaaaaa', layer: 'worldview', slot: 'rules', name: '井规',
    domain: '井', status: 'adopted', readerCognition: { firstMention: true },
    provenance: { mode: 'author', book: 'b1', book_id: 'b1', chapters: [1], scenes: [] },
    fingerprint: { vec: null, metrics: {} }
  }
  const g1 = buildFactGraph({
    entries: [eventEntry('cccccccccccc', 1, 1), entry],
    session: { log: [{ kind: 'ledger-write', id: 'pov1', book: 'pov', pov: 'protagonist', label: '井规', round: 3, eventId: 'ev1' }] },
    fronts: []
  })
  const l1 = cgBuildLayout({ graph: g1, mode: 'swimlane', windowCenter: 1, writtenUpTo: 1 })
  assert.equal(l1.mismatches.length, 1)
  assert.equal(l1.mismatches[0].label, '井规')
  assert.equal(l1.nodes.find((n) => n.id === 'reader-aaaaaaaaaaaa').readerMismatch, true)
  // POV 先于读者：不错位
  const g2 = buildFactGraph({
    entries: [eventEntry('dddddddddddd', 5, 2), { ...entry, provenance: { ...entry.provenance, chapters: [5] }, readerCognition: { firstMention: true } }],
    session: { log: [{ kind: 'ledger-write', id: 'pov2', book: 'pov', pov: 'x', label: '井规', round: 1, eventId: 'ev2' }] },
    fronts: []
  })
  const l2 = cgBuildLayout({ graph: g2, mode: 'swimlane', windowCenter: 5, writtenUpTo: 5 })
  assert.equal(l2.mismatches.length, 0)
})
