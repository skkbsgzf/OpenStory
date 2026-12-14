/**
 * OS-297：创作流水线面板跟着**工作流定义**走，不写死七段。
 *
 * 这条用例守的是「任意能力组合」在界面上不被焊死：
 * 作者在库内/指定目录放了一份自定义定义（比如 P1/P2 两步），
 * 面板必须按那份定义列阶段，而不是照旧画 S0–S6。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { workflowHtml } from '../public/views/workflowViews.mjs'

const BUILTIN = Object.freeze({
  id: 'craft-default',
  name: '创作流水线（默认）',
  builtin: true,
  source: 'builtin',
  stageIds: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6']
})

const CUSTOM = Object.freeze({
  id: 'combo-1',
  name: '两步组合',
  builtin: false,
  source: 'library',
  stageIds: ['P1', 'P2']
})

test('workflowViews：没有定义可读时退回内置七段，仍能起跑', () => {
  const html = workflowHtml({ root: '/lib/a', definitions: [], record: null })
  for (const id of ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6']) assert.ok(html.includes('>' + id + '<'), id + ' 段没画出来')
  assert.ok(html.includes('读不到定义'), '定义为空要说清楚，不许假装有')
  assert.ok(html.includes('data-wf="start"'))
})

test('workflowViews：按当前定义的阶段表画进度（自定义段不再被 S0–S6 顶掉）', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN, CUSTOM],
    record: { definitionId: 'combo-1', status: 'done', stages: [{ id: 'P1', score: { form: 0, craft: 0, scored: false } }] }
  })
  assert.ok(html.includes('>P1<') && html.includes('>P2<'), '自定义阶段要照定义画')
  assert.equal(html.includes('>S0<'), false, '不该把内置七段又画一遍')
  assert.ok(html.includes('已跑（此段无打分口径）'), '无打分口径的段要说清，不许显示 0 分假读数')
  assert.ok(html.includes('value="combo-1" selected'), '下拉要选中当前定义')
})

test('workflowViews：下拉列出两路来源，坏定义直接在选项里点名', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN, { id: 'bad-1', name: 'bad-1', builtin: false, source: 'library', stageIds: [], error: 'stages 至少要有一段' }],
    record: null
  })
  assert.ok(html.includes('（内置）'))
  assert.ok(html.includes('（库内）'))
  assert.ok(html.includes('⚠'), '坏定义不许静默混进可选项')
  assert.ok(html.includes('stages 至少要有一段'))
})

test('workflowViews：落点如实告知（默认库内 vs 环境变量指定）', () => {
  const lib = workflowHtml({ root: '/lib/a', definitions: [BUILTIN], storage: { source: 'library', base: '/lib/a/.openstory' } })
  assert.ok(lib.includes('/lib/a/.openstory') && lib.includes('默认库内'))
  const env = workflowHtml({ root: '/lib/a', definitions: [BUILTIN], storage: { source: 'env', base: '/srv/wf-data' } })
  assert.ok(env.includes('/srv/wf-data') && env.includes('OPENSTORY_WORKFLOW_DIR'))
})

test('workflowViews：跑动中禁用起跑按钮，degraded 照实说但不拦路', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN],
    busy: true,
    record: { definitionId: 'craft-default', status: 'running', stages: [{ id: 'S5', score: { form: 40, craft: 20, degraded: true } }] }
  })
  assert.ok(html.includes('data-wf="start" disabled'))
  assert.ok(html.includes('wf-degraded'))
  assert.ok(html.includes('死线未达标（不阻塞）'))
})
