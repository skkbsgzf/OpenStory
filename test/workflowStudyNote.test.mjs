/**
 * OS-319c：读书笔记／赏析／理论（write_study_note）验收。
 * 夹具一律临时库；不碰作者真库、真实 LOCALAPPDATA 与 8807。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorkflow } from '../src/host/workflowRunner.mjs'
import { PERSONA_LIMITS } from '../src/modules/persona/index.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const craft = craftCapability['craft.workflow']
const charLen = (value) => Array.from(String(value ?? '')).length

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), 'os319c-study-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

test('OS-319c 1–6：write_study_note 工具边界／落盘／回流召回／透明包／限幅／稳定 docId', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os319c-study', name: '读书笔记', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
      ]
    }
    const seen = {}
    const agentComplete = async ({ stageId, messages, tools }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const names = toolMsgs.map((m) => m.name)
      if (stageId === 'S4.8') {
        seen.editorTools = (tools || []).map((t) => t.function.name)
        seen.editorSchemas = tools || []
        seen.editorTurn = (seen.editorTurn || 0) + 1
        if (seen.editorTurn === 1) {
          return {
            content: '',
            toolCalls: [
              { id: 'k0', name: 'recall_knowledge', arguments: JSON.stringify({ query: '体面 菜市场', limit: 2 }) },
              { id: 'e0', name: 'recall_persona', arguments: JSON.stringify({ query: '深夜 便利店 灯', limit: 2 }) },
              { id: 'e1', name: 'write_study_note', arguments: JSON.stringify({
                title: '关于体面的笔记', body: '她把零钱一张张抹平，这是她最后的自尊；白描比抒情更准。',
                kind: 'note', tags: ['体面', '菜市场']
              }) },
              { id: 'e2', name: 'write_study_note', arguments: JSON.stringify({
                title: '一次超长笔记', body: '长'.repeat(PERSONA_LIMITS.section + 50),
                kind: 'appreciation', tags: ['截断'], from: ['m_sense_3']
              }) }
            ]
          }
        }
        if (seen.editorTurn === 2) {
          seen.noteResults = toolMsgs.filter((m) => m.name === 'write_study_note').map((m) => JSON.parse(m.content))
          return { content: '', toolCalls: [
            { id: 'e3', name: 'recall_persona', arguments: JSON.stringify({ query: '体面 菜市场', kind: 'study', limit: 3 }) }
          ] }
        }
        const recalls = toolMsgs.filter((m) => m.name === 'recall_persona')
        seen.studyRecall = JSON.parse(recalls[recalls.length - 1].content)
        return { content: JSON.stringify({
          arc: '收住', voice: '克制', rubric: ['一'], motifs: [],
          beats: [{ i: 1, treatment: '陈述', feel: '感受', purpose: '立人', note: '写', context: '承接' }]
        }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') return { content: JSON.stringify({ fixes: [], summary: '无矛盾' }), toolCalls: [] }
      if (stageId === 'S5') {
        seen.writerTools = (tools || []).map((t) => t.function.name)
        if (!names.includes('read_context')) return { content: '', toolCalls: [{ id: 'w0', name: 'read_context', arguments: '{"scope":"order"}' }] }
        if (!names.includes('check_draft')) return { content: '', toolCalls: [{ id: 'w1', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把门打开。' }) }] }
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const knowledge = {
      libraries: async () => ({ ok: true, libraries: [{ id: 'k', enabled: true }] }),
      documents: async () => ({ ok: true, items: [] }),
      read: async () => ({ ok: true, document: {} })
    }
    const out = await runWorkflow({
      root, bookId: 'os319c', input: { idea: '开门' },
      llm: async () => '{}', agentComplete, craft, definition, writers, knowledge,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))

    // ── 验收点 1：工具边界──
    assert.ok(seen.editorTools.includes('write_study_note'), '主编工具清单含 write_study_note')
    assert.equal(seen.writerTools.includes('write_study_note'), false, '写手工具面不得有 write_study_note')
    const editorManifest = out.record.process.agents.editor.toolManifest
    const writerManifest = out.record.process.agents.writer.toolManifest
    assert.ok(editorManifest.includes('write_study_note'), '主编 manifest 含 write_study_note')
    assert.equal(writerManifest.includes('write_study_note'), false, '写手 manifest 不含 write_study_note')
    const schema = seen.editorSchemas.find((t) => t.function.name === 'write_study_note').function
    assert.deepEqual(schema.parameters.required, ['title', 'body'])
    assert.match(schema.description, /把读到的、看到的、想清楚的记下来/u, '工具描述按她的人格口吻，不写硬阈值')

    // ── 验收点 2：落盘（front matter＋changelog）──
    const notes = seen.noteResults
    assert.equal(notes.length, 2, '同 run 两次写都成功')
    assert.equal(notes[0].ok, true)
    assert.match(notes[0].file, /^\.openstory\/persona\/xiaoman\/study\/study_[^/]+\.md$/u)
    assert.ok(Array.isArray(notes[0].from) && notes[0].from.length > 0, 'from 指回本次翻过的记忆 id')
    assert.deepEqual(notes[1].from, ['m_sense_3'], '显式 from 原样落盘')
    const raw = await readFile(join(root, ...notes[0].file.split('/')), 'utf8')
    assert.match(raw, /^---\n/u, 'front matter 起始')
    assert.match(raw, /owner: persona:xiaoman/u)
    assert.match(raw, /kind: study/u)
    assert.ok(raw.includes('runId: ' + out.record.runId), 'runId 是本次 runId')
    assert.match(raw, /from: \[/u)
    assert.match(raw, /revision: 1/u)
    const logDir = join(root, '.openstory', 'log', '人格')
    const logFiles = await readdir(logDir)
    const logRaw = (await Promise.all(logFiles.map((f) => readFile(join(logDir, f), 'utf8')))).join('\n')
    assert.match(logRaw, /study_/u, 'recordChange 落 .openstory/log/人格/')
    assert.match(logRaw, /"module":"人格"/u)

    // ── 验收点 3：同 run 内回流召回 ──
    const hitIds = (seen.studyRecall.hits || []).map((h) => h.id)
    assert.ok(hitIds.includes(notes[0].id) || hitIds.includes(notes[1].id), 'recall_persona 命中刚写的 study 笔记：' + hitIds.join(','))
    for (const hit of seen.studyRecall.hits) {
      assert.deepEqual(Object.keys(hit).sort(), ['digest', 'id', 'kind', 'tags', 'title', 'use'], '命中保持既有字段形状且不暴露 score')
      assert.ok(charLen(hit.digest) <= PERSONA_LIMITS.recallHit, 'digest ≤ PERSONA_LIMITS.recallHit')
      assert.equal(hit.kind, 'study', 'kind: study 硬过滤生效')
    }
    const writeCalls = out.record.transparency.persona.calls.filter((c) => c.tool === 'write_study_note')
    assert.equal(writeCalls.length, 2, 'write_study_note 调用汇总进 personaCalls')

    // ── 验收点 4：透明包「她写过什么笔记」节与顺序 ──
    const studyNotes = out.record.transparency.studyNotes
    assert.ok(Array.isArray(studyNotes) && studyNotes.length === 2, 'record.transparency.studyNotes 汇总本次笔记')
    assert.equal(studyNotes[0].kind, 'note')
    assert.ok(Array.isArray(studyNotes[0].from) && studyNotes[0].from.length > 0)
    assert.ok(studyNotes[0].file && studyNotes[0].revision >= 1)
    const md = transparent[0].md
    const atBooks = md.indexOf('### 她翻过什么书')
    const atStudy = md.indexOf('### 她写过什么笔记')
    const atAppendix = md.indexOf('## 附录 A · 作家人格、查书、笔记与执行轨迹')
    assert.ok(atBooks > 0 && atStudy > 0 && atAppendix > 0, '三节都在透明包里')
    assert.ok(atAppendix < atBooks && atBooks < atStudy, '查书与笔记收在附录 A，笔记节排在「她翻过什么书」之后')
    assert.match(md, /关于体面的笔记/u, '透明包列标题')
    assert.match(md, /来自 [^\n]+/u, '透明包列 from／要点')

    // ── 验收点 5：限幅 ──
    assert.equal(notes[0].truncated, undefined, '短笔记不截断')
    assert.equal(notes[1].truncated, true, '超长笔记返回 truncated: true')
    const longRaw = await readFile(join(root, ...notes[1].file.split('/')), 'utf8')
    const longBody = longRaw.split('\n---\n\n')[1] || ''
    assert.ok(charLen(longBody.trim()) <= PERSONA_LIMITS.section, '落盘正文 ≤ 复用 section 的上限')
    assert.ok(longBody.includes('…'), '截断带尾注')

    // ── 验收点 5：docId 稳定合法、同 run 多次写不互相覆盖 ──
    assert.notEqual(notes[0].id, notes[1].id)
    for (const note of notes) assert.match(note.id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u)
    const files = await readdir(join(root, '.openstory', 'persona', 'xiaoman', 'study'))
    assert.equal(files.filter((f) => f.endsWith('.md')).length, 2, '两篇各自落盘，未互相覆盖')
  })
})
