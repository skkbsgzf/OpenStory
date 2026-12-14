/**
 * OS-296 容器扩展：S3 人物 → 故事源 character 条目。
 *
 * 这条用例保护的是「不会静默空转」：validateFactEntry 不过的条目会被丢掉，
 * 如果映射写错，写盘函数只会 return null，谁都不会发现。所以这里逐条钉住：
 * 自我欺骗进 memoryPoints、对手逻辑进 goal、castRole 档位在词表内、id 可复算。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { characterEntriesFromStage } from '../src/api/handlers/workflow.mjs'
import { resolveCapability } from '../src/host/capabilityBindings.mjs'
import { MODULE_MANIFESTS } from '../src/protocol/modules.mjs'

const S3_OUTPUT = Object.freeze({
  cast: [
    { name: '沈青桐', selfLie: '只要屋子干净，这段关系就算走得体面' },
    { name: '周砚', selfLie: '' }
  ],
  antagonist: { name: '荀太太', hisLogic: '她自己也没把这间屋子当过家，凭什么要求别人' },
  relations: [{ from: '沈青桐', to: '周砚', type: '前同居对象' }]
})

test('OS-296 S3：人物条目逐条过 fact 校验，自我欺骗与对手逻辑各就各位', async () => {
  const resolved = await resolveCapability(null, 'fact.domain', { min: 1 }, { manifests: MODULE_MANIFESTS })
  assert.equal(resolved.ok, true, resolved.message)
  const domain = resolved.capability
  const entries = characterEntriesFromStage(domain, '白月光搬家', S3_OUTPUT)
  assert.equal(entries.length, 3, '两个 cast ＋ 一个对手都该成形')

  const [lead, second, foe] = entries
  assert.equal(lead.name, '沈青桐')
  assert.equal(lead.layer, 'character')
  assert.equal(lead.castRole.tier, 'protagonist')
  assert.deepEqual(lead.memoryPoints, ['自我欺骗：只要屋子干净，这段关系就算走得体面'])
  assert.equal(second.castRole.tier, 'minor')
  assert.ok(second.castRole.goal && second.castRole.plotFunction, 'minor 必须带 goal 与剧情作用')
  assert.equal(foe.name, '荀太太')
  assert.equal(foe.castRole.tier, 'supporting')
  assert.equal(foe.castRole.goal, '她自己也没把这间屋子当过家，凭什么要求别人')

  for (const entry of entries) {
    const checked = domain.validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name} 未过校验：${JSON.stringify(checked.errors)}`)
    assert.equal(entry.id, domain.stableEntryId({ layer: 'character', domain: entry.domain, slot: '', name: entry.name }), 'id 必须可复算')
    assert.equal(entry.status, 'draft', 'agent 产出的人物是草稿，等作者确认')
    assert.equal(entry.provenance.extractor, 'craft-workflow')
  }
})

test('OS-296 S3：空输入不造假条目，缺名字的人直接跳过', async () => {
  const resolved = await resolveCapability(null, 'fact.domain', { min: 1 }, { manifests: MODULE_MANIFESTS })
  const domain = resolved.capability
  assert.deepEqual(characterEntriesFromStage(domain, 'book', {}), [])
  assert.deepEqual(characterEntriesFromStage(domain, 'book', { cast: [{ name: '   ' }, { selfLie: '没有名字' }] }), [])
})
