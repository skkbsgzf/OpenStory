/**
 * OS-272 计划中的伏笔（planned hypothesis）：
 *   A1 compose 大纲格列出挂在本章的计划债；
 *   A2 OS-271 伏笔负债表把 planned 排除在「已种未收」之外（图节点＋entries 双保险）。
 *
 * 纪律（OS-169）：compose 走临时 daemon 的真实 GET /api/compose（照 os265Compose.test.mjs）；
 * 负债表用 __setFactGraphProvider 注入图，纯函数直调 runModule（照 os271 测试）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { __setFactGraphProvider, moduleById, runModule } from '../public/analysisModules.mjs'
import { compose, setComposeHandles } from '../src/modules/prose/compose.mjs'
import { createFactFileStore } from '../src/modules/fact/fact/factFileStore.mjs'

// compose 经 fact.store 能力句柄懒建 store（factStoreOf 调 handle.createFactFileStore）。
const storeHandle = { createFactFileStore }

async function writeOutline(root, chapter, body) {
  const part = Math.max(1, Math.ceil(chapter / 100))
  const file = join(root, '正文', '大纲', `part-${String(part).padStart(2, '0')}.md`)
  await mkdir(join(root, '正文', '大纲'), { recursive: true })
  let prior = ''
  try { prior = await readFile(file, 'utf-8') } catch { /* 首节 */ }
  await writeFile(file, `${prior}${prior.endsWith('\n') || !prior ? '' : '\n'}\n## 第${chapter}章\n\n${body}\n`, 'utf-8')
}

async function appendEntries(root, additions) {
  const file = join(root, '故事源', 'shuihu.json')
  const doc = JSON.parse(await readFile(file, 'utf-8'))
  doc.entries.push(...additions)
  await writeFile(file, JSON.stringify(doc, null, 2), 'utf-8')
}

const plannedEntry = (id, overrides = {}) => ({
  schema: 'fact.data/v3', id, layer: 'plot', name: id, hypothesis: true, planned: true, open: true,
  status: 'adopted',
  provenance: { mode: 'author', book: 'shuihu', book_id: 'shuihu', chapters: [5], source: '设计板' },
  fingerprint: { vec: null, metrics: { source: 'fixture' } },
  ...overrides
})

test('OS-272 A1 compose 大纲格显示挂在本章的计划债（三种挂载章锚点），邻章不带', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '第五章大纲。')
    await writeOutline(fx.root, 6, '第六章大纲。')
    await appendEntries(fx.root, [
      plannedEntry('debt-by-chapter', { chapter: 5 }),
      plannedEntry('debt-by-seeded', { seededAt: { chapter: 5 }, provenance: { chapters: [9] } }),
      plannedEntry('debt-by-provenance', { provenance: { chapters: [5] } }),
      // 非 planned 的 hypothesis、以及挂别章的 planned 都不该出现在第 5 章。
      plannedEntry('not-planned', { chapter: 5, planned: false }),
      plannedEntry('debt-chapter-6', { chapter: 6 })
    ])
    setComposeHandles({ store: storeHandle, ask: null })

    const fifth = await compose({ root: fx.root, chapter: 5 })
    assert.equal(fifth.ok, true, JSON.stringify(fifth.error))
    assert.equal(fifth.outline.text, '第五章大纲。', '计划债不得改动 text')
    assert.deepEqual(fifth.outline.plannedDebts.map((debt) => debt.id), [
      'debt-by-chapter', 'debt-by-seeded', 'debt-by-provenance'
    ])
    const seededDebt = fifth.outline.plannedDebts.find((debt) => debt.id === 'debt-by-seeded')
    assert.equal(seededDebt.chapter, 5, 'seededAt.chapter 应当能解析为挂载章')
    assert.deepEqual(seededDebt.seededAt, { chapter: 5 })
    assert.equal(fifth.budget.outline.chars, '第五章大纲。'.length, '三格预算形状不变')

    const sixth = await compose({ root: fx.root, chapter: 6 })
    assert.equal(sixth.ok, true, JSON.stringify(sixth.error))
    assert.deepEqual(sixth.outline.plannedDebts.map((debt) => debt.id), ['debt-chapter-6'])
    assert.ok(!sixth.outline.plannedDebts.some((debt) => debt.id.startsWith('debt-by-')))

    // OS-265 既有不变量（端点回归被外部 manifest 问题挡住时仍在此钉死）：
    // author ⊇ writer、三格预算形状、view 过滤开关。
    const writer = await compose({ root: fx.root, chapter: 5, view: 'writer' })
    const author = await compose({ root: fx.root, chapter: 5, view: 'author' })
    assert.equal(writer.ok, true, JSON.stringify(writer.error))
    assert.equal(author.ok, true, JSON.stringify(author.error))
    const writerPaths = writer.worldbook.entries.map((entry) => entry.path)
    const authorPaths = author.worldbook.entries.map((entry) => entry.path)
    for (const path of writerPaths) assert.ok(authorPaths.includes(path), `author 缺 writer 的 ${path}`)
    assert.equal(writer.worldbook.filtered, true)
    assert.equal(author.worldbook.filtered, false)
    assert.equal(writer.budget.worldbook.count, writer.worldbook.count)
    assert.equal(author.budget.worldbook.maxEntries, 8)
    assert.equal(author.budget.recap.maxChars, 2000)
    assert.equal(author.budget.knowledge.maxQuestions, 2)
    assert.ok(writer.recap.chars <= 2000)
  }, {})
})

test('OS-272 A1 没有计划债时 outline.plannedDebts 是空数组；大纲节缺失仍为 null', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '第五章大纲。')
    setComposeHandles({ store: storeHandle, ask: null })
    const result = await compose({ root: fx.root, chapter: 5 })
    assert.equal(result.ok, true, JSON.stringify(result.error))
    assert.deepEqual(result.outline.plannedDebts, [])
    assert.ok(!result.clipped.includes('outline'))

    const missing = await compose({ root: fx.root, chapter: 7 })
    assert.equal(missing.ok, true, JSON.stringify(missing.error))
    assert.equal(missing.outline, null, '无大纲节时 outline 仍为 null，不被计划债改成对象')
    assert.ok(missing.clipped.includes('outline'))
  }, {})
})

const ledgerGraph = () => ({
  bookId: 'shuihu',
  nodes: [
    { id: 'planned-node', entryId: 'planned-node', kind: 'hypothesis', open: true, planned: true, label: '图上标了 planned', seededAt: { chapter: 5 }, round: 5 },
    { id: 'planned-via-entry', entryId: 'planned-via-entry', kind: 'hypothesis', open: true, label: '图上没透出 planned', seededAt: { chapter: 6 }, round: 6 },
    { id: 'real-open', entryId: 'real-open', kind: 'hypothesis', open: true, label: '真悬念', seededAt: { chapter: 2 }, round: 2 },
    { id: 'last-beat', entryId: 'last-beat', kind: 'event', label: '末拍', round: 9 }
  ]
})

test('OS-272 A2 负债表排除 planned：图节点 direct 命中 + entries 兜底，真 open 仍在', async () => {
  __setFactGraphProvider(ledgerGraph)
  try {
    const result = await runModule('foreshadow-ledger', {
      entries: [
        { id: 'planned-node', name: '图上标了 planned', planned: true },
        { id: 'planned-via-entry', name: '图上没透出 planned', planned: true },
        { id: 'real-open', name: '真悬念' }
      ],
      layout: {}
    })
    assert.equal(result.empty, false)
    assert.deepEqual(result.rows.map((row) => row.id), ['real-open'], 'planned 不得算「已种未收」')
    assert.equal(result.rows[0].danglingRounds, 7)
    const html = moduleById('foreshadow-ledger').render(result)
    assert.match(html, /data-ss-entry="real-open"/u)
    assert.ok(!html.includes('planned-node'))
    assert.ok(!html.includes('planned-via-entry'))
  } finally {
    __setFactGraphProvider(null)
  }
})

test('OS-272 A2 负债表空态：只有 planned 的 open hypothesis 时账本干净', async () => {
  __setFactGraphProvider(() => ({
    nodes: [
      { id: 'only-planned', entryId: 'only-planned', kind: 'hypothesis', open: true, planned: true, label: '计划债', seededAt: 3 }
    ]
  }))
  try {
    const result = await runModule('foreshadow-ledger', { entries: [], layout: {} })
    assert.equal(result.empty, true)
    assert.deepEqual(result.rows, [])
    assert.match(moduleById('foreshadow-ledger').render(result), /没有 open 的悬念/u)
  } finally {
    __setFactGraphProvider(null)
  }
})
