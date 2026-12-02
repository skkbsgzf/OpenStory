/**
 * OS-264 知识库问答管线测试。
 *
 * 覆盖三件产品的纪律：
 *   ① 答案必须带引用，引用能指回命中的库与文档；
 *   ② 越界引用被抹掉（不许冒充有出处）；
 *   ③ 空命中不调模型、检索失败/模型失败回类型化错误，不回空答案。
 *
 * 端到端用例走**真实 HTTP 处理器**（临时 daemon、临时 LOCALAPPDATA、脚本化检索与假上游），
 * 不从内部函数旁路。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import {
  askKnowledge, buildEvidence, buildAskPrompt, parseAnswer, citationKeyOf, ASK_LIMITS
} from '../src/modules/knowledge-base/askService.mjs'

const HITS = [
  { libraryId: 'kb-one', documentRef: 'docs/官爵速查.md', title: '官爵速查', text: '三品官员的正妻封淑人。', provenance: { chunkId: 'c1', contentRevision: 'r1' } },
  { libraryId: 'kb-two', documentRef: 'docs/礼仪.md', title: '宫礼', text: '命妇入宫须递名帖。', provenance: { chunkId: 'c2', contentRevision: 'r2' } }
]

/* ---------- 纯函数：证据组装与引用纪律 ---------- */

test('证据：编号从 1 起、同段去重、空文本跳过', () => {
  const evidence = buildEvidence([...HITS, { ...HITS[0] }, { libraryId: 'x', documentRef: 'y', text: '   ' }])
  assert.equal(evidence.length, 2)
  assert.deepEqual(evidence.map((item) => item.index), [1, 2])
  assert.equal(evidence[0].body, '三品官员的正妻封淑人。')
})

test('提示词：要求只用资料、按编号引用、没依据就说没有', () => {
  const prompt = buildAskPrompt({ query: '三品官员的老婆该叫什么', evidence: buildEvidence(HITS) })
  assert.match(prompt, /只能使用下面给出的【资料】/u)
  assert.match(prompt, /\[1\]/u)
  assert.match(prompt, /知识库中没有找到相关依据/u)
  assert.equal(prompt.includes('不许使用你自己的知识'), true)
})

test('引用解析：越界编号从正文抹掉并留诊断；合法编号被收集', () => {
  const evidence = buildEvidence(HITS)
  const parsed = parseAnswer('三品官的正妻封淑人[1]。命妇入宫要递名帖[9]。', evidence)
  assert.equal(parsed.answer.includes('[9]'), false)
  assert.equal(parsed.answer.includes('[1]'), true)
  assert.deepEqual(parsed.usedIndexes, [1])
  assert.deepEqual(parsed.rejectedIndexes, [9])
})

test('引用身份：库 + 文档 + 段三件套；缺段也不串', () => {
  assert.equal(citationKeyOf(HITS[0]), 'kb-one\u0000docs/官爵速查.md\u0000c1')
  assert.equal(citationKeyOf({ libraryId: 'a', documentRef: 'b' }), 'a\u0000b\u0000')
})

test('主流程：答案带引用；空命中不调模型；检索失败与模型失败都是类型化错误', async () => {
  let llmCalls = 0
  const service = { search: async () => ({ ok: true, hits: HITS, libraries: [{ libraryId: 'kb-one' }, { libraryId: 'kb-two' }] }) }
  const answered = await askKnowledge({
    service,
    query: '三品官员的老婆该叫什么',
    llm: async () => { llmCalls += 1; return { text: '三品官员的正妻封淑人[1]。' } }
  })
  assert.equal(answered.ok, true)
  assert.match(answered.answer, /淑人/u)
  assert.equal(answered.citations.length, 1)
  assert.equal(answered.citations[0].documentRef, 'docs/官爵速查.md')
  assert.equal(llmCalls, 1)

  const empty = await askKnowledge({
    service: { search: async () => ({ ok: true, hits: [], libraries: [] }) },
    query: '无解的问题',
    llm: async () => { llmCalls += 1; return { text: '不该被调用' } }
  })
  assert.equal(empty.ok, true)
  assert.equal(empty.noEvidence, true)
  assert.equal(empty.citations.length, 0)
  assert.equal(llmCalls, 1, '空命中不许调模型')

  const searchFail = await askKnowledge({
    service: { search: async () => ({ ok: false, code: 'INDEX_NOT_READY', message: '索引未就绪' }) },
    query: 'x',
    llm: async () => ({ text: '' })
  })
  assert.equal(searchFail.ok, false)
  assert.equal(searchFail.code, 'INDEX_NOT_READY')

  const llmFail = await askKnowledge({
    service,
    query: 'x',
    llm: async () => { throw Object.assign(new Error('上游 401'), { code: 'PROVIDER_UNAVAILABLE' }) }
  })
  assert.equal(llmFail.ok, false)
  assert.equal(llmFail.code, 'PROVIDER_UNAVAILABLE')
})

test('上下文有上限：超出不无限倒库', () => {
  const many = Array.from({ length: 30 }, (_, index) => ({ libraryId: 'kb', documentRef: `d${index}.md`, text: 'x'.repeat(3000), provenance: { chunkId: `c${index}` } }))
  const evidence = buildEvidence(many)
  assert.equal(evidence.length, ASK_LIMITS.MAX_CONTEXT_CHUNKS)
  assert.equal(evidence[0].body.length, ASK_LIMITS.MAX_CHUNK_CHARS)
})

/* ---------- 端到端：真实 daemon + 脚本化检索 + 假上游 ---------- */

async function knowledgeFixture(base, id, name, category, docs) {
  const root = join(base, id)
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({
    schema: 'openstory.knowledge-base@1', schemaVersion: 1, id, name,
    ...(category ? { category, categories: [category] } : {}),
    version: '1.0.0', vendor: 'OpenStory', license: 'MIT',
    documentEntry: 'docs/index.md', formats: ['.md'], exclude: [],
    retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 },
    tagMap: {}, nodeMap: {}, edgeMap: {}
  }))
  await writeFile(join(root, 'docs/index.md'), '# 索引\n\n跨项目知识。')
  for (const [file, title, body] of docs) await writeFile(join(root, `docs/${file}`), `# ${title}\n\n${body}`)
  return root
}

async function registerAndIndex(fixture, source) {
  const { previewKnowledgeLibrary, updateKnowledgeLibraryIndex } = await import('../src/modules/knowledge-base/knowledgeLibraryStore.mjs')
  const preview = await previewKnowledgeLibrary({ root: source }, fixture.env)
  assert.equal(preview.ok, true, JSON.stringify(preview))
  const registered = await fixture.json('/api/knowledge/library/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ previewId: preview.previewId, confirm: true })
  })
  assert.equal(registered.status, 200, JSON.stringify(registered.payload))
  // 索引状态直接标 fresh：脚本化检索是夹具，不跑真实建索引（那需要 embedding+LLM provider）。
  const record = registered.payload.library
  const updated = await updateKnowledgeLibraryIndex(record.id, {
    status: 'fresh', contentRevision: record.contentRevision, indexHash: `fixture-${record.id}`,
    runtimeVersion: 'demo-fixture', builtAt: new Date().toISOString(), error: null
  }, fixture.env)
  assert.equal(updated.ok, true, JSON.stringify(updated))
  return record.id
}

test('端到端：/api/knowledge/ask 走真实处理器——wait 模式出答案与引用、结果落草稿、二次命中缓存', async () => {
  await withTempDaemon(async (fixture) => {
    const source = await knowledgeFixture(fixture.base, 'kb-e2e', '问答库', '古典白话', [
      ['官爵速查.md', '官爵速查', '三品官员的正妻封淑人。'],
      ['礼仪.md', '宫礼', '命妇入宫须递名帖。']
    ])
    const libraryId = await registerAndIndex(fixture, source)

    // 假上游对任何 prompt 都回带 [1] 的答案——验证「引用来自检索命中，不来自模型自由发挥」
    const asked = await fixture.json('/api/knowledge/ask', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, query: '三品官员的老婆该叫什么', wait: true, scope: 'global' })
    })
    assert.equal(asked.status, 200, JSON.stringify(asked.payload))
    assert.equal(asked.payload.ok, true)
    assert.equal(asked.payload.async, false)
    assert.match(asked.payload.answer, /淑人/u)
    assert.ok(Array.isArray(asked.payload.citations) && asked.payload.citations.length >= 1, '答案必须带引用')
    // 引用必须落在本次 evidence 的命中集合里，且能回到具体文档段（不是「随便一个非空字符串」）。
    const evidenceRefs = new Set((asked.payload.evidence || []).map((item) => `${item.libraryId} ${item.documentRef}`))
    const cited = asked.payload.citations[0]
    assert.ok(evidenceRefs.has(`${cited.libraryId} ${cited.documentRef}`), '引用必须指向本次检索命中的文档')
    assert.equal(cited.documentRef, 'docs/index.md', '假上游固定回 [1]，必须落在 evidence 第 1 段')
    // 断言模型确实被调用过（且是本夹具的假上游）：upstreamRequests>0 才证明走的是生产链路
    assert.ok(fixture.upstreamRequests() >= 1, '问答必须真的调用注入的模型端口')

    // 草稿落盘：<库>/.openstory/drafts/知识库/ask-*.json
    const { listDrafts } = await import('../src/protocol/libState.mjs')
    const drafts = await listDrafts(fixture.root, 'knowledge-base')
    assert.equal(drafts.ok, true)
    assert.ok((drafts.drafts || []).length >= 1, '问答结果必须落草稿')

    // 二次相同问题：命中缓存，不再走模型（响应标 cached）
    const again = await fixture.json('/api/knowledge/ask', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, query: '三品官员的老婆该叫什么', wait: true, scope: 'global' })
    })
    assert.equal(again.status, 200, JSON.stringify(again.payload))
    assert.equal(again.payload.cached, true)
    assert.match(again.payload.answer, /淑人/u)
  }, { knowledge: true, scriptedRetrieval: true, upstream: true })
})

test('端到端：空命中回 noEvidence 且不经模型；任务球模式返回 jobId 并可查到结果', async () => {
  await withTempDaemon(async (fixture) => {
    const source = await knowledgeFixture(fixture.base, 'kb-empty', '空命中库', '', [['x.md', '无关文档', '与问题无关的内容。']])
    await registerAndIndex(fixture, source)

    const noHit = await fixture.json('/api/knowledge/ask', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, query: '量子计算机散热风扇型号', wait: true, scope: 'global' })
    })
    assert.equal(noHit.status, 200, JSON.stringify(noHit.payload))
    assert.equal(noHit.payload.noEvidence, true)
    assert.equal(noHit.payload.citations.length, 0)
    // 空命中不许碰模型：假上游请求数必须仍为 0
    assert.equal(fixture.upstreamRequests(), 0, '空命中不得调用模型')

    const asyncAsk = await fixture.json('/api/knowledge/ask', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fixture.root, query: '三拍法如何兑现？', scope: 'global' })
    })
    assert.equal(asyncAsk.status, 200, JSON.stringify(asyncAsk.payload))
    assert.equal(asyncAsk.payload.async, true)
    assert.ok(asyncAsk.payload.jobId)
    const jobs = await fixture.json('/api/jobs')
    assert.ok((jobs.payload.jobs || []).some((job) => job.id === asyncAsk.payload.jobId && job.kind === 'provider:text'))
  }, { knowledge: true, scriptedRetrieval: true, upstream: true })
})
