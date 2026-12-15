/**
 * OS-266 后端：因果图只读能力与端点（`GET /api/fact/graph`）＋ MCP 工具面。
 *
 * 测试纪律（OS-169）：一律临时 daemon（port: 0）＋临时 LOCALAPPDATA ＋临时库；
 * 不连接 8807、不读作者真库。OS-263 夹具（test001-five-beats.json）直接作为事实书写入。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'
import { MCP_TOOL_NAMES } from '../src/host/mcp.mjs'
import { toolSemanticsOf } from '../src/protocol/mcpToolSemantics.mjs'
import { readFactGraphState } from '../src/modules/deduce/deduceEngine.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { buildFactGraph } from '../src/modules/deduce/engine/factGraph.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'

const FIXTURE = new URL('./fixtures/test001-five-beats.json', import.meta.url)

function initFactPort() {
  setFactHandles({
    store: factCapability['fact.store'],
    pack: factCapability['fact.pack'],
    domain: factCapability['fact.domain']
  })
}

/** 临时库：故事源/<fileId>.json ＋ .openstory/deduce/<fileId>.json（引擎态）＋ 机器级库清单。
 *  books 的值是数组＝文档 book.id 取文件名；{ entries, docId }＝顶层 book.id 用 docId
 *  （构造 book.id 与文件名错配的夹具，OS-266 返工 P1）。 */
async function makeLibrary(root, { books = {}, sessions = {} } = {}) {
  await mkdir(join(root, '故事源'), { recursive: true })
  await mkdir(join(root, '.openstory', 'deduce'), { recursive: true })
  for (const [fileId, spec] of Object.entries(books)) {
    const entries = Array.isArray(spec) ? spec : spec.entries
    const docId = Array.isArray(spec) ? fileId : (spec.docId ?? fileId)
    await writeFile(join(root, '故事源', `${fileId}.json`), JSON.stringify({
      book: { id: docId, title: docId }, revision: 1, entries
    }, null, 2), 'utf-8')
  }
  for (const [bookId, session] of Object.entries(sessions)) {
    await writeFile(join(root, '.openstory', 'deduce', `${bookId}.json`), JSON.stringify(session, null, 2), 'utf-8')
  }
}

async function makeDaemonFixture({ books = {}, sessions = {}, libraries = null } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os266-'))
  const libRoot = join(base, 'lib')
  const appData = join(base, 'localappdata')
  await makeLibrary(libRoot, { books, sessions })
  await mkdir(join(appData, 'OpenStory'), { recursive: true })
  await writeFile(join(libRoot, '.openstory', 'project.json'), JSON.stringify({
    schemaVersion: 4, spec: 'openstory-project@4', title: 'OS-266 测试库', carriers: ['openstory.carrier.novel']
  }), 'utf-8')
  const entries = libraries ?? [{ path: libRoot, name: 'OS-266 测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
  const preferencesPath = join(appData, 'OpenStory', 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: entries }, null, 2), 'utf-8')
  const env = { ...process.env, LOCALAPPDATA: appData, APPDATA: appData }
  const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
  const origin = `http://127.0.0.1:${daemon.port}`
  return {
    base, libRoot, env, daemon,
    origin,
    get: async (path) => {
      const response = await fetch(`${origin}${path}`)
      return { status: response.status, payload: await response.json() }
    },
    close: async () => {
      await daemon.close()
      await rm(base, { recursive: true, force: true })
    }
  }
}

const graphQuery = (root, extra = '') => `/api/fact/graph?root=${encodeURIComponent(root)}${extra}`

test('OS-266 端点：OS-263 夹具经真实 daemon 出图——四类节点/五类边/validation/metrics 由 OS-274 填实', async () => {
  const fixture = JSON.parse(await readFile(FIXTURE, 'utf-8'))
  // ghost 边需要 session.log 有筛除留痕（OS-263 投影分支）；不伪造节点，只补一条真实格式的记录。
  const session = {
    ...fixture.session,
    log: [
      ...fixture.session.log,
      { kind: 'screen-rejected', round: 1, fromEventId: 'ev-5', tier: 'pov', text: '贵妃心想这汤做了手脚', reason: '视角级拒：动机之疑≠毒物之知' }
    ]
  }
  const fx = await makeDaemonFixture({ books: { test001: fixture.entries }, sessions: { test001: session } })
  try {
    const { status, payload } = await fx.get(graphQuery(fx.libRoot))
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(payload.bookId, 'test001')
    // OS-274：只把 null 占位换成标准线读数，graph/validation/bookId 旧形状一个不动。
    assert.equal(typeof payload.metrics, 'object')
    assert.equal(payload.metrics.version, 'plot-standard-line@1')
    assert.equal(payload.metrics.intervals.length, 5)
    assert.equal(payload.metrics.hardDefects.length, 5)

    // 契约形状
    assert.equal(validateResponse('factGraphGet', payload).ok, true, JSON.stringify(validateResponse('factGraphGet', payload).errors))

    const { graph, validation } = payload
    assert.equal(graph.version, 'fact-graph@1')
    // 四类节点都在
    assert.ok(graph.stats.nodesByKind.event >= 9, JSON.stringify(graph.stats.nodesByKind))
    assert.equal(graph.stats.nodesByKind.clock, 2)
    assert.equal(graph.stats.nodesByKind.hypothesis, 3)
    assert.equal(graph.stats.nodesByKind.ledger, 4)
    // 五类边都在（ghost 来自 session.log 的 screen-rejected 留痕）
    for (const kind of ['causes', 'reveals', 'advances', 'resolves', 'ghost']) {
      assert.ok(graph.stats.edgesByKind[kind] >= 1, `缺 ${kind} 边：${JSON.stringify(graph.stats.edgesByKind)}`)
    }
    // 时钟链靠 session.fronts 的 trace 原样透出才能算出来（不是恒 0/6）
    const poisonClock = graph.nodes.find((node) => node.id === 'front-poison-banquet')
    assert.equal(poisonClock.chain, '0/3→1/3→2/3→3/3')
    assert.equal(poisonClock.status, 'resolved')
    assert.equal(poisonClock.resolvedAtRound, 4)
    // 悬空悬念
    const dangling = graph.nodes.find((node) => node.kind === 'hypothesis' && node.open === true)
    assert.ok(dangling)

    // 结构校验
    assert.equal(validation.ok, true, JSON.stringify(validation.issues))
    assert.deepEqual(validation.cycles, [])
    assert.deepEqual(validation.issues, [])
  } finally {
    await fx.close()
  }
})

test('OS-266 多书未指定 bookId：INVALID_ENTRY 且 details.books 列出书名', async () => {
  const fixture = JSON.parse(await readFile(FIXTURE, 'utf-8'))
  const fx = await makeDaemonFixture({
    books: {
      test001: fixture.entries,
      'other-book': []
    },
    sessions: { test001: fixture.session }
  })
  try {
    const { status, payload } = await fx.get(graphQuery(fx.libRoot))
    assert.equal(status, 400, JSON.stringify(payload))
    assert.equal(payload.ok, false)
    assert.equal(payload.error.code, 'INVALID_ENTRY')
    assert.ok(Array.isArray(payload.error.details.books))
    assert.deepEqual(payload.error.details.books.slice().sort(), ['other-book', 'test001'])

    // 显式指定 bookId 后同一库照常出图
    const scoped = await fx.get(graphQuery(fx.libRoot, '&bookId=test001'))
    assert.equal(scoped.status, 200, JSON.stringify(scoped.payload))
    assert.equal(scoped.payload.bookId, 'test001')
  } finally {
    await fx.close()
  }
})

test('OS-266 时钟压力真数据：readFactGraphState 原样透出 clocks/trace/fromHypothesis，buildFactGraph 算出 0/3→1/3→2/3', async () => {
  initFactPort()
  const base = await mkdtemp(join(tmpdir(), 'openstory-os266-clock-'))
  const root = join(base, 'lib')
  try {
    const entries = [
      {
        schema: 'fact.data/v3', id: 'ev-a', layer: 'plot', name: '拍A', domain: '时钟书', status: 'adopted',
        provenance: { mode: 'author', book: '时钟书', book_id: 'clock-book', chapters: [1], scenes: [] },
        fingerprint: { vec: null, metrics: {} },
        events: [{ id: 'ev-a', index: 1, track: 'fact', title: '拍A', source: '必然', round: 1 }]
      },
      {
        schema: 'fact.data/v3', id: 'ev-b', layer: 'plot', name: '拍B', domain: '时钟书', status: 'adopted',
        provenance: { mode: 'author', book: '时钟书', book_id: 'clock-book', chapters: [2], scenes: [] },
        fingerprint: { vec: null, metrics: {} },
        events: [{ id: 'ev-b', index: 1, track: 'fact', title: '拍B', source: '命运', round: 2, causes: ['ev-a'] }]
      }
    ]
    const front = {
      id: 'front-clock',
      name: '毒宴',
      threat: '雾越浓渡口越像坟场',
      danger: 'high',
      idleThreshold: 3,
      idleCount: 1,
      createdAtRound: 0,
      status: 'active',
      fromHypothesis: 'hyp-x',
      resolvedAtRound: null,
      customLedgerKey: { kept: '未知字段必须原样保留' },
      clocks: { impending: { value: 2, max: 3, filled: false, triggeredAtRound: null } },
      trace: [
        { atRound: 1, eventId: 'ev-a', clock: 'impending', source: 'idle', note: '第一格', value: 1, filled: false, triggered: false },
        { atRound: 2, eventId: 'ev-b', clock: 'impending', source: 'fate-fail', note: '第二格', value: 2, filled: false, triggered: false }
      ]
    }
    await makeLibrary(root, { books: { 'clock-book': entries }, sessions: { 'clock-book': { round: 2, pov: '甲', fronts: [front], log: [] } } })

    const state = readFactGraphState({ root, bookId: 'clock-book' })
    assert.equal(state.ok, true, state.message)
    assert.equal(state.entries.length, 2)
    assert.equal(state.session.fronts.length, 1)
    const exposed = state.fronts[0]
    // 整块 deepEqual：原样透出＝连未知字段（threat/danger/customLedgerKey…）都一个不丢
    assert.deepEqual(exposed, front)
    assert.deepEqual(exposed.clocks, front.clocks)
    assert.deepEqual(exposed.trace, front.trace)
    assert.equal(exposed.fromHypothesis, 'hyp-x')
    assert.equal(exposed.status, 'active')
    assert.equal(exposed.resolvedAtRound, null)
    assert.equal(exposed.customLedgerKey.kept, '未知字段必须原样保留')
    // 不是恒 0/6
    assert.equal(exposed.clocks.impending.value, 2)
    assert.equal(exposed.clocks.impending.max, 3)

    const graph = buildFactGraph({ entries: state.entries, session: state.session, fronts: state.fronts })
    const clockNode = graph.nodes.find((node) => node.id === 'front-clock')
    assert.equal(clockNode.chain, '0/3→1/3→2/3', '时钟链必须由 trace 算出，而不是恒 0/6')
    assert.equal(clockNode.value, 2)
    assert.equal(clockNode.max, 3)
    assert.equal(clockNode.fromHypothesis, 'hyp-x')
    const advances = graph.edges.filter((edge) => edge.kind === 'advances')
    assert.equal(advances.length, 2)
    assert.deepEqual(advances.map((edge) => edge.value), [1, 2])
    assert.deepEqual(advances.map((edge) => edge.from), ['ev-a', 'ev-b'])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-266 summarizeFronts 修复：present 返回的 fronts 读 clocks.impending 的 value/max（既有消费方不被改坏）', async () => {
  initFactPort()
  const base = await mkdtemp(join(tmpdir(), 'openstory-os266-summary-'))
  const root = join(base, 'lib')
  try {
    const entries = [
      {
        schema: 'fact.data/v3', id: 'e-world', layer: 'worldview', name: '世界', definition: '测试世界', status: 'adopted',
        provenance: { mode: 'author', book: '摘要书', book_id: 'summary-book', chapters: [1], scenes: [] },
        fingerprint: { vec: null, metrics: {} }
      },
      {
        schema: 'fact.data/v3', id: 'e-char', layer: 'character', name: '甲', definition: '主角', status: 'adopted',
        provenance: { mode: 'author', book: '摘要书', book_id: 'summary-book', chapters: [1], scenes: [] },
        fingerprint: { vec: null, metrics: {} }
      }
    ]
    const activeFront = {
      id: 'front-1', name: '追兵', status: 'active',
      clocks: { impending: { value: 2, max: 4, filled: false } },
      trace: []
    }
    // 时钟没写 filled 标记：filled 要靠 value>=max 兜出来；resolved 读 status
    const resolvedFront = {
      id: 'front-2', name: '毒宴', status: 'resolved', resolvedAtRound: 3,
      clocks: { impending: { value: 3, max: 3 } },
      trace: []
    }
    await makeLibrary(root, {
      books: { 'summary-book': entries },
      sessions: {
        'summary-book': {
          round: 2, seed: 1, pov: '甲', fronts: [activeFront, resolvedFront], log: [], lastTurn: {
            sceneCard: { who: ['甲'], where: '山神庙', tension: '紧张', hook: '火光' },
            candidates: [{ id: 'c1', source: '必然', text: '跑' }]
          }
        }
      }
    })
    const { deducePresent } = await import('../src/modules/deduce/deduceEngine.mjs')
    const peeked = await deducePresent({ root, bookId: 'summary-book', peek: true })
    assert.equal(peeked.ok, true, peeked.message)
    assert.equal(peeked.fronts.length, 2)
    assert.equal(peeked.fronts[0].value, 2, 'value 必须读 clocks.impending.value，不是不存在的顶层字段')
    assert.equal(peeked.fronts[0].max, 4, 'max 必须读 clocks.impending.max，不是恒 6')
    assert.equal(peeked.fronts[0].filled, false, '未满格：filled=false')
    assert.equal(peeked.fronts[0].resolved, false, 'resolved 必须读 status，不是不存在的 front.resolved')
    assert.equal(peeked.fronts[1].value, 3)
    assert.equal(peeked.fronts[1].max, 3)
    assert.equal(peeked.fronts[1].filled, true, '满格且时钟没写 filled 标记：value>=max 兜出 true')
    assert.equal(peeked.fronts[1].resolved, true, 'status=resolved → resolved=true')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-266 书名口径：排除 wiki 派生／operations／点开头隐藏档／拆解旁路档／同名目录（与 compose 同口径）', async () => {
  initFactPort()
  const base = await mkdtemp(join(tmpdir(), 'openstory-os266-books-'))
  const root = join(base, 'lib')
  try {
    const entries = [{
      schema: 'fact.data/v3', id: 'ev-only', layer: 'plot', name: '唯一事件', domain: '书', status: 'adopted',
      provenance: { mode: 'author', book: '书', book_id: 'real-book', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} },
      events: [{ id: 'ev-only', index: 1, track: 'fact', title: '唯一事件' }]
    }]
    await makeLibrary(root, { books: { 'real-book': entries } })
    // 旁路档：不应被当成第二本书（否则「只有一本书」会被误判成多书）
    await writeFile(join(root, '故事源', '拆解汇总.json'), JSON.stringify({ summary: true }), 'utf-8')
    await writeFile(join(root, '故事源', '拆解索引.json'), JSON.stringify({ index: true }), 'utf-8')
    await writeFile(join(root, '故事源', '.hidden.json'), JSON.stringify({ book: { id: 'hidden' }, entries: [] }), 'utf-8')
    await writeFile(join(root, '故事源', 'real-book.wiki.json'), JSON.stringify({ chapterSummaries: [] }), 'utf-8')
    await writeFile(join(root, '故事源', '.operations.jsonl'), '{}\n', 'utf-8')
    await mkdir(join(root, '故事源', 'fake-dir.json'), { recursive: true })

    const state = readFactGraphState({ root })
    assert.equal(state.ok, true, state.message)
    assert.equal(state.bookId, 'real-book')
    assert.equal(state.entries.length, 1)
    assert.equal(state.fronts.length, 0)
    assert.equal(state.session, null)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-266 P1：book.id 与文件名错配——单书自动选中、别名归一到文件名、映射外 id 回 NOT_FOUND', async () => {
  const entries = [{
    schema: 'fact.data/v3', id: 'ev-mis', layer: 'plot', name: '错配事件', domain: '错配书', status: 'adopted',
    provenance: { mode: 'author', book: '错配书', book_id: 'abc12345', chapters: [1], scenes: [] },
    fingerprint: { vec: null, metrics: {} },
    events: [{ id: 'ev-mis', index: 1, track: 'fact', title: '错配事件', source: '必然', isRoot: true }]
  }]
  // 文件名 mybook.json，顶层 book.id=abc12345（推演结算写 worldHash.slice(0,8) 的真实形状）
  const fx = await makeDaemonFixture({ books: { mybook: { entries, docId: 'abc12345' } } })
  try {
    // 不传 bookId：只有一本 → 自动选中，绝不把同一份文件数成两本
    const auto = await fx.get(graphQuery(fx.libRoot))
    assert.equal(auto.status, 200, JSON.stringify(auto.payload))
    assert.equal(auto.payload.bookId, 'mybook', '规范 bookId＝文件名')
    assert.equal(auto.payload.graph.stats.nodesByKind.event, 1)

    // 按列表外身份（顶层 book.id）查询：归一到 mybook，返回同一本书的条目，不是静默空图
    const byAlias = await fx.get(graphQuery(fx.libRoot, '&bookId=abc12345'))
    assert.equal(byAlias.status, 200, JSON.stringify(byAlias.payload))
    assert.equal(byAlias.payload.bookId, 'mybook')
    assert.equal(byAlias.payload.graph.stats.nodesByKind.event, 1)

    // 映射外 id：NOT_FOUND ＋ details.books 带现有书名，不回 ok:true 空图
    const missing = await fx.get(graphQuery(fx.libRoot, '&bookId=nope'))
    assert.equal(missing.status, 404, JSON.stringify(missing.payload))
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
    assert.deepEqual(missing.payload.error.details.books, ['mybook'])
  } finally {
    await fx.close()
  }
})

test('OS-266 P2：条目超 5000 不再全局截断——排在后面的书不丢条目', async () => {
  // aaa.json 5005 条 + zzz.json 10 条：旧实现 list({limit:5000}) 让 zzz 拿 0 且 ok:true
  const entry = (book, index) => ({
    schema: 'fact.data/v3', id: `${book}-ev-${index}`, layer: 'plot', name: `${book}事件${index}`, domain: book, status: 'adopted',
    provenance: { mode: 'author', book, book_id: book, chapters: [1], scenes: [] },
    fingerprint: { vec: null, metrics: {} },
    events: [{ id: `${book}-ev-${index}`, index: 1, track: 'fact', title: `${book}事件${index}` }]
  })
  const fx = await makeDaemonFixture({
    books: { aaa: Array.from({ length: 5005 }, (_, i) => entry('aaa', i + 1)), zzz: Array.from({ length: 10 }, (_, i) => entry('zzz', i + 1)) }
  })
  try {
    const first = await fx.get(graphQuery(fx.libRoot, '&bookId=aaa'))
    assert.equal(first.status, 200, JSON.stringify(first.payload).slice(0, 200))
    assert.equal(first.payload.graph.stats.nodesByKind.event, 5005, '前一本要拿全 5005 条')
    const second = await fx.get(graphQuery(fx.libRoot, '&bookId=zzz'))
    assert.equal(second.status, 200, JSON.stringify(second.payload).slice(0, 200))
    assert.equal(second.payload.graph.stats.nodesByKind.event, 10, '排在 5000 之后的书不许静默丢条目')
    assert.equal(second.payload.graph.warnings.length, 0)
  } finally {
    await fx.close()
  }
})

test('OS-266 MCP：openstory_fact_graph 已注册（实测 87 工具）、只读语义、真调用返回 graph/validation/metrics', async () => {
  const fixture = JSON.parse(await readFile(FIXTURE, 'utf-8'))
  assert.equal(MCP_TOOL_NAMES.length, 87, '当前 MCP 工具面实测（OS-304 起 87：渲染契约与选择工具 + job_status + workflow_status + collab 七工具）')
  assert.ok(MCP_TOOL_NAMES.includes('openstory_fact_graph'))
  const semantics = toolSemanticsOf('openstory_fact_graph')
  assert.equal(semantics.effect, 'read')
  assert.equal(semantics.requiredConfirm, 'read')

  const fx = await makeDaemonFixture({ books: { test001: fixture.entries }, sessions: { test001: fixture.session } })
  try {
    const { spawn } = await import('node:child_process')
    const child = spawn(process.execPath, [join(import.meta.dirname, '..', 'src', 'host', 'mcp.mjs')], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...fx.env, OPENSTORY_PORT: String(fx.daemon.port) }
    })
    const pending = new Map()
    let buf = ''
    let nextId = 1
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buf += chunk
      let index
      while ((index = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, index).trim()
        buf = buf.slice(index + 1)
        if (!line) continue
        const message = JSON.parse(line)
        if (message.id !== undefined && pending.has(message.id)) {
          pending.get(message.id)(message)
          pending.delete(message.id)
        }
      }
    })
    const request = (method, params) => new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP 超时 ${method}`)) }, 20000)
      pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n')
    })
    try {
      const reply = await request('tools/call', {
        name: 'openstory_fact_graph',
        arguments: { root: fx.libRoot, bookId: 'test001' }
      })
      assert.equal(reply.error, undefined, JSON.stringify(reply.error))
      assert.equal(reply.result.isError === true, false, reply.result.content?.[0]?.text)
      const data = JSON.parse(reply.result.content[0].text)
      assert.equal(data.bookId, 'test001')
      assert.equal(typeof data.metrics, 'object', 'MCP 薄适配透出端点填实的 metrics')
      assert.equal(data.metrics.version, 'plot-standard-line@1')
      assert.ok(Array.isArray(data.graph.nodes) && data.graph.nodes.length > 0)
      assert.ok(Array.isArray(data.graph.edges) && data.graph.edges.length > 0)
      assert.equal(typeof data.validation.ok, 'boolean')
      // 缺 bookId 的多书拒绝已由上面的 HTTP 用例覆盖（MCP 是 HTTP 薄适配，同一端点同一判定）。
    } finally {
      child.kill()
    }
  } finally {
    await fx.close()
  }
})
