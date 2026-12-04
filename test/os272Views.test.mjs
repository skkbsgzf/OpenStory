/**
 * OS-272 前端专项：弧光检查（deduceArcHtml）与幽灵边下钻（cgGhostDetailHtml / cgToolbarHtml）。
 * 纯函数单测，内存夹具，不碰真库、不碰 DOM。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { deduceArcHtml } from '../public/views/deduceViews.mjs'
import { cgGhostDetailHtml, cgToolbarHtml, cgFreshCausalState } from '../public/views/causalGraphViews.mjs'

const esc = (v) => String(v ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
const text = (v) => (v === null || v === undefined ? '' : String(v))

/* ---------- B1 弧光检查 ---------- */

test('OS-272 deduceArcHtml：有 characterDelta 时显示「弧光」段与键值（中文友好键名，未知键原样）', () => {
  const html = deduceArcHtml({ characterDelta: { name: '林砚', role: '教头', emotion: '惊惧', relation: '师徒', goal: '查出真相', weirdKey: '原样保留' } }, { esc })
  assert.match(html, /<details class="ded-arc"/u, '可折叠段')
  assert.match(html, /弧光/u)
  for (const [label, value] of [['姓名', '林砚'], ['身份', '教头'], ['情绪', '惊惧'], ['关系', '师徒'], ['目标', '查出真相']]) {
    assert.match(html, new RegExp(label, 'u'), `键 ${label} 有中文友好名`)
    assert.ok(html.includes(value), `值 ${value} 完整出现`)
  }
  assert.match(html, /weirdKey/u, '未知键原样显示')
  assert.ok(html.includes('原样保留'))
  assert.equal(html, deduceArcHtml({ characterDelta: { name: '林砚', role: '教头', emotion: '惊惧', relation: '师徒', goal: '查出真相', weirdKey: '原样保留' } }, { esc }))
})

test('OS-272 deduceArcHtml：对象值 JSON.stringify 后截断，不撑破候选行', () => {
  const short = deduceArcHtml({ characterDelta: { state: { a: 1, b: [1, 2, 3] } } }, { esc })
  assert.ok(short.includes(esc('{"a":1,"b":[1,2,3]}')), '对象值 JSON.stringify 后转义输出')
  const long = deduceArcHtml({ characterDelta: { note: 'x'.repeat(200) } }, { esc })
  assert.match(long, /…/u, '超长值截断')
  assert.ok(!long.includes('x'.repeat(81)), '截断后不再保留原长串')
})

test('OS-272 deduceArcHtml：无字段 / null / 非对象显示「无增量记录」', () => {
  for (const candidate of [{}, { characterDelta: null }, { characterDelta: '不是对象' }, { characterDelta: 42 }]) {
    const html = deduceArcHtml(candidate, { esc })
    assert.match(html, /无增量记录/u)
    assert.match(html, /<details/u, '空态也要有可折叠容器，不空白')
  }
  assert.match(deduceArcHtml(undefined, { esc }), /无增量记录/u, '候选缺省也不报错')
})

test('OS-272 deduceArcHtml：空对象 / 空数组显示「无增量记录」', () => {
  assert.match(deduceArcHtml({ characterDelta: {} }, { esc }), /无增量记录/u)
  assert.match(deduceArcHtml({ characterDelta: [] }, { esc }), /无增量记录/u)
})

/* ---------- B2 幽灵边下钻 ---------- */

test('OS-272 cgGhostDetailHtml：三档中文名，text/reason 完整出现且不截断', () => {
  const cases = [
    ['world', '世界级拒', '我向鬼王借兵，连夜踏雪叩关', '这条走向引用了设定里根本不存在的实体与兵力'],
    ['pov', '视角级拒', '贵妃心想这汤里被人做了手脚，于是暗中换碗', '此刻主视角只闻到异香，并不知道汤被做过手脚'],
    ['author', '作者否决', '主角当场抽身离场，把烂摊子全丢给配角', '这条走向会让全书主线提前断掉，作者明确否决']
  ]
  for (const [tier, label, ghostText, reason] of cases) {
    const html = cgGhostDetailHtml({ id: 'gh-1', from: 'ev-1', tier, text: ghostText, reason, round: 7, anchored: true }, { esc })
    assert.match(html, /<div class="cg-ghost-detail-panel">/u)
    assert.match(html, new RegExp(label, 'u'), `${tier} 显示中文档位 ${label}`)
    assert.ok(html.includes(ghostText), `${tier}：候选文本完整出现`)
    assert.ok(html.includes(reason), `${tier}：理由完整出现`)
    assert.doesNotMatch(html, /…/u, `${tier}：不截断`)
    assert.doesNotMatch(html, /<button|data-action|onclick/u, `${tier}：只读，无按钮/写操作`)
  }
})

test('OS-272 cgGhostDetailHtml：空字段走空态文案（未知档位 / 无候选文本 / 无理由记录 / 未记拍）', () => {
  const html = cgGhostDetailHtml({ id: 'gh-2', tier: 'unknown', text: '', reason: null, round: undefined }, { esc })
  assert.match(html, /未知档位/u)
  assert.match(html, /（无候选文本）/u)
  assert.match(html, /（无理由记录）/u)
  assert.match(html, /未记拍/u)
  assert.doesNotMatch(html, /<button|data-action/u, '空态同样只读')
  assert.match(cgGhostDetailHtml(null, { esc }), /未知档位/u, 'ghost 缺省不报错')
})

test('OS-272 cgToolbarHtml 下钻：state.ghost 命中时用详情面板替换截断串，未命中保持空态', () => {
  const longText = '贵妃心想这汤里被人做了手脚，于是暗中换了一只碗，还吩咐贴身宫女把原来的汤碗收走'
  const longReason = '视角级拒：此刻主视角只闻到一股异香，并不知道汤被做过手脚，因此这条走向不能算作有效候选'
  const layout = {
    chapters: [1, 2, 3], windowLo: 1, windowHi: 3, ghostNote: false, hasCauses: true, nodes: [], edges: [],
    ghosts: [
      { id: 'gh-1', from: 'ev-1', tier: 'pov', text: longText, reason: longReason, round: 7, anchored: true, x: 150, y: 92 },
      { id: 'gh-2', from: '', tier: 'world', text: '另一条被筛候选', reason: '另一条理由', round: 8, anchored: false, x: 282, y: 92 }
    ]
  }
  const hit = cgToolbarHtml({ ...cgFreshCausalState(), ghost: 'gh-1' }, layout, { esc, text })
  assert.match(hit, /cg-ghost-detail-panel/u, '命中后下钻成详情面板')
  assert.match(hit, /视角级拒/u)
  assert.ok(hit.includes(longText), '完整候选文本出现（不再被 28 字截断）')
  assert.ok(hit.includes(longReason), '完整理由出现')
  assert.doesNotMatch(hit, /最近幽灵/u, '旧的「最近幽灵：…」截断串不再出现')

  const miss = cgToolbarHtml({ ...cgFreshCausalState(), ghost: 'not-exist' }, layout, { esc, text })
  assert.doesNotMatch(miss, /cg-ghost-detail-panel/u, '未命中保持空态')
  assert.doesNotMatch(miss, /最近幽灵/u)

  const none = cgToolbarHtml(cgFreshCausalState(), layout, { esc, text })
  assert.doesNotMatch(none, /cg-ghost-detail-panel/u, '未点幽灵保持原样')
  assert.doesNotMatch(none, /最近幽灵/u)
})
