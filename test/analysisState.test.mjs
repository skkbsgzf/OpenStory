/**
 * OS-269 分析状态端点：dismissed 单独落盘、按模块合并、契约 null 形状、compose 接入与降级。
 *
 * 测试纪律（OS-169）：临时 daemon（port: 0）＋临时 LOCALAPPDATA＋临时样例库；
 * 不连 8807、不读作者真库、不依赖真实模型（无 provider 时断言 PROVIDER_UNAVAILABLE）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'

const FILE = '正文/001-第一回 张天师祈禳瘟疫.md'

async function putState(fixture, body) {
  return fixture.json('/api/analysis/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root: fixture.root, file: FILE, ...body })
  })
}

async function getState(fixture) {
  return fixture.json(`/api/analysis/state?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent(FILE)}`)
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf-8'))

test('dismissed 落独立文件：PUT dismiss → 刷新 GET 仍回；模块结果 PUT 不清 dismissed', async () => {
  await withTempDaemon(async (fixture) => {
    const first = await putState(fixture, {
      textHash: 'hash-1',
      modules: { editor: [{ title: '点评一', detail: 'd1', suggestion: 's1', source: 'agent' }] }
    })
    assert.equal(first.status, 200, JSON.stringify(first.payload))
    assert.deepEqual(first.payload.dismissed, {})

    const dismissed = await putState(fixture, {
      dismissed: { 'editor:aaa': true, 'style:bbb': true }
    })
    assert.equal(dismissed.status, 200, JSON.stringify(dismissed.payload))
    assert.deepEqual(dismissed.payload.dismissed, { 'editor:aaa': true, 'style:bbb': true })
    assert.equal(dismissed.payload.state, null, '只给 dismissed 时 state 回 null')

    // ① 刷新 GET 仍回 dismiss；② 模块结果还在（按模块合并没有被 dismiss 清掉）
    const after = await getState(fixture)
    assert.equal(after.status, 200)
    assert.deepEqual(after.payload.dismissed, { 'editor:aaa': true, 'style:bbb': true })
    assert.equal(after.payload.state.modules.editor.length, 1)

    // ③ 再写模块结果：dismissed 文件不得被重写/清空
    await putState(fixture, { textHash: 'hash-2', modules: { ooc: { '世界书/人物/洪信.md': { verdict: '像' } } } })
    const dismissedPath = join(fixture.root, '.openstory', 'analysis', 'dismissed.json')
    const onDisk = await readJson(dismissedPath)
    assert.deepEqual(onDisk.dismissed[FILE], { 'editor:aaa': true, 'style:bbb': true })

    // ④ 撤销一条
    const undone = await putState(fixture, { dismissed: { 'editor:aaa': false } })
    assert.deepEqual(undone.payload.dismissed, { 'style:bbb': true })
  })
})

test('复核 P2 回归：文风 annotation 带 legacyId，dismiss 指纹后旧卡过滤表同步（死桥修复）', async () => {
  const { fromChapterIssues } = await import('../src/protocol/analysisAnnotation.mjs')
  const chapterText = '忽然一阵怪风。\n\n第二段。'
  const list = fromChapterIssues([
    { id: 'habit-word-忽然-0', type: 'habit', severity: 'high', label: '禁用词「忽然」', excerpt: '忽然一阵怪风', detail: 'd', paragraph: 0 }
  ], { text: chapterText })
  assert.equal(list.length, 1)
  assert.equal(list[0].legacyId, 'habit-word-忽然-0', 'legacyId 必须带上源 issue.id——旧卡「解决」按钮靠它映射到统一指纹')
})

test('按模块合并：只跑 OOC 不清点评与剧情', async () => {
  await withTempDaemon(async (fixture) => {
    await putState(fixture, {
      textHash: 'h1',
      modules: {
        editor: [{ title: '点评一' }],
        plot: { title: '旧提案', kind: 'proposal', diff: '-a\n+b' }
      }
    })
    const second = await putState(fixture, { textHash: 'h2', modules: { ooc: { '世界书/人物/洪信.md': { verdict: '有点偏' } } } })
    assert.equal(second.status, 200)
    const modules = second.payload.state.modules
    assert.deepEqual(Object.keys(modules).sort(), ['editor', 'ooc', 'plot'], '三个模块都必须还在')
    assert.equal(modules.editor[0].title, '点评一')
    assert.equal(modules.plot.kind, 'proposal')
    assert.equal(modules.ooc['世界书/人物/洪信.md'].verdict, '有点偏')
  })
})

test('换章不串：两章各自的状态文件互不影响，dismissed 也按 file 分键', async () => {
  await withTempDaemon(async (fixture) => {
    const other = '正文/002-第二回 王教头私走延安府 九纹龙大闹史家村.md'
    await putState(fixture, { textHash: 'a', modules: { editor: [{ title: 'A 章点评' }] } })
    await fixture.json('/api/analysis/state', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, file: other, textHash: 'b', modules: { editor: [{ title: 'B 章点评' }] }, dismissed: { 'editor:b': true } })
    })
    const a = await getState(fixture)
    const b = await fixture.json(`/api/analysis/state?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent(other)}`)
    assert.equal(a.payload.state.modules.editor[0].title, 'A 章点评')
    assert.equal(b.payload.state.modules.editor[0].title, 'B 章点评')
    assert.deepEqual(a.payload.dismissed, {}, 'A 章的 dismissed 不得混进 B 章')
    assert.deepEqual(b.payload.dismissed, { 'editor:b': true })
  })
})

test('日志：analysis 与 dismiss 各自留痕在同一 .openstory/log/分析/ 树下', async () => {
  await withTempDaemon(async (fixture) => {
    await putState(fixture, { textHash: 'h', modules: { editor: [{ title: 't' }] }, dismissed: { 'editor:x': true } })
    const dir = join(fixture.root, '.openstory', 'log', '分析')
    const month = new Date().toISOString().slice(0, 7)
    const lines = (await readFile(join(dir, month + '.jsonl'), 'utf-8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.ok(lines.some((line) => line.op === 'analysis'), '应有 op:analysis 记录')
    assert.ok(lines.some((line) => line.op === 'dismiss'), '应有 op:dismiss 记录')
  })
})

test('契约：analysisStateGet 的 state 允许 null；响应形状合法', async () => {
  assert.equal(validateResponse('analysisStateGet', { ok: true, state: null, dismissed: {} }).ok, true, 'state:null 必须过契约')
  assert.equal(validateResponse('analysisStateGet', { ok: true, state: { file: 'x' } }).ok, true)
  assert.equal(validateResponse('analysisStatePut', { ok: true, state: null, dismissed: { 'a:b': true } }).ok, true)
  await withTempDaemon(async (fixture) => {
    const empty = await getState(fixture)
    assert.equal(empty.status, 200)
    assert.doesNotThrow(() => validateResponse('analysisStateGet', empty.payload))
    assert.equal(validateResponse('analysisStateGet', empty.payload).ok, true, '空库回 null 也必须合法')
  })
})

test('analysisRun：无 provider 回 PROVIDER_UNAVAILABLE，不静默降级跑', async () => {
  await withTempDaemon(async (fixture) => {
    // 断开临时 provider 配置：删掉上游后 purposeReady 不成立。
    await rm(join(fixture.appData, 'OpenStory', 'provider-config.json'), { force: true })
    const result = await fixture.json('/api/analysis/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, module: 'editor', prompt: 'x', chapter: 1 })
    })
    assert.equal(result.status, 503, JSON.stringify(result.payload))
    assert.equal(result.payload.error?.code, 'PROVIDER_UNAVAILABLE')
  })
})

test('analysisRun：compose 备课包进提示词；多事实书未指定 bookId 回 INVALID_ENTRY', async () => {
  await withTempDaemon(async (fixture) => {
    // 第二本事实书 → compose 必须显式 bookId（不静默挑一本）
    await writeFile(join(fixture.root, '故事源', 'other-book.json'), JSON.stringify({
      book: { id: 'other-book', title: '另一本' }, revision: 1, entries: []
    }, null, 2), 'utf-8')
    // 样板库只有一本 shuihu；再加一本没条目的书也算「库里有几本事实书」
    const result = await fixture.json('/api/analysis/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, module: 'editor', prompt: '只输出 ok', chapter: 1 })
    })
    // compose 真源按「故事源/*.json」枚举事实书：库里有第二本书、又未给 bookId → 明确 INVALID_ENTRY。
    assert.equal(result.status, 400, `状态异常：${result.status} ${JSON.stringify(result.payload)}`)
    assert.equal(result.payload.error?.code, 'INVALID_ENTRY')
    assert.ok((result.payload.error?.details?.books ?? []).length >= 2, '报错必须点名有哪些书')
  }, { upstream: true })
})

test('analysisRun：compose 能力不可用时明确报降级，任务进度如实说明', async () => {
  await withTempDaemon(async (fixture) => {
    const result = await fixture.json('/api/analysis/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, module: 'editor', prompt: '只输出 ok', chapter: 99999 })
    })
    assert.equal(result.status, 200, JSON.stringify(result.payload))
    assert.ok(result.payload.jobId)
    // 第 99999 章没有大纲/条目 → 备课包仍会成功但空；这里至少断言响应里有 compose 账目
    assert.ok(result.payload.compose && typeof result.payload.compose === 'object')
  }, { upstream: true })
})

test('旧档只读迁移：GET 把旧 modules 派生为 annotations，但不改写磁盘旧档', async () => {
  await withTempDaemon(async (fixture) => {
    const dir = join(fixture.root, '.openstory', 'analysis')
    await mkdir(dir, { recursive: true })
    const legacy = {
      file: FILE,
      textHash: 'old-hash',
      modules: {
        editor: [{ title: '旧点评', detail: 'd', suggestion: 's', source: 'agent' }],
        ooc: {},
        plot: { title: '旧提案', proposal: '改第一段' }
      },
      updatedAt: '2026-11-01T00:00:00.000Z'
    }
    const target = join(dir, FILE.replace(/[\/]/gu, '__').replace(/\.md$/iu, '') + '.json')
    await writeFile(target, JSON.stringify(legacy, null, 2), 'utf-8')
    const got = await getState(fixture)
    assert.equal(got.status, 200)
    assert.ok(Array.isArray(got.payload.state.annotations), '旧档应派生 annotations')
    assert.ok(got.payload.state.annotations.some((item) => item.id && item.module === 'editor'))
    assert.equal(got.payload.legacy, undefined, '迁移成功不标 legacy')
    const onDisk = await readJson(target)
    assert.equal(onDisk.annotations, undefined, 'GET 不许把迁移结果写回旧档')
    assert.equal(onDisk.modules.editor.length, 1, '旧档 modules 原样保留')
  })
})

test('旧档坏形状：GET 原样回旧档并标 legacy:true，不覆盖', async () => {
  await withTempDaemon(async (fixture) => {
    const dir = join(fixture.root, '.openstory', 'analysis')
    await mkdir(dir, { recursive: true })
    const legacy = { file: FILE, textHash: 'h', modules: { editor: '这不是数组' } }
    const target = join(dir, FILE.replace(/[\/]/gu, '__').replace(/\.md$/iu, '') + '.json')
    await writeFile(target, JSON.stringify(legacy, null, 2), 'utf-8')
    const got = await getState(fixture)
    assert.equal(got.status, 200)
    assert.equal(got.payload.legacy, true)
    assert.equal(got.payload.state.modules.editor, '这不是数组', '坏档原样回，供只读展示')
    const onDisk = await readJson(target)
    assert.equal(onDisk.modules.editor, '这不是数组')
  })
})
