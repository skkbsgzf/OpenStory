/**
 * OS-282 产品知识包货架：列得出、装得上、装完能检索。
 *
 * 为什么要测：知识包装进分发包不等于 Agent 能用——库得先登记才有索引、才检索得到。
 * 这一层是「产品货架 → Agent 可检索」的唯一通路，通路上任何一环断了，题材包都只是躺着的文件。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { listProductPacks, groupPacksByCategory, resolvePackRoot, shelfRootOf, PRODUCT_SHELF_DIR } from '../src/modules/knowledge-base/knowledgeShelf.mjs'
import { knowledgeBaseHtml } from '../public/views/knowledgeBaseViews.mjs'
import { withTempDaemon, REPO } from './helpers/tempDaemon.mjs'

test('产品货架：能列出全部题材包，且每个包带题材分类与文档数', async () => {
  const listed = await listProductPacks({ repoRoot: REPO })
  assert.equal(listed.ok, true)
  assert.equal(listed.shelf, join(REPO, PRODUCT_SHELF_DIR))
  const ids = listed.packs.map((pack) => pack.id)
  // 主力包与骨架包都在架上
  for (const id of ['official-starter', 'dushi-nvpin', 'gudai-nvpin', 'xuanhuan-xiuxian', 'xifang-qihuan', 'xuanyi-tuili', 'kehuan', 'lishi-quanmou', 'nanpin-dushi', 'dushi-yineng']) {
    assert.ok(ids.includes(id), `产品货架缺包：${id}`)
  }
  for (const pack of listed.packs) {
    assert.equal(pack.error, undefined, `${pack.id} 读不出来：${pack.error}`)
    assert.ok(pack.docCount > 0, `${pack.id} 一篇文档都没有，装上去也搜不到东西`)
  }
  const dushi = listed.packs.find((pack) => pack.id === 'dushi-nvpin')
  assert.equal(dushi.category, '都市女频')
  assert.ok(dushi.docCount >= 5, `都市女频应做厚（≥5 篇），实际 ${dushi.docCount}`)
  assert.ok(dushi.categories.includes('短篇'), '都市女频的 categories 要能被「短篇」检索命中')
})

test('产品货架：按题材分组，主力题材不与骨架题材混在一起', async () => {
  const listed = await listProductPacks({ repoRoot: REPO })
  const grouped = groupPacksByCategory(listed.packs)
  assert.ok(grouped['都市女频']?.includes('dushi-nvpin'))
  assert.ok(grouped['科幻']?.includes('kehuan'))
  // 每个包只落一个题材组（分类是库级属性，不是文档级）
  const total = Object.values(grouped).reduce((sum, ids) => sum + ids.length, 0)
  assert.equal(total, listed.packs.length)
})

test('包 id 解析：只认货架内的稳定 slug，穿越与不存在一律空串', () => {
  assert.equal(resolvePackRoot(REPO, 'dushi-nvpin'), join(REPO, PRODUCT_SHELF_DIR, 'dushi-nvpin'))
  assert.equal(resolvePackRoot(REPO, '../package.json'), '')
  assert.equal(resolvePackRoot(REPO, 'a/b'), '')
  assert.equal(resolvePackRoot(REPO, 'no-such-pack'), '')
  assert.equal(resolvePackRoot('', 'dushi-nvpin'), '', '没有 repoRoot 时不猜路径')
  assert.equal(shelfRootOf(''), '')
})

test('未装时 shelf 报 installed:false；装了即出现在知识库清单里', async () => {
  await withTempDaemon(async (fixture) => {
    const before = await fixture.json('/api/knowledge/libraries')
    assert.equal(before.status, 200)
    assert.ok(Array.isArray(before.payload.shelf), '清单响应必须带 shelf（已登记与可登记是同一个问题）')
    const pack = before.payload.shelf.find((item) => item.id === 'dushi-nvpin')
    assert.equal(pack.installed, false)
    assert.equal(before.payload.libraries.some((library) => library.id === 'dushi-nvpin'), false)

    const installed = await fixture.json('/api/knowledge/pack/install', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'dushi-nvpin', confirm: true })
    })
    assert.equal(installed.status, 200, JSON.stringify(installed.payload))
    assert.equal(installed.payload.library.id, 'dushi-nvpin')
    assert.equal(installed.payload.library.source, 'seed', '装产品包要标 seed，与作者自指目录的 local 区分开')

    const after = await fixture.json('/api/knowledge/libraries')
    assert.equal(after.payload.shelf.find((item) => item.id === 'dushi-nvpin').installed, true)
    assert.ok(after.payload.libraries.some((library) => library.id === 'dushi-nvpin'))
  })
})

test('装包必须显式确认；不存在的包回 NOT_FOUND', async () => {
  await withTempDaemon(async (fixture) => {
    const noConfirm = await fixture.json('/api/knowledge/pack/install', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'dushi-nvpin' })
    })
    assert.equal(noConfirm.status, 400, '没带 confirm 不许装库')
    assert.equal(noConfirm.payload.error.code, 'CONFIRM_REQUIRED')

    const missing = await fixture.json('/api/knowledge/pack/install', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'no-such-pack', confirm: true })
    })
    assert.equal(missing.status, 404)
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
  })
})

test('装好的题材包能被目录读到：文档全在、分类带上', async () => {
  await withTempDaemon(async (fixture) => {
    const installed = await fixture.json('/api/knowledge/pack/install', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'kehuan', confirm: true })
    })
    assert.equal(installed.status, 200, JSON.stringify(installed.payload))
    const catalog = await fixture.json('/api/knowledge/documents?libraryId=kehuan')
    assert.equal(catalog.status, 200, JSON.stringify(catalog.payload))
    // 带 libraryId 时返回的是逐库扫描结果（documents），不带才是全局目录（items）。
    const items = catalog.payload.documents ?? []
    assert.ok(items.length >= 3, `科幻包至少 3 篇（index＋套路＋桥段），实际 ${items.length}`)
    assert.equal(catalog.payload.classification.category, '科幻', '装完库里应带题材分类')
  })
})

test('知识库页给出货架装包入口：未装给按钮、已装只报状态', () => {
  // 装载通路不能只活在 MCP 里：作者在界面上点一下就该装得上，否则「动态加载」等于只有 Agent 能用。
  const html = knowledgeBaseHtml({
    libraries: [],
    shelf: [
      { id: 'kehuan', name: '科幻 · 设定与推演', category: '科幻', docCount: 4, installed: false },
      { id: 'dushi-nvpin', name: '都市女频 · 套路与常识', category: '都市女频', docCount: 6, installed: true }
    ]
  })
  assert.ok(html.includes('产品货架'), '管理区要能看到货架')
  assert.match(html, /data-action="kb-install-pack" data-kb-pack="kehuan"/u)
  assert.equal(html.includes('data-kb-pack="dushi-nvpin"'), false, '已装的包不再给装按钮')
  assert.ok(html.includes('已装'))
})
