/**
 * OS-336：工具面收口——写手 read_context 四合一、主编 read_context（原 read_story_state）、read_skill 退役、
 * 人格声明按角色过滤（写手不再每轮报主编专属工具「宿主没有」）、S3 name 结构只留姓名。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorkflow } from '../src/host/workflowRunner.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const def = {
  spec: 'openstory.workflow-def@1', id: 'os336', name: '工具收口', version: 1,
  stages: [
    { id: 'S3', label: '人物', score: 'none', prompt: '写人物 JSON' },
    { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', prompt: '定调' },
    { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
  ]
}

test('OS-336：S3 的 name 只留姓名，括号里的说明并入 alias', async () => {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os336-name-'))
  const root = join(base, 'lib'); await mkdir(root, { recursive: true })
  try {
    const llm = async () => JSON.stringify({
      cast: [{ name: '沈砚（册上无名，靶榜上只有编号）', alias: '', selfLie: '我不弱', voice: '话少', actionHabit: '挽袖口', standing: '外门靶子', state: '带伤' }],
      antagonist: { name: '裴虚谷（首席）', hisLogic: '剑不该有瑕疵' },
      relations: [{ from: '沈砚', to: '裴虚谷', type: '旧账' }]
    })
    const out = await runWorkflow({
      root, bookId: 'b-name', input: { idea: '断剑' }, llm, craft: craftCapability['craft.workflow'],
      definition: { spec: 'openstory.workflow-def@1', id: 'os336-s3', name: 'S3', stages: [{ id: 'S3', label: '人物', score: 'none', prompt: '写人物 JSON' }], thresholds: {} },
      thresholds: { maxAttempts: 1, maxRounds: 1, deadlineMs: 60000, tokenBudget: 1000000 }
    })
    assert.equal(out.ok, true)
    const s3 = out.record.stages.find((s) => s.id === 'S3').output
    assert.equal(s3.cast[0].name, '沈砚')
    assert.equal(s3.cast[0].alias, '册上无名，靶榜上只有编号')
    assert.equal(s3.antagonist.name, '裴虚谷')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-336：写手 read_context 四 scope 都可用；read_skill 已退役；写手清单不报主编专属人格工具', async () => {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os336-tools-'))
  const root = join(base, 'lib'); await mkdir(root, { recursive: true })
  const seen = {}
  try {
    const llm = async (prompt, stageId) => {
      if (stageId === 'S3') return JSON.stringify({
        cast: [{ name: '沈砚', alias: '靶十七', selfLie: '我不弱', voice: '话少', actionHabit: '挽袖口', standing: '外门靶子', state: '带伤' }],
        antagonist: { name: '裴虚谷', hisLogic: '剑不该有瑕疵' },
        relations: []
      })
      return '{}'
    }
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S4.8') {
        if (!toolMsgs.some((m) => m.name === 'read_context')) {
          return { content: '', toolCalls: [{ id: 'e0', name: 'read_context', arguments: '{"id":"S3"}' }] }
        }
        return { content: JSON.stringify({ arc: '收住', voice: '克制', rubric: ['一'], beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写', context: '承接' }] }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        const called = (scope) => toolMsgs.filter((m) => m.name === 'read_context').length > 0 && JSON.parse(toolMsgs.find((m) => m.name === 'read_context').content || '{}')
        if (!toolMsgs.some((m) => m.name === 'read_context')) {
          return { content: '', toolCalls: [{ id: 'w1', name: 'read_context', arguments: '{}' }] }
        }
        if (toolMsgs.filter((m) => m.name === 'read_context').length === 1) {
          seen.order = JSON.parse(toolMsgs[0].content)
          return { content: '', toolCalls: [
            { id: 'w2', name: 'read_context', arguments: '{"scope":"beats","from":1,"to":1}' },
            { id: 'w3', name: 'read_context', arguments: '{"scope":"facts"}' },
            { id: 'w4', name: 'read_context', arguments: '{"scope":"previous"}' }
          ] }
        }
        const by = (scope) => JSON.parse(toolMsgs.find((m) => m.name === 'read_context' && String(m.content).includes('"' + scope + '"'))?.content || '{}')
        seen.beats = JSON.parse(toolMsgs.find((m) => m.name === 'read_context' && String(m.content).includes('"beats"') && !String(m.content).includes('"from":"read_context"'))?.content || '{}')
        seen.facts = JSON.parse(toolMsgs.find((m) => m.name === 'read_context' && String(m.content).includes('"scope":"facts"'))?.content || '{}')
        seen.previous = JSON.parse(toolMsgs.find((m) => m.name === 'read_context' && String(m.content).includes('"text"'))?.content || '{}')
        seen.byText = by
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const out = await runWorkflow({
      root, bookId: 'b-tools', input: { idea: '断剑' }, llm, agentComplete, craft: craftCapability['craft.workflow'], definition: def,
      thresholds: { maxRounds: 1, maxAttempts: 1, deadlineMs: 60000, tokenBudget: 1000000 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.ok(seen.order && typeof seen.order === 'object', 'scope=order 有切片')
    assert.ok(Array.isArray(seen.beats.beats), 'scope=beats 回拍表')
    assert.equal(seen.facts.from, 'read_context')
    assert.equal(seen.facts.scope, 'facts')
    assert.equal(typeof seen.previous.text, 'string', 'scope=previous 回前文')
    const writerManifest = out.record.process.agents.writer.toolManifest
    assert.ok(writerManifest.includes('read_context'))
    assert.equal(writerManifest.includes('read_persona'), false)
    assert.equal(writerManifest.includes('read_skill'), false)
    const editorManifest = out.record.process.agents.editor.toolManifest
    assert.ok(editorManifest.includes('read_context'))
    assert.equal(editorManifest.includes('read_skill'), false)
    const writerWarnings = out.record.transparency?.toolBelonging?.writer || []
    assert.equal(writerWarnings.some((line) => String(line).includes('宿主没有')), false, '写手不报主编专属人格工具「宿主没有」')
    // 工具名在旧清单里彻底退场
    assert.equal(writerManifest.includes('read_editor_order'), false)
    assert.equal(writerManifest.includes('read_beats'), false)
    assert.equal(writerManifest.includes('read_story_facts'), false)
    assert.equal(writerManifest.includes('read_previous_sections'), false)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
