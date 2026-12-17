/** OS-319b：工具归属翻译纯函数（零 I/O）。跑法：node --test test/workflowToolBelonging.test.mjs */
import test from 'node:test'
import assert from 'node:assert/strict'
import { translateToolBelonging, declaredToolNames, toolManifestFor } from '../src/host/workflowToolBelonging.mjs'

test('人格声明 ∩ 宿主可用 → 补进角色基座生成 toolManifest', () => {
  const { manifest, warnings } = translateToolBelonging({
    roleBase: ['read_story_state', 'read_skill'],
    declared: ['recall_persona', 'recall_knowledge'],
    available: ['read_story_state', 'read_skill', 'recall_persona', 'recall_knowledge']
  })
  assert.deepEqual(manifest, ['read_story_state', 'read_skill', 'recall_persona', 'recall_knowledge'])
  assert.deepEqual(warnings, [], '恰好被声明覆盖时无告警')
})

test('声明了宿主没有的工具 → 忽略并写一条告警', () => {
  const { manifest, warnings } = translateToolBelonging({
    roleBase: ['read_story_state'],
    declared: ['write_study_note', 'recall_persona'],
    available: ['read_story_state', 'recall_persona']
  })
  assert.deepEqual(manifest, ['read_story_state', 'recall_persona'], '宿主没有的工具不进清单')
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].code, 'DECLARED_NOT_AVAILABLE')
  assert.equal(warnings[0].tool, 'write_study_note')
  assert.match(warnings[0].message, /write_study_note/u)
})

test('宿主有、声明里没有 → 只告警不加进清单；角色基座除外', () => {
  const { manifest, warnings } = translateToolBelonging({
    roleBase: ['read_story_state'],
    declared: ['recall_persona'],
    available: ['read_story_state', 'recall_persona', 'read_knowledge']
  })
  assert.deepEqual(manifest, ['read_story_state', 'recall_persona'], '未声明的宿主工具不进清单')
  assert.ok(manifest.includes('read_story_state'), '角色基座不管声明与否都在')
  assert.deepEqual(warnings.map((w) => w.tool), ['read_knowledge'], '基座工具不催告警')
  assert.equal(warnings[0].code, 'AVAILABLE_NOT_DECLARED')
})

test('写手基座不可被缩掉，且绝不被声明带进知识库工具', () => {
  const WRITER_TOOL_NAMES = ['read_editor_order', 'read_beats', 'read_story_facts', 'check_draft', 'recall_persona', 'read_memory']
  const { manifest, warnings } = translateToolBelonging({
    roleBase: WRITER_TOOL_NAMES,
    // 人格声明里有知识库工具，但宿主给写手的工具袋里没有
    declared: ['recall_knowledge', 'read_knowledge', 'persona_stance'],
    available: WRITER_TOOL_NAMES
  })
  assert.deepEqual(manifest, WRITER_TOOL_NAMES, '写手基座一把不少')
  assert.equal(manifest.includes('recall_knowledge'), false)
  assert.equal(manifest.includes('read_knowledge'), false)
  assert.deepEqual(warnings.map((w) => w.tool).sort(), ['persona_stance', 'read_knowledge', 'recall_knowledge'])
})

test('对象形态 tools[]、去重与确定性', () => {
  const declared = [
    { name: 'recall_persona', defaultArgs: { limit: 2 }, when: '具体写作困难' },
    'recall_persona',
    { name: 'read_memory', wants: '细看一条' }
  ]
  assert.deepEqual(declaredToolNames(declared), ['recall_persona', 'read_memory'])
  const a = toolManifestFor({ roleBase: ['a'], declared, available: ['a', 'recall_persona', 'read_memory'] })
  const b = toolManifestFor({ roleBase: ['a'], declared, available: ['a', 'recall_persona', 'read_memory'] })
  assert.deepEqual(a, b, '同输入同输出（确定性）')
  assert.deepEqual(a, ['a', 'recall_persona', 'read_memory'], '同名只出现一次')
})
