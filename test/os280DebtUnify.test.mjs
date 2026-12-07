/**
 * OS-280：伏笔负债跨页同源——分析页负债卡与推演**同一实现**（`GET /api/fact/debt`）。
 *
 * 测试纪律（OS-169）：临时 daemon（port: 0）＋临时 LOCALAPPDATA ＋临时库，不连 8807、不碰作者真库。
 * 纯函数用例直接喂条目/账本，不经 daemon。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'
import { foreshadowDebtLedger, debtDueNow, debtAgeOf } from '../src/modules/deduce/engine/fronts.mjs'
import {
  ANALYSIS_MODULES,
  moduleById,
  runModule,
  __setFactDebtProvider,
  __setFactGraphProvider
} from '../public/analysisModules.mjs'
import { createAnalysisViews } from '../public/views/analysisViews.mjs'

/* ---------- 夹具 ---------- */

function hypothesis(id, seededAt, extra = {}) {
  return {
    schema: 'fact.data/v3', layer: 'plot', id, name: id, definition: `${id} 一直没交代`,
    hypothesis: true, open: true, seededAt,
    provenance: { mode: 'author', book: 'test001', source: '法定', chapters: [] },
    ...extra
  }
}

function sessionOf({ round = 12, fronts = [] } = {}) {
  return {
    schema: 'fact.data/v3',
    version: 'deduce-session/v1',
    round,
    pov: '林砚',
    fronts
  }
}

async function makeDaemonFixture({ books = {}, sessions = {} } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os280-'))
  const libRoot = join(base, 'lib')
  await mkdir(join(libRoot, '故事源'), { recursive: true })
  await mkdir(join(libRoot, '.openstory', 'deduce'), { recursive: true })
  for (const [fileId, entries] of Object.entries(books)) {
    await writeFile(join(libRoot, '故事源', `${fileId}.json`), JSON.stringify({
      book: { id: fileId, title: fileId }, revision: 1, entries
    }, null, 2), 'utf-8')
  }
  for (const [bookId, session] of Object.entries(sessions)) {
    await writeFile(join(libRoot, '.openstory', 'deduce', `${bookId}.json`), JSON.stringify(session, null, 2), 'utf-8')
  }
  await writeFile(join(libRoot, '.openstory', 'project.json'), JSON.stringify({
    schemaVersion: 4, spec: 'openstory-project@4', title: 'OS-280 测试库', carriers: ['openstory.carrier.novel']
  }), 'utf-8')
  const appData = join(base, 'localappdata')
  await mkdir(join(appData, 'OpenStory'), { recursive: true })
  const preferencesPath = join(appData, 'OpenStory', 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({
    schemaVersion: 1,
    libraries: [{ path: libRoot, name: 'OS-280 测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
  }, null, 2), 'utf-8')
  const env = { ...process.env, LOCALAPPDATA: appData, APPDATA: appData }
  const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
  const origin = `http://127.0.0.1:${daemon.port}`
  return {
    base, libRoot, origin, daemon,
    get: async (path) => {
      const response = await fetch(`${origin}${path}`)
      return { status: response.status, payload: await response.json() }
    },
    close: async () => {
      await daemon.close()
      await rm(base, { recursive: true, force: true })
    }
  }
}

const debtQuery = (root, extra = '') => `/api/fact/debt?root=${encodeURIComponent(root)}${extra}`

/* ---------- ① 端点：账与推演同一口径 ---------- */

test('① 端点 /api/fact/debt：账本按推演口径算（悬龄／阈值／催收），契约形状通过', async () => {
  const entries = [hypothesis('债-旧', 1), hypothesis('债-新', 11)]
  // 推演跑到第 12 拍：旧账悬 11 拍（超期），新账悬 1 拍（未超期）。
  const fx = await makeDaemonFixture({ books: { test001: entries }, sessions: { test001: sessionOf({ round: 12 }) } })
  try {
    const { status, payload } = await fx.get(debtQuery(fx.libRoot))
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(payload.bookId, 'test001')
    assert.equal(payload.round, 12)
    assert.equal(payload.official, 'deduce', '与推演同源，不是自算存根')
    assert.equal(validateResponse('factDebtGet', payload).ok, true, JSON.stringify(validateResponse('factDebtGet', payload).errors))

    const ledger = payload.ledger
    assert.equal(ledger.version, 'foreshadow-debt@1')
    assert.equal(ledger.count, 2)
    assert.equal(ledger.overdue, 1)
    const old = ledger.items.find((item) => item.id === '债-旧')
    assert.equal(old.age, 11, '悬龄＝现在拍号 − 种点拍号')
    assert.equal(old.limit, 10)
    assert.equal(old.overdue, true)
    const fresh = ledger.items.find((item) => item.id === '债-新')
    assert.equal(fresh.overdue, false)
    // 催收勾选与端点的 due 一致（同一函数）
    assert.deepEqual(payload.due.map((item) => item.id), debtDueNow(ledger, { round: 12 }).map((item) => item.id))
    assert.equal(payload.dueCount, payload.due.length)
  } finally {
    await fx.close()
  }
})

test('① 端点：收利息立起的线随账上行（hypothesisId／时钟读数／chasing 对齐 due）', async () => {
  const entries = [hypothesis('债-旧', 1)]
  const fronts = [{
    id: 'front-debt-aaa', name: '债-旧', status: 'active', danger: 'medium',
    fromHypothesis: '债-旧',
    clocks: { impending: { value: 5, max: 6, filled: false, triggeredAtRound: null } },
    debt: { metric: 'round', age: 11, limit: 10, round: 12 }
  }]
  const fx = await makeDaemonFixture({ books: { test001: entries }, sessions: { test001: sessionOf({ round: 12, fronts }) } })
  try {
    const { payload } = await fx.get(debtQuery(fx.libRoot))
    assert.equal(payload.fronts.length, 1)
    const front = payload.fronts[0]
    assert.equal(front.hypothesisId, '债-旧')
    assert.equal(front.value, 5)
    assert.equal(front.max, 6)
    assert.equal(front.chasing, payload.due.some((item) => item.id === '债-旧'), 'chasing 必须与 due 同源')
  } finally {
    await fx.close()
  }
})

test('① 端点：多书未指定＝要求选书；指定不存在的书＝NOT_FOUND（不回静默空账）', async () => {
  const fx = await makeDaemonFixture({
    books: { 'book-a': [hypothesis('债-a', 1)], 'book-b': [hypothesis('债-b', 1)] },
    sessions: { 'book-a': sessionOf({ round: 12 }), 'book-b': sessionOf({ round: 12 }) }
  })
  try {
    const multi = await fx.get(debtQuery(fx.libRoot))
    assert.equal(multi.status, 400, JSON.stringify(multi.payload))
    assert.deepEqual(multi.payload.error.details.books, ['book-a', 'book-b'])

    const scoped = await fx.get(debtQuery(fx.libRoot, '&bookId=book-a'))
    assert.equal(scoped.status, 200)
    assert.equal(scoped.payload.ledger.count, 1, '指定书后只量这本书的账')
    assert.equal(scoped.payload.ledger.items[0].id, '债-a')

    const missing = await fx.get(debtQuery(fx.libRoot, '&bookId=nope'))
    assert.equal(missing.status, 404)
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
  } finally {
    await fx.close()
  }
})

/* ---------- ② 分析页负债卡：吃推演账本，不再自算 ---------- */

test('② 负债卡：拿到负债表就用它（mode=debt），超期/催收标记与账本逐项对应', async () => {
  const ledger = foreshadowDebtLedger([hypothesis('债-旧', 1), hypothesis('债-新', 11)], { round: 12 })
  const due = debtDueNow(ledger, { round: 12 })
  __setFactDebtProvider(async () => ({
    ok: true, official: 'deduce', bookId: 'test001', round: 12,
    ledger, due, dueCount: due.length,
    fronts: [{ id: 'front-debt-aaa', name: '债-旧', hypothesisId: '债-旧', value: 5, max: 6, chasing: true }]
  }))
  __setFactGraphProvider(null)
  try {
    const mod = moduleById('foreshadow-ledger')
    assert.ok(mod, '负债卡已注册')
    const result = await runModule('foreshadow-ledger', { layout: { stats: { charts: { foreshadows: { planted: [], resolved: [] } } } }, entries: [] })
    assert.equal(result.mode, 'debt')
    assert.equal(result.unify, 'deduce')
    assert.equal(result.rows.length, 2)
    const old = result.rows.find((row) => row.id === '债-旧')
    assert.equal(old.overdue, true, '超期标记来自账本，不是卡自己算的')
    assert.equal(old.chasing, true)
    assert.equal(old.age, 11)
    const fresh = result.rows.find((row) => row.id === '债-新')
    assert.equal(fresh.overdue, false)
    assert.equal(fresh.chasing, false)

    const html = mod.render(result, {})
    assert.match(html, /推演同源/u)
    assert.match(html, /超期/u)
    assert.match(html, /推演已催/u)
    assert.match(html, /已悬 11 拍/u)
    assert.match(html, /data-ss-entry="债-旧"/u, '点行仍跳故事源条目（既有跳转复用）')
  } finally {
    __setFactDebtProvider(null)
  }
})

test('② 负债卡：旧登记表退回自算时如实标存根，不假装与推演同源', async () => {
  const ledger = foreshadowDebtLedger([hypothesis('债-旧', 1)], { round: 12 })
  __setFactDebtProvider(async () => ({
    ok: true, official: 'analysis', bookId: 'test001', round: 0,
    ledger, due: [], dueCount: 0, fronts: []
  }))
  __setFactGraphProvider(null)
  try {
    const mod = moduleById('foreshadow-ledger')
    const result = await runModule('foreshadow-ledger', { layout: { stats: { charts: { foreshadows: { planted: [], resolved: [] } } } }, entries: [] })
    assert.equal(result.unify, 'stub')
    const html = mod.render(result, {})
    assert.match(html, /口径可能与推演不一致/u)
    assert.ok(!/推演同源/u.test(html))
  } finally {
    __setFactDebtProvider(null)
  }
})

/* ---------- ③ 装配层：provider 挂在全局钩子上（前端模块互不 import） ---------- */

test('③ 装配层注册 /api/fact/debt 钩子，失败返回 null 交给卡回退', async () => {
  let requested = ''
  const views = createAnalysisViews({
    state: { current: { path: 'D:/lib', name: '库' } },
    esc: (value) => String(value ?? ''),
    hiddenModules: new Set(),
    chapterNoFromFile: () => 1,
    analyzeEnabled: () => true,
    analyzeModulesFor: () => ANALYSIS_MODULES,
    analyzeModuleById: moduleById,
    chartsModule: {},
    analysisModules: {},
    moduleCard: () => '',
    missingText: ''
  })
  assert.ok(views, '装配层可创建')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    requested = String(url)
    if (requested.includes('/api/fact/entries')) return { ok: true, json: async () => ({ ok: true, bookId: 'test001' }) }
    if (requested.includes('/api/fact/debt')) return { ok: true, json: async () => ({ ok: true, ledger: { items: [] }, due: [], fronts: [] }) }
    return { ok: false, json: async () => ({ ok: false }) }
  }
  try {
    const payload = await globalThis.__osFactDebtProvider()
    assert.equal(payload.ok, true)
    assert.match(requested, /bookId=test001/u, '书 id 与 fact/entries 同口径')

    // 端点 500：提供者返回 null（卡会回退自算并标注），不抛错。
    globalThis.fetch = async () => ({ ok: false, json: async () => ({ ok: false }) })
    assert.equal(await globalThis.__osFactDebtProvider(), null)
  } finally {
    globalThis.fetch = originalFetch
  }
})

/* ---------- ④ 口径不漂移：悬龄函数只有一份 ---------- */

test('④ 悬龄口径单一：debtAgeOf 与账本/端点用的是同一实现（章口径阈值 3、拍口径 10）', () => {
  assert.deepEqual(debtAgeOf({ seededAt: 2 }, { round: 9 }), { metric: 'round', age: 7, sinceRound: 2 })
  const chapterLedger = foreshadowDebtLedger([hypothesis('章债', { chapter: 1 })], { round: 40, chapter: 5 })
  assert.equal(chapterLedger.items[0].metric, 'chapter')
  assert.equal(chapterLedger.items[0].limit, 3, '章口径阈值与 OS-271 lint 同义')
  assert.equal(chapterLedger.items[0].overdue, true)
  const roundLedger = foreshadowDebtLedger([hypothesis('拍债', 1)], { round: 40 })
  assert.equal(roundLedger.items[0].limit, 10, '拍口径阈值与 OS-271 lint 同义')
})
