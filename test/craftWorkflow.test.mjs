/** ADR 0004：创作 workflow 内核（craft.workflow@1）——死线只计分、不拦路。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { craftCapability } from '../src/modules/craft/index.mjs'
import { KERNEL_CAPABILITIES } from '../src/protocol/capabilityImplementations.mjs'

const C = craftCapability['craft.workflow']

test('craft：能力已登记进静态入口，阶段表十三段（v4 十段＋OS-303 三道内容闸）', () => {
  assert.equal(typeof C.scoreStage, 'function')
  assert.equal(KERNEL_CAPABILITIES.craftWorkflow, C)
  assert.equal(C.stageIds().length, 13)
  assert.deepEqual([...C.stageIds()], ['S0', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S5', 'S5.4', 'S5.5', 'S5.6', 'S6'])
  // 能力解析只搬 function 成员：常量必须以取值函数转出，否则运行时静默丢失（2026-12-14 真跑抓到）。
  assert.equal(typeof C.stages, 'function')
  assert.equal(typeof C.defaultThresholds, 'function')
  assert.equal(typeof C.workflowVersion, 'function')
})

test('craft：阈值可合并可夹紧，作者口径与语料口径都不写死', () => {
  const t = C.normalizeThresholds({ wordsMin: 3000, wordsMax: 1000, formWeight: 2, maxAttempts: 99 })
  assert.equal(t.wordsMin, 3000)
  assert.equal(t.wordsMax, 3000, '上界低于下界时对齐下界')
  assert.equal(t.formWeight, 1, '权重夹到 [0,1]')
  assert.equal(t.maxAttempts, 5)
  assert.equal(t.detailMin, 8, '未覆盖的键保留默认')
})

test('craft：总分＝0.9*craft+0.1*form（死线只占 10%）', () => {
  assert.equal(C.totalScore(0, 100), 90)
  assert.equal(C.totalScore(100, 100), 100)
  assert.equal(C.totalScore(0, 80), 72)
  assert.equal(C.totalScore(50, 50, 0.1), 50)
})

test('craft：S5 死线不可达也不报错，只标 degraded（ADR 0004 核心）', () => {
  const text = '一、\n\n他把钥匙放在桌上。\n\n二、\n\n她走了。'
  const out = C.scoreStage('S5', { text }, { wordsMin: 50000, wordsMax: 60000 })
  assert.equal(out.degraded, true, '字数远不达标 → degraded')
  assert.ok(out.form < 60)
  assert.ok(out.notes.some((n) => n.includes('字数')), out.notes.join('｜'))
  // 关键：没有任何「失败」字段，状态由编排层决定，内核只给分
  assert.equal(out.status, undefined)
})

test('craft：形式分满时 degraded=false；craft 与 form 分开算', () => {
  const text = '一、\n\n' + '他把钥匙放在桌上。'.repeat(40)
  const out = C.scoreStage('S5', { text, check: { content: { coverage: 1 }, style: [{ ok: true }] } }, { wordsMin: 100, wordsMax: 100000, sectionsMin: 1, sectionsMax: 3 })
  assert.equal(out.degraded, false)
  assert.ok(out.form > 0 && out.craft > 0)
})

test('craft：S3 缺 selfLie／hisLogic 时 notes 点名，但不抛错', () => {
  const out = C.scoreStage('S3', { cast: [{ name: '甲' }], antagonist: {} })
  assert.ok(out.notes.includes('主角没有 selfLie'))
  assert.ok(out.notes.includes('对手没有站得住的逻辑'))
  assert.equal(out.degraded, true)
})

test('craft：stale 由产物 hash 判定，空 hash 视为 stale', () => {
  assert.equal(C.isStale({ hash: 'a' }, 'a'), false)
  assert.equal(C.isStale({ hash: 'a' }, 'b'), true)
  assert.equal(C.isStale({}, 'x'), true)
  assert.equal(C.isStale(null, 'x'), true)
})

test('craft：nextStage 跳过已通过且未过期的段', () => {
  const record = { stages: [{ id: 'S0', status: 'passed', artifacts: [{ ref: 'brief', hash: 'h1' }] }] }
  assert.equal(C.nextStage(record, { brief: 'h1' }), 'S1')
  assert.equal(C.nextStage(record, { brief: 'h2' }), 'S0', '产物变了 → 回到该段')
  assert.equal(C.nextStage({ stages: [] }, {}), 'S0')
})

test('craft：预算只有 token/超时两种硬停', () => {
  assert.equal(C.budgetExceeded({ usedTokens: 10, thresholds: { tokenBudget: 5 } }), 'tokenBudget')
  assert.equal(C.budgetExceeded({ startedAt: Date.now() - 10000, now: Date.now(), thresholds: { deadlineMs: 1000 } }), 'deadline')
  assert.equal(C.budgetExceeded({ usedTokens: 0, startedAt: Date.now(), now: Date.now() }), '')
})

test('craft：textMetrics 与 pipeline 同口径（段/对话段/小节/省略号）', () => {
  const m = C.textMetrics('1、\n\n“你拿着。”他说。\n\n她走了……\n\n2、\n\n天亮了。')
  assert.equal(m.sections, 2)
  assert.equal(m.dialogueParas, 1)
  assert.equal(m.dialogueRatio, 0.333)
  assert.equal(m.ellipsisPer1000 > 0, true)
})
