/**
 * OS-279：伏笔负债 → 收利息 → 推演收债（回收侧闭环）。
 *
 * 纪律（OS-169）：纯函数夹具直接喂条目/图对象，不经 daemon；端到端用例用临时库＋临时目录，
 * 不连 8807、不碰作者真库。
 *
 * 本单要证的四件事：
 *   ① 只有压力没有回收是**可读出来的**（负债表把悬龄算成账，超期/超两倍阈值分档）；
 *   ② 债会自己长成能点的选项（候选层「揭示」，目标 id 是真账本里的 id）；
 *   ③ 没有前线时旧账会自己开线收利息（时钟按悬龄起，不是 0）；
 *   ④ 收了债，账与线一起结清（唯一收束函数 + 结线，不另写收束逻辑）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  foreshadowDebtLedger,
  debtDueNow,
  authorizeDebtFronts,
  debtAgeOf,
  resolveFront,
  DEBT_LEDGER_VERSION,
  DEBT_INTERVAL_FLOOR
} from '../src/modules/deduce/engine/fronts.mjs'
import { debtCandidates, debtCollectText, DEBT_COLLECT_RATIO } from '../src/modules/deduce/engine/candidates.mjs'
import { settleChoice } from '../src/modules/deduce/engine/settle.mjs'
import { createSessionState } from '../src/modules/deduce/engine/sessionState.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'

/* OS-195b：直调引擎端子不经 activate，显式注入同一份 fact 能力面句柄（无登记表兜底）。 */
setFactHandles({
  store: factCapability['fact.store'],
  pack: factCapability['fact.pack'],
  domain: factCapability['fact.domain']
})

const FACT_SCHEMA = 'fact.data/v3'

function openHypothesis(id, seededAt, extra = {}) {
  return {
    schema: FACT_SCHEMA,
    layer: 'plot', id, name: id, definition: `${id} 这件事还没交代`,
    hypothesis: true, open: true, seededAt,
    provenance: { mode: 'author', book: 'deduce', runId: 'run-a', pov: '林砚', source: '法定', chapters: [] },
    ...extra
  }
}

function stateWithFronts(fronts = []) {
  const state = createSessionState({ runId: 'run-a', pov: '林砚', worldHash: 'abcdef0123' })
  state.round = 12
  state.fronts = fronts
  return state
}

/* ---------- ① 账本：悬龄算成账，分档读得出来 ---------- */

test('① 负债表：open 才入账（planned / 已收 / 坏形状都不算），超期与超两倍阈值分档', () => {
  const entries = [
    openHypothesis('债-旧', 1),          // 悬 29 拍：超期且超两倍阈值
    openHypothesis('债-中', 8),          // 悬 22 拍：超期
    openHypothesis('债-新', 20),         // 悬 9 拍：未超期
    openHypothesis('债-计划', 1, { planned: true }),
    openHypothesis('债-已收', 1, { open: false, resolvedAt: 6 }),
    { layer: 'plot', id: '不是伏笔', name: '不是伏笔', definition: '普通事件' },
    null
  ]
  const ledger = foreshadowDebtLedger(entries, { round: 30 })
  assert.equal(ledger.version, DEBT_LEDGER_VERSION)
  assert.equal(ledger.count, 3, '只数 open 且非 planned 的伏笔')
  assert.equal(ledger.overdue, 2)
  assert.equal(ledger.interest, 2, '悬龄超两倍阈值＝该提醒作者「读者以为你忘了」')
  assert.equal(ledger.oldest, 29)
  // 排序：超期在前、越老越前
  assert.deepEqual(ledger.items.map((item) => item.id), ['债-旧', '债-中', '债-新'])
  // 「超两倍阈值」指悬龄 > 20（阈值 10 的两倍）：旧账 29 拍、中账 22 拍都过了线
  const oldest = ledger.items[0]
  assert.equal(oldest.metric, 'round', '有拍号按拍计')
  assert.equal(oldest.age, 29)
  assert.equal(oldest.limit, 10)
  assert.equal(oldest.overdue, true)
  assert.equal(oldest.interest, true)
  assert.equal(ledger.items[1].interest, true)
  assert.equal(oldest.runId, 'run-a')
  assert.equal(ledger.items[2].overdue, false)
})

test('① 悬龄锚点：拍优先、章次之、都没有＝null（不猜章号也不猜拍号）', () => {
  assert.deepEqual(debtAgeOf({ seededAt: 3 }, { round: 10 }), { metric: 'round', age: 7, sinceRound: 3 })
  assert.deepEqual(debtAgeOf({ seededAt: { round: 4 } }, { round: 10 }), { metric: 'round', age: 6, sinceRound: 4 })
  assert.deepEqual(debtAgeOf({ seededAt: { chapter: 2 } }, { round: 10, chapter: 6 }), { metric: 'chapter', age: 4, sinceChapter: 2 })
  assert.equal(debtAgeOf({ seededAt: null }, { round: 10 }), null)
  const ledger = foreshadowDebtLedger([openHypothesis('无锚', undefined)], { round: 10 })
  assert.equal(ledger.items[0].age, null, '没有锚点的伏笔照列但不判超期')
  assert.equal(ledger.items[0].overdue, false)
})

test('① 章口径阈值独立：章锚点用 maxChapters（默认 3），不拿拍阈值量章', () => {
  const entries = [openHypothesis('章债', { chapter: 1 })]
  const ledger = foreshadowDebtLedger(entries, { round: 40, chapter: 5 })
  const item = ledger.items[0]
  assert.equal(item.metric, 'chapter')
  assert.equal(item.age, 4)
  assert.equal(item.limit, 3, '章口径阈值是 3，不是 10')
  assert.equal(item.overdue, true)
})

/* ---------- ② 候选长成选项 ---------- */

test('② 催收候选：只产出「揭示」，目标 id 必须是账本里真实存在的债', () => {
  const ledger = {
    items: [
      { id: '债-旧', name: '债-旧', age: 29, metric: 'round', limit: 10, overdue: true },
      { id: '债-中', name: '债-中', age: 12, metric: 'round', limit: 10, overdue: true }
    ],
    due: [{ id: '债-旧', name: '债-旧', age: 29, metric: 'round', limit: 10 }, { id: '幽灵债', name: '幽灵债', age: 30, metric: 'round', limit: 10 }]
  }
  const out = debtCandidates(ledger, { limit: 2 })
  assert.equal(out.length, 1, '账本里没有的 id 不物化')
  assert.equal(out[0].source, '负债')
  assert.equal(out[0].function, '揭示', '回收侧只有揭示（不种新债）')
  assert.deepEqual(out[0].reveals, ['债-旧'], '揭示目标落的是账本 id')
  assert.match(out[0].text, /29 拍/, '文本带悬龄——作者一眼看出这是在收旧账')
  assert.match(debtCollectText({ name: '某债' }), /该有个说法/, '无锚点时给保守文案')
  assert.ok(DEBT_COLLECT_RATIO > 0 && DEBT_COLLECT_RATIO < 0.5, '稳态上限不过半，收债不许挤掉推进')
})

test('② 催收节奏：超期第一拍就催；拖到两倍以上降档，拖再久也不会「永不催」', () => {
  const dueOf = (age) => debtDueNow(
    { items: [{ id: 'h', name: 'h', age, metric: 'round', limit: 10, overdue: age > 10 }], due: [] },
    { round: 1 }
  ).length
  assert.equal(dueOf(10), 0, '刚好到阈值不催（阈值是「开始算催」的线）')
  assert.equal(dueOf(11), 1, '超期第一拍就催')
  assert.equal(dueOf(15), 1)
  assert.equal(dueOf(20), 1, '第 1 格内每拍都催')
  assert.ok(DEBT_INTERVAL_FLOOR >= 1)
  // 拖到两倍以上仍在催，只是密度降档——绝不因为「间隔算错」而永远不催
  const long = []
  for (let age = 21; age <= 60; age += 1) long.push(dueOf(age))
  assert.ok(long.filter((n) => n === 1).length >= 4, '长期拖欠仍会被反复勾出来')
})

/* ---------- ③ 收利息：没有前线时旧账自己开线 ---------- */

test('③ 收利息补线：前线满了不造线；空了按悬龄起时钟；不重复给同一笔债开线', () => {
  const due = [{ id: '债-旧', name: '债-旧', age: 25, metric: 'round', limit: 10 }, { id: '债-中', name: '债-中', age: 12, metric: 'round', limit: 10 }]
  const busy = [{ id: 'front-a', name: '在跑的线', status: 'active', clocks: { impending: { value: 1, max: 6 } } }]
  assert.deepEqual(authorizeDebtFronts(busy, due, { round: 30 }), [], '压力已经够了，不再加线')

  const fronts = []
  const created = authorizeDebtFronts(fronts, due, { round: 30 })
  assert.equal(created.length, 2)
  const oldest = created.find((item) => item.fromHypothesis === '债-旧')
  assert.equal(oldest.clocks.impending.value, 6, '悬 25 拍 → 时钟不从 0 起（旧账不是刚出现）')
  assert.equal(oldest.trace.at(-1).source, 'debt', '推进源可复算：debt')
  assert.equal(oldest.debt.age, 25)
  assert.equal(created[1].clocks.impending.value, 6, '悬 12 拍 → 起 11，被上限 6 截住')

  const again = authorizeDebtFronts(fronts, due, { round: 31 })
  assert.deepEqual(again, [], '同一笔债不重复开线（账本与线一一对应）')
})

/* ---------- ④ 收债结清：唯一收束函数 + 结线 ---------- */

test('④ 揭示类采纳收债：hypothesis 收束走唯一收束函数，结线后不再计时', () => {
  const debt = openHypothesis('债-旧', 1)
  const state = stateWithFronts([])
  const [front] = authorizeDebtFronts(state.fronts, [{ id: '债-旧', name: '债-旧', age: 25, metric: 'round', limit: 10 }], { round: state.round })
  const candidate = {
    id: 'debt-债-旧', source: '负债', text: debtCollectText({ name: '债-旧', age: 25, metric: 'round' }),
    function: '揭示', reveals: ['债-旧'], proposed: false
  }
  const settled = settleChoice({ state, domain: 'deduce', candidate, entries: [debt] })
  assert.equal(settled.resolvedHypotheses.length, 1, '收债走的是唯一收束函数')
  assert.equal(settled.resolvedHypotheses[0].open, false)
  assert.equal(settled.resolvedHypotheses[0].resolvedAt, state.round)

  const closed = resolveFront(state.fronts, front.id, { round: state.round, note: '伏笔已收，负债结清' })
  assert.equal(closed.ok, true)
  assert.equal(closed.front.status, 'resolved')
  const after = foreshadowDebtLedger([settled.resolvedHypotheses[0]], { round: state.round })
  assert.equal(after.count, 0, '收掉的债不再入账')
})

test('④ 未挂靠的「揭示」被结算拒收（不静默造坏账）', () => {
  const state = stateWithFronts([])
  const candidate = { id: 'x', source: '负债', text: '揭破不存在的东西', function: '揭示', reveals: ['查无此债'] }
  assert.throws(() => settleChoice({ state, domain: 'deduce', candidate, entries: [] }), (error) => error.code === 'INVALID_ENTRY')
  assert.equal(state.log.filter((item) => item.kind === 'settle').length, 0, '拒收＝什么都不写')
})
