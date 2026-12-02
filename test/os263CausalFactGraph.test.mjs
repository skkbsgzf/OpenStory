import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DRAMATIC_FUNCTIONS,
  FACT_SCHEMA,
  resolveHypothesisEntry,
  stableEntryId,
  validateFactEntry
} from '../src/modules/fact/fact/domain/index.mjs'
import { buildFactPack } from '../src/modules/fact/fact/factPack.mjs'
import { writeFactFile } from '../src/modules/fact/fact/factFileStore.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { settleChoice, settleHypothesis } from '../src/modules/deduce/engine/settle.mjs'
import { createFront } from '../src/modules/deduce/engine/fronts.mjs'
import { applyDirectorAction } from '../src/modules/deduce/engine/turn.mjs'
import {
  FACT_GRAPH_VERSION,
  auditHypothesisBalance,
  auditInevitableRoots,
  buildFactGraph,
  detectCausalCycles,
  validateFactGraph
} from '../src/modules/deduce/engine/factGraph.mjs'
import { resolveDeduceCapability } from '../src/host/capabilityBindings.mjs'
import { startDaemon } from '../src/host/daemon.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function initFactPort() {
  setFactHandles({
    store: factCapability['fact.store'],
    pack: factCapability['fact.pack'],
    domain: factCapability['fact.domain']
  })
}

function basePlotEntry(overrides = {}) {
  const domain = '测试书'
  const name = overrides.name ?? '事件一'
  const id = stableEntryId({ layer: 'plot', domain, slot: '', name })
  return {
    schema: FACT_SCHEMA,
    id,
    layer: 'plot',
    name,
    domain,
    status: 'adopted',
    provenance: { mode: 'author', book: domain, book_id: 'b1', chapters: [1], scenes: [], extractor: 'test@1' },
    fingerprint: { vec: null, metrics: {} },
    ...overrides
  }
}

test('OS-263 因果契约：causes/function/seededAt/resolvedAt/open 可选键校验、顶层校验与旧条目兼容', () => {
  assert.deepEqual(DRAMATIC_FUNCTIONS, ['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物'])

  // 缺新键的旧条目照常通过
  const legacy = basePlotEntry({
    events: [{ index: 1, track: 'fact', title: '旧事件', content: '无新键' }]
  })
  assert.equal(validateFactEntry(legacy).ok, true)

  // 带合法新键通过（含 events[].id）
  const withCausal = basePlotEntry({
    name: '新事件',
    events: [{ id: 'ev-new', index: 1, track: 'fact', title: '新事件', causes: [legacy.id], function: '转折' }]
  })
  assert.equal(validateFactEntry(withCausal).ok, true)

  // 无 events[] 的 plot 条目顶层 causes / function 校验
  const topLevelValid = basePlotEntry({
    name: '顶层拍事件',
    causes: [legacy.id],
    function: '推进'
  })
  assert.equal(validateFactEntry(topLevelValid).ok, true)
  const topLevelBad = basePlotEntry({
    name: '顶层坏事件',
    causes: [''],
    function: '非法功能'
  })
  const topBadRes = validateFactEntry(topLevelBad)
  assert.equal(topBadRes.ok, false)
  assert.ok(topBadRes.errors.some((e) => e.code === 'PLOT_EVENT_CAUSES'))
  assert.ok(topBadRes.errors.some((e) => e.code === 'PLOT_EVENT_FUNCTION'))

  // 非法 events[] causes / function 拒收
  const badCauses = basePlotEntry({
    name: '坏因',
    events: [{ index: 1, track: 'fact', causes: [''] }]
  })
  assert.equal(validateFactEntry(badCauses).ok, false)
  assert.ok(validateFactEntry(badCauses).errors.some((e) => e.code === 'PLOT_EVENT_CAUSES'))

  const badFn = basePlotEntry({
    name: '坏功能',
    events: [{ index: 1, track: 'fact', function: '不存在的功能' }]
  })
  assert.equal(validateFactEntry(badFn).ok, false)
  assert.ok(validateFactEntry(badFn).errors.some((e) => e.code === 'PLOT_EVENT_FUNCTION'))

  // hypothesis 可选键校验
  const hyp = basePlotEntry({
    name: '伏笔一',
    hypothesis: true,
    open: true,
    seededAt: 1,
    resolvedAt: { chapter: 5 }
  })
  assert.equal(validateFactEntry(hyp).ok, true)

  const badHyp = basePlotEntry({
    name: '坏伏笔',
    hypothesis: true,
    open: 'yes',
    seededAt: -1
  })
  const badRes = validateFactEntry(badHyp)
  assert.equal(badRes.ok, false)
  assert.ok(badRes.errors.some((e) => e.code === 'HYPOTHESIS_OPEN'))
  assert.ok(badRes.errors.some((e) => e.code === 'HYPOTHESIS_SEEDED_AT'))

  // factPack 透传 id / causes / function
  const pack = buildFactPack([legacy, withCausal])
  assert.equal(pack.events.facts[0].id, undefined)
  assert.equal(pack.events.facts[0].causes, undefined)
  assert.equal(pack.events.facts[1].id, 'ev-new')
  assert.deepEqual(pack.events.facts[1].causes, [legacy.id])
  assert.equal(pack.events.facts[1].function, '转折')
})

test('OS-263 唯一收束函数：幂等性 + 经 writeFactFile 落盘', async () => {
  const hyp = basePlotEntry({
    name: '伏笔·谁动了药',
    hypothesis: true,
    open: true,
    seededAt: 1
  })
  const once = resolveHypothesisEntry(hyp, 5)
  assert.equal(once.open, false)
  assert.equal(once.resolvedAt, 5)
  assert.equal(hyp.open, true)
  const twice = resolveHypothesisEntry(once, 9)
  assert.deepEqual(twice, once)
  assert.throws(() => resolveHypothesisEntry(basePlotEntry(), 3), TypeError)

  const dir = await mkdtemp(join(tmpdir(), 'openstory-os263-'))
  try {
    const w1 = await writeFactFile({ root: dir, bookId: 'b1', entry: hyp, operationId: 'op-seed' })
    assert.equal(w1.ok, true)
    const w2 = await writeFactFile({ root: dir, bookId: 'b1', entry: once, operationId: 'op-resolve', expectedRevision: w1.revision })
    assert.equal(w2.ok, true)
    assert.equal(w2.entry.open, false)
    assert.equal(w2.entry.resolvedAt, 5)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('OS-263 结算路径调用点：settleHypothesis 写 seededAt，resolveFront 与 settleChoice(揭示) 调收束函数', () => {
  initFactPort()
  const state = { round: 2, worldHash: 'abcdef123456', runId: 'r1', pov: '贵妃', fronts: [], log: [] }
  const hyp = settleHypothesis({
    state,
    domain: '三盏安神',
    candidate: { text: '银针试膳无异却觉苦', source: '命运', trace: { sum: 5, success: false } }
  })
  assert.equal(hyp.hypothesis, true)
  assert.equal(hyp.open, true)
  assert.equal(hyp.seededAt, 2)

  state.round = 5
  const settled = settleChoice({
    state,
    domain: '三盏安神',
    candidate: { text: '查出安神汤方来源', source: '戏剧', function: '揭示', reveals: [hyp.id], refs: ['安神汤'] },
    entries: [hyp]
  })
  assert.equal(settled.resolvedHypotheses.length, 1)
  assert.equal(settled.resolvedHypotheses[0].open, false)
  assert.equal(settled.resolvedHypotheses[0].resolvedAt, 5)

  const front = createFront({ id: 'f-hyp', name: '苦味疑云', max: 3 })
  front.fromHypothesis = hyp.id
  state.fronts = [front]
  const actionRes = applyDirectorAction({ state, action: 'resolve', frontId: 'f-hyp', note: '已查明', entries: [hyp] })
  assert.equal(actionRes.ok, true)
  assert.equal(actionRes.resolvedHypothesis.open, false)
  assert.equal(actionRes.resolvedHypothesis.resolvedAt, 5)
})

test('OS-263 factGraph 投影：TEST-001 夹具全量过校验 + 要素齐 + ghost 边 + 重复 id 告警 + 旧库空边', async () => {
  const raw = await readFile(join(ROOT, 'test', 'fixtures', 'test001-five-beats.json'), 'utf8')
  const fixture = JSON.parse(raw)

  // 夹具全部 12 条条目必须过 validateFactEntry
  assert.equal(fixture.entries.length, 12)
  for (const entry of fixture.entries) {
    const checked = validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name}: ${JSON.stringify(checked.errors)}`)
  }

  const graph = buildFactGraph({ entries: fixture.entries, session: fixture.session })
  assert.equal(graph.version, FACT_GRAPH_VERSION)
  assert.equal(graph.warnings.length, 0)
  assert.ok(graph.stats.nodesByKind.event >= 9)
  assert.equal(graph.stats.nodesByKind.clock, 2)
  assert.equal(graph.stats.nodesByKind.hypothesis, 3)
  assert.equal(graph.stats.nodesByKind.ledger, 4)

  const poisonClock = graph.nodes.find((n) => n.id === 'front-poison-banquet')
  assert.equal(poisonClock.chain, '0/3→1/3→2/3→3/3')

  const h3 = graph.nodes.find((n) => n.kind === 'hypothesis' && n.label.startsWith('H3·'))
  assert.ok(h3)
  assert.equal(h3.open, true)
  assert.equal(h3.dangling, true)

  assert.ok(graph.stats.edgesByKind.causes >= 1)
  assert.ok(graph.stats.edgesByKind.reveals >= 1)
  assert.ok(graph.stats.edgesByKind.advances >= 3)
  assert.ok(graph.stats.edgesByKind.resolves >= 1)
  assert.equal(validateFactGraph(graph).ok, true)

  // ghost 边投影分支覆盖
  const withGhost = buildFactGraph({
    entries: fixture.entries,
    session: {
      ...fixture.session,
      log: [
        ...fixture.session.log,
        { kind: 'screen-rejected', round: 1, fromEventId: 'ev-5', tier: 'pov', text: '贵妃心想这汤做了手脚', reason: '视角级拒：动机之疑≠毒物之知' }
      ]
    }
  })
  assert.equal(withGhost.stats.edgesByKind.ghost, 1)
  const ghostEdge = withGhost.edges.find((e) => e.kind === 'ghost')
  assert.equal(ghostEdge.from, 'ev-5')
  assert.equal(ghostEdge.tier, 'pov')

  // 重复节点 id 记 warning
  const dupGraph = buildFactGraph({
    entries: [
      basePlotEntry({ name: 'A', events: [{ id: 'dup-1', index: 1, title: '首' }] }),
      basePlotEntry({ name: 'B', events: [{ id: 'dup-1', index: 1, title: '重' }] })
    ]
  })
  assert.ok(dupGraph.warnings.some((w) => w.code === 'DUPLICATE_NODE_ID' && w.nodeId === 'dup-1'))

  // 旧库没有新键：返回有节点、无边且不报错
  const legacyGraph = buildFactGraph({
    entries: [basePlotEntry({ events: [{ index: 1, track: 'fact', title: '老事件' }] })]
  })
  assert.equal(legacyGraph.nodes.length, 1)
  assert.equal(legacyGraph.edges.length, 0)
  assert.equal(legacyGraph.warnings.length, 0)

  // 悬空 causes：跳过并计入 warnings
  const danglingGraph = buildFactGraph({
    entries: [basePlotEntry({ events: [{ id: 'e1', index: 1, track: 'fact', title: '悬空', causes: ['not-exist'] }] })]
  })
  assert.equal(danglingGraph.edges.length, 0)
  assert.equal(danglingGraph.warnings.length, 1)
  assert.equal(danglingGraph.warnings[0].code, 'DANGLING_CAUSE_REF')
})

test('OS-263 校验规则：无环检测、种收对账（严格连边）、▮必然回放 正反例', () => {
  const cyclic = buildFactGraph({
    entries: [
      basePlotEntry({ name: 'A', events: [{ id: 'a', index: 1, causes: ['b'] }] }),
      basePlotEntry({ name: 'B', events: [{ id: 'b', index: 1, causes: ['a'] }] })
    ]
  })
  assert.equal(detectCausalCycles(cyclic).ok, false)

  // 裸铺垫即使同拍碰巧有任意 hypothesis，没有真实连边也必须报警
  const hypSameRound = basePlotEntry({ name: '同拍无关伏笔', hypothesis: true, open: true, seededAt: 1 })
  const badBalance = buildFactGraph({
    entries: [
      hypSameRound,
      basePlotEntry({ name: '裸铺垫', events: [{ id: 'f1', index: 1, round: 1, function: '铺垫' }] }),
      basePlotEntry({ name: '裸揭示', events: [{ id: 'r1', index: 1, function: '揭示', reveals: ['missing-hyp'] }] })
    ]
  })
  const balanceRes = auditHypothesisBalance(badBalance)
  assert.equal(balanceRes.ok, false)
  assert.ok(balanceRes.issues.some((i) => i.code === 'FORESHADOW_WITHOUT_HYPOTHESIS' && i.nodeId === 'f1'))
  assert.ok(balanceRes.issues.some((i) => i.code === 'REVEAL_WITHOUT_HYPOTHESIS' && i.nodeId === 'r1'))

  const badInevitable = buildFactGraph({
    entries: [basePlotEntry({ name: '无因必然', events: [{ id: 'i1', index: 1, source: '必然' }] })]
  })
  const rootRes = auditInevitableRoots(badInevitable)
  assert.equal(rootRes.ok, false)
  assert.equal(rootRes.issues[0].code, 'INEVITABLE_WITHOUT_ROOT')
})

test('OS-263 能力出口：deduce.engine@1 句柄暴露 factGraph 与校验规则', async () => {
  const resolved = await resolveDeduceCapability('')
  assert.equal(resolved.ok, true)
  for (const name of ['buildFactGraph', 'detectCausalCycles', 'auditHypothesisBalance', 'auditInevitableRoots', 'validateFactGraph']) {
    assert.equal(typeof resolved.capability[name], 'function', name)
  }
})

test('OS-263 生产链路端到端：deduceTurn(揭示) 与 deduceSettle(frontId) 经 pending 采纳落盘，零投影字段污染', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'openstory-os263-e2e-'))
  const localAppData = join(workDir, 'localappdata')
  const libRoot = join(workDir, 'lib')
  const prevLocalAppData = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = localAppData

  let server = null
  try {
    await mkdir(join(libRoot, '.openstory', 'deduce'), { recursive: true })
    await mkdir(join(libRoot, '故事源'), { recursive: true })
    await mkdir(join(libRoot, '扮演', 'b1'), { recursive: true })
    await mkdir(join(localAppData, 'OpenStory'), { recursive: true })
    await writeFile(join(libRoot, '.openstory', 'project.json'), JSON.stringify({
      schemaVersion: 4, spec: 'openstory-project@4', title: '测试库', carriers: ['openstory.carrier.novel']
    }))
    await writeFile(join(localAppData, 'OpenStory', 'libraries.json'), JSON.stringify({
      schemaVersion: 1, libraries: [{ path: libRoot, name: '测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
    }))

    // 准备两条 open hypothesis（h1 走 deduceTurn 揭示收束，h2 走 deduceSettle(frontId) 了结前线收束）
    const h1 = basePlotEntry({ name: '伏笔一·毒汤来路', hypothesis: true, open: true, seededAt: 1 })
    const h2 = basePlotEntry({ name: '伏笔二·阿蘅底细', hypothesis: true, open: true, seededAt: 1 })
    const w1 = await writeFactFile({ root: libRoot, bookId: 'b1', entry: h1, operationId: 'seed-h1' })
    assert.equal(w1.ok, true)
    const w2 = await writeFactFile({ root: libRoot, bookId: 'b1', entry: h2, operationId: 'seed-h2', expectedRevision: w1.revision })
    assert.equal(w2.ok, true)

    // 预置引擎状态：含一个带 function:'揭示' 的候选，以及一条由 h2 接出的 front
    const frontH2 = {
      id: 'front-h2', name: '阿蘅底细', status: 'active', fromHypothesis: h2.id,
      clocks: { impending: { value: 1, max: 3, filled: false } }, trace: []
    }
    await writeFile(join(libRoot, '.openstory', 'deduce', 'b1.json'), JSON.stringify({
      round: 3,
      worldHash: 'abcdef1234567890',
      runId: 'run-e2e',
      pov: '贵妃',
      fronts: [frontH2],
      log: [],
      lastCandidates: [
        { id: 'c-reveal', source: '戏剧', text: '查出安神汤方出自中宫', function: '揭示', reveals: [h1.id], refs: ['安神汤'], proposed: true }
      ],
      lastTurn: {
        sceneCard: { who: ['贵妃'], where: '燕喜堂', tension: '平缓', hook: '伏笔' },
        candidates: [{ id: 'c-reveal', source: '戏剧', text: '查出安神汤方出自中宫', function: '揭示', reveals: [h1.id], refs: ['安神汤'], proposed: true }]
      }
    }))

    const started = await startDaemon({ port: 0 })
    server = started.server
    const base = `http://127.0.0.1:${started.port}`
    const post = async (path, body) => {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      return { status: res.status, json: await res.json() }
    }

    // 链路 1：POST /api/deduce/turn 选中揭示候选 → pending 带 resolvedHypotheses → 采纳落盘
    const turnRes = await post('/api/deduce/turn', { root: libRoot, bookId: 'b1', choiceId: 'c-reveal' })
    assert.equal(turnRes.status, 200, JSON.stringify(turnRes.json))
    const pendingCard1 = turnRes.json.session.pending.find((p) => Array.isArray(p.resolvedHypotheses) && p.resolvedHypotheses.length === 1)
    assert.ok(pendingCard1, 'deduceTurn 产出的 pending 卡必须携带 resolvedHypotheses')

    const adopt1 = await post('/api/deduce/pending', { root: libRoot, bookId: 'b1', pendingId: pendingCard1.id, action: 'write' })
    assert.equal(adopt1.status, 200, JSON.stringify(adopt1.json))
    assert.equal(adopt1.json.ok, true)

    // 读回故事源真源校验 h1 已收束且无读侧投影字段污染
    const factDoc1 = JSON.parse(await readFile(join(libRoot, '故事源', 'b1.json'), 'utf8'))
    const savedH1 = factDoc1.entries.find((e) => e.id === h1.id)
    assert.equal(savedH1.open, false)
    assert.equal(savedH1.resolvedAt, 3)
    for (const forbidden of ['bookId', 'bookName', 'sourceFile', 'revision']) {
      assert.equal(Object.prototype.hasOwnProperty.call(savedH1, forbidden), false, `落盘条目不应含投影字段 ${forbidden}`)
    }
    assert.equal(adopt1.json.revision, factDoc1.revision, '响应 revision 必须等于最终文件 revision')

    // 校验 .operations.jsonl 与 recordChange 日志
    const opsLog = await readFile(join(libRoot, '故事源', '.operations.jsonl'), 'utf8')
    assert.match(opsLog, new RegExp(`deduce-backfill-${pendingCard1.id}-hyp-0`))
    const logDir = join(libRoot, '.openstory', 'log', '故事源')
    const logFiles = await readdir(logDir)
    assert.ok(logFiles.length >= 1)
    const logText = await readFile(join(logDir, logFiles[0]), 'utf8')
    assert.match(logText, new RegExp(`"revision":${factDoc1.revision}`))

    // 链路 2：POST /api/deduce/settle 带 frontId 了结由 h2 接出的前线 → 不即时写库、进 pending → 采纳落盘
    const settleRes = await post('/api/deduce/settle', { root: libRoot, bookId: 'b1', action: 'resolve', frontId: 'front-h2', note: '已查明底细' })
    assert.equal(settleRes.status, 200, JSON.stringify(settleRes.json))
    assert.equal(settleRes.json.result.ok, true)
    assert.equal(settleRes.json.result.resolvedHypothesis.id, h2.id)

    // 结算不自动写库：此时磁盘上 h2 仍为 open:true
    const factBeforeAdopt2 = JSON.parse(await readFile(join(libRoot, '故事源', 'b1.json'), 'utf8'))
    assert.equal(factBeforeAdopt2.entries.find((e) => e.id === h2.id).open, true)

    // 读取会话 pending，应有 h2 收束卡
    const sessionRes = await fetch(`${base}/api/deduce/session?root=${encodeURIComponent(libRoot)}&bookId=b1`).then((r) => r.json())
    const pendingCard2 = sessionRes.session.pending.find((p) => Array.isArray(p.resolvedHypotheses) && p.resolvedHypotheses.some((h) => h.id === h2.id))
    assert.ok(pendingCard2, 'deduceSettle(resolve) 必须在 session.pending 中加入收束卡')

    const adopt2 = await post('/api/deduce/pending', { root: libRoot, bookId: 'b1', pendingId: pendingCard2.id, action: 'write' })
    assert.equal(adopt2.status, 200, JSON.stringify(adopt2.json))
    const factDoc2 = JSON.parse(await readFile(join(libRoot, '故事源', 'b1.json'), 'utf8'))
    const savedH2 = factDoc2.entries.find((e) => e.id === h2.id)
    assert.equal(savedH2.open, false)
    assert.equal(savedH2.resolvedAt, 3)
    for (const forbidden of ['bookId', 'bookName', 'sourceFile', 'revision']) {
      assert.equal(Object.prototype.hasOwnProperty.call(savedH2, forbidden), false, `落盘条目不应含投影字段 ${forbidden}`)
    }
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (prevLocalAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = prevLocalAppData
    await rm(workDir, { recursive: true, force: true })
  }
})

test('OS-263 返工回归：A) 部分失败后同书并发推进再重试成功；B) sourceFile!==bookId 路由写回原文件不建幽灵文件；C) 顶层 reveals 建边', async () => {
  // C) 无 events[] 的顶层 plot 条目带 function:'铺垫'/'揭示' 与 reveals 建边并通过种收对账
  const hypTop = basePlotEntry({ name: '顶层伏笔', hypothesis: true, open: true, seededAt: 1 })
  const topForeshadow = basePlotEntry({ name: '顶层铺垫', function: '铺垫', reveals: [hypTop.id] })
  const topReveal = basePlotEntry({ name: '顶层揭示', function: '揭示', reveals: hypTop.id })
  const topGraph = buildFactGraph({ entries: [hypTop, topForeshadow, topReveal] })
  assert.equal(topGraph.stats.edgesByKind.reveals, 2)
  assert.equal(auditHypothesisBalance(topGraph).ok, true)

  // A + B) 真实临时 daemon 端到端
  const workDir = await mkdtemp(join(tmpdir(), 'openstory-os263-retry-'))
  const localAppData = join(workDir, 'localappdata')
  const libRoot = join(workDir, 'lib')
  const prevLocalAppData = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = localAppData

  let server = null
  try {
    await mkdir(join(libRoot, '.openstory', 'deduce'), { recursive: true })
    await mkdir(join(libRoot, '故事源'), { recursive: true })
    await mkdir(join(libRoot, '扮演', 'my-book'), { recursive: true })
    await mkdir(join(localAppData, 'OpenStory'), { recursive: true })
    await writeFile(join(libRoot, '.openstory', 'project.json'), JSON.stringify({
      schemaVersion: 4, spec: 'openstory-project@4', title: '重试测试库', carriers: ['openstory.carrier.novel']
    }))
    await writeFile(join(localAppData, 'OpenStory', 'libraries.json'), JSON.stringify({
      schemaVersion: 1, libraries: [{ path: libRoot, name: '重试测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
    }))

    // B 场景：文件名是 my-book.json，但顶层 book.id 是 hash8（abcdef12），与文件名不同
    const hypB = basePlotEntry({
      name: '伏笔B·不同bookId',
      hypothesis: true,
      open: true,
      seededAt: 1,
      provenance: { mode: 'author', book: '测试书', book_id: 'abcdef12', chapters: [1], scenes: [], extractor: 'deduce/r1@1' }
    })
    const initWrite = await writeFactFile({ root: libRoot, bookId: 'my-book', entry: hypB, operationId: 'seed-my-book' })
    assert.equal(initWrite.ok, true)

    // 构造 pending 卡：包含合法主条目 + 一条故意非法（触发部分失败）的 hypothesis，稍后修好再并发推进同书 revision 后重试
    const mainEntry = basePlotEntry({ name: '拍事件·重试主条目' })
    const resolvedHypB = resolveHypothesisEntry(hypB, 4)
    const badHyp = { ...resolvedHypB, id: 'not-valid-hex' } // 第一次必触发 VALIDATION_FAILED
    const pendingId = 'pd-retry-1'

    await writeFile(join(libRoot, '扮演', 'my-book', 'session.json'), JSON.stringify({
      schema: 'openstory.deduce-session/v1',
      bookId: 'my-book',
      sessionId: 'main',
      title: '主线',
      branchId: 'main',
      cursor: 0,
      nodes: [],
      buffer: { chapterNo: 1, nodes: [], words: 0 },
      archived: [],
      pending: [{
        id: pendingId,
        nodeId: '',
        round: 4,
        decidedBy: 'author',
        entry: mainEntry,
        resolvedHypotheses: [{ ...badHyp, bookId: 'abcdef12', sourceFile: 'my-book.json' }],
        addedAt: new Date().toISOString()
      }]
    }))

    const started = await startDaemon({ port: 0 })
    server = started.server
    const base = `http://127.0.0.1:${started.port}`
    const post = async (path, body) => {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      return { status: res.status, json: await res.json() }
    }

    // 第一次采纳：主条目落盘成功，badHyp 校验失败 → pending 不出队，错误消息含真实原因且 details.writtenEntries 记录已落盘主条目
    const firstTry = await post('/api/deduce/pending', { root: libRoot, bookId: 'my-book', pendingId, action: 'write' })
    assert.notEqual(firstTry.status, 200)
    assert.equal(firstTry.json.ok, false)
    assert.ok(Array.isArray(firstTry.json.error?.details?.writtenEntries))
    assert.equal(firstTry.json.error.details.writtenEntries.length, 1)

    // 同书并发插入一条无关条目，推进 my-book.json 的 revision
    const concurrentEntry = basePlotEntry({ name: '并发插入条目' })
    const concWrite = await writeFactFile({ root: libRoot, bookId: 'my-book', entry: concurrentEntry, operationId: 'concurrent-op' })
    assert.equal(concWrite.ok, true)

    // 修复 pending 卡里的 hypothesis（模拟重试条件就绪），带上 sourceFile:'my-book.json' 与不匹配的 bookId:'abcdef12'
    const sessPath = join(libRoot, '扮演', 'my-book', 'session.json')
    const sessDoc = JSON.parse(await readFile(sessPath, 'utf8'))
    assert.equal(sessDoc.pending.length, 1, '部分失败后 pending 必须留在队列里')
    sessDoc.pending[0].resolvedHypotheses = [{ ...resolvedHypB, bookId: 'abcdef12', sourceFile: 'my-book.json', bookName: '测试书', revision: 1 }]
    await writeFile(sessPath, JSON.stringify(sessDoc))

    // 第二次重试同一 pendingId：主条目命中 duplicate，不应覆盖 currentRevision，hypB 应顺利落盘到 my-book.json
    const secondTry = await post('/api/deduce/pending', { root: libRoot, bookId: 'my-book', pendingId, action: 'write' })
    assert.equal(secondTry.status, 200, JSON.stringify(secondTry.json))
    assert.equal(secondTry.json.ok, true)

    // 验证写回了 my-book.json 且没有新建幽灵文件 abcdef12.json
    const factFiles = (await readdir(join(libRoot, '故事源'))).filter((f) => f.endsWith('.json'))
    assert.deepEqual(factFiles, ['my-book.json'], '不应新建幽灵文件 abcdef12.json')
    const finalDoc = JSON.parse(await readFile(join(libRoot, '故事源', 'my-book.json'), 'utf8'))
    const savedHypB = finalDoc.entries.find((e) => e.id === hypB.id)
    assert.equal(savedHypB.open, false)
    assert.equal(savedHypB.resolvedAt, 4)
    assert.equal(secondTry.json.revision, finalDoc.revision)
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (prevLocalAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = prevLocalAppData
    await rm(workDir, { recursive: true, force: true })
  }
})
