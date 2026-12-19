/**
 * OS-303：三道内容闸（插叙配对／计划兑现／爽点兑现）。
 *
 * 这三道闸与 v4gates 那两道的分工：v4gates 判「写得好不好读」，这三道判「情节有没有兑现」。
 * 作者的原始口径是「需要一点插叙，把大头铺垫在主角小时候」「理智隐忍，实际一直在筹划」
 * 「高潮把准备工作一起甩出来，对方气急败坏时美美遁走」——三条都是**结构事实**，
 * 所以能写成纯函数，不必问模型（让模型自评「我埋的线回收了」，它永远说回收了）。
 *
 * 这里守四件事：正例通过、反例点名、零样本不许自相矛盾、白名单与实现同源。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { flashbackPairs, planLanding, payoffLanded, PLOT_JUDGMENT } from '../src/modules/craft/plotGates.mjs'
import { GATES, GATE_NOTES, validateWorkflowDefinition } from '../src/protocol/workflowSpec.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const craft = craftCapability['craft.workflow']

const BEAT = (i, extra = {}) => ({ i, function: '第' + i + '拍', prop: '物证' + i, ...extra })

/** 旧账 → 回击的成对序列：第 2 拍旧账，第 5 拍回击。 */
function pairedBeats() {
  return [
    BEAT(1, { cost: { level: 2, event: '退租' } }),
    BEAT(2, { flashback: { debt: '三舅借走的装修款', amount: '八万六', prop: '一张手写借条' } }),
    BEAT(3),
    BEAT(4),
    BEAT(5, { payoff: { kind: '在群里贴借条', loss: '三舅在亲戚面前失了面子', exit: '她一句不解释就退了群' } }),
    BEAT(6)
  ]
}

// ── S4.6 插叙配对 ────────────────────────────────────────────────────────────

test('plotGates S4.6：每条旧账都有金额与物证、且之后有回击 → 通过并给出配对', () => {
  const report = flashbackPairs({ beats: pairedBeats() })
  assert.equal(report.ok, true, JSON.stringify(report.issues))
  assert.deepEqual(report.issues, [])
  assert.deepEqual(report.measured, { flashbacks: 1, payoffs: 1, paired: 1, unpaired: [] })
  assert.deepEqual(report.pairs, [{ flashback: 2, payoff: 5, debt: '三舅借走的装修款', ok: true }])
  assert.equal(report.judgment, PLOT_JUDGMENT, '判定性质必须随报告带回去')
})

test('plotGates S4.6：回击排在旧账之前 → 判「白铺垫」（顺序反了，先回击后补叙等于插播）', () => {
  const beats = [
    BEAT(1, { payoff: { kind: '当众念账本', loss: '表弟被追问择校费来源', exit: '她提前叫好了车' } }),
    BEAT(2, { flashback: { debt: '表弟上学交的择校费', amount: '五万', prop: '学校收据' } })
  ]
  const report = flashbackPairs({ beats })
  assert.equal(report.ok, false)
  assert.deepEqual(report.measured.unpaired, [2])
  assert.ok(report.issues.some((line) => line.includes('第 2 拍') && line.includes('没有任何回击')))
  assert.equal(report.pairs[0].payoff, null)
})

test('plotGates S4.6：旧账缺金额／缺物证逐条点名，不是一句「不通过」了事', () => {
  const beats = [
    BEAT(1),
    BEAT(2, { flashback: { debt: '妈住院的陪护费' } }),
    BEAT(3, { payoff: { kind: '把押金单拍在桌上', loss: '二姨不敢再提', exit: '她端着茶坐在门口' } })
  ]
  const report = flashbackPairs({ beats })
  assert.equal(report.ok, false)
  assert.ok(report.issues.some((line) => line.includes('没写金额或数量')))
  assert.ok(report.issues.some((line) => line.includes('没写物证')))
})

test('plotGates S4.6：零插叙也要进 issues（只写 failures 会出现「不通过但 100 分」）', () => {
  const report = flashbackPairs({ beats: [BEAT(1), BEAT(2)] })
  assert.equal(report.ok, false)
  assert.equal(report.measured.flashbacks, 0)
  assert.ok(report.issues.length > 0, '零样本必须有一条问题，否则 craft 分会算出满分')
  assert.deepEqual(report.failures, report.issues)
})

// ── S5.4 计划兑现 ────────────────────────────────────────────────────────────

const PLAN = [
  { when: '三年前', what: '把妈的房子过户到自己名下', evidence: '不动产登记回执' },
  { when: '小时候', what: '把每一笔家用记在账本上', evidence: '一本硬皮账本' },
  { when: '上周', what: '把妈的病历复印了三份', evidence: '三份病历复印件' },
  { when: '去年', what: '把群里的语音全部存档', evidence: '存了二百多条语音的文件夹' },
  { when: '半年前', what: '请律师写了一份说明', evidence: '律师函草稿' }
]

/** 三节正文：最后一节把五件准备工作一起摊开。 */
const BODY = [
  '1、', '', '“你拿着。”他说。', '',
  '2、', '', '她把钥匙放在桌上。', '',
  '3、', '',
  '那本硬皮账本她一直收在柜子最下面。不动产登记回执夹在账本最后一页。',
  '',
  '搬走那天她把三份病历复印件放进包里，手机里那个存了二百多条语音的文件夹她没删。',
  '',
  '律师函草稿还在邮箱里，日期是半年前。'
].join('\n')

test('plotGates S5.4：五件计划都在正文露面、末节摊开三件以上 → 通过', () => {
  const report = planLanding(PLAN, BODY)
  assert.equal(report.ok, true, JSON.stringify(report.issues))
  assert.deepEqual(report.measured, { steps: 5, landed: 5, inClimax: 5, missing: [] })
  assert.deepEqual(report.rows.map((row) => row.section), [3, 3, 3, 3, 3])
})

test('plotGates S5.4：正文一次没提 → 逐件点名，且额外报「高潮那节摊开不够」', () => {
  const report = planLanding(PLAN, '1、\n\n天亮了。')
  assert.equal(report.ok, false)
  assert.equal(report.measured.landed, 0)
  assert.equal(report.measured.missing.length, PLAN.length)
  assert.ok(report.issues.some((line) => line.includes('正文里一次没露面')))
  assert.ok(report.issues.some((line) => line.includes('只摊开 0 件准备工作')))
})

test('plotGates S5.4（OS-321/V15）：正文改写后按物证词认落点，高潮节按实际落点最集中的节读，不硬取末节', () => {
  // 真跑病案：planSteps 写「把糊收据照片放大，认出了住院号前几位和日期」，
  // 正文改写成「双指一寸寸往开推…能看见：住院号前四位」——3-gram 全不挨，旧判定误报「一次没露面」。
  const plans = [
    { when: '上周', what: '把糊收据照片放大认出住院号前几位和日期', evidence: '手机相册里那张放大的照片截图' },
    { when: '前天', what: '把住院号写在号纸背面', evidence: '号纸背面抄着的住院号' }
  ]
  const body = [
    '1、', '', '她把那张糊照片铺满屏，双指一寸寸往开推，能看见住院号前四位和日期。',
    '', '2、', '', '她把号纸背面抄着的住院号递进去。',
    '', '3、', '', '她把结算单收进袋子，起身。'
  ].join('\n')
  const report = planLanding(plans, body)
  assert.equal(report.measured.landed, 2, '改写后的正文仍认得出两件计划落地')
  assert.equal(report.issues.length, 0, JSON.stringify(report.issues))
  assert.equal(report.landing.lastSection, 3, '正文末节仍是第 3 节')
  assert.equal(report.landing.climaxSection, 1, '落点最集中的是第 1 节，不硬取末节')
})

test('plotGates S5.4：没有计划表 → 报红（编剧没交代主角在筹划），不许当「没问题」', () => {
  const report = planLanding([], BODY)
  assert.equal(report.ok, false)
  assert.equal(report.measured.steps, 0)
  assert.ok(report.issues[0].includes('没有计划表'))
  assert.deepEqual(report.failures, report.issues)
})

// ── S5.6 爽点兑现 ────────────────────────────────────────────────────────────

test('plotGates S5.6：爽点拍够数、高潮那拍写清 loss 与 exit → 通过', () => {
  const beats = [
    BEAT(1),
    BEAT(4, { payoff: { kind: '在群里贴借条', loss: '三舅失了面子', exit: '她退了群' } }),
    BEAT(9, { payoff: { kind: '把押金单拍在桌上', loss: '二姨不敢再提', exit: '她端着茶坐在门口' } }),
    BEAT(12, { payoff: { kind: '把律师函发进群里', loss: '三舅的房子被冻结过户', exit: '她当天搬去了另一个城市' } })
  ]
  const report = payoffLanded({ beats, brief: { diagnosis: '撤离式清算' } })
  assert.equal(report.ok, true, JSON.stringify(report.issues))
  assert.equal(report.measured.payoffs, 3)
  assert.equal(report.measured.climax, 12, '高潮＝拍号最大的爽点拍')
  assert.equal(report.measured.hasLoss, true)
  assert.equal(report.measured.hasExit, true)
  assert.equal(report.measured.briefDiagnosis, '撤离式清算')
})

test('plotGates S5.6：爽点不足三个且高潮没写 loss → 两条问题都要在场', () => {
  const beats = [
    BEAT(1),
    BEAT(2, { payoff: { kind: '把账本摊开', exit: '她搬走了' } })
  ]
  const report = payoffLanded({ beats })
  assert.equal(report.ok, false)
  assert.ok(report.issues.some((line) => line.includes('少于 3 个')))
  assert.ok(report.issues.some((line) => line.includes('没写对手失去什么')))
})

test('plotGates S5.6：一个爽点拍都没有 → 零样本也进 issues（不许自相矛盾）', () => {
  const report = payoffLanded({ beats: [BEAT(1), BEAT(2)] })
  assert.equal(report.ok, false)
  assert.equal(report.measured.payoffs, 0)
  assert.ok(report.issues.length >= 2, '「一个都没有」与「少于三个」是两件事，都要说')
  assert.deepEqual(report.failures, report.issues)
})

// ── OS-320e：占位句不当旧账/爽点 ────────────────────────────────────────────

const PLACE_FB = () => ({ debt: '无（此拍不插叙，只让旧号纸把「来过一趟」交代掉）', amount: '', prop: '' })
const PLACE_PAY = () => ({ kind: '无（此拍不设回击）', loss: '', exit: '' })
const REAL_FB = (debt) => ({ debt, amount: '自付 2,380 元；补充报销 900 多块', prop: '手机里那张收据照片' })
const REAL_PAY = (kind) => ({ kind, loss: '对方失了「按流程不办」那层壳', exit: '她收好单子就走' })

/** 真跑同款 12 拍最小内联样例：8 条实质旧账（3/4/6/7/8/9/10/11）＋6 条实质回击（6/7/8/10/11/12）。 */
function os320eBeats() {
  return [
    { i: 1, flashback: PLACE_FB(), payoff: PLACE_PAY() },
    { i: 2, flashback: PLACE_FB(), payoff: PLACE_PAY() },
    { i: 3, flashback: REAL_FB('三年前那笔住院钱：她妈自己垫了自付部分'), payoff: PLACE_PAY() },
    { i: 4, flashback: REAL_FB('同上一条：那张单子没交上去'), payoff: PLACE_PAY() },
    { i: 5, flashback: PLACE_FB(), payoff: PLACE_PAY() },
    { i: 6, flashback: REAL_FB('出院后她妈把结算单撕了'), payoff: REAL_PAY('回击在下一拍：要一个能负责的名字') },
    { i: 7, flashback: REAL_FB('撕了单子，把 900 多块一起撕了'), payoff: REAL_PAY('回击：把便签推回去要一个名字') },
    { i: 8, flashback: REAL_FB('三年前那八天：她妈自己签字、自己垫钱'), payoff: REAL_PAY('回击落在签字证明这件事发生过') },
    { i: 9, flashback: REAL_FB('出院那天该结的账没结掉'), payoff: PLACE_PAY() },
    { i: 10, flashback: REAL_FB('900 多块补充报销，今天才补上'), payoff: REAL_PAY('回击落成了纸：她写了名字和日期') },
    { i: 11, flashback: REAL_FB('三年来她妈没放下过：五张照片、一条语音'), payoff: REAL_PAY('回击带疼：只回四个字「办好了，妈」') },
    { i: 12, flashback: PLACE_FB(), payoff: REAL_PAY('全身而退：把这张纸收进包里就走') }
  ]
}

test('plotGates S4.6（OS-320e）：真跑同款 12 拍——8 实质旧账/6 实质回击、占位不点名 → 0 扣分项且 ok:true', () => {
  const report = flashbackPairs({ beats: os320eBeats() })
  assert.deepEqual(report.issues, [], JSON.stringify(report.issues))
  assert.equal(report.ok, true)
  assert.deepEqual(report.measured, { flashbacks: 8, payoffs: 6, paired: 8, unpaired: [] })
  assert.equal(report.issues.some((line) => line.includes('没写金额') || line.includes('没写物证')), false)
})

test('plotGates S5.6（OS-320e）：真跑同款 12 拍——占位不进 payoffs → ok:true', () => {
  const report = payoffLanded({ beats: os320eBeats() })
  assert.equal(report.ok, true, JSON.stringify(report.issues))
  assert.deepEqual(report.issues, [])
  assert.equal(report.measured.payoffs, 6)
  assert.equal(report.measured.climax, 12)
})

test('plotGates（OS-320e）：全是占位句 → 零样本红 1 条，不逐拍点名金额/物证', () => {
  const beats = Array.from({ length: 12 }, (_, idx) => ({
    i: idx + 1, flashback: PLACE_FB(), payoff: PLACE_PAY()
  }))
  const fb = flashbackPairs({ beats })
  assert.equal(fb.ok, false)
  assert.equal(fb.issues.length, 1, JSON.stringify(fb.issues))
  assert.match(fb.issues[0], /拍表里没有插叙/u)
  assert.equal(fb.issues.some((line) => line.includes('没写金额') || line.includes('没写物证')), false)
  assert.equal(fb.measured.flashbacks, 0)

  const pay = payoffLanded({ beats })
  assert.equal(pay.ok, false)
  assert.equal(pay.measured.payoffs, 0)
  assert.ok(pay.issues.length >= 1)
})

// ── 白名单 ↔ 实现同源 ────────────────────────────────────────────────────────

test('plotGates：三个闸名都在 GATES 白名单里，且句柄上真有实现（登记了没实现＝能存不能跑）', () => {
  const impls = {
    flashbackPaired: craft.flashbackPairs,
    planLanded: craft.planLanding,
    payoffLanded: craft.payoffLanded
  }
  for (const [gate, fn] of Object.entries(impls)) {
    assert.ok(GATES.includes(gate), gate + ' 没登记进 GATES：定义里写它会被校验拒收')
    assert.equal(typeof fn, 'function', gate + ' 在 GATES 里但没有实现函数')
    assert.ok(GATE_NOTES[gate], gate + ' 缺一句说明：错误提示与界面共用同一句')
  }
  // 五道闸都要有说明，否则界面上会出现只有名字没有口径的闸
  for (const gate of GATES) assert.ok(GATE_NOTES[gate], gate + ' 没有说明')
})

test('plotGates：坏定义（闸名没登记）被 validateWorkflowDefinition 点名', () => {
  const bad = {
    spec: 'openstory.workflow-def@1',
    id: 'bad-gate',
    name: '坏闸',
    stages: [{ id: 'G1', label: '瞎写的闸', gate: 'plotLanded' }]
  }
  const result = validateWorkflowDefinition(bad)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((line) => line.includes('plotLanded') && line.includes('不在白名单')), JSON.stringify(result.errors))
})
