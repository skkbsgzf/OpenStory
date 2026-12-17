/** API/MCP/Agent 同源证明与激活接线；不 import 工作台到宿主/其他模块。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createServer } from 'node:http'
import { activate, workbenchKnowledgeService } from '../src/modules/knowledge-base/index.mjs'
import { KnowledgeSearchService } from '../src/modules/knowledge-base/knowledgeSearchService.mjs'
import { createHandlers } from '../src/modules/knowledge-base/handlers.mjs'
import { knowledgeCacheRoot, previewKnowledgeLibrary, readKnowledgeLibraries, registerKnowledgeLibrary, writeKnowledgeLibraries } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'
import { providerConfigForModules, providerConfigPath } from '../src/host/providerConfig.mjs'
import { knowledgeRuntimeOptions } from '../src/host/knowledgeRuntimeManager.mjs'
import { knowledgeBaseEndpoints } from '../src/api/contracts/knowledgeBase.mjs'
import { validateRequest, validateResponse } from '../src/api/contracts.mjs'
import { knowledgeReferenceLine } from '../src/services/systemPrompt.mjs'

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-consumers-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'kb')
  const env = { LOCALAPPDATA: join(base, 'local'), APPDATA: join(base, 'local') }
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({
    schema: 'openstory.knowledge-base@1', schemaVersion: 1, id: 'consumers', name: '同源夹具', version: '1.0.0',
    vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', category: '写作', categories: [' 写作 ', '技法'],
    formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 1000 },
    tagMap: {}, nodeMap: {}, edgeMap: {}
  }))
  await writeFile(join(root, 'docs/index.md'), '---\ntags: [文档标签]\n---\n# 索引\n\n同源正文。')
  const preview = await previewKnowledgeLibrary({ root }, env)
  assert.equal(preview.ok, true)
  await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)
  const current = await readKnowledgeLibraries(env)
  current.table.libraries[0].index = {
    status: 'fresh', contentRevision: current.table.libraries[0].contentRevision,
    indexHash: 'consumer-index', runtimeVersion: 'hypergraph-test', builtAt: new Date().toISOString(), error: null
  }
  await writeKnowledgeLibraries(current.table, env)
  return { base, root, env }
}

function response() {
  return { statusCode: 0, body: '', writeHead(status) { this.statusCode = status }, end(body) { this.body = body } }
}

async function invoke(handlers, endpoint, request, env) {
  const res = response()
  await handlers[endpoint]({ res, request, context: { env } })
  return { status: res.statusCode, payload: JSON.parse(res.body) }
}

function fakeRuntime(events) {
  return {
    health: async () => { events.push('health'); return { ok: true, version: 'hypergraph-test' } },
    readIndex: async ({ libraryId, contentRevision }) => {
      events.push('readIndex')
      return { ok: true, libraryId, contentRevision, indexHash: 'consumer-index', indexPath: join(tmpdir(), 'consumer-published') }
    },
    query: async (payload, options) => {
      events.push('query')
      assert.equal(payload.signal ?? null, null)
      assert.equal(options.signal ?? null, null)
      return { ok: true, hits: [{ ref: 'docs/index.md', title: '索引', text: '同源正文。', chunkId: 'c1', provenance: { locator: 'official:c1' } }] }
    }
  }
}

test('激活：handler 与 Agent 钩子共用同一个 KnowledgeSearchService，配置异步读取', async (t) => {
  const { env } = await fixture(t)
  const events = []
  let runtimeReads = 0
  let providerReads = 0
  const runtime = fakeRuntime(events)
  runtime.health = async () => { events.push('health'); return { ok: true, version: 'hypergraph-test' } }
  const host = {
    env,
    sendError(res, code, message) { res.writeHead(400); res.end(JSON.stringify({ ok: false, error: { code, message } })) },
    sendJson(res, status, payload) { res.writeHead(status); res.end(JSON.stringify(payload)) },
    text: String,
    knowledgeRuntimeOptions: async () => {
      runtimeReads++
      return { runtime: { python: '/fixed/python', worker: '/fixed/worker.py' }, runtimeCommit: 'commit', runtimeLockSha256: 'lock' }
    },
    providerConfigForModules: async () => {
      providerReads++
      return {
        embedding: { enabled: true, provider: 'local', endpoint: 'http://127.0.0.1:8808' },
        text: { enabled: true, backend: 'http', endpoint: 'http://127.0.0.1:1', model: 'text' }
      }
    }
  }
  const resolve = (id) => {
    if (id === 'base.write') return { ok: true, capability: {} }
    if (id === 'knowledge.retrieval') return { ok: true, capability: runtime }
    return { ok: false }
  }
  const contribution = await activate({ host, resolve })
  t.after(() => contribution.hooks.startup.knowledgeBase()())
  const service = workbenchKnowledgeService()
  assert.ok(service instanceof KnowledgeSearchService)
  assert.equal(service.resolveCapability(), runtime)
  assert.equal(resolve('knowledge.retrieval').capability, runtime)
  assert.equal(typeof runtime.health, 'function')
  const api = await invoke(contribution.handlers, 'knowledgeSearch', { query: '同源', scope: 'global' }, env)
  assert.equal(api.status, 200, JSON.stringify(api.payload))
  const agent = await contribution.hooks.promptContext.knowledgeBase('', '', { query: '同源' })
  assert.deepEqual(agent, api.payload.hits, 'Agent 不重查、不重排，直接复用 service 结果')
  assert.equal(events.filter((name) => name === 'query').length, 1, '同查询命中同一 service 缓存', JSON.stringify(events))
  assert.equal(providerReads, 2, 'API 与 Agent 各保留一次异步配置读取')
  assert.ok(runtimeReads >= 1, '宿主 runtime 能力按查询异步读取')
})

test('API/MCP/Agent：三通道 hits 与 provenance 完全同源，分类不冒充文档 tags', async (t) => {
  const { base, env } = await fixture(t)
  const events = []
  const runtime = fakeRuntime(events)
  const service = new KnowledgeSearchService({
    env, resolveCapability: () => runtime,
    runtimeOptionsProvider: async () => ({ runtime: { python: '/fixed/python', worker: '/fixed/worker.py' } }),
    providerOptionsProvider: async () => ({}), cacheRootProvider: () => knowledgeCacheRoot(env)
  })
  const handlers = createHandlers({ host: {
    env, text: String,
    sendError(res, code, message) { res.writeHead(400); res.end(JSON.stringify({ ok: false, error: { code, message } })) },
    sendJson(res, status, payload) { res.writeHead(status); res.end(JSON.stringify(payload)) }
  }, service })
  const api = await invoke(handlers, 'knowledgeSearch', { query: '同源', scope: 'global', categories: ['写作'] }, env)
  assert.equal(api.status, 200, JSON.stringify(api.payload))
  assert.equal(api.payload.ok, true, JSON.stringify({ api, events }))
  assert.equal(api.payload.scope, 'global')
  assert.deepEqual(api.payload.libraries.map((library) => library.libraryId), ['consumers'])
  assert.equal(events.filter((name) => name === 'query').length, 1, JSON.stringify(events))
  const documents = await invoke(handlers, 'knowledgeDocumentsGet', { libraryId: 'consumers' }, env)
  assert.equal(documents.status, 200)
  assert.deepEqual(documents.payload.classification, { category: '写作', categories: ['写作', '技法'] })
  assert.deepEqual(documents.payload.documents[0].tags, ['文档标签'])
  assert.equal(documents.payload.documents[0].category, undefined)

  let rpcPayload = null
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    rpcPayload = JSON.parse(body)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(api.payload))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => new Promise((done) => server.close(done)))
  const port = server.address().port
  const mcp = await fetch(`http://127.0.0.1:${port}/api/knowledge/search`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '同源', scope: 'global', categories: ['写作'] })
  }).then((res) => res.json())
  assert.deepEqual(mcp, api.payload, 'MCP HTTP 薄适配不裁剪 canonical hits')
  const agent = await service.search({ query: '同源', scope: 'global', categories: ['写作'] })
  assert.deepEqual(agent, api.payload)
  assert.equal(rpcPayload.query, '同源')
  assert.equal(events.filter((name) => name === 'query').length, 1, JSON.stringify(events))
  assert.equal(api.payload.hits[0].provenance.indexHash, 'consumer-index')
  assert.equal(api.payload.hits[0].provenance.documentRef, 'docs/index.md')
})

test('Agent 钩子：默认 global，显式 libraryId 保持单库，catalog 不泄漏全文', async (t) => {
  const { env } = await fixture(t)
  const events = []
  const runtime = fakeRuntime(events)
  const host = {
    env, text: String,
    sendError(res, code, message) { res.writeHead(400); res.end(JSON.stringify({ ok: false, error: { code, message } })) },
    sendJson(res, status, payload) { res.writeHead(status); res.end(JSON.stringify(payload)) },
    knowledgeRuntimeOptions: async () => ({ runtime: { python: '/fixed/python', worker: '/fixed/worker.py' } })
  }
  const contribution = await activate({ host, resolve: (id) => id === 'base.write' ? { ok: true, capability: {} } : { ok: true, capability: runtime } })
  t.after(() => contribution.hooks.startup.knowledgeBase()())
  const originalSearch = workbenchKnowledgeService().search.bind(workbenchKnowledgeService())
  const scopes = []
  workbenchKnowledgeService().search = async (options) => { scopes.push(options); return originalSearch(options) }
  const global = await contribution.hooks.promptContext.knowledgeBase('', '', { query: '默认全局' })
  assert.equal(scopes[0].scope, 'global')
  assert.equal(global[0].libraryName, '同源夹具')
  assert.equal(global[0].libraryVersion, '1.0.0')
  assert.ok(global[0].contentRevision)
  const single = await contribution.hooks.promptContext.knowledgeBase('', '', { query: '显式单库', libraryId: 'consumers' })
  assert.equal(scopes[1].scope, 'active')
  assert.deepEqual(single.map((hit) => hit.libraryId), ['consumers'])
  const catalog = await invoke(contribution.handlers, 'knowledgeDocumentsGet', {}, env)
  assert.equal(catalog.status, 200, JSON.stringify(catalog.payload))
  assert.equal(catalog.payload.scope, 'global')
  assert.equal(catalog.payload.items.length, 1)
  assert.equal(catalog.payload.items[0].text, undefined)
  assert.equal(catalog.payload.items[0].root, undefined)
  assert.equal(JSON.stringify(catalog.payload).includes(env.LOCALAPPDATA), false)
})

test('systemPrompt 参考行：显示库名/ref/版本/修订，不抹掉来源', () => {
  const revision = 'a'.repeat(64)
  const line = knowledgeReferenceLine({
    title: '索引', ref: 'docs/index.md', text: '同源正文。', libraryName: '同源夹具',
    libraryVersion: '1.0.0', contentRevision: revision
  })
  assert.match(line, /库：同源夹具/u)
  assert.match(line, /docs\/index\.md/u)
  assert.match(line, /版本：1\.0\.0/u)
  assert.ok(line.includes(`修订：${revision}`))
  assert.match(line, /同源正文。/u)
})

test('知识库契约：搜索范围与全局 catalog 形状可校验（OS-319d 起 16 个端点，含问答、装包与作家书桌）', async () => {
  assert.equal(Object.keys(knowledgeBaseEndpoints).length, 16)
  // OS-264 新增 knowledgeAsk：问答请求/响应形状可校验（等待模式与任务球模式共用响应）
  const askRequest = validateRequest('knowledgeAsk', { query: '三品官员的老婆该叫什么', wait: true, scope: 'global' })
  assert.equal(askRequest.ok, true, JSON.stringify(askRequest.errors))
  const askResponse = validateResponse('knowledgeAsk', { ok: true, answer: '淑人[1]', citations: [], evidence: [], libraries: [], noEvidence: false, diagnostics: [], async: false })
  assert.equal(askResponse.ok, true, JSON.stringify(askResponse.errors))
  const askJob = validateResponse('knowledgeAsk', { ok: true, async: true, jobId: 'job-1' })
  assert.equal(askJob.ok, true, JSON.stringify(askJob.errors))
  const searchRequest = validateRequest('knowledgeSearch', { query: 'x', scope: 'global', libraryIds: ['consumers'], categories: ['写作'] })
  assert.equal(searchRequest.ok, true, JSON.stringify(searchRequest.errors))
  const response = validateResponse('knowledgeSearch', { ok: true, scope: 'global', hits: [], libraries: [], provider: 'fixture' })
  assert.equal(response.ok, true, JSON.stringify(response.errors))
  const single = validateResponse('knowledgeSearch', { ok: true, scope: 'active', hits: [], libraries: [], provider: 'fixture', provenance: {} })
  assert.equal(single.ok, true, JSON.stringify(single.errors))
  const catalog = validateResponse('knowledgeDocumentsGet', { ok: true, scope: 'global', items: [], libraries: [] })
  assert.equal(catalog.ok, true, JSON.stringify(catalog.errors))
  const documents = validateResponse('knowledgeDocumentsGet', { ok: true, libraryId: 'consumers', documents: [], tags: [], contentRevision: 'r', indexStatus: 'stale', graph: {} })
  assert.equal(documents.ok, true, JSON.stringify(documents.errors))
})

test('宿主能力：真实 provider 配置异步读取，HTTP/DSH 工厂选择正确且不泄露 key', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-provider-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const env = { LOCALAPPDATA: base, APPDATA: base, DSH_CLI: 'fixed-dsh', DSH_PROFILE: 'fixed-profile' }
  const path = providerConfigPath(env)
  await mkdir(dirname(path), { recursive: true })
  const secret = ['not', 'a', 'real', 'key'].join('-')
  await writeFile(path, JSON.stringify({
    schema: 'openstory.provider@1',
    text: { enabled: true, backend: 'http', endpoint: 'http://127.0.0.1:1/v1/chat/completions', model: 'text-model', apiKey: secret },
    embedding: { enabled: true, provider: 'local', endpoint: 'http://127.0.0.1:8808', model: 'embed-model', dim: 512, timeoutMs: 30000 }
  }))
  const pending = providerConfigForModules({ env })
  assert.equal(typeof pending.then, 'function')
  const config = await pending
  const service = new KnowledgeSearchService({ env, host: { providerConfigForModules: async () => config } })
  const options = await service.providerOptions()
  assert.ok(options, JSON.stringify(options))
  assert.equal(options.embeddingModule, 'openstory_local_embedding')
  assert.equal(options.embeddingFactory, 'make_embedding')
  assert.equal(options.llmModule, 'openstory_http_llm')
  assert.equal(options.llmFactory, 'make_llm')
  assert.ok(options, JSON.stringify(config))
  assert.equal(options.llmConfig.apiKey, secret)
  assert.equal(options.llmConfig.endpoint, config.text.endpoint)
  assert.equal(options.embeddingConfig.endpoint, config.embedding.endpoint)
  assert.equal(JSON.stringify(options).includes('apiKeySet'), false)

  const dshEnv = { ...env, DSH_CLI: 'dsh-fixed' }
  const dsh = await providerConfigForModules({ env: dshEnv })
  dsh.text = { ...dsh.text, backend: 'runtime', model: 'provider/model', dshCmd: 'dsh-fixed', profile: 'fixed-profile' }
  const dshOptions = await new KnowledgeSearchService({ env: dshEnv, host: { providerConfigForModules: async () => dsh } }).providerOptions()
  assert.equal(dshOptions.llmModule, 'openstory_dsh_llm')
  assert.equal(dshOptions.llmConfig.dshCmd, 'dsh-fixed')
  assert.equal(dshOptions.llmConfig.profile, 'fixed-profile')
  assert.equal(dshOptions.llmConfig.model, 'provider/model')

  const pendingRuntime = knowledgeRuntimeOptions({ env })
  assert.equal(typeof pendingRuntime.then, 'function')
  const runtime = await pendingRuntime
  assert.equal(runtime.python, runtime.runtime.python)
  assert.equal(runtime.worker, runtime.runtime.worker)
  assert.match(runtime.runtimeCommit, /^[a-f0-9]{40}$/u)
  assert.match(runtime.runtimeLockSha256, /^[a-f0-9]{64}$/u)
})

void readFile
