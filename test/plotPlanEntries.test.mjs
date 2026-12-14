/** G7：拍表 → plot 条目（plot.readerCognition／plot.rhythmSpec 的生产者）。
 *
 * 钉死的不变量：
 *   ① 同一份拍表跑两遍得到逐字节相同的条目（id 由稳定 id 派生）；
 *   ② 每条都过 validateFactEntry——生产者不许产出非法条目；
 *   ③ plot.function 是枚举（推进|转折|揭示|压制|缓冲|铺垫|人物），非法值回落到「推进」而不是写脏数据；
 *   ④ rhythmSpec.windowChars 严格递增，noveltyTags 非空（校验器 RHYTHM_WINDOW_ORDER／RHYTHM_NOVELTY）；
 *   ⑤ readerCognition 只落布尔；缺省不带这个键；
 *   ⑥ 真 daemon 上 POST /api/fact/plan 全链路（含拍表不成形时的 INVALID_ENTRY）、零写入。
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
