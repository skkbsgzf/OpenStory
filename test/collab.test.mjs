/**
 * OS-304：人机协同三原语（提问卡＜ask/answer＞／批注＜annotate＞／冻结＜freeze＞／改稿＜revise＞）。
 *
 * 分两层：
 *   ① 纯函数（craft.workflow@1 的 collab 成员）——规则判据，零 I/O、可单测；
 *   ② 真 daemon 上的 7 个端点——落盘位置（.openstory/collab/*.json）、错误码、
 *      「改稿走带 .history 的写协议」「批注变 resolved」这些**接线事实**。
 *
 * 改稿那一步不要真模型：起一个本地假 OpenAI 兼容上游，把 provider-config.json 写进
 * 临时院子（LOCALAPPDATA 已隔离），让 runTextOnce 真发一次请求、拿回可控输出。
 */
import test, { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateResponse } from '../src/api/contracts.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const C = craftCapability['craft.workflow']

// ── ① 纯函数 ──────────────────────────────────────────────────────────────

test('collab：能力面已挂上九个成员，词表经取值函数转出', () => {
  assert.equal(typeof C.normalizeAskQuestions, 'function')
  assert.equal(typeof C.applyAnswers, 'function')
  assert.equal(typeof C.normalizeAnnotation, 'function')
  assert.equal(typeof C.openAnnotations, 'function')
  assert.equal(typeof C.isFrozen, 'function')
  assert.equal(typeof C.buildRevisePrompt, 'function')
  assert.equal(typeof C.checkReviseOutput, 'function')
  assert.deepEqual([...C.annotationKinds()], ['不要解释', '节奏', '加物证', '改人称', '其他'])
  assert.equal(C.collabSchema(), 'openstory.collab@1')
})

test('提问卡：空题组／默认值不在选项里／题号重复，三条都拒', () => {
  const empty = C.normalizeAskQuestions([])
  assert.equal(empty.ok, false)
  assert.ok(empty.errors.some((e) => e.includes('至少给一题')))

  const badDefault = C.normalizeAskQuestions([{ id: 'q1', ask: '主角性格？', options: ['冷硬', '温软'], default: '跳脱' }])
  assert.equal(badDefault.ok, false)
  assert.ok(badDefault.errors.some((e) => e.includes('默认值选不中')))

  const dup = C.normalizeAskQuestions([{ id: 'q1', ask: '甲' }, { id: 'q1', ask: '乙' }])
  assert.equal(dup.ok, false)
  assert.ok(dup.errors.some((e) => e.includes('id 重复')))

  const good = C.normalizeAskQuestions([{ ask: '开局节奏？' }, { id: 'q2', ask: '要不要反派出场？', options: ['要', '不要'], default: '要', required: false }])
  assert.equal(good.ok, true)
  assert.deepEqual(good.questions.map((q) => q.id), ['q1', 'q2'])
  assert.equal(good.questions[0].required, true, '没写 required 即必答')
  assert.equal(good.questions[1].required, false)
  assert.deepEqual(good.questions[1].options, ['要', '不要'])
})

test('作答：只认本卡题号；分批答，必答齐了才转 answered', () => {
  const ask = {
    id: 'ask-1',
    questions: [
      { id: 'q1', ask: '主角名字？', required: true },
      { id: 'q2', ask: '题材？', required: true },
      { id: 'q3', ask: '备注？', required: false }
    ],
    answers: {},
    status: 'open'
  }
  const unknown = C.applyAnswers(ask, { q9: '没这题' })
  assert.equal(unknown.ok, false)
  assert.ok(unknown.errors.some((e) => e.includes('未知题号')))

  const blank = C.applyAnswers(ask, { q1: '   ' })
  assert.equal(blank.ok, false)
  assert.ok(blank.errors.some((e) => e.includes('空白')))

  const half = C.applyAnswers(ask, { q1: '沈岚' })
  assert.equal(half.ok, true)
  assert.equal(half.card.status, 'open', '只答一半，还是 open')
  assert.deepEqual(half.card.missing, ['q2'])

  const full = C.applyAnswers(half.card, { q2: '悬疑' }, { now: '2026-12-15T00:00:00.000Z' })
  assert.equal(full.ok, true)
  assert.equal(full.card.status, 'answered')
  assert.deepEqual(full.card.missing, [])
  assert.equal(full.card.answeredAt, '2026-12-15T00:00:00.000Z')
  assert.equal(full.card.answers.q1, '沈岚', '上一批的答案不许被覆盖掉')
  assert.equal(full.card.answers.q3, undefined, '选答没答就不塞键')
})

test('批注：锚点必须落在具体正文上；节／段各要自己的序号；类型只收词表内的', () => {
  assert.equal(C.normalizeAnnotation({ note: '太拖' }).ok, false, '没 chapterFile 不收')
  assert.equal(C.normalizeAnnotation({ chapterFile: '正文/第01章.md' }).ok, false, '没 note 不收')

  const sec = C.normalizeAnnotation({ chapterFile: '正文/第01章.md', scope: 'section', note: '节奏拖', kind: '节奏' })
  assert.equal(sec.ok, false, 'scope=section 缺 section 拒')

  const para = C.normalizeAnnotation({ chapterFile: '正文/第01章.md', scope: 'paragraph', para: 2, note: '这里加物证', kind: '加物证', quote: '他把钥匙放在桌上。', keep: ['桌前那盏灯'] })
  assert.equal(para.ok, true)
  assert.equal(para.annotation.scope, 'paragraph')
  assert.equal(para.annotation.quote, '他把钥匙放在桌上。')
  assert.deepEqual(para.annotation.keep, ['桌前那盏灯'])
  assert.equal(para.annotation.status, 'open')

  const badKind = C.normalizeAnnotation({ chapterFile: '正文/第01章.md', scope: 'chapter', note: '再改改', kind: '随便写' })
  assert.equal(badKind.ok, false)
  assert.ok(badKind.errors.some((e) => e.includes('kind 只能是')))
})

test('openAnnotations 只取未处理的，且按正文筛', () => {
  const rows = [
    { id: 'a1', chapterFile: '正文/第01章.md', status: 'open' },
    { id: 'a2', chapterFile: '正文/第01章.md', status: 'resolved' },
    { id: 'a3', chapterFile: '正文/第02章.md', status: 'open' }
  ]
  assert.deepEqual(C.openAnnotations(rows, '正文/第01章.md').map((r) => r.id), ['a1'])
  assert.deepEqual(C.openAnnotations(rows, '').map((r) => r.id), ['a1', 'a3'])
  assert.deepEqual(C.openAnnotations(null, 'x'), [])
})

test('冻结：章级盖过该章所有节，节级只盖那一节', () => {
  const freezes = [
    { scope: 'chapter', target: '正文/第01章.md' },
    { scope: 'section', target: '正文/第02章.md#3' }
  ]
  assert.equal(C.isFrozen(freezes, { chapterFile: '正文/第01章.md', section: 5 }), true)
  assert.equal(C.isFrozen(freezes, { chapterFile: '正文/第02章.md', section: 3 }), true)
  assert.equal(C.isFrozen(freezes, { chapterFile: '正文/第02章.md', section: 4 }), false)
  assert.equal(C.isFrozen(freezes, { chapterFile: '正文/第03章.md', section: 1 }), false)
})

test('改稿指令：锚点／要什么／原句／不许动，四样都进 prompt', () => {
  const body = '一、\n\n他把钥匙放在桌上。\n\n她走了。'
  const built = C.buildRevisePrompt({
    body,
    constraints: '别动结尾',
    annotations: [{ kind: '加物证', scope: 'section', section: 1, note: '补一件能证明他撒谎的东西', quote: '他把钥匙放在桌上。', keep: ['钥匙'] }]
  })
  assert.ok(built.prompt.includes('第 1 节'), '锚点要写进去')
  assert.ok(built.prompt.includes('补一件能证明他撒谎的东西'))
  assert.ok(built.prompt.includes('原句：「他把钥匙放在桌上。」'))
  assert.ok(built.prompt.includes('不许动：钥匙'))
  assert.ok(built.prompt.includes('【额外约束】别动结尾'))
  assert.ok(built.prompt.includes(body), '原文要整篇带上，模型才能原样保留未批注段落')
  assert.ok(built.system.includes('最小改动'))
  assert.ok(built.maxTokens >= 2000 && built.maxTokens <= 16000)
})

test('改稿输出检查：空／短一半／残留围栏，三挡都拦；正常输出剥掉围栏放行', () => {
  assert.equal(C.checkReviseOutput('', { original: '一二三' }).ok, false)
  const short = C.checkReviseOutput('一二', { original: '一'.repeat(50) })
  assert.equal(short.ok, false)
  assert.ok(short.errors.some((e) => e.includes('不到原文')))

  const fenced = C.checkReviseOutput('```markdown\n' + '他把钥匙放下。'.repeat(5) + '\n```', { original: '他把钥匙放在桌上。'.repeat(5) })
  assert.equal(fenced.ok, true)
  assert.ok(!fenced.output.startsWith('```'), '围栏要被剥掉')

  const normal = C.checkReviseOutput('一、\n\n他把钥匙放下。\n\n她走了。', { original: '一、\n\n他把钥匙放在桌上。\n\n她走了。' })
  assert.equal(normal.ok, true)
})

// ── ② 真 daemon 端点 ──────────────────────────────────────────────────────

let base = ''
let libRoot = ''
let daemon = null
let port = 0
let providerServer = null
let providerPort = 0
/** 假上游下一次要回的内容（改稿那步可控）。 */
let nextProviderText = ''

const CHAPTER = '正文/第01章.md'
const CHAPTER_BODY = '一、\n\n他把钥匙放在桌上，窗外雪下得很大。\n\n二、\n\n她没有说话，只是把灯关了。\n'

before(async () => {
  const { startDaemon } = await import('../src/host/daemon.mjs')
  base = await mkdtemp(join(tmpdir(), 'os304-collab-'))
  libRoot = join(base, 'lib')
  await mkdir(join(libRoot, '正文'), { recursive: true })
  await mkdir(join(base, 'appdata'), { recursive: true })
  await writeFile(join(libRoot, ...CHAPTER.split('/')), CHAPTER_BODY, 'utf-8')

  providerServer = createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ model: 'fake-upstream', choices: [{ message: { content: nextProviderText } }] }))
    })
  })
  await new Promise((resolvePromise) => providerServer.listen(0, '127.0.0.1', resolvePromise))
  providerPort = providerServer.address().port

  daemon = await startDaemon({
    port: 0,
    root: libRoot,
    preferencesPath: join(base, 'prefs.json'),
    env: { ...process.env, LOCALAPPDATA: join(base, 'appdata') },
    logger: { log: () => {} }
  })
  port = await Promise.resolve(daemon.port)
})

after(async () => {
  if (daemon) await daemon.close()
  if (providerServer) await new Promise((resolvePromise) => providerServer.close(resolvePromise))
  await rm(base, { recursive: true, force: true })
})

const get = async (path) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`)
  return { status: response.status, body: await response.json() }
}

const post = async (path, body) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  return { status: response.status, body: await response.json() }
}

const qs = (params) => new URLSearchParams(params).toString()

describe('OS-304 端点：提问卡 → 作答 → 定稿', () => {
  let askId = ''

  it('建卡：必答两题，落 .openstory/collab/asks.json，不是故事源', async () => {
    const { status, body } = await post('/api/collab/asks', {
      root: libRoot,
      bookId: 'book-a',
      title: '开篇设定确认',
      questions: [
        { id: 'q1', ask: '主角叫什么？', why: '写作时要统一称呼' },
        { id: 'q2', ask: '基调偏冷还是偏暖？', options: ['冷', '暖'], default: '冷' }
      ]
    })
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(body.ok, true)
    assert.equal(body.ask.status, 'open')
    assert.equal(body.ask.bookId, 'book-a')
    assert.equal(validateResponse('collabAskCreate', body).ok, true, JSON.stringify(validateResponse('collabAskCreate', body).errors))
    askId = body.ask.id

    assert.ok(existsSync(join(libRoot, '.openstory', 'collab', 'asks.json')), '落 .openstory/collab/')
    assert.ok(!existsSync(join(libRoot, '故事源', 'book-a.json')), '协同数据不进故事源')
    const disk = JSON.parse(await readFile(join(libRoot, '.openstory', 'collab', 'asks.json'), 'utf-8'))
    assert.equal(disk.schema, 'openstory.collab@1')
    assert.equal(disk.asks.length, 1)
  })

  it('空题组拒 400；未知题号拒 400；题号不存在 404', async () => {
    const empty = await post('/api/collab/asks', { root: libRoot, bookId: 'book-a', questions: [] })
    assert.equal(empty.status, 400)
    assert.equal(empty.body.error.code, 'INVALID_ENTRY')

    const unknownQ = await post('/api/collab/asks/answer', { root: libRoot, askId, answers: { q9: '没这题' } })
    assert.equal(unknownQ.status, 400)
    assert.equal(unknownQ.body.error.code, 'INVALID_ENTRY')

    const noSuch = await post('/api/collab/asks/answer', { root: libRoot, askId: 'ask-不存在', answers: { q1: '某' } })
    assert.equal(noSuch.status, 404)
    assert.equal(noSuch.body.error.code, 'NOT_FOUND')
  })

  it('分批作答：先答一题仍 open，答完才 answered', async () => {
    const half = await post('/api/collab/asks/answer', { root: libRoot, askId, answers: { q1: '沈岚' } })
    assert.equal(half.status, 200, JSON.stringify(half.body))
    assert.equal(half.body.ask.status, 'open')
    assert.deepEqual(half.body.ask.missing, ['q2'])
    assert.equal(validateResponse('collabAnswer', half.body).ok, true)

    const full = await post('/api/collab/asks/answer', { root: libRoot, askId, answers: { q2: '冷' } })
    assert.equal(full.status, 200)
    assert.equal(full.body.ask.status, 'answered')
    assert.equal(full.body.ask.answers.q1, '沈岚')
    assert.ok(full.body.ask.answeredAt, '定稿要有时间戳')

    const listed = await get(`/api/collab/asks?${qs({ root: libRoot, bookId: 'book-a', status: 'answered' })}`)
    assert.equal(listed.status, 200)
    assert.equal(listed.body.asks.length, 1)
    assert.equal(validateResponse('collabAsksGet', listed.body).ok, true)

    const noneOpen = await get(`/api/collab/asks?${qs({ root: libRoot, status: 'open' })}`)
    assert.equal(noneOpen.body.asks.length, 0, 'status 过滤要生效')
  })
})

describe('OS-304 端点：批注 → 冻结', () => {
  it('批注：引文在正文里要核对；正文不存在 404；缺 note 400', async () => {
    const hit = await post('/api/collab/annotations', {
      root: libRoot,
      bookId: 'book-a',
      chapterFile: CHAPTER,
      scope: 'paragraph',
      para: 2,
      kind: '节奏',
      note: '这一节收得太急，补半拍',
      quote: '只是把灯关了'
    })
    assert.equal(hit.status, 200, JSON.stringify(hit.body))
    assert.equal(hit.body.quoteFound, true, '引文确实在正文里')
    assert.equal(hit.body.annotation.status, 'open')
    assert.equal(validateResponse('collabAnnotate', hit.body).ok, true)

    const miss = await post('/api/collab/annotations', {
      root: libRoot, bookId: 'book-a', chapterFile: CHAPTER, scope: 'chapter', note: '整章偏平', quote: '正文里没有这句'
    })
    assert.equal(miss.status, 200)
    assert.equal(miss.body.quoteFound, false, '找不着就如实标 false，不假装对上')

    const noFile = await post('/api/collab/annotations', { root: libRoot, bookId: 'book-a', chapterFile: '正文/第99章.md', scope: 'chapter', note: '无' })
    assert.equal(noFile.status, 404)

    const bad = await post('/api/collab/annotations', { root: libRoot, bookId: 'book-a', chapterFile: CHAPTER, scope: 'chapter' })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.error.code, 'INVALID_ENTRY')

    const open = await get(`/api/collab/annotations?${qs({ root: libRoot, bookId: 'book-a', chapterFile: CHAPTER, status: 'open' })}`)
    assert.equal(open.status, 200)
    assert.equal(open.body.annotations.length, 2)
    assert.equal(validateResponse('collabAnnotationsGet', open.body).ok, true)
  })

  it('冻结：章级要正文存在，节级写 file#section；重复冻结同目标覆盖不堆叠', async () => {
    const noFile = await post('/api/collab/freeze', { root: libRoot, bookId: 'book-a', scope: 'chapter', target: '正文/第99章.md' })
    assert.equal(noFile.status, 404)

    const badScope = await post('/api/collab/freeze', { root: libRoot, bookId: 'book-a', scope: 'book', target: 'x' })
    assert.equal(badScope.status, 400)

    const chapter = await post('/api/collab/freeze', { root: libRoot, bookId: 'book-a', scope: 'chapter', target: CHAPTER, note: '定稿' })
    assert.equal(chapter.status, 200, JSON.stringify(chapter.body))
    assert.equal(chapter.body.freeze.scope, 'chapter')
    assert.equal(validateResponse('collabFreeze', chapter.body).ok, true)

    const section = await post('/api/collab/freeze', { root: libRoot, bookId: 'book-a', scope: 'section', target: CHAPTER + '#1' })
    assert.equal(section.status, 200)
    const again = await post('/api/collab/freeze', { root: libRoot, bookId: 'book-a', scope: 'section', target: CHAPTER + '#1', note: '重标' })
    assert.equal(again.status, 200)

    const disk = JSON.parse(await readFile(join(libRoot, '.openstory', 'collab', 'freezes.json'), 'utf-8'))
    assert.equal(disk.schema, 'openstory.collab@1')
    assert.equal(disk.freezes.length, 2, '同目标重复冻结只留一条')
    assert.equal(disk.freezes.find((f) => f.scope === 'section').note, '重标')
  })
})

describe('OS-304 端点：改稿（真调一次假上游）', () => {
  const providerConfigFile = () => join(base, 'appdata', 'OpenStory', 'provider-config.json')

  it('没配 provider：改稿回 PROVIDER_UNAVAILABLE，正文一字不动', async () => {
    const { status, body } = await post('/api/collab/revise', { root: libRoot, bookId: 'book-a', chapterFile: CHAPTER })
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'PROVIDER_UNAVAILABLE', JSON.stringify(body))
    assert.ok(status >= 500 || status === 400, `错误码映射应对得上，实际 ${status}`)
    assert.equal(await readFile(join(libRoot, ...CHAPTER.split('/')), 'utf-8'), CHAPTER_BODY, '失败不许写盘')
  })

  it('没有待处理批注：直接 400，不白花一次模型调用', async () => {
    await mkdir(join(base, 'appdata', 'OpenStory'), { recursive: true })
    await writeFile(providerConfigFile(), JSON.stringify({
      schema: 'openstory.provider@1',
      text: { enabled: true, backend: 'http', endpoint: `http://127.0.0.1:${providerPort}/v1/chat/completions`, model: 'fake', apiKey: '', timeoutMs: 5000 },
      embedding: { enabled: false, provider: 'local', endpoint: '', model: '', dim: 512, timeoutMs: 30000 }
    }), 'utf-8')

    // 先把前面两张开着的批注收掉（不然这里还有 open 的），直接对一份没批注的正文改稿
    const other = '正文/第02章.md'
    await writeFile(join(libRoot, ...other.split('/')), '一、\n\n他到了。\n', 'utf-8')
    const { status, body } = await post('/api/collab/revise', { root: libRoot, bookId: 'book-a', chapterFile: other })
    assert.equal(status, 400)
    assert.equal(body.error.code, 'INVALID_ENTRY')
    assert.ok(body.error.message.includes('没有待处理'))
  })

  it('模型输出明显不对（短一半）：400 不写盘，批注仍 open', async () => {
    nextProviderText = '太短了'
    const { status, body } = await post('/api/collab/revise', { root: libRoot, bookId: 'book-a', chapterFile: CHAPTER })
    assert.equal(status, 400)
    assert.equal(body.error.code, 'INVALID_ENTRY')
    assert.ok(body.error.message.includes('不到原文'), body.error.message)
    assert.equal(await readFile(join(libRoot, ...CHAPTER.split('/')), 'utf-8'), CHAPTER_BODY)
    const store = JSON.parse(await readFile(join(libRoot, '.openstory', 'collab', 'annotations.json'), 'utf-8'))
    assert.equal(store.annotations.filter((a) => a.status === 'open').length, 2, '失败不消耗批注')
  })

  it('正常改稿：写回带 .history 备份，批注转 resolved，留改稿记录', async () => {
    const revised = CHAPTER_BODY.replace('只是把灯关了。', '只是把灯关了，又把窗推开一条缝，让雪声进来。')
    nextProviderText = revised
    const { status, body } = await post('/api/collab/revise', { root: libRoot, bookId: 'book-a', chapterFile: CHAPTER })
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(body.ok, true)
    assert.equal(body.resolved, 2)
    assert.equal(body.before, CHAPTER_BODY.length, 'before 是原文长度')
    assert.equal(body.after, revised.trim().length, 'after 是模型输出（已 trim）长度')
    assert.ok(body.revisionId)
    assert.equal(validateResponse('collabRevise', body).ok, true)

    const onDisk = await readFile(join(libRoot, ...CHAPTER.split('/')), 'utf-8')
    assert.equal(onDisk.trim(), revised.trim(), '正文真的换成模型输出')

    const backupDir = join(libRoot, '正文', '.history')
    const backups = readdirSync(backupDir).filter((name) => name.startsWith('第01章.md.bak-'))
    assert.equal(backups.length, 1, '写前备份落 .history/')
    assert.equal(await readFile(join(backupDir, backups[0]), 'utf-8'), CHAPTER_BODY, '备份留的是原文')

    const store = JSON.parse(await readFile(join(libRoot, '.openstory', 'collab', 'annotations.json'), 'utf-8'))
    assert.equal(store.annotations.filter((a) => a.status === 'resolved').length, 2)
    assert.ok(store.annotations.every((a) => a.revisionId === body.revisionId))
    assert.ok(store.annotations.every((a) => a.resolvedAt), '每张被处理的批注都打了处理时间')

    const revisions = JSON.parse(await readFile(join(libRoot, '.openstory', 'collab', 'revisions.json'), 'utf-8'))
    assert.equal(revisions.revisions.length, 1)
    assert.equal(revisions.revisions[0].id, body.revisionId)
    assert.equal(revisions.revisions[0].annotationIds.length, 2)

    const afterOpen = await get(`/api/collab/annotations?${qs({ root: libRoot, chapterFile: CHAPTER, status: 'open' })}`)
    assert.equal(afterOpen.body.annotations.length, 0, '处理过的批注不再出现在 open 列表')

    const again = await post('/api/collab/revise', { root: libRoot, bookId: 'book-a', chapterFile: CHAPTER })
    assert.equal(again.status, 400, '批注已全部处理完，再点改稿就是空转')
  })
})
