/**
 * 世界书与知识库的「之前没人真调过」端点：资产、fact 导入、库预览/启停/定制/索引状态/索引同步，
 * 以及知识库配置的未配置态与非法 backend（OS-256 起的补测；此前这些路径无任何测试引用）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { cp, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'

const REPO = join(import.meta.dirname, '..')
// 预览用例只借一个合法产品包做副本；knowledge-packs/ 货架只放真产品包（official-starter）。
const PACK = join(REPO, 'knowledge-packs', 'official-starter')
const post = (fx, path, body) => fx.json(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const put = (fx, path, body) => fx.json(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const query = (root, extra = '') => `root=${encodeURIComponent(root)}${extra}`

test('世界书 from-fact：dryRun 只出计划不写盘；未知事实包回 404', async () => {
  await withTempDaemon(async (fx) => {
    const before = readdirSync(join(fx.root, '世界书')).length
    const dry = await post(fx, '/api/reference/from-fact', { root: fx.root, bookId: 'shuihu', dryRun: true })
    assert.equal(dry.status, 200, JSON.stringify(dry.payload))
    assert.equal(dry.payload.dryRun, true)
    assert.ok(dry.payload.planned.length > 0, '样例事实链应能规划出世界书笔记')
    assert.equal(dry.payload.written.length, 0)
    assert.equal(readdirSync(join(fx.root, '世界书')).length, before, 'dryRun 不许写盘')
    const missing = await post(fx, '/api/reference/from-fact', { root: fx.root, bookId: 'not-a-book', dryRun: true })
    assert.equal(missing.status, 404)
  }, {})
})

test('世界书资产：非图片 400、缺图 404、越界拒绝', async () => {
  await withTempDaemon(async (fx) => {
    const text = await fx.json(`/api/reference/asset?${query(fx.root, `&path=${encodeURIComponent('世界书/笔记.md')}`)}`)
    assert.equal(text.status, 400)
    assert.equal(text.payload.error.code, 'INVALID_ENTRY')
    const missing = await fx.json(`/api/reference/asset?${query(fx.root, `&path=${encodeURIComponent('世界书/没有这张图.png')}`)}`)
    assert.equal(missing.status, 404)
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
    const escape = await fx.json(`/api/reference/asset?${query(fx.root, `&path=${encodeURIComponent('世界书/../正文/x.png')}`)}`)
    assert.ok(escape.status === 400 || escape.status === 403, `越界应拒绝，实得 ${escape.status}`)
  }, {})
})

test('知识库预览：合法包出 previewId＋fingerprint；不存在路径 404', async () => {
  await withTempDaemon(async (fx) => {
    const copy = await mkdtemp(join(tmpdir(), 'kb-pack-preview-'))
    await cp(PACK, copy, { recursive: true })
    const ok = await post(fx, '/api/knowledge/library/preview', { root: copy, id: `preview-check-${Date.now()}` })
    assert.equal(ok.status, 200, JSON.stringify(ok.payload).slice(0, 300))
    assert.ok(ok.payload.previewId)
    assert.match(ok.payload.fingerprint, /^[a-f0-9]{16,}$/u)
    assert.ok(ok.payload.preview && typeof ok.payload.preview === 'object')
    const missing = await post(fx, '/api/knowledge/library/preview', { root: join(REPO, 'not-a-pack') })
    assert.equal(missing.status, 404)
  }, { knowledge: true, productKnowledge: true })
})

test('知识库启停与定制：state 停用/启用与 customization 落库可回读；未知库 404', async () => {
  await withTempDaemon(async (fx) => {
    const libraries = await fx.json('/api/knowledge/libraries')
    const id = libraries.payload.libraries[0].id
    const off = await put(fx, '/api/knowledge/library/state', { libraryId: id, enabled: false })
    assert.equal(off.status, 200)
    assert.equal(off.payload.library.enabled, false)
    const on = await put(fx, '/api/knowledge/library/state', { libraryId: id, enabled: true })
    assert.equal(on.status, 200)
    assert.equal(on.payload.library.enabled, true)

    const customized = await put(fx, '/api/knowledge/library/customization', { libraryId: id, customization: { displayName: '验收改名' } })
    assert.equal(customized.status, 200, JSON.stringify(customized.payload).slice(0, 200))
    const after = await fx.json('/api/knowledge/libraries')
    const record = after.payload.libraries.find((item) => item.id === id)
    assert.equal(record.customization?.displayName, '验收改名')

    const unknown = await put(fx, '/api/knowledge/library/state', { libraryId: 'no-such-library', enabled: true })
    assert.equal(unknown.status, 404)
  }, { knowledge: true, productKnowledge: true })
})

test('知识库索引：status 报新鲜度与修订；sync 缺确认 400，未知库 404', async () => {
  await withTempDaemon(async (fx) => {
    const libraries = await fx.json('/api/knowledge/libraries')
    const id = libraries.payload.libraries[0].id
    const status = await fx.json(`/api/knowledge/index/status?${query('', `&libraryId=${encodeURIComponent(id)}`).slice(1)}`)
    assert.equal(status.status, 200, JSON.stringify(status.payload).slice(0, 200))
    assert.equal(status.payload.libraryId, id)
    assert.ok(status.payload.index?.status, '必须给出索引五态之一')
    assert.match(String(status.payload.contentRevision), /^[a-f0-9]{32,}$/u)

    const noConfirm = await post(fx, '/api/knowledge/index/sync', { libraryId: id, confirm: false })
    assert.equal(noConfirm.status, 400)
    assert.equal(noConfirm.payload.error.code, 'CONFIRM_REQUIRED')
    const unknown = await post(fx, '/api/knowledge/index/sync', { libraryId: 'no-such-library', confirm: true })
    assert.equal(unknown.status, 404)
  }, { knowledge: true, productKnowledge: true, scriptedRetrieval: true })
})

test('知识库配置：未配置时 kbTest 仍 200；非法 backend 写前拒绝且回 400', async () => {
  await withTempDaemon(async (fx) => {
    const fresh = await post(fx, '/api/kb/test', {})
    assert.equal(fresh.status, 200)
    assert.equal(fresh.payload.ok, true)
    const bad = await put(fx, '/api/kb/config', { backend: 'pinax', baseUrl: 'http://127.0.0.1:9', apiKey: 'x' })
    assert.equal(bad.status, 400, JSON.stringify(bad.payload))
    assert.equal(bad.payload.error.code, 'INVALID_ENTRY')
    // 坏值没有落盘：回读仍是默认 backend
    const read = await fx.json('/api/kb/config')
    assert.notEqual(read.payload.config.backend, 'pinax')
  }, {})
})
