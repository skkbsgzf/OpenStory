/**
 * OS-318：创作流水线的知识库桥（主编备资料 → 主编单 knowledge → 写手只读）。
 *
 * 作者口径：主编把知识准备好发给写手，不必写手去查，写手无需查资料。
 *
 * 覆盖：
 *   ① 纯函数：召回排序确定性（标签>篇名>摘要）、limit、空 query 空结果；
 *      read 分段（offset/nextOffset/hasMore）、knowledge 字段归一（缺出处丢弃）、分发合并去重、按题材挑库；
 *   ② runWorkflow：主编工具清单有 recall_knowledge／read_knowledge（无知识库时没有）；
 *      写手工具清单**没有**知识库工具（只从 read_editor_order 拿 knowledge）；
 *      主编单 knowledge 四发合并、去重、points 合并；透明包含「她翻过什么书」且在「全篇定调」之前；
 *      缺知识库（未知库）时流水线照常 done、不列工具、不写节；
 *   ③ 生产调用点：临时 daemon 下 HOST_TOOLS.invokeEndpoint 能分派 knowledgeDocumentsGet 拿目录，
 *      且 knowledgeDocumentGet 读原文——证明主编工具背后的宿主适配走的是现有端点分派。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  KNOWLEDGE_LIMITS, knowledgeTerms, rankKnowledgeItems, sliceKnowledgeText,
  normalizeKnowledgeNotes, mergeKnowledgeNotes, pickGenreLibraries
} from '../src/host/workflowKnowledge.mjs'
import { runWorkflow } from '../src/host/workflowRunner.mjs'
import { DEFAULT_WORKFLOW } from '../src/modules/craft/defaultWorkflow.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'
import { HOST_TOOLS } from '../src/host/hostTools.mjs'
import { withTempDaemon } from './helpers/tempDaemon.mjs'

const craft = craftCapability['craft.workflow']

const CATALOG = [
  { libraryId: 'dushi-nvpin', libraryName: '都市女频', documentRef: 'changshi.md', title: '都市女频 · 高频硬常识与硬伤清单', excerpt: '劳动仲裁、竞业、房产', tags: ['常识', '职场', '法律'] },
  { libraryId: 'dushi-nvpin', libraryName: '都市女频', documentRef: 'qiaoduan.md', title: '都市女频 · 经典桥段八则', excerpt: '当众被点名、签字前三十秒', tags: ['桥段', '场面'] },
  { libraryId: 'gudai-nvpin', libraryName: '古代女频', documentRef: 'changshi.md', title: '古代女频 · 高频硬常识与硬伤清单', excerpt: '嫡庶、婚嫁、称谓', tags: ['常识', '礼法', '称谓'] }
]

test('OS-318 纯函数：召回打分确定性（标签>篇名>摘要）、limit 夹紧、空 query 空结果', () => {
  assert.deepEqual(knowledgeTerms('劳动仲裁 竞业'), ['劳动仲裁', '竞业'])
  const a = rankKnowledgeItems(CATALOG, '劳动仲裁 竞业')
  const b = rankKnowledgeItems(CATALOG, '劳动仲裁 竞业')
  assert.deepEqual(a, b, '同 query 同结果')
  assert.equal(a[0].documentRef, 'changshi.md')
  assert.equal(a[0].libraryId, 'dushi-nvpin')
  assert.equal('text' in a[0], false, 'recall 只给摘要不给正文')
  assert.equal('excerpt' in a[0], true)
  assert.ok(a[0].score > 0)
  assert.deepEqual(rankKnowledgeItems(CATALOG, '   '), [], '空 query 不拿整柜书糊上下文')
  assert.deepEqual(rankKnowledgeItems(CATALOG, '量子火箭'), [], '不相关词零命中')
  assert.equal(rankKnowledgeItems(CATALOG, '常识', { limit: 1 }).length, 1)
  // 同分按 libraryId:documentRef 升序稳定
  const ties = rankKnowledgeItems(CATALOG, '常识', { limit: 9 })
  assert.ok(ties.length >= 2)
  const keys = ties.map((row) => `${row.libraryId}:${row.documentRef}`)
  assert.deepEqual(keys, [...keys].sort())
  // 标签命中比只撞摘要的分数高
  const tagRow = rankKnowledgeItems([{ libraryId: 'l', documentRef: 'a.md', title: '无关', excerpt: '', tags: ['法律'] }, { libraryId: 'l', documentRef: 'b.md', title: '法律', excerpt: '', tags: [] }], '法律')
  assert.ok(tagRow[0].score > tagRow[1].score)
  assert.equal(KNOWLEDGE_LIMITS.recallLimit, 4)
})

test('OS-318 纯函数：read 分段、knowledge 字段归一（缺出处丢弃）、分发合并去重、按题材挑库', () => {
  const body = '甲乙丙丁戊己庚辛'.repeat(60)
  const first = sliceKnowledgeText(body, { offset: 0, maxChars: 200 })
  assert.equal(first.total, 480)
  assert.equal(first.hasMore, true)
  assert.equal(first.nextOffset, first.text.length)
  const second = sliceKnowledgeText(body, { offset: first.nextOffset, maxChars: 4000 })
  assert.equal(second.hasMore, false)
  assert.equal(second.nextOffset, null)
  assert.equal(first.text + second.text, body)

  const notes = normalizeKnowledgeNotes([
    { libraryId: 'l', documentRef: 'a.md', title: '甲', points: ['p1', 'p2', ' '], revision: 'r1' },
    { libraryId: '', documentRef: 'b.md', title: '无库', points: ['x'] },
    { documentRef: 'c.md', points: ['x'] },
    null,
    'bad'
  ])
  assert.equal(notes.length, 1)
  assert.deepEqual(notes[0], { libraryId: 'l', documentRef: 'a.md', title: '甲', points: ['p1', 'p2'], revision: 'r1' })

  const merged = mergeKnowledgeNotes([
    [{ libraryId: 'l', documentRef: 'a.md', title: '甲', points: ['p1'] }],
    [{ libraryId: 'l', documentRef: 'a.md', title: '甲', points: ['p2', 'p1'], revision: 'r2' }, { libraryId: 'l', documentRef: 'b.md', title: '乙', points: ['q'] }]
  ])
  assert.equal(merged.length, 2)
  assert.deepEqual(merged[0].points, ['p1', 'p2'])
  assert.equal(merged[0].revision, 'r2')
  assert.equal(merged[1].documentRef, 'b.md')

  const libs = [
    { libraryId: 'dushi-nvpin', libraryName: '都市女频', classification: { category: '都市女频', categories: ['都市', '女频'] } },
    { libraryId: 'gudai-nvpin', libraryName: '古代女频', classification: { category: '古代言情', categories: ['古代'] } },
    { libraryId: 'official-starter', libraryName: '通用样板', classification: { category: '', categories: [] } }
  ]
  assert.deepEqual(pickGenreLibraries(libs, ['都市女频', '短篇']), ['dushi-nvpin'])
  assert.deepEqual(pickGenreLibraries(libs, []), [])
  assert.deepEqual(pickGenreLibraries(libs, ['*']), [])
})

/* ─────────── runWorkflow：主编拿书架工具、写手不拿；knowledge 合并进主编单与透明包 ─────────── */

const S48_BEATS = Array.from({ length: 12 }, (_, k) => ({
  i: k + 1,
  treatment: k % 4 === 0 ? '留白' : '陈述',
  feel: '拍 ' + (k + 1) + ' 的读者感受：憋屈压在手上动作里',
  purpose: '拍 ' + (k + 1) + ' 的塑造意义：推进旧账并压住情绪',
  note: '拍 ' + (k + 1) + ' 的写法：具体到物象或动作',
  context: '拍 ' + (k + 1) + ' 的上下文配合：承接前拍并给后拍留钩子'
}))

const STAGE_JSON = {
  S0: { reader: '读者', situation: '处境', wantsToSee: '想看', pov: '我', readerPosition: '当事人', cost: '体面', resonance: [], thrill: [], tears: [], laugh: [], thrillScore: 2, viable: '成立', diagnosis: '诊断' },
  S1: { why: '我一直在想一件具体的事，具体到动作和场景都看得见。', confusion: '为什么人会这样？', wantsToUnderstand: ['弄清'], provenance: 'user-input' },
  S2: { lifeDetails: [{ detail: '一条具体的生活细节，有画面', where: '出处', kind: 'life' }], works: [{ title: '同类', good: '好', bad: '缺' }] },
  S3: { cast: [{ name: '许知意', selfLie: '我以为我放下了' }], antagonist: { name: '程母', hisLogic: '她在守规矩' }, relations: [] },
  'S3.5': { pov: { who: '我', position: '当事人', blindSpot: '看不见' }, addressMap: { 许知意: ['知意'] }, infoGap: [], tricks: [], planSteps: [
    { when: '三年前', what: '把房子过户', evidence: '过户回执', landedAt: '第 1 节' },
    { when: '上周', what: '复印病历', evidence: '病历复印件', landedAt: '第 1 节' },
    { when: '小时候', what: '记账本', evidence: '硬皮账本', landedAt: '第 1 节' }
  ] },
  S4: { beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, function: '第' + (k + 1) + '拍', prop: '物证' + (k + 1), cost: null })), innovation: '新意' },
  'S4.8': { arc: '先压后松', voice: '克制', rubric: ['标准一', '标准二', '标准三'], motifs: [{ item: '账本', turn: '第一次是账，最后一次是证' }], beats: S48_BEATS },
  S6: { archive: '归档', craft: ['品类'], design: ['设计'], novelty: ['新意'] }
}

function stubLlm() {
  return async (prompt, stageId) => {
    if (stageId === 'S5') return '她把钥匙放在桌上。'
    const row = STAGE_JSON[stageId]
    if (row && Array.isArray(row.beats)) {
      const ranges = [...String(prompt).matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
      const range = ranges.length ? ranges[ranges.length - 1] : null
      if (range) {
        const from = Number(range[1])
        const to = Number(range[2])
        return JSON.stringify({ ...row, beats: row.beats.filter((beat) => beat.i >= from && beat.i <= to) })
      }
    }
    return JSON.stringify(row)
  }
}

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), 'os-workflow-knowledge-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

function fakeKnowledgeAdapter({ libraries = [{ id: 'dushi-nvpin', name: '都市女频', enabled: true }], items = CATALOG, docs = null } = {}) {
  const reads = []
  return {
    reads,
    libraries: async () => ({ ok: true, libraries }),
    documents: async () => ({ ok: true, items }),
    read: async ({ libraryId, documentRef }) => {
      reads.push(`${libraryId}:${documentRef}`)
      const hit = docs && docs[`${libraryId}:${documentRef}`]
      if (!hit) return { ok: false, message: '文档读不到' }
      return { ok: true, document: hit }
    }
  }
}

test('OS-318 runWorkflow：主编有 recall_knowledge／read_knowledge，写手没有；知识要点进主编单与透明包（排在「全篇定调」前）', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const seen = { editorTools: [], writerTools: [], editorRecall: null, writerOrderRead: null, editorOrderRead: null }
    const agentComplete = async ({ stageId, messages, tools }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const toolNames = toolMsgs.map((m) => m.name)
      const lastUser = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
      if (stageId === 'S3') return { content: JSON.stringify(STAGE_JSON.S3), toolCalls: [] }
      if (stageId === 'S4') {
        const r = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const rg = r.length ? { from: Number(r[r.length - 1][1]), to: Number(r[r.length - 1][2]) } : null
        return { content: JSON.stringify({ ...STAGE_JSON.S4, beats: rg ? STAGE_JSON.S4.beats.filter((beat) => beat.i >= rg.from && beat.i <= rg.to) : STAGE_JSON.S4.beats }), toolCalls: [] }
      }
      if (stageId === 'S4.8') {
        if (!seen.editorTools.length) seen.editorTools = (tools || []).map((t) => t.function.name)
        if (!seen.editorSystem) seen.editorSystem = String(messages.find((m) => m.role === 'system')?.content || '')
        const ranges = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const range = ranges.length ? { from: Number(ranges[ranges.length - 1][1]), to: Number(ranges[ranges.length - 1][2]) } : { from: 1, to: 12 }
        if (!toolNames.includes('recall_knowledge')) {
          return { content: '', toolCalls: [{ id: 'k1', name: 'recall_knowledge', arguments: JSON.stringify({ query: '劳动仲裁 竞业' }) }] }
        }
        if (!seen.editorRecall) {
          seen.editorRecall = JSON.parse(toolMsgs.find((m) => m.name === 'recall_knowledge').content)
        }
        if (!toolNames.includes('read_knowledge')) {
          return { content: '', toolCalls: [{ id: 'k2', name: 'read_knowledge', arguments: JSON.stringify({ libraryId: 'dushi-nvpin', documentRef: 'changshi.md' }) }] }
        }
        if (!seen.editorRead) seen.editorRead = toolMsgs.find((m) => m.name === 'read_knowledge').content
        const knowledge = range.from === 1
          ? [{ libraryId: 'dushi-nvpin', documentRef: 'changshi.md', title: '都市女频 · 高频硬常识与硬伤清单', points: ['劳动仲裁要先申请仲裁再诉讼'], revision: 'abc123' }]
          : [{ libraryId: 'dushi-nvpin', documentRef: 'changshi.md', title: '都市女频 · 高频硬常识与硬伤清单', points: ['竞业补偿不得低于工资三分之一'] }]
        return { content: JSON.stringify({
          arc: '先压后松', voice: '克制',
          rubric: ['标准一', '标准二', '标准三'],
          motifs: [{ item: '账本', turn: '第一次是账，最后一次是证' }],
          knowledge,
          beats: S48_BEATS.filter((beat) => beat.i >= range.from && beat.i <= range.to)
        }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') return { content: JSON.stringify({ fixes: [], summary: '无矛盾' }), toolCalls: [] }
      if (stageId === 'S5') {
        if (!seen.writerTools.length) seen.writerTools = (tools || []).map((t) => t.function.name)
        if (!toolNames.includes('read_editor_order')) {
          return { content: '', toolCalls: [{ id: 'w1', name: 'read_editor_order', arguments: '{}' }, { id: 'w2', name: 'check_draft', arguments: JSON.stringify({ text: '她把钥匙放在桌上。' }) }] }
        }
        seen.writerOrderRead = toolMsgs.find((m) => m.name === 'read_editor_order').content
        return { content: '1、\n\n她把过户回执、病历复印件和硬皮账本一起放进袋子里，又把钥匙放在桌上。', toolCalls: [] }
      }
      return { content: JSON.stringify(STAGE_JSON[stageId] || {}), toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push(md); return { ref: '001-未命名.透明交付.md' } }
    }
    const knowledge = fakeKnowledgeAdapter({
      docs: { 'dushi-nvpin:changshi.md': { title: '都市女频 · 高频硬常识与硬伤清单', text: '劳动仲裁：先申请仲裁，再诉讼。'.repeat(200), tags: ['常识', '法律'] } }
    })
    const out = await runWorkflow({
      root, bookId: 'os318', input: { idea: '撤离' }, llm: async () => '{}', agentComplete, craft, writers, knowledge,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    // 1）工具：主编有两把知识库工具；写手没有
    assert.ok(seen.editorTools.includes('recall_knowledge'), '主编应有 recall_knowledge：' + seen.editorTools.join(','))
    assert.ok(seen.editorTools.includes('read_knowledge'), '主编应有 read_knowledge')
    assert.equal(seen.writerTools.includes('recall_knowledge'), false, '写手不查资料：没有 recall_knowledge')
    assert.equal(seen.writerTools.includes('read_knowledge'), false, '写手不查资料：没有 read_knowledge')
    // 2）两段式：recall 只给摘要（有 excerpt 无 text）；read 才给原文（分段）
    const hit = seen.editorRecall.hits[0]
    assert.equal(hit.libraryId, 'dushi-nvpin')
    assert.equal(hit.documentRef, 'changshi.md')
    assert.equal('text' in hit, false, 'recall 只给摘要')
    assert.ok(typeof hit.excerpt === 'string' && hit.excerpt.length > 0)
    assert.ok(seen.editorRead.includes('劳动仲裁'))
    assert.match(seen.editorRead, /"hasMore":true/u, '长文分段：第一次没读完给 nextOffset')
    assert.match(seen.editorRead, /"nextOffset":\d+/u)
    // 3）knowledge 四发合并去重、points 合并；写手从 read_editor_order 读到它
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.knowledge.length, 1)
    assert.deepEqual(rhythm.knowledge[0].points, ['劳动仲裁要先申请仲裁再诉讼', '竞业补偿不得低于工资三分之一'])
    assert.equal(rhythm.knowledge[0].revision, 'abc123')
    assert.match(seen.writerOrderRead, /changshi\.md/u, '写手从 read_editor_order 读到主编备的资料')
    assert.match(seen.writerOrderRead, /劳动仲裁要先申请仲裁再诉讼/u, '写手读到的是要点（主编写进主编单的）')
    // 4）透明包：她翻过什么书收进附录 A（OS-329 主文只留大纲与逐拍细单）；record.transparency.knowledge 有过程与要点
    const md = transparent[0]
    const atBooks = md.indexOf('### 她翻过什么书（知识库：主编查好书交给写手）')
    const atAppendix = md.indexOf('## 附录 A · 作家人格、查书、笔记与执行轨迹')
    assert.ok(atBooks > 0, '透明包要有她翻过什么书一节')
    assert.ok(atAppendix > 0 && atBooks > atAppendix, '她翻过什么书收在附录 A')
    assert.match(md, /翻书架\("劳动仲裁 竞业"\) → dushi-nvpin:changshi\.md/u)
    assert.match(md, /读《都市女频 · 高频硬常识与硬伤清单》/u)
    assert.match(md, /劳动仲裁要先申请仲裁再诉讼/u)
    const tk = out.record.transparency.knowledge
    assert.equal(tk.available, true)
    assert.equal(tk.calls.length, 2)
    assert.equal(tk.notes.length, 1)
    // 5）审计留痕：主编 toolManifest 含两把知识库工具
    const editorAudit = out.record.process.agents.editor
    assert.ok(editorAudit.toolManifest.includes('recall_knowledge'))
    assert.ok(editorAudit.toolManifest.includes('read_knowledge'))
  })
})

test('OS-318 runWorkflow：没装库／知识库不可用——不列知识库工具、不写「她翻过什么书」、流水线照常 done', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const toolNamesSeen = []
    const seen = {}
    const agentComplete = async ({ stageId, messages, tools }) => {
      const list = (tools || []).map((t) => t.function.name)
      if (!seen[stageId]) { seen[stageId] = true; toolNamesSeen.push({ stageId, list }) }
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const toolNames = toolMsgs.map((m) => m.name)
      const lastUser = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
      if (stageId === 'S3') return { content: JSON.stringify(STAGE_JSON.S3), toolCalls: [] }
      if (stageId === 'S4') {
        const r = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const rg = r.length ? { from: Number(r[r.length - 1][1]), to: Number(r[r.length - 1][2]) } : null
        return { content: JSON.stringify({ ...STAGE_JSON.S4, beats: rg ? STAGE_JSON.S4.beats.filter((beat) => beat.i >= rg.from && beat.i <= rg.to) : STAGE_JSON.S4.beats }), toolCalls: [] }
      }
      if (stageId === 'S4.8') {
        const ranges = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const range = ranges.length ? { from: Number(ranges[ranges.length - 1][1]), to: Number(ranges[ranges.length - 1][2]) } : { from: 1, to: 12 }
        return { content: JSON.stringify({
          arc: '先压后松', voice: '克制', rubric: ['一', '二', '三'], motifs: [{ item: '账本', turn: '收住' }],
          beats: S48_BEATS.filter((beat) => beat.i >= range.from && beat.i <= range.to)
        }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') return { content: JSON.stringify({ fixes: [], summary: '无矛盾' }), toolCalls: [] }
      if (stageId === 'S5') {
        if (!toolNames.includes('read_editor_order')) return { content: '', toolCalls: [{ id: 'w1', name: 'read_editor_order', arguments: '{}' }, { id: 'w2', name: 'check_draft', arguments: JSON.stringify({ text: '她把钥匙放在桌上。' }) }] }
        return { content: '1、\n\n她把钥匙放在桌上。', toolCalls: [] }
      }
      return { content: JSON.stringify(STAGE_JSON[stageId] || {}), toolCalls: [] }
    }
    const writers = {
      hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push(md); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os318-empty', input: { idea: '撤离' }, llm: async () => '{}', agentComplete, craft, writers,
      knowledge: fakeKnowledgeAdapter({ libraries: [] }),
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const editorTools = toolNamesSeen.find((row) => row.stageId === 'S4.8').list
    assert.equal(editorTools.includes('recall_knowledge'), false, '没装库不列知识库工具')
    assert.equal(editorTools.includes('read_knowledge'), false)
    const writerTools = toolNamesSeen.find((row) => row.stageId === 'S5').list
    assert.equal(writerTools.includes('recall_knowledge'), false)
    assert.equal(transparent[0].includes('她翻过什么书'), false, '没查过书不写这一节')
    assert.equal(out.record.transparency.knowledge.available, false)
    assert.equal(out.record.transparency.knowledge.notes.length, 0)
  })
})

test('OS-318 生产调用点：临时 daemon 下 invokeEndpoint 分派 knowledgeDocumentsGet 拿目录、knowledgeDocumentGet 读原文', async () => {
  await withTempDaemon(async (fixture) => {
    const catalog = await HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', fixture.root, {}, fixture.env)
    assert.equal(catalog.ok, true, JSON.stringify(catalog))
    assert.ok(Array.isArray(catalog.items), '目录端点返回 items 数组')
    assert.ok(catalog.items.length >= 1, '已登记库有篇目')
    assert.ok(catalog.items.some((item) => item.libraryId && item.documentRef), '条目带 libraryId/documentRef')
    const first = catalog.items[0]
    const doc = await HOST_TOOLS.invokeEndpoint('knowledgeDocumentGet', fixture.root, { libraryId: first.libraryId, documentRef: first.documentRef }, fixture.env)
    assert.equal(doc.ok, true, JSON.stringify(doc))
    assert.ok(typeof doc.document.text === 'string' && doc.document.text.length > 0, '读到原文')
    const unknown = await HOST_TOOLS.invokeEndpoint('knowledgeLibrariesGet', fixture.root, {}, fixture.env)
    assert.equal(unknown.ok, false, '白名单外的端点仍拒分派')
    assert.equal(unknown.code, 'INVALID_ENTRY')
  }, { knowledge: true })
})

test('OS-318 默认定义：S4.8 要求查资料写进 knowledge，S5 写明资料主编已备好、写手不查', () => {
  const s48 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S4.8')
  const s5 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S5')
  assert.match(s48.prompt, /查资料（OS-318）：资料由主编备好，写手照单使用/u)
  assert.match(s48.prompt, /recall_knowledge/u)
  assert.match(s48.prompt, /read_knowledge/u)
  assert.match(s48.prompt, /"knowledge":\[\{"libraryId"/u)
  assert.match(s5.prompt, /资料主编已备好/u)
  assert.match(s5.prompt, /按主编单与拍表写/u)
})
