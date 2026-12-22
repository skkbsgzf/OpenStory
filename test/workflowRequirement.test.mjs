/** OS-320a：需求模板（占位符）＋主编单本节切片的纯函数与真 run 投影。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  REQUIREMENT_SLOT_RE, READ_ORDER_SLICE_VERSION,
  renderRequirementTemplate, sectionSliceOf, WRITER_SECTION_TEMPLATE
} from '../src/protocol/workflowRequirement.mjs'
import { runWorkflow } from '../src/host/workflowRunner.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const craft = craftCapability['craft.workflow']

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), 'os320a-req-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

test('OS-320a 模板：全占位符替换、重复占位符、数组/对象 JSON、缺键抛错含占位符名', () => {
  assert.equal(REQUIREMENT_SLOT_RE.global, true)
  assert.equal(renderRequirementTemplate('第 {{part}} 节，拍 {{from}}–{{to}}', { part: 3, from: 4, to: 9 }), '第 3 节，拍 4–9')
  // 重复占位符重复替换；带空白的占位符也认；其它字符逐字保留。
  assert.equal(renderRequirementTemplate('{{x}} + {{ x }} = {{x}}！', { x: '甲' }), '甲 + 甲 = 甲！')
  // 数组/对象走 JSON.stringify，值 '' 合法。
  assert.equal(renderRequirementTemplate('{{list}}|{{obj}}|{{empty}}', { list: [1, 2], obj: { a: 1 }, empty: '' }), '[1,2]|{"a":1}|')
  // 缺键 / null / undefined 都算缺失，错误信息带占位符名。
  assert.throws(() => renderRequirementTemplate('缺 {{missing}}', {}), (err) => err instanceof TypeError && /\{\{missing\}\}/u.test(err.message))
  assert.throws(() => renderRequirementTemplate('{{part}}/{{total}}', { part: 1 }), (err) => err instanceof TypeError && /\{\{total\}\}/u.test(err.message))
  assert.throws(() => renderRequirementTemplate('{{x}}', { x: null }), /\{\{x\}\}/u)
  assert.throws(() => renderRequirementTemplate('{{x}}', { x: undefined }), /\{\{x\}\}/u)
})

test('OS-320a 模板：写手委派模板首行正则可匹配，渲染后无 {{ 残留、空 hint 不产空行', () => {
  // OS-320b：targetNote 是正向的量提示（旧字数文案已退场），这里只验占位符替换本身。
  const slots = { part: 18, total: 18, from: 12, to: 12, targetNote: '，把这一节写成一小段能读下去的正文。', hint: '' }
  const text = renderRequirementTemplate(WRITER_SECTION_TEMPLATE, slots)
  assert.match(text, /【写手任务 第 18\/18 节】覆盖拍 12–12/u)
  assert.match(text, /请自行调用工具取上下文/u)
  assert.match(text, /先写草稿：写完可以调 check_draft 看一眼读数（只作观察，不设门槛）/u)
  assert.equal(text.includes('发现问题就改稿'), false, 'OS-320e：委派模板不再逼写手反复改到通过')
  assert.match(text, /只交正文：第一行只写小节号「18、」/u)
  assert.equal(text.includes('{{'), false, '无残留占位符')
  assert.equal(text.includes('\n\n'), false, '空 hint 不产生空行')
  assert.equal(text.endsWith('\n'), false, '空 hint 不产生尾随空行')
  // 有 hint 时自带前导换行、另起一行，且不出现空行。
  const withHint = renderRequirementTemplate(WRITER_SECTION_TEMPLATE, { ...slots, hint: '\n【上一轮的问题，这次修掉】改掉重复动作' })
  assert.match(withHint, /\n【上一轮的问题，这次修掉】改掉重复动作$/u)
  assert.equal(withHint.includes('\n\n'), false)
})

test('OS-320a sectionSliceOf：只含区间内 beats/plan.beats，保留全篇 intent/arc/voice/rubric/motifs/knowledge', () => {
  const order = {
    arc: '前松后紧', voice: '克制',
    intent: { why: '想讲退租那天的体面', thesis: '账清了人才能走', cuts: ['不写争吵'] },
    // OS-320c：选题与人格分析随切片整段下发，不进 beats 过滤。
    topic: { title: '退还钥匙那天', angle: '从擦干净的三处动作切入', whyNow: '搬离季', reader: '合租散场的女性', promise: '留住体面' },
    personaAnalysis: { stance: '体面是最后的自尊', taste: '喜欢具体的手上动作', refuse: '把情绪写成旁白', why: '她想写普通人的体面' },
    // OS-329：她真用上人格工具时的一两句（旧四格字段保留兼容）。
    personaNote: '她嫌那句解释太完整，让把话咽回去。',
    // OS-331：新概念首现清单整段下发，不按拍过滤。
    concepts: [{ term: '靶', beat: 1, impression: '被宗门当试剑石用的人', method: '一眼可见的物象' }],
    plan: {
      shape: '两口气', exit: '停在关门上',
      beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, mood: '拍' + (k + 1) + '的情绪' })),
      // OS-321：编排层整段下发，写手读得到每节功能与交接，不按拍过滤。
      parts: [{ from: 1, to: 6, function: '立处境与第一次挫', turn: '平→憋', handoff: '把糊照片交给下一节' }]
    },
    beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, note: '拍' + (k + 1) + '的写法' })),
    rubric: ['物证先于情绪'], motifs: [{ item: '账本', turn: '从账到证' }],
    knowledge: [{ documentRef: 'changshi.md', points: ['劳动仲裁先仲裁再诉讼'] }]
  }
  const slice = sectionSliceOf(order, { from: 3, to: 5 })
  assert.equal(slice.sliceVersion, READ_ORDER_SLICE_VERSION)
  assert.deepEqual(slice.section, { from: 3, to: 5 })
  assert.deepEqual(slice.beats.map((b) => b.i), [3, 4, 5])
  assert.deepEqual(slice.plan.beats.map((b) => b.i), [3, 4, 5])
  assert.equal(slice.beats.some((b) => b.i === 2 || b.i === 6), false, '不夹带区间外拍')
  assert.deepEqual(slice.intent, order.intent)
  assert.deepEqual(slice.topic, order.topic, '选题整段进切片（不按拍过滤）')
  assert.deepEqual(slice.personaAnalysis, order.personaAnalysis, '旧 personaAnalysis 整段进切片（兼容）')
  assert.equal(slice.personaNote, order.personaNote, 'OS-329 personaNote 整段进切片（不按拍过滤）')
  assert.deepEqual(slice.concepts, order.concepts, 'OS-331 概念首现清单整段进切片（不按拍过滤）')
  assert.equal(slice.arc, '前松后紧')
  assert.equal(slice.voice, '克制')
  assert.equal(slice.plan.shape, '两口气')
  assert.equal(slice.plan.exit, '停在关门上')
  assert.deepEqual(slice.plan.parts, order.plan.parts, '编排层整段进切片（不按拍过滤）')
  assert.deepEqual(slice.rubric, order.rubric)
  assert.deepEqual(slice.motifs, order.motifs)
  assert.deepEqual(slice.knowledge, order.knowledge)
  // 空输入也回稳定形状，不补假内容。
  const empty = sectionSliceOf(null, {})
  assert.deepEqual(empty, {
    sliceVersion: 1, section: { from: null, to: null }, intent: null, arc: '', voice: '',
    plan: { shape: '', exit: '', beats: [], parts: [] }, beats: [], rubric: [], motifs: [], knowledge: [],
    // OS-320c／OS-329／OS-331：topic / personaNote / concepts（新）与 personaAnalysis（旧）都在切片里；缺省给 null／''／[]。
    topic: null, personaNote: '', personaAnalysis: null, concepts: []
  })
})

test('OS-320a 真 run：write 每节 read_editor_order 只拿本节切片，保留 knowledge 与全篇 intent', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320a-slice', name: '本节切片', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 2, prompt: '写' }
      ]
    }
    const orderReads = []
    const rhythm = {
      arc: '前松后紧', voice: '克制',
      intent: { why: '想讲退租那天的体面', thesis: '账清了才能走', cuts: [] },
      plan: {
        shape: '两口气', exit: '停在关门上',
        beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, mood: '拍' + (k + 1) + '情绪' }))
      },
      beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, note: '拍' + (k + 1) + '写法' })),
      rubric: ['物证先于情绪'], motifs: [{ item: '账本', turn: '从账到证' }],
      knowledge: [{ documentRef: 'changshi.md', title: '常识', points: ['劳动仲裁先仲裁再诉讼'] }]
    }
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S4.8') return { content: JSON.stringify(rhythm), toolCalls: [] }
      if (stageId === 'S5') {
        if (!toolMsgs.some((m) => m.name === 'read_editor_order')) {
          return { content: '', toolCalls: [{ id: 'o1', name: 'read_editor_order', arguments: '{}' }] }
        }
        const read = toolMsgs.find((m) => m.name === 'read_editor_order')
        if (!orderReads.includes(read.content)) orderReads.push(read.content)
        if (!toolMsgs.some((m) => m.name === 'check_draft')) {
          return { content: '', toolCalls: [{ id: 'c1', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把门打开。' }) }] }
        }
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-x.md', hash: 'h' }),
      writeTransparency: async () => ({ ref: '001-x.透明交付.md' })
    }
    const out = await runWorkflow({
      root, bookId: 'os320a-slice', input: { idea: '撤离' }, definition,
      llm: async () => '{}', agentComplete, craft, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(orderReads.length, 2, '两节各读一次主编单')
    const slices = orderReads.map((row) => JSON.parse(row))
    assert.equal(slices[0].sliceVersion, 1)
    assert.deepEqual(slices[0].beats.map((b) => b.i), [1, 2, 3, 4, 5, 6])
    assert.deepEqual(slices[1].beats.map((b) => b.i), [7, 8, 9, 10, 11, 12])
    assert.deepEqual(slices[0].plan.beats.map((b) => b.i), [1, 2, 3, 4, 5, 6])
    assert.deepEqual(slices[1].plan.beats.map((b) => b.i), [7, 8, 9, 10, 11, 12])
    assert.equal(slices[0].order, undefined, '不再返回整份 order')
    assert.equal(slices[0].intent.why, '想讲退租那天的体面')
    assert.equal(slices[0].knowledge[0].documentRef, 'changshi.md', '切片保留 knowledge')
    assert.equal(slices[0].knowledge[0].points[0], '劳动仲裁先仲裁再诉讼')
  })
})

test('OS-320a 验收点 4：同一次 run 18 节各读一次切片——第 1 节只含拍 1、第 18 节只含拍 12', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320a-18', name: '十八节切片', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 18, prompt: '写' }
      ]
    }
    const sliceReads = []
    const rhythm = {
      arc: '收住', voice: '克制',
      beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, note: '拍' + (k + 1) + '写法' })),
      plan: { shape: '一口气', exit: '停在动作', beats: Array.from({ length: 12 }, (_, k) => ({ i: k + 1, mood: '拍' + (k + 1) })) },
      rubric: [], motifs: [], knowledge: []
    }
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S4.8') return { content: JSON.stringify(rhythm), toolCalls: [] }
      if (stageId === 'S5') {
        if (!toolMsgs.some((m) => m.name === 'read_editor_order')) {
          return { content: '', toolCalls: [{ id: 'o1', name: 'read_editor_order', arguments: '{}' }] }
        }
        if (!toolMsgs.some((m) => m.name === 'check_draft')) {
          sliceReads.push(toolMsgs.find((m) => m.name === 'read_editor_order').content)
          return { content: '', toolCalls: [{ id: 'c1', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把门打开。' }) }] }
        }
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-x.md', hash: 'h' }),
      writeTransparency: async () => ({ ref: '001-x.透明交付.md' })
    }
    const out = await runWorkflow({
      root, bookId: 'os320a-18', input: { idea: '撤离' }, definition,
      llm: async () => '{}', agentComplete, craft, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(sliceReads.length, 18, '18 节各读一次')
    const first = JSON.parse(sliceReads[0])
    const last = JSON.parse(sliceReads[17])
    assert.deepEqual(first.beats.map((b) => b.i), [1], '第 1 节只含拍 1')
    assert.deepEqual(last.beats.map((b) => b.i), [12], '第 18 节只含拍 12')
    assert.deepEqual(first.plan.beats.map((b) => b.i), [1])
    assert.deepEqual(last.plan.beats.map((b) => b.i), [12])
  })
})
