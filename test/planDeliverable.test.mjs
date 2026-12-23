/**
 * OS-333：方案交付件（独立插件 plan）——逐节方案、批次差异、历史记录；世界书归档与分段探针。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lineDiff, PLAN_SPEC, renderBatchMarkdown, renderPlanDeliverableMarkdown } from '../src/protocol/planDeliverable.mjs'
import { writePlanBatch, listPlans, readPlanIndex } from '../src/modules/plan/planStore.mjs'
import { writeChapterWithBackup } from '../src/modules/prose/chapterWrite.mjs'
import { buildWorldbookArchive, worldbookBriefFromIndex } from '../src/host/workflowWorldbook.mjs'
import { buildPlanSections } from '../src/host/workflowPlan.mjs'
import { buildRunAppendixMarkdown } from '../src/host/workflowAppendix.mjs'
import { segmentProbe } from '../src/host/workflowAgents.mjs'
import { WORKFLOW_PARAM_DEFAULTS, normalizeWorkflowParams, renderWorkflowParamsBrief, paramsTemperatureOffset } from '../src/protocol/workflowSpec.mjs'

const prose = { writeChapterWithBackup: (root, file, text, opts) => writeChapterWithBackup(root, file, text, opts) }

test('OS-333：方案交付件按节写批次，未改不立新批，改动只记改写节＋历史', async () => {
  const root = await mkdtemp(join(tmpdir(), 'openstory-plan-'))
  try {
    await mkdir(join(root, '方案'), { recursive: true })
    const first = await writePlanBatch(root, {
      bookId: 'b1', title: '断剑', runId: 'run-1', params: { person: 'first', segment: 50 },
      sections: [{ no: 0, title: '总方案', markdown: '# 总方案\n\n- 题目\n' }, { no: 1, title: '第 1 节', markdown: '# 第 1 节\n\n- 写什么\n' }],
      runAppendix: { runId: 'run-1', markdown: '# 运行附卷 · b1 · run-1\n\n## 一、灵感、人格与依据\n' }
    }, prose)
    assert.equal(first.ok, true)
    assert.equal(first.noChange, false)
    assert.equal(first.batchId, 'b001')
    assert.deepEqual(first.added, [0, 1])
    assert.deepEqual(first.revised, [])
    assert.equal(first.file, '方案/b1/batches/b001.md')
    assert.equal(first.deliverable, '方案/b1/方案.md', 'OS-344：唯一归档全文 方案.md')
    const idx1 = (await readPlanIndex(root, 'b1')).index
    assert.equal(idx1.spec, PLAN_SPEC)
    assert.equal(idx1.batches.length, 1)
    assert.equal(idx1.sections.length, 2)
    assert.equal(idx1.deliverable, '方案/b1/方案.md')
    assert.equal(first.runFile, '方案/b1/runs/run-1.md', 'OS-339：运行附卷单独成篇，不混进方案节')
    assert.equal(idx1.runs.length, 1)
    assert.match(await readFile(join(root, '方案/b1/runs/run-1.md'), 'utf8'), /运行附卷/u)
    assert.match(first.file, /batches\/b001\.md/)
    assert.match(await readFile(join(root, '方案/b1/sections/01.md'), 'utf8'), /第 1 节/)
    const batch1 = await readFile(join(root, '方案/b1/batches/b001.md'), 'utf8')
    assert.match(batch1, /新增/)
    assert.match(batch1, /本批变更：新增 00、01/, 'OS-338：批次首屏列清改了哪几节')
    assert.match(batch1, /要点：/, 'OS-338：新增节给要点摘要')
    assert.match(batch1, /全文见 `方案\/b1\/方案\.md`/u, 'OS-344：批次指向唯一归档全文')
    assert.doesNotMatch(batch1, /写什么/u, 'OS-344：批次不再重印新增节全文（避免与方案.md 重复）')
    assert.match(batch1, /运行附卷：`方案\/b1\/runs\/run-1\.md`/u, 'OS-339：批次指向本次运行附卷')
    const deliver1 = await readFile(join(root, '方案/b1/方案.md'), 'utf8')
    assert.match(deliver1, /^# 方案 · 断剑/u)
    assert.match(deliver1, /## 变更历史[\s\S]*\| b001 \|/u)
    assert.match(deliver1, /## 总方案/u)
    assert.match(deliver1, /## 第 1 节/u)
    assert.equal((deliver1.match(/写什么/gu) || []).length, 1, 'OS-344：归档全文里每节只出现一次')

    const same = await writePlanBatch(root, {
      bookId: 'b1', title: '断剑', runId: 'run-2', params: { person: 'first', segment: 50 },
      sections: [{ no: 0, title: '总方案', markdown: '# 总方案\n\n- 题目\n' }, { no: 1, title: '第 1 节', markdown: '# 第 1 节\n\n- 写什么\n' }],
      runAppendix: { runId: 'run-2', markdown: '# 运行附卷 · b1 · run-2\n' }
    }, prose)
    assert.equal(same.ok, true)
    assert.equal(same.noChange, true)
    assert.equal(same.runFile, '方案/b1/runs/run-2.md', 'OS-339：节未变也写本次附卷')
    const idx2 = (await readPlanIndex(root, 'b1')).index
    assert.equal(idx2.batches.length, 1, '相同内容不立新批次')
    assert.equal(idx2.runs.length, 2, '两次运行两份附卷，不混进批次')

    const changed = await writePlanBatch(root, {
      bookId: 'b1', title: '断剑', runId: 'run-3', params: { person: 'third-limited', segment: 30 },
      sections: [{ no: 0, title: '总方案', markdown: '# 总方案\n\n- 题目\n' }, { no: 1, title: '第 1 节', markdown: '# 第 1 节\n\n- 改了什么\n' }]
    }, prose)
    assert.equal(changed.ok, true)
    assert.equal(changed.noChange, false)
    assert.equal(changed.batchId, 'b002')
    assert.deepEqual(changed.added, [])
    assert.deepEqual(changed.revised, [1])
    const idx3 = (await readPlanIndex(root, 'b1')).index
    assert.equal(idx3.batches.length, 2)
    assert.equal(idx3.batches[1].revised[0], 1)
    const batch2 = await readFile(join(root, '方案/b1/batches/b002.md'), 'utf8')
    assert.match(batch2, /本批变更/)
    assert.match(batch2, /第 1 节（改写）/)
    assert.match(batch2, /差异（-1 行／\+1 行/u, 'OS-338：改写给行级差异计数')
    assert.match(batch2, /改了什么/)
    const deliver2 = await readFile(join(root, '方案/b1/方案.md'), 'utf8')
    assert.match(deliver2, /改了什么/u, 'OS-344：改写后方案.md 跟着重算')
    assert.doesNotMatch(deliver2, /写什么/u, 'OS-344：旧文只留在 sections 的 .history，归档全文是当前版')
    assert.match(deliver2, /\| b002 \|/u)
    const listed = await listPlans(root)
    assert.equal(listed.plans.length, 1)
    assert.equal(listed.plans[0].bookId, 'b1')
    const backups = await readdir(join(root, '方案/b1/sections/.history'))
    assert.ok(backups.length >= 1, '方案节改写带 .history 备份（prose.write 通道）')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('OS-333：lineDiff 与批次渲染是确定性的（同输入同输出，不含工具轨迹）', () => {
  const ops = lineDiff('a\nb\nc\n', 'a\nB\nc\n')
  assert.deepEqual(ops, [{ op: 'del', text: 'b' }, { op: 'add', text: 'B' }])
  const md = renderBatchMarkdown({ bookId: 'b', title: 'T', batchId: 'b001', at: '2026-01-01T00:00:00.000Z', sections: [{ no: 1, title: '一' }, { no: 2, title: '二' }], changes: [{ no: 1, kind: 'added' }] })
  assert.match(md, /未改动：第 2 节/)
  assert.doesNotMatch(md, /toolCalls|transparency|persona/)
})

test('OS-346：流水线按世界书模板写词条（类型目录＋基础信息＋首次出场按拍）', () => {
  const s3 = buildWorldbookArchive({
    bookId: 'b1', runId: 'run-1', stageId: 'S3',
    outputs: {
      cast: [{ name: '沈砚', alias: '靶十七', age: '十九', place: '外门通铺', appearance: '耳后一块旧疤', belongings: '一只豁口碗', selfLie: '我不弱', voice: '话少、落回具体事', actionHabit: '挽袖口', standing: '外门弟子', state: '带伤' }],
      antagonist: { name: '裴虚谷', age: '四十余', place: '内门', hisLogic: '宗门的剑不该有瑕疵', voice: '客气', actionHabit: '掸袖', standing: '首席', state: '轻蔑' },
      relations: [{ from: '沈砚', to: '裴虚谷', type: '旧账' }]
    }
  })
  assert.equal(s3.length, 3)
  const shen = s3.find((n) => n.path.endsWith('/人物/沈砚.md'))
  assert.ok(shen)
  assert.match(shen.path, /^世界书\/人物\/沈砚\.md$/u, 'OS-346：按世界书类型目录落盘，不再自造「方案归档」子树')
  assert.equal(shen.kind, '人物')
  assert.match(shen.text, /^---\ntitle: "?沈砚"?\nkind: 人物\ntags: \[人物, 主角\]/u)
  assert.match(shen.text, /alias: \[靶十七\]/u, 'OS-346：别称进 frontmatter（可查询）')
  assert.match(shen.text, /identity: 外门弟子/u)
  assert.match(shen.text, /age: 十九/u)
  assert.match(shen.text, /place: 外门通铺/u)
  assert.match(shen.text, /## 外貌体貌\n\n耳后一块旧疤/u)
  assert.match(shen.text, /## 衣着与随身物\n\n一只豁口碗/u)
  assert.match(shen.text, /## 声口\n\n话少、落回具体事/u, 'OS-346：小节名走模板骨架，不再自造')
  assert.match(shen.text, /## 动作与习惯\n\n挽袖口/u)
  assert.match(shen.text, /## 此刻状态\n\n带伤/u)
  assert.match(shen.text, /## 关系\n\n- 沈砚 → 裴虚谷：旧账/u)
  assert.match(shen.text, /\[\[裴虚谷\]\]/u, 'OS-346：关系用双链回指')
  assert.doesNotMatch(shen.text, /方案归档/u, 'OS-346：不再打「方案归档」标签')
  const relation = s3.find((n) => n.path.endsWith('/设定/人物关系.md'))
  assert.ok(relation, '人物关系走「设定」类型')
  const setting = buildWorldbookArchive({ bookId: 'b1', stageId: 'S0.5', outputs: { topic: { title: '断剑', setting: { place: '落雁峰', year: '第七年', era: '以开脉定人' } } } })
  assert.match(setting[0].path, /^世界书\/设定\/背景\.md$/u)
  assert.match(setting[0].text, /落雁峰/u)
  // OS-336：真跑 S0.5 产物是 { topic: 整包 }（title/setting 在内层 topic 里），背景也要能归档。
  const nested = buildWorldbookArchive({ bookId: 'b1', stageId: 'S0.5', outputs: { topic: { seed: '种子', explore: [], pick: {}, topic: { title: '断剑', angle: '切口', setting: { place: '清崖剑宗试剑台', year: '承剑第七年', era: '以开脉定人' } } } } })
  assert.equal(nested.length, 1)
  assert.match(nested[0].path, /^世界书\/设定\/背景\.md$/u)
  assert.match(nested[0].text, /清崖剑宗试剑台/u)
  assert.match(nested[0].text, /断剑/u)
  const concepts = buildWorldbookArchive({ bookId: 'b1', stageId: 'S4.8', outputs: { rhythm: { concepts: [{ term: '剑桩', beat: 1, impression: '宗门养来给新剑试锋的活人桩', method: '配角提问' }] } } })
  assert.match(concepts[0].path, /^世界书\/设定\/新概念\.md$/u)
  // OS-346：首次出场按拍——S4.8 归档时把人物词条再写一次，带 firstBeat 与主编给的亮相
  const s48 = buildWorldbookArchive({
    bookId: 'b1', runId: 'run-1', stageId: 'S4.8',
    outputs: { rhythm: { concepts: [], beats: [{ i: 1, note: '发签筒' }, { i: 3, note: '沈砚上台', appearance: '沈砚第一次被点名：身量小，肩窄' }] } },
    context: { S3: { cast: [{ name: '沈砚', standing: '外门弟子' }], relations: [] } }
  })
  const person48 = s48.find((n) => n.path.endsWith('/人物/沈砚.md'))
  assert.ok(person48, 'OS-346：S4.8 也写人物词条（补首次出场与亮相）')
  assert.match(person48.text, /firstBeat: 3/u, 'OS-346：首次出场按拍记')
  assert.match(person48.text, /## 外貌体貌[\s\S]*沈砚第一次被点名：身量小，肩窄/u, 'OS-346：主编的亮相进人物词条')
  // 摘要只列类型目录与命中人物；不吐全文
  const brief = worldbookBriefFromIndex({ notes: [{ path: '世界书/人物/沈砚.md', title: '沈砚', kind: '人物', tags: ['人物'], excerpt: '定妆' }, { path: '世界书/杂记.md', title: '杂记', tags: [], excerpt: '无关' }] }, { bookId: 'b1', characters: [] })
  assert.match(brief, /世界书\/人物\/沈砚\.md/u)
  assert.match(brief, /［人物］/u, 'OS-346：摘要带类型')
  assert.doesNotMatch(brief, /杂记/u)
})

test('OS-333：方案内容构造由 rhythm 生成总方案＋逐节方案（不含人物档事实）', () => {
  const rhythm = {
    arc: '前松后紧', voice: '冷调', intent: { why: '为什么写', thesis: '主题', cuts: ['深写 A', '略写 B', '不写 C'] },
    plan: { shape: '三口气', exit: '停在关门', parts: [{ from: 1, to: 6, function: '开场', turn: '钝到压', handoff: '交疤' }], beats: [{ i: 1, share: '一成', mood: '钝', transition: '物象承接', close: '香灰', blank: '不写路上' }] },
    beats: [{ i: 1, treatment: '陈述', feel: '钝', purpose: '立处境', note: '写喊号', context: '埋规矩' }],
    rubric: ['标准一'], motifs: [{ item: '香', turn: '退场' }], concepts: [{ term: '靶', beat: 1, impression: '活靶', method: '配角提问' }]
  }
  rhythm.personaNote = '她嫌解释太满，让把话咽回去'
  rhythm.knowledge = [{ libraryId: 'official-starter', documentRef: 'x.md', title: '节奏方法论', points: ['先压后放'] }]
  const sections = buildPlanSections({ bookId: 'b1', title: '断剑', rhythm, writerSections: [{ part: 1, from: 1, to: 6 }], input: { topic: { title: '断剑', setting: { place: '落雁峰', year: '第七年', era: '以开脉定人' } } }, explore: { seed: '剑碎', candidates: [{ id: 'A', move: '活剑靶', take: '走法', spark: '闪一下' }], pick: { chosen: 'A', why: '最亮' } } })
  assert.equal(sections[0].no, 0)
  assert.match(sections[0].markdown, /^# 总方案 · 断剑/u)
  assert.match(sections[0].markdown, /## 背景设定[\s\S]*世界书\/设定\/背景\.md/u, 'OS-345：背景只留世界书引用，方案不复述')
  assert.doesNotMatch(sections[0].markdown, /落雁峰/u, 'OS-345：地点等事实只在世界书存一份')
  assert.match(sections[0].markdown, /## 选题前的分岔[\s\S]*活剑靶/u, 'OS-339：总方案补回选题分岔')
  assert.match(sections[0].markdown, /## 人格怎样改了这张单[\s\S]*把话咽回去/u, 'OS-339：总方案补回人格影响')
  assert.match(sections[0].markdown, /## 查书依据[\s\S]*节奏方法论/u, 'OS-339：总方案补回查书依据')
  assert.match(sections[0].markdown, /三口气/u)
  assert.equal(sections[1].no, 1)
  assert.match(sections[1].markdown, /第 1 节｜拍 1–6/u)
  assert.match(sections[1].markdown, /拍 1｜陈述/u)
  assert.doesNotMatch(sections[1].markdown, /沈砚/u, '方案不内嵌人物设定（事实在世界书）')
  // OS-339：运行附卷承接旧透明件附录 A/B 的核心（分岔/人格/查书/主编轨迹/写手执行/回批/审计）
  const appendix = buildRunAppendixMarkdown({
    bookId: 'b1', title: '断剑', runId: 'run-9', at: '2026-01-01T00:00:00Z', params: { segment: 40 },
    proseFile: '001-未命名.md', summary: { done: true, passed: 14, total: 14, failedStages: [] },
    worldbookFiles: ['世界书/方案/b1/人物/沈砚.md'],
    transparency: {
      explore: { seed: '种子一条', user: { label: 'C', direction: '选C' }, candidates: [{ id: 'A', move: '换主角身份', take: '走法', spark: '亮点' }], pick: { chosen: 'A', why: '最亮' } },
      persona: { id: 'xiaoman', name: '小满', available: true, note: '她让我把话咽回去', calls: [{ tool: 'recall_persona', query: '疤 手', ids: ['m_1'] }] },
      knowledge: { calls: [{ tool: 'recall_knowledge', query: '节奏', ids: ['k:1'] }], notes: [{ libraryId: 'k', documentRef: 'a.md', title: '方法论', points: ['先压后放'] }] },
      toolBelonging: { editor: [], writer: [] },
      editor: { stages: 14, turns: 20, toolCalls: 3, skills: ['story-craft'], stageTraces: [{ stageId: 'S4.8#1', turns: 2, toolNames: ['persona_stance'], outputPreview: '定调' }] },
      writer: { sections: [{ part: 1, total: 2, from: 1, to: 6, delegation: '写第 1 节', turns: 9, checks: 2, temperature: 1.1, stats: { chars: 1200, paras: [30], avgPara: 30 }, revise: { enabled: true, rounds: 1, ok: true, revised: true }, review: { lint: { ok: false, warnings: [{ message: '无主语短句 2 处' }] }, texture: { dialogueCharRatio: 0.1, sensoryTotal: 5, slopTotal: 0, tellingTotal: 1, sentenceStd: 8 }, rubric: { items: [{ coverage: 0.5 }] } }, repeat: { crossSection: [], inSection: [], hotBigrams: [] }, editorReview: { enabled: true, annotations: 3, notes: [{ where: '拍 2', issue: '重复', fix: '删一次' }] }, toolCalls: [{ name: 'read_context', argsPreview: '{"scope":"order"}', resultPreview: '{}' }] }] },
      agents: { blueprint: { editorStageCalls: 14, writerSubagentSections: 1, writerSelfChecks: 2 } }, art: { judgment: 'diagnostic', feelCoverage: 1, rubric: ['a'], motifs: ['b'] }
    }
  })
  assert.match(appendix, /## 一、过程记录（结果与依据见《方案》总方案）/u)
  assert.match(appendix, /## 二、主编阶段轨迹/u)
  assert.match(appendix, /## 三、写手每节执行轨迹/u)
  assert.match(appendix, /## 四、流程遵循度审计/u)
  // OS-344：附卷只记过程（召回/查书/轨迹）；分岔结果、人格注记、查书要点只在总方案出现一次
  assert.match(appendix, /作者选定「C」/u)
  assert.match(appendix, /本次召回/u)
  assert.match(appendix, /翻书架/u)
  assert.doesNotMatch(appendix, /先压后放|她让我把话咽回去/u, 'OS-344：附卷不复述总方案已有的结果')
  assert.match(appendix, /无主语短句 2 处/u)
  assert.match(appendix, /改法：删一次/u)
  assert.match(appendix, /read_context/u)
})

test('OS-344：唯一归档全文单文件渲染；批次不重印全文', () => {
  const md = renderPlanDeliverableMarkdown({
    bookId: 'b1', title: '断剑', updatedAt: '2026-12-23T00:00:00.000Z',
    sections: [
      { no: 0, title: '总方案', markdown: '# 总方案 · 断剑\n\n- 题名：桩十七\n' },
      { no: 1, title: '第 1 节', markdown: '# 第 1 节｜拍 1–6\n\n#### 拍 1\n\n- 写法：写喊号\n' }
    ],
    batches: [{ id: 'b001', at: '2026-12-23T00:00:00.000Z', added: [0, 1], revised: [] }]
  })
  assert.match(md, /^# 方案 · 断剑/u)
  assert.match(md, /当前 2 节 · 历史 1 批/u)
  assert.match(md, /## 变更历史[\s\S]*\| b001 \|[\s\S]*\| 00、01 \| — \|/u)
  assert.match(md, /## 总方案 · 断剑/u)
  assert.match(md, /## 第 1 节｜拍 1–6/u)
  assert.match(md, /##### 拍 1/u)
  assert.equal((md.match(/写喊号/gu) || []).length, 1)
  const batch = renderBatchMarkdown({
    bookId: 'b1', title: '断剑', batchId: 'b001', at: '2026-12-23T00:00:00.000Z',
    sections: [{ no: 1, title: '第 1 节', markdown: '# 第 1 节\n\n- 写喊号\n' }],
    changes: [{ no: 1, kind: 'added', summary: '涵盖 6 拍' }]
  })
  assert.match(batch, /全文见 `方案\/b1\/方案\.md`/u)
  assert.doesNotMatch(batch, /写喊号/u)
})

test('OS-334：分段尺度可归一、不参与温度；分段探针读台词独立段与句数', () => {
  assert.equal(WORKFLOW_PARAM_DEFAULTS.segment, 50)
  assert.equal(normalizeWorkflowParams({}).segment, 50)
  assert.equal(normalizeWorkflowParams({ segment: 0 }).segment, 0)
  assert.equal(normalizeWorkflowParams({ segment: 100 }).segment, 100)
  assert.throws(() => normalizeWorkflowParams({ segment: 101 }), /0–100/u)
  assert.equal(paramsTemperatureOffset({ seriousness: 50, divergence: 50, restraint: 50, pace: 50, segment: 100 }), 0, '分段尺度 weight 0 不改温度')
  const brief = renderWorkflowParamsBrief({ segment: 20 })
  assert.match(brief, /分段尺度 20\/100/u)
  assert.match(brief, /一句一段/u)
  assert.match(brief, /不参与温度/u)
  const probe = segmentProbe('沈砚站定。“小十七，到点了。”\n\n“嗯。”\n\n她抬手。“你押了多少？”他笑了。“十块。”\n\n“我去去就回。”')
  assert.equal(probe.paragraphs, 4)
  assert.equal(probe.overTwo.length, 1)
  assert.equal(probe.dialogueInline.length, 2, '一段台词夹在叙述里要指出')
  assert.equal(probe.multiDialogue.length, 1, '一段里多组台词要指出')
})

test('OS-335：宿主 invokeEndpoint 可调 planWrite 与 referenceNotePut（世界书 actor 可由调用方传）', async () => {
  const { HOST_TOOLS } = await import('../src/host/hostTools.mjs')
  const { mkdtemp, rm, mkdir } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const base = await mkdtemp(join(tmpdir(), 'openstory-plan-dispatcher-'))
  const root = join(base, 'lib')
  await mkdir(root, { recursive: true })
  try {
    const env = { ...process.env, LOCALAPPDATA: base, APPDATA: base }
    const w = await HOST_TOOLS.invokeEndpoint('planWrite', root, { root, bookId: 'b1', title: '断剑', sections: [{ no: 0, title: '总方案', markdown: '# 总方案\n' }] }, env)
    assert.equal(w.ok, true, JSON.stringify(w))
    assert.deepEqual(w.changed, [0])
    const note = await HOST_TOOLS.invokeEndpoint('referenceNotePut', root, { root, path: '世界书/方案/b1/人物/沈砚.md', text: '# 沈砚\n', actor: 'workflow:b1' }, env)
    assert.equal(note.ok, true, JSON.stringify(note))
    const idx = await HOST_TOOLS.invokeEndpoint('referenceGet', root, { root }, env)
    assert.equal(idx.ok, true)
    assert.ok((idx.notes || []).some((n) => n.path === '世界书/方案/b1/人物/沈砚.md'))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('OS-335：runWorkflow 在 S3 后把人物档归档进世界书（不覆盖作者手写、写前跳过同文）', async () => {
  const { runWorkflow } = await import('../src/host/workflowRunner.mjs')
  const { craftCapability } = await import('../src/modules/craft/index.mjs')
  const base = await mkdtemp(join(tmpdir(), 'openstory-wf-wb-'))
  const root = join(base, 'lib')
  await mkdir(root, { recursive: true })
  try {
    const def = { spec: 'openstory.workflow-def@1', id: 'mini-wb', name: 'mini', stages: [{ id: 'S3', label: '人物', prompt: '写人物 JSON', score: 'none' }], thresholds: {} }
    const writes = []
    const worldbook = {
      index: async () => ({ ok: true, notes: [] }),
      read: async () => ({ ok: false, message: 'NOT_FOUND' }),
      write: async (note) => { writes.push(note); return { ok: true } }
    }
    const llm = async () => JSON.stringify({
      cast: [{ name: '沈砚', alias: '靶十七', selfLie: '我不弱', voice: '话少、落回具体事', actionHabit: '挽袖口', standing: '外门靶子', state: '带伤' }],
      antagonist: { name: '裴虚谷', hisLogic: '剑不该有瑕疵' },
      relations: [{ from: '沈砚', to: '裴虚谷', type: '旧账' }]
    })
    const out = await runWorkflow({ root, bookId: 'b1', input: { idea: '断剑' }, llm, craft: craftCapability['craft.workflow'], definition: def, worldbook, thresholds: { maxAttempts: 1, maxRounds: 1, deadlineMs: 60000, tokenBudget: 1000000 } })
    assert.equal(out.ok, true)
    assert.equal(out.record.status, 'done')
    assert.deepEqual(writes.map((n) => n.path), [
      '世界书/人物/沈砚.md', '世界书/人物/裴虚谷.md', '世界书/设定/人物关系.md'
    ])
    assert.match(writes[0].text, /## 声口\n\n话少、落回具体事/u, 'OS-346：人物词条按世界书模板骨架写')
    assert.equal(writes[0].actor, 'workflow:b1')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
