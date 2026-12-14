/**
 * 文学渲染契约端点的真实链路（POST /api/prose/render，prose.render@1 的 HTTP 适配）。
 *
 * 真起 daemon（临时 LOCALAPPDATA＋临时库，不碰 8807 与作者真库），验的是：
 *   ① 给 beats＋styleId → 出契约，文风限值来自 text 文风指纹，提示词声明「只负责语言」；
 *   ② 给 text → 回 check（内容兑现率＋文风逐条），响应过契约；
 *   ③ 不给 styleId 但给 styleLimits → 用调用方限值（text 是软依赖的退路）；
 *   ④ 不存在的 styleId → INVALID_ENTRY，不静默降级成无限值；
 *   ⑤ 不传 beats 时从故事源 plot 事件兜底。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'

const BEATS = [
  { i: 1, function: '开局：六个格没有一格填我', prop: 'A4 哺乳记录表，六个格：日期、时间、左、右、毫升、间隔；压在婴儿监视器下面，只露出一个白边' },
  { i: 2, function: '排班表', prop: '冰箱上的 A4 排班表，最下面一行铅笔字很轻：「晚上我自己。」' }
]

async function makeLibrary(base) {
  const root = join(base, '渲染库')
  await mkdir(join(root, '正文'), { recursive: true })
  await mkdir(join(root, '故事源'), { recursive: true })
  const fact = {
    book: { id: '水水果', title: '你要不要吃点水果' },
    entries: [
      { type: 'character', name: '何雯', summary: '产后四十二天的母亲' },
      { type: 'plot', title: '复查', summary: '第七题勾了很少', sequence: 1 },
      { type: 'plot', title: '辞职', summary: '九年工龄交出去', sequence: 2 }
    ],
    revision: 1
  }
  await writeFile(join(root, '故事源', '水水果.json'), JSON.stringify(fact), 'utf-8')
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

test('proseRender：给拍表＋styleId → 契约带内容锁与文风限值，响应过契约', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue' })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.equal(validateResponse('proseRender', payload).ok, true, JSON.stringify(validateResponse('proseRender', payload)))

    const { contract } = payload
    assert.equal(contract.version, 1)
    assert.equal(contract.content.locked.length, 2)
    assert.equal(contract.content.locked[0].prop.includes('哺乳记录表'), true)
    // 文风限值来自 text 的文风指纹（描出来的区间），不是调用方凭空给的
    assert.equal(contract.style.id, 'style-wangbuliao-baiyue')
    assert.ok(contract.style.limits.length >= 4, '应带出多条语言限值')
    assert.ok(contract.style.limits.some((limit) => limit.metric === 'avgSentence' && limit.min === 13 && limit.max === 26),
      JSON.stringify(contract.style.limits))
    // 第 ② 层的存在理由写在提示词里
    assert.match(contract.prompt, /只负责语言/u)
    assert.match(contract.prompt, /不许新增事件/u)
    // 没传 text 就不回 check——不假装验过
    assert.equal(payload.check, null)
  })
})

test('proseRender：给 text → 回内容兑现与文风逐条实测', async () => {
  await withDaemon(async ({ post }) => {
    const text = '凌晨三点零七，左边，十一分钟。我把这几个字填进 A4 哺乳记录表，六个格：日期、时间、左、右、毫升、间隔。纸压在婴儿监视器下面，只露出一个白边。'
      + '\n\n冰箱上贴着 A4 排班表，最下面一行铅笔字：「晚上我自己。」'
    const { status, payload } = await post({ beats: BEATS, styleId: 'style-wangbuliao-baiyue', text })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.ok(payload.check, '给了 text 必须回 check')
    assert.equal(payload.check.content.coverage >= 0.6, true, JSON.stringify(payload.check.content))
    assert.equal(payload.check.content.beats.every((beat) => beat.hit), true)
    assert.ok(Array.isArray(payload.check.style) && payload.check.style.length > 0, '文风要逐条实测')
    assert.ok(payload.check.style.every((row) => typeof row.value === 'number'))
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
    assert.match(payload.contract.prompt, /句均 10–30/u)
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

test('proseRender：不传 beats → 从故事源 plot 事件兜底', async () => {
  await withDaemon(async ({ post }) => {
    const { status, payload } = await post({ styleId: 'style-wangbuliao-baiyue' })
    assert.equal(status, 200)
    assert.equal(payload.ok, true)
    assert.equal(payload.contract.content.locked.length >= 1, true, JSON.stringify(payload.contract.content.locked))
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
