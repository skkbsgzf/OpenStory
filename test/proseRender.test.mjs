/**
 * 文学渲染契约（prose.render@1）用例。
 *
 * 钉死的不变量：
 *   ① 契约把「内容」和「文风」分开：内容来自事实链，文风限值由调用方注入；
 *   ② 提示词必须显式声明"只负责语言，不负责情节"（第 ② 层的存在理由）；
 *   ③ 内容兑现用 3-gram 覆盖做代理判定，低于阈值即失败；
 *   ④ 文风逐条比对 limits，违反即失败；
 *   ⑤ 未注入 measure 时只验内容，并如实说明"文风未判定"（不许假绿）；
 *   ⑥ 纯度：render.mjs 零 I/O、不 import 其他模块（边界四条 R-c 的反证）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { proseCapability } from '../src/modules/prose/index.mjs'
import { KERNEL_CAPABILITIES } from '../src/protocol/capabilityImplementations.mjs'

const R = proseCapability['prose.render']
const { buildRenderContract, checkRender } = R

const STYLE = {
  id: 'style-wangbuliao-baiyue',
  label: '白月光双向暗恋',
  limits: [
    { metric: 'avgSentence', min: 13, max: 26, desc: '句均 13–26' },
    { metric: 'exclaimPer1k', min: null, max: 6, desc: '感叹号 ≤6/千字' }
  ]
}
const BEATS = [
  { i: 1, function: '开局：六个格没有一格填我', prop: 'A4 哺乳记录表六个格' },
  { i: 2, function: '夜里把疼报成数字', prop: '三点零七左边十一分钟', cost: { level: 2, event: '辞职' } }
]

test('prose.render：能力已登记进 manifest 静态入口', () => {
  assert.equal(typeof buildRenderContract, 'function')
  assert.equal(typeof checkRender, 'function')
  assert.equal(R.RENDER_VERSION, 1)
  assert.ok(KERNEL_CAPABILITIES.proseRender, 'KERNEL_CAPABILITIES 必须有 proseRender 句柄')
  assert.equal(KERNEL_CAPABILITIES.proseRender.buildRenderContract, buildRenderContract)
})

test('契约：内容锁来自事实链，文风限值原样带入，三条例律都在', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.equal(c.content.locked.length, 2)
  assert.equal(c.content.locked[1].cost.event, '辞职', '不可逆代价必须进内容锁')
  assert.equal(c.style.id, STYLE.id)
  assert.equal(c.style.limits.length, 2)
  assert.deepEqual(c.rules, { contentIsFixed: true, styleOnly: true, singleStyle: true })
  assert.equal(c.content.minPropCoverage, 0.6)
})

test('提示词：必须声明"只负责语言，不负责情节"，并列出内容锁与文风', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.match(c.prompt, /只负责语言/u)
  assert.match(c.prompt, /不许新增事件/u)
  assert.match(c.prompt, /A4 哺乳记录表六个格/u, '物证要进提示')
  assert.match(c.prompt, /不可逆代价：辞职/u, '代价事件要进提示')
  assert.match(c.prompt, /句均 13–26/u, '文风限值要进提示')
})

test('checkRender：内容兑现达标 → ok', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。',
    contract: c,
    measure: () => ({ avgSentence: 15, exclaimPer1k: 0 })
  })
  assert.equal(r.ok, true, r.failures.join('｜'))
  assert.equal(r.content.coverage, 1)
  assert.equal(r.failures.length, 0)
})

test('checkRender：物证没落到正文 → 内容兑现失败，并点名是哪一拍', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '她今天心情不太好，坐着发呆。',
    contract: c,
    measure: () => ({ avgSentence: 15, exclaimPer1k: 0 })
  })
  assert.equal(r.ok, false)
  assert.match(r.failures.join('｜'), /内容兑现不足/u)
  assert.match(r.failures.join('｜'), /1,2|2,1|1|2/u, '要点名未落到的拍')
})

test('checkRender：文风越界（句均太短／感叹号过多）→ 失败并带实测值', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。',
    contract: c,
    measure: () => ({ avgSentence: 8, exclaimPer1k: 20 })
  })
  assert.equal(r.ok, false)
  const msg = r.failures.join('｜')
  assert.match(msg, /文风不符合/u)
  assert.match(msg, /avgSentence=8/u)
  assert.match(msg, /exclaimPer1k=20/u)
})

test('checkRender：未注入 measure → 只验内容，并如实说明文风未判定（不许假绿）', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。',
    contract: c
  })
  assert.equal(r.ok, true)
  assert.equal(r.style.length, 0)
  assert.match(r.notes.join('｜'), /未注入 measure/u)
})

test('checkRender：契约里没带物证 → 内容判定跳过，并如实说明', () => {
  const c = buildRenderContract({ beats: [{ i: 1, function: '只有功能没有物证' }], style: null })
  const r = checkRender({ text: '只有功能没有物证。', contract: c })
  assert.equal(r.content.coverage, 1)
  assert.match(r.notes.join('｜'), /没有带物证/u)
})

test('checkRender：忠实改写不算漏（契约"A4 横放的哺乳记录表"，正文"A4 纸横着印的"）', () => {
  // 判据：物证用「引号串／数字／n-gram」三路锚，改写只要锚还在就算落到。
  const c = buildRenderContract({
    beats: [{ i: 1, function: '开局', prop: 'A4 横放的哺乳记录表，六个格：日期、时间、左、右、毫升、间隔；压在婴儿监视器下面，只露出一个白边' }],
    style: null
  })
  const r = checkRender({
    text: 'A4 纸横着印的，六个格：日期、时间、左、右、毫升、间隔。纸压在婴儿监视器底下，只露出一个白边。',
    contract: c
  })
  assert.equal(r.ok, true, r.failures.join('｜'))
  assert.equal(r.content.beats[0].hit, true)
})

test('checkRender：引号物证以引号串为准（「晚上我自己」必须在正文里原样出现）', () => {
  const c = buildRenderContract({
    beats: [{ i: 2, function: '排班表', prop: '冰箱上的 A4 排班表，最下面一行铅笔字很轻：「晚上我自己。」' }],
    style: null
  })
  const miss = checkRender({ text: '冰箱上贴着一张排班表，最下面用铅笔写了几个字。', contract: c })
  assert.equal(miss.content.beats[0].hit, false, '引号串没原样出现，应当判漏')
  const ok = checkRender({ text: '冰箱上贴着排班表，最下面一行铅笔字：「晚上我自己。」', contract: c })
  assert.equal(ok.content.beats[0].hit, true, '引号串原样出现，应当判中')
})

test('纯度：render.mjs 零 I/O、不 import 其他模块（R-c 反证）', () => {
  const src = readFileSync(new URL('../src/modules/prose/render.mjs', import.meta.url), 'utf8')
  const imports = [...src.matchAll(/^import\s[^\n]*from\s+'([^']+)'/gmu)].map((m) => m[1])
  for (const spec of imports) {
    assert.ok(spec.startsWith('node:') || spec.startsWith('../../protocol/'), `render.mjs 只许 import node: 与 protocol，实见 ${spec}`)
  }
  for (const bad of ['readFile', 'readFileSync', 'writeFile', 'fetch(', 'child_process', 'spawn']) {
    assert.equal(src.includes(bad), false, `render.mjs 不许出现 ${bad}（渲染器零 I/O）`)
  }
})

test('G11：报告自带「代理判定」标注，不许被当文学质量结论', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。',
    contract: c,
    measure: () => ({ avgSentence: 15, exclaimPer1k: 0 })
  })
  assert.equal(r.content.judgment, 'anchor-proxy')
  assert.equal(r.content.judgmentApplied, true)
  assert.match(r.content.judgmentNote, /不校验位置、上下文与逐拍顺序/u)
  assert.match(r.notes.join('｜'), /代理判定/u, 'notes 里也要有一句，调用方不必读字段')
  assert.equal(KERNEL_CAPABILITIES.proseRender.RENDER_JUDGMENT, 'anchor-proxy')
})

test('G11：契约没带物证 → 代理判定未生效，judgmentApplied 如实为 false', () => {
  const c = buildRenderContract({ beats: [{ i: 1, function: '只有功能' }], style: null })
  const r = checkRender({ text: '只有功能。', contract: c })
  assert.equal(r.content.judgment, 'anchor-proxy')
  assert.equal(r.content.judgmentApplied, false)
  // 拍仍在 detail 里（没有物证＝anchored:false），只是不进覆盖率分母——不装作判过
  assert.equal(r.content.beats[0].anchored, false)
})
