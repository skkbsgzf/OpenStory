/**
 * OS-273：节奏调节闭环（功能配方）＋张力曲线接 fronts 时钟。
 *
 * 纪律（OS-169）：纯函数直接喂对象/图对象；接入面只走临时夹具＋桩上游（llmPort 截获），
 * 不连 8807、不碰 D:/Projects/** 与真实 LOCALAPPDATA。
 *
 * 覆盖七个验收点：
 *   ① 三夹具：连续铺垫→转折、连续压制→缓冲、正常分布空配方
 *   ② 配方不越权：limit/候选数不因配方改变，筛候选分支不读配方
 *   ③ 配方真进提示词：桩上游截获 system，断言「本拍功能配方」段内容＝计算结果
 *   ④ 张力曲线吃 fronts：clock value/max＋trace 夹具，曲线读数来自 fronts 而非恒值
 *   ⑤ 回退/混合：无推演数据回退文本情绪；混合按章拼接、图例标来源、接缝无 NaN
 *   ⑥ 面板：当前配方＋近 5 拍分布小条；无推演数据空态
 *   ⑦ 单一词表：配方只吃 OS-268 七功能枚举，不另造第二套
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'
import {
  DEDUCE_DRAMA_SYSTEM_PROMPT,
  RECIPE_WINDOW,
  RECIPE_COUNTER_THRESHOLD,
  functionDistribution,
  computeFunctionRecipe,
  recentFunctionRecipe,
  recipeText,
  dramaCandidates
} from '../src/modules/deduce/engine/candidates.mjs'
import { clockTensionCurve } from '../src/modules/deduce/engine/tensionCurve.mjs'
import { buildFactGraph } from '../src/modules/deduce/engine/factGraph.mjs'
import { presentTurn } from '../src/modules/deduce/engine/turn.mjs'
import { moduleById, runModule, __setFactGraphProvider } from '../public/analysisModules.mjs'
import { deduceRecipeHtml, deducePendingHtml } from '../public/views/deduceViews.mjs'

setFactHandles({
  store: factCapability['fact.store'],
  pack: factCapability['fact.pack'],
  domain: factCapability['fact.domain']
})

const FUNCTIONS = ['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物']
const OPTS = { functions: FUNCTIONS }

const PROPOSALS = { proposals: [
  { text: '我先问清眼前的动静', refs: [], function: '推进', cost: '' },
  { text: '灯光忽明忽暗，气氛紧了', refs: [], function: '转折', cost: '暴露位置' },
  { text: '我把注意力转向门口', refs: [], function: '缓冲', cost: '' },
  { text: '他终于说出那句话', refs: [], function: '人物', cost: '' }
] }

function stubPort(captured, replies = [JSON.stringify(PROPOSALS)]) {
  let n = 0
  return {
    complete: async (request) => {
      captured.push(request)
      return { text: replies[Math.min(n++, replies.length - 1)] }
    }
  }
}

/* ---------- ① 配方纯函数三夹具 ---------- */

test('OS-273 ① 连续 3 拍铺垫→推转折；连续 3 拍压制→推缓冲；正常分布空配方', () => {
  assert.equal(RECIPE_WINDOW, 5)
  assert.equal(RECIPE_COUNTER_THRESHOLD, 3)
  const paves = Array.from({ length: 3 }, (_, i) => ({ round: i + 1, function: '铺垫' }))
  assert.deepEqual(recentFunctionRecipe(paves, OPTS).recipe, { 转折: 1 }, '连续铺垫过密→转折')
  const oppress = Array.from({ length: 4 }, (_, i) => ({ round: i + 1, function: '压制' }))
  assert.deepEqual(recentFunctionRecipe(oppress, OPTS).recipe, { 缓冲: 1 }, '压制过久→缓冲')
  assert.deepEqual(computeFunctionRecipe({ 推进: 2, 转折: 1, 揭示: 1, 人物: 1 }, OPTS), {}, '正常分布不纠偏')
  // 纯函数：同输入同输出；分布只数近 N 拍，第 6 拍以前的旧账不进窗口
  const six = [...Array.from({ length: 3 }, () => '铺垫'), ...Array.from({ length: 3 }, () => '推进')]
  assert.deepEqual(functionDistribution(six, OPTS), { 推进: 3, 转折: 0, 揭示: 0, 压制: 0, 缓冲: 0, 铺垫: 2, 人物: 0 })
  assert.deepEqual(recentFunctionRecipe(six.slice(-3), OPTS).recipe, {}, '最近 3 拍正常＝不纠偏')
  assert.deepEqual(computeFunctionRecipe({ 压制: 3 }, OPTS), computeFunctionRecipe({ 压制: 3 }, OPTS))
})

/* ---------- ② 配方不越权 ---------- */

test('OS-273 ② 配方只是建议：候选数与 limit 不因配方改变，筛候选分支不读配方', async () => {
  const run = async (recipe) => {
    const captured = []
    const state = { round: 1, aiActionsLeft: 8, functionRecipe: recipe, log: [] }
    return dramaCandidates({
      state, pov: '林砚', llmPort: stubPort(captured), seedPrompt: '', limit: 2,
      known: new Set(), sceneContext: { openHypotheses: [], present: [], locations: [], rules: [] }
    })
  }
  const plain = await run({})
  const steered = await run({ 转折: 1 })
  assert.equal(plain.candidates.length, 2)
  assert.equal(steered.candidates.length, 2, '注入配方后候选数不被硬限')
  assert.deepEqual(steered.candidates.map((item) => item.function), plain.candidates.map((item) => item.function), '功能分布不因配方被过滤')
  for (const limit of [1, 2, 4]) {
    const withRecipe = await dramaCandidates({
      state: { round: 1, aiActionsLeft: 8, functionRecipe: { 转折: 1 }, log: [] },
      pov: '林砚', llmPort: stubPort([]), seedPrompt: '', limit, known: new Set()
    })
    assert.equal(withRecipe.candidates.length, Math.min(limit, 4), 'limit 由调用方给定，不受配方影响')
  }
  const src = await readFile(fileURLToPath(new URL('../src/modules/deduce/engine/candidates.mjs', import.meta.url)), 'utf-8')
  const loop = src.slice(src.indexOf('for (let i = 0; i < proposes.length'), src.indexOf('return { candidates, rejected }'))
  assert.ok(loop.length > 0)
  assert.doesNotMatch(loop, /functionRecipe|recipeText|computeFunctionRecipe/u, '代码里没有按配方强制过滤候选的分支')
})

/* ---------- ③ 配方真进提示词（桩上游截获，不只看常量） ---------- */

test('OS-273 ③ 桩上游截获提议器 system：本拍功能配方段＝近 5 拍计算结果', async () => {
  const captured = []
  const state = {
    round: 3, aiActionsLeft: 8, fronts: [], knownExtra: [], functionRecipe: {},
    log: [
      { round: 1, kind: 'settle', function: '铺垫' },
      { round: 2, kind: 'settle', function: '铺垫' },
      { round: 3, kind: 'settle', function: '铺垫' }
    ]
  }
  const entries = [
    { schema: 'fact.data/v3', id: 'e1', layer: 'worldview', name: '雾港规则', slot: 'rules', status: 'adopted', definition: '雾起时不开船。' },
    { schema: 'fact.data/v3', id: 'e2', layer: 'character', name: '林砚', status: 'adopted', definition: '摆渡人。' }
  ]
  const turn = await presentTurn({ state, entries, pov: '林砚', llmPort: stubPort(captured), seed: 7 })
  assert.ok(turn.candidates.length >= 1)
  const computed = recentFunctionRecipe(state.log, OPTS).recipe
  assert.deepEqual(computed, { 转折: 1 })
  assert.deepEqual(state.functionRecipe, computed, '引擎自动把配方写进既有通道')
  const system = captured.find((request) => String(request?.system ?? '').includes('剧情推演提议器'))?.system ?? ''
  assert.ok(system.includes(DEDUCE_DRAMA_SYSTEM_PROMPT), 'system 用提议器 v2 常量')
  assert.match(system, /本拍功能配方/u)
  assert.ok(system.includes(`本拍功能配方：${recipeText(computed)}`), `system 内容＝计算结果：${system}`)
  assert.ok(system.includes('转折×1'), system)
  // 面板数据随局面卡出到视图调用面（不另建传输链）
  assert.deepEqual(turn.sceneCard.functionRecipe, computed)
  assert.equal(turn.sceneCard.functionDistribution.铺垫, 3)
})

/* ---------- ④ 张力曲线吃 fronts ---------- */

function clockGraph() {
  const entries = [
    { schema: 'fact.data/v3', id: 'ev1', layer: 'plot', name: '第一拍事件', status: 'adopted', provenance: { chapters: [1] }, events: [{ round: 1, title: '第一拍事件' }] },
    { schema: 'fact.data/v3', id: 'ev2', layer: 'plot', name: '第二拍事件', status: 'adopted', provenance: { chapters: [2] }, events: [{ round: 2, title: '第二拍事件' }] }
  ]
  const fronts = [{
    id: 'front-poison', name: '毒宴', status: 'active', idleCount: 0,
    clocks: { impending: { value: 2, max: 6, filled: false, triggeredAtRound: null } },
    trace: [
      { atRound: 1, clock: 'impending', source: 'fate-fail', value: 1, filled: false, triggered: false },
      { atRound: 2, clock: 'impending', source: 'idle', value: 2, filled: false, triggered: false }
    ]
  }]
  return buildFactGraph({ entries, fronts })
}

/** 只有第 2 拍走格的夹具——用来验「文本区→推演区→文本区」的接缝。 */
function clockGraphSingle() {
  const entries = [
    { schema: 'fact.data/v3', id: 'ev1', layer: 'plot', name: '第一拍事件', status: 'adopted', provenance: { chapters: [1] }, events: [{ round: 1, title: '第一拍事件' }] },
    { schema: 'fact.data/v3', id: 'ev2', layer: 'plot', name: '第二拍事件', status: 'adopted', provenance: { chapters: [2] }, events: [{ round: 2, title: '第二拍事件' }] }
  ]
  const fronts = [{
    id: 'front-poison', name: '毒宴', status: 'active',
    clocks: { impending: { value: 2, max: 6, filled: false, triggeredAtRound: null } },
    trace: [{ atRound: 2, clock: 'impending', source: 'fate-fail', value: 2, filled: false, triggered: false }]
  }]
  return buildFactGraph({ entries, fronts })
}

test('OS-273 ④ clock value/max＋trace 夹具：曲线读数来自 fronts 而非恒值', async () => {
  const graph = clockGraph()
  assert.equal(graph.tensionCurve.points.length > 0, true, '图自带服务端张力投影')
  const curve = clockTensionCurve(graph)
  assert.deepEqual(curve.points, [
    { chapter: 1, tension: 17, source: 'deduce' },
    { chapter: 2, tension: 33, source: 'deduce' }
  ], `逐章张力应随 clocks 走格上升：${JSON.stringify(curve.points)}`)
  __setFactGraphProvider(null)
  const result = await runModule('plot-curve', { layout: {}, graph })
  assert.equal(result.mode, 'deduce')
  assert.equal(result.points[1].tension > result.points[0].tension, true, '读数不是恒值')
  assert.equal(result.points[0].source, 'deduce')
  const html = moduleById('plot-curve').render(result)
  assert.match(html, /推演区/u)
  assert.match(moduleById('plot-curve').render(result, { plot: true }), /fronts 时钟/u)
})

/* ---------- ⑤ 回退与混合 ---------- */

function textLayout(tensions = [40, 50, 60]) {
  return { stats: { charts: { curve: tensions.map((tension, i) => ({ chapter: i + 1, title: `第${i + 1}章`, tension, density: i + 2, emotion: '中性', function: '推进' })) } } }
}

test('OS-273 ⑤ 无推演数据回退文本情绪，标注来源', async () => {
  __setFactGraphProvider(null)
  const result = await runModule('plot-curve', { layout: textLayout() })
  assert.equal(result.mode, 'text')
  assert.deepEqual(result.points.map((point) => point.tension), [40, 50, 60])
  assert.equal(result.points[0].source, 'text')
  assert.match(result.notice, /无推演时钟数据/u)
  const html = moduleById('plot-curve').render(result)
  assert.match(html, /文本区/u)
  assert.match(html, /无推演时钟数据/u)
})

test('OS-273 ⑤ 混合按章拼接、图例标来源、接缝无 NaN', async () => {
  __setFactGraphProvider(null)
  const graph = clockGraphSingle()
  const result = await runModule('plot-curve', { layout: textLayout(), graph })
  assert.equal(result.mode, 'mixed')
  assert.equal(result.chapters, 3)
  assert.deepEqual(result.points.map((point) => point.source), ['text', 'mixed', 'text'])
  assert.deepEqual(result.points.map((point) => point.tension), [40, 33, 60], '第 2 章用 fronts 张力，其余用文本情绪')
  const segments = result.segments.map((segment) => `${segment.from}-${segment.to}:${segment.source}`)
  assert.deepEqual(segments, ['1-1:text', '2-2:mixed', '3-3:text'])
  assert.equal(JSON.stringify(result).includes('NaN'), false, '接缝无 NaN')
  for (const point of result.points) assert.equal(Number.isFinite(point.tension), true)
  const html = moduleById('plot-curve').render(result)
  assert.match(html, /文本区/u)
  assert.match(html, /混合/u)
})

/* ---------- ⑥ 面板 ---------- */

test('OS-273 ⑥ 面板显示当前配方与近 5 拍分布小条；无推演数据空态', () => {
  const html = deduceRecipeHtml({ sceneCard: { functionRecipe: { 转折: 1 }, functionDistribution: { 铺垫: 3, 推进: 2 } } })
  assert.match(html, /节奏配方/u)
  assert.match(html, /转折 ×1/u)
  assert.match(html, /近 5 拍功能分布/u)
  assert.match(html, /data-function="铺垫"/u)
  assert.match(html, /铺垫/u)
  const empty = deduceRecipeHtml({})
  assert.match(empty, /还没有推演数据/u)
  const pending = deducePendingHtml({ sceneCard: { functionRecipe: { 缓冲: 1 }, functionDistribution: { 压制: 3 } }, candidates: [], pov: '林砚' }, {})
  assert.match(pending, /缓冲 ×1/u)
})

/* ---------- ⑦ 单一词表 ---------- */

test('OS-273 ⑦ 配方分母只吃 OS-268 七功能枚举，不引入第二套词表', async () => {
  const src = await readFile(fileURLToPath(new URL('../src/modules/deduce/engine/candidates.mjs', import.meta.url)), 'utf-8')
  assert.equal(/function dramaticFunctions\(\)[\s\S]*?return \['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物'\]/u.test(src), true)
  // 非枚举输入不入分布，也不出配方
  const dist = functionDistribution(['推进', '不存在的功能', '铺垫', '铺垫', '铺垫'], OPTS)
  assert.equal(dist['不存在的功能'], undefined)
  assert.equal(dist.铺垫, 3)
  assert.deepEqual(computeFunctionRecipe(dist, OPTS), { 转折: 1 })
  // 对冲目标必须来自传入枚举；枚举里没有「转折」就不硬塞
  assert.deepEqual(computeFunctionRecipe({ 铺垫: 3 }, { functions: ['推进', '压制', '缓冲', '人物'] }), {})
})
