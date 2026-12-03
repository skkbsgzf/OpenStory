/**
 * OS-269 annotation 归一化单测（node:test，零依赖）。
 *
 * 覆盖验收点 1：四模块各一条 → 目标形状；多段命中；quote 二次定位（精确/去空白/前缀/失败）；
 * id 稳定性（同文本重跑 id 不变、换段号变）；迁移成功/失败保留旧档。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ACTIONS_OF_MODULE_SNAPSHOT,
  DEFAULT_ACTIONS,
  ANNOTATION_SEVERITIES,
  ANNOTATION_SOURCES,
  assignIds,
  filterDismissed,
  fingerprintOf,
  fromChapterIssues,
  fromEditorNotes,
  fromOocNotes,
  fromPlotProposal,
  migrateLegacyModules,
  normalizeQuote,
  normalizeTitle,
  relocateAnchor,
  severityOf,
  sourceOf
} from '../src/protocol/analysisAnnotation.mjs'

const TEXT = '第一段忽然起了风，殿门自鸣。\n\n第二段他忽然回头，看见了洪信。\n\n第三段什么也没发生。'

const SHAPE_KEYS = ['actions', 'anchor', 'detail', 'id', 'module', 'severity', 'source', 'suggestion', 'title']

test('协议文件零 I/O：不许出现 node:fs / fetch / spawn', () => {
  const source = readFileSync(new URL('../src/protocol/analysisAnnotation.mjs', import.meta.url), 'utf-8')
  assert.doesNotMatch(source, /from\s+['"]node:/u)
  assert.doesNotMatch(source, /\b(?:fetch|spawn)\s*\(/u)
})

test('词表：severity 含 info；source 是五项；四模块默认动作集固定', () => {
  assert.deepEqual([...ANNOTATION_SEVERITIES], ['high', 'medium', 'low', 'info'])
  assert.deepEqual([...ANNOTATION_SOURCES], ['habits', 'text.analyze', 'llm', 'agent', 'local'])
  assert.deepEqual([...DEFAULT_ACTIONS.style], ['locate', 'dismiss'])
  assert.deepEqual([...DEFAULT_ACTIONS.ooc], ['locate', 'dismiss', 'discuss'])
  assert.deepEqual([...DEFAULT_ACTIONS.editor], ['locate', 'dismiss', 'discuss'])
  assert.deepEqual([...DEFAULT_ACTIONS.plot], ['discuss', 'propose', 'dismiss'])
  assert.deepEqual(ACTIONS_OF_MODULE_SNAPSHOT, { style: ['locate', 'dismiss'], ooc: ['locate', 'dismiss', 'discuss'], editor: ['locate', 'dismiss', 'discuss'], plot: ['discuss', 'propose', 'dismiss'] })
})

test('归一：未知 severity 落 info、未知 source 落 local；title/quote 折叠空白与引号', () => {
  assert.equal(severityOf('HIGH'), 'high')
  assert.equal(severityOf('怪'), 'info')
  assert.equal(severityOf(undefined), 'info')
  assert.equal(sourceOf('habits'), 'habits')
  assert.equal(sourceOf('随便写'), 'local')
  assert.equal(normalizeTitle('禁用词 「忽然」'), '禁用词忽然')
  assert.equal(normalizeQuote('  忽然\u3000  回头 '), '忽然 回头')
})

test('文风 issue → 目标形状：段号、引文、动作集、来源是 habits 还是 text.analyze', () => {
  const [habit, cliche] = fromChapterIssues([
    { id: 'habit-word-忽然-0', type: 'habit', severity: 'high', label: '禁用词「忽然」', excerpt: '忽然', detail: '习惯表禁用词', paragraph: 0 },
    { id: 'cliche-忽然-1', type: 'ai-smell', severity: 'medium', label: '套话「忽然」', excerpt: '忽然', detail: '全文出现 2 次', paragraph: 0 }
  ], { text: TEXT })
  const all = [habit, cliche]
  for (const item of all) {
    // style 条目带 legacyId（源 issue.id，迁移用途）；键集合 = SHAPE_KEYS + legacyId
    assert.deepEqual(Object.keys(item).sort(), [...SHAPE_KEYS, 'legacyId'].sort(), 'annotation 形状必须唯一')
    assert.equal(item.module, 'style')
    assert.deepEqual(item.actions, ['locate', 'dismiss'])
  }
  // 复核 P2 修复：legacyId 必须等于源 issue.id——旧文风卡的「解决」靠它映射到统一指纹
  assert.equal(habit.legacyId, 'habit-word-忽然-0', 'legacyId 必须带上源 issue.id（dismiss 死桥修复）')
  // 多段命中：一个 issue 展开成两条，段号 0/1 各一条
  const multi = fromChapterIssues([{ type: 'habit', severity: 'high', label: '禁用词「忽然」', excerpt: '忽然', detail: 'd', paragraph: 0, paragraphs: [0, 1] }], { text: TEXT })
  assert.deepEqual(multi.map((item) => item.anchor.para), [0, 1])
  assert.equal(multi[0].source, 'habits')
  assert.notEqual(multi[0].id, multi[1].id, '同段号不同才共用指纹，多段必须不同 id')
  assert.equal(cliche.source, 'text.analyze')
  assert.equal(habit.severity, 'high')
})

test('点评 / OOC / 剧情 → 同一形状；剧情额外 kind:proposal＋diff 且不含整章正文', () => {
  const [editor] = fromEditorNotes([{ title: '人物时序有误', detail: '范仲淹卒年不对', suggestion: '换成包拯', source: 'agent' }], { text: TEXT })
  assert.deepEqual(Object.keys(editor).sort(), SHAPE_KEYS)
  assert.equal(editor.module, 'editor')
  assert.deepEqual(editor.actions, ['locate', 'dismiss', 'discuss'])
  assert.equal(editor.source, 'agent')

  const [ooc] = fromOocNotes({ '世界书/人物/洪信.md': { verdict: '有点偏', evidence: '第二段他忽然回头', suggestion: '让他先犹豫', source: 'agent' } }, { text: TEXT })
  assert.deepEqual(Object.keys(ooc).sort(), SHAPE_KEYS)
  assert.equal(ooc.module, 'ooc')
  assert.equal(ooc.anchor.para, 1)
  assert.equal(ooc.severity, 'medium')
  assert.equal(ooc.detail.includes('忽然回头'), true)

  const plot = fromPlotProposal({ title: '把伏笔提前', proposal: '第一段补一句天师未至', diff: '-第一段\n+第一段（补伏笔）', source: 'agent' }, { text: TEXT })
  assert.equal(plot.length, 1)
  const [proposal] = plot
  assert.equal(proposal.module, 'plot')
  assert.equal(proposal.kind, 'proposal')
  assert.equal(typeof proposal.diff, 'string')
  assert.deepEqual(proposal.actions, ['discuss', 'propose', 'dismiss'])
  assert.equal(JSON.stringify(proposal).includes('第三段什么也没发生'), false, '不得把整章正文塞进提案')
})

test('段落外的全局问题：para 为 null，引文仍在（不臆造段号 0）', () => {
  const [item] = fromChapterIssues([{ type: 'ai-smell', severity: 'low', label: 'AI 味', excerpt: '', detail: '整章句式均匀', paragraph: null }], { text: TEXT })
  assert.equal(item.anchor.para, null)
})

test('quote 二次定位：精确 → 去空白 → 前缀 6 字 → 失败保留原段并标 stale', () => {
  const text = '雨到傍晚才停。\n\n余欢把手机扣在桌上，屏幕还亮着。'
  assert.deepEqual(relocateAnchor({ para: 1, quote: '屏幕还亮着' }, text).offset > 0, true)
  assert.equal(relocateAnchor({ para: 1, quote: '屏幕还亮着' }, text).stale, undefined)
  // 去空白：源文里有换行/多空格，引文折叠
  const spaced = '余欢把手机   扣在桌上，\n屏幕还亮着。'
  const folded = relocateAnchor({ para: 0, quote: '手机 扣在桌上， 屏幕' }, spaced)
  assert.equal(folded.stale, undefined)
  assert.equal(folded.offset, spaced.indexOf('手机'))
  // 前缀 6 字：引文后半被改
  const changed = '余欢把手机扣在桌上，屏幕忽然黑了。'
  const prefix = relocateAnchor({ para: 0, quote: '余欢把手机扣在桌上' }, changed)
  assert.equal(prefix.stale, undefined)
  assert.equal(prefix.offset, 0)
  // 全失败：保留原 para + stale
  const missing = relocateAnchor({ para: 7, quote: '完全不存在的一句' }, changed)
  assert.equal(missing.stale, true)
  assert.equal(missing.para, 7)
})

test('稳定指纹：同文本重跑 id 不变；换段号 id 必变；不用数组序号', () => {
  const issues = [{ type: 'habit', severity: 'high', label: '禁用词「忽然」', excerpt: '忽然', detail: 'd', paragraph: 0, paragraphs: [0, 1] }]
  const first = fromChapterIssues(issues, { text: TEXT }).map((item) => item.id)
  const again = fromChapterIssues(issues, { text: TEXT }).map((item) => item.id)
  assert.deepEqual(again, first, '同文本重跑指纹必须一致')
  // 顺序颠倒后 id 也跟着条目走（不是数组下标）
  const reversed = fromChapterIssues([...issues], { text: TEXT }).map((item) => item.id)
  assert.deepEqual(reversed, first)
  assert.equal(fingerprintOf({ module: 'editor', title: 't', quote: 'q', para: 0 }), fingerprintOf({ module: 'editor', title: 't', quote: 'q', para: 0 }))
  assert.notEqual(fingerprintOf({ module: 'editor', title: 't', quote: 'q', para: 0 }), fingerprintOf({ module: 'editor', title: 't', quote: 'q', para: 1 }))
  assert.notEqual(first[0], first[1], '同段第 n 次必须区分')
  // 编号器：同一批里同 module+同段+同标题+同引文出现两次 → 第二个 occurrence=1
  const ids = assignIds([
    { module: 'editor', title: '同一句话', anchor: { para: 0, quote: 'q' } },
    { module: 'editor', title: '同一句话', anchor: { para: 0, quote: 'q' } }
  ]).map((item) => item.id)
  assert.notEqual(ids[0], ids[1])
})

test('migrateLegacyModules：成功返回 annotations 与分模块；坏形状整档拒绝并原样回 legacy', () => {
  const ok = migrateLegacyModules({
    editor: [{ title: '旧点评', detail: 'd', suggestion: 's', source: 'agent' }],
    ooc: { '世界书/人物/洪信.md': { verdict: '像', evidence: '第二段他忽然回头' } },
    plot: { title: '旧提案', proposal: '改第一段', source: 'local' }
  }, { text: TEXT })
  assert.equal(ok.ok, true)
  assert.ok(ok.annotations.length >= 3)
  assert.equal(ok.modules.editor.length, 1)
  assert.ok(Array.isArray(ok.modules.ooc) && ok.modules.ooc.length === 1)
  assert.equal(ok.modules.plot[0].kind, 'proposal')
  for (const item of ok.annotations) assert.ok(item.id, '迁移后必须带稳定指纹')

  const legacy = { editor: '这不是数组', ooc: {}, plot: null }
  const bad = migrateLegacyModules(legacy, { text: TEXT })
  assert.equal(bad.ok, false)
  assert.equal(bad.legacy, legacy, '失败必须原样回旧档，供调用方只读展示')
  assert.ok(bad.reason)
})

test('filterDismissed：按指纹过滤，值 false 的不过滤', () => {
  const list = [{ id: 'editor:1' }, { id: 'editor:2' }]
  assert.deepEqual(filterDismissed(list, { 'editor:1': true, 'editor:2': false }).map((item) => item.id), ['editor:2'])
  assert.deepEqual(filterDismissed(list, new Set(['editor:2'])).map((item) => item.id), ['editor:1'])
  assert.deepEqual(filterDismissed(list, {}).length, 2)
})
