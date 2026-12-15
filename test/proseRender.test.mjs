/**
 * 文学渲染契约（prose.render@1）用例。
 *
 * OS-305 口径：fact 是**素材**（可量化的高级细纲），不是枷锁。
 *   ① 默认 mode:'reference'：素材可改写，提示词没有「唯一允许写」；`lock` 才是旧口径纯滤镜；
 *   ② 素材保留人物／原话／旧账／回击／字数预算（不再只有 i/function/prop/cost/witness）；
 *   ③ checkRender 是读数：素材用到几成／未用到拍／照抄率／改写保留度／段句对话指标；
 *      reference 下只有「可疑新造金额」进 failures，覆盖率与文风偏离只进 notes；
 *   ④ lock 模式逐字保留旧行为（覆盖率不足/文风越界→失败）与旧提示词；
 *   ⑤ 纯度：render.mjs 零 I/O、不 import 其他模块（边界四条 R-c 的反证）。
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
  assert.deepEqual([...R.RENDER_MODES], ['reference', 'lock'])
  assert.equal(R.RENDER_MODE_DEFAULT, 'reference')
  assert.ok(KERNEL_CAPABILITIES.proseRender, 'KERNEL_CAPABILITIES 必须有 proseRender 句柄')
  assert.equal(KERNEL_CAPABILITIES.proseRender.buildRenderContract, buildRenderContract)
})

test('契约：默认 reference＝素材可改写；materials＋兼容别名 locked 都在', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.equal(c.mode, 'reference')
  assert.equal(c.content.materials.length, 2)
  assert.deepEqual(c.content.locked, c.content.materials, 'locked 是只读兼容别名，内容与 materials 同一份')
  assert.equal(c.content.locked[1].cost.event, '辞职', '不可逆代价仍进素材')
  assert.equal(c.style.id, STYLE.id)
  assert.equal(c.style.limits.length, 2)
  assert.deepEqual(c.rules, { mode: 'reference', contentIsFixed: false, styleOnly: true, singleStyle: true })
  assert.equal(c.content.minPropCoverage, 0.6)
})

test('契约：lock 模式保留旧口径（contentIsFixed:true）', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE, mode: 'lock' })
  assert.equal(c.mode, 'lock')
  assert.deepEqual(c.rules, { mode: 'lock', contentIsFixed: true, styleOnly: true, singleStyle: true })
  assert.equal(c.content.materials.length, 2)
})

test('契约：mode 写错直接报错（不静默回落）', () => {
  assert.throws(() => buildRenderContract({ beats: BEATS, mode: 'free' }), /mode 只能是 reference／lock/u)
})

test('素材保真：人物／原话／旧账／回击／字数预算都进 materials，不只剩物证', () => {
  const c = buildRenderContract({
    beats: [{
      i: 1,
      function: '开场翻账本',
      prop: '手写借条',
      who: '三舅',
      chars: 800,
      cost: { level: 2, event: '辞职' },
      lines: [{ who: '三舅', text: '这钱我先帮你存着' }, { text: '你一个姑娘家懂什么' }],
      flashback: { debt: '装修款', amount: '八万六', prop: '借条' },
      payoff: { kind: '群里贴借条', loss: '面子', exit: '退群' },
      firstMention: true,
      // 旧 lockOf 会丢掉的字段全部要求回来：
      noveltyTags: ['打脸']
    }]
  })
  const m = c.content.materials[0]
  assert.equal(m.who, '三舅')
  assert.equal(m.chars, 800)
  assert.equal(m.lines.length, 2)
  assert.equal(m.lines[0].who, '三舅')
  assert.equal(m.flashback.amount, '八万六')
  assert.equal(m.payoff.loss, '面子')
  assert.equal(m.firstMention, true)
  assert.match(c.prompt, /人物：三舅/u)
  assert.match(c.prompt, /三舅：「这钱我先帮你存着」/u)
  assert.match(c.prompt, /旧账：装修款（八万六）/u)
  assert.match(c.prompt, /回击：群里贴借条，对手失去面子/u)
})

test('提示词（reference）：素材是素材不是锁——没有「唯一允许写」，写明不许新造关键事实', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.match(c.prompt, /是\*\*素材\*\*/u)
  assert.match(c.prompt, /可量化/u)
  assert.match(c.prompt, /用哪些拍、怎么改写、详略与顺序由你定/u)
  assert.match(c.prompt, /不许新造关键事实/u)
  assert.equal(/唯一允许写/u.test(c.prompt), false, 'reference 下不许出现「唯一允许写」的字样')
  assert.equal(/不许新增事件/u.test(c.prompt), false, 'reference 下不许出现「不许新增事件」的锁口径')
  assert.equal(/只负责语言/u.test(c.prompt), false, 'reference 下不许再写「你只负责语言」')
  assert.match(c.prompt, /A4 哺乳记录表六个格/u, '物证要进提示')
  assert.match(c.prompt, /不可逆代价：辞职/u, '代价事件要进提示')
  // OS-307：文风数字限值只做写后读数，不写进写作提示（不许拿句长/段长逼模型拆句）
  assert.equal(/句均 13–26|短句占比 ≥40|段均 ≤28/u.test(c.prompt), false, 'reference 提示词不带数字限值')
  assert.match(c.prompt, /不是写作指令/u)
  assert.equal(c.style.limits[0].desc, '句均 13–26', 'contract.style.limits 仍是 checkRender 的读数依据')
})

test('提示词（lock）：旧口径逐字保留', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE, mode: 'lock' })
  assert.match(c.prompt, /只负责语言/u)
  assert.match(c.prompt, /不许新增事件/u)
  assert.match(c.prompt, /唯一允许写/u)
  assert.match(c.prompt, /拍 1｜开局：六个格没有一格填我｜物证：A4 哺乳记录表六个格/u)
})

test('checkRender（reference）：素材用到 → ok，读数带 coverage/used/unused/copyRatio', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({
    text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。',
    contract: c,
    measure: () => ({ avgSentence: 15, exclaimPer1k: 0, totalChars: 30, paraAvg: 15, dialogueRatio: 0, shortRatio: 50, longRatio: 0 })
  })
  assert.equal(r.mode, 'reference')
  assert.equal(r.ok, true, r.failures.join('｜'))
  assert.equal(r.readings.coverage, 1)
  assert.deepEqual(r.readings.unused, [])
  assert.equal(r.readings.materials, 2)
  assert.equal(r.readings.metrics.avgSentence, 15)
  assert.equal(r.content.readings.coverage, 1)
  assert.equal(r.content.judgment, 'anchor-proxy')
})

test('checkRender（reference）：素材没用到＝读数不是失败（点名未用到拍），lock 下才失败', () => {
  const text = '她今天心情不太好，坐着发呆。'
  const refC = buildRenderContract({ beats: BEATS, style: STYLE })
  const ref = checkRender({ text, contract: refC, measure: () => ({ avgSentence: 15, exclaimPer1k: 0 }) })
  assert.equal(ref.ok, true, 'reference 下覆盖率不足不判失败')
  assert.deepEqual(ref.readings.unused, [1, 2])
  assert.match(ref.notes.join('｜'), /素材用到 0%/u)
  assert.match(ref.notes.join('｜'), /未用到拍：1,2/u)

  const lockC = buildRenderContract({ beats: BEATS, style: STYLE, mode: 'lock' })
  const lock = checkRender({ text, contract: lockC, measure: () => ({ avgSentence: 15, exclaimPer1k: 0 }) })
  assert.equal(lock.mode, 'lock')
  assert.equal(lock.ok, false)
  assert.match(lock.failures.join('｜'), /内容兑现不足/u)
})

test('checkRender（reference）：文风偏离只进 notes 读数；lock 下进 failures', () => {
  const text = '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。'
  const refC = buildRenderContract({ beats: BEATS, style: STYLE })
  const ref = checkRender({ text, contract: refC, measure: () => ({ avgSentence: 8, exclaimPer1k: 20 }) })
  assert.equal(ref.ok, true)
  assert.match(ref.notes.join('｜'), /文风偏离/u)
  assert.match(ref.notes.join('｜'), /avgSentence=8/u)
  assert.match(ref.notes.join('｜'), /读数，不判失败/u)
  assert.equal(ref.failures.length, 0)
  assert.equal(ref.style.every((row) => row.ok === false), true, '读数行仍逐条标 ok:false')

  const lockC = buildRenderContract({ beats: BEATS, style: STYLE, mode: 'lock' })
  const lock = checkRender({ text, contract: lockC, measure: () => ({ avgSentence: 8, exclaimPer1k: 20 }) })
  assert.equal(lock.ok, false)
  assert.match(lock.failures.join('｜'), /文风不符合/u)
})

test('checkRender（reference）：正文里的可疑新造金额 → 失败并点名', () => {
  const c = buildRenderContract({
    beats: [{ i: 1, function: '对账', prop: '三张借条，合计八万六' }],
    style: null
  })
  const bad = checkRender({ text: '她把借条摊开，和舅舅算清十万块。', contract: c })
  assert.equal(bad.ok, false)
  assert.match(bad.failures.join('｜'), /可疑新造金额：十万块/u)
  assert.equal(bad.suspicion.amounts.length, 1)
  assert.equal(bad.suspicion.amounts[0].value, 100000)

  // 同一笔钱的等价写法（素材八万六／正文 86000 元或 8.6 万元）不算新造。
  const same = checkRender({ text: '借条摊在桌上，一共 8.6 万元。', contract: c })
  assert.equal(same.ok, true, same.failures.join('｜'))
  // 「一块」多半是「一块儿」：不当金额误报。
  const yi = checkRender({ text: '她把纸叠好，说咱们一块把账对清，借条一共八万六。', contract: c })
  assert.equal(yi.suspicion.amounts.length, 0)
  assert.equal(yi.ok, true)
  // 「四角翘起」是角落地不是钱（OS-305 真跑实测误报）；带「钱」或写成「毛」才照抓。
  const corner = checkRender({ text: '红壳账本封皮磨白，四角翘起，借条一共八万六。', contract: c })
  assert.equal(corner.suspicion.amounts.length, 0)
  assert.equal(corner.ok, true)
  const jiaoQian = checkRender({ text: '她把四角钱拍在桌上，借条一共八万六。', contract: c })
  assert.equal(jiaoQian.suspicion.amounts.length, 1)
  assert.equal(jiaoQian.suspicion.amounts[0].raw, '四角钱')
  assert.equal(jiaoQian.ok, false)
})

test('checkRender（reference）：照抄率读得出，整段照抄 copyRatio=1 而改写更低', () => {
  const c = buildRenderContract({
    beats: [{ i: 1, function: '对账', prop: 'A4 横放的哺乳记录表，六个格：日期、时间、左、右、毫升、间隔；压在婴儿监视器下面，只露出一个白边' }],
    style: null
  })
  const verbatim = checkRender({
    text: 'A4 横放的哺乳记录表，六个格：日期、时间、左、右、毫升、间隔；压在婴儿监视器下面，只露出一个白边。',
    contract: c
  })
  assert.equal(verbatim.readings.copyRatio, 1, '整段照抄 copyRatio 应为 1')
  const rewritten = checkRender({
    text: '那张 A4 纸横着印的，六个格依次是日期、时间、左右和毫升、间隔。压在婴儿监视器下面，只露出一个白边。',
    contract: c
  })
  assert.equal(rewritten.readings.copyRatio, 0, '改写后 copyRatio 应降下来')
  assert.ok(rewritten.readings.anchorRetention < 1, '改写保留度应低于 1')
  assert.equal(rewritten.ok, true)
})

test('checkRender：未注入 measure → 只验素材，并如实说明文风未判定', () => {
  const c = buildRenderContract({ beats: BEATS, style: STYLE })
  const r = checkRender({ text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。', contract: c })
  assert.equal(r.ok, true)
  assert.equal(r.style.length, 0)
  assert.equal(r.readings.metrics, null)
  assert.match(r.notes.join('｜'), /未注入 measure/u)
})

test('checkRender：契约里没带物证 → 素材判定跳过，并如实说明', () => {
  const c = buildRenderContract({ beats: [{ i: 1, function: '只有功能没有物证' }], style: null })
  const r = checkRender({ text: '只有功能没有物证。', contract: c })
  assert.equal(r.content.coverage, 1)
  assert.match(r.notes.join('｜'), /没有带物证/u)
})

test('checkRender：忠实改写不算漏（素材"A4 横放的哺乳记录表"，正文"A4 纸横着印的"）', () => {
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

test('兼容：没有 mode 的旧契约按 lock 旧口径判（同一输入同一结论）', () => {
  const legacy = {
    version: 1,
    content: { locked: [{ i: 1, function: '开局', prop: '物证甲' }], minPropCoverage: 0.6 },
    style: { id: '', label: '', limits: [], structure: [] },
    rules: { contentIsFixed: true, styleOnly: true, singleStyle: true }
  }
  const r = checkRender({ text: '什么也没有。', contract: legacy })
  assert.equal(r.mode, 'lock')
  assert.equal(r.ok, false)
  assert.match(r.failures.join('｜'), /内容兑现不足/u)
  assert.equal(r.readings.coverage, 0)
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
  assert.equal(r.content.beats[0].anchored, false)
})


test('OS-306：literary（文学需求）进契约与提示词；没有就不占字段', () => {
  const c = buildRenderContract({
    beats: BEATS,
    style: STYLE,
    literary: { brief: '陈述为主，留白与深入各一点', pacing: '80/10/10 意图不是阈值', devices: ['转场用鱼嘴张合接旧事', '对抗用留白'] }
  })
  assert.equal(c.literary.brief, '陈述为主，留白与深入各一点')
  assert.equal(c.literary.pacing, '80/10/10 意图不是阈值')
  assert.deepEqual(c.literary.devices, ['转场用鱼嘴张合接旧事', '对抗用留白'])
  assert.match(c.prompt, /【文学需求（作者给的意图，不是硬性阈值）】/u)
  assert.match(c.prompt, /节奏意图（不是阈值，按全篇起伏分配）：80\/10\/10 意图不是阈值/u)
  assert.match(c.prompt, /- 转场用鱼嘴张合接旧事/u)
  const str = buildRenderContract({ beats: BEATS, style: STYLE, literary: '克制一点' })
  assert.equal(str.literary.brief, '克制一点')
  const none = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.equal('literary' in none, false, '没给就不占字段')
  assert.equal(none.prompt.includes('【文学需求'), false)
})


test('OS-307：文风限值只当读数；文学需求优先于文风读数；lock 才保留旧数字提示', () => {
  const ref = buildRenderContract({ beats: BEATS, style: STYLE })
  assert.match(ref.prompt, /【文风（白月光双向暗恋）】/u)
  assert.match(ref.prompt, /不是写作指令/u)
  assert.equal(/句均 13–26|短句占比 ≥40/u.test(ref.prompt), false)
  assert.equal(ref.style.limits.length, 2, '读数限值仍在契约里，checkRender 照旧逐条给读数')

  const lit = buildRenderContract({ beats: BEATS, style: STYLE, literary: '克制陈述，一句写完一处描写' })
  assert.match(lit.prompt, /与文风读数冲突时以文学需求为准/u)
  assert.match(lit.prompt, /不许为凑句长、段长、短句占比或对话占比拆句/u)

  const lock = buildRenderContract({ beats: BEATS, style: STYLE, mode: 'lock' })
  assert.match(lock.prompt, /句均 13–26/u, '显式 lock 的旧纯滤镜口径逐字保留')

  const checked = checkRender({
    text: '她把借条按平。',
    contract: lit,
    measure: () => ({ avgSentence: 45, exclaimPer1k: 0 })
  })
  assert.equal(checked.ok, true)
  assert.ok(checked.notes.some((n) => /文风偏离.*文学需求优先/u.test(n)), checked.notes.join('｜'))
})
