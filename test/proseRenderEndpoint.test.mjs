/**
 * 文学渲染契约端点的真实链路（POST /api/prose/render，prose.render@1 的 HTTP 适配）。
 *
 * OS-305 起口径：默认 mode:'reference'＝素材可改写（fact 不是枷锁）；lock 才是纯滤镜。
 * 真起 daemon（临时 LOCALAPPDATA＋临时库，不碰 8807 与作者真库），验的是：
 *   ① 给 beats＋styleId → 出契约（material/素材字段＋文风限值），提示词是 reference 文案；
 *   ② 给 text → 回 check 读数（素材兑现＋照抄率＋段句指标＋可疑新造金额），响应过契约；
 *   ③ mode:'lock' → 提示词回到「唯一允许写」，覆盖率不足判失败；mode 写错 → INVALID_ENTRY；
 *   ④ 不给 styleId 但给 styleLimits → 用调用方限值（text 是软依赖的退路）；
 *   ⑤ 不存在的 styleId → INVALID_ENTRY，不静默降级成无限值；
 *   ⑥ 不传 beats 从故事源兜底：新 plot 条目（planEntries 形状）也要读回 prop／原话（旧写法只读 summary/desc 会恒空）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'
import { buildPlotPlanEntries } from '../src/modules/fact/fact/planEntries.mjs'

const BEATS = [
  { i: 1, function: '开局：六个格没有一格填我', prop: 'A4 哺乳记录表，六个格：日期、时间、左、右、毫升、间隔；压在婴儿监视器下面，只露出一个白边' },
  { i: 2, function: '排班表', prop: '冰箱上的 A4 排班表，最下面一行铅笔字很轻：「晚上我自己。」' }
]

/** OS-305 新 plot 条目（planEntries 真产物）：结构化 prop/lines/who，旧写法读不到。 */
const NEW_ENTRIES = buildPlotPlanEntries({
  bookId: '新格式',
  book: '新格式',
  beats: [
    { i: 1, function: '对账', prop: '三张借条合计八万六', who: '三舅', lines: [{ who: '三舅', text: '这钱我先帮你存着' }] },
    { i: 2, function: '贴回执', prop: '医院收费单，金额八千四', who: '二姨' }
  ]
}).entries

async function makeLibrary(base) {
  const root = join(base, '渲染库')
  await mkdir(join(root, '正文'), { recursive: true })
  await mkdir(join(root, '故事源'), { recursive: true })
  const legacy = {
    book: { id: '水水果', title: '你要不要吃点水果' },
    entries: [
      { type: 'character', name: '何雯', summary: '产后四十二天的母亲' },
      { type: 'plot', title: '复查', summary: '第七题勾了很少', sequence: 1 },
      { type: 'plot', title: '辞职', summary: '九年工龄交出去', sequence: 2 }
    ],
    revision: 1
  }
  await writeFile(join(root, '故事源', '水水果.json'), JSON.stringify(legacy), 'utf-8')
  await writeFile(join(root, '故事源', '新格式.json'), JSON.stringify({ book: { id: '新格式', title: '新格式' }, entries: NEW_ENTRIES, revision: 1 }), 'utf-8')
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '渲染库' }] }), 'utf-8')
  return { root, preferencesPath }
}

async function withDaemon(run) {
  const base = await mkdtemp(join(tmpdir(), 'os-prose-render-'))
  try {
    const { root, preferencesPath } = await makeLibrary(base)
    const daemon = await startDaemon({ port: 0, preferencesPath, env: { ...process.env, LOCALAPPDATA: base }, logger: { log() {} } })
    try {
      const post = async (body) => {
        const res = await fetch(`http://127.0.0.1:${daemon.port}/api/prose/render`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ root, ...body })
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

test('proseRender：给拍表＋styleId → 契约默认 reference（素材可改写）＋文风限值，响应过契约', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue' })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.equal(validateResponse('proseRender', payload).ok, true, JSON.stringify(validateResponse('proseRender', payload)))

    const { contract } = payload
    assert.equal(contract.version, 1)
    assert.equal(contract.mode, 'reference', '缺省必须是素材可改写，不是锁')
    assert.equal(contract.content.locked.length, 2, '旧字段 locked 仍是兼容别名')
    assert.equal(contract.content.materials.length, 2)
    assert.equal(contract.content.materials[0].prop.includes('哺乳记录表'), true)
    assert.equal(contract.rules.contentIsFixed, false)
    // 文风限值来自 text 的文风指纹（描出来的区间）
    assert.equal(contract.style.id, 'style-wangbuliao-baiyue')
    assert.ok(contract.style.limits.length >= 4, '应带出多条语言限值')
    assert.ok(contract.style.limits.some((limit) => limit.metric === 'avgSentence' && limit.min === 13 && limit.max === 26),
      JSON.stringify(contract.style.limits))
    // reference 文案：素材可改写，没有「唯一允许写」
    assert.match(contract.prompt, /是\*\*素材\*\*/u)
    assert.match(contract.prompt, /不许新造关键事实/u)
    // OS-307：文风数字限值只在 contract.style.limits 做读数，不进写作提示
    assert.equal(/句均 13–26|短句占比 ≥40/u.test(contract.prompt), false)
    assert.match(contract.prompt, /不是写作指令/u)
    assert.equal(/唯一允许写/u.test(contract.prompt), false)
    assert.equal(/只负责语言/u.test(contract.prompt), false)
    // 没传 text 就不回 check——不假装验过
    assert.equal(payload.check, null)
  })
})

test('proseRender：给 text → 回素材兑现/照抄率/段句读数；覆盖率不足不判失败', async () => {
  await withDaemon(async ({ post }) => {
    const text = '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表，六个格：日期、时间、左、右、毫升、间隔。纸压在婴儿监视器下面，只露出一个白边。'
      + '\n\n冰箱上贴着 A4 排班表，最下面一行铅笔字：「晚上我自己。」'
    const { status, payload } = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue', text })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.ok(payload.check, '给了 text 必须回 check')
    assert.equal(payload.check.mode, 'reference')
    assert.equal(payload.check.content.coverage >= 0.6, true, JSON.stringify(payload.check.content))
    assert.equal(payload.check.content.beats.every((beat) => beat.hit), true)
    assert.ok(payload.check.readings, 'check 必须带 readings 读数')
    assert.equal(typeof payload.check.readings.copyRatio, 'number')
    assert.equal(typeof payload.check.readings.anchorRetention, 'number')
    assert.equal(typeof payload.check.suspicion.amounts.length, 'number')
    assert.ok(payload.check.readings.metrics && Number.isFinite(payload.check.readings.metrics.avgSentence), '要带段句读数')
    assert.ok(Array.isArray(payload.check.style) && payload.check.style.length > 0, '文风要逐条实测')

    // 一句都不挨素材：reference 下仍是 ok（覆盖率只进 notes 读数）
    const off = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue', text: '她今天心情不太好，坐着发呆。' })
    assert.equal(off.payload.check.ok, true, 'reference 下覆盖率不足不是失败')
    assert.match(off.payload.check.notes.join('｜'), /素材用到 0%/u)
    assert.deepEqual(off.payload.check.readings.unused, [1, 2])
  })
})

test('proseRender：mode=lock → 旧口径纯滤镜（不许新增事件、覆盖率不足判失败）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({
      beats: BEATS,
      styleId: 'style-wangbuliao-baiyue',
      mode: 'lock',
      text: '她今天心情不太好，坐着发呆。'
    })
    assert.equal(status, 200)
    assert.equal(payload.contract.mode, 'lock')
    assert.match(payload.contract.prompt, /唯一允许写/u)
    assert.match(payload.contract.prompt, /不许新增事件/u)
    assert.equal(payload.check.mode, 'lock')
    assert.equal(payload.check.ok, false, 'lock 下覆盖率不足仍是失败')
    assert.match(payload.check.failures.join('｜'), /内容兑现不足/u)
  })
})

test('proseRender：mode 写错 → INVALID_ENTRY（不静默回落 reference）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ beats: BEATS, mode: '自由写' })
    assert.equal(status, 400)
    assert.equal(payload.error.code, 'INVALID_ENTRY')
    assert.match(payload.error.message, /mode 只能是 reference（默认，素材可改写）或 lock/u)
  })
})

test('proseRender：不给 styleId、给 styleLimits → 用调用方限值（text 软依赖的退路）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({
      beats: BEATS,
      styleLimits: [{ metric: 'avgSentence', min: 10, max: 30, desc: '句均 10–30' }]
    })
    assert.equal(status, 200)
    assert.equal(payload.contract.style.id, 'caller')
    assert.equal(payload.contract.style.limits[0].min, 10)
    assert.equal(/句均 10–30/u.test(payload.contract.prompt), false, '调用方限值也只做读数')
    assert.equal(payload.contract.style.limits[0].desc, '句均 10–30')
    assert.match(payload.contract.prompt, /不是写作指令/u)
  })
})

test('proseRender：不存在的 styleId → INVALID_ENTRY（不静默降级成无限值）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ beats: BEATS, styleId: 'style-不存在' })
    assert.equal(status, 400)
    assert.equal(payload.ok, false)
    assert.equal(payload.error.code, 'INVALID_ENTRY')
    assert.match(payload.error.message, /没有这个包的指纹规格/u)
  })
})

test('proseRender：不传 beats → 从故事源 plot 事件兜底（旧夹具形状）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ bookId: '水水果', styleId: 'style-wangbuliao-baiyue' })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.equal(payload.contract.content.materials.length, 2)
    assert.equal(payload.contract.content.materials[0].prop, '第七题勾了很少', '旧的 type/title/summary 形状仍要认')
  })
})

test('proseRender：不传 beats → 新 plot 条目也要读回 prop 与人物原话（OS-305 断链修复）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ bookId: '新格式', styleId: 'style-wangbuliao-baiyue' })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    const mats = payload.contract.content.materials
    assert.equal(mats.length, 2)
    assert.equal(mats[0].function, '对账', '从 name「第 1 拍·对账」还原事件描述')
    assert.equal(mats[0].prop, '三张借条合计八万六', 'prop 必须从结构化字段／fact 行读回，不能恒空')
    assert.equal(mats[0].who, '三舅')
    assert.equal(mats[0].lines[0].text, '这钱我先帮你存着')
    assert.equal(mats[1].prop, '医院收费单，金额八千四')
    // 带 text 校验时 material 使用率是真读数：素材里有的金额（八万六）不报新造
    const checked = await post({
      bookId: '新格式',
      styleId: 'style-wangbuliao-baiyue',
      text: '借条摊在桌上，三张，一共八万六。医院收费单写着八千四。'
    })
    assert.equal(checked.payload.check.content.coverage, 1)
    assert.deepEqual(checked.payload.check.suspicion.amounts, [])
  })
})

test('proseRender：传 text 时 check 必带代理判定标注（G11 的端点侧）', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({
      beats: BEATS,
      styleId: 'style-wangbuliao-baiyue',
      text: '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表。'
    })
    assert.equal(status, 200)
    assert.equal(payload.check.content.judgment, 'anchor-proxy')
    assert.equal(payload.check.content.judgmentApplied, true)
    assert.match(payload.check.content.judgmentNote, /代理判定/u)
    assert.match(payload.check.notes.join('｜'), /代理判定/u)
  })
})


test('OS-306：literary 进契约提示词；非法类型 → INVALID_ENTRY', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({
      beats: BEATS,
      styleId: 'style-wangbuliao-baiyue',
      literary: { brief: '八成陈述风，克制', pacing: '八成陈述、一成留白、一成深入', devices: ['转场：鱼嘴张合接旧事'] }
    })
    assert.equal(status, 200)
    assert.equal(payload.contract.literary.brief, '八成陈述风，克制')
    assert.match(payload.contract.prompt, /【文学需求（作者给的意图，不是硬性阈值）】/u)
    assert.match(payload.contract.prompt, /- 转场：鱼嘴张合接旧事/u)
    assert.match(payload.contract.prompt, /与文风读数冲突时以文学需求为准/u)
    const asText = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue', literary: '克制陈述' })
    assert.equal(asText.status, 200)
    assert.equal(asText.payload.contract.literary.brief, '克制陈述')
    const bad = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue', literary: 42 })
    assert.equal(bad.status, 400)
    assert.equal(bad.payload.error.code, 'INVALID_ENTRY')
  })
})
