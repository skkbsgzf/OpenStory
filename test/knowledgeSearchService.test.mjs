/** 统一检索服务：readIndex 身份、canonical hits/provenance、预算、down/stale 与缓存。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { KnowledgeSearchService } from '../src/modules/knowledge-base/knowledgeSearchService.mjs'
import { knowledgeCacheRoot, previewKnowledgeLibrary, readKnowledgeLibraries, registerKnowledgeLibrary, setKnowledgeLibraryState, writeKnowledgeLibraries } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-search-'))
  const root = join(base, 'kb')
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({
    schema: 'openstory.knowledge-base@1', schemaVersion: 1, id: 'fixture', name: '检索夹具', version: '1.0.0',
    vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', formats: ['.md'], exclude: [],
    retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 1000 }, tagMap: {}, nodeMap: {}, edgeMap: {}
  }))
  await writeFile(join(root, 'docs/index.md'), '# 索引\n\n入口')
  await writeFile(join(root, 'docs/a.md'), '# A\n\nabcdefghij')
  await writeFile(join(root, 'docs/b.md'), '# B\n\nklmnopqrst')
  const env = { LOCALAPPDATA: join(base, 'local'), APPDATA: join(base, 'local') }
  const preview = await previewKnowledgeLibrary({ root }, env)
  await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)
  const current = await readKnowledgeLibraries(env)
  const library = current.table.libraries[0]
  library.index = { status: 'fresh', contentRevision: library.contentRevision, indexHash: 'index-1', runtimeVersion: 'hypergraph-test', builtAt: new Date().toISOString(), error: null }
  await writeKnowledgeLibraries(current.table, env)
  return { base, root, env }
}

function runtimeState() {
  return {
    runtime: { python: '/fixed/python', worker: '/fixed/worker.py' },
    runtimeCommit: 'fixed-commit', runtimeLockSha256: 'fixed-lock'
  }
}

function fakeRuntime(overrides = {}) {
  return {
    health: async () => ({ ok: true, version: 'hypergraph-test', engine: 'hypergraphrag' }),
    readIndex: async ({ libraryId, contentRevision }) => ({
      ok: true, libraryId, contentRevision, indexHash: 'index-1',
      indexPath: join(tmpdir(), `published-${libraryId}`)
    }),
    query: async () => ({ ok: true, provider: 'hypergraphrag', hits: [] }),
    ...overrides
  }
}

function serviceFor(env, runtime, extra = {}) {
  return new KnowledgeSearchService({
    env, resolveCapability: () => runtime,
    runtimeOptionsProvider: async () => runtimeState(),
    providerOptionsProvider: async () => ({ embeddingModule: 'openstory_local_embedding', llmModule: 'openstory_http_llm' }),
    cacheRootProvider: () => knowledgeCacheRoot(env),
    ...extra
  })
}

test('统一检索：先 readIndex，再以绝对 indexPath 查询；signal 只在 options', async () => {
  const { base, env } = await fixture()
  try {
    const calls = []
    const controller = new AbortController()
    const runtime = fakeRuntime({
      async readIndex(input) { calls.push(['read', input]); return { ok: true, libraryId: input.libraryId, contentRevision: input.contentRevision, indexHash: 'index-1', indexPath: join(tmpdir(), 'published-fixture') } },
      async query(payload, options) {
        calls.push(['query', payload, options])
        return { ok: true, hits: [{ ref: 'docs/a.md', text: 'abcdefghij', documentHash: 'ha', chunkId: 'c1', provenance: { locator: 'official-locator', selection: { officialChunkId: 'official-1' } } }] }
      }
    })
    const result = await serviceFor(env, runtime).search({ query: '测试', signal: controller.signal })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.deepEqual(calls.map(([name]) => name), ['read', 'query'])
    assert.equal(calls[0][1].libraryId, 'fixture')
    assert.equal(calls[0][1].contentRevision, result.provenance.contentRevision)
    assert.equal(calls[1][1].indexPath, calls[0][1] && join(tmpdir(), 'published-fixture'))
    assert.equal(isAbsolute(calls[1][1].indexPath), true)
    assert.equal(calls[1][1].indexHash, 'index-1')
    assert.equal(calls[1][1].signal, undefined)
    assert.equal(calls[1][2].signal, controller.signal)
    assert.deepEqual(calls[1][2].runtime, runtimeState().runtime)
    assert.equal(result.hits[0].provenance.documentRef, 'docs/a.md')
    assert.equal(result.hits[0].provenance.chunkId, 'c1')
    assert.equal(result.hits[0].provenance.locator, 'official-locator')
    assert.deepEqual(result.hits[0].selection, { officialChunkId: 'official-1' })
    assert.equal(result.hits[0].libraryId, 'fixture')
    assert.equal(result.provenance.libraryId, 'fixture')
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('统一检索：canonical hit、去重、总预算与 provenance 缓存键', async () => {
  const { base, env } = await fixture()
  try {
    let calls = 0
    const runtime = fakeRuntime({ query: async () => { calls++; return { ok: true, provider: 'hypergraphrag', hits: [
      { ref: 'docs/a.md', title: 'A', text: 'abcdefghij', score: 0.9, documentHash: 'ha', chunkId: 'c1' },
      { ref: 'docs/a.md', title: 'A', text: 'abcdefghij', score: 0.8, documentHash: 'ha', chunkId: 'c1' },
      { ref: 'docs/b.md', title: 'B', text: 'klmnopqrst', score: 0.7, documentHash: 'hb', chunkId: 'c2' }
    ] } } })
    const service = serviceFor(env, runtime)
    const result = await service.search({ query: '测试', budgetChars: 15 })
    assert.equal(result.ok, true)
    assert.equal(result.hits.length, 2)
    const rendered = result.hits.map((hit) => hit.text).join('\n')
    assert.ok(rendered.length <= 15, JSON.stringify({ rendered, hits: result.hits }))
    assert.equal(result.hits[0].provenance.documentRef, 'docs/a.md')
    assert.equal(result.hits[0].provenance.chunkId, 'c1')
    assert.equal(result.hits[0].libraryId, 'fixture')
    assert.equal(result.provenance.libraryId, 'fixture')
    await service.search({ query: '测试', budgetChars: 15 })
    assert.equal(calls, 1, '成功结果按完整身份缓存')
    await service.search({ query: '测试', budgetChars: 16 })
    assert.equal(calls, 2, '预算变化必须换 key')
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('单库 searchOne：保留 provenance 并与全局编排共用身份', async () => {
  const { base, env } = await fixture()
  try {
    const runtime = fakeRuntime({ query: async () => ({ ok: true, hits: [{ ref: 'docs/a.md', chunkId: 'c1', text: 'abcdefghij' }] }) })
    const result = await serviceFor(env, runtime).searchOne({ query: '单库' })
    assert.equal(result.ok, true)
    assert.equal(result.provenance.libraryId, 'fixture')
    assert.equal(result.context, undefined)
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('统一检索：runtime down/stale 不返回假空 hits，切库失效', async () => {
  const { base, env } = await fixture()
  try {
    const down = new KnowledgeSearchService({ env, resolveCapability: () => null })
    assert.equal((await down.search({ query: 'x' })).code, 'PLUGIN_DEGRADED')
    const runtime = fakeRuntime({ health: async () => ({ ok: true, version: 'wrong' }) })
    const stale = serviceFor(env, runtime)
    assert.equal((await stale.search({ query: 'x' })).code, 'STALE_INDEX')
    const read = await stale.read({ documentRef: 'docs/a.md' })
    assert.equal(read.ok, true, 'runtime 不可用时文档浏览仍可用')
    assert.equal((await stale.read({ documentRef: '../secret.md' })).code, 'PATH_ESCAPE')
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('统一检索：readIndex 身份不符时拒绝 query，不伪造 provenance', async () => {
  const { base, env } = await fixture()
  try {
    let queried = false
    const runtime = fakeRuntime({ readIndex: async () => ({ ok: true, libraryId: 'other', contentRevision: 'other', indexHash: 'other', indexPath: join(tmpdir(), 'wrong') }) })
    runtime.query = async () => { queried = true; return { ok: true, hits: [] } }
    const result = await serviceFor(env, runtime).search({ query: 'x' })
    assert.equal(result.code, 'STALE_INDEX')
    assert.equal(queried, false)
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('统一检索：生产 sidecar health 包装解包 engineVersion，fresh 身份不漂移', async () => {
  const { base, env } = await fixture()
  try {
    const runtime = fakeRuntime({ health: async () => ({ ok: true, health: { engine: 'hypergraphrag', version: 'hypergraph-test', engineVersion: 'LHRLAB/HyperGraphRAG@fixed', commit: 'fixed' } }) })
    const service = serviceFor(env, runtime)
    const context = await service.context('fixture')
    assert.equal(context.ok, true)
    assert.equal(context.runtimeState.health.engineVersion, 'LHRLAB/HyperGraphRAG@fixed')
    assert.equal(context.runtimeVersion, 'LHRLAB/HyperGraphRAG@fixed')
    assert.equal(context.index.status, 'stale', '旧 runtimeVersion 必须真实判 stale，不能假 fresh')
  } finally { await rm(base, { recursive: true, force: true }) }
})

async function globalFixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-global-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const env = { LOCALAPPDATA: join(base, 'local'), APPDATA: join(base, 'local') }
  for (const [id, category] of [['alpha', '写作'], ['beta', '参考']]) {
    const root = join(base, id)
    await mkdir(join(root, 'docs'), { recursive: true })
    await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({
      schema: 'openstory.knowledge-base@1', schemaVersion: 1, id, name: `${id} 库`, version: id === 'alpha' ? '1.0.0' : '2.0.0',
      vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', category, categories: [category],
      formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 1000 },
      tagMap: {}, nodeMap: {}, edgeMap: {}
    }))
    await writeFile(join(root, 'docs/index.md'), `# ${id}\n\n${id} 正文`)
    const preview = await previewKnowledgeLibrary({ root }, env)
    assert.equal(preview.ok, true, JSON.stringify(preview))
    assert.equal((await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)).ok, true)
  }
  const current = await readKnowledgeLibraries(env)
  current.table.activeLibraryId = 'alpha'
  current.table.libraries = current.table.libraries.map((library) => ({
    ...library,
    index: { status: 'fresh', contentRevision: library.contentRevision, indexHash: `${library.id}-index`, runtimeVersion: 'hypergraph-test', builtAt: new Date().toISOString(), error: null }
  }))
  await writeKnowledgeLibraries(current.table, env)
  return { env, current }
}

function globalRuntime(hitsByLibrary = {}) {
  return fakeRuntime({
    readIndex: async ({ libraryId, contentRevision }) => ({ ok: true, libraryId, contentRevision, indexHash: `${libraryId}-index`, indexPath: join(tmpdir(), `published-${libraryId}`) }),
    query: async ({ libraryId }) => ({ ok: true, provider: 'hypergraphrag', hits: hitsByLibrary[libraryId] || [] })
  })
}

test('全局范围：默认所有 enabled 库、active 兼容、顺序与分类过滤', async (t) => {
  const { env } = await globalFixture(t)
  const runtime = globalRuntime({
    alpha: [{ ref: 'docs/same.md', chunkId: 'a1', title: 'A', text: 'alpha', score: 0.99 }],
    beta: [{ ref: 'docs/same.md', chunkId: 'b1', title: 'B', text: 'beta', score: 0.1 }]
  })
  const service = serviceFor(env, runtime)
  const global = await service.search({ query: '全局', scope: 'global', budgetChars: 1000 })
  assert.equal(global.ok, true, JSON.stringify(global))
  assert.equal(global.scope, 'global')
  assert.deepEqual(global.libraries.map((library) => library.libraryId), ['alpha', 'beta'])
  assert.deepEqual(global.hits.map((hit) => hit.libraryId), ['alpha', 'beta'])
  assert.deepEqual(global.hits.map((hit) => hit.text), ['alpha', 'beta'])
  const active = await service.search({ query: '旧调用' })
  assert.equal(active.scope, 'active')
  assert.deepEqual(active.libraries.map((library) => library.libraryId), ['alpha'])
  const explicit = await service.search({ libraryId: 'beta', query: '指定' })
  assert.equal(explicit.ok, true, JSON.stringify(explicit))
  assert.deepEqual(explicit.hits.map((hit) => hit.libraryId), ['beta'])
  const selected = await service.search({ scope: 'global', libraryIds: ['beta', 'alpha'], query: '顺序' })
  assert.deepEqual(selected.hits.map((hit) => hit.libraryId), ['beta', 'alpha'])
  const category = await service.search({ scope: 'global', categories: ['参考'], query: '分类' })
  assert.deepEqual(category.hits.map((hit) => hit.libraryId), ['beta'])
  assert.equal(category.libraries.length, 1)
})

test('全局范围：重复/未知/disabled id 与互斥参数类型化拒绝', async (t) => {
  const { env } = await globalFixture(t)
  const service = serviceFor(env, globalRuntime())
  assert.equal((await service.search({ query: 'x', libraryIds: ['alpha', 'alpha'] })).code, 'INVALID_ENTRY')
  assert.equal((await service.search({ query: 'x', libraryIds: ['missing'] })).code, 'NOT_FOUND')
  assert.equal((await service.search({ query: 'x', libraryId: 'alpha', libraryIds: ['beta'] })).code, 'INVALID_ENTRY')
  assert.equal((await service.search({ query: 'x', libraryIds: 'alpha' })).code, 'INVALID_ENTRY')
  assert.equal((await service.search({ query: 'x', categories: '写作' })).code, 'INVALID_ENTRY')
  await setKnowledgeLibraryState('beta', { enabled: false }, env)
  assert.equal((await service.search({ query: 'x', libraryIds: ['beta'] })).code, 'INVALID_ENTRY')
  const global = await service.search({ query: 'x', scope: 'global' })
  assert.deepEqual(global.libraries.map((library) => library.libraryId), ['alpha'])
})

test('全局范围：部分 stale 保留命中，全部 stale 失败，合法空命中成功', async (t) => {
  const { env, current } = await globalFixture(t)
  const service = serviceFor(env, globalRuntime({ alpha: [{ ref: 'docs/a.md', chunkId: 'a', text: '可用' }] }))
  current.table.libraries[1].index.contentRevision = 'outdated'
  await writeKnowledgeLibraries(current.table, env)
  const partial = await service.search({ query: '部分可用', scope: 'global' })
  assert.equal(partial.ok, true)
  assert.deepEqual(partial.hits.map((hit) => hit.libraryId), ['alpha'], JSON.stringify(partial))
  assert.equal(partial.libraries.find((library) => library.libraryId === 'beta').status, 'unavailable')
  assert.equal(partial.libraries.find((library) => library.libraryId === 'beta').error.code, 'STALE_INDEX')
  current.table.libraries[0].index.contentRevision = 'outdated'
  await writeKnowledgeLibraries(current.table, env)
  const unavailable = await service.search({ query: 'x', scope: 'global' })
  assert.equal(unavailable.ok, false)
  assert.equal(unavailable.code, 'STALE_INDEX')
  current.table.libraries.forEach((library) => { library.index.contentRevision = library.contentRevision })
  await writeKnowledgeLibraries(current.table, env)
  const empty = serviceFor(env, globalRuntime()).search({ query: '无命中' })
  assert.deepEqual((await empty).hits, [], '已就绪库合法空命中不冒充运行时错误')
})

test('全局范围：同 ref 跨库保留、stable round-robin 与总预算', async (t) => {
  const { env } = await globalFixture(t)
  const service = serviceFor(env, globalRuntime({
    alpha: [
      { ref: 'docs/same.md', chunkId: 'a1', text: 'aaaaa', score: 0.99 },
      { ref: 'docs/a.md', chunkId: 'a2', text: 'bbbbb', score: 0.98 },
      { ref: 'docs/a.md', chunkId: 'a2', text: '重复', score: 0.9 }
    ],
    beta: [
      { ref: 'docs/same.md', chunkId: 'b1', text: 'cccccc', score: 0.01 },
      { ref: 'docs/b.md', chunkId: 'b2', text: 'dddddd', score: 0.01 }
    ]
  }))
  const merged = await service.search({ query: '轮询', scope: 'global', budgetChars: 1000 })
  assert.deepEqual(merged.hits.map((hit) => [hit.libraryId, hit.provenance.chunkId, hit.text]), [
    ['alpha', 'a1', 'aaaaa'], ['beta', 'b1', 'cccccc'], ['alpha', 'a2', 'bbbbb'], ['beta', 'b2', 'dddddd']
  ])
  const budgeted = await service.search({ query: '预算', scope: 'global', budgetChars: 23 })
  assert.equal(budgeted.ok, true)
  assert.ok(budgeted.hits.map((hit) => hit.text).join('\n').length <= 23)
  assert.deepEqual(budgeted.hits.map((hit) => hit.libraryId), ['alpha', 'beta', 'alpha', 'beta'])
  assert.equal(budgeted.hits.at(-1).text, 'dddd')
})

test('全局 catalog：聚合元数据、分类与诊断，不返回全文或绝对路径', async (t) => {
  const { env, current } = await globalFixture(t)
  current.table.libraries.forEach((library) => { library.index.contentRevision = 'outdated' })
  await writeKnowledgeLibraries(current.table, env)
  const service = serviceFor(env, globalRuntime())
  const catalog = await service.catalog({})
  assert.equal(catalog.ok, true)
  assert.equal(catalog.scope, 'global')
  assert.equal(catalog.items.length, 2)
  assert.equal(catalog.libraries.length, 2)
  for (const item of catalog.items) {
    assert.equal(item.text, undefined)
    assert.equal(item.path, undefined)
    assert.equal(item.root, undefined)
    assert.equal(item.realRoot, undefined)
    assert.equal(item.documentRef, item.ref)
    assert.equal(item.libraryVersion, item.libraryId === 'alpha' ? '1.0.0' : '2.0.0')
    assert.equal(item.classification.category, item.libraryId === 'alpha' ? '写作' : '参考')
  }
  const encoded = JSON.stringify(catalog)
  assert.equal(encoded.includes(env.LOCALAPPDATA), false)
  assert.match(catalog.items[0].contentHash, /^[a-f0-9]{64}$/u)
  const filtered = await service.catalog({ categories: ['参考'] })
  assert.deepEqual(filtered.items.map((item) => item.libraryId), ['beta'])
  assert.equal(filtered.libraries[0].indexStatus, 'stale')
  assert.equal(filtered.libraries[0].status, 'cataloged', 'catalog 元数据浏览不要求索引 fresh')
})

test('统一检索：runtime.health 异步失败按类型返回，不当作空 hits', async () => {
  const { base, env } = await fixture()
  try {
    const runtime = fakeRuntime({ health: async () => ({ ok: false, code: 'RUNTIME_MISSING', message: 'not installed' }) })
    const result = await serviceFor(env, runtime).search({ query: 'x' })
    assert.equal(result.code, 'RUNTIME_MISSING')
    assert.equal(result.hits, undefined)
  } finally { await rm(base, { recursive: true, force: true }) }
})
