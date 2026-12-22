/**
 * OS-297：工作流定义（`openstory.workflow-def@1`）的形状校验与能力白名单。
 *
 * 这条用例是「workflow 可以封装内部任意能力组合」的守门测试：
 *   ① 白名单 `STEP_USES` 与执行器 `STEP_ADAPTER_NAMES` **逐条对表**——
 *      登记了没实现＝能存不能跑，两个方向都要红；
 *   ② 内置定义的每一段都过校验（作者口径：S0–S6 是数据，不是写死在编排器里的代码）；
 *   ③ 坏定义必须报清楚哪一段哪一条，不许吞。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WORKFLOW_DEF_SPEC,
  WORKFLOW_DIR_ENV,
  STEP_USES,
  STEP_USE_NOTES,
  validateWorkflowDefinition,
  validWorkflowId,
  stageIdsOf,
  isStepStage,
  isGateStage,
  isPauseStage,
  injectionApplies,
  renderInjection,
  normalizeLiterary,
  GATES,
  GATE_NOTES,
  resolveRef,
  normalizeWorkflowParams,
  WORKFLOW_PARAM_DEFAULTS,
  describeParamIndex,
  renderWorkflowParamsBrief,
  paramsTemperatureOffset,
  exploreCandidateCount,
  renderExploreBrief,
  normalizeIdeation,
  renderIdeationBrief,
  resolveStageTemperature,
  resolveSectionTemperature
} from '../src/protocol/workflowSpec.mjs'
import { STEP_ADAPTER_NAMES } from '../src/host/workflowSteps.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'
import * as v4gates from '../src/modules/craft/v4gates.mjs'
import * as plotGates from '../src/modules/craft/plotGates.mjs'

const C = craftCapability['craft.workflow']

test('workflowSpec：白名单与适配器逐条同源（登记了没实现＝能存不能跑）', () => {
  assert.deepEqual([...STEP_USES].sort(), [...STEP_ADAPTER_NAMES].sort(),
    'STEP_USES 与 workflowSteps.mjs 的 ADAPTERS 必须一一对应，改一边就要改另一边')
  // 每条能力都有一句说明，错误提示/文档/控制台不许各写一套
  for (const use of STEP_USES) {
    assert.equal(typeof STEP_USE_NOTES[use], 'string', use + ' 缺说明')
    assert.ok(STEP_USE_NOTES[use].length > 8, use + ' 的说明太短，等于没写')
  }
})

test('workflowSpec：闸白名单与 v4gates 实现逐条同源（闸可复跑，不问模型）', () => {
  // 闸登记了名字却没有确定性实现＝能存不能跑，跟步骤白名单同一个坑。
  const impls = {
    firstMention: v4gates.firstMentionReport,
    readability: v4gates.readabilityCheck,
    // OS-303：三道内容闸的实现住在 plotGates，白名单与实现同样逐条对表。
    flashbackPaired: plotGates.flashbackPairs,
    planLanded: plotGates.planLanding,
    payoffLanded: plotGates.payoffLanded
  }
  assert.deepEqual([...GATES].sort(), Object.keys(impls).sort(),
    'GATES 与 craft/v4gates.mjs 的导出必须一一对应，改一边就要改另一边')
  for (const gate of GATES) {
    assert.equal(typeof impls[gate], 'function', gate + ' 没有实现')
    assert.equal(typeof GATE_NOTES[gate], 'string', gate + ' 缺说明')
    assert.ok(GATE_NOTES[gate].length > 8, gate + ' 的说明太短，等于没写')
  }
  // 闸段判定只看 gate 字段：退化成提示词段就等于让模型自查（没有闸）
  assert.equal(isGateStage({ id: 'X', gate: 'readability' }), true)
  assert.equal(isGateStage({ id: 'X', prompt: 'p' }), false)
})

test('workflowSpec：内置定义过校验，十四段且角色/闸段齐全', () => {
  const raw = C.defaultWorkflow()
  const checked = validateWorkflowDefinition(raw)
  assert.equal(checked.ok, true, checked.errors.join('；'))
  assert.equal(checked.definition.spec, WORKFLOW_DEF_SPEC)
  assert.equal(checked.definition.id, C.defaultWorkflowId())
  assert.deepEqual(stageIdsOf(checked.definition), ['S0', 'S0.5', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S4.8', 'S5', 'S5.4', 'S5.6', 'S6'], 'OS-320c：选题 S0.5 在读者体验之后、一件具体的事之前')
  // OS-308：文艺审美归主编段（high 思考档＋技能）；写手只按主编单单点书写。
  const s48 = checked.definition.stages.find((stage) => stage.id === 'S4.8')
  assert.equal(s48.role, 'editor')
  assert.equal(s48.thinkingEffort, 'high')
  assert.equal(s48.context, 'full')
  assert.equal(s48.split, 4)
  assert.ok(s48.skills.includes('editor-in-chief'), '主编段必须注入文艺主编技能')
  assert.equal(s48.inject, undefined, '主编段读全量上游，不再靠零散注入')
  // S5 必须挂渲染契约：不挂＝第 ② 层被绕过，craft 恒 0（OS-290 的教训）
  const s5 = checked.definition.stages.find((stage) => stage.id === 'S5')
  assert.equal(s5.contract, true, 'S5 必须 contract:true，否则它不读 prose.render')
  assert.equal(s5.sections, 18, 'OS-303：双线交替要更多小节，18 节')
  assert.equal(s5.role, 'writer')
  assert.equal(s5.order, 'S4.8.rhythm')
  assert.deepEqual(s5.skills, ['story-master-writer', 'artistic-revision', 'de-ai-writing', 'plain-painting', 'chinese-grammar'])
  assert.equal(s5.inject, undefined, '写手单由主编单统一拼装，不再挂零散注入')
  assert.equal(/句均|段均|短句占比|对话占比|文学需求/u.test(s5.prompt), false, 'S5 提示词不塞文风指标/文学需求原文')
  const s4 = checked.definition.stages.find((stage) => stage.id === 'S4')
  // OS-303：每拍多了 flashback／payoff，分 2 节时真跑撞 provider 120s 上限 → 分 3 节（每发 4 拍）
  assert.equal(s4.split, 3)
  // 首现闸必须是闸段，不能退化成提示词段（让模型自查＝没有闸）
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S4.5').gate, 'firstMention')
  // OS-308：默认链不再挂可读性五条（形式/文风审美归主编，不在写手侧当法条）
  assert.equal(checked.definition.stages.some((stage) => stage.id === 'S5.5'), false)
  // OS-303 三道内容闸：同样必须是闸段，不许退化成「让模型自评情节兑现了没有」
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S4.6').gate, 'flashbackPaired')
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S5.4').gate, 'planLanded')
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S5.6').gate, 'payoffLanded')
})

test('workflowSpec：定义 id 与落点环境变量口径固定', () => {
  assert.equal(validWorkflowId('craft-default'), true)
  assert.equal(validWorkflowId('a1'), true)
  assert.equal(validWorkflowId('Craft-Default'), false, '大写不合法（会被当文件名用）')
  assert.equal(validWorkflowId('a'), false, '太短')
  assert.equal(validWorkflowId('../etc/passwd'), false)
  assert.equal(validWorkflowId(''), false)
  assert.equal(WORKFLOW_DIR_ENV, 'OPENSTORY_WORKFLOW_DIR')
})

test('workflowSpec：坏定义必须报清楚哪一段哪一条', () => {
  const cases = [
    [{ spec: 'openstory.workflow-def@9', id: 'x1', name: 'n', stages: [{ id: 'S0', prompt: 'p' }] }, /spec 必须是/],
    [{ id: 'X1', name: 'n', stages: [{ id: 'S0', prompt: 'p' }] }, /id 不合法/],
    [{ id: 'x1', name: '', stages: [{ id: 'S0', prompt: 'p' }] }, /name 必填/],
    [{ id: 'x1', name: 'n', stages: [] }, /stages 至少要有一段/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', prompt: 'p' }, { id: 'S0', prompt: 'q' }] }, /id 重复/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0' }] }, /必须给一个/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', prompt: 'p', steps: [{ use: 'llm' }] }] }, /只能给一个/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', prompt: 'p', gate: 'readability' }] }, /只能给一个/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', gate: 'vibes' }] }, /不在白名单/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', steps: [{ use: 'shell.exec' }] }] }, /不在白名单/],
    [{ id: 'x1', name: 'n', stages: [{ id: 'S0', prompt: 'p', score: 'vibes' }] }, /score 只能是/],
    [{ id: 'x1', name: 'n', onError: 'retry', stages: [{ id: 'S0', prompt: 'p' }] }, /onError 只能是/]
  ]
  for (const [raw, pattern] of cases) {
    const checked = validateWorkflowDefinition(raw)
    assert.equal(checked.ok, false, '本该拒收：' + JSON.stringify(raw).slice(0, 80))
    assert.equal(checked.definition, null)
    assert.ok(checked.errors.some((e) => pattern.test(e)), '错误文案没点到要害：' + checked.errors.join('｜'))
  }
})

test('workflowSpec：步骤段能装任意能力组合，键名照给不猜', () => {
  const checked = validateWorkflowDefinition({
    id: 'combo1',
    name: '能力组合',
    stages: [
      {
        id: 'P1',
        label: '先拍表再校验再落盘',
        steps: [
          { use: 'llm', args: { prompt: '拍表', format: 'json' }, into: 'beats' },
          { use: 'prose.render', from: 'outputs.beats', into: 'contract' },
          { use: 'prose.check', from: 'outputs.text', required: true },
          { use: 'fact.write', from: 'outputs.entries' }
        ]
      },
      { id: 'P2', prompt: '收尾', score: 'none' }
    ]
  })
  assert.equal(checked.ok, true, checked.errors.join('；'))
  assert.deepEqual(stageIdsOf(checked.definition), ['P1', 'P2'])
  assert.equal(isStepStage(checked.definition.stages[0]), true)
  assert.equal(isStepStage(checked.definition.stages[1]), false)
  const steps = checked.definition.stages[0].steps
  assert.equal(steps.length, 4)
  assert.equal(steps[1].from, 'outputs.beats')
  assert.equal(steps[2].required, true)
  assert.equal(checked.definition.stages[1].score, 'none')
})

test('workflowSpec：sections/split 有上限，不许写出 999 节', () => {
  const checked = validateWorkflowDefinition({
    id: 'big1',
    name: '上限',
    stages: [{ id: 'S5', prompt: 'p', sections: 999, split: 99 }]
  })
  assert.equal(checked.ok, true, checked.errors.join('；'))
  assert.equal(checked.definition.stages[0].sections, 24)
  assert.equal(checked.definition.stages[0].split, 6)
})

test('workflowSpec：引用取值三种写法都认，解析不出回 undefined', () => {
  const ctx = {
    input: { idea: '撤离', tropes: ['白月光'] },
    outputs: { beats: [{ i: 1 }], S4: { beats: [{ i: 2 }] }, text: '正文' }
  }
  assert.equal(resolveRef('input.idea', ctx), '撤离')
  assert.deepEqual(resolveRef('$input.tropes', ctx), ['白月光'])
  assert.deepEqual(resolveRef('outputs.beats', ctx), [{ i: 1 }])
  assert.deepEqual(resolveRef('S4.beats', ctx), [{ i: 2 }], '阶段名引用要能穿透到该段产物')
  assert.equal(resolveRef('outputs.nope.deep', ctx), undefined)
  assert.equal(resolveRef('S9.x', ctx), undefined)
  assert.equal(resolveRef('', ctx), undefined)
  // OS-304：阶段 id 带点（S3.5）也要能穿透——注入清单 from: 'S3.5.planSteps' 就靠这条
  const dotted = { outputs: { 'S3.5': { planSteps: [{ what: '过户' }] } } }
  assert.deepEqual(resolveRef('S3.5.planSteps', dotted), [{ what: '过户' }])
  assert.deepEqual(resolveRef('$S3.5.planSteps', dotted), [{ what: '过户' }])
  assert.equal(resolveRef('S3.5.nope', dotted), undefined)
})

// ── OS-304：第四种形态 pause（暂停等人）＋ inject（往某节注入清单）────────────────

test('workflowSpec：pause 是第四种互斥形态；可 true 也可带 title／note／askId', () => {
  const bare = validateWorkflowDefinition({
    id: 'p1', name: 'n', stages: [{ id: 'P0', label: '等作者确认', score: 'none', pause: true }]
  })
  assert.equal(bare.ok, true, bare.errors.join('；'))
  assert.deepEqual(bare.definition.stages[0].pause, {})
  assert.equal(isPauseStage(bare.definition.stages[0]), true)
  assert.equal(isGateStage(bare.definition.stages[0]), false)

  const rich = validateWorkflowDefinition({
    id: 'p2', name: 'n', stages: [{ id: 'P0', score: 'none', pause: { title: '确认大纲', note: '看完再继续', askId: 'ask-1' } }]
  })
  assert.equal(rich.ok, true, rich.errors.join('；'))
  assert.deepEqual(rich.definition.stages[0].pause, { title: '确认大纲', note: '看完再继续', askId: 'ask-1' })

  // 互斥：pause 与 prompt／gate／steps 任一同时给都拒
  for (const extra of [{ prompt: 'p' }, { gate: 'readability' }, { steps: [{ use: 'llm', args: { prompt: 'p' } }] }]) {
    const bad = validateWorkflowDefinition({ id: 'p3', name: 'n', stages: [{ id: 'P0', score: 'none', pause: true, ...extra }] })
    assert.equal(bad.ok, false, JSON.stringify(extra))
    assert.ok(bad.errors.some((e) => e.includes('只能给一个')), bad.errors.join('；'))
  }
  const badShape = validateWorkflowDefinition({ id: 'p4', name: 'n', stages: [{ id: 'P0', score: 'none', pause: 'later' }] })
  assert.equal(badShape.ok, false)
  assert.ok(badShape.errors.some((e) => e.includes('pause 只能是')))
})

test('workflowSpec：inject 只挂提示词段；缺 from／at 写错要报清楚', () => {
  const ok = validateWorkflowDefinition({
    id: 'i1',
    name: 'n',
    stages: [{ id: 'S5', prompt: '写', sections: 18, score: 'none', inject: [{ from: 'S3.5.planSteps', at: 18, title: '计划', fields: ['what', 'evidence'] }] }]
  })
  assert.equal(ok.ok, true, ok.errors.join('；'))
  assert.deepEqual(ok.definition.stages[0].inject, [{ from: 'S3.5.planSteps', at: 18, title: '计划', fields: ['what', 'evidence'] }])

  const lastDefault = validateWorkflowDefinition({
    id: 'i2', name: 'n', stages: [{ id: 'S5', prompt: '写', score: 'none', inject: [{ from: 'S3.5.planSteps' }] }]
  })
  assert.equal(lastDefault.definition.stages[0].inject[0].at, 'last', '不写 at 即最后一节')

  const bads = [
    [{ id: 'b1', name: 'n', stages: [{ id: 'S5', prompt: 'p', score: 'none', inject: [{ from: '' }] }] }, /缺 from/],
    [{ id: 'b2', name: 'n', stages: [{ id: 'S5', prompt: 'p', score: 'none', inject: [{ from: 'S3.5.planSteps', at: 'end' }] }] }, /at 只能是/],
    [{ id: 'b3', name: 'n', stages: [{ id: 'S5', prompt: 'p', score: 'none', inject: 'S3.5.planSteps' }] }, /inject 必须是数组/],
    [{ id: 'b4', name: 'n', stages: [{ id: 'G', gate: 'readability', score: 'none', inject: [{ from: 'x' }] }] }, /只能挂在提示词段/],
    [{ id: 'b5', name: 'n', stages: [{ id: 'P', pause: true, score: 'none', inject: [{ from: 'x' }] }] }, /只能挂在提示词段/]
  ]
  for (const [raw, pattern] of bads) {
    const checked = validateWorkflowDefinition(raw)
    assert.equal(checked.ok, false, JSON.stringify(raw).slice(0, 90))
    assert.ok(checked.errors.some((e) => pattern.test(e)), checked.errors.join('｜'))
  }
})

test('workflowSpec：renderInjection 只在指定那节出文本，空清单不出文本（不假装交代过）', () => {
  const inject = { from: 'S3.5.planSteps', at: 'last', title: '计划兑现', fields: ['when', 'what', 'evidence'] }
  const steps = [{ when: '三年前', what: '过户', evidence: '回执' }, { when: '上周', what: '复印病历', evidence: '复印件' }]
  // 18 节：只在第 18 节出现；第 17 节不许有
  assert.equal(injectionApplies(inject, 17, 18), false)
  assert.equal(injectionApplies(inject, 18, 18), true)
  const block = renderInjection(inject, steps, { part: 18, sections: 18 })
  assert.ok(block.includes('第 18 节，共 18 节'), block)
  assert.ok(block.includes('2 件'), '件数要写进指令')
  assert.ok(block.includes('1. when 三年前；what 过户；evidence 回执'), block)
  assert.equal(renderInjection(inject, steps, { part: 17, sections: 18 }), '', '别的节不出文本')
  // 空清单：给了 null／[]／空串，都不许出文本（出空指令会让模型以为已经交代过）
  assert.equal(renderInjection(inject, [], { part: 18, sections: 18 }), '')
  assert.equal(renderInjection(inject, undefined, { part: 18, sections: 18 }), '')
  // 定死节号：at=3 只在第 3 节出现
  const at3 = { from: 'x', at: 3 }
  assert.equal(renderInjection(at3, ['甲'], { part: 2, sections: 5 }), '')
  assert.ok(renderInjection(at3, ['甲'], { part: 3, sections: 5 }).includes('第 3 节'))
  // 无 sections（单发提示词）：只有一节，last 就是它
  assert.ok(renderInjection({ from: 'x' }, ['一条'], { part: 1, sections: 1 }).includes('1 条') === false)
  assert.ok(renderInjection({ from: 'x' }, ['一条'], { part: 1, sections: 1 }).includes('1 件'))
})

test('OS-308：默认定义的 S4.8 是主编段（high＋全量＋文艺技能），S5 是写手段（单点技能＋主编单引用）', () => {
  const checked = validateWorkflowDefinition(C.defaultWorkflow())
  assert.equal(checked.ok, true, checked.errors.join('；'))
  const s48 = checked.definition.stages.find((stage) => stage.id === 'S4.8')
  assert.equal(s48.role, 'editor')
  assert.equal(s48.thinkingEffort, 'high')
  assert.equal(s48.context, 'full')
  assert.equal(s48.split, 4)
  assert.deepEqual(s48.skills, ['editor-in-chief', 'rhythm-design', 'plain-painting', 'storyboard-craft', 'fanqie-pattern-playbook', 'reader-needs-ironrules', 'chinese-grammar', 'info-reveal-budget', 'screenplay-craft'])
  assert.ok(s48.skills.includes('rhythm-design'), 'OS-316：主编段必须注入谋篇技能（先谋篇后落拍）')
  assert.ok(s48.skills.includes('plain-painting'), 'OS-316：白描/留白正例教学必须进主编上下文')
  assert.match(s48.prompt, /谋定而后动/u)
  assert.match(s48.prompt, /谋篇单 `plan`/u)
  assert.match(s48.prompt, /plan\.beats/u)
  assert.equal(s48.score, 'none', '主编单不设形式阈值/不打分')
  assert.match(s48.prompt, /塑造意义/u)
  assert.match(s48.prompt, /上下文配合/u)
  const s5 = checked.definition.stages.find((stage) => stage.id === 'S5')
  assert.equal(s5.role, 'writer')
  assert.equal(s5.order, 'S4.8.rhythm')
  assert.deepEqual(s5.skills, ['story-master-writer', 'artistic-revision', 'de-ai-writing', 'plain-painting', 'chinese-grammar'])
  assert.equal(s5.sections, 18)
  assert.deepEqual(s5.revise, { rounds: 1, effort: 'high' }, 'OS-309：默认写手带一轮改稿轮（high 思考档）')
  // OS-314：去 AI 味是显式步骤——S5 默认挂 de-ai-writing 技能，写手 prompt 与主编单提示都点名机器味指纹
  assert.match(s5.prompt, /de-ai-writing/u)
  assert.match(s5.prompt, /去 AI 味自检/u)
  assert.match(s5.prompt, /plain-painting/u, 'OS-316：写手提示词点明白描正例找手感')
  assert.match(s48.prompt, /机器写的/u)
})

test('OS-317：默认定义的主编段先谋意（intent: why/thesis/cuts，只在第 1 发写出）＋收束检查两问；写手段口吻以声音卡为准、记忆只供质感', () => {
  const checked = validateWorkflowDefinition(C.defaultWorkflow())
  assert.equal(checked.ok, true, checked.errors.join('；'))
  const s48 = checked.definition.stages.find((stage) => stage.id === 'S4.8')
  assert.match(s48.prompt, /先谋意，再谋篇，再落拍（OS-317／OS-316）/u)
  assert.match(s48.prompt, /谋意 `intent`/u)
  assert.match(s48.prompt, /cuts 先于 plan 的 share/u)
  assert.match(s48.prompt, /intent 只在第 1 发写出（why 一次写完整），后三发沿用同一份/u)
  assert.match(s48.prompt, /"intent":\{"why"/u)
  assert.match(s48.prompt, /① intent 的真诚（我真正想说的）→ ② plan 的节奏 → ③ 平台手法/u)
  assert.match(s48.prompt, /收束检查（交卷前自己问一遍，只问不卡）/u)
  assert.match(s48.prompt, /每一拍删了，我还是我吗/u)
  assert.match(s48.prompt, /我的 cuts 兑现了吗/u)
  assert.deepEqual(s48.skills, ['editor-in-chief', 'rhythm-design', 'plain-painting', 'storyboard-craft', 'fanqie-pattern-playbook', 'reader-needs-ironrules', 'chinese-grammar', 'info-reveal-budget', 'screenplay-craft'], 'OS-317 不靠堆技能/u：作家人格是内核件 persona.runtime@1，经核心卡/习惯卡/声音卡进 system')
  const s5 = checked.definition.stages.find((stage) => stage.id === 'S5')
  assert.match(s5.prompt, /口吻以系统里的作家声音卡为准/u)
  assert.match(s5.prompt, /工具怎么用按她的习惯卡来/u)
  assert.match(s5.prompt, /声音卡只管怎么说，不决定写什么/u)
  assert.match(s5.prompt, /不把小满的家人、职业、旧事搬进这个故事/u)
  assert.match(s5.prompt, /故事事实以拍表与故事源为准/u)
})

test('OS-320b：默认定义 prompt 正向、无数字门槛；结构字段与阈值口令保留', () => {
  const def = C.defaultWorkflow()
  assert.deepEqual(Object.keys(def.thresholds).sort(), ['deadlineMs', 'maxAttempts', 'maxRounds', 'tokenBudget'])
  const prompts = def.stages.filter((stage) => stage.prompt).map((stage) => stage.prompt).join('\n')
  for (const banned of ['≥', '≤', '不许', '不得', '禁止', '绝不', '150–300 字', '2–4 句', '目标字数', '参考约']) {
    assert.equal(prompts.includes(banned), false, 'prompt 不该出现 ' + banned)
  }
  // 字段名与输出 JSON 结构保持；sections 等结构数不动（不是创作阈值）
  const s48 = def.stages.find((stage) => stage.id === 'S4.8')
  for (const field of ['intent', 'plan', 'rubric', 'motifs', 'knowledge', 'beats']) {
    assert.ok(s48.prompt.includes('"' + field + '"'), 'S4.8 输出形状保留 ' + field)
  }
  assert.equal(def.stages.find((stage) => stage.id === 'S5').sections, 18)
})

test('OS-308：role/thinkingEffort/context/skills/order 定义字段的校验口径', () => {
  const mk = (stage) => validateWorkflowDefinition({ id: 'r1', name: 'n', stages: [{ id: 'S0', prompt: 'p', ...stage }] })
  const editor = mk({ role: 'editor', thinkingEffort: 'high', context: 'full', skills: ['a', 'a', 'b'] })
  assert.equal(editor.ok, true, editor.errors.join('；'))
  assert.equal(editor.definition.stages[0].role, 'editor')
  assert.equal(editor.definition.stages[0].thinkingEffort, 'high')
  assert.equal(editor.definition.stages[0].context, 'full')
  assert.deepEqual(editor.definition.stages[0].skills, ['a', 'b'], '技能名去重')
  // 写手必须给主编单引用
  assert.equal(mk({ role: 'writer' }).ok, false)
  assert.match(mk({ role: 'writer' }).errors.join('；'), /role:'writer' 必须给 order/u)
  const writer = mk({ role: 'writer', order: 'S4.8.rhythm', skills: ['story-master-writer'] })
  assert.equal(writer.ok, true, writer.errors.join('；'))
  assert.equal(writer.definition.stages[0].order, 'S4.8.rhythm')
  // 主编必须 high 思考档（文艺审美在主编段完成）
  assert.equal(mk({ role: 'editor' }).ok, false)
  assert.match(mk({ role: 'editor', thinkingEffort: 'low' }).errors.join('；'), /thinkingEffort:'high'/u)
  // 非法值要报清楚
  assert.match(mk({ role: 'god' }).errors.join('；'), /role 只能是 editor／writer/u)
  assert.match(mk({ thinkingEffort: 'max' }).errors.join('；'), /thinkingEffort 只能是/u)
  assert.match(mk({ context: 'half' }).errors.join('；'), /context 目前只支持 'full'/u)
  assert.match(mk({ skills: 'editor-in-chief' }).errors.join('；'), /skills 必须是技能名数组/u)
})

test('OS-322：temperature 是 stage 定义数据（0–2），越界与非数字都拒收', () => {
  const mk = (stage) => validateWorkflowDefinition({ id: 'r1', name: 'n', stages: [{ id: 'S0', prompt: 'p', ...stage }] })
  assert.equal(mk({ temperature: 0.2 }).ok, true)
  assert.equal(mk({ temperature: 0.2 }).definition.stages[0].temperature, 0.2)
  assert.equal(mk({ temperature: 1.1 }).definition.stages[0].temperature, 1.1)
  assert.equal(mk({ temperature: 2 }).definition.stages[0].temperature, 2)
  assert.match(mk({ temperature: -0.1 }).errors.join('；'), /temperature 必须是 0–2/u)
  assert.match(mk({ temperature: 2.1 }).errors.join('；'), /temperature 必须是 0–2/u)
  assert.match(mk({ temperature: 'hot' }).errors.join('；'), /temperature 必须是 0–2/u)
  const def = C.defaultWorkflow()
  const byId = Object.fromEntries(def.stages.map((s) => [s.id, s.temperature]))
  assert.equal(byId.S0, 0.2, '证据/选题层低温')
  assert.equal(byId.S2, 0.2, '研究层低温')
  assert.equal(byId['S4.8'], 0.5, '主编判断居中')
  assert.equal(byId.S5, 1.1, '写手落笔高温')
})

test('OS-305：contract 可写 true（默认 reference）或 {mode}；mode 写错/写非对象直接拒', () => {
  const base = () => ({
    spec: WORKFLOW_DEF_SPEC,
    id: 'contract-live',
    name: '契约模式试验',
    stages: [{ id: 'P1', label: '成稿', prompt: '写正文', contract: { mode: 'lock' } }]
  })
  const ok = validateWorkflowDefinition(base())
  assert.equal(ok.ok, true, ok.errors.join('；'))
  assert.deepEqual(ok.definition.stages[0].contract, { mode: 'lock' })

  const def = validateWorkflowDefinition({
    ...base(),
    stages: [{ id: 'P1', label: '成稿', prompt: '写正文', contract: {} }]
  })
  assert.equal(def.ok, true, def.errors.join('；'))
  assert.deepEqual(def.definition.stages[0].contract, { mode: 'reference' }, '对象缺 mode 归一成 reference')

  const badMode = validateWorkflowDefinition({
    ...base(),
    stages: [{ id: 'P1', label: '成稿', prompt: '写正文', contract: { mode: '自由写' } }]
  })
  assert.equal(badMode.ok, false)
  assert.match(badMode.errors.join('；'), /contract\.mode 只能是 reference／lock/u)

  const badShape = validateWorkflowDefinition({
    ...base(),
    stages: [{ id: 'P1', label: '成稿', prompt: '写正文', contract: 'lock' }]
  })
  assert.equal(badShape.ok, false)
  assert.match(badShape.errors.join('；'), /contract 只能是 true 或 \{mode/u)
})

test('OS-305：prose.render 步骤说明写明 mode（reference 默认＝素材可改写；lock＝纯滤镜）', () => {
  assert.match(STEP_USE_NOTES['prose.render'], /reference/u)
  assert.match(STEP_USE_NOTES['prose.render'], /lock/u)
  assert.match(STEP_USE_NOTES['prose.render'], /素材可改写/u)
})


test('OS-306：normalizeLiterary 归一（文字／对象／全空回 null／坏类型抛错）', () => {
  assert.deepEqual(normalizeLiterary('八成陈述，一成留白，一成深入'), { brief: '八成陈述，一成留白，一成深入', pacing: '', devices: [] })
  assert.deepEqual(
    normalizeLiterary({ brief: '克制', pacing: '80/10/10', devices: ['转场用物象接', '对抗用留白', ''] }),
    { brief: '克制', pacing: '80/10/10', devices: ['转场用物象接', '对抗用留白'] }
  )
  assert.equal(normalizeLiterary(null), null)
  assert.equal(normalizeLiterary(''), null)
  assert.equal(normalizeLiterary({ brief: '', devices: [] }), null)
  assert.throws(() => normalizeLiterary(42), /literary 只能是文字或对象/u)
  assert.throws(() => normalizeLiterary(['x']), /literary 只能是文字或对象/u)
})

test('OS-306：inject 支持 at:each／by:beat／guide（按拍区间筛条目，写成写法指导不是兑现清单）', () => {
  const checked = validateWorkflowDefinition({
    spec: WORKFLOW_DEF_SPEC,
    id: 'inject-each',
    name: '节奏注入',
    stages: [{
      id: 'S5', label: '成稿', prompt: '写', sections: 3,
      inject: [{ from: 'S4.8.rhythm.beats', at: 'each', by: 'beat', guide: true, title: '本节节奏单', fields: ['treatment', 'note'] }]
    }]
  })
  assert.equal(checked.ok, true, checked.errors.join('；'))
  const inject = checked.definition.stages[0].inject[0]
  assert.equal(inject.at, 'each')
  assert.equal(inject.by, 'beat')
  assert.equal(inject.guide, true)
  assert.equal(injectionApplies(inject, 1, 3), true, 'each 每节都落')
  assert.equal(injectionApplies(inject, 2, 3), true)
  const beats = [
    { i: 1, treatment: '留白', note: '只写动作' },
    { i: 2, treatment: '陈述', note: '直叙' },
    { i: 3, treatment: '深入', note: '特写鱼眼白' }
  ]
  const first = renderInjection(inject, beats, { part: 1, sections: 3, range: { from: 1, to: 1 } })
  assert.match(first, /^【本节节奏单（第 1\/3 节，覆盖拍 1–1）】/u)
  assert.match(first, /- 拍 1｜treatment 留白；note 只写动作/u)
  assert.equal(first.includes('拍 2｜'), false, '别的拍的条目不许混进本节')
  const last = renderInjection(inject, beats, { part: 3, sections: 3, range: { from: 3, to: 3 } })
  assert.match(last, /- 拍 3｜treatment 深入/u)
  assert.equal(/必须把下面|不许留到别的节/u.test(first), false, 'guide 不写成「必须摊进正文」的兑现清单')
  // 空区间（没有命中拍）不出文本——不拿标题假装给了节奏
  assert.equal(renderInjection(inject, beats, { part: 2, sections: 3, range: { from: 5, to: 6 } }), '')
  const bad = validateWorkflowDefinition({
    spec: WORKFLOW_DEF_SPEC, id: 'inject-bad', name: '坏注入',
    stages: [{ id: 'S5', prompt: 'x', inject: [{ from: 'a', by: 'page' }] }]
  })
  assert.equal(bad.ok, false)
  assert.match(bad.errors.join('；'), /by 目前只支持 'beat'/u)
})

test('OS-309：写手 revise 字段（改稿轮）校验——只允许 writer，轮数 1–2，effort 合法', () => {
  const mk = (stage) => validateWorkflowDefinition({ id: 'rv1', name: 'n', stages: [{ id: 'S5', prompt: '写', role: 'writer', order: 'S4.8.rhythm', ...stage }] })
  const plain = mk({ revise: true })
  assert.equal(plain.ok, true, plain.errors.join('；'))
  assert.deepEqual(plain.definition.stages[0].revise, { rounds: 1, effort: '' })
  const obj = mk({ revise: { rounds: 2, effort: 'high' } })
  assert.equal(obj.ok, true, obj.errors.join('；'))
  assert.deepEqual(obj.definition.stages[0].revise, { rounds: 2, effort: 'high' })
  assert.match(mk({ revise: { rounds: 3 } }).errors.join('；'), /revise\.rounds 只能是 1–2/u)
  assert.match(mk({ revise: { rounds: 0 } }).errors.join('；'), /revise\.rounds 只能是 1–2/u)
  assert.match(mk({ revise: { effort: 'max' } }).errors.join('；'), /revise\.effort 只能是/u)
  assert.match(mk({ revise: { turns: 3 } }).errors.join('；'), /revise 只认 rounds／effort/u)
  assert.match(mk({ revise: 'yes' }).errors.join('；'), /revise 只能是 true 或/u)
  // 只允许写手段：主编或普通提示词段写 revise 必须报错（避免写了个字段却被静默忽略）
  const editor = validateWorkflowDefinition({ id: 'rv2', name: 'n', stages: [{ id: 'S4.8', prompt: '定调', role: 'editor', thinkingEffort: 'high', revise: true }] })
  assert.equal(editor.ok, false)
  assert.match(editor.errors.join('；'), /revise 只适用于 role:'writer'/u)
})

test('OS-310：写手 review 字段（主编读稿回批）校验——只允许 writer，至多 1–3 条，effort 合法', () => {
  const mk = (stage) => validateWorkflowDefinition({ id: 'rw1', name: 'n', stages: [{ id: 'S5', prompt: '写', role: 'writer', order: 'S4.8.rhythm', ...stage }] })
  const plain = mk({ review: true })
  assert.equal(plain.ok, true, plain.errors.join('；'))
  assert.deepEqual(plain.definition.stages[0].review, { annotations: 3, effort: '' })
  const obj = mk({ review: { annotations: 2, effort: 'high' } })
  assert.equal(obj.ok, true, obj.errors.join('；'))
  assert.deepEqual(obj.definition.stages[0].review, { annotations: 2, effort: 'high' })
  assert.match(mk({ review: { annotations: 4 } }).errors.join('；'), /review\.annotations 只能是 1–3/u)
  assert.match(mk({ review: { annotations: 0 } }).errors.join('；'), /review\.annotations 只能是 1–3/u)
  assert.match(mk({ review: { effort: 'max' } }).errors.join('；'), /review\.effort 只能是/u)
  assert.match(mk({ review: { rounds: 2 } }).errors.join('；'), /review 只认 annotations／effort/u)
  assert.match(mk({ review: 'yes' }).errors.join('；'), /review 只能是 true 或/u)
  const editor = validateWorkflowDefinition({ id: 'rw2', name: 'n', stages: [{ id: 'S4.8', prompt: '定调', role: 'editor', thinkingEffort: 'high', review: true }] })
  assert.equal(editor.ok, false)
  assert.match(editor.errors.join('；'), /review 只适用于 role:'writer'/u)
})

test('OS-326：作者参数面板归一——缺省补默认、部分字段可给、未知键与越界都抛错', () => {
  assert.deepEqual(normalizeWorkflowParams(undefined), { ...WORKFLOW_PARAM_DEFAULTS })
  assert.deepEqual(normalizeWorkflowParams({}), { person: 'first', seriousness: 50, divergence: 50, restraint: 50, pace: 50 })
  assert.deepEqual(
    normalizeWorkflowParams({ person: 'third-limited', seriousness: 80, divergence: 20 }),
    { person: 'third-limited', seriousness: 80, divergence: 20, restraint: 50, pace: 50 },
    '只给部分指数，其余补齐默认'
  )
  assert.equal(normalizeWorkflowParams({ seriousness: 33.6 }).seriousness, 34, '指数取整')
  assert.throws(() => normalizeWorkflowParams(42), /params 只能是对象/u)
  assert.throws(() => normalizeWorkflowParams({ person: 'second' }), /params\.person 只能是 first／third-limited／third-omniscient/u)
  assert.throws(() => normalizeWorkflowParams({ seriousness: 101 }), /params\.seriousness 必须是 0–100/u)
  assert.throws(() => normalizeWorkflowParams({ divergence: -1 }), /params\.divergence 必须是 0–100/u)
  assert.throws(() => normalizeWorkflowParams({ pace: 'fast' }), /params\.pace 必须是 0–100/u)
  assert.throws(() => normalizeWorkflowParams({ temperature: 0.7 }), /params 不认字段 temperature/u, '温度是内部参数，不进作者面板')
})

test('OS-326：四个指数换算内部温度——严肃/克制越高越冷，发散/推进越高越热，默认全 50 不动基准', () => {
  const writer = { id: 'S5', role: 'writer', temperature: 1.1 }
  const editor = { id: 'S4.8', role: 'editor', temperature: 0.5 }
  const evidence = { id: 'S2', temperature: 0.2 }
  assert.equal(paramsTemperatureOffset(undefined), 0)
  assert.equal(resolveStageTemperature(writer, undefined), 1.1, '默认参数不改 OS-322 的分层')
  assert.equal(resolveStageTemperature(editor, undefined), 0.5)
  assert.equal(resolveStageTemperature(evidence, undefined), 0.2)

  const strict = normalizeWorkflowParams({ seriousness: 100, divergence: 0, restraint: 100, pace: 0 })
  const loose = normalizeWorkflowParams({ seriousness: 0, divergence: 100, restraint: 0, pace: 100 })
  assert.ok(paramsTemperatureOffset(strict) < paramsTemperatureOffset(loose))
  assert.ok(resolveStageTemperature(writer, strict) < 1.1, '严肃/严谨/白描/慢镜把写手温度压下去')
  assert.ok(resolveStageTemperature(writer, loose) > 1.1, '口语/天马行空/直给/快刀把写手温度抬上去')
  assert.equal(resolveStageTemperature(writer, strict), 0.65, '1.1 - 0.45，夹在 0–2')
  assert.equal(resolveStageTemperature(writer, loose), 1.55)
  assert.equal(resolveStageTemperature({ id: 'X', temperature: 2 }, loose), 2, '上限仍夹在 2')
  assert.equal(resolveStageTemperature({ id: 'X', temperature: 0.1 }, strict), 0, '下限仍夹在 0')
  // 没写 temperature 的自定义定义按角色回退（与 OS-322 的默认分层一致）
  assert.equal(resolveStageTemperature({ id: 'S5', role: 'writer' }, undefined), 1.1)
  assert.equal(resolveStageTemperature({ id: 'S4.8', role: 'editor' }, undefined), 0.5)
  assert.equal(resolveStageTemperature({ id: 'P1' }, undefined), 0.2)
})

test('OS-326：写手逐节动态温度——深入/转场升温、留白降温，发散指数越高摆幅越大', () => {
  const writer = { id: 'S5', role: 'writer', temperature: 1.1 }
  const deep = resolveSectionTemperature(writer, undefined, { beats: [{ treatment: '深入' }, { treatment: '深入' }] })
  const plain = resolveSectionTemperature(writer, undefined, { beats: [{ treatment: '陈述' }, { treatment: '陈述' }] })
  const blank = resolveSectionTemperature(writer, undefined, { beats: [{ treatment: '留白' }, { treatment: '留白' }] })
  assert.equal(plain, 1.1, '陈述不动温度')
  assert.ok(deep > plain && plain > blank, '同一个写手段在不同拍子组合下温度不同')

  const calm = normalizeWorkflowParams({ divergence: 0 })
  const wild = normalizeWorkflowParams({ divergence: 100 })
  const delta = (p) => resolveSectionTemperature(writer, p, { beats: [{ treatment: '深入' }] }) - resolveStageTemperature(writer, p)
  assert.ok(Math.abs(delta(wild)) > Math.abs(delta(calm)), '发散越高，逐节摆动越大')
  assert.equal(resolveSectionTemperature(writer, undefined, { beats: [] }), 1.1, '没有拍子就回基准')
})

test('OS-326：参数面板注入文案——人称起点定死、四个指数可读、温度只说明内部换算', () => {
  const p = normalizeWorkflowParams({ person: 'third-limited', seriousness: 80, divergence: 20 })
  const brief = renderWorkflowParamsBrief(p)
  assert.match(brief, /【作者参数（起点定死，全篇照此）】/u)
  assert.match(brief, /人称：第三人称限知/u)
  assert.match(brief, /由这一项定死，不随温度或段落变化/u)
  assert.match(brief, /严肃指数 80\/100：偏高→庄重正式/u)
  assert.match(brief, /发散指数 20\/100：偏低→严谨、细节闭环/u)
  assert.match(brief, /克制指数 50\/100：均衡/u)
  assert.match(brief, /推进指数 50\/100：均衡/u)
  assert.match(brief, /由运行时换算成内部温度/u)
  assert.equal(/temperature\s*[=:]\s*[\d.]/u.test(brief), false, '文案不把裸温度数字丢给作者看')
  assert.equal(describeParamIndex('seriousness', 65).side.startsWith('均衡'), true)
  assert.equal(describeParamIndex('unknown', 50), null)
})

/* ── OS-327／OS-329：选题前「种子→扩散→收束」＋交互式分岔 ───────────────────────── */

test('OS-329：种子→扩散 3–5 条（最亮的一下）→收束；作者参与分岔只沿作者方向写实', () => {
  assert.equal(exploreCandidateCount(undefined), 4, '默认发散 50 摆 4 条')
  assert.equal(exploreCandidateCount({ divergence: 0 }), 3)
  assert.equal(exploreCandidateCount({ divergence: 100 }), 5, '上限收到 5 条（3–5，宁缺毋滥）')
  assert.ok(exploreCandidateCount({ divergence: 90 }) >= exploreCandidateCount({ divergence: 20 }))

  const defaultBrief = renderExploreBrief(undefined)
  assert.match(defaultBrief, /【这一题怎么想（发散指数 50\/100/u)
  assert.match(defaultBrief, /先找题目里最扎你的一下/u)
  assert.match(defaultBrief, /扩散出 4 条互不相同的走向/u)
  assert.match(defaultBrief, /spark 最亮的那一下/u)
  assert.match(defaultBrief, /最亮的一下/u)
  assert.match(defaultBrief, /不写「最容易塌在哪」/u)
  assert.match(defaultBrief, /我想不想看这一幕/u)
  assert.match(defaultBrief, /读者定位不能当否决票/u)
  assert.match(defaultBrief, /pick\.merged/u)
  assert.match(defaultBrief, /pick\.nearMiss/u)
  assert.equal(/temperature\s*[=:]\s*[\d.]/u.test(defaultBrief), false, '不把裸温度丢给作者/模型')

  const wild = renderExploreBrief({ divergence: 95 })
  assert.match(wild, /扩散出 5 条/u)
  assert.match(wild, /发散指数偏高/u)
  const tight = renderExploreBrief({ divergence: 0 })
  assert.match(tight, /扩散出 3 条/u)
  assert.match(tight, /发散指数偏低/u)

  assert.equal(normalizeIdeation(undefined), null)
  assert.deepEqual(
    normalizeIdeation({ label: 'C 活剑靶', direction: '主角是活剑靶', notes: '多点心里话' }),
    { label: 'C 活剑靶', direction: '主角是活剑靶', notes: '多点心里话' }
  )
  assert.throws(() => normalizeIdeation({ direction: '' }), /direction 必填/u)
  assert.throws(() => normalizeIdeation({ direction: 'x', foo: 1 }), /不认字段 foo/u)
  assert.throws(() => normalizeIdeation({ direction: 1 }), /必须是文字/u)

  const withUser = renderExploreBrief({ divergence: 95 }, { label: 'C 活剑靶', direction: '主角是活剑靶', notes: '多点心里话' })
  assert.match(withUser, /【作者已参与分岔/u)
  assert.match(withUser, /作者选定的灵感：主角是活剑靶/u)
  assert.match(withUser, /作者补充的细节（必须落进去）：多点心里话/u)
  assert.match(withUser, /不要再摆别的候选/u)
  assert.equal(withUser.includes('扩散出 5 条'), false, '作者已选时不重新摆开')
  assert.match(renderIdeationBrief({ direction: '某一走向' }), /某一走向/u)
})
