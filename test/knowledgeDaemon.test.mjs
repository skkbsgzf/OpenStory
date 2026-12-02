import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { previewKnowledgeLibrary, registerKnowledgeLibrary, setKnowledgeLibraryState } from '../src/modules/knowledge-base/knowledgeLibraryStore.mjs'

async function knowledgeFixture(base, id = 'e2e', name = 'E2E 知识库', category = '') {
  const root = join(base, id)
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'knowledge.base.json'), JSON.stringify({ schema: 'openstory.knowledge-base@1', schemaVersion: 1, id, name, ...(category ? { category, categories: [category] } : {}), version: '1.0.0', vendor: 'OpenStory', license: 'MIT', documentEntry: 'docs/index.md', formats: ['.md'], exclude: [], retrievalDefaults: { topK: 6, minScore: 0.3, budgetChars: 6000 }, tagMap: {}, nodeMap: {}, edgeMap: {} }))
  await writeFile(join(root, 'docs/index.md'), '# 索引\n\n跨项目知识。')
  await writeFile(join(root, 'docs/技法.md'), '# 三拍法\n\n代价、失效、兑现。 #技法')
  return root
}

test('知识库真实 daemon：preview→confirm→列表/文档/图谱；源只读；坏 ref 拒绝', async () => {
  await withTempDaemon(async (fixture) => {
    const source = await knowledgeFixture(fixture.base)
    const before = await readFile(join(source, 'docs/技法.md'))
    const preview = await previewKnowledgeLibrary({ root: source }, fixture.env)
    assert.equal(preview.ok, true)
    const registered = await fixture.json('/api/knowledge/library/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ previewId: preview.previewId, confirm: true }) })
    assert.equal(registered.status, 200, JSON.stringify(registered.payload))
    const list = await fixture.json('/api/knowledge/libraries')
    assert.equal(list.status, 200, JSON.stringify(list.payload))
    assert.equal(list.payload.libraries.length, 1)
    assert.equal(list.payload.libraries[0].root, undefined)
    const docs = await fixture.json('/api/knowledge/documents?libraryId=e2e')
    assert.equal(docs.status, 200, JSON.stringify(docs.payload))
    assert.equal(docs.payload.documents.length, 2)
    assert.equal(docs.payload.indexStatus, 'stale', 'runtime 未安装不能伪装 fresh')
    if (docs.status >= 500) console.error('KB_DOCS_500', docs.payload)
    const doc = await fixture.json('/api/knowledge/document?libraryId=e2e&documentRef=docs/%E6%8A%80%E6%B3%95.md')
    assert.equal(doc.status, 200, JSON.stringify(doc.payload))
    assert.equal(doc.payload.document.ref, 'docs/技法.md')
    const graph = await fixture.json('/api/knowledge/graph?libraryId=e2e')
    assert.equal(graph.payload.graph.nodes.some((node) => node.kind === 'document'), true)
    const escape = await fixture.json('/api/knowledge/document?libraryId=e2e&documentRef=../secret.md')
    assert.equal(escape.status, 403)
    assert.equal(escape.payload.error.code, 'PATH_ESCAPE')
    assert.deepEqual(await readFile(join(source, 'docs/技法.md')), before)
    await fixture.close()
  })
})

test('知识库真实 daemon：空库脚手架创建文件；文档分类与 tags 分离', async () => {
  await withTempDaemon(async (fixture) => {
    const root = join(fixture.base, 'empty-kb')
    await mkdir(root)
    const created = await fixture.json('/api/knowledge/library/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'empty-created', name: '新空库', root, category: '写作', categories: ['技法'] })
    })
    assert.equal(created.status, 200, JSON.stringify(created.payload))
    assert.deepEqual(created.payload.library.classification, { category: '写作', categories: ['写作', '技法'] })
    assert.match(await readFile(join(root, 'docs/index.md'), 'utf8'), /# 新空库/u)
    const docs = await fixture.json('/api/knowledge/documents?libraryId=empty-created')
    assert.equal(docs.status, 200, JSON.stringify(docs.payload))
    assert.deepEqual(docs.payload.classification, { category: '写作', categories: ['写作', '技法'] })
    assert.deepEqual(docs.payload.documents[0].tags, [])
    assert.deepEqual(docs.payload.errors, [])
    assert.deepEqual(docs.payload.warnings, [])
    const duplicate = await fixture.json('/api/knowledge/library/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'other-id', root })
    })
    assert.equal(duplicate.status, 400)
    assert.equal(duplicate.payload.error.code, 'INVALID_ENTRY')
  })
})

test('知识库真实 daemon：无 libraryId 的 documents 聚合全局只读 catalog，disabled 不参与', async () => {
  await withTempDaemon(async (fixture) => {
    const roots = [
      await knowledgeFixture(fixture.base, 'catalog-a', '甲库', '写作'),
      await knowledgeFixture(fixture.base, 'catalog-b', '乙库', '参考')
    ]
    for (const root of roots) {
      const preview = await previewKnowledgeLibrary({ root }, fixture.env)
      assert.equal(preview.ok, true, JSON.stringify(preview))
      const registered = await fixture.json('/api/knowledge/library/register', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ previewId: preview.previewId, confirm: true })
      })
      assert.equal(registered.status, 200, JSON.stringify(registered.payload))
    }
    const catalog = await fixture.json('/api/knowledge/documents')
    assert.equal(catalog.status, 200, JSON.stringify(catalog.payload))
    assert.equal(catalog.payload.scope, 'global')
    assert.equal(catalog.payload.items.length, 4)
    assert.deepEqual(catalog.payload.libraries.map((library) => library.libraryId), ['catalog-a', 'catalog-b'])
    assert.equal(catalog.payload.documents, undefined)
    const encoded = JSON.stringify(catalog.payload)
    for (const root of roots) assert.equal(encoded.includes(root), false)
    for (const item of catalog.payload.items) {
      assert.equal(item.text, undefined)
      assert.equal(item.root, undefined)
      assert.equal(item.realRoot, undefined)
      assert.equal(item.documentRef, item.ref)
      assert.equal(item.libraryVersion, '1.0.0')
      assert.equal(item.classification.category, item.libraryId === 'catalog-a' ? '写作' : '参考')
    }
    const filtered = await fixture.json('/api/knowledge/documents?categories=' + encodeURIComponent('参考'))
    assert.equal(filtered.status, 200, JSON.stringify(filtered.payload))
    assert.equal(filtered.payload.items.length, 2)
    assert.ok(filtered.payload.items.every((item) => item.libraryId === 'catalog-b'))
    const disabled = await setKnowledgeLibraryState('catalog-b', { enabled: false }, fixture.env)
    assert.equal(disabled.ok, true)
    const enabled = await fixture.json('/api/knowledge/documents')
    assert.equal(enabled.status, 200, JSON.stringify(enabled.payload))
    assert.ok(enabled.payload.items.every((item) => item.libraryId === 'catalog-a'))
    const single = await fixture.json('/api/knowledge/documents?libraryId=catalog-a')
    assert.equal(single.status, 200, JSON.stringify(single.payload))
    assert.equal(single.payload.libraryId, 'catalog-a')
    assert.equal(single.payload.documents.length, 2)
  })
})

test('知识库 daemon：模块停用后数据保留，端点 MODULE_DISABLED', async () => {
  await withTempDaemon(async (fixture) => {
    const source = await knowledgeFixture(fixture.base)
    const preview = await previewKnowledgeLibrary({ root: source }, fixture.env)
    await registerKnowledgeLibrary({ previewId: preview.previewId, confirm: true }, fixture.env)
    const disabled = await fixture.json('/api/ui-state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root: fixture.root, state: { 'modules.enabled.knowledge-base': false } }) })
    assert.equal(disabled.status, 200, JSON.stringify(disabled.payload))
    const response = await fixture.json('/api/knowledge/libraries')
    assert.equal(response.status, 409)
    assert.equal(response.payload.error.code, 'MODULE_DISABLED')
    const path = join(fixture.appData, 'OpenStory', 'openstory', 'knowledge-libraries.json')
    assert.equal(JSON.parse(await readFile(path, 'utf8')).libraries.length, 1)
  })
})
