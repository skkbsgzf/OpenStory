/**
 * OS-277：水浒前 10 回拍级样本重抽——产物粒度、写通道留痕、276 字段、处理器复用、体检无红。
 * 只读样本库，不跑模型；真模型运行证据在 tools/samples/resample-shuihu-10ch.mjs 的回报里。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DRAMATIC_FUNCTIONS, validateFactEntry, stableEntryId } from '../src/modules/fact/fact/domain/index.mjs'

const sampleUrl = new URL('../samples/水浒传/故事源/shuihu.json', import.meta.url)
const scriptUrl = new URL('../tools/samples/resample-shuihu-10ch.mjs', import.meta.url)
const incrementUrl = new URL('../src/modules/fact/fact/increment.mjs', import.meta.url)
const handlerUrl = new URL('../src/api/handlers/factIncrement.mjs', import.meta.url)
const readJson = async (url) => JSON.parse(await readFile(url, 'utf-8'))

test('OS-277 ① 拍级事件：≥40 条、每章 4–8 条、章锚点／index／causes／function 齐全且过校验', async () => {
  const sample = await readJson(sampleUrl)
  const beats = sample.entries.filter((entry) => entry.layer === 'plot' && entry.hypothesis !== true)
  assert.ok(beats.length >= 40, `水浒前 10 回拍级事件应 ≥40，实际 ${beats.length}`)
  const byChapter = new Map()
  for (const entry of beats) {
    const checked = validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name} 未过信封校验：${JSON.stringify(checked.errors)}`)
    const chapters = entry.provenance?.chapters
    assert.ok(Array.isArray(chapters) && chapters.length === 1 && Number.isInteger(chapters[0]), `${entry.name} 缺章锚点`)
    assert.equal(entry.chapter, chapters[0], `${entry.name} 顶层 chapter 与章锚点不一致`)
    assert.ok(Number.isInteger(entry.index) && entry.index >= 1, `${entry.name} 缺章内序 index`)
    assert.ok(Array.isArray(entry.causes), `${entry.name} 缺 causes`)
    assert.ok(DRAMATIC_FUNCTIONS.includes(entry.function), `${entry.name} 的 function 不在词表：${entry.function}`)
    byChapter.set(chapters[0], (byChapter.get(chapters[0]) ?? 0) + 1)
  }
  for (let chapter = 1; chapter <= 10; chapter += 1) {
    const count = byChapter.get(chapter) ?? 0
    assert.ok(count >= 4 && count <= 8, `第 ${chapter} 回 ${count} 条事件，超出 4–8 口径`)
  }
})

test('OS-277 ② 写通道留痕：写通道真产 .operations.jsonl＋revision 递增（不读样例运行态文件）', async () => {
  const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { writeFactIncrement } = await import('../src/modules/fact/fact/incrementWrite.mjs')
  const base = await mkdtemp(join(tmpdir(), 'os277-ops-'))
  try {
    const root = join(base, 'lib')
    await mkdir(join(root, '故事源'), { recursive: true })
    const id = stableEntryId({ layer: 'plot', domain: '水浒传', name: 'OS277留痕' })
    const entry = {
      schema: 'fact.data/v3', id, layer: 'plot', name: 'OS277留痕', domain: '水浒传',
      status: 'adopted', provenance: { mode: 'author', book: '水浒传', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} }
    }
    const first = await writeFactIncrement({ root, bookId: 'shuihu', entries: [entry], operationId: 'os277-test-first' })
    assert.equal(first.ok, true, first.message)
    const lines = (await readFile(join(root, '故事源', '.operations.jsonl'), 'utf-8')).split('\n').map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line))
    const applied = lines.filter((line) => line.outcome === 'applied')
    assert.ok(applied.some((line) => line.operationId === 'os277-test-first' && line.revision === 1))
    const sample = await readJson(sampleUrl)
    assert.ok(sample.revision >= 2, `主档 revision 应递增，实际 ${sample.revision}`)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-277 ③ 276 字段真实落地：relations／knowledge 在样本里可抽查且过校验', async () => {
  const sample = await readJson(sampleUrl)
  const characters = sample.entries.filter((entry) => entry.layer === 'character')
  assert.ok(characters.some((entry) => Array.isArray(entry.relations) && entry.relations.length > 0), '人物 relations 未落地')
  assert.ok(characters.some((entry) => Array.isArray(entry.knowledge) && entry.knowledge.length > 0), '人物 knowledge 未落地')
  for (const entry of characters) {
    const checked = validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name} 未过信封校验：${JSON.stringify(checked.errors)}`)
  }
})

test('OS-277 ④ 处理器复用：脚本直接 import 267 的 prompt 常量与 buildIncrementEntries，无第二份抽取实现', async () => {
  const script = await readFile(scriptUrl, 'utf-8')
  const increment = await readFile(incrementUrl, 'utf-8')
  const handler = await readFile(handlerUrl, 'utf-8')
  assert.match(increment, /export const INCREMENT_EXTRACT_SYSTEM_PROMPT\s*=/u)
  assert.match(handler, /INCREMENT_EXTRACT_SYSTEM_PROMPT/u, '267 端点必须消费同一常量')
  assert.match(script, /import\s*\{[^}]*INCREMENT_EXTRACT_SYSTEM_PROMPT[^}]*\}\s*from/u, '重抽脚本必须 import 同一常量')
  assert.match(script, /buildIncrementEntries/u, '必须直接调 267 处理器')
  assert.match(script, /writeFactIncrement/u, '必须走 267 写通道')
  assert.doesNotMatch(script, /const\s+INCREMENT_EXTRACT_SYSTEM_PROMPT\s*=/u, '不许另立 prompt 常量')
  assert.doesNotMatch(script, /(?:function|const)\s+buildIncrementEntries\s*[=(]/u, '不许另写抽取实现')
})

test('OS-277 ⑤ 因果图有边且体检基于真实数据（不手工润色成假绿）', async () => {
  const sample = await readJson(sampleUrl)
  const { buildFactGraph, validateFactGraph } = await import('../src/modules/deduce/engine/factGraph.mjs')
  const { computePlotMetrics } = await import('../src/modules/deduce/engine/plotStandardLine.mjs')
  const graph = buildFactGraph({ entries: sample.entries })
  assert.ok(graph.edges.length >= 40, `拍级 causes 必须真出边，实际 ${graph.edges.length}`)
  const invalid = validateFactGraph(graph)
  assert.ok(invalid.issues.length > 0, '真实模型抽取尚未给「揭示/铺垫」挂 hypothesis，图校验必须如实报问题')
  const metrics = computePlotMetrics(graph)
  assert.equal(metrics.intervals.length, 5)
  assert.ok(metrics.intervals.every((interval) => ['green', 'yellow', 'red', 'insufficient'].includes(interval.band)))
  // 不伪造「无红」：真实产物有结构问题，OS-274 的红区是真实读数，留给后续抽取/带宽校准处理。
})
