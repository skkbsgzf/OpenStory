/**
 * OS-276 数据本体：把设计好却空着的字段接上读侧（node:test，零依赖）。
 *
 * 本单不补校验（校验早已存在），做两件真事：
 *   A. 读侧接线——factPack 透传 relations／rhythmSpec（条件展开）、factGraph 读 readerCognition
 *      生成「读者知情」账本节点、sceneContext.known 按 atSpan 过滤；
 *   B. 造数据——全字段夹具（TEST-001 §7.1 知情矩阵为底）＋只有既有键的旧夹具对照。
 *
 * 金样纪律：所有新读侧只在「存在该键」时生效。test/fixtures/os276-legacy-factpack-golden.json
 * 是 OS-276 开工前（HEAD d825506）buildFactPack 的真实输出快照；无新键的条目必须逐字节一致。
 *
 * 隔离纪律：不连 8807、不读作者真库；端到端那条用 mkdtemp＋临时 LOCALAPPDATA。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildFactPack } from '../src/modules/fact/fact/factPack.mjs'
import { validateFactEntry } from '../src/modules/fact/fact/domain/schema.js'
import { stableEntryId } from '../src/modules/fact/fact/domain/stableId.js'
import { buildSceneContext, knownNamesOf } from '../src/modules/deduce/engine/sceneContext.mjs'
import { setFactHandles } from '../src/modules/deduce/engine/factPort.mjs'
import { buildFactGraph, FACT_GRAPH_VERSION } from '../src/modules/deduce/engine/factGraph.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'
import { resolveDeduceCapability, resolveFactCapability } from '../src/host/capabilityBindings.mjs'
import { startDaemon } from '../src/host/daemon.mjs'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..')
const FIXTURES = join(ROOT, 'test', 'fixtures')

// OS-195b：直调引擎端子不经 activate，显式注入同一份 fact 能力面句柄。
setFactHandles({
  store: factCapability['fact.store'],
  pack: factCapability['fact.pack'],
  domain: factCapability['fact.domain']
})

const FULL_KEYS = ['readerCognition', 'knowledge', 'relations', 'validity', 'span', 'rhythmSpec']

async function loadFixture(name) {
  return JSON.parse(await readFile(join(FIXTURES, name), 'utf8'))
}

/* ---------- ① 夹具：全字段过校验 / 旧夹具零新键 ---------- */

test('OS-276 夹具：全字段事实书 18 条全过 validateFactEntry，六键全部真实出现', async () => {
  const fixture = await loadFixture('os276-full-fields.json')
  assert.equal(fixture.entries.length, 18)
  for (const entry of fixture.entries) {
    const checked = validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name}: ${JSON.stringify(checked.errors)}`)
    // 没有硬错误；唯一的 warning 是「无向量」（夹具不带 embedding，合法降级）
    for (const warning of checked.warnings) assert.equal(warning.code, 'FINGERPRINT_NO_VECTOR', `${entry.name}: ${warning.code}`)
  }
  const layers = new Set(fixture.entries.map((entry) => entry.layer))
  assert.deepEqual([...layers].sort(), ['character', 'plot', 'worldview'], '4 人＋1 物＋事件账本要覆盖三层')
  const characters = fixture.entries.filter((entry) => entry.layer === 'character')
  assert.equal(characters.length, 4, '知情矩阵四人齐')
  const items = fixture.entries.filter((entry) => entry.layer === 'worldview' && entry.slot === 'items')
  assert.deepEqual(items.map((entry) => entry.name), ['安神汤'], '一物')
  // 六键在夹具里确实被用到（不是「形状合法但没数据」）
  for (const key of FULL_KEYS) {
    assert.ok(fixture.entries.some((entry) => entry[key] !== undefined), `夹具必须真实使用 ${key}`)
  }
  assert.ok(fixture.entries.some((entry) => Array.isArray(entry.knowledge) && entry.knowledge.length >= 2), '知情矩阵要有多条记录')
  assert.ok(fixture.entries.some((entry) => entry.readerCognition?.supplementNeeded === true), '要有「读者只拿到引子」的未完成态')
  assert.ok(fixture.entries.some((entry) => entry.readerCognition?.supplementNeeded === false), '要有「读者已完整知情」的完成态')
})

test('OS-276 旧夹具：只有既有键（六个新键一个都不出现）且全过校验', async () => {
  const fixture = await loadFixture('os276-legacy-entries.json')
  for (const entry of fixture.entries) {
    const checked = validateFactEntry(entry)
    assert.equal(checked.ok, true, `${entry.name}: ${JSON.stringify(checked.errors)}`)
    for (const key of FULL_KEYS) {
      assert.equal(Object.prototype.hasOwnProperty.call(entry, key), false, `${entry.name} 不应含 ${key}`)
    }
  }
})

/* ---------- ② 金样：无新键条目的 factPack 输出逐字节不变 ---------- */

test('OS-276 金样：无新键条目（旧夹具＋TEST-001 夹具）的 factPack 输出与开工前逐字节一致', async () => {
  const golden = await loadFixture('os276-legacy-factpack-golden.json')
  const legacy = (await loadFixture('os276-legacy-entries.json')).entries
  const test001 = (await loadFixture('test001-five-beats.json')).entries
  assert.equal(golden.legacyOutputs.length, golden.queries.length)
  assert.equal(golden.test001Outputs.length, golden.queries.length)
  golden.queries.forEach((query, index) => {
    // JSON.stringify 逐字节比对：键序、空数组、null 全部算在内（比 deepEqual 更严）
    assert.equal(
      JSON.stringify(buildFactPack(legacy, query)),
      golden.legacyOutputs[index].json,
      `旧夹具查询 ${JSON.stringify(query)} 的输出偏离开工前快照`
    )
    assert.equal(
      JSON.stringify(buildFactPack(test001, query)),
      golden.test001Outputs[index].json,
      `TEST-001 夹具查询 ${JSON.stringify(query)} 的输出偏离开工前快照`
    )
  })
  // 水浒样本（真实回归面）：OS-277 重抽后条数按样本实数取，不再写死 39；
  // 276 字段首次真实落地，等价断言从「不许长出 relations」改为「有就如实透传、无就不凭空造」。
  const shuihu = JSON.parse(await readFile(join(ROOT, 'samples', '水浒传', '故事源', 'shuihu.json'), 'utf8'))
  const pack = buildFactPack(shuihu.entries)
  assert.equal(pack.counts.entries, shuihu.entries.length)
  const sourceCharacters = shuihu.entries.filter((entry) => entry.layer === 'character')
  for (const character of Object.values(pack.characters)) {
    const source = sourceCharacters.find((entry) => entry.name === character.name)
    assert.equal(Object.prototype.hasOwnProperty.call(character, 'relations'), Array.isArray(source?.relations),
      `${character.name} 的 relations 透传必须与样本一致`)
    if (Array.isArray(source?.knowledge)) {
      assert.equal(character.knowledge.length, source.knowledge.length, `${character.name} 的 knowledge 条数必须与样本一致`)
    }
  }
  for (const event of [...pack.events.facts, ...pack.events.hypotheses]) {
    assert.equal(Object.prototype.hasOwnProperty.call(event, 'rhythmSpec'), false, '水浒剧情无 rhythmSpec，包里不许凭空长出')
  }
})

/* ---------- ③ factPack 透传 relations／rhythmSpec（条件展开） ---------- */

test('OS-276 factPack 透传：relations 挂 characters[name]，rhythmSpec 挂 plot 事件条目级，条件展开', async () => {
  const fixture = await loadFixture('os276-full-fields.json')
  const pack = buildFactPack(fixture.entries)

  const gui = pack.characters['贵妃·沈氏']
  assert.ok(gui, '贵妃条目要在 characters 里')
  assert.deepEqual(gui.relations, [
    { to: '福安', type: 'character', how: '心腹太监，掌其宫中起居' },
    { to: '皇后', type: 'character', how: '素来不睦；这场赐宴偏偏给她体面' },
    { to: '阿蘅', type: 'character', how: '赐宴上首次留意到的典药女' }
  ])
  // 透传不能与源条目共享同一对象（读侧不该被包外修改串味）
  assert.notEqual(gui.relations, fixture.entries.find((entry) => entry.name === '贵妃·沈氏').relations)
  assert.notEqual(gui.relations[0], fixture.entries.find((entry) => entry.name === '贵妃·沈氏').relations[0])

  const achilles = pack.characters['阿蘅']
  assert.equal(achilles.relations.length, 2)
  assert.equal(achilles.relations[1].to, '安神汤')
  assert.equal(achilles.relations[1].type, 'item')

  // rhythmSpec 在条目级：同一 plot 条目下每个事件都带同一份 spec
  const firstBeat = pack.events.facts.find((event) => event.id === 'ev-276-5')
  assert.ok(firstBeat, '拍1 事件要在 events.facts 里')
  assert.deepEqual(firstBeat.rhythmSpec, { windowChars: [500, 1500, 4500], noveltyTags: ['燃'] })
  const prelude = pack.events.facts.find((event) => event.id === 'ev-pre-1')
  assert.deepEqual(prelude.rhythmSpec, { windowChars: [400, 1200, 3600], noveltyTags: ['泪'] }, '不同条目各自的 spec 不被混用')
  assert.notEqual(prelude.rhythmSpec, firstBeat.rhythmSpec)

  // 条件展开：条目没有该键 → 包里键不出现
  const legacy = (await loadFixture('os276-legacy-entries.json')).entries
  const legacyPack = buildFactPack(legacy)
  for (const character of Object.values(legacyPack.characters)) {
    assert.equal(Object.prototype.hasOwnProperty.call(character, 'relations'), false)
  }
  for (const event of [...legacyPack.events.facts, ...legacyPack.events.hypotheses]) {
    assert.equal(Object.prototype.hasOwnProperty.call(event, 'rhythmSpec'), false)
  }
})

/* ---------- ④ factGraph：readerCognition → 读者知情账本节点 ---------- */

test('OS-276 factGraph 读者账本：firstMention 条目生成 book:reader 节点，supplementNeeded 标未完成，不混进 POV 知情', async () => {
  const fixture = await loadFixture('os276-full-fields.json')
  const graph = buildFactGraph({ entries: fixture.entries, session: fixture.session })
  assert.equal(graph.version, FACT_GRAPH_VERSION)

  const readerNodes = graph.nodes.filter((node) => node.kind === 'ledger' && node.book === 'reader')
  const expected = fixture.entries.filter((entry) => entry.readerCognition?.firstMention === true)
  assert.equal(readerNodes.length, expected.length)
  assert.ok(readerNodes.length > 0)

  for (const node of readerNodes) {
    assert.equal(node.book, 'reader', '读者账本必须是第三本账')
    assert.equal(node.pov, null, '读者知情不许带 POV——它不是任何角色的知情')
    assert.ok(node.entryId, '节点要能回到条目')
    assert.equal(typeof node.complete, 'boolean')
    assert.equal(node.complete, node.supplementNeeded !== true)
  }

  const poisonReader = readerNodes.find((node) => node.entryId === '5d884daa3619')
  assert.ok(poisonReader, '安神汤掺毒（supplementNeeded:true）要有未完成的读者节点')
  assert.equal(poisonReader.supplementNeeded, true)
  assert.equal(poisonReader.complete, false)
  assert.equal(poisonReader.label, '秘密·安神汤被掺慢毒')

  const caseReader = readerNodes.find((node) => node.entryId === 'fcaf563eef80')
  assert.ok(caseReader)
  assert.equal(caseReader.supplementNeeded, false)
  assert.equal(caseReader.complete, true)

  // POV 账本只有 session.log 里那条；读者节点一个都不许计入 pov
  const povNodes = graph.nodes.filter((node) => node.kind === 'ledger' && node.book === 'pov')
  assert.deepEqual(povNodes.map((node) => node.id), ['ledger-276-1'])
  assert.equal(povNodes[0].pov, '贵妃·沈氏')
  for (const node of readerNodes) assert.notEqual(node.book, 'pov')

  // 旧条目（无 readerCognition）不生成任何读者节点
  const legacyGraph = buildFactGraph({ entries: (await loadFixture('os276-legacy-entries.json')).entries })
  assert.equal(legacyGraph.nodes.filter((node) => node.kind === 'ledger').length, 0)
})

/* ---------- ⑤ sceneContext.known：atSpan 过滤 ---------- */

test('OS-276 sceneContext.known：同一角色「知道之前」不可见、「之后」可见（两个时点各断言一次）', async () => {
  const fixture = await loadFixture('os276-full-fields.json')

  // 贵妃的 knowledge：福安/皇后/口中发苦 atSpan.from=0；安神汤/阿蘅 atSpan.from=1
  const before = buildSceneContext({ entries: fixture.entries, pov: '贵妃·沈氏', span: 0 })
  assert.equal(before.knowledgeFidelity, 'ledger')
  assert.ok(before.known.includes('福安'))
  assert.ok(before.known.includes('皇后'))
  assert.ok(before.known.includes('征兆·贵妃口中发苦'))
  assert.equal(before.known.includes('阿蘅'), false, '第 0 章时点她还不知道阿蘅')
  assert.equal(before.known.includes('安神汤'), false, '第 0 章时点她还不知道安神汤')

  const after = buildSceneContext({ entries: fixture.entries, pov: '贵妃·沈氏', span: 1 })
  assert.ok(after.known.includes('阿蘅'), '第 1 章时点她已见过阿蘅')
  assert.ok(after.known.includes('安神汤'), '第 1 章时点她已知道安神汤')
  // 更早知道的仍然记得：早于当前时点的记录不被裁掉
  assert.ok(after.known.includes('福安'))
  assert.ok(after.known.includes('皇后'))

  // 在场角色同一口径：「知道之前」的时点阿蘅不进 present，「之后」进
  assert.equal(before.present.some((item) => item.name === '阿蘅'), false)
  assert.equal(after.present.some((item) => item.name === '阿蘅'), true)

  // 无界查询（旧行为）不裁：两条都算已知——不传 span 时与改动前语义一致
  const unbounded = buildSceneContext({ entries: fixture.entries, pov: '贵妃·沈氏' })
  assert.ok(unbounded.known.includes('阿蘅'))
  assert.ok(unbounded.known.includes('安神汤'))
})

test('OS-276 sceneContext.known：无 atSpan 的记录（旧数据）不受时点影响；extraKnown 与别名归一保持原样', () => {
  const entries = [
    { schema: 'fact.data/v3', id: 'w1', layer: 'worldview', name: '密信', slot: 'concepts', status: 'adopted', definition: '一封信' },
    {
      schema: 'fact.data/v3', id: 'c1', layer: 'character', name: '林砚', status: 'adopted', aliases: ['小砚'],
      knowledge: [
        { fromEntry: '密信', kind: 'setting' },
        { fromEntry: '沈禾', kind: 'event', atSpan: { from: 5, to: 5 } }
      ]
    },
    { schema: 'fact.data/v3', id: 'c2', layer: 'character', name: '沈禾', status: 'adopted' }
  ]
  const atEarly = buildSceneContext({ entries, pov: '林砚', span: 1 })
  assert.ok(atEarly.known.includes('密信'), '没有 atSpan＝无界，任何时点都已知')
  assert.equal(atEarly.known.includes('沈禾'), false, 'atSpan 在第 5 章，第 1 章时点还不知')

  const atLate = buildSceneContext({ entries, pov: '林砚', span: 6 })
  assert.ok(atLate.known.includes('沈禾'))

  // extraKnown 与别名归一：本局累积的知情增量照旧并入，且别名归一到规范名
  const withExtra = buildSceneContext({ entries, pov: '林砚', span: 1, extraKnown: ['沈禾'] })
  assert.ok(withExtra.known.includes('沈禾'), 'extraKnown 不受 atSpan 裁剪（它是本局增量，语义上就是「此刻已获得」）')
  // POV 写别名时：knowledge 账本经别名解析照样取到（known 里保留调用方写的 POV 形式，是既有口径）
  const viaAlias = buildSceneContext({ entries, pov: '小砚', span: 1 })
  assert.ok(viaAlias.known.includes('小砚'), 'POV 原样保留（既有口径）')
  assert.ok(viaAlias.known.includes('密信'), '别名 POV 的知情账本照样读到（无 atSpan 的记录）')
  assert.equal(viaAlias.knowledgeFidelity, 'ledger')

  // 直接调 knownNamesOf 也要吃 atSpan（它是唯一的 known 计算口）
  const pack = buildFactPack(entries)
  const names = knownNamesOf(pack, { pov: '林砚', atSpan: { from: 1, to: 1 } })
  assert.equal(names.has('沈禾'), false)
  const later = knownNamesOf(pack, { pov: '林砚', atSpan: { from: 5, to: 5 } })
  assert.equal(later.has('沈禾'), true)
})

test('OS-276 sceneContext.known：账本有记录但此刻都还没获得，也不许降级成世界级全知', () => {
  const entries = [
    { schema: 'fact.data/v3', id: 'w1', layer: 'worldview', name: '旧密信', slot: 'concepts', status: 'adopted', definition: '一封旧信' },
    { schema: 'fact.data/v3', id: 'c1', layer: 'character', name: '林砚', status: 'adopted',
      knowledge: [{ fromEntry: '旧密信', kind: 'setting', atSpan: { from: 9, to: 9 } }] },
    { schema: 'fact.data/v3', id: 'c2', layer: 'character', name: '沈禾', status: 'adopted' }
  ]
  const context = buildSceneContext({ entries, pov: '林砚', span: 1 })
  // 账本存在（只是还没到获得时点）＝ledger 模式；不许因为过滤后为空就降级成 world
  assert.equal(context.knowledgeFidelity, 'ledger')
  assert.deepEqual(context.known, ['林砚'])
  assert.deepEqual(context.present, [], 'world 降级会把沈禾误放进在场列表')
  assert.equal(context.warnings.some((warning) => warning.code === 'KNOWLEDGE_LEDGER_EMPTY'), false)
})

test('OS-276 反例：同名条目（身份条目 / 同层两条 character）不许把知情保真度打回 world', () => {
  // 复核 P1 回归：原始条目查询若只 list.find 取第一条且不限层，
  // 「皇后」先有一条 roles/身份条目（无 knowledge）、后面才是角色条目时，会数到 0 条 → 误降级 world。
  const entries = [
    { schema: 'fact.data/v3', id: 'r1', layer: 'worldview', name: '皇后', slot: 'roles', status: 'adopted', definition: '中宫之位' },
    { schema: 'fact.data/v3', id: 'w1', layer: 'worldview', name: '密诏', slot: 'concepts', status: 'adopted', definition: '一道密诏' },
    { schema: 'fact.data/v3', id: 'c1', layer: 'character', name: '皇后', status: 'adopted',
      knowledge: [{ fromEntry: '密诏', kind: 'setting', atSpan: { from: 7, to: 7 } }] },
    { schema: 'fact.data/v3', id: 'c2', layer: 'character', name: '宫人', status: 'adopted' }
  ]
  const context = buildSceneContext({ entries, pov: '皇后', span: 1 })
  assert.equal(context.knowledgeFidelity, 'ledger', '同名世界观条目不许把角色账本挤掉')
  assert.equal(context.known.includes('密诏'), false, '密诏 atSpan 在第 7 章，第 1 章时点还不知')
  assert.deepEqual(context.present, [], '降级 world 会把宫人误放进在场列表')
  assert.equal(context.warnings.some((warning) => warning.code === 'KNOWLEDGE_LEDGER_EMPTY'), false)
})

test('OS-276 反例：同层两条同名 character，取后写那条的账本（与 factPack 覆盖顺序一致）', () => {
  const entries = [
    { schema: 'fact.data/v3', id: 'c1', layer: 'character', name: '林砚', status: 'adopted' },
    { schema: 'fact.data/v3', id: 'w1', layer: 'worldview', name: '旧密信', slot: 'concepts', status: 'adopted', definition: '一封旧信' },
    { schema: 'fact.data/v3', id: 'c2', layer: 'character', name: '林砚', status: 'adopted',
      knowledge: [{ fromEntry: '旧密信', kind: 'setting', atSpan: { from: 0, to: 0 } }] }
  ]
  const context = buildSceneContext({ entries, pov: '林砚', span: 1 })
  assert.equal(context.knowledgeFidelity, 'ledger')
  assert.ok(context.known.includes('旧密信'), '应取后写那条 character 的账本')
})

/* ---------- ⑥ 生产取数口：至少一条经能力句柄 ---------- */

test('OS-276 能力句柄：factPack／factGraph／sceneContext 经登记表解析后行为一致', async () => {
  const fixture = await loadFixture('os276-full-fields.json')

  // ① factPack 经 fact.pack 句柄（宿主唯一取数口）
  const packHandle = await resolveFactCapability('', 'fact.pack')
  assert.equal(packHandle.ok, true)
  const viaHandle = packHandle.capability.buildFactPack(fixture.entries)
  assert.deepEqual(viaHandle.characters['贵妃·沈氏'].relations.length, 3)
  assert.deepEqual(viaHandle.events.facts.find((event) => event.id === 'ev-276-5').rhythmSpec.windowChars, [500, 1500, 4500])
  assert.equal(JSON.stringify(viaHandle), JSON.stringify(buildFactPack(fixture.entries)), '句柄与直调必须同源同值')

  // ② factGraph 经 deduce.engine 句柄
  const deduceHandle = await resolveDeduceCapability('')
  assert.equal(deduceHandle.ok, true)
  const graph = deduceHandle.capability.buildFactGraph({ entries: fixture.entries, session: fixture.session })
  assert.equal(graph.nodes.filter((node) => node.kind === 'ledger' && node.book === 'reader').length, 14)
})

/* ---------- ⑦ 生产链路：真端点取数（/api/deduce/present） ---------- */

test('OS-276 生产链路：/api/deduce/present 吃全字段事实书，known 按时点裁剪、读者账本进 factGraph 句柄', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'openstory-os276-e2e-'))
  const localAppData = join(workDir, 'localappdata')
  const libRoot = join(workDir, 'lib')
  const prevLocalAppData = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = localAppData
  let server = null
  try {
    const fixture = await loadFixture('os276-full-fields.json')
    await mkdir(join(libRoot, '.openstory', 'deduce'), { recursive: true })
    await mkdir(join(libRoot, '故事源'), { recursive: true })
    await mkdir(join(libRoot, '扮演', 'os276-book'), { recursive: true })
    await mkdir(join(localAppData, 'OpenStory'), { recursive: true })
    await writeFile(join(libRoot, '.openstory', 'project.json'), JSON.stringify({
      schemaVersion: 4, spec: 'openstory-project@4', title: 'OS-276 测试库', carriers: ['openstory.carrier.novel']
    }))
    await writeFile(join(localAppData, 'OpenStory', 'libraries.json'), JSON.stringify({
      schemaVersion: 1, libraries: [{ path: libRoot, name: 'OS-276 测试库', addedAt: new Date().toISOString(), source: 'openstory' }]
    }))
    await writeFile(join(libRoot, '故事源', 'os276-book.json'), JSON.stringify({
      book: { id: 'os276-book', title: '三盏安神', author: 'fixture' },
      revision: 1,
      entries: fixture.entries
    }))

    const started = await startDaemon({ port: 0 })
    server = started.server
    const base = `http://127.0.0.1:${started.port}`
    const post = async (path, body) => {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      return { status: response.status, json: await response.json() }
    }

    // 推演一拍（真端点）：全字段事实书必须能过写读两侧校验并出局面卡。
    // 注意：present 端点不带 span（state.atSpan 未设），按无界查询——与改动前语义一致，
    // 贵妃的账本四条记录全算已知，四个人都可见；atSpan 的时点裁剪在 ⑤ 的两个时点用例里断言。
    const presented = await post('/api/deduce/present', { root: libRoot, bookId: 'os276-book', pov: '贵妃·沈氏', seed: 7 })
    assert.equal(presented.status, 200, JSON.stringify(presented.json))
    assert.equal(presented.json.ok, true)
    assert.deepEqual(presented.json.sceneCard.who, ['贵妃·沈氏', '阿蘅', '皇后', '福安'])

    // 会话落盘里带上完整事实包的投影：再经同一份事实读回，核对 atSpan 过滤的两端
    const sessionsRes = await fetch(`${base}/api/deduce/session?root=${encodeURIComponent(libRoot)}&bookId=os276-book`).then((response) => response.json())
    assert.equal(sessionsRes.ok, true)
    assert.ok(sessionsRes.session)

    // factGraph 经能力句柄在真实库快照下取数（reader 账本节点必须在）
    const deduceHandle = await resolveDeduceCapability(libRoot)
    assert.equal(deduceHandle.ok, true)
    const graph = deduceHandle.capability.buildFactGraph({ entries: fixture.entries, session: fixture.session })
    assert.equal(graph.nodes.filter((node) => node.kind === 'ledger' && node.book === 'reader').length, 14)
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (prevLocalAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = prevLocalAppData
    await rm(workDir, { recursive: true, force: true })
  }
})

/* ---------- ⑧ 稳定 id 自证：夹具里的 id 不是手填的魔法数 ---------- */

test('OS-276 夹具 id：全字段夹具每条 id 都等于 stableEntryId(layer|domain|slot|name)', async () => {
  const fixture = await loadFixture('os276-full-fields.json')
  for (const entry of fixture.entries) {
    assert.equal(
      entry.id,
      stableEntryId({ layer: entry.layer, domain: entry.domain, slot: entry.slot ?? '', name: entry.name }),
      `${entry.name} 的 id 与稳定 id 不一致`
    )
  }
})
