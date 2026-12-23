/**
 * OS-346：世界书词条模板（openstory.worldbook-entry@1）——类型、字段骨架、渲染与索引里的类型。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ENTRY_KINDS, ENTRY_TEMPLATES, entryTemplateOf, renderEntryNote, serializeEntryFrontmatter, missingEntryFields } from '../src/protocol/worldbookEntryTemplate.mjs'
import { scanReferences } from '../src/modules/worldbook/referenceStore.mjs'

test('OS-346：五类词条模板齐备；未知类型回落「设定」而不是抛错', () => {
  assert.deepEqual(ENTRY_KINDS, ['人物', '场景', '道具', '事件', '设定'])
  for (const kind of ENTRY_KINDS) assert.ok(ENTRY_TEMPLATES[kind], kind + ' 要有模板')
  assert.equal(entryTemplateOf('人物').id, 'character')
  assert.equal(entryTemplateOf('不存在的类型').label, '设定')
  assert.equal(entryTemplateOf('').label, '设定')
})

test('OS-346：人物词条渲染＝结构化 frontmatter＋模板骨架小节', () => {
  const text = renderEntryNote({
    kind: '人物',
    title: '卢禾',
    fields: { alias: ['桩十七', '十七'], age: '二十上下', identity: '外门第七任剑桩', place: '铸剑堂试剑台', firstBeat: 3 },
    sections: {
      identity: '外门第七任剑桩；台上只许站，不许说。',
      appearance: '个头矮，肩窄，左耳后一块铜钱大的烫疤。',
      voice: '话极短，句子里都是数目和物件。',
      state: '心口偏左那道疤三个月没结痂。',
      links: '[[试剑台]]'
    },
    tags: ['人物', '主角'],
    extra: { origin: 'workflow', bookId: 'b1' }
  })
  assert.match(text, /^---\ntitle: "?卢禾"?\nkind: 人物\ntags: \[人物, 主角\]/u)
  assert.match(text, /alias: \[桩十七, 十七\]/u)
  assert.match(text, /age: 二十上下/u)
  assert.match(text, /identity: 外门第七任剑桩/u)
  assert.match(text, /place: 铸剑堂试剑台/u)
  assert.match(text, /firstBeat: 3/u, 'OS-346：首次出场按拍记在 frontmatter')
  assert.match(text, /## 身份与势力\n\n外门第七任剑桩；台上只许站，不许说。/u)
  assert.match(text, /## 外貌体貌\n\n个头矮，肩窄/u)
  assert.match(text, /## 声口\n\n话极短/u)
  assert.match(text, /## 此刻状态\n\n心口偏左那道疤/u)
  assert.match(text, /## 相关条目\n\n\[\[试剑台\]\]/u)
  assert.doesNotMatch(text, /## 声口（只/u, 'OS-346：小节名只用模板骨架，不夹带说明')
  assert.doesNotMatch(text, /方案归档/u)
})

test('OS-346：frontmatter 序列化对敏感值加引号；缺必填只提示不拦', () => {
  const yaml = serializeEntryFrontmatter({ title: 'a: b', tags: ['人物'], alias: ['x,y'] })
  assert.match(yaml, /title: "a: b"/u)
  assert.match(yaml, /alias:\n {2}- x,y/u)
  const missing = missingEntryFields('人物', { identity: '外门弟子' })
  assert.ok(Array.isArray(missing))
})

test('OS-346：世界书索引暴露词条类型（kind），标签笔记仍是 kind: tag', async () => {
  const root = await mkdtemp(join(tmpdir(), 'openstory-wb-template-'))
  try {
    await mkdir(join(root, '世界书', '人物'), { recursive: true })
    await mkdir(join(root, '世界书', '标签'), { recursive: true })
    await writeFile(join(root, '世界书', '人物', '卢禾.md'), [
      '---',
      'title: 卢禾',
      'kind: 人物',
      'tags: [人物, 主角]',
      'alias: [桩十七]',
      'firstBeat: 3',
      '---',
      '',
      '## 身份与势力',
      '',
      '外门第七任剑桩。',
      ''
    ].join('\n'), 'utf8')
    await writeFile(join(root, '世界书', '标签', '人物.md'), [
      '---',
      'kind: tag',
      'tag: 人物',
      'name: 人物',
      'description: 有名有姓的人',
      'color: "#8899ff"',
      '---',
      ''
    ].join('\n'), 'utf8')
    const index = await scanReferences(root)
    const person = index.notes.find((n) => n.title === '卢禾')
    assert.ok(person)
    assert.equal(person.kind, '人物', 'OS-346：索引带词条类型')
    const tagNote = index.notes.find((n) => n.isTagNote)
    assert.ok(tagNote, 'kind: tag 仍是标签笔记')
    assert.notEqual(tagNote.kind, '人物')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
