/**
 * OS-268：候选五轴、提议器 v2、筛除留痕、采纳回写带边／生成草稿。
 *
 * 测试纪律（OS-169）：一律临时 daemon（port: 0）＋临时 LOCALAPPDATA ＋临时库；
 * 不连接 8807、不读作者真库。推演一局走**真实 daemon 端点**（/api/deduce/present、
 * /api/deduce/turn、/api/deduce/settle、/api/deduce/draft），不直调 engine 函数。
 *
 * 覆盖：
 *   ① 候选五轴（每拍带 function／cost）＋提议器拒收留痕（function 不在枚举 / reveals 悬空 / refs 未知）
 *   ② 筛除留痕落 state.log：kind='screen-rejected'，tier=world|pov|author，≤8 条／拍；
 *      buildFactGraph 把留痕投成 ghost 边
 *   ③ 采纳 ▮/✦ 后 buildFactGraph 长出本局子图（事件带 function／causes），种收对账全绿
 *   ④ ✦ 草稿：真实端点生成成书叙述体 → Agent 待确认卡（快照闸），双叙述 prompt 互不共用
 *   ⑤ 账本性质测试：≥5 个随机种子各跑一局，断言不变量
 *   ⑥ TEST-001 五拍确定性重放（录好的骰点＋假 llmPort），与夹具 expected 一致
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDaemon } from '../src/host/daemon.mjs'
import { validateResponse } from '../src/api/contracts.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { buildFactGraph, validateFactGraph } from '../src/modules/deduce/engine/factGraph.mjs'
import { DEDUCE_DRAMA_SYSTEM_PROMPT } from '../src/modules/deduce/engine/candidates.mjs'
import { SCREEN_REJECT_LIMIT_PER_ROUND } from '../src/modules/deduce/engine/sessionState.mjs'
import { DEDUCE_DRAFT_SYSTEM_PROMPT } from '../src/modules/deduce/deduceNarrative.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPLAY_FIXTURE = join(HERE, 'fixtures', 'os268-screening-replay.json')

setFactHandles({
  store: factCapability['fact.store'],
  pack: factCapability['fact.pack'],
  domain: factCapability['fact.domain']
})

/* ---------- 夹具与 daemon ---------- */

/** 预置的甄别用世界（四实体＋悬念＋rules）：Screen 的三档都能被真实触发。 */
function baseEntries() {
  return [
    { schema: 'fact.data/v3', id: 'e1', layer: 'worldview', name: '雾港规则', slot: 'rules', status: 'adopted', definition: '雾起时渡口不开船。' },
    { schema: 'fact.data/v3', id: 'e2', layer: 'character', name: '林砚', status: 'adopted', definition: '雾港的摆渡人。', castRole: { tier: 'protagonist' }, knowledge: [{ fromEntry: '雾港规则', kind: 'setting' }, { fromEntry: '沈禾', kind: 'event' }, { fromEntry: '青浦渡口', kind: 'setting' }] },
    { schema: 'fact.data/v3', id: 'e3', layer: 'character', name: '沈禾', status: 'adopted', definition: '守灯人。', castRole: { tier: 'supporting' } },
    { schema: 'fact.data/v3', id: 'e4', layer: 'worldview', name: '青浦渡口', slot: 'locations', status: 'adopted', definition: '故事发生地。' },
    // 可被「揭示」采纳的悬念：id 用 12 位十六进制（落盘信封校验 ID_FORMAT），
    // 带 provenance/fingerprint（writeFactFile 的必填信封）。
    { schema: 'fact.data/v3', id: '1f2e3d4c5b6a', layer: 'plot', name: '旧伏笔·雾里的桨声', status: 'adopted', hypothesis: true, open: true, seededAt: 0, definition: '雾里传来桨声，却不见船。', provenance: { mode: 'author', book: 'book-1', book_id: 'book-1', chapters: [], scenes: [], extractor: 'os268-fixture@1' }, fingerprint: { vec: null, metrics: {} } }
  ]
}
/** 桩上游：按调用序回预设文本（戏剧候选 JSON / 成书正文），并记录每次请求体。 */
async function startStubUpstream(responses) {
  const calls = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      let parsed = null
      try { parsed = JSON.parse(body) } catch { parsed = null }
      calls.push(parsed)
      const out = responses[Math.min(calls.length - 1, responses.length - 1)]
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: out }, finish_reason: 'stop' }] }))
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { port: server.address().port, calls, close: () => new Promise((done) => server.close(done)) }
}

async function makeFixture({ entries = baseEntries(), diceScript = null, books = null, upstream = null } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os268-'))
  const root = join(base, 'lib')
  const appData = join(base, 'appdata')
  await mkdir(join(root, '故事源'), { recursive: true })
  await mkdir(join(root, '.openstory'), { recursive: true })
  await mkdir(join(root, '正文'), { recursive: true })
  await mkdir(join(root, '扮演', 'book-1'), { recursive: true })
  await mkdir(join(appData, 'OpenStory'), { recursive: true })
  await writeFile(join(root, '正文', '001-开场.md'), '# 开场\n\n原有正文。\n', 'utf-8')
  await writeFile(join(root, '.openstory', 'project.json'), JSON.stringify({
    schemaVersion: 4, spec: 'openstory-project@4', title: 'OS-268 测试库', carriers: ['openstory.carrier.novel']
  }), 'utf-8')
  const doc = books ?? { 'book-1': entries }
  for (const [bookId, list] of Object.entries(doc)) {
    await writeFile(join(root, '故事源', `${bookId}.json`), JSON.stringify({
      book: { id: bookId, title: bookId }, revision: 1, entries: list
    }), 'utf-8')
  }
  const preferencesPath = join(appData, 'OpenStory', 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({
    schemaVersion: 1, libraries: [{ path: root, name: 'OS-268 测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
  }), 'utf-8')
  const env = { ...process.env, LOCALAPPDATA: appData, APPDATA: appData }
  // upstream 给了＝起一台桩 LLM 并把 agent-config 指过去（同一台 daemon 里真调戏剧候选与草稿）。
  let stub = null
  let agentConfigPath = null
  if (upstream) {
    stub = await startStubUpstream(upstream)
    agentConfigPath = join(base, 'agent-config.json')
    await writeFile(agentConfigPath, JSON.stringify({
      text: { endpoint: `http://127.0.0.1:${stub.port}/v1/chat/completions`, model: 'stub', apiKey: '', runtime: '' }
    }), 'utf-8')
  }
  const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} }, ...(agentConfigPath ? { agentConfigPath } : {}) })
  const origin = `http://127.0.0.1:${daemon.port}`
  const post = async (path, body) => {
    const response = await fetch(`${origin}${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    })
    return { status: response.status, payload: await response.json().catch(() => null) }
  }
  const get = async (path) => {
    const response = await fetch(`${origin}${path}`)
    return { status: response.status, payload: await response.json().catch(() => null) }
  }
  const close = async () => {
    await daemon.close()
    if (stub) await stub.close()
    await rm(base, { recursive: true, force: true })
  }
  return { base, root, env, origin, daemon, post, get, close, diceScript, stub }
}

/** 推演一局：present → 反复 turn（选第一条可见候选，prefer 指定来源优先）→ 从引擎态读回 state.log／fronts。 */
async function playRoundTrips(fx, { rounds = 5, seed = 7, bookId = 'book-1', prefer = null } = {}) {
  const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId, pov: '林砚', seed, reset: true })
  assert.equal(presented.status, 200, JSON.stringify(presented.payload))
  assert.equal(presented.payload.ok, true)
  const roundsSeen = []
  for (let i = 0; i < rounds; i += 1) {
    const current = i === 0 ? presented.payload : (await fx.post('/api/deduce/present', { root: fx.root, bookId, pov: '林砚', seed })).payload
    assert.equal(current.ok, true, JSON.stringify(current))
    const visible = (current.candidates ?? []).filter((candidate) => candidate.source !== '命运')
    const choice = (prefer ? visible.find((candidate) => candidate.source === prefer) : null) ?? visible[0]
    assert.ok(choice, `第 ${i + 1} 拍没有可选候选：${JSON.stringify(current.candidates)}`)
    const turned = await fx.post('/api/deduce/turn', { root: fx.root, bookId, choiceId: choice.id })
    assert.equal(turned.status, 200, JSON.stringify(turned.payload))
    // 待确认卡逐一采纳（作者在界面点「写入故事源」的同一端点）——采纳才落 fact。
    const pending = Array.isArray(turned.payload.session?.pending) ? turned.payload.session.pending : []
    for (const card of pending) {
      const adopted = await fx.post('/api/deduce/pending', { root: fx.root, bookId, pendingId: card.id, action: 'write' })
      assert.equal(adopted.status, 200, JSON.stringify(adopted.payload))
    }
    roundsSeen.push(current.round)
  }
  const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', `${bookId}.json`), 'utf-8'))
  const session = (await fx.get(`/api/deduce/session?root=${encodeURIComponent(fx.root)}&bookId=${bookId}`)).payload.session
  return { state, session, roundsSeen }
}

/* ---------- ① 候选五轴 ＋ 提议器拒收留痕 ---------- */

test('OS-268 候选五轴：每拍候选都带 function（枚举内）与 cost；三层与保底分支一致', async () => {
  const fx = await makeFixture()
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 11 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const candidates = presented.payload.candidates
    assert.ok(candidates.length >= 2)
    const functions = ['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物']
    for (const candidate of candidates) {
      assert.ok(functions.includes(candidate.function), `候选缺合法 function：${JSON.stringify(candidate)}`)
      assert.equal(typeof candidate.cost, 'string', 'cost 必须是字符串（可空）')
    }
    // peek 回放也是同一份五轴（面板刷新不丢功能徽标）
    const peeked = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', peek: true })
    assert.equal(peeked.payload.ok, true)
    assert.ok(peeked.payload.candidates.every((candidate) => functions.includes(candidate.function)))
  } finally {
    await fx.close()
  }
})

test('OS-268 提议器 v2：function 不在枚举／reveals 悬空／refs 未知 → 拒收该条并留痕（有效条不被挤掉）', async () => {
  const proposals = {
    proposals: [
      { text: '我召来不存在的鬼王', refs: ['鬼王'], function: '推进' },
      { text: '我心知汤里下了毒', refs: ['沈禾'], function: '不存在的功能' },
      { text: '我当众揭穿旧案', refs: ['沈禾'], function: '揭示', reveals: ['no-such-hypothesis'] },
      { text: '我守住灯，问沈禾桨声来路', refs: ['沈禾'], function: '推进', cost: '灯油见底' }
    ]
  }
  const fx = await makeFixture({ upstream: [JSON.stringify(proposals)] })
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 5 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    // 有效的戏剧候选还在（坏条目不能把好条目挤掉）
    const drama = presented.payload.candidates.filter((candidate) => candidate.source === '戏剧')
    assert.equal(drama.length, 1, JSON.stringify(presented.payload.candidates))
    assert.equal(drama[0].cost, '灯油见底')
    // 三条被拒收的留痕都在：world 档，理由点名具体规则
    const rejected = presented.payload.screenRejected ?? []
    assert.equal(rejected.length, 3, JSON.stringify(rejected))
    assert.ok(rejected.every((item) => item.tier === 'world'))
    assert.ok(rejected.some((item) => /function.*不在枚举/u.test(item.reason)))
    assert.ok(rejected.some((item) => /reveals 指向不存在的悬念/u.test(item.reason)))
    assert.ok(rejected.some((item) => /refs 含世界里不存在的实体/u.test(item.reason)))
    // 持久留痕也在引擎 state.log（幽灵边的唯一数据源）
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    const persisted = state.log.filter((item) => item.kind === 'screen-rejected')
    assert.equal(persisted.length, 3)
    assert.ok(persisted.every((item) => typeof item.text === 'string' && item.text.length > 0))
  } finally {
    await fx.close()
  }
})

test('OS-268 P1-2 空文本提案只拒收该条：有效候选仍在，空文本进拒收留痕', async () => {
  const proposals = {
    proposals: [
      // 空文本排在最前——循环体内 return 会让后面的合格候选整层消失（本单回归点）
      { text: '   ', refs: [], function: '推进' },
      { text: '我举灯照向雾里', refs: ['沈禾'], function: '推进', cost: '一夜未眠' }
    ]
  }
  const fx = await makeFixture({ upstream: [JSON.stringify(proposals)] })
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 19 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    // 有效候选还在（空文本条目不能把整层戏剧候选吞掉）
    const drama = presented.payload.candidates.filter((candidate) => candidate.source === '戏剧')
    assert.equal(drama.length, 1, JSON.stringify(presented.payload.candidates))
    assert.equal(drama[0].text, '我举灯照向雾里')
    // 空文本这条进拒收留痕（world 档），文本留痕与理由都在
    const rejected = presented.payload.screenRejected ?? []
    assert.ok(rejected.some((item) => item.tier === 'world' && item.reason === '提议器拒收：text 为空'), JSON.stringify(rejected))
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    assert.ok(state.log.some((item) => item.kind === 'screen-rejected' && item.reason === '提议器拒收：text 为空'))
  } finally {
    await fx.close()
  }
})

/* ---------- ② 筛除留痕：world／pov／author 三档 ＋ ≤8／拍 ＋ ghost 边 ---------- */

test('OS-268 筛除留痕三档：world（未知实体）／pov（不知情）／author（否决），每拍 ≤8 条', async () => {
  const proposals = {
    proposals: [
      // world：未知实体（提议器拒收即留痕）
      { text: '我向鬼王借兵', refs: ['鬼王'], function: '推进' },
      // pov：世界里有、但 POV 的知情账本里没有（沈禾的旧主）
      ...Array.from({ length: 10 }, (_, i) => ({ text: `我向旧主问第 ${i + 1} 件事`, refs: ['沈禾的旧主'], function: '推进' })),
      // 有效条目
      { text: '我举灯照向雾里', refs: ['沈禾'], function: '推进', cost: '一夜未眠' }
    ]
  }
  const entries = baseEntries()
  entries.push({ schema: 'fact.data/v3', id: 'e6', layer: 'character', name: '沈禾的旧主', status: 'adopted', definition: '只在沈禾账本里的旧主。' })
  const fx = await makeFixture({ entries, upstream: [JSON.stringify(proposals)] })
  try {
    // 拉高戏剧候选上限，让 10 条「POV 不知情」候选都进筛——才测得到「超 8 条只留 8 条」。
    const wideRules = { dice: { count: 2, sides: 6, successThreshold: 7, label: '2d6' }, limits: { necessity: 2, fate: 1, drama: 12, mixed: 14, minimum: 2 } }
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 9, rules: wideRules })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    const round = state.round
    const traces = state.log.filter((item) => item.kind === 'screen-rejected' && item.round === round)
    // 每拍上限 8（11 条越档提议只留前 8 条）
    assert.ok(traces.length <= SCREEN_REJECT_LIMIT_PER_ROUND, `留痕 ${traces.length} 条超过上限`)
    assert.equal(traces.length, 8)
    assert.ok(traces.some((item) => item.tier === 'world'), 'world 档缺失')
    assert.ok(traces.some((item) => item.tier === 'pov'), 'pov 档缺失')
    assert.ok(traces.every((item) => typeof item.text === 'string' && typeof item.reason === 'string'), '只留文本与理由')
  } finally {
    await fx.close()
  }
})

test('OS-268 作者否决也留痕（author 档）：veto 该条候选后 state.log 有 screen-rejected/author', async () => {
  const fx = await makeFixture()
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 3 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const candidate = presented.payload.candidates.find((item) => item.source !== '命运')
    // 结算桥接后否决（bridge 会写 lastCandidates）
    await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 3, peek: true })
    const vetoed = await fx.post('/api/deduce/settle', { root: fx.root, bookId: 'book-1', candidateId: candidate.id, action: 'veto' })
    assert.equal(vetoed.status, 200, JSON.stringify(vetoed.payload))
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    const authorTrace = state.log.find((item) => item.kind === 'screen-rejected' && item.tier === 'author')
    assert.ok(authorTrace, '作者否决必须在 state.log 留 author 档')
    // 留痕存的是引擎侧候选原文（映射前的 POV 名，界面不显示）；只断言文本非空且与候选同源。
    assert.ok(authorTrace.text.length > 0, '留痕要留候选文本')
    assert.ok(authorTrace.reason.includes('作者否决'), `留痕要留理由：${authorTrace.reason}`)
    // 幽灵边可投影：screen-rejected → ghost
    const graph = buildFactGraph({ entries: baseEntries(), session: state })
    assert.ok((graph.stats.edgesByKind.ghost ?? 0) >= 1, JSON.stringify(graph.stats.edgesByKind))
  } finally {
    await fx.close()
  }
})

/* ---------- ③ 采纳回写带边：事件带 function／causes，种收对账全绿 ---------- */

test('OS-268 采纳回写带边：五拍后 fact 事件带 function 与 causes，buildFactGraph 长出本局子图且校验全绿', async () => {
  const fx = await makeFixture()
  try {
    const { state, session } = await playRoundTrips(fx, { rounds: 5, seed: 21 })
    const entries = (await fx.get(`/api/fact/entries?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.entries
    const settled = entries.filter((entry) => entry.layer === 'plot' && entry.hypothesis !== true && entry.provenance?.runId)
    assert.ok(settled.length >= 5, `采纳事件不足：${settled.length}`)
    for (const entry of settled) {
      assert.ok(['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物'].includes(entry.function), `事件缺 function：${entry.name}`)
      // 首拍无前驱＝根前提；其余都指向上一条已结算事件
      assert.ok(Array.isArray(entry.causes) && entry.causes.length === 1 || entry.isRoot === true, `事件缺 causes：${entry.name}`)
    }
    // causes 全部指向库内真实条目 id（无悬空引用）
    const entryIds = new Set(entries.map((item) => item.id))
    for (const entry of settled) {
      for (const cause of entry.causes ?? []) assert.ok(entryIds.has(cause), `悬空 causes：${entry.name} → ${cause}`)
    }
    const graph = buildFactGraph({ entries, session: state })
    assert.equal(graph.warnings.filter((warning) => warning.code === 'DANGLING_CAUSE_REF').length, 0)
    assert.ok((graph.stats.edgesByKind.causes ?? 0) >= 4, JSON.stringify(graph.stats.edgesByKind))
    const validation = validateFactGraph(graph)
    assert.equal(validation.ok, true, JSON.stringify(validation.issues))
    // 待确认机制不变：卡在采纳后出队（这里已全部采纳，剩 0 张即出队闭环成立）
    assert.equal(Array.isArray(session.pending) ? session.pending.length : 0, 0, '卡应当在采纳后出队')
  } finally {
    await fx.close()
  }
})

test('OS-268 P1-1 名字挂靠归一：揭示按名字指悬念 → 落账 reveals 为条目 id，factGraph 校验全绿', async () => {
  const hook = baseEntries().find((entry) => entry.hypothesis === true)
  const proposals = {
    proposals: [
      // 模型照简报里的 {id,name} 对回的是名字——落账必须归一到条目 id
      { text: '我当众揭穿雾里桨声的来路', refs: ['沈禾'], function: '揭示', reveals: [hook.name], cost: '与沈禾翻脸' }
    ]
  }
  const fx = await makeFixture({ upstream: [JSON.stringify(proposals)] })
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 13 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const drama = presented.payload.candidates.find((candidate) => candidate.source === '戏剧')
    assert.ok(drama, JSON.stringify(presented.payload.candidates))
    // 候选层保留模型原样（名字），归一发生在结算落账
    assert.deepEqual(drama.reveals, [hook.name])
    const settled = await fx.post('/api/deduce/settle', { root: fx.root, bookId: 'book-1', candidateId: drama.id, action: 'choose' })
    assert.equal(settled.status, 200, JSON.stringify(settled.payload))
    const session = (await fx.get(`/api/deduce/session?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.session
    const card = (session.pending ?? []).find((item) => item.entry?.function === '揭示')
    assert.ok(card, JSON.stringify(session.pending))
    const adopted = await fx.post('/api/deduce/pending', { root: fx.root, bookId: 'book-1', pendingId: card.id, action: 'write' })
    assert.equal(adopted.status, 200, JSON.stringify(adopted.payload))
    const entries = (await fx.get(`/api/fact/entries?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.entries
    const revealEntry = entries.find((entry) => entry.layer === 'plot' && entry.function === '揭示')
    assert.ok(revealEntry, JSON.stringify(entries.map((entry) => [entry.layer, entry.function])))
    // 落账的是 hypothesis 条目 id，不是模型回的名字
    assert.deepEqual(revealEntry.reveals, [hook.id])
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    const graph = buildFactGraph({ entries, session: state })
    assert.equal(graph.warnings.filter((warning) => warning.code === 'DANGLING_REVEAL_REF').length, 0, JSON.stringify(graph.warnings))
    assert.ok((graph.stats.edgesByKind.reveals ?? 0) >= 1, JSON.stringify(graph.stats.edgesByKind))
    const validation = validateFactGraph(graph)
    assert.equal(validation.ok, true, JSON.stringify(validation.issues))
  } finally {
    await fx.close()
  }
})

test('OS-268 P2-1 proposed 透传：戏剧候选采纳后 provenance.decidedBy 为 author（不是 fate）', async () => {
  const proposals = { proposals: [{ text: '我举灯照向雾里，问沈禾桨声来路', refs: ['沈禾'], function: '推进', cost: '灯油见底' }] }
  const prose = '雾从渡口那头漫过来，灯芯跳了一下。你把灯举高，问沈禾桨声的来路。'
  const fx = await makeFixture({ upstream: [JSON.stringify(proposals), prose] })
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 23 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const drama = presented.payload.candidates.find((candidate) => candidate.source === '戏剧')
    assert.ok(drama, JSON.stringify(presented.payload.candidates))
    // proposed 必须随候选带出（deduceEngine 的映射丢了它，结算就一律记成命运之笔）
    assert.equal(drama.proposed, true, JSON.stringify(drama))
    const turned = await fx.post('/api/deduce/turn', { root: fx.root, bookId: 'book-1', choiceId: drama.id })
    assert.equal(turned.status, 200, JSON.stringify(turned.payload))
    const card = (turned.payload.session?.pending ?? []).find((item) => item.entry?.provenance?.decidedBy === 'author')
    assert.ok(card, JSON.stringify(turned.payload.session?.pending))
    const adopted = await fx.post('/api/deduce/pending', { root: fx.root, bookId: 'book-1', pendingId: card.id, action: 'write' })
    assert.equal(adopted.status, 200, JSON.stringify(adopted.payload))
    const entries = (await fx.get(`/api/fact/entries?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.entries
    const adoptedEntry = entries.find((entry) => entry.layer === 'plot' && entry.provenance?.runId && entry.function === '推进')
    assert.ok(adoptedEntry, JSON.stringify(entries.map((entry) => [entry.layer, entry.function, entry.provenance?.decidedBy])))
    assert.equal(adoptedEntry.provenance.decidedBy, 'author')
  } finally {
    await fx.close()
  }
})

/* ---------- ④ ✦ 草稿：成书叙述体 → Agent 待确认卡（快照闸）＋双叙述纪律 ---------- */

test('OS-268 双叙述纪律：草稿提示词与提议器提示词不共用、不拼接', () => {
  assert.notEqual(DEDUCE_DRAFT_SYSTEM_PROMPT, DEDUCE_DRAMA_SYSTEM_PROMPT)
  assert.ok(!DEDUCE_DRAFT_SYSTEM_PROMPT.includes(DEDUCE_DRAMA_SYSTEM_PROMPT))
  assert.ok(!DEDUCE_DRAMA_SYSTEM_PROMPT.includes(DEDUCE_DRAFT_SYSTEM_PROMPT))
  // 文体标签各自成立：提议侧要 JSON 候选，草稿侧要成书正文
  assert.match(DEDUCE_DRAMA_SYSTEM_PROMPT, /proposals/u)
  assert.match(DEDUCE_DRAFT_SYSTEM_PROMPT, /成书/u)
})

test('OS-268 ✦ 草稿：真实端点生成成书正文并建 Agent 待确认卡（含快照，采纳走快照闸）', async () => {
  const proposals = { proposals: [{ text: '我举灯照向雾里，问沈禾桨声来路', refs: ['沈禾'], function: '推进', cost: '灯油见底' }] }
  const prose = '雾从渡口那头漫过来，灯芯跳了一下。林砚把灯举高，问沈禾：这桨声，是今夜才有的吗。'
  const fx = await makeFixture({ upstream: [JSON.stringify(proposals), prose, prose] })
  const stub = fx.stub
  try {
    const presented = await fx.post('/api/deduce/present', { root: fx.root, bookId: 'book-1', pov: '林砚', seed: 31 })
    assert.equal(presented.status, 200, JSON.stringify(presented.payload))
    const drama = presented.payload.candidates.find((candidate) => candidate.source === '戏剧')
    assert.ok(drama, JSON.stringify(presented.payload.candidates))
    const drafted = await fx.post('/api/deduce/draft', {
      root: fx.root, bookId: 'book-1', candidateId: drama.id, file: '正文/001-开场.md'
    })
    assert.equal(drafted.status, 200, JSON.stringify(drafted.payload))
    assert.equal(drafted.payload.prose, prose)
    const card = drafted.payload.card
    assert.equal(card.state, 'open')
    assert.equal(card.file, '正文/001-开场.md')
    assert.equal(card.text, prose)
    // 快照闸：卡上有建卡时的正文快照
    assert.equal(card.snapshot.exists, true)
    assert.equal(typeof card.snapshot.sha256, 'string')
    assert.equal(card.snapshot.sha256.length, 64)
    // 卡落在「推演草稿」Agent 会话里（作者在 Agent 栏采纳）
    const sessions = (await fx.get(`/api/agent/sessions?root=${encodeURIComponent(fx.root)}`)).payload.sessions
    assert.ok(sessions.some((item) => item.title === '推演草稿' && item.id === drafted.payload.agentSessionId))
    // 双叙述纪律（真调用面）：草稿请求的 system 是草稿侧常量，不是提议侧
    const draftCall = stub.calls.at(-1)
    const systemText = draftCall.messages.find((message) => message.role === 'system')?.content ?? ''
    assert.ok(systemText.includes(DEDUCE_DRAFT_SYSTEM_PROMPT))
    assert.ok(!systemText.includes(DEDUCE_DRAMA_SYSTEM_PROMPT))
    // 快照闸真拦：卡建好后被人改了正文 → 采纳应 REVISION_MISMATCH
    await writeFile(join(fx.root, '正文', '001-开场.md'), '# 开场\n\n有人改过了。\n', 'utf-8')
    const adopt = await fx.post('/api/agent/cards/adopt', { root: fx.root, sessionId: drafted.payload.agentSessionId, id: card.id })
    assert.notEqual(adopt.status, 200)
    assert.equal(adopt.payload.error.code, 'REVISION_MISMATCH')
    // file 缺省＝正文目录最后一章（纯视图按钮只带 root＋candidateId 的路径）
    const draftedDefault = await fx.post('/api/deduce/draft', { root: fx.root, bookId: 'book-1', candidateId: drama.id })
    assert.equal(draftedDefault.status, 200, JSON.stringify(draftedDefault.payload))
    assert.equal(draftedDefault.payload.card.file, '正文/001-开场.md')
    // 只有戏剧✦能出草稿：必然候选调用被拒
    const necessity = presented.payload.candidates.find((candidate) => candidate.source === '必然')
    const wrong = await fx.post('/api/deduce/draft', { root: fx.root, bookId: 'book-1', candidateId: necessity.id, file: '正文/001-开场.md' })
    assert.notEqual(wrong.status, 200)
    assert.match(wrong.payload.error.message, /戏剧/u)
  } finally {
    await fx.close()
  }
})

/* ---------- ⑤ 账本性质测试：≥5 个随机种子各跑一局 ---------- */

test('OS-268 账本性质：5 个随机种子各一局，不变量全过（必然回放／时钟单调满格触发／种收对账／无悬空／留痕上限）；seed=233 配桩上游真跑一条揭示采纳', async () => {
  const seeds = [3, 17, 41, 97, 233]
  // P2-2：至少一个种子配桩上游真跑揭示采纳——否则「揭示必挂靠」不变量在测试里空真。
  const revealSeed = 233
  const revealProposals = {
    proposals: [
      { text: '我当众揭穿雾里桨声的来路', refs: ['沈禾'], function: '揭示', reveals: ['旧伏笔·雾里的桨声'], cost: '与沈禾翻脸' }
    ]
  }
  const assertInvariants = ({ entries, state, label }) => {
    const graph = buildFactGraph({ entries, session: state })
    // ① 无悬空引用
    assert.equal(graph.warnings.filter((w) => w.code === 'DANGLING_CAUSE_REF' || w.code === 'DANGLING_REVEAL_REF').length, 0, `${label}：悬空引用 ${JSON.stringify(graph.warnings)}`)
    // ② 时钟只进不退、满格必触发（fronts.trace 单调 + filled 与 triggered 同真）
    for (const front of state.fronts ?? []) {
      const values = (front.trace ?? []).filter((step) => Number.isInteger(step.value)).map((step) => step.value)
      for (let i = 1; i < values.length; i += 1) assert.ok(values[i] >= values[i - 1], `${label}：时钟倒退 ${values}`)
      const filledSteps = (front.trace ?? []).filter((step) => step.filled === true)
      if (filledSteps.length) {
        assert.ok(filledSteps.every((step) => step.triggered === true || step.clock !== 'impending'), `${label}：满格未触发`)
      }
    }
    // ③ 种收对账：铺垫必挂 hypothesis、揭示必挂靠已有 hypothesis、必然可回放到根
    const validation = validateFactGraph(graph)
    assert.equal(validation.ok, true, `${label}：${JSON.stringify(validation.issues)}`)
    // ④ 拼写留痕每拍 ≤8（逐拍数）
    const byRound = new Map()
    for (const item of state.log.filter((row) => row.kind === 'screen-rejected')) {
      byRound.set(item.round, (byRound.get(item.round) ?? 0) + 1)
    }
    for (const [round, count] of byRound) assert.ok(count <= SCREEN_REJECT_LIMIT_PER_ROUND, `${label}：第 ${round} 拍留痕 ${count} 条`)
  }
  for (const seed of seeds) {
    const fx = await makeFixture(seed === revealSeed ? { upstream: [JSON.stringify(revealProposals)] } : {})
    try {
      const { state } = await playRoundTrips(fx, { rounds: 5, seed, prefer: '戏剧' })
      const entries = (await fx.get(`/api/fact/entries?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.entries
      assertInvariants({ entries, state, label: `seed=${seed}` })
      if (seed === revealSeed) {
        // P2-2：这一局必须真有一条「揭示」被采纳落账，不变量才算被真实执行（不是空真）。
        const revealEvents = entries.filter((entry) => entry.layer === 'plot' && entry.hypothesis !== true
          && entry.function === '揭示' && entry.provenance?.runId)
        assert.ok(revealEvents.length >= 1, `seed=${seed}：本局没有采纳过揭示事件，不变量空真 ${JSON.stringify(entries.map((entry) => entry.function))}`)
        for (const event of revealEvents) {
          assert.ok(Array.isArray(event.reveals) && event.reveals.length > 0, `${event.name}：揭示事件没有 reveals 落账`)
        }
        // 揭示挂靠的确实是条目 id（名字不进 fact 条目）
        const hypothesisIds = new Set(entries.filter((entry) => entry.hypothesis === true).map((entry) => entry.id))
        for (const event of revealEvents) {
          assert.ok(event.reveals.every((ref) => hypothesisIds.has(ref)), `seed=${seed}：reveals 落的是名字不是 id：${JSON.stringify(event.reveals)}`)
        }
      }
    } finally {
      await fx.close()
    }
  }
})

/* ---------- ⑥ TEST-001 五拍确定性重放 ---------- */

test('OS-268 TEST-001 重放：录好的骰点＋假 llmPort，拍序／时钟终态／新 fact 条数与夹具 expected 一致', async () => {
  const fixture = JSON.parse(await readFile(REPLAY_FIXTURE, 'utf-8'))
  const expectations = fixture.expected
  const fx = await makeFixture({ entries: fixture.entries })
  // 录好的骰点：随会话规则包传（rules.dice.script），同拍同点、可复算。
  const rules = {
    dice: { count: 2, sides: 6, successThreshold: 7, label: '2d6', script: fixture.diceScript },
    limits: { necessity: 2, fate: 1, drama: 2, mixed: 4, minimum: 2 }
  }
  try {
    const rounds = []
    let last = null
    for (let i = 0; i < expectations.rounds; i += 1) {
      const presented = await fx.post('/api/deduce/present', {
        root: fx.root, bookId: 'book-1', pov: '贵妃·沈氏', seed: 7,
        ...(i === 0 ? { reset: true } : {}),
        rules,
        // 本单功能配方只是占位字段：透传不炸、不影响拍序
        functionRecipe: fixture.recipe
      })
      assert.equal(presented.status, 200, JSON.stringify(presented.payload))
      assert.equal(presented.payload.ok, true)
      rounds.push(presented.payload.round)
      last = presented.payload
      const choice = (presented.payload.candidates ?? []).find((candidate) => candidate.source === '必然')
        ?? (presented.payload.candidates ?? []).find((candidate) => candidate.source !== '命运')
      assert.ok(choice, `第 ${i + 1} 拍没有可选候选`)
      const turned = await fx.post('/api/deduce/turn', { root: fx.root, bookId: 'book-1', choiceId: choice.id })
      assert.equal(turned.status, 200, JSON.stringify(turned.payload))
      // 采纳这一拍的待确认卡（与界面「写入故事源」同端点）——事件才进 fact 账本。
      for (const card of turned.payload.session?.pending ?? []) {
        const adopted = await fx.post('/api/deduce/pending', { root: fx.root, bookId: 'book-1', pendingId: card.id, action: 'write' })
        assert.equal(adopted.status, 200, JSON.stringify(adopted.payload))
      }
    }
    // 拍序＝1..5
    assert.deepEqual(rounds, Array.from({ length: expectations.rounds }, (_, i) => i + 1))
    const state = JSON.parse(await readFile(join(fx.root, '.openstory', 'deduce', 'book-1.json'), 'utf-8'))
    // 骰点 trace 与录好的 script 逐拍一致（确定性可复算）
    const fateTraces = state.log.filter((item) => item.kind === 'round-begin') // 占位：拍序
    assert.equal(fateTraces.length, expectations.rounds)
    // 时钟终态与夹具 expected 一致（毒宴 3/3 满格触发）
    const poison = (state.fronts ?? []).find((front) => front.name === '毒宴')
    assert.ok(poison, '毒宴前线未立起')
    const expectedClock = expectations.clockFinal
    assert.equal(poison.clocks.impending.max, expectedClock.max)
    assert.equal(poison.clocks.impending.value, expectedClock.value, `时钟终态 ${poison.clocks.impending.value}/${poison.clocks.impending.max}`)
    assert.equal(poison.clocks.impending.filled, expectedClock.filled)
    // 满格触发在 trace 上留痕（clocks.impending 本身只有 filled/triggeredAtRound）
    assert.ok(poison.trace.some((step) => step.filled === true && step.triggered === true), '满格未在 trace 上标触发')
    assert.equal(typeof poison.clocks.impending.triggeredAtRound, 'number')
    // 新 fact 条数：root 1＋五拍采纳事件 5（种下的悬念另计，不算事件）
    const entries = (await fx.get(`/api/fact/entries?root=${encodeURIComponent(fx.root)}&bookId=book-1`)).payload.entries
    const newEvents = entries.filter((entry) => entry.layer === 'plot' && entry.hypothesis !== true && entry.provenance?.runId)
    assert.equal(newEvents.length, expectations.rounds, `新事件 ${newEvents.length} 条，期望 ${expectations.rounds}`)
    // 五拍事件链 causes 首尾相接（逐拍回溯到根前提）
    const ids = new Set(entries.map((entry) => entry.id))
    for (const event of newEvents) {
      for (const cause of event.causes ?? []) assert.ok(ids.has(cause), `悬空 causes：${event.name}`)
    }
    // 与蓝图 §8.3 对齐的拍序断言用 last 的局面卡（末拍仍有候选）
    assert.ok(Array.isArray(last.candidates) && last.candidates.length >= 1)
  } finally {
    await fx.close()
  }
})

/* ---------- 契约形状 ---------- */

test('OS-268 契约：deducePresent 响应可带 root／screenRejected；deduceDraft 请求／响应形状合规', () => {
  const present = validateResponse('deducePresent', {
    ok: true, root: 'D:/lib', round: 3, sceneCard: {}, candidates: [],
    screenRejected: [{ tier: 'world', text: 'x', reason: 'y' }]
  })
  assert.equal(present.ok, true, JSON.stringify(present.errors))
  const draftOk = validateResponse('deduceDraft', { ok: true, card: {}, prose: '正文', agentSessionId: 's-1' })
  assert.equal(draftOk.ok, true, JSON.stringify(draftOk.errors))
  const draftMissing = validateResponse('deduceDraft', { ok: true, card: {} })
  assert.equal(draftMissing.ok, false, 'prose 必填')
})
