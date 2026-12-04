/**
 * OS-270：备课包 v2 知识格＋推演 ✦ 知识注入。
 *
 * 测试隔离（OS-169）：假 askKnowledge handler 经 handlerFor 替身/契约 stub 注入，
 * 不依赖真实知识库、不碰 venv、不读作者真库——一律临时夹具库与临时目录。
 *
 * 覆盖：① 四格齐＋知识格 ≤2 问/独立预算/裁剪记账；② 缓存命中与正文变失效（假 handler 计数）；
 * ③ 端点分派（compose/candidates 无 knowledge-base 静态 import，经 handlerFor 替身取用）；
 * ④ 考据段＝引用不是转述；⑤ 降级（RUNTIME_MISSING/INDEX_NOT_READY/未接入）四格齐＋空态标注；
 * ⑥ 预算超限先砍考据段、factPack 完整保留；⑦ 官礼/考据场景 ✦ 带来源徽章、无考据照常出 ✦。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { previewKnowledgeLibrary, updateKnowledgeLibraryIndex } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'
import { proseCapability } from '../src/modules/prose/index.mjs'
import { setComposeHandles } from '../src/modules/prose/compose.mjs'
import {
  researchBriefOf, composeBrief, buildResearchQuestion, needsResearch,
  setKnowledgeAskHandle, dramaCandidates
} from '../src/modules/deduce/engine/candidates.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'

// OS-195b：直调引擎端子不经 activate，必须显式注入同一份 fact 能力面句柄。
// 文件末尾 P0 用例直接调 deducePresent；此前它靠同文件 withTempDaemon 用例的
// activate 副作用隐式注入，在 CI（Node 24／Linux，用例隔离与本地不同）会拿到空句柄必红。
setFactHandles({
  store: factCapability['fact.store'],
  pack: factCapability['fact.pack'],
  domain: factCapability['fact.domain']
})

const compose = proseCapability['prose.compose']

/** 临时夹具库：大纲＋三份世界书条目（其中白虎堂带考据标记）＋一本事实书。 */
async function makeFixture({ outline = '林冲在白虎堂前被高俅设局。鲁智深在野猪林接应。' } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'os270-'))
  const root = join(base, 'lib')
  await mkdir(join(root, '正文', '大纲'), { recursive: true })
  await mkdir(join(root, '世界书', '人物'), { recursive: true })
  await mkdir(join(root, '世界书', '地点'), { recursive: true })
  await mkdir(join(root, '故事源'), { recursive: true })
  await mkdir(join(root, '.openstory'), { recursive: true })
  const outlinePath = join(root, '正文', '大纲', 'part-01.md')
  await writeFile(outlinePath, `## 第5章\n${outline}\n`, 'utf-8')
  await writeFile(join(root, '世界书', '人物', '林冲.md'), '---\ntitle: 林冲\naliases: 豹子头\nfirstChapter: 1\n---\n# 林冲\n东京八十万禁军教头。\n', 'utf-8')
  await writeFile(join(root, '世界书', '地点', '白虎堂.md'), '---\ntitle: 白虎堂\nresearch: true\nfirstChapter: 1\n---\n# 白虎堂\n军机重地。\n', 'utf-8')
  await writeFile(join(root, '世界书', '人物', '高俅.md'), '---\ntitle: 高俅\nfirstChapter: 1\n---\n# 高俅\n太尉。\n', 'utf-8')
  await writeFile(join(root, '故事源', 'shuihu.json'), JSON.stringify({ book: { id: 'shuihu', title: '水浒' }, revision: 1, entries: [] }), 'utf-8')
  await writeFile(join(root, '故事源', 'shuihu.wiki.json'), JSON.stringify({ chapterSummaries: [{ chapter: 1, summary: '第一回。' }] }), 'utf-8')
  return { root, outlinePath, cleanup: () => rm(base, { recursive: true, force: true }) }
}

/** 契约形状的假问答结果（citation/evidence 沿用 OS-264 响应字段，evidence.body 是命中原文段）。 */
function fakeAnswer(query, { index = 1 } = {}) {
  return {
    ok: true,
    answer: `模型转述的答案（不该进提议器）：${query}[${index}]`,
    citations: [{
      index, libraryId: 'kb-e2e', documentRef: 'docs/index.md', chunkId: `chunk-${index}`,
      title: '官爵速查', contentRevision: 'r1'
    }],
    evidence: [{
      index, libraryId: 'kb-e2e', documentRef: 'docs/index.md', title: '官爵速查',
      body: '三品官员之妻封淑人，见官爵速查。'
    }],
    libraries: [], noEvidence: false, diagnostics: []
  }
}

/* 1. 概念抽取与问生成的确定性规则（本地词面匹配，不调模型） */

test('概念抽取＝世界书条目名×大纲文本本地词面匹配；问生成规则写死并可逐字钉住', () => {
  const notes = [
    { title: '林冲', aliases: ['豹子头'], research: false, path: '世界书/人物/林冲.md' },
    { title: '白虎堂', research: true, path: '世界书/地点/白虎堂.md' },
    { title: '高俅', research: false, path: '世界书/人物/高俅.md' },
    { title: '未点名', research: true, path: '世界书/地点/未点名.md' }
  ]
  const outline = '林冲在白虎堂前被高俅设局。'
  const concepts = compose.extractKnowledgeConcepts({ outlineText: outline, notes })
  assert.deepEqual(concepts.map((item) => item.name), ['林冲', '白虎堂', '高俅'], '按大纲出现次序，未点名的不进概念')
  const built = compose.buildKnowledgeQuestions({ outlineText: outline, notes })
  assert.deepEqual(built.questions, [
    '白虎堂的形制、礼制与典故有什么考据？',
    '林冲、高俅在典籍中有什么记载与来历？'
  ], '考据条目优先成第一问，其余成第二问；顺序与措辞确定性')
  assert.equal(built.research, true)
  // 别名召回：大纲只写「豹子头」也能召回林冲。
  assert.deepEqual(compose.extractKnowledgeConcepts({ outlineText: '豹子头雪夜上梁山', notes }).map((item) => item.name), ['林冲'])
  // 大纲点名考据词但条目无标记：全部命中都进考据问。
  const outlineResearch = compose.buildKnowledgeQuestions({ outlineText: '林冲与高俅的官礼典故', notes: notes.slice(0, 1).concat(notes[2]) })
  assert.equal(outlineResearch.questions.length, 2)
  assert.match(outlineResearch.questions[0], /官礼|典故|形制|礼制/)
  // 0 命中 → 0 问（空态，不编问题）。
  assert.deepEqual(compose.buildKnowledgeQuestions({ outlineText: '完全无关的文字', notes }).questions, [])
  assert.equal(compose.COMPOSE_BUDGET.knowledge.maxQuestions, 2)
})

/* 2. 缓存：同章命中不重问；正文变即失效重问（假 handler 计数） */

test('缓存按「章 hash＋问题」落 drafts：同一章抽两次不重调 askKnowledge；正文变即失效重问', async () => {
  const fx = await makeFixture()
  try {
    const calls = []
    const ask = async (root, request) => {
      calls.push({ root, query: request.query, wait: request.wait, scope: request.scope })
      return fakeAnswer(request.query)
    }
    setComposeHandles({ ask })
    const first = await compose.compose({ root: fx.root, chapter: 5, view: 'writer' })
    assert.equal(first.ok, true)
    assert.equal(first.knowledge.count, 2, '两问都问到了')
    assert.equal(calls.length, 2, '首次两问')
    assert.equal(first.knowledge.questions.length, 2)
    assert.ok(first.knowledge.contentHash)
    const second = await compose.compose({ root: fx.root, chapter: 5, view: 'writer' })
    assert.equal(second.ok, true)
    assert.equal(calls.length, 2, '同章同正文：命中缓存，不重调假 handler')
    assert.equal(second.knowledge.items[0].answer, first.knowledge.items[0].answer)
    // 正文变 → hash 变 → 旧缓存一律不认，重问。
    await writeFile(fx.outlinePath, '## 第5章\n林冲夜奔，高俅追捕，鲁智深现身。\n', 'utf-8')
    const third = await compose.compose({ root: fx.root, chapter: 5, view: 'writer' })
    assert.equal(third.ok, true)
    assert.notEqual(third.knowledge.contentHash, first.knowledge.contentHash)
    assert.ok(calls.length > 2, '正文变即失效，假 handler 被调用重问')
    // 缓存确实落 `.openstory/drafts/knowledge/`（目录名沿用知识库问答草稿的模块名）。
    const files = await readdir(join(fx.root, '.openstory', 'drafts', 'knowledge-base')).catch(() => [])
    assert.ok(files.some((name) => name.startsWith('compose-5-')), '知识格问答结果落 drafts/knowledge/')
  } finally {
    setComposeHandles({ ask: null })
    await fx.cleanup()
  }
})

/* 3. 四格齐＋独立预算＋裁剪记账 */

test('四格齐：大纲格＋世界书格＋前情格＋知识格；知识格 ≤2 问、独立预算、超限裁剪记账', async () => {
  const fx = await makeFixture()
  try {
    setComposeHandles({ ask: async (root, request) => fakeAnswer(request.query) })
    const out = await compose.compose({ root: fx.root, chapter: 5, view: 'writer' })
    assert.equal(out.ok, true)
    assert.ok(out.outline && out.outline.text.includes('白虎堂'), '大纲格在位')
    assert.ok(out.worldbook && Array.isArray(out.worldbook.entries) && out.worldbook.entries.length <= 8, '世界书格在位且在预算内')
    assert.ok(out.recap && out.recap.chars <= 2000, '前情格在位且在预算内')
    assert.equal(out.knowledge?.enabled, true, '知识格在位（不再是 null 留位）')
    assert.ok(out.knowledge.questions.length <= 2)
    assert.equal(out.budget.knowledge.enabled, true)
    assert.equal(out.budget.knowledge.maxQuestions, 2)
    assert.equal(out.budget.knowledge.count, out.knowledge.count)
    assert.equal(out.budget.knowledge.maxChars, 1200)
    assert.ok(out.budget.knowledge.chars <= 1200, '知识格独立预算')
    assert.ok(Array.isArray(out.clipped))
    // 三格预算口径不动。
    assert.equal(out.budget.worldbook.maxEntries, 8)
    assert.equal(out.budget.recap.maxChars, 2000)
  } finally {
    setComposeHandles({ ask: null })
    await fx.cleanup()
  }
})

/* 4. 端点分派：无静态 import；handlerFor 替身经契约 stub 注入 */

test('端点分派：compose/candidates 里 grep 不到 knowledge-base 静态 import，经 handlerFor 替身取用', async () => {
  const composeSrc = await readFile(join(process.cwd(), 'src/modules/prose/compose.mjs'), 'utf-8')
  const candSrc = await readFile(join(process.cwd(), 'src/modules/deduce/engine/candidates.mjs'), 'utf-8')
  for (const [name, src] of [['compose.mjs', composeSrc], ['candidates.mjs', candSrc]]) {
    assert.doesNotMatch(src, /import\s+[^;]*\sfrom\s*['"][^'"]*knowledge-base/u, `${name} 不得静态 import knowledge-base 内部`)
    assert.doesNotMatch(src, /import\s*\(\s*['"][^'"]*knowledge-base/u, `${name} 不得动态 import knowledge-base 内部`)
    assert.doesNotMatch(src, /from\s*['"][^'"]*src\/host\//u, `${name} 不得反向依赖宿主实现`)
  }
  // 契约 stub：模拟 handlerFor('knowledgeAsk', root) 返回的 handler 经宿主适配注入。
  const seen = []
  const fakeInvoke = async (endpointId, root, request) => {
    seen.push({ endpointId, root, request })
    return { ok: true, answer: '淑人[1]', citations: [{ index: 1, libraryId: 'kb', documentRef: 'docs/index.md', title: '官爵速查' }], evidence: [{ index: 1, body: '三品官妻封淑人。' }], noEvidence: false }
  }
  const fx = await makeFixture()
  try {
    setComposeHandles({ ask: (root, request) => fakeInvoke('knowledgeAsk', root, { ...request, wait: true }) })
    await compose.compose({ root: fx.root, chapter: 5 })
    assert.ok(seen.length >= 1)
    assert.equal(seen[0].endpointId, 'knowledgeAsk')
    assert.equal(seen[0].request.wait, true)
    assert.equal(seen[0].request.scope, 'global')
  } finally {
    setComposeHandles({ ask: null })
    await fx.cleanup()
  }
})

/* 5. 考据段形态：引用不是转述 */

test('考据段保留命中文档段＋引用形态；answer 转述不进简报、不进候选 schema', () => {
  const result = fakeAnswer('三品官员之妻叫什么')
  const brief = researchBriefOf(result)
  assert.equal(brief.length, 1)
  assert.equal(brief[0].title, '官爵速查')
  assert.equal(brief[0].documentRef, 'docs/index.md')
  assert.equal(brief[0].libraryId, 'kb-e2e')
  assert.equal(brief[0].contentRevision, 'r1')
  assert.equal(brief[0].quote, '三品官员之妻封淑人，见官爵速查。')
  assert.ok(!JSON.stringify(brief).includes('模型转述'), '模型转述答案不得进考据段')
  assert.deepEqual(Object.keys(brief[0]).sort(), ['contentRevision', 'documentRef', 'index', 'libraryId', 'quote', 'title'].sort())
  // 无 citations/evidence 时空数组，不硬凑。
  assert.deepEqual(researchBriefOf({ ok: true, answer: '凭记忆答', citations: [], evidence: [] }), [])
})

/* 6. 预算次序：先砍考据段、factPack 完整保留 */

test('预算超限：先砍考据段，factPack 完整保留；factPack 自身超预算才裁装饰', () => {
  const factPack = { pov: '林冲', round: 3, present: ['高俅'], rules: ['白虎堂规矩'], openHooks: ['旧伏笔'] }
  const research = { status: 'ok', items: [{ index: 1, title: '官爵速查', documentRef: 'docs/index.md', libraryId: 'kb', quote: '考'.repeat(800) }] }
  const out = composeBrief({ factPack, research, maxChars: 300 })
  assert.equal(out.researchKept, false, '考据段先被砍')
  assert.equal(out.factPackKept, true, 'factPack 完整保留')
  assert.deepEqual(out.brief, factPack)
  assert.equal(out.clipped, true)
  // 只有 factPack 自己超预算时才动它的装饰字段。
  const bigFact = { ...factPack, recentEvents: ['很长'.repeat(400)], fixedEndpoints: ['第1拍：很长的固定端点'.repeat(40)] }
  const out2 = composeBrief({ factPack: bigFact, research, maxChars: 300 })
  assert.equal(out2.researchKept, false)
  assert.equal(out2.factPackKept, false)
  assert.ok(out2.brief.recentEvents[0].length < bigFact.recentEvents[0].length, '走到第二刀才裁装饰文本')
})

/* 7. 官礼/考据场景徽章；降级照常出 ✦ 且标无考据 */

test('官礼/考据场景 ✦ 带来源徽章；知识库不可用时照常出 ✦ 且带「无考据」与类型化错误', async () => {
  const sceneContext = { present: [{ name: '高俅' }], rules: [{ name: '官礼' }], openHypotheses: [] }
  assert.equal(needsResearch({ sceneContext, seedPrompt: '官礼考据' }), true)
  assert.equal(needsResearch({ sceneContext: { present: [], rules: [] }, seedPrompt: '日常对话' }), false)
  const question = buildResearchQuestion({ sceneContext, seedPrompt: '官礼考据' })
  assert.match(question, /高俅、官礼/)
  assert.match(question, /考据/)
  const makeState = () => ({ round: 1, aiActionsLeft: 5, log: [] })
  const llmPort = {
    complete: async ({ system }) => {
      assert.match(system, /【考据：文档名】来源徽章/, '简报 prompt 带来源徽章纪律')
      return { text: JSON.stringify({ proposals: [{ text: '林冲依官礼受封【考据：官爵速查】', refs: [], function: '推进', cost: '' }] }) }
    }
  }
  try {
    setKnowledgeAskHandle(async () => fakeAnswer('官礼考据'))
    const ok = await dramaCandidates({ state: makeState(), pov: '林冲', llmPort, seedPrompt: '官礼考据', sceneContext, root: '/tmp/os270-fake' })
    assert.equal(ok.candidates.length, 1)
    assert.match(ok.candidates[0].text, /【考据：官爵速查】/, '官礼场景 ✦ 候选带来源徽章')
    assert.equal(ok.research.status, 'ok')
    assert.ok(!JSON.stringify(ok.candidates[0]).includes('quote'), '考据只进输入简报，不进候选对象字段')

    for (const code of ['RUNTIME_MISSING', 'INDEX_NOT_READY', 'PROVIDER_UNAVAILABLE']) {
      setKnowledgeAskHandle(async () => ({ ok: false, code, message: `${code}：知识库不可用` }))
      const degraded = await dramaCandidates({ state: makeState(), pov: '林冲', llmPort, seedPrompt: '官礼考据', sceneContext, root: '/tmp/os270-fake' })
      assert.equal(degraded.candidates.length, 1, `${code} 时照常出 ✦`)
      assert.equal(degraded.research.status, 'unavailable')
      assert.match(degraded.research.note, /无考据/)
      assert.equal(degraded.research.error.code, code, '类型化错误不静默')
    }
    // 端点未接入（未注入 ask）也走同一降级，不静默。
    setKnowledgeAskHandle(null)
    const noEndpoint = await dramaCandidates({ state: makeState(), pov: '林冲', llmPort, seedPrompt: '官礼考据', sceneContext, root: '' })
    assert.equal(noEndpoint.candidates.length, 1)
    assert.equal(noEndpoint.research.error.code, 'KNOWLEDGE_UNAVAILABLE')
  } finally {
    setKnowledgeAskHandle(null)
  }
})

/* 8. 生产调用点：真实 daemon 下 GET /api/compose 经 handlerFor 分派 knowledgeAsk */

test('生产路径：GET /api/compose 经 handlerFor 分派 knowledgeAsk，知识格拿到真实引用（非测试替身）', async () => {
  await withTempDaemon(async (fixture) => {
    // 临时知识库（脚本化检索＋假上游），不连真库、不读作者真配置。
    const kbRoot = join(fixture.base, 'kb-os270')
    await mkdir(join(kbRoot, 'docs'), { recursive: true })
    await writeFile(join(kbRoot, 'knowledge.base.json'), JSON.stringify({
      schema: 'openstory.knowledge-base@1', schemaVersion: 1, id: 'kb-os270', name: '备课考据库',
      version: '1.0.0', vendor: 'OpenStory', license: 'MIT',
      documentEntry: 'docs/index.md', formats: ['.md'], exclude: [],
      retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 },
      tagMap: {}, nodeMap: {}, edgeMap: {}
    }))
    await writeFile(join(kbRoot, 'docs/index.md'), '# 索引\n跨项目知识。')
    await writeFile(join(kbRoot, 'docs/官爵速查.md'), '# 官爵速查\n三品官员的正妻封淑人。')
    const preview = await previewKnowledgeLibrary({ root: kbRoot }, fixture.env)
    assert.equal(preview.ok, true, JSON.stringify(preview))
    const registered = await fixture.json('/api/knowledge/library/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ previewId: preview.previewId, confirm: true })
    })
    assert.equal(registered.status, 200, JSON.stringify(registered.payload))
    const record = registered.payload.library
    await updateKnowledgeLibraryIndex(record.id, {
      status: 'fresh', contentRevision: record.contentRevision, indexHash: `fixture-${record.id}`,
      runtimeVersion: 'demo-fixture', builtAt: new Date().toISOString(), error: null
    }, fixture.env)

    // 样例库写第 5 章大纲（含世界书条目名＋考据词）。
    await mkdir(join(fixture.root, '正文', '大纲'), { recursive: true })
    await writeFile(join(fixture.root, '正文', '大纲', 'part-01.md'), '## 第5章\n林冲在白虎堂前被高俅设局，官礼典故待考。\n', 'utf-8')
    const { status, payload } = await fixture.json(`/api/compose?root=${encodeURIComponent(fixture.root)}&chapter=5`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(payload.knowledge?.enabled, true)
    assert.equal(payload.knowledge.degraded, null, `知识格不应降级：${JSON.stringify(payload.knowledge.error)}`)
    assert.ok(payload.knowledge.items.length >= 1, '知识格拿到问答结果')
    const item = payload.knowledge.items[0]
    assert.ok(Array.isArray(item.citations) && item.citations.length >= 1, '引用随答案回传')
    assert.equal(item.citations[0].documentRef, 'docs/index.md', '假上游固定回 [1]，引用落在命中第一段')
    assert.ok(item.evidence[0].body, '命中文档段原文随考据引用回传（非转述）')
    assert.ok(fixture.upstreamRequests() >= 1, '真实调用过模型上游——证明走的是 handlerFor 分派的生产路径')
  }, { knowledge: true, scriptedRetrieval: true, upstream: true })
})

/* 9. 备课包降级：四格齐＋知识格空态标注＋类型化错误（不静默成没有这格） */

test('备课包降级：RUNTIME_MISSING / INDEX_NOT_READY / 未接入时四格齐、知识格空态标注、类型化错误', async () => {
  const fx = await makeFixture()
  try {
    for (const code of ['RUNTIME_MISSING', 'INDEX_NOT_READY', 'PROVIDER_UNAVAILABLE']) {
      setComposeHandles({ ask: async () => ({ ok: false, code, message: `${code}：知识库不可用` }) })
      const out = await compose.compose({ root: fx.root, chapter: 5 })
      assert.equal(out.ok, true)
      assert.ok(out.outline && out.worldbook && out.recap && out.knowledge, '四格齐，不因降级少一格')
      assert.equal(out.knowledge.degraded, 'knowledge-unavailable')
      assert.equal(out.knowledge.error.code, code)
      assert.match(out.knowledge.note, /无考据/)
      assert.equal(out.knowledge.items.length, 0)
    }
    setComposeHandles({ ask: null })
    const out = await compose.compose({ root: fx.root, chapter: 5 })
    assert.equal(out.ok, true)
    assert.equal(out.knowledge.degraded, 'knowledge-unavailable')
    assert.equal(out.knowledge.error.code, 'KNOWLEDGE_UNAVAILABLE')
  } finally {
    setComposeHandles({ ask: null })
    await fx.cleanup()
  }
})

test('OS-270 P0 生产链：deducePresent 经 root 真调知识句柄，响应带研究状态', async () => {
  const fx = await makeFixture()
  try {
    const { deducePresent } = await import('../src/modules/deduce/deduceEngine.mjs')
    let calls = 0
    setKnowledgeAskHandle(async () => {
      calls += 1
      return { ok: true, answer: '据《宋史》', citations: [], evidence: [] }
    })
    // 推演引擎需要至少一条有效 fact 条目（fixture 默认 entries 为空）。
    const root = fx.root
    const factPath = join(root, '故事源', 'shuihu.json')
    const doc = JSON.parse(await readFile(factPath, 'utf-8'))
    doc.entries.push({
      schema: 'fact.data/v3', id: 'a' * 12, layer: 'plot', name: '白虎堂设局', domain: '水浒传',
      status: 'adopted', provenance: { mode: 'author', book: '水浒传', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} }
    }, {
      schema: 'fact.data/v3', id: 'b' * 12, layer: 'worldview', name: '朝仪', domain: '水浒传', slot: 'rules',
      definition: '官礼形制', status: 'adopted', provenance: { mode: 'author', book: '水浒传', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} }
    }, {
      schema: 'fact.data/v3', id: 'c' * 12, layer: 'character', name: '林冲', domain: '水浒传',
      status: 'adopted', provenance: { mode: 'author', book: '水浒传', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} }
    })
    await writeFile(factPath, JSON.stringify(doc), 'utf-8')
    const result = await deducePresent({
      root, bookId: 'shuihu', pov: '林冲', seed: 7,
      seedPrompt: '官礼考据：白虎堂形制', chapterLimit: 1,
      llmPort: { complete: async () => '[]' }
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(calls, 1, `生产链必须真调知识句柄，不能恒短路；research=${JSON.stringify(result.research)}`)
    assert.ok(result.research, '响应必须带 research 状态供前端标「无考据」')
    assert.ok(['ok', 'not-needed', 'unavailable', 'no-evidence'].includes(result.research.status), JSON.stringify(result.research))
    setKnowledgeAskHandle(null)
  } finally {
    // makeFixture 返回的是 { root, outlinePath, cleanup }——没有 base 字段。
    // 旧写法 rm(fx.base) 会以 undefined 路径抛 TypeError，把真正的断言失败掩盖成清理错误。
    await fx.cleanup()
  }
})
