/**
 * OS-319d：作家书桌投影——纯视图 / 控制器 / 真 daemon HTTP / 反证。
 * 全部夹具用临时目录与临时 LOCALAPPDATA；绝不碰 8807、作者真库与真实 LOCALAPPDATA。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { knowledgeBaseHtml } from '../public/views/knowledgeBaseViews.mjs'
import { createKnowledgeBaseController } from '../public/views/knowledgeBaseController.mjs'
import { createHandlers } from '../src/modules/knowledge-base/handlers.mjs'
import { activate } from '../src/modules/knowledge-base/index.mjs'
import { sendError, sendJson } from '../src/host/http.mjs'
import { authorizeRoot, createRootAllowlist } from '../src/host/authorize.mjs'
import { startDaemon } from '../src/host/daemon.mjs'

const deskItems = () => [
  { id: 'm1', kind: 'memory', title: '厂子散的那年', owner: 'persona:xiaoman', from: ['persona:xiaoman'], tags: ['下岗'], body: '厂区改成了菜市场，妈妈收摊后捡过菜叶；这一段回忆很长很长。', legacy: true, revision: 0 },
  { id: 't1', kind: 'taste', title: '漫长的季节', owner: 'persona:xiaoman', from: ['persona:xiaoman'], tags: ['影视'], body: '苦是拿玩笑包着写的。', legacy: true, revision: 0 },
  { id: 's1', kind: 'stance', title: '人不是好人坏人', owner: 'persona:xiaoman', from: ['m_family_3', 'm_work_2'], tags: [], body: '评判留给读者，不替读者喊。', legacy: true, revision: 0 },
  { id: 'n1', kind: 'study', title: '新笔记', owner: 'persona:xiaoman', from: [], tags: ['技法'], body: 'study 正文。', revision: 1 }
]

function response() {
  return { statusCode: 0, body: '', writeHead(status) { this.statusCode = status }, end(body) { this.body = body } }
}
const fakeHost = () => ({ env: {}, text: String, sendError, sendJson, authorizeRoot })
async function invoke(handlers, endpoint, request, allowlist) {
  const res = response()
  await handlers[endpoint]({ res, request, context: { env: {} }, allowlist })
  return { status: res.statusCode, payload: JSON.parse(res.body) }
}

async function tempLibrary(t) {
  const base = await mkdtemp(join(tmpdir(), 'os319d-desk-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, '夹具库')
  const env = { LOCALAPPDATA: join(base, 'local'), APPDATA: join(base, 'local') }
  await mkdir(join(root, '.openstory'), { recursive: true })
  await mkdir(join(root, '正文'), { recursive: true })
  await writeFile(join(root, '.openstory', 'project.json'), JSON.stringify({
    spec: 'openstory-project@4', schemaVersion: 4, projectId: 'proj_os319d', name: '夹具库', kind: 'novel',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    carriers: { primary: 'openstory.carrier.novel', enabled: ['openstory.carrier.novel'], revision: 1 }
  }), 'utf-8')
  await writeFile(join(root, '.openstory', 'ui-state.json'), '{}', 'utf-8')
  await writeFile(join(root, '正文', '001-章节.md'), '# 第一章\n\n正文内容。\n', 'utf-8')
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '夹具库' }] }), 'utf-8')
  return { base, root, env, preferencesPath }
}

test('OS-319d·纯视图：按 kind 分组顺序、计数、owner/from 文案、正文直显、空库仍有书桌', () => {
  const items = deskItems()
  const state = {
    mode: 'desk',
    desk: { items, counts: { total: 4, memory: 1, taste: 1, stance: 1, study: 1, habit: 0 }, activeId: 'm1', form: { kind: 'note' } }
  }
  const html = knowledgeBaseHtml(state)
  const at = (kind) => html.indexOf(`data-kb-desk-kind="${kind}"`)
  const order = ['memory', 'taste', 'stance', 'study'].map(at)
  assert.ok(order.every((value) => value >= 0), `缺分组：${JSON.stringify(order)}`)
  assert.ok(order.every((value, index) => index === 0 || value > order[index - 1]), `分组顺序错：${JSON.stringify(order)}`)
  assert.equal(at('habit'), -1, '空组不出容器')
  assert.match(html, /记忆 <span class="count">1<\/span>/u)
  assert.match(html, /审美 <span class="count">1<\/span>/u)
  assert.match(html, /立场 <span class="count">1<\/span>/u)
  assert.match(html, /读书笔记 <span class="count">1<\/span>/u)
  assert.equal((html.match(/kb-desk-row/gu) ?? []).length, 4)
  assert.match(html, /owner: persona:xiaoman · 来自 m_family_3, m_work_2/u)
  assert.match(html, /旧档/u)
  assert.match(html, /厂区改成了菜市场/u, '点开条目的正文直接显示')
  assert.ok(!html.includes('---'), '不显示 front matter 分隔符')
  const emptyDesk = knowledgeBaseHtml({ mode: 'desk', libraries: [], desk: { items: [], counts: {}, form: {} } })
  assert.match(emptyDesk, /class="[^"]*kb-desk"/u)
  assert.match(emptyDesk, /人格库还没有篇目/u)
  const docs = knowledgeBaseHtml({ loaded: true, libraries: [], form: {} })
  assert.match(docs, /还没有知识库/u, '默认 docs 模式的空态不变')
  assert.match(docs, /data-kb-desk-mode="desk"/u, '空库页也能切到书桌')
})

test('OS-319d·控制器：模式切换触发 GET desk、点开选中、写笔记后重拉列表', async () => {
  const state = { view: 'knowledge-base', current: { path: '/fixture/lib' }, knowledgeBase: {} }
  const calls = []
  const api = async (path, options) => {
    calls.push({ path, options })
    if (path.startsWith('/api/knowledge/persona/desk')) {
      const items = calls.some((call) => call.path === '/api/knowledge/persona/note') ? [...deskItems(), { id: 'study_desk_1', kind: 'study', title: '新笔记2', owner: 'persona:xiaoman', body: '新正文' }] : deskItems()
      return { ok: true, id: 'xiaoman', items, counts: { total: items.length, memory: 1, taste: 1, stance: 1, study: items.length - 3, habit: 0 } }
    }
    if (path === '/api/knowledge/persona/note') return { ok: true, doc: { id: 'study_desk_1' } }
    throw new Error(`unexpected API ${path}`)
  }
  const controller = createKnowledgeBaseController({ state, api, render() {}, esc: String, text: String, go() {} })

  await controller.click({ dataset: { action: 'kb-desk-mode', kbDeskMode: 'desk' }, hasAttribute: () => false })
  assert.equal(state.knowledgeBase.mode, 'desk')
  assert.equal(state.knowledgeBase.desk.items.length, 4)
  assert.ok(calls.some((call) => call.path.startsWith('/api/knowledge/persona/desk')))

  await controller.click({ dataset: { action: 'kb-desk-open', kbDeskDoc: 's1' }, hasAttribute: () => false })
  assert.equal(state.knowledgeBase.desk.activeId, 's1')

  await controller.input({ id: 'kb-desk-title', value: '新笔记2' })
  await controller.input({ id: 'kb-desk-body', value: '新正文内容足够长' })
  await controller.input({ id: 'kb-desk-tags', value: '技法，人物\n随笔' })
  await controller.input({ id: 'kb-desk-from', value: 'm_family_3、m_work_2' })
  assert.equal(controller.change({ id: 'kb-desk-kind', value: 'theory' }), true)

  await controller.click({ dataset: { action: 'kb-desk-save' }, hasAttribute: () => false })
  const post = calls.find((call) => call.path === '/api/knowledge/persona/note')
  assert.ok(post, '写笔记发了 POST')
  const body = JSON.parse(post.options.body)
  assert.equal(body.title, '新笔记2')
  assert.equal(body.kind, 'theory')
  assert.deepEqual(body.tags, ['技法', '人物', '随笔'])
  assert.deepEqual(body.from, ['m_family_3', 'm_work_2'])
  assert.equal(body.id, 'xiaoman')
  assert.equal(state.knowledgeBase.desk.items.length, 5, '保存后重拉列表可见新条目')
  assert.match(state.knowledgeBase.desk.notice, /已写入/u)
})

test('OS-319d·真 daemon HTTP：GET desk 双读计数、POST note 落盘与日志、回读可见新 study', async (t) => {
  const { root, env, preferencesPath } = await tempLibrary(t)
  const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
  t.after(() => daemon.close())
  const origin = `http://127.0.0.1:${daemon.port}`
  const deskUrl = `${origin}/api/knowledge/persona/desk?root=${encodeURIComponent(root)}&id=xiaoman`

  const before = await fetch(deskUrl).then((res) => res.json())
  assert.equal(before.ok, true, JSON.stringify(before))
  assert.equal(before.counts.memory, 34, '旧 memories.json 双读 34 条')
  assert.equal(before.counts.taste, 23, '旧 persona.json taste 双读 23 条')
  assert.equal(before.counts.stance, 6, '旧 persona.json stance 双读 6 条')
  assert.ok(before.items.every((item) => typeof item.body === 'string'), '条目自带解析后的 body')

  const saved = await fetch(`${origin}/api/knowledge/persona/note`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root, id: 'xiaoman', title: '书桌记的一条', body: '正文：她把苦写成玩笑。', kind: 'appreciation', tags: ['影视'], from: ['m_family_3'] })
  }).then((res) => res.json())
  assert.equal(saved.ok, true, JSON.stringify(saved))
  assert.equal(saved.revision, 1)
  assert.match(saved.file, /^\.openstory\/persona\/xiaoman\/study\/study_desk_/u)

  const md = await readFile(join(root, ...saved.file.split('/')), 'utf8')
  assert.match(md, /owner: persona:xiaoman/u)
  assert.match(md, /kind: study/u)
  assert.match(md, /when: appreciation/u)
  assert.match(md, /书桌记的一条/u)
  const logDir = join(root, '.openstory', 'log', '人格')
  const logFiles = (await readdir(logDir)).filter((name) => name.endsWith('.jsonl'))
  assert.ok(logFiles.length > 0, '人格日志目录必须有 jsonl')
  const logText = (await Promise.all(logFiles.map((name) => readFile(join(logDir, name), 'utf8')))).join('\n')
  assert.match(logText, /"module":"人格"/u)
  assert.match(logText, /study_desk_/u)

  const after = await fetch(deskUrl).then((res) => res.json())
  assert.equal(after.counts.study, 1, '写入后 study 组出现一条')
  assert.ok(after.items.some((item) => item.id === saved.doc.id && item.title === '书桌记的一条'), '新条目回读可见')
})

test('OS-319d·反证：未授权 root→403、空标题→400、缺 personaStore→PLUGIN_DEGRADED', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'os319d-deny-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const allowed = join(base, '授权库')
  const allowlist = createRootAllowlist([{ path: allowed }])
  const handlers = createHandlers({ host: fakeHost(), service: {} })

  const denied = await invoke(handlers, 'knowledgePersonaDeskGet', { root: join(base, '未授权库') }, allowlist)
  assert.equal(denied.status, 403)
  assert.equal(denied.payload.error.code, 'NO_LIBRARY')

  const emptyTitle = await invoke(handlers, 'knowledgePersonaNotePut', { root: allowed, title: '  ', body: '有正文' }, allowlist)
  assert.equal(emptyTitle.status, 400)
  assert.equal(emptyTitle.payload.error.code, 'INVALID_ENTRY')

  const emptyBody = await invoke(handlers, 'knowledgePersonaNotePut', { root: allowed, title: '有标题', body: '  ' }, allowlist)
  assert.equal(emptyBody.status, 400)
  assert.equal(emptyBody.payload.error.code, 'INVALID_ENTRY')

  const degraded = await invoke(handlers, 'knowledgePersonaDeskGet', { root: allowed }, allowlist)
  assert.equal(degraded.status, 503)
  assert.equal(degraded.payload.error.code, 'PLUGIN_DEGRADED')

  // 生产接线：activate 必须从 context.resolve('persona.store') 拿句柄并转交 handler。
  const seen = []
  const contribution = await activate({
    host: { ...fakeHost(), knowledgeRuntimeOptions: null },
    resolve: (id) => {
      seen.push(id)
      if (id === 'base.write') return { ok: true, capability: {} }
      if (id === 'persona.store') return { ok: true, capability: { list: async () => ({ ok: true, id: 'xiaoman', items: [], counts: { total: 0 } }) } }
      return { ok: false }
    }
  })
  assert.ok(seen.includes('persona.store'), 'activate 解析 persona.store 句柄')
  const wired = await invoke(contribution.handlers, 'knowledgePersonaDeskGet', { root: allowed }, allowlist)
  assert.equal(wired.status, 200, JSON.stringify(wired.payload))
  assert.equal(wired.payload.id, 'xiaoman')
})
