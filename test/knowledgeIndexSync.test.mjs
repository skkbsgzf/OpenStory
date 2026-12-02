/** 生产索引闭环：staging→insert→publish→read→fresh 回写→cleanup，失败不伪造 fresh。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KnowledgeSearchService } from '../src/modules/knowledge-base/knowledgeSearchService.mjs'
import { knowledgeCacheRoot, knowledgeLibrariesPath, previewKnowledgeLibrary, readKnowledgeLibraries, registerKnowledgeLibrary } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

const RUNTIME = { python: '/fixed/venv/python', worker: '/repo/tools/knowledge-runtime/worker.py' }
const PROVIDERS = {
  embeddingModule: 'openstory_local_embedding', embeddingFactory: 'make_embedding',
  embeddingConfig: { endpoint: 'http://127.0.0.1:8808', model: 'local', dim: 512 },
  llmModule: 'openstory_http_llm', llmFactory: 'make_llm', llmConfig: { endpoint: 'http://127.0.0.1:1/v1/chat/completions', model: 'text' }
}

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-sync-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'source')
  const env = { LOCALAPPDATA: join(base, 'local'), APPDATA: join(base, 'local') }
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({
    schema: 'openstory.knowledge-base@1', schemaVersion: 1, id: 'sync-fixture', name: '同步夹具',
    version: '1.0.0', vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md',
    formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 1000 },
    tagMap: {}, nodeMap: {}, edgeMap: {}
  }))
  await writeFile(join(root, 'docs/index.md'), '# 索引\n\n原始正文。\n')
  const preview = await previewKnowledgeLibrary({ root }, env)
  assert.equal(preview.ok, true)
  const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)
  assert.equal(registered.ok, true)
  return { base, root, env }
}

function fakeRuntime({ failAt = '', events = [], controller = new AbortController() } = {}) {
  let staged = null
  let pointer = null
  let insertOptions = null
  let fakeBase = ''
  const record = (name, value) => { events.push([name, value]); return value }
  const runtime = {
    async health(options) { record('health', options); return { ok: true, engineVersion: 'hypergraph-test@1' } },
    async createIndexStaging(input) {
      record('staging', input)
      if (failAt === 'staging') return { ok: false, code: 'INVALID_ENTRY', message: 'staging failed' }
      fakeBase = input.cacheRoot
      await mkdir(baseDir(), { recursive: true })
      staged = { ...input, ok: true, indexHash: 'a'.repeat(64), inputDir: join(baseDir(), 'input'), outputDir: join(baseDir(), 'output') }
      return staged
    },
    async insert(payload, options) {
      record('insert', payload); insertOptions = options
      if (controller.signal.aborted) return { ok: false, code: 'REQUEST_CANCELLED', message: 'cancelled' }
      if (failAt === 'insert') return { ok: false, code: 'RUNTIME_CRASHED', message: 'insert failed' }
      return { ok: true, indexHash: staged.indexHash }
    },
    async stop() { record('stop') },
    async publishIndex(input) {
      record('publish', input)
      if (failAt === 'publish') return { ok: false, code: 'RUNTIME_CRASHED', message: 'publish failed' }
      pointer = { libraryId: input.libraryId, contentRevision: input.contentRevision, indexHash: staged.indexHash, indexPath: join(baseDir(), 'published') }
      return { ok: true, ...pointer }
    },
    async readIndex(input) {
      record('read', input)
      if (failAt === 'read' || !pointer) return { ok: false, code: 'INDEX_NOT_READY', message: 'read failed' }
      return { ok: true, ...pointer }
    },
    async cleanupStaging(input) { record('cleanup', input) },
    staged: () => staged,
    pointer: () => pointer,
    insertOptions: () => insertOptions
  }
  function baseDir() { return join(fakeBase, 'fake-runtime') }
  return runtime
}

function serviceFor(env, runtime, extra = {}) {
  return new KnowledgeSearchService({
    env, resolveCapability: () => runtime,
    runtimeOptionsProvider: async () => ({ runtime: RUNTIME, runtimeCommit: 'fixed-commit', runtimeLockSha256: 'fixed-lock' }),
    providerOptionsProvider: async () => PROVIDERS,
    cacheRootProvider: () => knowledgeCacheRoot(env),
    operationIdProvider: () => 'op-sync-1',
    ...extra
  })
}

async function storedIndex(env) {
  const table = await readKnowledgeLibraries(env)
  return table.table.libraries[0].index
}

test('索引同步：严格顺序、双 provider、signal 在 options、fresh 回写与清理', async (t) => {
  const { root, env } = await fixture(t)
  const events = []
  const runtime = fakeRuntime({ events })
  const before = await readFile(join(root, 'docs/index.md'))
  const service = serviceFor(env, runtime)
  const result = await service.syncIndex({ libraryId: 'sync-fixture', update() {} })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.deepEqual(events.map(([name]) => name), ['health', 'staging', 'insert', 'stop', 'publish', 'read', 'cleanup'])
  assert.equal(events[1][1].sourceRoot, await realpath(root))
  assert.match(events[1][1].cacheRoot, /knowledge[\\/]cache/u)
  assert.equal(events[2][1].inputDir, runtime.staged().inputDir)
  assert.equal(events[2][1].outputDir, runtime.staged().outputDir)
  assert.equal(events[2][1].signal, undefined, 'signal 不得进入 payload')
  assert.equal(runtime.insertOptions().signal, null)
  assert.equal(events[2][1].embeddingModule, 'openstory_local_embedding')
  assert.equal(events[2][1].llmModule, 'openstory_http_llm')
  assert.equal(events[4][0], 'publish')
  assert.equal(events[4][1].operationId, 'op-sync-1')
  assert.equal(events[5][1].libraryId, 'sync-fixture')
  assert.equal(events[5][1].contentRevision, result.index.contentRevision)
  const index = await storedIndex(env)
  assert.equal(index.status, 'fresh')
  assert.equal(index.indexHash, runtime.pointer().indexHash)
  assert.equal(index.contentRevision, runtime.pointer().contentRevision)
  assert.equal(index.runtimeVersion, 'hypergraph-test@1')
  assert.equal(typeof index.builtAt, 'string')
  assert.deepEqual(await readFile(join(root, 'docs/index.md')), before)
  await access(knowledgeCacheRoot(env))
})

test('索引同步：insert 收到 jobCenter signal，取消后不发布、不回写 fresh', async (t) => {
  const { env } = await fixture(t)
  const controller = new AbortController()
  const events = []
  const runtime = fakeRuntime({ events, controller })
  const result = await serviceFor(env, runtime).syncIndex({ libraryId: 'sync-fixture', signal: controller.signal, update() {} })
  assert.equal(result.ok, true)
  assert.equal(runtime.insertOptions().signal, controller.signal)
  controller.abort()
  const index = await storedIndex(env)
  assert.equal(index.status, 'fresh', '已完成任务不被事后 abort 回滚')
})

test('索引同步：运行中取消不发布且保持非 fresh', async (t) => {
  const { env } = await fixture(t)
  const controller = new AbortController()
  const events = []
  const runtime = fakeRuntime({ events, controller })
  const originalInsert = runtime.insert
  runtime.insert = async (payload, options) => {
    controller.abort()
    return originalInsert(payload, options)
  }
  const result = await serviceFor(env, runtime).syncIndex({ libraryId: 'sync-fixture', signal: controller.signal, update() {} })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'REQUEST_CANCELLED')
  assert.deepEqual(events.map(([name]) => name), ['health', 'staging', 'insert', 'stop', 'cleanup'])
  assert.notEqual((await storedIndex(env)).status, 'fresh')
})

for (const failAt of ['staging', 'insert', 'publish', 'read']) {
  test(`索引同步：${failAt} 失败不写 fresh，已建 staging 清理`, async (t) => {
    const { env } = await fixture(t)
    const events = []
    const runtime = fakeRuntime({ failAt, events })
    const result = await serviceFor(env, runtime).syncIndex({ libraryId: 'sync-fixture', update() {} })
    assert.equal(result.ok, false)
    assert.notEqual((await storedIndex(env)).status, 'fresh')
    const names = events.map(([name]) => name)
    if (failAt !== 'staging') assert.equal(names.at(-1), 'cleanup')
    if (failAt === 'staging' || failAt === 'insert') assert.equal(names.includes('publish'), false)
  })
}

test('索引同步：provider 不全时类型化失败，不创建 staging', async (t) => {
  const { env } = await fixture(t)
  const events = []
  const runtime = fakeRuntime({ events })
  const service = serviceFor(env, runtime, { providerOptionsProvider: async () => ({ embeddingModule: 'openstory_local_embedding' }) })
  const result = await service.syncIndex({ libraryId: 'sync-fixture', update() {} })
  assert.equal(result.code, 'PROVIDER_UNAVAILABLE')
  assert.equal(events.some(([name]) => name === 'staging'), false)
  assert.notEqual((await storedIndex(env)).status, 'fresh')
})

void mkdir
void readdir
void knowledgeLibrariesPath
