import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { knowledgeBaseHtml } from '../public/views/knowledgeBaseViews.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const library = { id: 'fixture', name: '修仙库', version: '1.0.0', enabled: true, classification: { category: '修仙', categories: ['修仙'] }, customization: { displayName: '修仙' } }
const documents = [{ libraryId: 'fixture', libraryName: '修仙库', ref: 'docs/剑修.md', title: '剑修', tags: ['人物'], chars: 20, excerpt: '以剑入道' }]

test('知识库是全局文档库：分类目录、文档阅读，不含 Wiki 交互', () => {
  const empty = knowledgeBaseHtml({ loaded: true, libraries: [], form: { kind: 'register', root: '', id: '', name: '' } })
  assert.match(empty, /还没有知识库/u)
  assert.match(empty, /登记知识库/u)
  const state = { loaded: true, libraries: [library], documents, activeRef: 'docs/剑修.md', documentLibraryId: 'fixture', documentLibrary: library, document: { ...documents[0], text: '# 剑修\n\n以剑入道' } }
  const html = knowledgeBaseHtml(state)
  assert.match(html, /全局参考文档/u)
  assert.match(html, /搜索全部文档/u)
  assert.match(html, /data-action="kb-open-document" data-kb-library="fixture" data-kb-ref="docs\/剑修.md"/u)
  assert.match(html, /kb-document-reader/u)
  assert.match(html, /以剑入道/u)
  assert.doesNotMatch(html, /data-wiki-open|data-wiki-tag|kb-graph-canvas|反链|双链|Wiki/u)
})

test('右上角搜索面板：全局命中带库身份，空态与失败分开', () => {
  const base = { loaded: true, libraries: [library], documents, searchOpen: true }
  const hits = [{ libraryId: 'fixture', ref: 'docs/剑修.md', title: '剑修', text: '以剑入道', score: 0.91, source: 'demo-fixture', provenance: { documentRef: 'docs/剑修.md', contentRevision: '1234567890abcdef', chunkId: 'demo-1' } }]
  const html = knowledgeBaseHtml({ ...base, query: '剑修如何入道', searchedQuery: '剑修如何入道', hits })
  assert.match(html, /搜索全部文档/u)
  assert.match(html, /data-action="kb-open-hit" data-kb-hit-ref="docs\/剑修.md" data-kb-hit-library="fixture"/u)
  assert.match(html, /demo-fixture · revision 12345678 · chunk demo-1/u)
  assert.match(html, /0\.910/u)
  const empty = knowledgeBaseHtml({ ...base, query: '没有答案', searchedQuery: '没有答案', hits: [] })
  assert.match(empty, /没有找到相关内容/u)
  const failed = knowledgeBaseHtml({ ...base, query: '失败', searchedQuery: '失败', searchError: 'INDEX_NOT_READY · 索引尚未就绪' })
  assert.match(failed, /INDEX_NOT_READY/u)
  assert.doesNotMatch(failed, /没有找到相关内容/u)
})

test('分类标签只展示主分类，附加分类不生成重复筛选按钮', () => {
  const html = knowledgeBaseHtml({ loaded: true, libraries: [{ ...library, classification: { category: '古典白话', categories: ['古典白话', '水浒传', '人物与事件'] } }], documents })
  assert.match(html, /data-kb-category="古典白话"/u)
  assert.doesNotMatch(html, /data-kb-category="水浒传"|data-kb-category="人物与事件"/u)
})

test('知识库 controller：全局搜索、跨库打开、Esc 与竞态保护', async () => {
  const { createKnowledgeBaseController } = await import('../public/views/knowledgeBaseController.mjs')
  const state = { view: 'knowledge-base', knowledgeBase: { libraries: [], documents: [], query: '', searchedQuery: '', document: null, hits: [], searching: false, searchError: '', searchOpen: false, category: '' } }
  const calls = []
  const api = async (path, options) => {
    calls.push({ path, options })
    if (path === '/api/knowledge/search') return { ok: true, hits: [{ libraryId: 'other', ref: 'docs/剑修.md', title: '剑修', text: '以剑入道' }] }
    if (path === '/api/knowledge/search') return { ok: true, hits: [{ libraryId: 'other', ref: 'docs/剑修.md', title: '剑修', text: '以剑入道' }] }
    if (path.startsWith('/api/knowledge/document?')) return { ok: true, document: { ...documents[0], libraryId: path.includes('libraryId=other') ? 'other' : 'fixture', text: '接口返回的正文' } }
    throw new Error(`unexpected API ${path}`)
  }
  let renders = 0
  const controller = createKnowledgeBaseController({ state, api, render: () => { renders += 1 }, esc: String, text: String, go() {} })
  state.knowledgeBase.query = '   '
  await controller.search()
  assert.equal(calls.length, 0, '空查询不发请求')
  state.knowledgeBase.query = '剑修'
  await controller.keydown({ id: 'kb-global-query' }, { key: 'Enter', preventDefault() {} })
  assert.equal(calls[0].path, '/api/knowledge/search')
  assert.deepEqual(JSON.parse(calls[0].options.body), { scope: 'global', categories: [], query: '剑修' })
  assert.equal(state.knowledgeBase.hits.length, 1)
  await controller.click({ dataset: { action: 'kb-open-hit', kbHitRef: 'docs/剑修.md', kbHitLibrary: 'other' }, hasAttribute: () => false })
  assert.match(calls.at(-1).path, /libraryId=other/u)
  assert.match(calls.at(-1).path, /documentRef=docs%2F%E5%89%91%E4%BF%AE\.md/u)
  assert.equal(state.knowledgeBase.documentLibraryId, 'other')
  assert.equal(state.knowledgeBase.document.text, '接口返回的正文')
  state.knowledgeBase.searchOpen = true
  await controller.keydown({ closest: () => true }, { key: 'Escape' })
  assert.equal(state.knowledgeBase.searchOpen, false)
  assert.ok(renders > 0)
})

test('分类切换完成后重绘，并串行拒绝过期目录响应', async () => {
  const { createKnowledgeBaseController } = await import('../public/views/knowledgeBaseController.mjs')
  const state = { view: 'knowledge-base', knowledgeBase: { libraries: [library], documents: [], query: '', document: null, hits: [], searching: false, searchError: '', searchOpen: false, category: '', documentLibraryId: '', activeRef: '' } }
  let resolveFirst = null
  let calls = 0
  let renders = 0
  const api = async (path) => {
    calls += 1
    if (calls === 1) return await new Promise((resolve) => { resolveFirst = resolve })
    return { ok: true, items: [{ ...documents[0], title: '最新分类结果' }], libraries: [] }
  }
  const controller = createKnowledgeBaseController({ state, api, render: () => { renders += 1 }, text: String, go() {} })
  const first = controller.click({ dataset: { kbCategory: '修仙' }, hasAttribute: () => true })
  const second = controller.click({ dataset: { kbCategory: '' }, hasAttribute: () => true })
  resolveFirst({ ok: true, items: [{ ...documents[0], title: '过期分类结果' }], libraries: [] })
  await Promise.all([first, second])
  assert.equal(state.knowledgeBase.documents[0].title, '最新分类结果')
  assert.equal(state.knowledgeBase.category, '')
  assert.equal(state.knowledgeBase.catalogLoading, false)
  assert.ok(renders >= 4)
})

test('知识库 controller：API 路径与全局入口为生产调用', () => {
  const src = readFileSync(join(ROOT, 'public/views/knowledgeBaseController.mjs'), 'utf8')
  assert.match(src, /\/api\/knowledge\/libraries/u)
  assert.match(src, /confirm: true/u)
  assert.match(src, /scope: 'global'/u)
  const app = readFileSync(join(ROOT, 'public/app.js'), 'utf8')
  assert.match(app, /knowledgeBaseController\?\.owns\(target\)/u)
  assert.match(app, /knowledgeBaseController\.click\(target\)/u)
  assert.match(src, /owns\(target\)/u)
  const html = readFileSync(join(ROOT, 'public/index.html'), 'utf8')
  assert.match(html, /id="knowledge-global-search-trigger"/u)
  assert.match(app, /knowledgeBaseHtml: \(\) => knowledgeBaseController/u)
})
