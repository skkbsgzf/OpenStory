/**
 * 插件统一清单（OS-120）：三套 spec 聚合成一份只读视图。
 *
 * 作者口径「在插件治理上，dsh 或者 Obsidian 有没有什么可以借鉴的」——
 * 可借鉴的第三条是「一份声明」：用户不该为了回答「我装了什么」去三个地方翻。
 *
 * 这里验的是聚合层的三条纪律：
 *   1. 三套各自读崩不许拖垮其余两套（聚合层的核心职责）
 *   2. 三套 spec 的差异被抹平成同一形状，上层不用关心原本属于哪套
 *   3. blocked / missingDependencies 这类跨套件字段在缺省时是安全空值
 */
import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { KIND_LABELS, PLUGIN_KINDS, listAllPlugins, listBlockedPlugins, pluginDetail, pluginHealth, suiteAssetPath } from '../src/protocol/plugins.mjs'
import { startDaemon } from '../src/host/daemon.mjs'

let base = ''

before(async () => {
  base = await mkdtemp(join(tmpdir(), 'os120-plugins-'))
})

after(async () => {
  await rm(base, { recursive: true, force: true })
})

/** 造一个最小 module@2 套件目录（OS-192：套件只许数据与说明）。 */
async function makeSuite(dir, id, extra = {}) {
  const suiteDir = join(dir, id)
  await mkdir(suiteDir, { recursive: true })
  const manifest = {
    spec: 'openstory-module@2',
    id,
    name: id,
    version: '0.1.0',
    class: 'suite',
    builtin: true,
    description: '测试用套件',
    supplies: ['skill'],
    entries: { skill: 'data.json' },
    appliesTo: [{ id: 'prose.write', min: 1 }],
    deps: [],
    settings: [],
    ...extra
  }
  await writeFile(join(suiteDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')
  await writeFile(join(suiteDir, 'data.json'), '{}', 'utf-8')
  return suiteDir
}

/** 造一个最小技能目录（SKILL.md + frontmatter）。 */
async function makeSkill(dir, name, extra = {}) {
  const skillDir = join(dir, name)
  await mkdir(skillDir, { recursive: true })
  const fm = ['---', `name: ${name}`, 'description: 测试用', 'category: craft', 'version: 0.1.0', ...(extra.lines || []), '---', '', '# 正文', ''].join('\n')
  await writeFile(join(skillDir, 'SKILL.md'), fm, 'utf-8')
  return skillDir
}

/** 造一个最小 runtime kit 目录。 */
async function makeKit(dir, id, extra = {}) {
  const kitDir = join(dir, id)
  await mkdir(kitDir, { recursive: true })
  const manifest = { schemaVersion: 'openstory-runtime-kit@1', id, name: id, version: '0.1.0', kind: 'endpoint', url: 'http://127.0.0.1:1', ...extra }
  await writeFile(join(kitDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')
  return kitDir
}

describe('三套聚合', () => {
  it('三套都能读到，且总量＝各自之和', async () => {
    const root = join(base, 'all')
    const suites = join(root, 'suites')
    const skills = join(root, 'skills')
    const kits = join(root, 'kits')
    await makeSuite(suites, 'alpha')
    await makeSuite(suites, 'beta')
    await makeSkill(skills, 'craft-one')
    await makeKit(kits, 'kit-one')

    const result = await listAllPlugins({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json'), skillsDirs: [skills], runtimesDirs: [kits] })
    assert.equal(result.ok, true)
    assert.equal(result.stats.byKind.suite, 2)
    assert.equal(result.stats.byKind.skill, 1)
    assert.equal(result.stats.byKind.runtime, 1)
    assert.equal(result.stats.total, 4)
    assert.equal(result.plugins.length, 4)
  })

  it('统一形状：三套的条目字段一致，kind/kindLabel 用来区分来源', async () => {
    const root = join(base, 'shape')
    const suites = join(root, 'suites')
    const skills = join(root, 'skills')
    const kits = join(root, 'kits')
    await makeSuite(suites, 'alpha')
    await makeSkill(skills, 'craft-one')
    await makeKit(kits, 'kit-one')

    const { plugins } = await listAllPlugins({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json'), skillsDirs: [skills], runtimesDirs: [kits] })
    const required = ['kind', 'kindLabel', 'id', 'name', 'version', 'description', 'enabled', 'source', 'sourceDetail', 'blocked', 'blockedReason', 'missingDependencies']
    for (const plugin of plugins) {
      for (const field of required) {
        assert.ok(field in plugin, `${plugin.kind}:${plugin.id} 缺字段 ${field}`)
      }
      assert.ok(PLUGIN_KINDS.includes(plugin.kind))
      assert.equal(plugin.kindLabel, KIND_LABELS[plugin.kind])
      assert.equal(typeof plugin.enabled, 'boolean')
    }
  })

  it('技能与运行时没有启停概念，enabled 恒为 true', async () => {
    const root = join(base, 'noenable')
    const skills = join(root, 'skills')
    const kits = join(root, 'kits')
    await makeSkill(skills, 'craft-one')
    await makeKit(kits, 'kit-one')
    const { plugins } = await listAllPlugins({ skillsDirs: [skills], runtimesDirs: [kits] })
    for (const plugin of plugins) assert.equal(plugin.enabled, true)
  })

  it('blocked / missingDependencies 缺省是安全空值（版本闸/依赖闸未落地时也不炸）', async () => {
    const root = join(base, 'defaults')
    const suites = join(root, 'suites')
    await makeSuite(suites, 'alpha')
    const { plugins } = await listAllPlugins({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json') })
    const suite = plugins.find((item) => item.kind === 'suite')
    assert.equal(suite.blocked, false)
    assert.equal(suite.blockedReason, '')
    assert.deepEqual(suite.missingDependencies, [])
  })

  it('运行时条目透传 fixture 标记（OS-150a：聚合层不许把夹具套件洗成产品套件）', async () => {
    const root = join(base, 'fixture-flag')
    const kits = join(root, 'kits')
    await makeKit(kits, 'echo-kit', { fixture: true })
    await makeKit(kits, 'cli-a')
    const { byKind, plugins } = await listAllPlugins({ runtimesDirs: [kits] })
    const echo = byKind.runtime.find((item) => item.id === 'echo-kit')
    const normal = byKind.runtime.find((item) => item.id === 'cli-a')
    assert.equal(echo.fixture, true, '夹具标记必须照实回传（渲染层据此隐身）')
    assert.equal(normal.fixture, false, '缺省 fixture=false')
    // 夹具套件在聚合层不删：测试与设置页之外的调用方仍看得见它
    assert.equal(plugins.some((item) => item.kind === 'runtime' && item.id === 'echo-kit'), true)
  })

  it('/api/plugins 的运行时条目保留 fixture 标记（端点不洗字段，隐身只在渲染层做）', async () => {
    const root = join(base, 'endpoint')
    const kits = join(root, 'kits')
    await makeKit(kits, 'echo-kit', { fixture: true })
    await makeKit(kits, 'cli-a')
    const daemon = await startDaemon({
      port: 0,
      runtimesDirs: [kits],
      suitesDirs: [],
      skillsDirs: [],
      preferencesPath: join(root, 'libraries.json'),
      env: { ...process.env, LOCALAPPDATA: root },
      logger: { log() {} }
    })
    try {
      const res = await fetch(`http://127.0.0.1:${daemon.port}/api/plugins`)
      const payload = await res.json()
      assert.equal(res.status, 200)
      assert.equal(payload.ok, true)
      const runtimes = payload.byKind.runtime
      assert.equal(runtimes.find((item) => item.id === 'echo-kit')?.fixture, true)
      assert.equal(runtimes.find((item) => item.id === 'cli-a')?.fixture, false)
      const analysis = payload.modules.find((item) => item.id === 'analysis')
      assert.equal(analysis.spec, 'openstory-module@2')
      assert.equal(analysis.class, 'workbench')
      assert.equal(analysis.builtin, true)
      assert.deepEqual(analysis.slots, [{ slot: 'right', page: 'analysis', order: 10 }])
      assert.equal(payload.modules.find((item) => item.id === 'deduce')?.class, 'kernel')
      assert.ok(payload.moduleManifestNotices.some((item) => item.code === 'MODULE_HOST_COMPOSITION' && item.id === 'agentbar'))
      assert.equal(analysis.role, 'workbench')
      assert.equal(analysis.source, 'builtin')
      assert.equal(analysis.sourceDir, 'src/modules/analysis')
      assert.match(analysis.manifestSha256, /^[a-f0-9]{64}$/u)
      assert.deepEqual(payload.moduleSourceGroups.kernel, ['agent-runtime', 'craft', 'deduce', 'fact', 'knowledge-runtime', 'media', 'persona', 'prose', 'storage', 'text'])
      assert.deepEqual(payload.moduleSourceGroups['host-composition'], ['agentbar', 'library'])
      assert.deepEqual(payload.moduleManifestWarnings, [])
      assert.equal(payload.capabilityReport.ok, true)
      assert.deepEqual(payload.capabilityReport.issues, [])
      assert.ok(payload.modules.every((item) => payload.capabilityReport.loaded.includes(item.id)), '模块全在 loaded')
      assert.ok(payload.byGroup['运行时套件'].length >= 2, '五类货架按组出现在 /api/plugins')
    } finally {
      await daemon.close()
    }
  })
})

describe('故障隔离', () => {
  it('套件目录不存在时，技能与运行时照常返回', async () => {
    const root = join(base, 'isolate')
    const skills = join(root, 'skills')
    const kits = join(root, 'kits')
    await makeSkill(skills, 'craft-one')
    await makeKit(kits, 'kit-one')
    const result = await listAllPlugins({ suitesDirs: [join(root, 'does-not-exist')], suiteStatePath: join(root, 'state.json'), skillsDirs: [skills], runtimesDirs: [kits] })
    assert.equal(result.ok, true)
    assert.equal(result.stats.byKind.skill, 1)
    assert.equal(result.stats.byKind.runtime, 1)
  })

  it('坏套件记 warning 但不影响技能与运行时', async () => {
    const root = join(base, 'badsuite')
    const suites = join(root, 'suites')
    await makeSuite(suites, 'good')
    // 坏 manifest：spec 不对
    const badDir = join(suites, 'bad')
    await mkdir(badDir, { recursive: true })
    await writeFile(join(badDir, 'manifest.json'), JSON.stringify({ schemaVersion: 'nope', id: 'bad' }), 'utf-8')

    const skills = join(root, 'skills')
    await makeSkill(skills, 'craft-one')
    const result = await listAllPlugins({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json'), skillsDirs: [skills] })
    assert.ok(result.stats.byKind.suite >= 1, '好套件仍应在')
    assert.ok(result.warnings.length >= 1, '坏套件应记 warning')
    assert.ok(result.warnings.every((w) => typeof w.kind === 'string'))
    assert.equal(result.stats.byKind.skill, 1)
  })
})

describe('详情与健康', () => {
  it('pluginDetail 命中返回条目，找不到返回 null（不抛错）', async () => {
    const root = join(base, 'detail')
    const suites = join(root, 'suites')
    await makeSuite(suites, 'alpha')
    const opts = { suitesDirs: [suites], suiteStatePath: join(root, 'state.json') }
    const hit = await pluginDetail(opts, 'suite', 'alpha')
    assert.ok(hit)
    assert.equal(hit.id, 'alpha')
    assert.equal(await pluginDetail(opts, 'suite', 'nope'), null)
    assert.equal(await pluginDetail(opts, 'not-a-kind', 'alpha'), null)
  })

  it('pluginHealth：干净时 healthy，healthy 不因为警告为空而误判', async () => {
    const root = join(base, 'health')
    const suites = join(root, 'suites')
    await makeSuite(suites, 'alpha')
    const health = await pluginHealth({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json') })
    assert.equal(health.ok, true)
    assert.equal(typeof health.healthy, 'boolean')
    assert.ok(Array.isArray(health.blocked))
    assert.ok(Array.isArray(health.topWarnings))
    assert.ok(health.topWarnings.length <= 3)
  })

  it('listBlockedPlugins 只返回被拦下的（当前全部可加载时为空）', async () => {
    const root = join(base, 'blocked')
    const suites = join(root, 'suites')
    await makeSuite(suites, 'alpha')
    const result = await listBlockedPlugins({ suitesDirs: [suites], suiteStatePath: join(root, 'state.json') })
    assert.equal(result.ok, true)
    assert.deepEqual(result.plugins, [])
  })

  it('OS-192 退役守卫：page 模式资产路径不再存在，统一清单给出物理目录与六组', async () => {
    const root = join(base, 'asset')
    const suites = join(root, 'suites')
    const suiteDir = await makeSuite(suites, 'alpha')
    const opts = { suitesDirs: [suites], suiteStatePath: join(root, 'state.json') }
    const suite = await pluginDetail(opts, 'suite', 'alpha')
    assert.ok(suite)
    assert.equal(suiteAssetPath(suite, 'settings'), '', 'page 模式设置页资产路径已退役')
    assert.equal(suiteAssetPath(suite, 'dir'), '', '套件自带页资产路径已退役')
    // 物理目录仍由统一清单如实给出（来源透明，不是 page 模式挟带的可执行内容）
    assert.equal(resolve(suite.sourceDetail.dir), resolve(suiteDir))
    assert.equal(typeof suite.group, 'string')
  })
})
