/** OS-229 MCP 独立知识库只读工具：真实临时 daemon + stdio MCP，不连 8807。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { previewKnowledgeLibrary, registerKnowledgeLibrary } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

function startMcp(port, env) {
  const child = spawn(process.execPath, [join(import.meta.dirname, '..', 'src', 'host', 'mcp.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env, OPENSTORY_PORT: String(port) } })
  let buffer = '', nextId = 1
  const pending = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1)
      if (!line) continue
      const message = JSON.parse(line)
      if (message.id !== undefined && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
    }
  })
  return {
    request(method, params) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP timeout ${method}`)) }, 15000)
        pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n')
      })
    },
    async close() { if (child.exitCode === null) { child.kill(); await new Promise((done) => child.once('exit', done)) } }
  }
}

const payload = (result) => JSON.parse(result.content[0].text)
async function call(mcp, name, args) {
  const reply = await mcp.request('tools/call', { name, arguments: args })
  assert.equal(reply.error, undefined, JSON.stringify(reply.error))
  return reply.result
}

async function fixtureKb(base) {
  const root = join(base, 'mcp-kb')
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({ schema: 'openstory.knowledge-base@1', schemaVersion: 1, id: 'mcp-kb', name: 'MCP 知识库', category: '写作', categories: ['写作', '参考'], version: '1.0.0', vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 }, tagMap: {}, nodeMap: {}, edgeMap: {} }))
  await writeFile(join(root, 'docs/index.md'), '# 索引\n\nMCP 知识。')
  return root
}

test('OS-229 MCP：search 暴露 scope/libraryIds/categories，并原样转发全局诊断', async () => {
  await withTempDaemon(async (fx) => {
    const source = await fixtureKb(fx.base)
    const preview = await previewKnowledgeLibrary({ root: source }, fx.env)
    assert.equal(preview.ok, true, JSON.stringify(preview))
    assert.equal((await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, fx.env)).ok, true)
    const mcp = startMcp(fx.daemon.port, fx.env)
    try {
      const listed = await mcp.request('tools/list', {})
      const searchTool = listed.result.tools.find((tool) => tool.name === 'openstory_knowledge_search')
      assert.deepEqual(searchTool.inputSchema.properties.scope.enum, ['global', 'active'])
      assert.equal(searchTool.inputSchema.properties.libraryIds.type, 'array')
      assert.equal(searchTool.inputSchema.properties.categories.type, 'array')
      const globalResult = await call(mcp, 'openstory_knowledge_search', { query: '知识', scope: 'global', libraryIds: ['mcp-kb'], categories: ['写作'] })
      assert.equal(globalResult.isError, true)
      assert.match(globalResult.content[0].text, /PLUGIN_DEGRADED|RUNTIME_MISSING|RUNTIME_CRASHED|INDEX_NOT_READY/u)
      const invalid = await mcp.request('tools/call', { name: 'openstory_knowledge_search', arguments: { query: '知识', libraryId: 'mcp-kb', libraryIds: ['mcp-kb'] } })
      assert.equal(invalid.error, undefined)
      assert.equal(invalid.result.isError, true)
      assert.match(invalid.result.content[0].text, /INVALID_ENTRY/u)
    } finally { await mcp.close() }
  })
})

// OS-264：openstory_ask 必须是「真能问出答案」的工具——固定 wait:true，返回答案本体而不是 jobId；
// 知识库不可用时回类型化错误（不是空答案）。
test('OS-264 MCP：openstory_ask 固定等结果、缺 query 拒绝、不可用时类型化报错', async () => {
  await withTempDaemon(async (fx) => {
    const source = await fixtureKb(fx.base)
    const preview = await previewKnowledgeLibrary({ root: source }, fx.env)
    assert.equal(preview.ok, true)
    const mcp = startMcp(fx.daemon.port, fx.env)
    try {
      const listed = await mcp.request('tools/list', {})
      const askTool = listed.result.tools.find((tool) => tool.name === 'openstory_ask')
      assert.ok(askTool, 'tools/list 必须含 openstory_ask')
      assert.equal(askTool.inputSchema.required.includes('query'), true)
      // 缺 query：参数校验拒绝（不是空答案）
      const invalid = await mcp.request('tools/call', { name: 'openstory_ask', arguments: {} })
      assert.equal(invalid.error.code, -32602)
      // 命中不可用（索引未就绪/无 runtime）：类型化错误，不许伪装成空答案
      const unavailable = await call(mcp, 'openstory_ask', { query: '三品官员的老婆该叫什么' })
      assert.equal(unavailable.isError, true)
      assert.match(unavailable.content[0].text, /NOT_FOUND|PLUGIN_DEGRADED|RUNTIME_MISSING|RUNTIME_CRASHED|INDEX_NOT_READY|STALE_INDEX|PROVIDER_UNAVAILABLE/u)
    } finally { await mcp.close() }
  })
})

// OS-264：openstory_ask 的成功路径——脚本化检索 + 假上游 + wait 真调，必须回答案本体与引用。
test('OS-264 MCP：openstory_ask 成功路径返回答案与引用（不依赖真实模型）', async () => {
  await withTempDaemon(async (fx) => {
    const { previewKnowledgeLibrary: preview, updateKnowledgeLibraryIndex: markIndex } = await import('../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
    const source = await fixtureKb(fx.base)
    const pv = await preview({ root: source }, fx.env)
    assert.equal(pv.ok, true, JSON.stringify(pv))
    const reg = await import('../src/modules/knowledge-base/knowledgeLibraryStore.mjs').then((m) => m.registerKnowledgeLibrary({ previewId: pv.previewId, confirm: true }, fx.env))
    assert.equal(reg.ok, true, JSON.stringify(reg))
    const marked = await markIndex('mcp-kb', { status: 'fresh', contentRevision: reg.library.contentRevision, indexHash: 'fixture-mcp-kb', runtimeVersion: 'demo-fixture', builtAt: new Date().toISOString(), error: null }, fx.env)
    assert.equal(marked.ok, true, JSON.stringify(marked))
    const mcp = startMcp(fx.daemon.port, fx.env)
    try {
      const asked = payload(await call(mcp, 'openstory_ask', { root: fx.root, query: 'MCP 知识在哪里？', scope: 'global' }))
      assert.equal(asked.ok, true, JSON.stringify(asked))
      assert.equal(asked.async, false, 'MCP 必须等结果，不回 jobId')
      assert.match(asked.answer, /淑人|测试上游|索引/u)
      assert.ok(Array.isArray(asked.citations) && asked.citations.length >= 1, '答案必须带引用')
      assert.equal(typeof asked.citations[0].libraryId, 'string')
      // 假上游真被调用过（证明走的是生产问答链路，不是空壳）
      assert.ok(fx.upstreamRequests() >= 1, '问答必须真的调用模型端口')
    } finally { await mcp.close() }
  }, { knowledge: true, scriptedRetrieval: true, upstream: true })
})

test('OS-229 MCP：知识库 list/read 成功；search 在 runtime 未就绪时类型化降级', async () => {
  await withTempDaemon(async (fx) => {
    const source = await fixtureKb(fx.base)
    const preview = await previewKnowledgeLibrary({ root: source }, fx.env)
    assert.equal(preview.ok, true, JSON.stringify(preview))
    const registered = await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, fx.env)
    assert.equal(registered.ok, true, JSON.stringify(registered))
    const current = await (await import('../src/modules/knowledge-base/knowledgeLibraryStore.mjs')).readKnowledgeLibraries(fx.env)
    assert.deepEqual(current.table.libraries[0].classification, { category: '写作', categories: ['写作', '参考'] })
    const mcp = startMcp(fx.daemon.port, fx.env)
    try {
      const listed = payload(await call(mcp, 'openstory_knowledge_libraries', {}))
      assert.equal(listed.libraries.length, 1)
      assert.equal(listed.libraries[0].root, undefined)
      assert.equal(listed.libraries[0].classification.category, '写作')
      assert.deepEqual(listed.libraries[0].classification.categories, ['写作', '参考'])
      const read = payload(await call(mcp, 'openstory_knowledge_read', { libraryId: 'mcp-kb', documentRef: 'docs/index.md' }))
      assert.equal(read.document.ref, 'docs/index.md')
      assert.deepEqual(read.classification, { category: '写作', categories: ['写作', '参考'] })
      assert.deepEqual(read.document.tags, [])
      const search = await call(mcp, 'openstory_knowledge_search', { query: '知识' })
      assert.equal(search.isError, true)
      assert.match(search.content[0].text, /PLUGIN_DEGRADED|RUNTIME_MISSING|RUNTIME_CRASHED|INDEX_NOT_READY/u)
      const escape = await call(mcp, 'openstory_knowledge_read', { libraryId: 'mcp-kb', documentRef: '../secret.md' })
      assert.equal(escape.isError, true)
      assert.match(escape.content[0].text, /PATH_ESCAPE/u)
      const invalid = await mcp.request('tools/call', { name: 'openstory_knowledge_search', arguments: {} })
      assert.equal(invalid.error.code, -32602)
    } finally { await mcp.close() }
  })
})

void rm
