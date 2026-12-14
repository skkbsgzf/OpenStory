/**
 * OS-265 备课包 v1（compose）：三格有界上下文＋裁剪记账。
 *
 * 测试纪律（OS-169）：
 *   · 一律临时 daemon（port: 0）＋临时 LOCALAPPDATA＋临时样例库（test/helpers/tempDaemon.mjs）；
 *   · 不连接 8807、不读作者真库；主要断言经生产处理器 `GET /api/compose`；
 *   · 纯函数边角（分片、节切分、世界书选条、掩码等价）用能力面直调作补充。
 *
 * 返工记录（监督线复核 2026-12-03）：
 *   · author ⊇ writer 强断言（P0-1）；
 *   · 多事实书按 bookId 隔离、degraded 按目标书判定（P0-2）；
 *   · 世界书掩码/行内标签/tag 边与 referenceStore 逐字对照（P1-1）；
 *   · fact 兜底只取 adopted、只拼该章及之前事件（P1-2）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { MCP_TOOL_NAMES } from '../src/host/mcp.mjs'
import { proseCapability } from '../src/modules/prose/index.mjs'
import {
  extractInlineTags as referenceInlineTags,
  extractWikiLinks as referenceWikiLinks,
  maskCode as referenceMaskCode
} from '../src/modules/worldbook/referenceStore.mjs'

const composeCapability = proseCapability['prose.compose']
const query = (root, extra) => `root=${encodeURIComponent(root)}${extra}`

async function writeOutline(root, chapter, text, extraChapters = '') {
  const part = Math.max(1, Math.ceil(chapter / 100))
  const file = join(root, '正文', '大纲', `part-${String(part).padStart(2, '0')}.md`)
  await mkdir(join(root, '正文', '大纲'), { recursive: true })
  await writeFile(file, `# 大纲\n\n## 第${chapter}章\n\n${text}\n${extraChapters}`, 'utf-8')
  return file
}

/** 库内全部文件相对路径（**含 `.` 开头的隐藏目录**，用来证明「不落盘」是真的）。 */
async function listTree(root) {
  const out = []
  const walk = async (dir, prefix) => {
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(join(dir, entry.name), rel)
      else out.push(rel)
    }
  }
  await walk(root, '')
  return out.sort()
}

/** 在样例库旁再放一本事实书（可选自带独立 wiki），用于多书隔离断言。 */
async function writeSecondBook(root, { bookId, chapters, summaries }) {
  const entries = chapters.map((chapter, index) => ({
    schema: 'fact.data/v3',
    id: `${bookId}-plot-${index + 1}`,
    layer: 'plot',
    name: `${bookId}事件${index + 1}`,
    domain: bookId,
    status: 'adopted',
    provenance: { mode: 'author', book: bookId, book_id: bookId, chapters: [chapter], scenes: [] },
    fingerprint: { vec: null, metrics: { source: 'fixture' } },
    fact: `${bookId}第${chapter}章事件。`,
    events: [{ index: 1, who: '甲', channel: 'action', content: `${bookId}事件${index + 1}` }]
  }))
  await writeFile(join(root, '故事源', `${bookId}.json`), JSON.stringify({
    book: { id: bookId, title: bookId }, revision: 1, entries
  }, null, 2), 'utf-8')
  if (summaries) {
    await writeFile(join(root, '故事源', `${bookId}.wiki.json`), JSON.stringify({
      derivedFrom: { factRevision: 1, schema: 'openstory-wiki-derived@2' },
      chapterSummaries: summaries
    }, null, 2), 'utf-8')
  }
}

test('能力面：prose.compose 已登记，分片 100 章一片、节切分兼容「第01章」', () => {
  assert.equal(typeof composeCapability.compose, 'function')
  assert.equal(composeCapability.outlineFileOf(5), '正文/大纲/part-01.md')
  assert.equal(composeCapability.outlineFileOf(100), '正文/大纲/part-01.md')
  assert.equal(composeCapability.outlineFileOf(101), '正文/大纲/part-02.md')
  // 工单要求：1000 章级分片（part-10）
  assert.equal(composeCapability.outlineFileOf(1000), '正文/大纲/part-10.md')
  assert.equal(composeCapability.outlineFileOf(1001), '正文/大纲/part-11.md')
  const full = '# 大纲\n\n## 第5章\n\n甲段\n\n### 小节\n乙\n\n## 第6章\n丙'
  assert.equal(composeCapability.outlineSectionOf(full, 5), '甲段\n\n### 小节\n乙')
  assert.equal(composeCapability.outlineSectionOf(full, 7), null)
  // 前导零：`## 第01章` 与「第 1 章」同章；`## 第1章外传` 按第 1 章节取（右边界与 OS-260 同款，见 LIMITATIONS）。
  assert.equal(composeCapability.outlineSectionOf('## 第01章\n甲', 1), '甲')
  assert.equal(composeCapability.outlineSectionOf('## 第1章外传\n甲', 1), '甲')
  assert.deepEqual(composeCapability.COMPOSE_BUDGET.worldbook.maxEntries, 8)
  assert.deepEqual(composeCapability.COMPOSE_BUDGET.recap.maxChars, 2000)
})

test('P1-1 反例：掩码／行内标签／双链与 referenceStore 逐字等价（代码块内的不算真标签/链接）', () => {
  const cases = [
    '正文 #人物 和 #人物/梁山',
    '代码 `#不是标签` 后面 #真标签',
    '```js\nconst a = 1 // #假标签\n[[假链接]]\n```\n#真的',
    'foo#bar 不算， #baz 算',
    '#123 数字不算',
    '[[林冲]] 与 [[高俅|高太尉]] 与 [[宋江#生平]] 与 ![[图.png]]',
    '~~~\n[[代码内]]\n~~~\n[[代码外]]'
  ]
  for (const sample of cases) {
    assert.equal(composeCapability.maskCodeLocal(sample), referenceMaskCode(sample), `maskCode 漂移：${sample}`)
    assert.deepEqual(composeCapability.extractInlineTagsLocal(sample), referenceInlineTags(sample), `行内标签漂移：${sample}`)
    assert.deepEqual(
      composeCapability.extractWikiLinksLocal(sample),
      referenceWikiLinks(sample).map((link) => link.target),
      `双链漂移：${sample}`
    )
  }
  // 反例单独钉一次：代码块里的标签/链接必须为空。
  assert.deepEqual(composeCapability.extractInlineTagsLocal('```\n#假\n[[假]]\n```'), [])
  assert.deepEqual(composeCapability.extractWikiLinksLocal('```\n[[假]]\n```'), [])
})

test('P0-1 世界书：author 必含 writer 全部条目（按 path），有未来条目时严格更多', () => {
  const note = (title, firstChapter, extra = {}) => ({
    path: `世界书/人物/${title}.md`, rel: `人物/${title}.md`, title, tags: ['人物'], firstChapter,
    links: [], excerpt: '', isTagNote: false, ...extra
  })
  const notes = [note('高俅', 2), note('林冲', 7), note('武松', 23), note('宋江', 18)]
  const writer = composeCapability.selectWorldbook(notes, { outlineText: '林冲被高俅陷害', chapter: 5, view: 'writer' })
  const author = composeCapability.selectWorldbook(notes, { outlineText: '林冲被高俅陷害', chapter: 5, view: 'author' })
  const writerPaths = writer.entries.map((entry) => entry.path)
  const authorPaths = author.entries.map((entry) => entry.path)
  assert.ok(writerPaths.length > 0)
  for (const path of writerPaths) assert.ok(authorPaths.includes(path), `author 缺 writer 的条目：${path}`)
  assert.ok(author.entries.length > writer.entries.length, `writer ${writer.entries.length} / author ${author.entries.length} 应严格更多`)
  // writer 不得剧透第 7 章才首现的林冲
  assert.ok(!writerPaths.includes('世界书/人物/林冲.md'))
  assert.ok(authorPaths.includes('世界书/人物/林冲.md'))
})

test('P0-1 世界书：writer 已满 8 条时 author 只补未来条目且不挤掉 writer 的（裁剪正例）', () => {
  const note = (index) => ({
    path: `世界书/资料/条目${index}.md`, rel: `资料/条目${index}.md`, title: `条目${index}`,
    tags: ['资料'], firstChapter: 0, links: [], excerpt: '', isTagNote: false
  })
  // 12 条原生共识（firstChapter=0）→ writer 已超 8 条，必须裁到 8 并记 clipped。
  const notes = Array.from({ length: 12 }, (_, index) => note(index + 1))
  const writer = composeCapability.selectWorldbook(notes, { outlineText: '', chapter: 5, view: 'writer' })
  assert.equal(writer.count, 8, '世界书格不得超过 8 条')
  assert.equal(writer.clipped, true, '12 个候选、8 条预算必须记裁剪')
  assert.equal(writer.candidates, 12)
  // 再加一条未来条目：writer 仍 8 条且不包含它；author 仍 8 条且**包含 writer 全部 8 条**。
  const future = note(99)
  future.firstChapter = 40
  future.path = '世界书/资料/未来.md'
  future.rel = '资料/未来.md'
  future.title = '未来'
  const all = [...notes, future]
  const writer2 = composeCapability.selectWorldbook(all, { outlineText: '', chapter: 5, view: 'writer' })
  const author2 = composeCapability.selectWorldbook(all, { outlineText: '', chapter: 5, view: 'author' })
  assert.equal(writer2.count, 8)
  assert.ok(!writer2.entries.some((entry) => entry.path === '世界书/资料/未来.md'))
  assert.equal(author2.count, 8)
  for (const entry of writer2.entries) {
    assert.ok(author2.entries.some((item) => item.path === entry.path), `author 挤掉了 writer 的 ${entry.path}`)
  }
})

test('P1-1 tag 笔记不参与候选，但行内标签参与 tag 关联（与 referenceStore 同口径）', async () => {
  await withTempDaemon(async (fx) => {
    await mkdir(join(fx.root, '世界书', '标签'), { recursive: true })
    await mkdir(join(fx.root, '世界书', '资料'), { recursive: true })
    // 标签定义笔记本身不能进世界书格
    await writeFile(join(fx.root, '世界书', '标签', '自定义标签.md'), '---\nkind: tag\ntag: 自定义\ndescription: 测试标签\n---\n\n# 自定义\n', 'utf-8')
    // 条目甲只有行内标签（frontmatter 无 tags），条目乙靠行内标签与甲关联
    await writeFile(join(fx.root, '世界书', '资料', '甲.md'), '---\ntitle: 甲\nfirstChapter: 1\n---\n\n# 甲\n\n正文内容 #自定义 说明。\n', 'utf-8')
    await writeFile(join(fx.root, '世界书', '资料', '乙.md'), '---\ntitle: 乙\nfirstChapter: 2\n---\n\n# 乙\n\n另一条 #自定义 内容。\n', 'utf-8')
    await writeOutline(fx.root, 5, '甲与乙都提到自定义。')
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    const titles = payload.worldbook.entries.map((entry) => entry.title)
    assert.ok(!titles.includes('自定义'), 'tag 笔记不得作为世界书条目')
    assert.ok(titles.includes('甲'), '大纲点名的条要在')
    assert.ok(titles.includes('乙'), '行内标签应让同 tag 条目补进关联')
    const jia = payload.worldbook.entries.find((entry) => entry.title === '甲')
    assert.ok(jia.tags.includes('自定义'), '行内标签必须进 tags（不能只看 frontmatter）')
  }, {})
})

// OS-270 合法改写（原断言 `knowledge === null` 是「留位给 OS-270」，本单正是点亮它）：
// 改为断言第四格在位、≤2 问、独立预算，且无知识库时降级如实标注（不静默成没有这格）。断言不弱于原来。
test('OS-270 端点：水浒第 5 章 writer 出四格、每格在预算内、clipped 与实测相符且不落盘', async () => {
  await withTempDaemon(async (fx) => {
    const outlineBody = '### 一句话概括\n林冲在白虎堂前被高俅设局。\n\n### 核心故事经过\n- 高俅卖刀诱骗\n- 鲁智深在野猪林接应'
    await writeOutline(fx.root, 5, outlineBody)
    // listTree 含点目录：连 `.history/`、`.openstory/` 都算——备课包不许写任何东西。
    const before = await listTree(fx.root)
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    assert.equal(payload.chapter, 5)
    assert.equal(payload.view, 'writer')
    assert.equal(payload.bookId, 'shuihu', '库里只有一本事实书时自动解析')
    assert.equal(typeof payload.outline, 'object')
    assert.equal(payload.outline.file, '正文/大纲/part-01.md')
    assert.equal(payload.outline.text, outlineBody)
    assert.ok(Array.isArray(payload.worldbook.entries))
    assert.ok(payload.worldbook.entries.length <= 8, '世界书格不得超过 8 条')
    for (const entry of payload.worldbook.entries) {
      assert.equal(typeof entry.title, 'string')
      assert.ok(entry.path.startsWith('世界书/'), `世界书条目路径应在 世界书/ 下：${entry.path}`)
      assert.ok(Array.isArray(entry.tags))
      assert.ok(['outline', 'graph', 'tag', 'recent'].includes(entry.reason))
    }
    assert.ok(payload.recap.chars <= 2000, `前情格超预算：${payload.recap.chars}`)
    assert.equal(payload.recap.source, 'wiki', '样例库有 enrich 产物，前情应来自 chapterSummaries')
    assert.deepEqual(payload.recap.chapters, [1, 2, 3, 4], '前情只拼到 N−1')
    assert.equal(payload.recap.degraded, undefined)
    assert.equal(payload.knowledge?.enabled, true, '知识格已点亮（不再是 null 留位）')
    assert.ok(Array.isArray(payload.knowledge.questions))
    assert.ok(payload.knowledge.questions.length <= 2, '知识格 ≤2 问')
    assert.ok(payload.knowledge.items.length <= 2)
    assert.equal(payload.budget.knowledge.maxQuestions, 2, '知识格独立预算')
    // 夹具未接知识库：降级必须如实标注且带类型化 code，不许静默成「没有这格」。
    if (payload.knowledge.degraded) {
      assert.equal(payload.knowledge.degraded, 'knowledge-unavailable')
      assert.ok(payload.knowledge.error?.code, '类型化错误必须带 code')
      assert.match(payload.knowledge.note, /无考据/)
    }
    assert.ok(Array.isArray(payload.clipped))
    assert.ok(!payload.clipped.includes('outline'))
    if (payload.worldbook.candidates <= 8) assert.ok(!payload.clipped.includes('worldbook'))
    else assert.ok(payload.clipped.includes('worldbook'))
    assert.deepEqual(await listTree(fx.root), before, 'GET /api/compose 不许写盘（含隐藏目录）')
  }, {})
})

test('OS-265 端点：同章 author ⊇ writer 且严格更多（可见性过滤真实生效）', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '林冲被高俅设局陷害，白虎堂问罪；也提到武松。')
    const writer = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    const author = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=author')}`)
    assert.equal(writer.status, 200, JSON.stringify(writer.payload))
    assert.equal(author.status, 200, JSON.stringify(author.payload))
    const writerPaths = writer.payload.worldbook.entries.map((entry) => entry.path)
    const authorPaths = author.payload.worldbook.entries.map((entry) => entry.path)
    for (const path of writerPaths) assert.ok(authorPaths.includes(path), `author 缺 writer 的 ${path}`)
    assert.ok(author.payload.worldbook.count > writer.payload.worldbook.count,
      `author ${author.payload.worldbook.count} 应严格多于 writer ${writer.payload.worldbook.count}`)
    assert.ok(authorPaths.includes('世界书/人物/林冲.md'), 'author 视角应看见第 7 章才首现的林冲')
    assert.ok(!writerPaths.includes('世界书/人物/林冲.md'), 'writer 视角不得剧透林冲')
    assert.equal(writer.payload.worldbook.filtered, true)
    assert.equal(author.payload.worldbook.filtered, false)
    const defaultValue = await fx.json(`/api/compose?${query(fx.root, '&chapter=5')}`)
    assert.equal(defaultValue.payload.view, 'writer')
  }, {})
})

test('P0-2 多书隔离：bookId 各按本书取前情，degraded 按目标书判定，互不串', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '测试。')
    // 第二本：有 wiki 且只有第 2、3 章摘要
    await writeSecondBook(fx.root, {
      bookId: 'other',
      chapters: [1, 2, 3],
      summaries: [
        { chapter: 2, title: '乙二', summary: '乙书第2章摘要。' },
        { chapter: 3, title: '乙三', summary: '乙书第3章摘要。' }
      ]
    })
    // 第三本：没有 wiki
    await writeSecondBook(fx.root, { bookId: 'bare', chapters: [1, 2], summaries: null })

    // 多书且未指定 → 明确报错，不静默挑一本
    const ambiguous = await fx.json(`/api/compose?${query(fx.root, '&chapter=5')}`)
    assert.equal(ambiguous.status, 400, JSON.stringify(ambiguous.payload))
    assert.equal(ambiguous.payload.error.code, 'INVALID_ENTRY')
    assert.deepEqual(ambiguous.payload.error.details.books, ['bare', 'other', 'shuihu'])

    const shuihu = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=shuihu')}`)
    assert.equal(shuihu.status, 200, JSON.stringify(shuihu.payload))
    assert.equal(shuihu.payload.bookId, 'shuihu')
    assert.ok(shuihu.payload.recap.text.includes('第1章'))
    assert.ok(!shuihu.payload.recap.text.includes('乙书'))
    assert.equal(shuihu.payload.recap.degraded, undefined)

    const other = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=other')}`)
    assert.equal(other.status, 200, JSON.stringify(other.payload))
    assert.equal(other.payload.bookId, 'other')
    assert.deepEqual(other.payload.recap.chapters, [2, 3], 'other 只拼自己的摘要')
    assert.ok(other.payload.recap.text.includes('乙书第2章'))
    assert.ok(!other.payload.recap.text.includes('误走妖魔'), '不得混入水浒摘要')
    assert.equal(other.payload.recap.degraded, undefined)

    // 没有 wiki 的书：degraded=no-enrich，用本书 fact 事件兜底，不混别的书
    const bare = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=bare')}`)
    assert.equal(bare.status, 200, JSON.stringify(bare.payload))
    assert.equal(bare.payload.recap.degraded, 'no-enrich')
    assert.equal(bare.payload.recap.source, 'fact')
    assert.ok(bare.payload.recap.text.includes('bare事件'))
    assert.ok(!bare.payload.recap.text.includes('误走妖魔'))

    const missing = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=nope')}`)
    assert.equal(missing.status, 404)
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
  }, {})
})

test('P0-2 有 wiki 但 N−1 之前没有摘要 → degraded=no-summary，不许空格无信号', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '测试。')
    // 第二本：wiki 只有第 9 章摘要；第 5 章备课必须报 no-summary 而不是假装有前情
    await writeSecondBook(fx.root, {
      bookId: 'late',
      chapters: [1],
      summaries: [{ chapter: 9, title: '九', summary: '第9章才有的摘要。' }]
    })
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=late')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.recap.degraded, 'no-summary')
    assert.equal(payload.recap.source, 'fact', '有 fact 兜底就用事实事件标题')
    assert.ok(payload.recap.text.includes('late事件'), '兜底文本不应为空')
    assert.ok(!payload.recap.text.includes('第9章'), 'N 之后的内容不许带进来')
  }, {})
})

test('复核反例：旧库旁路档（拆解汇总／拆解索引／同名目录／隐藏档）不许被当成第二本书', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '高俅设局。')
    // 旧库升级会把 拆解/ 整目录搬进 故事源/，这两个旁路档会原样留下
    await writeFile(join(fx.root, '故事源', '拆解汇总.json'), JSON.stringify({ summary: [] }), 'utf-8')
    await writeFile(join(fx.root, '故事源', '拆解索引.json'), JSON.stringify({ index: [] }), 'utf-8')
    // 同名目录、隐藏档也不算书
    await mkdir(join(fx.root, '故事源', 'cachedir.json'), { recursive: true })
    await writeFile(join(fx.root, '故事源', '.hidden.json'), JSON.stringify({ book: { id: 'h' }, revision: 1, entries: [] }), 'utf-8')
    // 不给 bookId：真书只有 shuihu 一本，必须能自动解析而不是报「多书」
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5')}`)
    assert.equal(status, 200, `旁路档不许让单书库变成多书：${JSON.stringify(payload)}`)
    assert.equal(payload.bookId, 'shuihu')
  }, {})
})

test('复核反例：多章条目不把 N 之后的内容带进前情（剧透口）', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 3, '测试。')
    await rm(join(fx.root, '故事源', 'shuihu.wiki.json'), { force: true })
    // 一条跨章条目：provenance.chapters=[2,4]，事件一个不带章号、一个带 chapter:4
    await writeFile(join(fx.root, '故事源', 'spans.json'), JSON.stringify({
      book: { id: 'spans', title: 'spans' }, revision: 1,
      entries: [{
        schema: 'fact.data/v3', id: 'spans-plot-1', layer: 'plot', name: '跨章事件', domain: 'spans',
        status: 'adopted',
        provenance: { mode: 'author', book: 'spans', book_id: 'spans', chapters: [2, 4], scenes: [] },
        fingerprint: { vec: null, metrics: { source: 'fixture' } },
        fact: '跨两章的条目。',
        events: [
          { index: 1, who: '甲', channel: 'action', content: '第二章内容' },
          { index: 2, who: '甲', channel: 'action', content: '第四章内容', chapter: 4 }
        ]
      }]
    }, null, 2), 'utf-8')
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=3&bookId=spans')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.ok(!payload.recap.text.includes('第四章内容'), `N=3 时第四章内容不许出现：${payload.recap.text}`)
    assert.ok(!payload.recap.text.includes('第二章内容'), '跨章条目事件无章号时无法判定归属，丢弃以免剧透')
  }, {})
})

test('复核反例：author 的 candidates 账目至少不少于 count（不许自相矛盾）', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '测试。')
    const writer = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    const author = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=author')}`)
    for (const [label, payload] of [['writer', writer.payload], ['author', author.payload]]) {
      assert.ok(payload.worldbook.count <= payload.worldbook.candidates, `${label} 的 count 不许大于 candidates：${JSON.stringify(payload.worldbook)}`)
    }
    const writerPaths = writer.payload.worldbook.entries.map((item) => item.path)
    const authorPaths = author.payload.worldbook.entries.map((item) => item.path)
    assert.ok(writerPaths.every((path) => authorPaths.includes(path)), 'author 必须包含 writer 全部条目')
  }, {})
})

test('OS-265 端点：无 enrich 产物时前情用 fact 事件标题兜底并标 no-enrich', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '高俅设局。')
    await rm(join(fx.root, '故事源', 'shuihu.wiki.json'), { force: true })
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.recap.degraded, 'no-enrich')
    assert.equal(payload.recap.source, 'fact')
    assert.ok(payload.recap.text.length > 0, 'fact 兜底应给出剧情事件标题')
    assert.ok(payload.recap.chapters.every((no) => no < 5), '兜底也只拼到 N−1')
    assert.equal(payload.outline.text, '高俅设局。')
  }, {})
})

test('P1-2 fact 兜底：只取 adopted、只拼归位章及之前的事件（N 之后的事件不进）', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 4, '测试。')
    // 覆盖样例的 shuihu 主档：一条 draft 不该出现；一条 adopted 条目内混有未来事件。
    await writeFile(join(fx.root, '故事源', 'shuihu.json'), JSON.stringify({
      book: { id: 'shuihu', title: '水浒传' },
      revision: 2,
      entries: [
        {
          schema: 'fact.data/v3', id: 'p1', layer: 'plot', name: '已采纳事件', domain: 'shuihu', status: 'adopted',
          provenance: { book: 'shuihu', book_id: 'shuihu', chapters: [2] },
          events: [
            { index: 1, who: '甲', channel: 'action', title: '第二章事的短标题', content: '第二章事的长描述文字' },
            { index: 2, who: '甲', channel: 'action', title: '第三章事', content: '同章另一件。' },
            { index: 3, who: '甲', channel: 'action', title: '未来章事', content: '这一段属于第 9 章。', chapter: 9 }
          ]
        },
        {
          schema: 'fact.data/v3', id: 'p2', layer: 'plot', name: '草稿事件', domain: 'shuihu', status: 'draft',
          provenance: { book: 'shuihu', book_id: 'shuihu', chapters: [1] },
          events: [{ index: 1, who: '乙', channel: 'action', content: '草稿事件内容' }]
        }
      ]
    }, null, 2), 'utf-8')
    await rm(join(fx.root, '故事源', 'shuihu.wiki.json'), { force: true })
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=4&bookId=shuihu')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.recap.degraded, 'no-enrich')
    assert.ok(payload.recap.text.includes('第二章事的短标题'), '事件标题取 title||content 的较短者')
    assert.ok(!payload.recap.text.includes('第二章事的长描述文字'), '不得取较长的 content')
    assert.ok(payload.recap.text.includes('第三章事'), '同章事件（≤ 归位章）要拼')
    assert.ok(!payload.recap.text.includes('未来章事'), 'N 之后的事件不得带进来')
    assert.ok(!payload.recap.text.includes('草稿事件'), 'draft 条目不得进前情')
  }, {})
})

test('OS-265 端点：前情超 2000 字时裁剪最近章，clipped 记 recap', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '高俅设局。')
    const summaries = Array.from({ length: 10 }, (_, index) => ({
      chapter: index + 1,
      title: `章${index + 1}`,
      // 每章 700 字，前 4 章必然超过 2000 字预算。
      summary: `${index + 1}号|${'甲'.repeat(700)}`
    }))
    await writeFile(join(fx.root, '故事源', 'shuihu.wiki.json'), JSON.stringify({
      derivedFrom: { factRevision: 1, schema: 'openstory-wiki-derived@2' },
      chapterSummaries: summaries
    }, null, 2), 'utf-8')
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=writer')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.ok(payload.clipped.includes('recap'), `应记 recap 裁剪：${payload.clipped.join(',')}`)
    assert.ok(payload.recap.chars <= 2000, `裁剪后仍超预算：${payload.recap.chars}`)
    assert.ok(payload.recap.text.includes('4号|'))
    assert.ok(!payload.recap.text.includes('1号|'))
    assert.ok(payload.recap.chapters.includes(4))
    assert.ok(!payload.recap.chapters.includes(1))
  }, {})
})

test('OS-265 端点：第 N 章没有大纲节 → outline=null，其余两格照常', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '第五章大纲。')
    const { status, payload } = await fx.json(`/api/compose?${query(fx.root, '&chapter=6&view=writer')}`)
    assert.equal(status, 200, JSON.stringify(payload))
    assert.equal(payload.outline, null)
    assert.ok(payload.clipped.includes('outline'))
    assert.ok(Array.isArray(payload.worldbook.entries))
    assert.equal(typeof payload.recap.text, 'string')
    assert.equal(payload.budget.outline.chars, 0)
    const noFile = await fx.json(`/api/compose?${query(fx.root, '&chapter=150')}`)
    assert.equal(noFile.status, 200, JSON.stringify(noFile.payload))
    assert.equal(noFile.payload.outline, null)
    assert.ok(noFile.payload.clipped.includes('outline'))
  }, {})
})

test('OS-265 端点：非法章号/视角/书名回类型化错误；停用 chapters 回 MODULE_DISABLED', async () => {
  await withTempDaemon(async (fx) => {
    const badChapter = await fx.json(`/api/compose?${query(fx.root, '&chapter=0')}`)
    assert.equal(badChapter.status, 400)
    assert.equal(badChapter.payload.error.code, 'INVALID_ENTRY')
    const badView = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&view=omniscient')}`)
    assert.equal(badView.status, 400)
    assert.equal(badView.payload.error.code, 'INVALID_ENTRY')
    const badBook = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=nope')}`)
    assert.equal(badBook.status, 404)
    assert.equal(badBook.payload.error.code, 'NOT_FOUND')
    const disabled = await fx.json('/api/ui-state', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fx.root, state: { 'modules.enabled.chapters': false } })
    })
    assert.equal(disabled.status, 200)
    const blocked = await fx.json(`/api/compose?${query(fx.root, '&chapter=5')}`)
    assert.equal(blocked.status, 409)
    assert.equal(blocked.payload.error.code, 'MODULE_DISABLED')
  }, {})
})

test('OS-265 契约：composeGet 请求/响应形状可校验，GET /api/compose 路由唯一', async () => {
  const { endpointFor, validateRequest, validateResponse } = await import('../src/api/contracts.mjs')
  assert.equal(endpointFor('GET', '/api/compose'), 'composeGet')
  assert.equal(endpointFor('GET', '/api/compose/'), 'composeGet', '容忍结尾斜杠')
  assert.equal(validateRequest('composeGet', { root: 'r', chapter: '5' }).ok, true, 'query 数字串按整数规整')
  assert.equal(validateRequest('composeGet', { root: 'r', chapter: 'x' }).ok, false)
  assert.equal(validateRequest('composeGet', { chapter: 5 }).ok, false, 'root 必填')
  const good = { ok: true, chapter: 5, view: 'writer', bookId: 'shuihu', outline: null, worldbook: { entries: [] }, recap: { text: '' }, knowledge: null, budget: {}, clipped: [] }
  assert.deepEqual(validateResponse('composeGet', good), { ok: true, errors: [] })
  const bad = validateResponse('composeGet', { ok: true, chapter: 5, view: 'writer', worldbook: {}, recap: {}, budget: {} })
  assert.equal(bad.ok, false, '缺 clipped 必须拒绝')
})

test('OS-265 MCP：tools/list 共 80 个（OS-266 扩面＋D2 job_status＋OS-291 plot_plan＋OS-296 workflow_status），openstory_compose 只读语义与 bookId 入参在位', async () => {
  // OS-266：工具面 70 → 72（+openstory_fact_graph）；计数断言随工单口径更新，不是放宽——
  // 同时新增逐名断言，工具表少一个/多一个都仍然红。
  assert.equal(MCP_TOOL_NAMES.length, 80, 'OS-2xx 后 MCP 工具面应为 79（+prose_render / picks_get / picks_set / job_status / workflow_status）')
  assert.ok(MCP_TOOL_NAMES.includes('openstory_compose'))
  assert.ok(MCP_TOOL_NAMES.includes('openstory_fact_graph'))
  const { toolSemanticsOf } = await import('../src/protocol/mcpToolSemantics.mjs')
  assert.equal(toolSemanticsOf('openstory_compose').effect, 'read')
  assert.equal(toolSemanticsOf('openstory_compose').requiredConfirm, 'read')
  // 工具表里的 compose 声明必须含 bookId（MCP 与端点同一 parametrization）
  const mcpSource = await readFile(new URL('../src/host/mcp.mjs', import.meta.url), 'utf-8')
  assert.match(mcpSource, /bookId: \{ type: 'string', description: '事实书 id/, 'openstory_compose 必须声明 bookId')
})

test('P0-2 零条目的书也算一本：多书时仍未指定 → 报错并列出书名（不因看不见而静默选书）', async () => {
  await withTempDaemon(async (fx) => {
    await writeOutline(fx.root, 5, '测试。')
    // 零条目的「空书」：只有主档没有 entries
    await writeFile(join(fx.root, '故事源', 'empty-book.json'), JSON.stringify({
      book: { id: 'empty-book', title: '空书' }, revision: 1, entries: []
    }, null, 2), 'utf-8')
    const ambiguous = await fx.json(`/api/compose?${query(fx.root, '&chapter=5')}`)
    assert.equal(ambiguous.status, 400, JSON.stringify(ambiguous.payload))
    assert.deepEqual(ambiguous.payload.error.details.books, ['empty-book', 'shuihu'])
    // 明确指定空书：不报错，前情为空并有 degraded 信号（没有 wiki）
    const empty = await fx.json(`/api/compose?${query(fx.root, '&chapter=5&bookId=empty-book')}`)
    assert.equal(empty.status, 200, JSON.stringify(empty.payload))
    assert.equal(empty.payload.recap.degraded, 'no-enrich')
    assert.equal(empty.payload.recap.text, '')
  }, {})
})
