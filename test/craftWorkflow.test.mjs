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


test('OS-307：S5 形式分只看字数与小节数，不再按句长/段长/对话占比/标点打分', () => {
  const text = [
    '1、',
    '她把那张发黄的借条从账本最后一页抽出来，指尖沿着折痕从左到右压平，桌上那盘清蒸鱼的热气已经散尽，鱼眼白朝上，鱼嘴半张着，像还有话没说完。'.repeat(2),
    '2、',
    '母亲把酒杯搁下，杯底在玻璃转盘上磕出一声轻响，谁也没接话。'.repeat(2)
  ].join('\n\n')
  const out = C.scoreStage('S5', { text }, { wordsMin: 100, wordsMax: 2000, sectionsMin: 1, sectionsMax: 3 })
  assert.equal(out.form, 100)
  assert.equal(out.degraded, false)
  assert.equal(out.notes.some((n) => /句均|段均|对话段占比|省略号/u.test(n)), false, out.notes.join('｜'))
  const defaults = C.defaultThresholds()
  for (const key of ['avgSentenceMin', 'avgSentenceMax', 'avgParaMin', 'avgParaMax', 'dialogueRatioMin', 'dialogueRatioMax', 'ellipsisPer1000Min', 'ellipsisPer1000Max']) {
    assert.equal(key in defaults, false, key + ' 不该再是形式阈值')
  }
})

test('OS-307：S5 craft 分 reference 下不按文风读数扣分（文学需求优先）；lock 旧口径保留', () => {
  const check = { mode: 'reference', content: { coverage: 1, readings: { usedRatio: 1, copyRatio: 0 } }, style: [{ ok: false }, { ok: false }] }
  const ref = C.craftScore('S5', { check })
  assert.equal(ref.score, 100)
  assert.equal(ref.notes.some((n) => /文风分/u.test(n)), false, ref.notes.join('｜'))
  const lock = C.craftScore('S5', { check: { mode: 'lock', content: { coverage: 1 }, style: [{ ok: false }] } })
  assert.equal(lock.score, 60, 'lock 仍按 coverage*60+styleOk*40 旧口径')
})

/* ── OS-308：流程遵循度审计（主编单完整性＋写手兑现，问题归主编维度） ── */

test('OS-308：auditProcess 判主编单四字段、写手物证/计划兑现与小节标记', () => {
  const rhythm = {
    arc: '先压后放',
    voice: '克制陈述',
    rubric: ['物证先于情绪', '动作替台词', '结尾收在碗沿'],
    motifs: [{ item: '红壳账本', turn: '从压在茶几上到并排压住收据' }],
    beats: [
      { i: 1, treatment: '陈述', feel: '当众翻旧账的难堪', purpose: '摊开旧账', note: '念借条', context: '承接前文' },
      { i: 2, treatment: '深入', feel: '被劝和时的憋屈', purpose: '把隐忍落到物象', note: '写鱼眼白', context: '接住催劝' },
      { i: 3, treatment: '留白', feel: '解气后的空', purpose: '用动作收住', note: '只写拨鱼刺', context: '留给后文' }
    ]
  }
  const beats = [
    { i: 1, prop: '红壳账本' },
    { i: 2, prop: '清蒸鱼' },
    { i: 3, prop: '拨鱼刺的筷子' }
  ]
  const text = '1、\n\n她把红壳账本翻开，清蒸鱼的热气散了。\n\n2、\n\n她拿筷子拨鱼刺，没接话。\n\n3、\n\n天亮了。'
  const ok = C.auditProcess({
    rhythm,
    beats,
    text,
    planSteps: [{ when: '上周', what: '把账本收好', evidence: '红壳账本' }],
    expectedSections: 2
  })
  assert.equal(ok.ok, true, JSON.stringify(ok.findings))
  assert.equal(ok.director.complete, true)
  assert.deepEqual(ok.director.fields, { treatment: 1, purpose: 1, note: 1, context: 1, feel: 1 })
  assert.equal(ok.director.rubric.count, 3)
  assert.equal(ok.director.motifs.count, 1)
  assert.equal(ok.writer.orderAnchored, 1)
  assert.equal(ok.writer.planLanded, 1)
  assert.equal(ok.diagnosis.owner, 'editor')

  const bad = C.auditProcess({
    rhythm: { arc: '缺 voice', beats: [{ i: 1, treatment: '陈述', note: '只写账本' }] },
    beats: [{ i: 1, prop: '红壳账本' }, { i: 2, prop: '清蒸鱼' }],
    text: '',
    planSteps: [{ when: '上周', what: '过户', evidence: '回执' }],
    expectedSections: 2
  })
  assert.equal(bad.ok, false)
  const codes = bad.findings.map((f) => f.code)
  for (const code of ['DIRECTOR_VOICE_MISSING', 'DIRECTOR_BEAT_MISSING', 'DIRECTOR_PURPOSE_MISSING', 'DIRECTOR_CONTEXT_MISSING', 'DIRECTOR_FEEL_MISSING', 'DIRECTOR_RUBRIC_MISSING', 'NO_BODY', 'PLAN_NOT_LANDED']) {
    assert.ok(codes.includes(code), '缺 ' + code + '：' + codes.join(','))
  }
  assert.ok(bad.findings.every((f) => f.owner === 'editor' && f.retryTarget === 'S4.8'), '所有问题归主编维度复核')
})

test('OS-315：auditProcess 把跨节复读记成 warn finding（只提醒不把审计打成 fail）', () => {
  const rhythm = {
    arc: '松到紧',
    voice: '克制陈述',
    rubric: ['物证先于情绪', '动作替台词', '结尾收住'],
    beats: [{ i: 1, treatment: '陈述', feel: '难堪', purpose: '铺旧账', note: '写动作', context: '承接' }]
  }
  const text = '1、\n\n妈伸出去夹菜的手停在半路，眼睛落在那张纸的角上。\n\n2、\n\n妈伸出去夹菜的手停在半路，眼睛在那张纸的角上落了一下。'
  const out = C.auditProcess({
    rhythm,
    beats: [{ i: 1, prop: '那张纸' }],
    text,
    expectedSections: 2
  })
  const codes = out.findings.map((f) => f.code)
  assert.ok(codes.includes('REPEAT_ACROSS_SECTIONS'), codes.join(','))
  assert.equal(out.ok, true, '复读只记 warn，不设文学硬闸')
  assert.equal(out.writer.repeat.crossSection, 1)
  assert.ok(out.findings.every((f) => f.owner === 'editor' && f.retryTarget === 'S4.8'))
})

test('OS-308：S5 craft 分不再把「素材用到 N%」塞回 score.notes（避免回灌成写手提示）', () => {
  const out = C.scoreStage('S5', {
    text: '1、\n她走了。',
    check: { mode: 'reference', content: { readings: { usedRatio: 0.5, copyRatio: 0 } }, style: [] }
  }, { wordsMin: 100, wordsMax: 100000, sectionsMin: 1, sectionsMax: 3 })
  assert.equal(out.notes.some((n) => /素材用到/u.test(n)), false, out.notes.join('｜'))
})
