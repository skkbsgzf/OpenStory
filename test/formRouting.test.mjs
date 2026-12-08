/**
 * OpenStory OS-248 用例——形态路由（carrier＋genre 决定显示哪些 page）。
 *
 * 跑法：
 *   node --test test/formRouting.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDaemon } from '../src/host/daemon.mjs'
import {
  CARRIER_ROUTES,
  NON_PAGE_CONCEPTS,
  ROUTING_FORMS,
  ROUTING_SPEC,
  carrierRoute,
  formOfProject,
  isHiddenPage,
  routePages
} from '../src/protocol/formRouting.mjs'

const WORLD_PAGES = ['chapters', 'worldbook', 'storysource', 'roleplay', 'habits', 'artifacts', 'settings']

test('载体映射：两个真载体＋剧本兼容＋资料位没有页签', () => {
  assert.deepEqual(carrierRoute('openstory.carrier.novel'), { form: 'novel', dir: '正文', page: 'chapters' })
  assert.deepEqual(carrierRoute('openstory.carrier.short'), { form: 'short', dir: '短故事', page: 'chapters' })
  // OS-247 起剧本不是载体（写进 正文/ 按内容识别），但六个体裁里三个仍声明它：认下，不报警。
  assert.equal(carrierRoute('openstory.carrier.script')?.form, 'script')
  assert.equal(carrierRoute('openstory.carrier.script')?.page, 'chapters')
  assert.equal(carrierRoute('openstory.carrier.outline')?.page, null)
  assert.equal(carrierRoute('openstory.carrier.material')?.page, null)
  assert.equal(carrierRoute('openstory.carrier.not-a-carrier'), null)
  assert.equal(carrierRoute(''), null)
  assert.equal(carrierRoute(undefined), null)
})

test('形态判定：structure.form 优先，其次 carriers.primary，最后 kind', () => {
  assert.equal(formOfProject({ structure: { form: 'script' }, carriers: { primary: 'openstory.carrier.novel' }, kind: 'novel' }), 'script')
  assert.equal(formOfProject({ carriers: { primary: 'openstory.carrier.short' }, kind: 'novel' }), 'short')
  assert.equal(formOfProject({ kind: 'short' }), 'short')
  assert.equal(formOfProject({ kind: 'novel' }), 'novel')
  // 旧库 kind 用过 screenplay：认作剧本，不认作未知。
  assert.equal(formOfProject({ kind: 'screenplay' }), 'script')
})

test('形态判定：通用库与空库返回 null，不默认成小说', () => {
  assert.equal(formOfProject({ kind: 'generic' }), null)
  assert.equal(formOfProject({}), null)
  assert.equal(formOfProject(), null)
  assert.equal(formOfProject({ structure: { form: 'poem' }, kind: 'generic' }), null)
  assert.equal(formOfProject({ carriers: { primary: 'openstory.carrier.mystery' } }), null)
})

test('体裁裁页：short-story 裁世界书，wiki／大纲只登记为「不是页」', () => {
  const routing = routePages({
    form: 'short',
    genre: { id: 'short-story', excludedPages: ['worldbook', 'wiki', '大纲'] },
    pages: WORLD_PAGES
  })
  assert.equal(routing.spec, ROUTING_SPEC)
  assert.equal(routing.form, 'short')
  assert.deepEqual(routing.hide, [{ page: 'worldbook', reason: 'genre' }])
  assert.deepEqual(routing.nonPageExclusions, ['wiki', '大纲'])
  // 「不是页」是别的子系统的事：路由既不裁也不报警。
  assert.equal(routing.warnings.length, 0)
  assert.ok(isHiddenPage(routing, 'worldbook'))
  assert.equal(isHiddenPage(routing, 'chapters'), false)
})

test('脚本体裁（声明 carrier.script）：不报未知载体，故事页不被裁', () => {
  for (const id of ['feature-film', 'tv-series', 'short-drama']) {
    const routing = routePages({ form: 'script', genre: { id, excludedPages: ['wiki'] }, pages: WORLD_PAGES })
    assert.equal(routing.warnings.length, 0, `${id} 不该有警告`)
    assert.equal(isHiddenPage(routing, 'chapters'), false, `${id} 的故事页要留着`)
    assert.deepEqual(routing.nonPageExclusions, ['wiki'])
  }
})

test('未知页名只报警、不裁页（fail-open）', () => {
  const routing = routePages({ form: 'novel', genre: { id: 'x', excludedPages: ['wroldbook'] }, pages: WORLD_PAGES })
  assert.deepEqual(routing.hide, [])
  assert.equal(routing.warnings.length, 1)
  assert.equal(routing.warnings[0].code, 'ROUTING_UNKNOWN_PAGE')
  assert.match(routing.warnings[0].message, /wroldbook/u)
})

test('无体裁（未声明）：不裁任何页；不传页清单时不做校验也不报警', () => {
  const none = routePages({ form: 'novel', genre: null, pages: WORLD_PAGES })
  assert.deepEqual(none.hide, [])
  assert.deepEqual(none.nonPageExclusions, [])
  assert.deepEqual(none.warnings, [])
  const noPages = routePages({ form: 'novel', genre: { id: 'x', excludedPages: ['世界书'] } })
  assert.deepEqual(noPages.hide, [{ page: '世界书', reason: 'genre' }])
  assert.deepEqual(noPages.warnings, [])
})

test('重复与空串：同一页只裁一条', () => {
  const routing = routePages({ form: 'novel', genre: { id: 'x', excludedPages: ['worldbook', 'worldbook', '', null] }, pages: WORLD_PAGES })
  assert.deepEqual(routing.hide, [{ page: 'worldbook', reason: 'genre' }])
})

test('词表冻结：形态与「不是页」的概念各只有一份', () => {
  assert.deepEqual([...ROUTING_FORMS], ['novel', 'short', 'script'])
  assert.deepEqual([...NON_PAGE_CONCEPTS], ['wiki', '大纲'])
  assert.ok(Object.isFrozen(CARRIER_ROUTES))
  assert.ok(Object.isFrozen(CARRIER_ROUTES.novel))
})

/* ---------- daemon 端到端：/api/plugins 真的把 routing 下发 ---------- */

async function makeLibraryFixture({ kind = 'novel', primary = 'openstory.carrier.novel', brief = null } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os248-'))
  const root = join(base, '夹具库')
  for (const dir of ['正文', '短故事', '世界书', '故事源', '扮演']) {
    await mkdir(join(root, dir), { recursive: true })
  }
  await writeFile(join(root, '正文', '001-雨停.md'), '雨到傍晚才停。', 'utf-8')
  const metadata = join(root, '.openstory')
  await mkdir(metadata, { recursive: true })
  await writeFile(join(metadata, 'project.json'), JSON.stringify({
    spec: 'openstory-project@4', schemaVersion: 4, projectId: 'proj_os248', name: '夹具库',
    kind, createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z',
    carriers: { primary, enabled: [primary], revision: 1 }
  }), 'utf-8')
  if (brief) {
    await writeFile(join(metadata, 'brief.json'), JSON.stringify({
      schemaVersion: 'openstory-brief@1', genre: brief, createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z'
    }), 'utf-8')
  }
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({
    schemaVersion: 1, libraries: [{ path: root, name: '夹具库', at: '2026-12-08T00:00:00.000Z' }]
  }), 'utf-8')
  return { base, root, preferencesPath }
}

async function pluginsRoutingFor(fixture) {
  const daemon = await startDaemon({
    port: 0,
    preferencesPath: fixture.preferencesPath,
    agentConfigPath: join(fixture.base, 'agent-config.json'),
    agentSessionsDir: join(fixture.base, 'sessions'),
    env: { ...process.env, LOCALAPPDATA: fixture.base },
    logger: { log() {} }
  })
  try {
    const url = `http://127.0.0.1:${daemon.port}/api/plugins?root=${encodeURIComponent(fixture.root)}`
    return await (await fetch(url)).json()
  } finally {
    await daemon.close()
    await rm(fixture.base, { recursive: true, force: true })
  }
}

test('端到端：小说库无体裁＝不裁页，form 由 project.json 判出', async () => {
  const payload = await pluginsRoutingFor(await makeLibraryFixture())
  assert.equal(payload.ok, true)
  assert.equal(payload.routing.spec, ROUTING_SPEC)
  assert.equal(payload.routing.form, 'novel')
  assert.equal(payload.routing.carrier, 'openstory.carrier.novel')
  assert.deepEqual(payload.routing.hide, [])
})

test('端到端：短故事库判成 short；short-story 体裁裁掉世界书，wiki／大纲只登记', async () => {
  const payload = await pluginsRoutingFor(await makeLibraryFixture({ kind: 'short', primary: 'openstory.carrier.short', brief: 'short-story' }))
  assert.equal(payload.routing.form, 'short')
  assert.deepEqual(payload.routing.hide, [{ page: 'worldbook', reason: 'genre' }])
  assert.deepEqual(payload.routing.nonPageExclusions, ['wiki', '大纲'])
  assert.equal(payload.routing.warnings.length, 0)
})

test('端到端：未开库（不带 root）＝routing 为 null，不报错', async () => {
  const fixture = await makeLibraryFixture()
  const daemon = await startDaemon({
    port: 0,
    preferencesPath: fixture.preferencesPath,
    agentConfigPath: join(fixture.base, 'agent-config.json'),
    agentSessionsDir: join(fixture.base, 'sessions'),
    env: { ...process.env, LOCALAPPDATA: fixture.base },
    logger: { log() {} }
  })
  try {
    const payload = await (await fetch(`http://127.0.0.1:${daemon.port}/api/plugins`)).json()
    assert.equal(payload.ok, true)
    assert.equal(payload.routing, null)
  } finally {
    await daemon.close()
    await rm(fixture.base, { recursive: true, force: true })
  }
})
