/** G7：拍表 → plot 条目（plot.readerCognition／plot.rhythmSpec 的生产者）。
 *
 * 钉死的不变量：
 *   ① 同一份拍表跑两遍得到逐字节相同的条目（id 由稳定 id 派生）；
 *   ② 每条都过 validateFactEntry——生产者不许产出非法条目；
 *   ③ plot.function 是枚举（推进|转折|揭示|压制|缓冲|铺垫|人物），非法值回落到「推进」而不是写脏数据；
 *   ④ rhythmSpec.windowChars 严格递增，noveltyTags 非空（校验器 RHYTHM_WINDOW_ORDER／RHYTHM_NOVELTY）；
 *   ⑤ readerCognition 只落布尔；缺省不带这个键；
 *   ⑥ 真 daemon 上 POST /api/fact/plan 全链路（含拍表不成形时的 INVALID_ENTRY）、零写入；
 *   ⑦ OS-303：flashback／payoff 结构化进条目（缺省不带键，不编假数据），计划表只挂第一拍
 *      `rhythmSpec.planSteps`、别处不复制（复制就会漂）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { buildPlotPlanEntries } from '../src/modules/fact/fact/planEntries.mjs'
import { validateFactEntry } from '../src/modules/fact/fact/domain/schema.js'

const BEATS = [
  { i: 1, function: '临界事件：她搬走', functionType: '转折', prop: '钥匙压着小票', chars: 760, noveltyTags: ['临界'], firstMention: true },
  { i: 2, function: '信息差落地', functionType: '铺垫', prop: '手背', chars: 665, supplementNeeded: false },
  { i: 3, function: '加码', functionType: '压制', prop: '门牌 402', chars: 720 }
]

test('G7 建造器：确定性——同一份拍表两遍逐字节相同', () => {
  const a = buildPlotPlanEntries({ bookId: 'b1', book: '书', chapter: 1, beats: BEATS, plannedAt: '2026-12-12T00:00:00.000Z' })
  const b = buildPlotPlanEntries({ bookId: 'b1', book: '书', chapter: 1, beats: BEATS, plannedAt: '2026-12-12T00:00:00.000Z' })
  assert.equal(a.ok, true, JSON.stringify(a.errors))
  assert.deepEqual(a.entries, b.entries)
  assert.equal(a.builder, 'plot.plan@1')
})

test('G7 建造器：每条都过 validateFactEntry，且带 rhythmSpec／readerCognition', () => {
  const built = buildPlotPlanEntries({ bookId: 'b1', book: '书', chapter: 2, beats: BEATS, plannedAt: '2026-12-12T00:00:00.000Z' })
  assert.equal(built.entries.length, 3)
  for (const entry of built.entries) {
    const check = validateFactEntry(entry)
    assert.equal(check.ok, true, JSON.stringify(check.errors))
    assert.equal(entry.layer, 'plot')
    assert.equal(entry.chapter, 2)
    assert.equal(entry.status, 'proposed')
    assert.equal(entry.provenance.extractor, 'plot.plan@1')
    assert.ok(Array.isArray(entry.rhythmSpec.windowChars) && entry.rhythmSpec.windowChars.length)
    assert.ok(Array.isArray(entry.rhythmSpec.noveltyTags) && entry.rhythmSpec.noveltyTags.length)
  }
  assert.deepEqual(built.entries[0].readerCognition, { firstMention: true })
  assert.deepEqual(built.entries[1].readerCognition, { supplementNeeded: false })
  assert.equal(built.entries[2].readerCognition, undefined, '没标记就不带这个键')
})

test('G7 建造器：windowChars 严格递增、function 用枚举、非法值回落', () => {
  const built = buildPlotPlanEntries({
    bookId: 'b1', beats: [
      { i: 1, function: '甲', functionType: '不存在', chars: 500 },
      { i: 2, function: '乙', chars: 300 }
    ], plannedAt: '2026-12-12T00:00:00.000Z'
  })
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const [first, second] = built.entries
  assert.equal(first.function, '推进', '非法 functionType 回落成枚举内的值')
  assert.ok(second.rhythmSpec.windowChars[0] > first.rhythmSpec.windowChars[0], '窗口必须严格递增')
})

test('G7 建造器：拍名唯一（同拍同描述自动补序号，不静默覆盖）', () => {
  const built = buildPlotPlanEntries({
    bookId: 'b1', beats: [{ i: 1, function: '同一拍' }, { i: 1, function: '同一拍' }], plannedAt: '2026-12-12T00:00:00.000Z'
  })
  assert.equal(built.ok, true)
  const names = built.entries.map((e) => e.name)
  assert.equal(new Set(names).size, 2, names.join('|'))
  assert.equal(new Set(built.entries.map((e) => e.id)).size, 2, 'id 不能撞')
})

/** OS-303：旧账／回击是结构，计划表是全篇的清单——三样都得进条目，正文才拿得到核对依据。 */
const OS303_BEATS = [
  {
    i: 1, function: '表弟又上门借钱', functionType: '压制', prop: '茶几上的红壳账本', chars: 700,
    flashback: { debt: '表弟上学交的择校费', amount: '五万', prop: '学校收据' },
    payoff: { kind: '当众念账本', loss: '表弟被追问择校费来源', exit: '她提前叫好了车' }
  },
  { i: 2, function: '邻居上门说情', functionType: '铺垫', prop: '楼道的蜂窝煤', chars: 650 },
  {
    i: 3, function: '饭桌上翻旧账', functionType: '揭示', chars: 600,
    flashback: { debt: '父亲住院那年的住院费', amount: '三万八', prop: '住院收费单' },
    payoff: { kind: '把过户回执推过去', loss: '亲戚当众下不来台', exit: '她收拾碗筷先走' }
  }
]

const OS303_PLAN_STEPS = [
  { when: '三年前', what: '把妈的房子过户到自己名下', evidence: '不动产登记回执', landedAt: '第 16 节' },
  { when: '小时候', what: '把每一笔家用记在硬皮账本上', evidence: '一本硬皮账本', landedAt: '第 18 节' }
]

test('OS-303 建造器：旧账／回击进条目，且仍逐条过校验', () => {
  const built = buildPlotPlanEntries({
    bookId: 'b1', book: '书', beats: OS303_BEATS, planSteps: OS303_PLAN_STEPS, plannedAt: '2026-12-14T00:00:00.000Z'
  })
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const [first, plain, third] = built.entries
  assert.deepEqual(first.flashback, { debt: '表弟上学交的择校费', amount: '五万', prop: '学校收据' })
  assert.deepEqual(first.payoff, { kind: '当众念账本', loss: '表弟被追问择校费来源', exit: '她提前叫好了车' })
  assert.equal(plain.flashback, undefined, '没写旧账的拍不许编一份')
  assert.equal(plain.payoff, undefined)
  assert.deepEqual(third.flashback, { debt: '父亲住院那年的住院费', amount: '三万八', prop: '住院收费单' })
  // fact 行是给人看的一句话：旧账带金额、回击带代价，检索与对账能一眼看到。
  assert.match(first.fact, /旧账：表弟上学交的择校费（五万）/u)
  assert.match(first.fact, /回击：当众念账本，对手失去表弟被追问择校费来源/u)
  for (const entry of built.entries) {
    assert.equal(validateFactEntry(entry).ok, true, `${entry.name} 未过校验`)
  }
})

test('OS-303 建造器：计划表只挂第一拍 rhythmSpec，别处不复制', () => {
  const built = buildPlotPlanEntries({
    bookId: 'b1', book: '书', beats: OS303_BEATS, planSteps: OS303_PLAN_STEPS, plannedAt: '2026-12-14T00:00:00.000Z'
  })
  assert.equal(built.planSteps.length, 2)
  assert.deepEqual(built.entries[0].rhythmSpec.planSteps, OS303_PLAN_STEPS)
  assert.equal(built.entries[1].rhythmSpec.planSteps, undefined, '复制就会漂：改了一份忘了另一份')
  assert.equal(built.entries[2].rhythmSpec.planSteps, undefined)
  assert.ok(Array.isArray(built.entries[0].rhythmSpec.windowChars), '挂计划表不许挤掉原有节奏字段')

  const noPlan = buildPlotPlanEntries({ bookId: 'b1', beats: OS303_BEATS, plannedAt: '2026-12-14T00:00:00.000Z' })
  assert.equal(noPlan.ok, true)
  assert.equal(noPlan.entries[0].rhythmSpec.planSteps, undefined, '没给计划表就不带这个键')
})

test('G7 建造器：缺 bookId／缺拍必须拒，不产出半份', () => {
  assert.equal(buildPlotPlanEntries({ beats: BEATS }).ok, false)
  const noFn = buildPlotPlanEntries({ bookId: 'b1', beats: [{ i: 1, prop: '只有物证' }] })
  assert.equal(noFn.ok, false)
  assert.match(JSON.stringify(noFn.errors), /function/u)
})

async function withDaemon(run) {
  const base = await mkdtemp(join(tmpdir(), 'os-plot-plan-'))
  try {
    const root = join(base, '拍表库')
    await mkdir(join(root, '正文'), { recursive: true })
    await mkdir(join(root, '故事源'), { recursive: true })
    const preferencesPath = join(base, 'libraries.json')
    await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '拍表库' }] }), 'utf-8')
    const daemon = await startDaemon({ port: 0, preferencesPath, env: { ...process.env, LOCALAPPDATA: base }, logger: { log() {} } })
    try {
      const post = async (body) => {
        const res = await fetch(`http://127.0.0.1:${daemon.port}/api/fact/plan`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root, ...body })
        })
        return { status: res.status, payload: await res.json() }
      }
      await run({ root, post })
    } finally {
      await daemon.close()
    }
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

test('G7 端点：真 daemon 上拍表→条目，且零写入', async () => {
  await withDaemon(async ({ root, post }) => {
    const { status, payload } = await post({ bookId: 'b1', book: '书', chapter: 1, beats: BEATS })
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(payload.builder, 'plot.plan@1')
    assert.equal(payload.entries.length, 3)
    assert.equal(payload.validation.every((row) => row.ok), true)
    // 零写入：故事源里不该出现任何文件
    let wrote = true
    try { readFileSync(join(root, '故事源', 'b1.json')); } catch { wrote = false; }
    assert.equal(wrote, false, '纯投影不许落盘')
  })
})

test('G7 端点：拍表不成形回 INVALID_ENTRY，并点名是哪一条', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ bookId: 'b1', beats: [{ i: 1, prop: '没有 function' }] })
    assert.equal(status, 400)
    assert.equal(payload.ok, false)
    assert.equal(payload.error.code, 'INVALID_ENTRY')
    assert.match(JSON.stringify(payload.error.details), /function/u)
  })
})

/** OS-305：fact 是素材不是锁——人物原话／物证／代价／字数预算进结构化字段，读得回来，fact 行也摊得开。 */
const OS305_BEATS = [
  {
    i: 1, function: '表弟又上门借钱', functionType: '压制', prop: '茶几上的红壳账本', cost: '失去三百块月供钱', chars: 720.4,
    who: '表弟', lines: [
      { who: '表弟', text: '姐，就三万，两个月准还。' },
      { text: '她说：这次不借。' }
    ],
    flashback: { debt: '表弟上学交的择校费', amount: '五万', prop: '学校收据' },
    payoff: { kind: '当众念账本', loss: '表弟被追问择校费来源', exit: '她提前叫好了车' }
  },
  { i: 2, function: '邻居上门说情', functionType: '铺垫', prop: '楼道的蜂窝煤', chars: 650 }
]

test('OS-305 建造器：原话／物证／代价／字数预算进结构化字段，仍逐条过校验', () => {
  const built = buildPlotPlanEntries({
    bookId: 'b1', book: '书', beats: OS305_BEATS, plannedAt: '2026-12-15T00:00:00.000Z'
  })
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const [first, second] = built.entries
  assert.equal(first.prop, '茶几上的红壳账本')
  assert.equal(first.cost, '失去三百块月供钱')
  assert.equal(first.chars, 720, '字数预算取整再落')
  assert.equal(first.who, '表弟')
  assert.deepEqual(first.lines, [
    { who: '表弟', text: '姐，就三万，两个月准还。' },
    { text: '她说：这次不借。' }
  ])
  // 没写原话/代价的拍不许编：缺省不带键。
  assert.equal(second.lines, undefined)
  assert.equal(second.cost, undefined)
  assert.equal(second.who, undefined)
  assert.equal(second.prop, '楼道的蜂窝煤')
  // fact 行给人看：物证、原话、旧账、回击都摊开，检索对账一眼看到。
  assert.match(first.fact, /物证：茶几上的红壳账本/u)
  assert.match(first.fact, /原话：表弟：「姐，就三万，两个月准还。」／「她说：这次不借。」/u)
  assert.match(first.fact, /旧账：表弟上学交的择校费（五万）/u)
  assert.match(first.fact, /回击：当众念账本，对手失去表弟被追问择校费来源/u)
  // 坏原话在建造期就被过滤（不写脏数据），合法条目数不变。
  const dirty = buildPlotPlanEntries({
    bookId: 'b1', book: '书', beats: [{ i: 1, function: '拍', lines: [{ text: '' }, null, 'x', { who: '甲', text: '有效原话' }] }]
  })
  assert.equal(dirty.ok, true, JSON.stringify(dirty.errors))
  assert.deepEqual(dirty.entries[0].lines, [{ who: '甲', text: '有效原话' }])
  for (const entry of built.entries) assert.equal(validateFactEntry(entry).ok, true, `${entry.name} 未过校验`)
})

test('OS-305 schema：结构性素材字段坏形状被拒（不静默吞）', () => {
  const base = buildPlotPlanEntries({
    bookId: 'b1', book: '书', beats: [{ i: 1, function: '拍', prop: 'a', chars: 600, lines: [{ who: '甲', text: '一句' }] }],
    plannedAt: '2026-12-15T00:00:00.000Z'
  }).entries[0]
  assert.equal(validateFactEntry(base).ok, true)
  const badProp = validateFactEntry({ ...base, prop: 123 })
  assert.equal(badProp.ok, false)
  assert.ok(badProp.errors.some((e) => e.code === 'PLOT_PROP_TYPE'), JSON.stringify(badProp.errors))
  const badChars = validateFactEntry({ ...base, chars: -1 })
  assert.equal(badChars.ok, false)
  assert.equal(badChars.errors[0].code, 'PLOT_CHARS_TYPE')
  const badLines = validateFactEntry({ ...base, lines: '一句话' })
  assert.equal(badLines.ok, false)
  assert.equal(badLines.errors[0].code, 'PLOT_LINES_SHAPE')
  const badLine = validateFactEntry({ ...base, lines: [{ who: '甲', text: '' }] })
  assert.equal(badLine.ok, false)
  assert.equal(badLine.errors[0].code, 'PLOT_LINE_TEXT')
  const badWho = validateFactEntry({ ...base, lines: [{ who: 7, text: '有字' }] })
  assert.equal(badWho.ok, false)
  assert.equal(badWho.errors[0].code, 'PLOT_LINE_WHO')
})
