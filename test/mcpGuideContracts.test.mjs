/**
 * OS-278：引导面契约（description 词组 / 协作边 / 文档锚）与注册表同尺度校验。
 * 三组反证必须真的红——否则「注册表」只是摆设，描述一漂就没人知道。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MCP_GUIDE_CHECK, MCP_TOOL_DESCRIPTIONS, MCP_TOOL_NAMES } from '../src/host/mcp.mjs'
import {
  MCP_TOOL_SEMANTICS, TOOL_GUIDE_CONTRACTS, TOOL_GUIDE_DOC_ANCHORS, TOOL_GUIDE_EDGES,
  validateToolGuides
} from '../src/protocol/mcpToolSemantics.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const realDocs = () => Object.fromEntries(TOOL_GUIDE_DOC_ANCHORS.map((anchor) => [anchor.file, readFileSync(join(ROOT, anchor.file), 'utf8')]))
const realTools = () => MCP_TOOL_NAMES.map((name) => ({ name, description: MCP_TOOL_DESCRIPTIONS[name] }))

test('当前工具表、描述与文档锚全绿', () => {
  assert.equal(MCP_GUIDE_CHECK.ok, true, JSON.stringify(MCP_GUIDE_CHECK))
  assert.equal(MCP_GUIDE_CHECK.count, Object.keys(MCP_TOOL_SEMANTICS).length)
})

test('契约只登记真实存在的工具与协作边', () => {
  for (const name of Object.keys(TOOL_GUIDE_CONTRACTS)) {
    assert.ok(MCP_TOOL_NAMES.includes(name), `${name} 不在 tools/list`)
    assert.ok(Object.hasOwn(MCP_TOOL_SEMANTICS, name), `${name} 不在安全注册表`)
  }
  for (const edge of TOOL_GUIDE_EDGES) {
    assert.equal(edge.pair.length, 2)
    for (const name of edge.pair) assert.ok(MCP_TOOL_NAMES.includes(name), `${name} 不在 tools/list`)
    assert.ok(edge.pair.includes(edge.from), `${edge.from} 不在 pair 内`)
  }
  const keys = TOOL_GUIDE_EDGES.map((edge) => [...edge.pair].sort().join('|'))
  assert.equal(new Set(keys).size, keys.length, '协作边重复登记')
})

test('compose 四格逐格进词组契约（OS-270 知识格漏回写反例）', () => {
  const phrases = TOOL_GUIDE_CONTRACTS.openstory_compose.descriptionMustInclude
  for (const slot of ['大纲格', '世界书格', '前情格', '知识格']) {
    assert.ok(phrases.includes(slot), `${slot} 没登记进契约`)
    assert.ok(MCP_TOOL_DESCRIPTIONS.openstory_compose.includes(slot), `${slot} 没进 description`)
  }
})

test('反证：描述缺引导词组必须报红', () => {
  const tools = realTools()
  const compose = TOOL_GUIDE_CONTRACTS.openstory_compose.descriptionMustInclude[0]
  const target = tools.find((tool) => tool.name === 'openstory_compose')
  target.description = '无引导语'
  const result = validateToolGuides(tools, realDocs())
  assert.equal(result.ok, false)
  assert.ok(result.missingPhrases.some((item) => item.tool === 'openstory_compose' && item.phrase === compose))
  assert.ok(result.missingPhrases.length >= 2, '同一工具缺多词组时都要报出来')
})

test('反证：协作边单向化必须报红', () => {
  const tools = realTools()
  const settle = tools.find((tool) => tool.name === 'openstory_deduce_settle')
  settle.description = settle.description.replaceAll('openstory_fact_write', '别处')
  const result = validateToolGuides(tools, realDocs())
  assert.equal(result.ok, false)
  assert.ok(result.missingEdgeMentions.some((item) => item.from === 'openstory_deduce_settle' && item.phrase === 'openstory_fact_write'))
})

test('反证：文档锚写成旧数字必须报红', () => {
  const docs = realDocs()
  const file = 'skills/build-project/SKILL.md'
  docs[file] = docs[file].replace(`（${MCP_GUIDE_CHECK.count} 个）`, '（71 个）')
  const result = validateToolGuides(realTools(), docs)
  assert.equal(result.ok, false)
  assert.equal(result.staleDocAnchors.length, 1)
  assert.equal(result.staleDocAnchors[0].file, file)
})

test('反证：缺文档不许静默跳过', () => {
  const docs = realDocs()
  delete docs['docs/mcp/OVERVIEW.md']
  const result = validateToolGuides(realTools(), docs)
  assert.equal(result.ok, false)
  assert.deepEqual(result.missingDocs, ['docs/mcp/OVERVIEW.md'])
})
