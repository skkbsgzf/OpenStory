/**
 * OS-267 返工专项：factIncrementAdopt 端到端多书库回归。
 * 用真实 handler + 真实 fact.store + 真实 writeFactIncrement（不经 daemon 路由，
 * 但 handler 的授权/取数/合并/落盘全走生产实现），钉死「采纳 A 书卡片不污染 B 书真源」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { factIncrementAdopt } from '../src/api/handlers/factIncrement.mjs'
import { namingEntry, LOG_MODULES } from '../src/protocol/naming.mjs'
import { assertFactHygiene, assertRevisionMonotonic } from './helpers/factHygiene.mjs'
const FACT_DIR = namingEntry('storysource').dir

const stable = (name) => {
  // 稳定 id 复算（与 stableEntryId 同口径）；这里用现成函数避免重复算法。
  return import('../src/modules/fact/fact/domain/stableId.js').then((m) => m.stableEntryId({ layer: 'plot', domain: '多书测试', name }))
}

function makeRes() {
  return {
    statusCode: 0, body: null, headers: {},
    writeHead(code) { this.statusCode = code },
    end(body) { this.body = typeof body === 'string' ? JSON.parse(body) : body }
  }
}

test('OS-267 返工：adopt 只把选中条目并入 card.bookId，不复制他书条目、不写读投影', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os267-adopt-crossbook-'))
  try {
    const aName = '甲书条目', bName = '乙书条目'
    const [aId, bId] = await Promise.all([stable(aName), stable(bName)])
    const mk = (name, id, book) => ({
      schema: 'fact.data/v3', id, layer: 'plot', name, domain: '多书测试', status: 'adopted',
      definition: `${name}（夹具）`,
      provenance: { mode: 'author', book, book_id: book, chapters: [], scenes: [], extractor: 'crossbook@1' },
      fingerprint: { vec: null, metrics: {} }
    })
    const aEntry = mk(aName, aId, 'bookA')
    const bEntry = mk(bName, bId, 'bookB')
    await mkdir(join(base, FACT_DIR), { recursive: true })
    await mkdir(join(base, FACT_DIR, '.history'), { recursive: true })
    await writeFile(join(base, FACT_DIR, 'bookA.json'), JSON.stringify({ schema: 'fact.data/v3', book: { id: 'bookA', title: '甲书' }, revision: 1, entries: [aEntry] }))
    await writeFile(join(base, FACT_DIR, 'bookB.json'), JSON.stringify({ schema: 'fact.data/v3', book: { id: 'bookB', title: '乙书' }, revision: 1, entries: [bEntry] }))

    // 造一张 bookA 的采纳卡：snapshot 必须匹配当前 bookA 文件。
    const { fileSnapshot } = await import('../src/modules/agentbar/agentStore.mjs')
    const { newCardId } = await import('../src/modules/agentbar/agentStore.mjs')
    const cardId = newCardId()
    const draftDir = join(base, `.openstory/drafts/${LOG_MODULES.storysource}`)
    await mkdir(draftDir, { recursive: true })
    const newName = '甲书新条目'
    const newEntry = mk(newName, await stable(newName), 'bookA')
    const card = {
      id: cardId, bookId: 'bookA', file: `${FACT_DIR}/bookA.json`, state: 'open',
      snapshot: fileSnapshot(join(base, FACT_DIR, 'bookA.json')),
      entries: [newEntry]
    }
    await writeFile(join(draftDir, `${cardId}.json`), JSON.stringify(card))

    const res = makeRes()
    await factIncrementAdopt({
      res,
      request: { root: base, cardId, action: 'adopt' },
      context: { env: { LOCALAPPDATA: join(base, 'localappdata') } },
      allowlist: { allows: () => true, resolve: () => base }
    })
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    const aSaved = JSON.parse(await readFile(join(base, FACT_DIR, 'bookA.json'), 'utf-8'))
    const bSaved = JSON.parse(await readFile(join(base, FACT_DIR, 'bookB.json'), 'utf-8'))
    const names = aSaved.entries.map((entry) => entry.name)
    assert.ok(names.includes(aName))
    assert.ok(names.includes(newName))
    assert.equal(names.includes(bName), false, '乙书条目不得混进甲书真源')
    assert.equal(bSaved.entries.length, 1, '乙书真源不被改')
    for (const key of ['bookId', 'bookName', 'sourceFile', 'revision']) {
      assert.equal(key in aSaved.entries[0], false, `读投影 ${key} 不得写进真源`)
    }
    // OS-278 探针：写通道收尾统一过真源卫生断言（类别级不变量，不预测具体 bug）。
    assertFactHygiene(aSaved.entries, { bookId: 'bookA', label: 'OS-267 adopt 后甲书' })
    assertFactHygiene(bSaved.entries, { bookId: 'bookB', label: 'OS-267 adopt 后乙书' })
    assertRevisionMonotonic(1, aSaved.revision, 'OS-267 adopt revision')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
