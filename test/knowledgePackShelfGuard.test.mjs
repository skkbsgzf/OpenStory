/**
 * OS-281 知识包货架守卫：夹具不许冒充产品资产。
 *
 * 判例：水浒十回曾以「知识包」身份混进知识库货架；四题材种子包以产品包身份上架，
 * 实际是 HyperGraphRAG 检索验收夹具（7 篇占位＋distractor＋gold）。三判据：
 *   ① 东西在产品资产目录里；② 消费方全是 test/＋tools/；③ 无 fixture 自标、无守卫。
 *
 * 本测试钉四件事：
 *   ① 产品货架 `knowledge-packs/` 只允许显式登记的真内容包；
 *   ② 产品包不得带 `fixture:true`、不得夹带 gold.json／distractor、不靠 exclude 遮罩；
 *   ③ 产品包有内容量下限，占位包不许再上架；
 *   ④ 夹具货架 `test/fixtures/knowledge-packs/` 的包必须自标 fixture:true；
 *   ⑤ tools 下构建脚本不得把 `knowledge-packs/` 当默认输出（落位纪律）；
 *   ⑥ 每个题材包必须是「套路＋基础知识＋经典桥段」三件套，每篇 ≥ 1k 字（框架不留空）。
 *
 * 跑法：node --test test/knowledgePackShelfGuard.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { validateKnowledgeBaseManifest } from '../src/modules/knowledge-base/knowledgeManifest.mjs'
import { assertFixtureOutDir, FIXTURE_OUT_ROOT } from '../tools/productAssets.mjs'

const REPO = join(import.meta.dirname, '..')
const PRODUCT_SHELF = join(REPO, 'knowledge-packs')
const FIXTURE_SHELF = join(REPO, FIXTURE_OUT_ROOT)

/** 产品货架白名单：新增真内容包须在这里显式登记，并过下面的许可/内容量检查。
 * OS-282 起产品货架按题材分包（一包一题材，配 `category`），装与不装由作者/Agent 决定。 */
const PRODUCT_PACKS = Object.freeze([
  'official-starter',
  'dushi-nvpin',
  'gudai-nvpin',
  'xuanhuan-xiuxian',
  'xifang-qihuan',
  'xuanyi-tuili',
  'kehuan',
  'lishi-quanmou',
  'nanpin-dushi',
  'dushi-yineng'
])

/** 产品包内容量下限：平均每篇 Markdown ≥ 20 行。占位包（示例 9 行）过不了。 */
const MIN_AVG_LINES = 20

/** 包内文档数下限：题材包三件套（套路／基础常识／经典桥段）＝3 篇，主力题材包更厚。
 * 门槛压在「篇数」上没意义，真正的占位防线是上面的平均行数与下方三件套检查。 */
const MIN_DOCS = 3

const packsIn = (dir) => (existsSync(dir)
  ? readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory()).sort()
  : [])
const manifestOf = (dir, id) => JSON.parse(readFileSync(join(dir, id, 'knowledge.base.json'), 'utf-8'))
const linesOf = (text) => text.split(/\r?\n/u).length

function markdownFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) markdownFiles(full, out)
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

function mjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) mjsFiles(full, out)
    else if (name.endsWith('.mjs')) out.push(full)
  }
  return out
}

test('产品货架只允许显式登记的真内容包', () => {
  assert.deepEqual(packsIn(PRODUCT_SHELF), [...PRODUCT_PACKS].sort(),
    'knowledge-packs/ 出现未登记目录：人工审核内容后加入 PRODUCT_PACKS，或放进 test/fixtures/knowledge-packs/')
})

test('产品包：manifest 合法、无 fixture 自标、不夹带测试资产、不靠 exclude 遮罩', () => {
  for (const id of PRODUCT_PACKS) {
    const manifest = manifestOf(PRODUCT_SHELF, id)
    const checked = validateKnowledgeBaseManifest(manifest)
    assert.equal(checked.ok, true, `${id} manifest 非法：${(checked.errors || []).join('；')}`)
    assert.notEqual(manifest.fixture, true, `${id} 带 fixture:true，夹具不许上产品货架`)
    assert.equal(existsSync(join(PRODUCT_SHELF, id, 'gold.json')), false, `${id} 目录里夹带 gold.json`)
    assert.equal((manifest.exclude || []).some((item) => /gold\.json$/iu.test(item)), false,
      `${id} 用 exclude 遮罩测试资产——应把测试资产移出产品包`)
    const distractors = markdownFiles(join(PRODUCT_SHELF, id)).filter((file) => /distractor/iu.test(file))
    assert.deepEqual(distractors.map((file) => relative(REPO, file)), [], `${id} 夹带 distractor 文档`)
  }
})

test('产品包内容量下限：平均每篇 ≥ 20 行，占位包不许再上架', () => {
  for (const id of PRODUCT_PACKS) {
    const docs = markdownFiles(join(PRODUCT_SHELF, id))
    assert.ok(docs.length >= MIN_DOCS, `${id} 只有 ${docs.length} 篇文档，够不上产品包`)
    const totalLines = docs.reduce((sum, file) => sum + linesOf(readFileSync(file, 'utf-8')), 0)
    const avg = totalLines / docs.length
    assert.ok(avg >= MIN_AVG_LINES,
      `${id} 平均每篇 ${avg.toFixed(1)} 行 < ${MIN_AVG_LINES}（占位内容？）；真内容可改写白名单，占位包请回夹具区`)
  }
})

test('产品包带题材分类与可扫描的 documentEntry（OS-282 按题材装包靠它）', () => {
  for (const id of PRODUCT_PACKS) {
    if (id === 'official-starter') continue // 首个样板包早于分类协议，不强制
    const manifest = manifestOf(PRODUCT_SHELF, id)
    assert.ok(String(manifest.category ?? '').trim(), `${id} 缺 category，按题材装包就分不了组`)
    assert.ok(existsSync(join(PRODUCT_SHELF, id, manifest.documentEntry)), `${id} 的 documentEntry 指向不存在的文件`)
  }
})

test('题材包三件套不缺件：套路／基础知识／经典桥段各一篇（框架不留空）', () => {
  // 「骨架」＝三篇都在、都够 1k 字量级；缺 changshi（基础知识）的包等于框架有洞，Agent 检索不到常识。
  for (const id of PRODUCT_PACKS) {
    if (id === 'official-starter') continue // 样板包按专题拆（情绪节拍／医疗常识…），不按三件套
    for (const name of ['taolu.md', 'changshi.md', 'qiaoduan.md']) {
      const file = join(PRODUCT_SHELF, id, name)
      assert.ok(existsSync(file), `${id} 缺 ${name}——题材包必须是「套路＋基础知识＋经典桥段」三件套`)
      assert.ok(readFileSync(file, 'utf-8').length >= 1000, `${id}/${name} 不足 1k 字，算占位不算内容`)
    }
  }
})

test('夹具货架：每个包必须自标 fixture:true 且 manifest 合法', () => {
  const ids = packsIn(FIXTURE_SHELF)
  assert.ok(ids.length > 0, `${FIXTURE_OUT_ROOT}/ 为空——检索验收种子包应在这里`)
  for (const id of ids) {
    const manifest = manifestOf(FIXTURE_SHELF, id)
    assert.equal(manifest.fixture, true, `${id} 缺 manifest 级 fixture:true 自标`)
    assert.equal(validateKnowledgeBaseManifest(manifest).ok, true, `${id} manifest 非法`)
    assert.ok(existsSync(join(FIXTURE_SHELF, id, 'gold.json')), `${id} 缺 gold.json 就不是检索夹具了`)
  }
})

test('落位纪律：构建产物不得直写产品资产目录', () => {
  assert.throws(() => assertFixtureOutDir(join(REPO, 'knowledge-packs', 'any-pack'), REPO), /产品资产目录/u)
  assert.equal(assertFixtureOutDir(join(REPO, FIXTURE_OUT_ROOT, 'any-pack'), REPO).product, false)
})

test('落位纪律：tools 下脚本不得把 knowledge-packs 当默认输出', () => {
  const offenders = []
  for (const file of mjsFiles(join(REPO, 'tools'))) {
    const source = readFileSync(file, 'utf-8')
    // 抓 `?? 'knowledge-packs/...'` / `?? "knowledge-packs"` 这类默认值写法（原污染形态）。
    if (/\?\?\s*['"`][^'"`]*knowledge-packs/u.test(source)) offenders.push(relative(REPO, file))
  }
  assert.deepEqual(offenders, [], `这些脚本仍把产品目录当默认输出：${offenders.join(', ')}`)
})
