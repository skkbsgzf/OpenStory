import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PERSONA_LIMITS,
  personaCapability,
  activate,
  loadPersonaPack,
  core,
  voice,
  habits,
  recall,
  memory,
  stance,
  section,
  list
} from '../src/modules/persona/index.mjs'

const ID = 'xiaoman'
const charLen = (value) => Array.from(String(value ?? '')).length

test('OS-317 装载：personas/xiaoman 三文件齐、34 条记忆（30 经历＋4 手艺）与字段硬约束', () => {
  const pack = loadPersonaPack(ID)
  assert.equal(pack.ok, true, pack.message)
  assert.equal(pack.persona.spec, 'openstory-persona@1')
  assert.equal(pack.persona.name, '小满')
  assert.equal(pack.persona.realName, '周婷')
  assert.equal(pack.memories.length, 34)
  assert.equal(pack.persona.stance.length, 6)
  assert.equal(pack.persona.taste.length, 23)

  const ids = new Set()
  const kinds = {}
  for (const item of pack.memories) {
    assert.ok(item.id && !ids.has(item.id), `记忆 id 重复或缺失：${item.id}`)
    ids.add(item.id)
    kinds[item.kind] = (kinds[item.kind] || 0) + 1
    assert.ok(charLen(item.digest) <= 60, `${item.id}.digest 超过 60 字`)
    assert.ok(charLen(item.detail) <= 400, `${item.id}.detail 超过 400 字`)
    assert.ok(Array.isArray(item.tags) && item.tags.length >= 1 && item.tags.length <= 8, `${item.id}.tags 超 8 个`)
    assert.ok(String(item.use || '').trim(), `${item.id} 缺 use`)
    assert.ok(String(item.title || '').trim(), `${item.id} 缺 title`)
    assert.ok(String(item.tone || '').trim(), `${item.id} 缺 tone`)
  }
  assert.deepEqual(kinds, { 原生家庭: 6, 校园: 5, 职场: 6, 女性: 6, 社会: 4, 感官: 3, 手艺: 4 })

  for (const item of pack.persona.stance) {
    assert.ok(Array.isArray(item.when) && item.when.length >= 1, `${item.id} 缺 when`)
    assert.ok(Array.isArray(item.from) && item.from.length >= 1, `${item.id} 缺 from`)
    for (const mid of item.from) assert.ok(ids.has(mid), `${item.id}.from 指向不存在的记忆：${mid}`)
  }
  assert.ok(Array.isArray(pack.persona.never) && pack.persona.never.length === 3)
  assert.ok(Array.isArray(pack.persona.infoHabit) && pack.persona.infoHabit.length === 6)
  assert.ok(pack.voiceText && charLen(pack.voiceText.trim()) <= 650, '声音卡需 ≤650 字')
  // OS-317 追加：工作习惯（五组十条，每条 ≤60 字、from 指回真实记忆）与工具习惯（缺省条数、没想起时的话）；
  // OS-318 追加第 11 条「查资料翻到两三条就停；查不到就写不确定，别编」
  assert.equal(pack.persona.habits.length, 11)
  const habitIds = new Set()
  for (const item of pack.persona.habits) {
    assert.ok(item.id && !habitIds.has(item.id), `习惯 id 重复或缺失：${item.id}`)
    habitIds.add(item.id)
    assert.ok(String(item.group || '').trim(), `${item.id} 缺 group`)
    assert.ok(charLen(item.text) <= PERSONA_LIMITS.habit, `${item.id}.text 超过 ${PERSONA_LIMITS.habit} 字`)
    assert.ok(Array.isArray(item.from) && item.from.length >= 1, `${item.id} 缺 from`)
    for (const mid of item.from) assert.ok(ids.has(mid), `${item.id}.from 指向不存在的记忆：${mid}`)
  }
  assert.equal(pack.persona.habitTools.recallDefault, 2)
  assert.ok(String(pack.persona.habitTools.recallMiss || '').includes('写我眼前看见的'))
})

test('core：核心卡 ≤1,500 字，只放身份/立场/表达欲/绝不为/信息习惯，不放记忆与阅读表', () => {
  const res = core(ID)
  assert.equal(res.ok, true)
  assert.ok(res.chars <= PERSONA_LIMITS.core && res.text.length > 300)
  const pack = loadPersonaPack(ID)
  assert.ok(res.text.includes(pack.persona.oneLine))
  assert.ok(res.text.includes(pack.persona.thesis))
  for (const item of pack.persona.stance) assert.ok(res.text.includes(item.text), `核心卡缺立场：${item.text}`)
  for (const item of pack.persona.never) assert.ok(res.text.includes(item), `核心卡缺绝不为：${item}`)
  assert.ok(res.text.includes('我怎么形成看法'))
  // 记忆与阅读锚不进核心卡（身份常驻、记忆按需）
  assert.equal(res.text.includes('助学金'), false)
  assert.equal(res.text.includes('漫长的季节'), false)
  assert.equal(res.text.includes('不干了基金'), false)
  assert.equal(res.text.includes('m_family'), false)
})

test('voice：声音卡 ≤700 字，含白描取样的三件身体记住的事', () => {
  const res = voice(ID)
  assert.equal(res.ok, true)
  assert.ok(res.chars <= PERSONA_LIMITS.voice)
  assert.ok(res.text.includes('句子跟着气息走'))
  assert.ok(res.text.includes('关东煮'))
})

test('habits：习惯卡 ≤700 字（五组十一条），常驻卡不带记忆 id；section(habits) 展开带「来自」', () => {
  const res = habits(ID)
  assert.equal(res.ok, true)
  assert.ok(res.chars <= PERSONA_LIMITS.habits && res.chars > 200)
  for (const group of ['开工', '想起事情的方式', '什么时候问自己立场', '改稿', '不想被打扰的']) {
    assert.ok(res.text.includes(group), `习惯卡缺组：${group}`)
  }
  assert.ok(res.text.includes('想起一件事只写两三个看得见的名词'))
  assert.ok(res.text.includes('一句里塞了两件事，就删掉一件'))
  assert.equal(/m_[a-z]+_\d/u.test(res.text), false, '常驻习惯卡不带记忆 id')
  const sec = section(ID, 'habits')
  assert.equal(sec.ok, true)
  assert.ok(sec.chars <= PERSONA_LIMITS.section)
  assert.ok(sec.text.includes('m_craft_1（红笔圈掉后半句）'))
})

test('recall：确定性打分、limit 夹紧 1–3（缺省 2）、kind 硬过滤、只给摘要不给 detail', () => {
  const a = recall(ID, '相亲 年龄 婚恋')
  const b = recall(ID, '相亲 年龄 婚恋')
  assert.equal(a.ok, true)
  assert.deepEqual(a.hits, b.hits, '同 query 同结果（确定性）')
  assert.equal(a.limit, 2)
  assert.equal(a.hits.length, 2)
  assert.equal(a.hits[0].id, 'm_female_4')
  for (const hit of a.hits) {
    assert.deepEqual(Object.keys(hit).sort(), ['digest', 'id', 'kind', 'score', 'tags', 'title', 'use'])
    assert.ok(charLen(hit.digest) <= PERSONA_LIMITS.recallHit)
    assert.ok(hit.tags.length <= PERSONA_LIMITS.tags)
    assert.equal('detail' in hit, false, '两段式第一段只给摘要')
  }
  assert.ok(a.hits[0].score > a.hits[1].score)

  assert.equal(recall(ID, '深夜 便利店 灯', { limit: 99 }).hits.length <= 3, true)
  assert.equal(recall(ID, '深夜 便利店 灯', { limit: 99 }).limit, PERSONA_LIMITS.recallMax)
  assert.equal(recall(ID, '深夜 便利店 灯', { limit: 0 }).limit, PERSONA_LIMITS.recallMin)
  assert.equal(recall(ID, '深夜 便利店 灯', { limit: 0 }).hits.length, 1)
  assert.equal(recall(ID, '深夜 便利店 灯').hits[0].id, 'm_sense_3')

  const onlySense = recall(ID, '医院 床 夜 钱', { kind: '感官' })
  assert.equal(onlySense.ok, true)
  assert.equal(onlySense.kind, '感官')
  assert.ok(onlySense.hits.every((hit) => hit.kind === '感官'))

  const badKind = recall(ID, '医院', { kind: '科幻' })
  assert.equal(badKind.ok, false)
  assert.equal(badKind.error, 'PERSONA_KIND_UNKNOWN')

  const empty = recall(ID, '   ')
  assert.equal(empty.ok, false)
  assert.equal(empty.error, 'PERSONA_QUERY_EMPTY')

  const none = recall(ID, '量子 火箭 发动机')
  assert.equal(none.ok, true)
  assert.deepEqual(none.hits, [])
  assert.equal(none.hint, '没想起来。先不找了，写我眼前看见的。', '没想起时说她自己的话（habitTools.recallMiss）')

  const craft = recall(ID, '改稿 删句 堆砌')
  assert.equal(craft.hits[0].kind, '手艺', '手艺记忆可被想起')
  const onlyCraft = recall(ID, '改稿 删句 堆砌', { kind: '手艺' })
  assert.ok(onlyCraft.hits.every((hit) => hit.kind === '手艺'))
})

test('memory：单条全文 ≤450 字；不存在的 id 回 error 信封不抛', () => {
  const res = memory(ID, 'm_family_5')
  assert.equal(res.ok, true)
  assert.equal(res.id, 'm_family_5')
  assert.ok(String(res.detail).includes('懂事'))
  assert.ok(charLen(res.detail) <= PERSONA_LIMITS.memory)
  assert.ok(res.when && res.tone && res.use)

  const missing = memory(ID, 'm_not_exist')
  assert.equal(missing.ok, false)
  assert.equal(missing.error, 'PERSONA_MEMORY_NOT_FOUND')
})

test('stance：判断台形状（lens ≤2 带经历摘要、ask 3–5 问、avoid 三条），≤600 字，不给结论', () => {
  const res = stance(ID, '彩礼谈崩了，女方该不该让步？', ['男方家出了 18 万 8，女方家陪嫁一辆车'])
  assert.equal(res.ok, true)
  assert.ok(Array.isArray(res.lens) && res.lens.length >= 1 && res.lens.length <= 2)
  assert.ok(res.lens.some((row) => row.id === 's4'), '彩礼命中女性立场 s4')
  for (const row of res.lens) {
    assert.ok(row.id && row.text)
    assert.ok(Array.isArray(row.from) && row.from.length >= 1)
    for (const snippet of row.from) assert.ok(charLen(snippet) <= PERSONA_LIMITS.from, `from 摘要超过 30 字：${snippet}`)
  }
  assert.ok(Array.isArray(res.ask) && res.ask.length >= 3 && res.ask.length <= 5)
  assert.deepEqual(res.avoid, ['不消费苦难', '不造一个坏人来让读者撒气', '不嘲笑普通人的愿望'])
  assert.ok(res.chars <= PERSONA_LIMITS.stance)
  const flat = JSON.stringify({ lens: res.lens, ask: res.ask, avoid: res.avoid })
  assert.equal(/应该让步|不该让步|应该分手/.test(flat), false, '判断台不下结论')

  const none = stance(ID, '今天中午吃什么')
  assert.equal(none.ok, true)
  assert.deepEqual(none.lens, [])
  assert.ok(none.ask.length >= 3, '未命中立场条时仍给「她会先问的问题」')

  const empty = stance(ID, '')
  assert.equal(empty.ok, false)
  assert.equal(empty.error, 'PERSONA_QUERY_EMPTY')
})

test('section：六节各自 ≤1,500 字，core 不收，未知节回 error', () => {
  for (const name of ['stance', 'habits', 'voice', 'taste', 'state', 'limits']) {
    const res = section(ID, name)
    assert.equal(res.ok, true, `${name}: ${res.message}`)
    assert.equal(res.section, name)
    assert.ok(res.text.length > 0)
    assert.ok(res.chars <= PERSONA_LIMITS.section)
  }
  const stanceSec = section(ID, 'stance')
  assert.ok(stanceSec.text.includes('m_family_3（钱的事家里不说破）'))
  const limitsSec = section(ID, 'limits')
  assert.ok(limitsSec.text.includes('写不了打斗与大场面战争'))
  const unknown = section(ID, 'core')
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error, 'PERSONA_SECTION_UNKNOWN')
})

test('缺包降级不抛：不存在的 id／非法 id／空货架都回 error 信封；list 能列出小满', () => {
  const notFound = core('nobody')
  assert.equal(notFound.ok, false)
  assert.equal(notFound.error, 'PERSONA_NOT_FOUND')
  const badId = core('../secret')
  assert.equal(badId.ok, false)
  assert.equal(badId.error, 'PERSONA_ID_INVALID')
  const missingVoice = voice('nobody')
  assert.equal(missingVoice.ok, false)

  const listed = list()
  assert.equal(listed.ok, true)
  assert.ok(listed.personas.some((row) => row.id === ID && row.name === '小满' && row.memories === 34))
})

test('工具习惯来自人格包：habitTools 覆写 recall 缺省条数与没想起时的话；习惯卡超限截断告警', async () => {
  const base = await mkdtemp(join(tmpdir(), 'persona-habit-'))
  const originalWarn = console.warn
  const warnings = []
  console.warn = (...args) => { warnings.push(args.join(' ')) }
  try {
    const dir = join(base, 'custom')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'persona.json'), JSON.stringify({
      spec: 'openstory-persona@1',
      id: 'custom',
      name: '甲',
      oneLine: '一句',
      habits: [
        { id: 'h1', group: '开工', text: '习'.repeat(900), from: ['m1'] },
        ...Array.from({ length: 11 }, (_, k) => ({ id: 'h' + (k + 2), group: '想起事情的方式', text: '想'.repeat(60), from: ['m1'] }))
      ],
      habitTools: { recallDefault: 3, recallMiss: '没想起来就先不找了' },
      voice: 'voice.md'
    }), 'utf-8')
    const item = (id, title) => ({ id, kind: '感官', when: '某天', title, digest: '摘要', detail: '细节', tags: ['事'], tone: '平', use: '写事' })
    await writeFile(join(dir, 'memories.json'), JSON.stringify({
      spec: 'openstory-persona-memories@1',
      items: [item('m1', '一件事'), item('m2', '两件事'), item('m3', '三件事'), item('m4', '四件事')]
    }), 'utf-8')
    await writeFile(join(dir, 'voice.md'), '声音', 'utf-8')

    const opts = { dir: base }
    const r = recall('custom', '事', {}, opts)
    assert.equal(r.ok, true)
    assert.equal(r.limit, 3, '缺省条数读她的习惯（habitTools.recallDefault）')
    assert.equal(r.hits.length, 3)
    const none = recall('custom', '量子 火箭', {}, opts)
    assert.equal(none.hint, '没想起来就先不找了')
    const card = habits('custom', opts)
    assert.equal(card.ok, true)
    assert.ok(card.chars <= PERSONA_LIMITS.habits)
    assert.ok(card.text.includes(`- ${'习'.repeat(59)}…`), '单条习惯超 60 字先裁短')
    assert.ok(card.text.endsWith('（已截断）'))
    assert.ok(warnings.some((line) => line.includes('[persona]') && line.includes('习惯卡')))
  } finally {
    console.warn = originalWarn
    await rm(base, { recursive: true, force: true })
  }
})

test('超限只截断并告警、不抛：核心卡 ≤1,500、声音卡 ≤700、section ≤1,500、detail ≤450', async () => {
  const base = await mkdtemp(join(tmpdir(), 'persona-limit-'))
  const originalWarn = console.warn
  const warnings = []
  console.warn = (...args) => { warnings.push(args.join(' ')) }
  try {
    const dir = join(base, 'long')
    await mkdir(dir, { recursive: true })
    const longSelf = '她'.repeat(3000)
    await writeFile(join(dir, 'persona.json'), JSON.stringify({
      spec: 'openstory-persona@1',
      id: 'long',
      name: '长',
      oneLine: '一句',
      self: longSelf,
      thesis: '题'.repeat(2000),
      never: ['不写'],
      limits: ['写不了'.repeat(600)],
      stance: [{ id: 's1', when: ['事'], text: '立场', from: ['m1'] }],
      infoHabit: ['先看时间线'],
      taste: [{ work: '书', kind: '书', took: '读'.repeat(2000) }],
      voice: 'voice.md'
    }), 'utf-8')
    await writeFile(join(dir, 'memories.json'), JSON.stringify({
      spec: 'openstory-persona-memories@1',
      items: [{ id: 'm1', kind: '社会', when: '某年', title: '事', digest: '摘要', detail: '细'.repeat(900), tags: ['事'], tone: '平', use: '写事' }]
    }), 'utf-8')
    await writeFile(join(dir, 'voice.md'), '我'.repeat(1200), 'utf-8')

    const opts = { dir: base }
    const c = core('long', opts)
    assert.equal(c.ok, true)
    assert.equal(c.chars <= PERSONA_LIMITS.core, true)
    assert.ok(c.text.endsWith('（已截断）'))

    const v = voice('long', opts)
    assert.equal(v.ok, true)
    assert.equal(v.chars <= PERSONA_LIMITS.voice, true)

    const s = section('long', 'limits', opts)
    assert.equal(s.ok, true)
    assert.equal(s.chars <= PERSONA_LIMITS.section, true)

    const t = section('long', 'taste', opts)
    assert.equal(t.chars <= PERSONA_LIMITS.section, true)

    const m = memory('long', 'm1', opts)
    assert.equal(m.ok, true)
    assert.equal(m.chars <= PERSONA_LIMITS.memory, true)

    assert.ok(warnings.some((line) => line.includes('[persona]')), '截断应告警')
  } finally {
    console.warn = originalWarn
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-319b persona.shelf@1：query 收同一 owner 过滤抽象，跨 owner 不泄漏', async () => {
  const shelf = personaCapability['persona.shelf']
  const store = personaCapability['persona.store']
  assert.ok(shelf && typeof shelf.query === 'function', 'persona.shelf.query 必须已登记')
  const pool = [
    { id: 'p1', kind: 'memory', title: '小满的饭桌', tags: ['饭桌'], body: '写饭桌上的关心', owner: 'persona:xiaoman' },
    { id: 'p2', kind: 'memory', title: '别人的饭桌', tags: ['饭桌'], body: '写饭桌上的关心', owner: 'persona:other' },
    { id: 'k1', kind: 'memory', title: '全局常识', tags: ['饭桌'], body: '写饭桌上的关心', owner: null },
    { id: 'k2', kind: 'memory', title: '本作引用', tags: ['饭桌'], body: '写饭桌上的关心', owner: 'workflow:b1' }
  ]
  // 精确 owner：只回自己那一格，跨 owner 连更高分的别人都不泄漏。
  const mine = await shelf.query({ items: pool, owner: 'persona:xiaoman', q: '饭桌' })
  assert.equal(mine.ok, true)
  assert.deepEqual(mine.hits.map((hit) => hit.id), ['p1'])
  const theirs = await shelf.query({ items: pool, owner: 'persona:other', q: '饭桌' })
  assert.deepEqual(theirs.hits.map((hit) => hit.id), ['p2'])
  // 知识库缺省 owner=null：全局库（owner=null）与 workflow:<bookId> 可见，人格库不可见。
  const global = await shelf.query({ items: pool, owner: null, q: '饭桌' })
  assert.deepEqual(global.hits.map((hit) => hit.id).sort(), ['k1', 'k2'])
  // 不传 owner＝不限（供纯函数复用）；limit 与 kind 硬过滤生效。
  const all = await shelf.query({ items: pool, q: '饭桌', limit: 2 })
  assert.equal(all.hits.length, 2)
  assert.equal(all.counts.total, 4)
  const kindMiss = await shelf.query({ items: pool, owner: 'persona:xiaoman', kind: 'stance', q: '饭桌' })
  assert.deepEqual(kindMiss.hits, [])
})

test('OS-319b persona.shelf 读真实库：Markdown 篇目按 owner 过滤并可召回', async () => {
  const shelf = personaCapability['persona.shelf']
  const store = personaCapability['persona.store']
  const root = await mkdtemp(join(tmpdir(), 'persona-shelf-'))
  try {
    const put = (id, docId, body) => store.put(root, {
      id, docId, kind: 'memory', owner: `persona:${id}`, declaredOwner: `persona:${id}`,
      title: body, body
    })
    assert.equal((await put('xiaoman', 'm_shelf_1', '深夜便利店灯下写字')).ok, true)
    assert.equal((await put('other', 'm_shelf_2', '深夜便利店灯下写字')).ok, true)
    const hit = await shelf.query({ root, id: 'xiaoman', owner: 'persona:xiaoman', q: '便利店 灯', limit: 50 })
    assert.equal(hit.ok, true)
    assert.ok(hit.hits.some((row) => row.id === 'm_shelf_1'), '人格库 Markdown 篇目可被召回')
    assert.equal(hit.hits.some((row) => row.id === 'm_shelf_2'), false, '别的 owner 不泄漏')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('能力句柄：persona.runtime@1 冻结，七个方法齐，activate 返回同一对象', async () => {
  const handle = personaCapability['persona.runtime']
  assert.equal(Object.isFrozen(personaCapability), true)
  assert.equal(Object.isFrozen(handle), true)
  for (const name of ['core', 'voice', 'habits', 'recall', 'memory', 'stance', 'section']) {
    assert.equal(typeof handle[name], 'function', `缺方法 ${name}`)
  }
  assert.equal(handle.core(ID).text, core(ID).text)
  const activated = await activate({})
  assert.equal(activated.capabilities, personaCapability)
})

test('OS-326 小修：stance 的 when 扩词后，时事/消费/打工人问法能直接命中立场', () => {
  const tea = stance(ID, '茶百道苹果糖该不该下架？')
  assert.ok(tea.lens.length >= 1, '原样问也该命中，不再只剩 ask/avoid')
  assert.ok(tea.lens.some((row) => row.id === 's1' || row.id === 's5'), '命中评判/舆论立场：' + JSON.stringify(tea.lens.map((l) => l.id)))
  const work = stance(ID, '公司裁员，打工人加班到凌晨该不该忍？')
  assert.ok(work.lens.some((row) => row.id === 's2' || row.id === 's6'), '命中打工人/时代立场：' + JSON.stringify(work.lens.map((l) => l.id)))
  const hot = stance(ID, '热搜上的消费风波，网友在评论区吵翻了')
  assert.ok(hot.lens.some((row) => row.id === 's5'), '命中舆论立场')
  assert.equal(stance(ID, '今天中午吃什么').lens.length, 0, '无关问法仍然不硬凑')
})
