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
  GATES,
  GATE_NOTES,
  resolveRef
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

test('workflowSpec：内置定义过校验，十三段且五道闸都是闸段', () => {
  const raw = C.defaultWorkflow()
  const checked = validateWorkflowDefinition(raw)
  assert.equal(checked.ok, true, checked.errors.join('；'))
  assert.equal(checked.definition.spec, WORKFLOW_DEF_SPEC)
  assert.equal(checked.definition.id, C.defaultWorkflowId())
  assert.deepEqual(stageIdsOf(checked.definition), ['S0', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S5', 'S5.4', 'S5.5', 'S5.6', 'S6'])
  // S5 必须挂渲染契约：不挂＝第 ② 层被绕过，craft 恒 0（OS-290 的教训）
  const s5 = checked.definition.stages.find((stage) => stage.id === 'S5')
  assert.equal(s5.contract, true, 'S5 必须 contract:true，否则它不读 prose.render')
  assert.equal(s5.sections, 18, 'OS-303：双线交替要更多小节，18 节')
  const s4 = checked.definition.stages.find((stage) => stage.id === 'S4')
  // OS-303：每拍多了 flashback／payoff，分 2 节时真跑撞 provider 120s 上限 → 分 3 节（每发 4 拍）
  assert.equal(s4.split, 3)
  // 两道闸必须是闸段，不能退化成提示词段（让模型自查＝没有闸）
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S4.5').gate, 'firstMention')
  assert.equal(checked.definition.stages.find((stage) => stage.id === 'S5.5').gate, 'readability')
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
})
