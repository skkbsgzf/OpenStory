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
  // OS-303：v4 十段＋三道内容闸（S4.6 插叙配对／S5.4 计划兑现／S5.6 爽点兑现）；OS-306 加 S4.8 主编单；OS-308 默认去掉可读性闸 S5.5；OS-320c 加选题 S0.5（十四段）。
  stageIds: ['S0', 'S0.5', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S4.8', 'S5', 'S5.4', 'S5.6', 'S6']
})

const CUSTOM = Object.freeze({
  id: 'combo-1',
  name: '两步组合',
  builtin: false,
  source: 'library',
  stageIds: ['P1', 'P2']
})

const ALL_IDS = ['S0', 'S0.5', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S4.8', 'S5', 'S5.4', 'S5.6', 'S6']

test('workflowViews：没有定义可读时退回内置十四段（v4＋选题＋三道内容闸＋主编单，不含可读性闸），仍能起跑', () => {
  const html = workflowHtml({ root: '/lib/a', definitions: [], record: null })
  for (const id of ALL_IDS) assert.ok(html.includes('>' + id + '<'), id + ' 段没画出来')
  assert.ok(html.includes('读不到定义'), '定义为空要说清楚，不许假装有')
  assert.ok(html.includes('data-wf="start"'))
})

test('workflowViews：按当前定义的阶段表画进度（自定义段不再被 S0–S6 顶掉）', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN, CUSTOM],
    record: { definitionId: 'combo-1', status: 'done', stages: [{ id: 'P1', status: 'passed', notes: [] }] }
  })
  assert.ok(html.includes('>P1<') && html.includes('>P2<'), '自定义阶段要照定义画')
  assert.equal(html.includes('>S0<'), false, '不该把内置七段又画一遍')
  assert.ok(html.includes('已产出'), '产出与否要说清，不许显示 0 分假读数')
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

test('workflowViews：跑动中禁用起跑按钮，未产出照实说但不拦路', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN],
    busy: true,
    record: { definitionId: 'craft-default', status: 'running', stages: [{ id: 'S5', status: 'failed', notes: ['没有可解析产物'] }], summary: { done: false, passed: 12, total: 13, failedStages: ['S5'] } }
  })
  assert.ok(html.includes('data-wf="start" disabled'))
  assert.ok(html.includes('wf-failed'))
  assert.ok(html.includes('未产出：没有可解析产物'))
  assert.ok(html.includes('已交付 12/13'))
  assert.ok(html.includes('未产出：S5'))
  assert.ok(html.includes('流程只计产出与遵循度：不看字数、不设阈值'))
  assert.equal(html.includes('degraded'), false)
  assert.equal(html.includes('form 40'), false)
})

// ── OS-301：定义编辑器（界面上改 JSON，不再只能手放文件）──────────────────────

test('workflowViews：编辑器在，内置定义要先「拷一份」才不会白改', () => {
  const html = workflowHtml({ root: '/lib/a', definitions: [BUILTIN, CUSTOM], record: { definitionId: 'craft-default', stages: [] } })
  assert.ok(html.includes('data-wf-editor'), '编辑器块要在')
  assert.ok(html.includes('id="wf-json"'), 'JSON 文本框要在')
  assert.ok(html.includes('data-wf="load"') && html.includes('data-wf="save"') && html.includes('data-wf="template"'))
  assert.ok(html.includes('当前是内置定义：保存会失败，请先拷一份'), '内置只读必须提前说，不许等保存失败才说')
  assert.ok(html.includes('id="wf-json-error"'), '错误回显位置要留好')
  // 编辑器自己也有一个来源下拉，不能和「跑哪条」那个混成一个
  assert.ok(html.includes('id="wf-edit-source"') && html.includes('id="wf-definition"'))
})

test('workflowViews：选中库内定义时不提示「内置只读」（提示要跟着当前定义走）', () => {
  const html = workflowHtml({ root: '/lib/a', definitions: [BUILTIN, CUSTOM], record: { definitionId: 'combo-1', stages: [] } })
  assert.equal(html.includes('请先拷一份'), false)
})

// ── OS-320b：闸段的读数是遵循度复核 notes，不打分、不显示 form/craft ────────────

test('workflowViews：闸段显示「遵循度复核：N 条提示（首条摘要）」，不显示 form/craft', () => {
  const html = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN],
    record: {
      definitionId: 'craft-default',
      status: 'done',
      stages: [
        { id: 'S4.6', status: 'passed', review: { id: 'flashbackPaired', ok: false, notes: ['第 2 拍的插叙没写金额或数量（flashback.amount）', '第 3 拍缺回击'] }, notes: [] },
        { id: 'S5.6', status: 'passed', review: { id: 'payoffLanded', ok: true, notes: [] }, notes: [] }
      ],
      summary: { done: true, passed: 13, total: 13, failedStages: [] }
    }
  })
  assert.ok(html.includes('遵循度复核：2 条提示'), '闸要把复核条数说清')
  assert.ok(html.includes('遵循度复核：0 条提示'), '复核无提示也要照实显示')
  assert.ok(html.includes('第 2 拍的插叙没写金额'), '摘要要带一句原因，不能只给数字')
  assert.ok(html.includes('已交付 13/13'))
  assert.equal(html.includes('form 100'), false, '闸不是靠打磨分数过关的，别混成 form/craft')
  assert.equal(html.includes('degraded'), false)
  assert.equal(html.includes('软指标'), false)
})

// ── OS-326：作者参数面板（人称起点定死＋四个指数）────────────────────────────

test('OS-326：参数面板渲染人称与四个指数；有记录时按 record.input.params 回显', () => {
  const plain = workflowHtml({ root: '/lib/a', definitions: [BUILTIN], record: null })
  assert.ok(plain.includes('id="wf-person"'), '人称下拉要在')
  assert.ok(plain.includes('<option value="first" selected>第一人称</option>'), '默认人称第一人称')
  for (const [key, label] of [['seriousness', '严肃指数'], ['divergence', '发散指数'], ['restraint', '克制指数'], ['pace', '推进指数']]) {
    assert.ok(plain.includes('id="wf-' + key + '"'), key + ' 滑块要在')
    assert.ok(plain.includes(label), label + ' 标签要在')
    assert.ok(plain.includes('id="wf-' + key + '-val">50</output>'), key + ' 默认 50 要回显')
  }
  assert.match(plain, /温度/u)
  assert.match(plain, /作者只看指数/u)

  const filled = workflowHtml({
    root: '/lib/a',
    definitions: [BUILTIN],
    record: {
      definitionId: 'craft-default',
      status: 'done',
      stages: [],
      input: { params: { person: 'third-limited', seriousness: 80, divergence: 20, restraint: 65, pace: 35 } }
    }
  })
  assert.ok(filled.includes('<option value="third-limited" selected>第三人称限知</option>'))
  assert.ok(filled.includes('id="wf-seriousness" data-wf-index="1" type="range" min="0" max="100" step="5" value="80"'))
  assert.ok(filled.includes('id="wf-divergence" data-wf-index="1" type="range" min="0" max="100" step="5" value="20"'))
  assert.ok(filled.includes('id="wf-seriousness-val">80</output>'))
  assert.ok(filled.includes('id="wf-pace-val">35</output>'))
})
