/**
 * OS-267 事实增量回写——纯函数与写路径单测。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildIncrementEntries, enrichCandidates, hashOf, reconcileIncrement,
  INCREMENT_EXTRACT_SYSTEM_PROMPT
} from '../src/modules/fact/fact/increment.mjs'
import { validateFactEntry } from '../src/modules/fact/fact/domain/schema.js'
import { resolveHypothesisEntry } from '../src/modules/fact/fact/domain/hypothesis.js'
import { stableEntryId } from '../src/modules/fact/fact/domain/stableId.js'

const domain = '测试书'

function hypothesis(name = '妖魔将现世', overrides = {}) {
  return {
    schema: 'fact.data/v3',
    id: stableEntryId({ layer: 'plot', domain, name }),
    layer: 'plot', name, domain, status: 'adopted',
    hypothesis: true, open: true, seededAt: 1,
    provenance: { mode: 'author', book: domain, chapters: [1], scenes: [], extractor: 'test@1' },
    fingerprint: { vec: null, metrics: {} },
    ...overrides
  }
}

test('OS-267 ① 抽取条目过 schema；function/causes/seededAt/readerCognition 落账', () => {
  const { entries } = buildIncrementEntries({
    domain, chapter: 3,
    extraction: {
      entities: [{ name: '龙虎山', slot: 'locations', definition: '道教名山', readerCognition: { firstMention: true } }],
      characters: [{ name: '洪信', readerCognition: { supplementNeeded: false } }],
      events: [{ name: '误开伏魔殿', function: '揭示', causes: ['真人劝阻被拒'], readerCognition: { firstMention: true } }],
      hypotheses: [{ name: '一百单八将散作金光' }]
    }
  })
  assert.equal(entries.length, 4)
  for (const entry of entries) {
    const valid = validateFactEntry(entry)
    assert.equal(valid.ok, true, `${entry.name}: ${JSON.stringify(valid.errors)}`)
  }
  const event = entries.find((entry) => entry.name === '误开伏魔殿')
  assert.equal(event.function, '揭示')
  assert.deepEqual(event.causes, ['真人劝阻被拒'])
  assert.equal(event.seededAt, undefined)
  const hyp = entries.find((entry) => entry.name === '一百单八将散作金光')
  assert.equal(hyp.hypothesis, true)
  assert.equal(hyp.open, true)
  assert.equal(hyp.seededAt, 3)
  assert.match(INCREMENT_EXTRACT_SYSTEM_PROMPT, /JSON/)
})

test('OS-267 ② 幂等：同章同抽取二次不产重复；别名重复也挡', () => {
  const extraction = { entities: [{ name: '白虎堂', slot: 'locations' }], events: [{ name: '误入白虎堂' }] }
  const first = buildIncrementEntries({ domain, chapter: 7, extraction })
  const second = buildIncrementEntries({ domain, chapter: 7, extraction, existing: first.entries })
  assert.equal(second.entries.length, 0)
  assert.equal(first.sourceHash, hashOf(JSON.stringify({ extraction, chapter: 7, domain })))
  const aliased = buildIncrementEntries({
    domain, chapter: 7, extraction: { entities: [{ name: '白虎节堂', aliases: ['白虎堂'] }] },
    existing: first.entries
  })
  assert.ok(aliased.entries.every((entry) => entry.name !== '白虎堂'))
})

test('OS-267 ③ 了结只走唯一收束函数：保留首次 resolvedAt、open:false', () => {
  const existing = [hypothesis()]
  const { entries } = buildIncrementEntries({
    domain, chapter: 4, existing,
    extraction: { resolved: [{ name: '妖魔将现世', at: 4 }] }
  })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].open, false)
  assert.deepEqual(entries[0].resolvedAt, 4)
  const again = resolveHypothesisEntry(entries[0], 9)
  assert.deepEqual(again.resolvedAt, 4)
})

test('OS-267 ④ enrich 旁证进卡：foreshadow→hypothesis，open/已了结带 seededAt/resolvedAt', () => {
  const wiki = {
    foreshadows: [
      { chapter: 2, text: '洪太尉误走妖魔', target: '一百单八将', status: 'open' },
      { chapter: 5, text: '晁盖梦中群星', target: '聚义', status: 'closed', byChapter: 6 }
    ],
    causalGraph: { threads: [] }
  }
  const candidates = enrichCandidates({ wiki, domain, chapter: 6 })
  assert.equal(candidates.length, 2)
  assert.equal(candidates[0].seededAt, 2)
  assert.equal(candidates[0].open, true)
  assert.equal(candidates[1].seededAt, 5)
  assert.equal(candidates[1].resolvedAt, 6)
  for (const entry of candidates) assert.equal(validateFactEntry(entry).ok, true, JSON.stringify(validateFactEntry(entry).errors))
})

test('OS-267 ⑤ 对账确定性：三类疑似只提示不改数据', () => {
  const warnings = reconcileIncrement({
    existing: [hypothesis('晁盖之死')],
    revealed: ['宋江招安'],
    resolved: [{ name: '晁盖之死' }, { name: '武松打虎' }],
    edges: [{ refs: ['未知人物'] }]
  })
  assert.deepEqual(warnings.map((item) => item.kind), ['pov-leak', 'resolve-open', 'resolve-missing', 'unknown-ref'])
  assert.ok(warnings.every((item) => typeof item.message === 'string'))
})

test('OS-267 ⑥ 采纳写三件套：writeFactFile＋.history 备份＋recordChange 日志', async () => {
  const { writeFactIncrement } = await import('../src/modules/fact/fact/incrementWrite.mjs')
  const base = await mkdtemp(join(tmpdir(), 'os267-write-'))
  try {
    const { entries } = buildIncrementEntries({ domain, chapter: 2, extraction: { events: [{ name: '妖魔出世', function: '揭示', causes: ['误开伏魔殿'] }] } })
    const first = await writeFactIncrement({ root: base, bookId: 'b1', entries, operationId: 'os267-first' })
    assert.equal(first.ok, true, first.message)
    assert.equal(first.backup, '')
    const file = join(base, '故事源', 'b1.json')
    const saved = JSON.parse(await readFile(file, 'utf-8'))
    assert.equal(saved.entries.find((entry) => entry.name === '妖魔出世').function, '揭示')
    const again = await writeFactIncrement({ root: base, bookId: 'b1', entries, operationId: 'os267-first' })
    assert.equal(again.duplicate, true)

    const next = buildIncrementEntries({ domain, chapter: 3, extraction: { events: [{ name: '洪信返京' }] }, existing: saved.entries })
    const second = await writeFactIncrement({ root: base, bookId: 'b1', entries: [...saved.entries, ...next.entries], operationId: 'os267-second', expectedRevision: saved.revision })
    assert.equal(second.ok, true, second.message)
    assert.match(second.backup, /^故事源\/\.history\/b1\.json\.bak-/u)
    const backupRaw = await readFile(join(base, second.backup), 'utf-8')
    assert.deepEqual(JSON.parse(backupRaw), saved)
    const logs = await readFile(join(base, '.openstory', 'log', '故事源', `${new Date().toISOString().slice(0, 7)}.jsonl`), 'utf-8')
    assert.match(logs, /os267-second/u)
    assert.match(logs, new RegExp(second.backup.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-267 ⑦ 端点级：preview 建卡 → cards 列出 → adopt 写三件套；快照改过后拒写', async () => {
  const { withTempDaemon } = await import('./helpers/tempDaemon.mjs')
  const { launchCdpBrowser } = await import('../tools/verify/cdp-browser.mjs')
  const runOnce = () => withTempDaemon(async (fx) => {
    const browser = await launchCdpBrowser({ viewport: { width: 900, height: 700 } })
    try {
      await browser.goto(`${fx.origin}/`)
      await browser.wait('#tabs .tab[data-view]', 15000)
      // 骨架出现 ≠ 库状态就绪：state.current 由异步加载填。CI 上慢一拍就会在 evaluate 里
      // 读到 undefined.path（表现为 TypeError，看起来像端点挂了）。先等它落定。
      await browser.evaluate(`new Promise((resolve, reject) => {
        const started = Date.now()
        const tick = () => {
          if (typeof state !== 'undefined' && state?.current?.path) return resolve(true)
          if (Date.now() - started > 10000) return reject(new Error('state.current.path 未就绪（库未加载）'))
          setTimeout(tick, 50)
        }
        tick()
      })`, { timeoutMs: 15000 })
      const out = await browser.evaluate(`(async () => {
        const root = state.current.path
        const preview = await api('/api/fact/increment/preview', { method: 'POST', body: JSON.stringify({ root, bookId: 'shuihu', file: '正文/001-第一回 张天师祈禳瘟疫.md', chapter: 1, extraction: { events: [{ name: '洪信上山', function: '推进', causes: ['瘟疫'] }] } }) })
        if (!preview.ok || !preview.card) return { stage: 'preview', preview }
        const cards = await api('/api/fact/increment/cards?root=' + encodeURIComponent(root))
        if (!cards.ok || !cards.cards.length) return { stage: 'cards', cards }
        const adopted = await api('/api/fact/increment/adopt', { method: 'POST', body: JSON.stringify({ root, cardId: preview.card.id, action: 'adopt' }) })
        return { stage: 'adopt', preview, cards: cards.cards.length, adopted }
      })()`)
      assert.equal(out.stage, 'adopt', JSON.stringify(out))
      assert.equal(out.cards >= 1, true)
      assert.equal(out.adopted.ok, true, JSON.stringify(out.adopted))
      assert.match(out.adopted.backup || '', /\.history\//u)
      const entries = await browser.evaluate(`api('/api/fact/entries?root=' + encodeURIComponent(state.current.path) + '&bookId=shuihu&limit=500').then((p)=>p.entries.filter((e)=>e.name==='洪信上山').length)`)
      assert.equal(entries, 1)
    } finally { await browser.close() }
  }, {})
  // 真因（2026-12-08 用 CI 日志定死）：不是端口也不是首屏竞态，是 Chrome 退出前还在往
  // profile 的 Default/ 里补写文件，`rm` 撞上 ENOTEMPTY——报错原文是
  // `ENOTEMPTY: directory not empty, rmdir '/tmp/openstory-cdp-xxxx/Default'`。
  // 已改在拆除侧（tools/verify/cdp-browser.mjs 给 rm 加 maxRetries/retryDelay）。
  // 这里保留一次重试只作最后网：真回归会两次都红，且重试成功会打日志——**重试救回来的
  // 一次也要当问题查，不能当绿**。
  try {
    await runOnce()
  } catch (error) {
    console.error('[OS-267 ⑦] 首次尝试失败，重试一次：', error?.message || error)
    await runOnce()
  }
})

test('OS-267 ⑧ MCP：74 工具、openstory_fact_write 两步语义（preview 只读/adopt 条件写）', async () => {
  const { MCP_TOOL_NAMES } = await import('../src/host/mcp.mjs')
  assert.equal(MCP_TOOL_NAMES.length, 74)
  assert.ok(MCP_TOOL_NAMES.includes('openstory_fact_write'))
  const tool = MCP_TOOL_NAMES.includes('openstory_fact_write')
  assert.equal(tool, true)
  // 语义注册表：只在 phase=adopt 时升级为写；schema 无一步直写参数。
  const { validateSemanticsRegistry, MCP_TOOL_SEMANTICS, TOOL_CONFIRM_LEVELS } = await import('../src/protocol/mcpToolSemantics.mjs')
  const semantics = MCP_TOOL_SEMANTICS.openstory_fact_write
  assert.equal(semantics.mutatesWhen.parameter, 'phase')
  assert.equal(semantics.mutatesWhen.equals, 'adopt')
  assert.equal(semantics.mutatesWhen.requiredConfirm, 'create')
  const check = validateSemanticsRegistry(MCP_TOOL_NAMES)
  assert.equal(check.ok, true, JSON.stringify(check.errors))
  assert.equal(TOOL_CONFIRM_LEVELS.includes('create'), true)
})
