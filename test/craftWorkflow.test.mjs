/** ADR 0004 + OS-320b：创作 workflow 内核——不设阈值、不打分、预算硬停、遵循度审计。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { craftCapability } from '../src/modules/craft/index.mjs'
import { KERNEL_CAPABILITIES } from '../src/protocol/capabilityImplementations.mjs'

const C = craftCapability['craft.workflow']

test('craft：能力面无打分/门面分，阶段表十三段（v4 十段＋OS-303 三道内容闸）', () => {
  for (const key of ['formScore', 'craftScore', 'totalScore', 'scoreStage']) {
    assert.equal(key in C, false, key + ' 已从 craft.workflow 能力面移除')
    assert.equal(typeof C[key], 'undefined')
  }
  assert.equal(KERNEL_CAPABILITIES.craftWorkflow, C)
  assert.equal(C.stageIds().length, 13)
  assert.deepEqual([...C.stageIds()], ['S0', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S5', 'S5.4', 'S5.5', 'S5.6', 'S6'])
  // 能力解析只搬 function 成员：常量必须以取值函数转出，否则运行时静默丢失（2026-12-14 真跑抓到）。
  for (const key of ['stages', 'stageIds', 'defaultThresholds', 'workflowVersion', 'defaultWorkflow', 'builtinWorkflows', 'defaultWorkflowId', 'v4Judgment']) {
    assert.equal(typeof C[key], 'function', key + ' 必须以取值函数转出')
  }
})

test('craft：DEFAULT_THRESHOLDS 只留运行时四键，旧字数键传入也忽略', () => {
  const t = C.normalizeThresholds({ wordsMin: 3000, wordsMax: 1000, formWeight: 2, maxAttempts: 99, sectionsMin: 1 })
  assert.deepEqual(Object.keys(C.defaultThresholds()).sort(), ['deadlineMs', 'maxAttempts', 'maxRounds', 'tokenBudget'])
  assert.deepEqual(Object.keys(t).sort(), ['deadlineMs', 'maxAttempts', 'maxRounds', 'tokenBudget'])
  assert.equal(t.maxAttempts, 5, '尝试次数夹到 [1,5]')
  assert.equal(t.maxRounds, 2, '未覆盖的键保留默认')
  assert.equal('wordsMin' in t, false, '旧字数键不进阈值')
})

test('craft：summarizeRun 只回产出四字段，失败段逐条点名', () => {
  const record = { stages: [{ id: 'S0', status: 'passed' }, { id: 'S1', status: 'failed', notes: ['无产出'] }, { id: 'S2', status: 'passed' }] }
  const out = C.summarizeRun(record, ['S0', 'S1', 'S2'])
  assert.deepEqual(Object.keys(out).sort(), ['done', 'failedStages', 'passed', 'total'])
  assert.equal(out.done, false)
  assert.equal(out.passed, 2)
  assert.equal(out.total, 3)
  assert.deepEqual(out.failedStages, ['S1'])
  assert.equal(C.summarizeRun({ stages: [{ id: 'S0', status: 'passed' }] }, ['S0']).done, true)
})

test('craft：预算只有 token/超时两种硬停', () => {
  assert.equal(C.budgetExceeded({ usedTokens: 10, thresholds: { tokenBudget: 5 } }), 'tokenBudget')
  assert.equal(C.budgetExceeded({ startedAt: Date.now() - 10000, now: Date.now(), thresholds: { deadlineMs: 1000 } }), 'deadline')
  assert.equal(C.budgetExceeded({ usedTokens: 0, startedAt: Date.now(), now: Date.now() }), '')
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

test('craft：textMetrics 仍是读数（段/对话段/小节/省略号），不进打分', () => {
  const m = C.textMetrics('1、\n\n“你拿着。”他说。\n\n她走了……\n\n2、\n\n天亮了。')
  assert.equal(m.sections, 2)
  assert.equal(m.dialogueParas, 1)
  assert.equal(m.dialogueRatio, 0.333)
  assert.equal(m.ellipsisPer1000 > 0, true)
})

test('craft：firstMentionReport 从带描述的 cast 名取纯人名，不误报', () => {
  const beats = [
    { i: 1, function: '方慧把借条放在桌上，她抬头看了一眼' },
    { i: 2, function: '方慧把收据压在借条上' }
  ]
  const report = C.firstMentionReport({ beats, cast: ['方慧（主角／她，34 岁，冷静克制）'], addressMap: { 方慧: ['方慧', '她'] } })
  assert.equal(report.total, 1, '带描述的 cast 名只算一个实体')
  assert.equal(report.entities[0].name, '方慧', '取括号前的纯人名')
  assert.equal(report.covered, 1, '纯名与拍表精确匹配，不再误报')
  assert.equal(report.ok, true)
  assert.deepEqual(report.failures, [])

  const withObjectCast = C.firstMentionReport({ beats, cast: [{ name: '方慧（主角／她，34 岁）' }] })
  assert.equal(withObjectCast.covered, 1, 'S3.cast[].name 带描述也按纯名判定')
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

// OS-320b 合法改写说明：原「S5 死线不可达只标 degraded」「形式分只看字数与小节数」
// 「craft 分 reference 不按文风扣分」「素材用到 N% 不塞回 score.notes」四例依赖已删除的
// formScore/craftScore/scoreStage，整体替换为「能力面无打分函数／阈值只四键／summarizeRun
// 只数产出／预算三种硬停／auditProcess 字段」——新断言覆盖旧断言的预算、stale、nextStage、
// auditProcess 四个面，且额外断言打分函数确实不在能力面上（更强）。
