/**
 * OS-319a 知识库清单 owner 扩展兼容（agentic 单测，纯函数＋临时 LOCALAPPDATA）。
 * 覆盖工单 §2 验收点 4：旧清单（无 owner）不报错且缺省 null；
 * persona:<id> 保留；未知字段照旧丢；非 persona: 前缀的库人格写路径拒收。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  KNOWLEDGE_LIBRARY_SPEC, personaWriteAllowed, normalizeKnowledgeLibraries
} from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

const table = (libraries) => ({
  schema: KNOWLEDGE_LIBRARY_SPEC, schemaVersion: 1, activeLibraryId: null, libraries
})
const lib = (overrides = {}) => ({
  id: 'kb', name: '库', root: '/tmp/kb', realRoot: '/tmp/kb', enabled: true, ...overrides
})

test('旧清单无 owner：normalize 不报错，owner 缺省 null', () => {
  const result = normalizeKnowledgeLibraries(table([lib()]))
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.table.libraries[0].owner, null)
})

test('owner: persona:<id> 保留；未知字段仍按原逻辑丢弃', () => {
  const result = normalizeKnowledgeLibraries(table([lib({
    owner: 'persona:xiaoman', apiKey: 'oc_sk_secret', mystery: '丢掉'
  })]))
  assert.equal(result.ok, true, JSON.stringify(result))
  const record = result.table.libraries[0]
  assert.equal(record.owner, 'persona:xiaoman')
  assert.equal(Object.prototype.hasOwnProperty.call(record, 'apiKey'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(record, 'mystery'), false)
})

test('非 persona: 前缀的 owner 不保留为可写归属；人格写路径一律拒收', () => {
  for (const owner of ['workflow:book-1', 'global-ref', 'persona:', '']) {
    const result = normalizeKnowledgeLibraries(table([lib({ owner })]))
    assert.equal(result.ok, true)
    assert.equal(result.table.libraries[0].owner, null, `${owner} 应归一为 null`)
    assert.equal(personaWriteAllowed(result.table.libraries[0]), false)
  }
  const persona = normalizeKnowledgeLibraries(table([lib({ owner: 'persona:xiaoman' })]))
  assert.equal(personaWriteAllowed(persona.table.libraries[0]), true)
  assert.equal(personaWriteAllowed(null), false)
})

test('owner 扩展不影响旧活跃库不变量与重复 id 拒绝', async () => {
  const base = await mkdtemp(join(tmpdir(), 'openstory-kb-owner-'))
  try {
    assert.equal(normalizeKnowledgeLibraries(table([
      lib({ id: 'a', owner: 'persona:xiaoman' }), lib({ id: 'a', owner: 'persona:xiaoman' })
    ])).ok, false)
    assert.equal(normalizeKnowledgeLibraries({
      schema: KNOWLEDGE_LIBRARY_SPEC, schemaVersion: 1, activeLibraryId: 'missing',
      libraries: [lib({ id: 'a', owner: 'persona:xiaoman' })]
    }).ok, false)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
