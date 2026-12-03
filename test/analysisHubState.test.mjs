/**
 * OS-269 智能分析卡回归反例（node:test，零依赖）。
 *
 * 这一组用例先于修复写出，钉死四个已复现缺陷中的三个（第四个「剧情存整章正文」
 * 同在本文件）：
 *   ① 跨章串结果：同一 fixture 两章，先跑 A 章再切 B 章，B 章不得显示 A 章结果；
 *   ② 单模块重跑清空其它模块：跑点评只提交 editor，不得带 ooc/plot；
 *   ③ 剧情把整章正文存进状态：提案只留 kind:'proposal'＋diff，不得有 base 全文。
 *
 * 只调 createAnalysisHub 的纯视图面，不碰 DOM；api 用假函数注入，不连 daemon。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnalysisHub, __setAnnotationPrimitives } from '../public/views/analysisHub.mjs'
import * as annotationPrimitives from '../src/protocol/analysisAnnotation.mjs'

// 浏览器里这些原语由 /src/protocol/analysisAnnotation.mjs 提供；Node 测试注入同一份模块。
__setAnnotationPrimitives(annotationPrimitives)

const esc = (value) => String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
const text = (value) => String(value ?? '')
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

function fakeEnv() {
  const state = {
    current: { path: '/fixture/root' },
    chapterFile: '正文/001-A.md',
    chapterText: '第A段正文。\n\n第A段第二块。',
    analyze: { dismissed: {}, result: null }
  }
  const calls = []
  const saved = {
    '正文/001-A.md': {
      file: '正文/001-A.md',
      textHash: 'hash-a',
      modules: { editor: [{ title: 'A 章点评', detail: 'A 章细节', suggestion: 'A 改法', source: 'agent' }] },
      annotations: [{ id: 'editor:a1', module: 'editor', severity: 'medium', anchor: { para: 0, quote: '第A段正文。', offset: 0 }, title: 'A 章点评', detail: 'A 章细节', suggestion: 'A 改法', actions: ['locate', 'dismiss', 'discuss'], source: 'agent' }]
    },
    '正文/002-B.md': {
      file: '正文/002-B.md',
      textHash: 'hash-b',
      modules: { editor: [{ title: 'B 章点评', detail: 'B 章细节', suggestion: 'B 改法', source: 'agent' }] },
      annotations: [{ id: 'editor:b1', module: 'editor', severity: 'medium', anchor: { para: 0, quote: '第B段正文。', offset: 0 }, title: 'B 章点评', detail: 'B 章细节', suggestion: 'B 改法', actions: ['locate', 'dismiss', 'discuss'], source: 'agent' }]
    }
  }
  const api = async (url, options = {}) => {
    calls.push({ url, options })
    if (url.startsWith('/api/analysis/state?')) {
      const params = new URL(url, 'http://127.0.0.1').searchParams
      const payload = saved[params.get('file')]
      return payload ? { ok: true, state: payload, dismissed: {} } : { ok: true, state: null, dismissed: {} }
    }
    if (url === '/api/analysis/state' && options.method === 'PUT') return { ok: true, state: JSON.parse(options.body) }
    if (url === '/api/analysis/run') return { ok: true, jobId: 'job-1' }
    if (url.startsWith('/api/jobs?')) {
      return { jobs: [{ id: 'job-1', state: 'done', result: { text: '[{"title":"模型标题","detail":"模型细节","suggestion":"模型改法"}]' } }] }
    }
    if (url.startsWith('/api/agent/config')) return { configured: true, model: 'stub' }
    if (url.startsWith('/api/reference/note')) return { note: { text: '角色卡全文' } }
    if (url.startsWith('/api/reference?')) return { notes: [{ path: '世界书/人物/甲.md', title: '甲', tags: ['人物'] }] }
    return {}
  }
  return { state, calls, api }
}

const noop = () => {}

function makeHub(env) {
  return createAnalysisHub({
    state: env.state,
    api: env.api,
    render: noop,
    esc,
    text,
    analyzePanelHtml: () => '',
    chapterText: () => env.state.chapterText
  })
}

test('① 跨章串结果：先载入 A 章，切到 B 章后必须显示 B 章点评而不是 A 章', async () => {
  const env = fakeEnv()
  const hub = makeHub(env)
  hub.handle('an-tab', { dataset: { tab: 'editor' } })
  hub.html()
  await flush()
  let html = hub.html()
  assert.match(html, /A 章点评/u, '初始章应载入 A 章结果')

  env.state.chapterFile = '正文/002-B.md'
  env.state.chapterText = '第B段正文。\n\n第B段第二块。'
  html = hub.html()
  await flush()
  html = hub.html()
  assert.match(html, /B 章点评/u, '换章后应重载 B 章结果')
  assert.doesNotMatch(html, /A 章点评/u, '换章后不得残留 A 章结果')
})

test('② 单模块重跑只提交变更模块：跑点评不得把 ooc/plot 一起全量写回', async () => {
  const env = fakeEnv()
  globalThis.fetch = async () => ({ json: async () => ({ configured: true, model: 'stub' }) })
  const hub = makeHub(env)
  hub.handle('an-tab', { dataset: { tab: 'editor' } })
  await flush()
  await hub.handle('an-editor-run', { dataset: {} })
  const puts = env.calls.filter((call) => call.url === '/api/analysis/state' && call.options.method === 'PUT')
  assert.ok(puts.length >= 1, '点评跑完应落盘一次')
  const body = JSON.parse(puts.at(-1).options.body)
  assert.deepEqual(Object.keys(body.modules || {}), ['editor'], '只提交 editor 键，不得全量覆盖 ooc/plot')
})

test('③ 剧情提案只存 kind:proposal＋diff，不存整章 base 正文', async () => {
  const env = fakeEnv()
  globalThis.fetch = async () => ({ json: async () => ({ configured: true, model: 'stub' }) })
  const hub = makeHub(env)
  hub.handle('an-tab', { dataset: { tab: 'plot' } })
  await flush()
  await hub.handle('an-plot-run', { dataset: {} })
  const puts = env.calls.filter((call) => call.url === '/api/analysis/state' && call.options.method === 'PUT')
  assert.ok(puts.length >= 1, '剧情提案跑完应落盘一次')
  const body = JSON.parse(puts.at(-1).options.body)
  const plot = body.modules?.plot
  assert.ok(plot, '状态里应有 plot 提案')
  assert.equal(plot.kind, 'proposal', '剧情结果必须是提案形状')
  assert.ok(typeof plot.diff === 'string' && plot.diff.length > 0, '提案必须带 diff 字段')
  assert.equal(plot.base, undefined, '不得再存整章 base')
  assert.doesNotMatch(JSON.stringify(plot), /第A段正文/u, '状态里不得出现整章正文副本')
})
