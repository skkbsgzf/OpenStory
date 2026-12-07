/**
 * 页面/API 测试共用临时夹具。
 * 只复制 samples/水浒传 到系统临时目录；LOCALAPPDATA/APPDATA 全部注入临时值。
 * 不读取作者库清单，不连接 8807，不写 samples 原目录。
 */
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDaemon } from '../../src/host/daemon.mjs'

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SAMPLE = join(REPO, 'samples', '水浒传')
const WORKBENCH_DIRS = ['正文', '世界书', '剧本', '日志', '故事源', '习惯', '扮演', '导入导出', '产物']

async function copyTree(source, target) {
  await mkdir(target, { recursive: true })
  const { readdir } = await import('node:fs/promises')
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) await copyTree(from, to)
    else if (entry.isSymbolicLink()) throw new Error(`样例库不应含符号链接：${from}`)
    else await cp(from, to)
  }
}

function projectMarker(name = '水浒传（测试副本）') {
  const now = new Date().toISOString()
  return {
    spec: 'openstory-project@4', schemaVersion: 4, projectId: 'proj_page_test_fixture',
    name, kind: 'novel', createdAt: now, updatedAt: now,
    carriers: { primary: 'openstory.carrier.novel', enabled: ['openstory.carrier.novel'], revision: 1 }
  }
}

/** 建一份稳定可见的临时样例库；clearUi 只清隐藏/启停键，不动稿件与设置值。 */
export async function makeTestLibrary(base, { name = '水浒传（测试副本）', clearUi = true } = {}) {
  const root = join(base, 'fixture-library')
  await copyTree(SAMPLE, root)
  for (const dir of WORKBENCH_DIRS) await mkdir(join(root, dir), { recursive: true })
  await mkdir(join(root, '.openstory'), { recursive: true })
  await writeFile(join(root, '.openstory', 'project.json'), JSON.stringify(projectMarker(name), null, 2), 'utf-8')
  const statePath = join(root, '.openstory', 'ui-state.json')
  let state = {}
  try { state = JSON.parse(await readFile(statePath, 'utf-8')) } catch { /* 样例没有就用空状态 */ }
  if (clearUi) {
    for (const key of Object.keys(state)) {
      if (key.startsWith('modules.enabled.') || ['tabHidden', 'moduleHidden', 'analyzeEnabled'].includes(key)) delete state[key]
    }
  }
  await writeFile(statePath, JSON.stringify(state, null, 2), 'utf-8')
  const safeFiles = [
    ['世界书', '检视示例.md', '# 检视示例\n\n这是临时测试库中的安全示例。\n'],
    ['剧本', '检视示例.md', '# 检视示例\n\n第一场：临时测试。\n']
  ]
  for (const [dir, file, body] of safeFiles) {
    await writeFile(join(root, dir, file), body, 'utf-8').catch(async () => {
      await mkdir(dirname(join(root, dir, file)), { recursive: true })
      await writeFile(join(root, dir, file), body, 'utf-8')
    })
  }
  return root
}

function originForDaemon(daemon) { return `http://127.0.0.1:${daemon.port}` }
async function fixturePost(origin, path, body) {
  const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, payload: await response.json().catch(() => null) }
}

/** 起一个隔离 daemon。defaultRoot=false 时首页停在库管理，便于覆盖全局页。 */
export async function makeTempDaemon({ defaultRoot = true, clearUi = true, sample = true, upstream = false, localModule = false, knowledge = false, productKnowledge = false, scriptedRetrieval = false, retrieval = null } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-page-test-'))
  const { __clearContributionCache } = await import('../../src/host/handlerTable.mjs')
  __clearContributionCache()
  const appData = join(base, 'appdata')
  const env = { ...process.env, LOCALAPPDATA: appData, APPDATA: appData }
  await mkdir(appData, { recursive: true })
  const root = sample ? await makeTestLibrary(base, { clearUi }) : ''
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({
    schemaVersion: 1,
    libraries: root ? [{ path: root, name: '水浒传（测试副本）', addedAt: new Date().toISOString(), source: 'openstory' }] : []
  }, null, 2), 'utf-8')
  const agentConfigPath = join(appData, 'OpenStory', 'openstory', 'agent-config.json')
  let upstreamServer = null
  let upstreamRequests = 0
  if (upstream) {
    const { createServer } = await import('node:http')
    upstreamServer = createServer((req, res) => {
      let body = ''
      req.setEncoding('utf-8')
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        upstreamRequests += 1
        if (req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return }
        res.writeHead(200, { 'content-type': 'application/json' })
        // 假上游：知识库问答（OS-264）要求「只依据资料、句末标引用」，所以给一个带 [1] 的固定答案；
        // 其它调用方（agent 会话等）拿到同一句也无害。断言「模型真被调用」靠 upstreamRequests()。
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '三品官员的正妻封淑人[1]。' } }] }))
      })
    })
    await new Promise((done, fail) => { upstreamServer.once('error', fail); upstreamServer.listen(0, '127.0.0.1', done) })
    await mkdir(dirname(agentConfigPath), { recursive: true })
    await writeFile(agentConfigPath, JSON.stringify({ text: {
      endpoint: `http://127.0.0.1:${upstreamServer.address().port}/v1/chat/completions`,
      model: 'page-test-stub', apiKey: '', runtime: '', reasoningEffort: '', chineseReasoning: true
    } }), 'utf-8')
    // OS-264：provider 短任务通道（知识库问答等）读的是 provider-config.json，不是 agent-config.json。
    // 不写这份，模块会回落到 process.env 指向的真实本机配置——测试就跑到作者真模型上了（实测事故）。
    // provider 配置解析走 courtyardPath(env, 'provider-config.json')＝<LOCALAPPDATA>/OpenStory/provider-config.json
    // （没有 openstory/ 子层；与 agent-config.json 的路径不同）。
    const providerConfigPath = join(appData, 'OpenStory', 'provider-config.json')
    await writeFile(providerConfigPath, JSON.stringify({
      schema: 'openstory.provider@1',
      text: {
        enabled: true,
        backend: 'http',
        endpoint: `http://127.0.0.1:${upstreamServer.address().port}/v1/chat/completions`,
        model: 'page-test-stub',
        apiKey: '',
        timeoutMs: 30000
      },
      embedding: { enabled: true, provider: 'local', endpoint: 'http://127.0.0.1:9', model: 'stub', dim: 512, timeoutMs: 5000 },
      updatedAt: new Date().toISOString()
    }, null, 2), 'utf-8')
  }
  let runtimeOverrides = {}
  let scriptedQueries = 0
  if (retrieval) {
    runtimeOverrides = { 'knowledge-runtime': { 'knowledge.retrieval': retrieval } }
  } else if (scriptedRetrieval) {
    const { readKnowledgeLibraries, updateKnowledgeLibraryIndex } = await import('../../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
    const { loadKnowledgeManifest, scanKnowledgeDocuments } = await import('../../src/modules/knowledge-base/knowledgeScanner.mjs')
    const { knowledgeRuntimeCapability } = await import('../../src/modules/knowledge-runtime/index.mjs')
    runtimeOverrides = { 'knowledge-runtime': { 'knowledge.retrieval': {
      fixture: true,
      fixtureProvider: 'demo-fixture',
      version: 'demo-fixture',
      health: async () => ({ ok: true, version: 'demo-fixture', engine: 'demo-fixture', ready: true }),
      stop: async () => ({ ok: true }),
      readIndex: async ({ libraryId }) => {
        const current = await readKnowledgeLibraries(env)
        const record = current.table.libraries.find((item) => item.id === libraryId)
        if (record?.index?.status !== 'fresh') return { ok: false, code: 'INDEX_NOT_READY', message: '演示索引尚未就绪' }
        return { ok: true, libraryId, indexPath: join(env.LOCALAPPDATA, 'OpenStory', 'openstory', 'knowledge', 'cache', libraryId, 'indexes', record.index.indexHash), indexHash: record.index.indexHash, contentRevision: record.index.contentRevision }
      },
      createIndexStaging: knowledgeRuntimeCapability['knowledge.retrieval'].createIndexStaging,
      publishIndex: knowledgeRuntimeCapability['knowledge.retrieval'].publishIndex,
      cleanupStaging: knowledgeRuntimeCapability['knowledge.retrieval'].cleanupStaging,
      insert: async (payload) => {
        const output = join(payload.outputDir, 'hypergraphrag')
        await mkdir(output, { recursive: true })
        await writeFile(join(output, 'index.json'), JSON.stringify({ schema: 'hypergraphrag-index@1', schemaVersion: 1, libraryId: payload.libraryId, indexHash: payload.indexHash, contentRevision: payload.contentRevision }))
        await writeFile(join(output, 'hypergraphrag.ready.json'), JSON.stringify({ schema: 'openstory.hypergraphrag-ready@1', schemaVersion: 1, libraryId: payload.libraryId, operationId: payload.operationId, indexHash: payload.indexHash, chunks: payload.documents || 1 }))
        return { ok: true, indexHash: payload.indexHash, engineVersion: 'demo-fixture', commit: payload.runtimeCommit }
      },
      query: async (payload) => {
        scriptedQueries += 1
        const current = await readKnowledgeLibraries(env)
        const record = current.table.libraries.find((item) => item.id === payload.libraryId)
        if (!record) return { ok: false, code: 'NOT_FOUND', message: '演示知识库不存在' }
        const loaded = await loadKnowledgeManifest(record.realRoot, record.manifest)
        const scanned = await scanKnowledgeDocuments(record.realRoot, loaded.manifest, record.customization)
        const byName = new Map(scanned.files.map((file) => [file.title, file]))
        const fixtures = {
          '洪太尉为什么误放了一百单八魔君？': ['洪太尉', '误走妖魔'],
          '林冲为什么被逼上梁山？': ['误入白虎堂', '林冲'],
          '三拍法如何兑现？': ['三拍法1', '三拍法2'],
          '跨库文档在哪里？': ['三拍法1', '三拍法2'],
          '鲁智深为什么出家？': ['鲁智深', '拳打镇关西'],
          '野猪林里是谁救了林冲？': ['野猪林', '鲁智深'],
          '林冲为什么火并王伦、谁做了梁山寨主？': ['火并王伦', '林冲'],
          '量子计算机散热风扇型号': [],
          '修仙境界突破怎样避免只换称号': []
        }
        const names = fixtures[payload.query] || [...byName.keys()].slice(0, Number(payload.topK || 6))
        const hits = names.map((name, index) => {
          const file = byName.get(name)
          return file ? { ref: file.ref, title: file.title, text: file.excerpt, score: Math.max(.1, 1 - index * .1), documentHash: file.contentHash, chunkId: `demo-${index + 1}`, tags: file.tags } : null
        }).filter(Boolean)
        return { ok: true, provider: 'demo-fixture', engineVersion: 'demo-fixture', hits, context: { documents: scanned.files.map((file) => ({ ref: file.ref, title: file.title })) } }
      }
    } } }
  }
  const { setTestRuntimeOverrides } = await import('../../src/host/capabilityBindings.mjs')
  setTestRuntimeOverrides(env, runtimeOverrides)
  const daemon = await startDaemon({
    port: 0,
    root: defaultRoot ? root : '',
    preferencesPath,
    agentConfigPath: upstream ? agentConfigPath : null,
    env,
    logger: { log() {} }
  })
  let moduleRoot = ''
  if (localModule) {
    moduleRoot = join(base, 'local-module-root')
    const dir = join(moduleRoot, 'page-test-ext')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'module.manifest.json'), JSON.stringify({
      spec: 'openstory-module@2', id: 'page-test-ext', name: '第三方检视页', version: '0.1.0',
      class: 'workbench', entry: 'index.mjs',
      requires: [{ id: 'base.write', min: 1 }],
      pages: [{ id: 'ext-page', label: '第三方页', kind: 'iframe', entry: 'page.html' }],
      slots: [{ slot: 'tab', page: 'ext-page', order: 900 }], endpoints: []
    }, null, 2), 'utf-8')
    await writeFile(join(dir, 'index.mjs'), `export async function activate(context) {
  context.resolve('base.write', { min: 1 })
  return { pages: { 'ext-page': { id: 'ext-page', label: '第三方页' } } }
}`, 'utf-8')
    await writeFile(join(dir, 'page.html'), '<!doctype html><meta charset="utf-8"><title>第三方检视页</title><h1>IFRAME-OK</h1>', 'utf-8')
    const added = await fixturePost(originForDaemon(daemon), '/api/module-roots/add', { path: moduleRoot, confirm: true })
    if (added.status !== 200) throw new Error(`登记临时模块根失败：${added.status} ${JSON.stringify(added.payload)}`)
  }
  let knowledgeRoots = []
  if (knowledge || productKnowledge) {
    const { previewKnowledgeLibrary, registerKnowledgeLibrary } = await import('../../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
    if (productKnowledge) {
      // knowledge-packs/ 是产品资产目录，只放真内容包；演示与端点验收统一登记官方样板包。
      knowledgeRoots = [join(REPO, 'knowledge-packs', 'official-starter')]
      const preview = await previewKnowledgeLibrary({ root: knowledgeRoots[0] }, env)
      if (!preview.ok) throw new Error(`产品知识包预览失败：${JSON.stringify(preview)}`)
      const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)
      if (!registered.ok) throw new Error(`产品知识包登记失败：${JSON.stringify(registered)}`)
      if (scriptedRetrieval) {
        const { readKnowledgeLibraries, updateKnowledgeLibraryIndex } = await import('../../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
        const current = await readKnowledgeLibraries(env)
        const record = current.table.libraries.find((item) => item.id === 'official-starter')
        const updated = await updateKnowledgeLibraryIndex(record.id, { status: 'fresh', contentRevision: record.contentRevision, indexHash: 'demo-fixture-index', runtimeVersion: 'demo-fixture', builtAt: new Date().toISOString(), error: null }, env)
        if (!updated.ok) throw new Error(`演示索引状态写入失败：${JSON.stringify(updated)}`)
      }
    } else {
      knowledgeRoots = [join(base, 'kb-one'), join(base, 'kb-two')]
      for (const [index, kbRoot] of knowledgeRoots.entries()) {
        const id = index === 0 ? 'page-kb-one' : 'page-kb-two'
        await mkdir(join(kbRoot, 'docs'), { recursive: true })
        await writeFile(join(kbRoot, 'knowledge.base.json'), JSON.stringify({ schema: 'openstory.knowledge-base@1', schemaVersion: 1, id, name: `页面知识库${index + 1}`, version: '1.0.0', vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 }, tagMap: {}, nodeMap: {}, edgeMap: {} }))
        await writeFile(join(kbRoot, 'docs/index.md'), `# 知识库${index + 1}\n\n跨项目示例。`)
        await writeFile(join(kbRoot, 'docs/技法.md'), `# 三拍法${index + 1}\n\n代价、失效、兑现。 #技法`)
        const preview = await previewKnowledgeLibrary({ root: kbRoot }, env)
        if (!preview.ok) throw new Error(`知识库夹具预览失败：${JSON.stringify(preview)}`)
        const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, env)
        if (!registered.ok) throw new Error(`知识库夹具登记失败：${JSON.stringify(registered)}`)
        if (scriptedRetrieval) {
          const { updateKnowledgeLibraryIndex } = await import('../../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
          const updated = await updateKnowledgeLibraryIndex(id, { status: 'fresh', contentRevision: registered.library.contentRevision, indexHash: `demo-${id}`, runtimeVersion: 'demo-fixture', builtAt: new Date().toISOString(), error: null }, env)
          if (!updated.ok) throw new Error(`演示索引状态写入失败：${JSON.stringify(updated)}`)
        }
      }
    }
  }
  const fixture = {
    base, appData, root, preferencesPath, env, daemon, moduleRoot, knowledgeRoots,
    retrievalMode: retrieval ? 'injected' : scriptedRetrieval ? 'scripted-fixture' : 'none',
    scriptedQueries: () => scriptedQueries,
    origin: `http://127.0.0.1:${daemon.port}`,
    upstreamRequests: () => upstreamRequests,
    json: async (path, options) => {
      const response = await fetch(`${fixture.origin}${path}`, options)
      const payload = await response.json().catch(() => null)
      return { status: response.status, payload, headers: response.headers }
    },
    close: async () => {
      setTestRuntimeOverrides(env, {})
      await daemon.close()
      if (upstreamServer) {
        upstreamServer.closeAllConnections?.()
        await new Promise((done) => upstreamServer.close(done))
      }
      await rm(base, { recursive: true, force: true })
    }
  }
  return fixture
}

export async function withTempDaemon(run, options = {}) {
  const fixture = await makeTempDaemon(options)
  try { return await run(fixture) } finally { await fixture.close() }
}
