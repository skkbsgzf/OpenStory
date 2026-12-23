/** ADR 0004 + OS-320b：workflow 编排器——不设阈值、不打分、预算硬停、resume 跳过、遵循度复核。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, mkdir, writeFile, readdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  runWorkflow, readRecord, writeRecord, recordPath, parseReviewNotes
} from '../src/host/workflowRunner.mjs'
import {
  readabilityLint, textureProbes, rubricCheck, exemplarSectionOf, runAgentSession,
  truncateToolResult, foldOldToolResults
} from '../src/host/workflowAgents.mjs'
import { renderRequirementTemplate, WRITER_SECTION_TEMPLATE } from '../src/protocol/workflowRequirement.mjs'
import { sentenceProbe, noteCopyProbe, namingProbe, negativeActionProbe } from '../src/protocol/textProbes.mjs'
import { DEFAULT_WORKFLOW } from '../src/modules/craft/defaultWorkflow.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'
import { proseCapability } from '../src/modules/prose/index.mjs'
import { factCapability } from '../src/modules/fact/index.mjs'
import { nextChapterFile, latestChapterBody } from '../src/api/handlers/workflow.mjs'
import { writeWorkflowDefinition } from '../src/host/workflowDefinitions.mjs'
import { writeFactEntries } from '../src/modules/fact/fact/importWrite.mjs'
import { stableEntryId } from '../src/modules/fact/fact/domain/stableId.js'

const craft = craftCapability['craft.workflow']

/** 主角「提前做完的事」：OS-303 的口径是表，不是人设形容词。 */
const PLAN_STEPS = [
  { when: '三年前', what: '把妈的房子过户到自己名下', evidence: '不动产登记回执', landedAt: '第 18 节' },
  { when: '小时候', what: '把每一笔家用记在账本上', evidence: '一本硬皮账本', landedAt: '第 18 节' },
  { when: '上周', what: '把妈的病历复印了三份', evidence: '三份病历复印件', landedAt: '第 18 节' },
  { when: '去年', what: '把家族群里的语音全部存档', evidence: '存了二百多条语音的文件夹', landedAt: '第 18 节' },
  { when: '半年前', what: '请律师写了一份说明', evidence: '律师函草稿', landedAt: '第 18 节' }
]

const FLASHBACKS = {
  2: { debt: '三舅借走的装修款', amount: '八万六', prop: '一张手写借条' },
  5: { debt: '妈住院时垫的押金', amount: '两万', prop: '住院押金单' },
  8: { debt: '表弟上学交的择校费', amount: '五万', prop: '学校收据' }
}

const PAYOFFS = {
  4: { kind: '在群里贴借条', loss: '三舅在亲戚面前失了面子', exit: '她一句不解释就退了群' },
  9: { kind: '把押金单拍在桌上', loss: '二姨再也不敢提「你不管妈」', exit: '她端着茶坐在门口' },
  11: { kind: '当众念账本', loss: '表弟的择校费被亲戚追问来源', exit: '她提前叫好了车' },
  12: { kind: '把律师函发进群里', loss: '三舅的房子被冻结过户', exit: '她当天搬去了另一个城市' }
}

function beatsOf({ flashes = FLASHBACKS, payoffMap = PAYOFFS } = {}) {
  return Array.from({ length: 12 }, (_, k) => {
    const i = k + 1
    const beat = {
      i,
      function: i === 1 ? '沈青桐把钥匙放在桌上，退租手续办完' : '第' + i + '拍',
      prop: '物证' + i,
      cost: i === 1 ? { level: 2, event: '退租' } : null
    }
    if (flashes[i]) beat.flashback = flashes[i]
    if (payoffMap[i]) beat.payoff = payoffMap[i]
    return beat
  })
}

/**
 * 正文桩：小节号由编排器自己贴（S5 分 18 节连写），所以桩只看「这是第几节」。
 *
 * 五件计划的物证**只放进第 18 节**：S5.4 的判据本来就是「准备工作压到高潮那节一起甩出来」，
 * 散在每一节里等于没有高潮——桩要是每节都写，闸就永远看不出这件事。
 */
const S5_BASE = ['“你拿着。”他说。', '她把钥匙放在桌上，桌面留着四个杯印。', '天亮了。']
const S5_CLIMAX = [
  '那本硬皮账本她一直收在柜子最下面。',
  '不动产登记回执夹在账本最后一页。',
  '搬走那天她把三份病历复印件放进包里。',
  '手机里那个存了二百多条语音的文件夹，她没删。',
  '律师函草稿还在邮箱里，日期是半年前。'
]

function s5Body(prompt = '') {
  return (/18\/18/u.test(String(prompt)) ? S5_CLIMAX : S5_BASE).join('\n\n')
}

/** 三节正文：最后一节把五件准备工作一起摊开（S5.4 正例的最小样本）。 */
const BODY_WITH_PLAN = ['1、', '“你拿着。”他说。', '2、', '她把钥匙放在桌上。', '3、', ...S5_CLIMAX].join('\n\n')

const STAGE_JSON = {
  // OS-320c：选题阶段的独立产出（题名/切口/此刻/读者/承诺），经 shapeOutputs 落 record.stages[].output.topic。
  'S0.5': { title: '退还钥匙那天', angle: '从退租时把屋子擦干净的三处动作切入', whyNow: '搬离季里体面最容易被误读', reader: '有过合租散场经历的女性', promise: '看清一场不吵的清算怎么替自己留住体面' },
  S0: { reader: '三十岁上下的女性读者', situation: '刚搬出共同租的房子', wantsToSee: '想看她怎么把账算清', pov: '我', readerPosition: '当事人', cost: '体面', resonance: ['搬家'], thrill: ['对账'], tears: ['照片'], laugh: [], thrillScore: 2, viable: '成立', diagnosis: '撤离式清算' },
  S1: { why: '我一直在想退租那天，租客把屋子擦得比住进来还干净，地脚线、门后胶印、灶台油泥，三处别人不会看的地方她都擦了。', confusion: '为什么一个人要走，反而更怕被说一句你走得多难看？', wantsToUnderstand: ['通知几天'], provenance: 'user-input' },
  S2: { lifeDetails: Array.from({ length: 8 }, (_, i) => ({ detail: '第' + (i + 1) + '条具体生活细节，够长够具体', where: '出处' + i, kind: i % 2 ? 'process' : 'life' })), works: [{ title: 'A', good: '好', bad: '缺' }, { title: 'B', good: '好', bad: '缺' }, { title: 'C', good: '好', bad: '缺' }] },
  S3: { cast: [{ name: '沈青桐', selfLie: '只要账算清这五年就不算白过' }], antagonist: { name: '周砚', hisLogic: '他认定把话咽下去才不伤人，做了就不必说' }, relations: [{ from: '沈青桐', to: '周砚', type: '前伴侣' }] },
  'S3.5': { pov: { who: '沈青桐', position: '站在退租后的空屋里', blindSpot: '看不见周砚为什么把话咽下去' }, addressMap: { 沈青桐: ['沈青桐', '她'], 周砚: ['周砚', '他'] }, infoGap: [{ beat: 1, who: '沈青桐', what: '她还不知道那笔押金早被抵掉了' }, { beat: 4, who: '周砚', what: '他不知道她已经把照片收起来了' }], tricks: [{ name: '旧照片', setupBeat: 2, payBeat: 9 }], planSteps: PLAN_STEPS },
  S4: { beats: beatsOf(), innovation: '把白月光改成她自己的旧照片，撤离写成要注销的手续' },
  // OS-306/308：主编单（逐拍 treatment/purpose/note/context）。S5 每节按拍区间组写手单。
  'S4.8': {
    arc: '前松后紧，高潮收住',
    voice: '克制的陈述',
    plan: {
      shape: '两口气：前三拍压着，后三拍翻过来；收在关门的动作上',
      exit: '物证从第 10 拍起退场，全篇停在关门上，不再盘点',
      // OS-321：编排层（拍怎么装成节），桩按真模型每发都带同一份。
      parts: [
        { from: 1, to: 3, function: '立处境与第一次挫', turn: '平→憋', handoff: '把糊照片交给下一节' },
        { from: 4, to: 6, function: '深入：把账翻出来', turn: '绷→沉', handoff: '把号纸交给窗口' }
      ],
      beats: Array.from({ length: 12 }, (_, k) => ({
        i: k + 1,
        share: '拍 ' + (k + 1) + ' 占全文约一成',
        mood: '拍 ' + (k + 1) + ' 的情绪：压着',
        transition: '拍 ' + (k + 1) + ' 的转场：动作接',
        close: '拍 ' + (k + 1) + ' 收在手上的动作；翻篇信号',
        blank: '拍 ' + (k + 1) + ' 不写心理'
      }))
    },
    rubric: ['每拍都让物证先于情绪出现', '每次劝和都配一个手上动作', '结尾把账本收回抽屉'],
    motifs: [{ item: '物证', turn: '第一次只是摆在桌上，最后一次变成判决' }],
    beats: Array.from({ length: 12 }, (_, k) => ({
      i: k + 1,
      treatment: k % 4 === 0 ? '留白' : (k === 10 ? '深入' : '陈述'),
      feel: '拍 ' + (k + 1) + ' 的读者感受：憋屈压在手上动作里',
      purpose: '拍 ' + (k + 1) + ' 的塑造意义：推进旧账并压住情绪',
      note: '拍 ' + (k + 1) + ' 的写法：具体到物象或动作',
      context: '拍 ' + (k + 1) + ' 的上下文配合：承接前拍并给后拍留钩子'
    }))
  },
  S6: { archive: '归档：第一章', craft: ['品类'], design: ['设计'], novelty: ['新意'] }
}

function stubLlm({ s5 = s5Body, throwAt = '', patch = {} } = {}) {
  const data = { ...STAGE_JSON, ...patch }
  return async (prompt, stageId) => {
    if (throwAt && stageId === throwAt) throw new Error('AGENT_NOT_CONFIGURED')
    if (stageId === 'S5') return typeof s5 === 'function' ? s5(prompt) : s5
    const row = data[stageId]
    // 分节排拍（S4／S4.8）：桩要像真模型那样只交自己那一段的拍，否则合并后拍号会重复
    //（闸按拍号配「旧账→回击」，重复拍号会让同一件事被数两遍）。
    if (row && Array.isArray(row.beats)) {
      const ranges = [...String(prompt).matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
      const range = ranges.length ? ranges[ranges.length - 1] : null
      if (range) {
        const from = Number(range[1])
        const to = Number(range[2])
        const filtered = { ...row, beats: row.beats.filter((beat) => beat.i >= from && beat.i <= to) }
        // OS-316：真模型每发只给本区间的 plan.beats（shape/exit 每发都带），桩照此模拟合并。
        if (row.plan && Array.isArray(row.plan.beats)) {
          filtered.plan = { ...row.plan, beats: row.plan.beats.filter((beat) => beat.i >= from && beat.i <= to) }
        }
        return JSON.stringify(filtered)
      }
    }
    return JSON.stringify(row)
  }
}

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), 'os-workflow-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

test('workflow：十四段全过（含选题＋四道闸＋S4.8 主编单），产物写进 record，status=done', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b1', input: { idea: '撤离', characters: ['沈青桐'], tropes: ['白月光'] }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true)
    assert.equal(out.record.status, 'done', JSON.stringify(out.record.events.slice(-3)))
    assert.equal(out.record.stages.length, 14, '默认定义 14 段（OS-320c 加选题 S0.5）')
    assert.equal(out.record.summary.passed, 14)
    const disk = JSON.parse(await readFile(recordPath(root, 'b1'), 'utf-8'))
    assert.equal(disk.spec, 'openstory.craft-workflow@1')
    assert.equal(disk.status, 'done')
  })
})

test('workflow：不设字数阈值也走完（ADR 0004 核心），阶段只记产出', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b2', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    assert.equal(out.record.status, 'done')
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.equal(s5.status, 'passed', '字数不设限，照常产出')
    assert.equal('score' in s5, false, '阶段行不写 score')
    assert.deepEqual(out.record.summary.failedStages, [])
  })
})

test('workflow：阶段行无 score，状态只由产出界定', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b3', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    for (const stage of out.record.stages) {
      assert.equal('score' in stage, false, stage.id + ' 不写门面分')
      assert.ok(['passed', 'failed'].includes(stage.status), stage.id + ' 状态只有 passed/failed')
    }
    assert.deepEqual(Object.keys(out.record.summary).sort(), ['done', 'failedStages', 'passed', 'total'])
  })
})

test('workflow：resume 跳过已通过段，不重跑', async () => {
  await withRoot(async (root) => {
    const first = await runWorkflow({ root, bookId: 'b4', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const attemptsBefore = first.record.stages.map((s) => s.attempts)
    const calls = []
    const second = await runWorkflow({ root, bookId: 'b4', input: { idea: '撤离' }, llm: async (p, id) => { calls.push(id); return stubLlm()(p, id) }, craft, thresholds: { maxRounds: 1 } })
    assert.deepEqual(second.record.stages.map((s) => s.attempts), attemptsBefore, '已完成段不重跑')
    assert.equal(calls.length, 0)
  })
})

test('workflow：tokenBudget 用尽 → partial，不失败、不丢产物', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b5', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { tokenBudget: 1, maxRounds: 1 } })
    assert.equal(out.record.status, 'partial')
    // 预算用尽前已产出的段必须留着（不是空跑）：S0 已跑完且有分，stop 事件记为 tokenBudget
    assert.ok(out.record.stages.length >= 1, '预算用尽前跑过的段要留在 stages 里')
    assert.equal(out.record.stages[0].id, 'S0')
    assert.equal(out.record.stages[0].status, 'passed', 'S0 已产出，预算用尽前的段照常 passed')
    assert.equal('score' in out.record.stages[0], false)
    assert.ok((out.record.events || []).some((ev) => ev.kind === 'stop' && ev.detail === 'tokenBudget'), '必须记下 stop 原因 tokenBudget')
    // OS-320e：partial 也要写 record.summary（此前只在正常末尾写，硬停时面板 passed/total 缺失）
    const summary = out.record.summary
    assert.ok(summary, 'partial 时 record.summary 必须存在')
    assert.equal(summary.done, false)
    assert.equal(summary.passed, out.record.stages.filter((s) => s.status === 'passed').length)
    assert.equal(summary.total, DEFAULT_WORKFLOW.stages.length)
    assert.ok(summary.failedStages.includes('S0.5') && summary.failedStages.includes('S5'), '未跑的段要列进 failedStages')
    assert.ok(summary.failedStages.includes('S5.4') || summary.failedStages.includes('S5.6') || summary.failedStages.includes('S6'), 'gate 段也算未跑')
  })
})

test('workflow：模型不可用 → 抛错，调用方负责把 record 标 failed', async () => {
  await withRoot(async (root) => {
    await assert.rejects(() => runWorkflow({ root, bookId: 'b6', input: { idea: '撤离' }, llm: stubLlm({ throwAt: 'S0' }), craft, thresholds: { maxRounds: 1 } }))
    const loaded = await readRecord(root, 'b6')
    assert.equal(loaded.record.status, 'running', '编排器本身不改状态，由 handler 兜底')
  })
})

test('OS-296 真句柄：能力解析拿到的 craft.workflow 足以驱动整条循环（只搬 function 成员）', async () => {
  const { resolveCapability } = await import('../src/host/capabilityBindings.mjs')
  const { MODULE_MANIFESTS } = await import('../src/protocol/modules.mjs')
  const resolved = await resolveCapability(null, 'craft.workflow', { min: 1 }, { manifests: MODULE_MANIFESTS })
  assert.equal(resolved.ok, true, resolved.message)
  const handle = resolved.capability
  // 解析层只把 function 成员搬进句柄：裸常量在这里必然 undefined，编排器不许依赖它们。
  assert.equal(typeof handle.stageIds, 'function', '词表必须以取值函数转出')
  assert.equal(typeof handle.auditProcess, 'function', '遵循度收口要在真句柄上')
  assert.equal(handle.scoreStage, undefined, '打分函数不在能力面上')
  assert.equal(typeof handle.budgetExceeded, 'function')
  assert.equal(handle.STAGE_IDS, undefined, '裸常量会被解析层静默丢掉')
  // 真句柄跑完整条循环：这是「测试用裸句柄、运行期丢掉常量」那次真跑事故的护栏。
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'real-handle', input: { idea: '撤离' }, llm: stubLlm(), craft: handle, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true, JSON.stringify(out.record ? out.record.events.slice(-3) : out))
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(out.record.stages.length, 14, '默认定义 14 段（OS-320c 加选题 S0.5；含 S4.8 主编单，score:none 不进 craft 词表；OS-308 去掉默认可读性闸）')
  })
})

// ── OS-299／OS-300：S5 必须真读渲染契约，编排态不许复制正文 ────────────────────

test('OS-299 S5：写前取 prose.render 契约，写后跑 checkRender——读数进产出', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 's5-contract', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.ok(s5.output.check, 'S5 没有 check 读数＝第 ② 层又被绕过了（OS-290 的老毛病）')
    assert.equal(s5.output.check.content.judgment, 'anchor-proxy', '代理判定的性质必须随报告带回来')
    assert.equal(typeof s5.output.check.content.coverage, 'number')
    assert.equal(s5.status, 'passed', '契约读数进产出，不打分')
    assert.equal('score' in s5, false)
    assert.ok(s5.output.check.content.coverage >= 0, '契约读数随产出交付')
  })
})

test('OS-300 record：只留正文预览与度量，全文不复制进编排态（ADR ⑤）', async () => {
  const long = Array.from({ length: 40 }, (_, i) => '第' + (i + 1) + '段的正文，写点具体的东西，够长才能看出是不是被整段复制。').join('\n\n')
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'slim', input: { idea: '撤离' }, llm: stubLlm({ s5: long }), craft, thresholds: { maxRounds: 1 } })
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.equal(s5.output.text, undefined, '编排态不许再存正文全文')
    assert.equal(s5.output.textChars > 200, true)
    assert.equal(s5.output.textPreview.length, 200, '预览长度固定 200 字')
    const disk = JSON.parse(await readFile(recordPath(root, 'slim'), 'utf-8'))
    const row = disk.stages.find((s) => s.id === 'S5')
    assert.equal(row.output.textPreview.length, 200, '预览固定 200 字')
    assert.ok(row.output.textChars > 200)
    // 全盘扫一遍：第 200 字之后的正文不许以任何形式留在编排态里（换行转义先拉平再比）。
    const flat = JSON.stringify(disk).replace(/\\n/g, '').replace(/\\r/g, '')
    assert.equal(flat.includes(long.slice(200).replace(/[\r\n]/g, '')), false, '正文后半截漏进了编排态')
  })
})

test('OS-300 S6：归档产出即 passed，不再有形式分', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 's6-form', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const s6 = out.record.stages.find((s) => s.id === 'S6')
    assert.equal(s6.status, 'passed')
    assert.equal('score' in s6, false)
    assert.deepEqual(out.record.summary.failedStages, [])
  })
})

// ── OS-303：三道内容闸（插叙配对／计划兑现／爽点兑现）真跑 ─────────────────────

test('OS-303 三闸：都带回报告且判「通过」，报告带 judgment 与 note（不冒充精确判定）', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'gates-ok', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const row = (id) => out.record.stages.find((s) => s.id === id)
    const flash = row('S4.6')
    const plan = row('S5.4')
    const pay = row('S5.6')
    for (const [id, stage] of [['S4.6', flash], ['S5.4', plan], ['S5.6', pay]]) {
      assert.ok(stage, id + ' 没跑：闸段被跳过了')
      assert.equal(stage.status, 'passed', id + ' 应当照跑（闸不阻塞流程）')
      const report = Object.values(stage.output || {})[0]
      assert.equal(report.judgment, 'heuristic', id + ' 报告必须自报判定性质')
      assert.ok(report.note, id + ' 报告要带一句「抓到什么、抓不到什么」')
      assert.equal(report.ok, true, id + ' 正例应当通过：' + JSON.stringify(report.issues))
      assert.equal(stage.review.id, { 'S4.6': 'flashbackPaired', 'S5.4': 'planLanded', 'S5.6': 'payoffLanded' }[id], id + ' 复核 id 要带上')
      assert.equal(stage.review.ok, true, id + ' 复核读数也要是「通过」')
      assert.deepEqual(stage.review.notes, [], id + ' 正例无提示')
      assert.equal('score' in stage, false, id + ' 闸不打分')
    }
    assert.equal(flash.review.id, 'flashbackPaired')
    assert.equal(plan.review.id, 'planLanded')
    assert.equal(pay.review.id, 'payoffLanded')
  })
})

test('OS-303 S4.6：旧账没金额／没回击 → 记问题但照跑，同一句话只出现一次', async () => {
  const flashes = {
    2: { debt: '三舅借走的装修款', amount: '八万六', prop: '一张手写借条' },
    // 第 7 拍：没金额、没物证，且它之后没有任何回击拍 → 三条问题
    7: { debt: '妈住院的陪护费' }
  }
  const patch = { S4: { ...STAGE_JSON.S4, beats: beatsOf({ flashes, payoffMap: { 4: PAYOFFS[4] } }) } }
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'gates-flash', input: { idea: '撤离' }, llm: stubLlm({ patch }), craft, thresholds: { maxRounds: 1 } })
    const stage = out.record.stages.find((s) => s.id === 'S4.6')
    const report = stage.output.flashback
    assert.equal(report.ok, false)
    assert.ok(report.issues.some((line) => line.includes('第 7 拍') && line.includes('金额')))
    assert.ok(report.issues.some((line) => line.includes('第 7 拍') && line.includes('回击')), '旧账之后没有回击必须点名')
    assert.deepEqual(report.measured.unpaired, [7])
    // 红着继续跑：段还是 passed，流程没被闸卡住（ADR 0004 不阻塞）
    assert.equal(stage.status, 'passed')
    assert.equal(out.record.status, 'done', '闸红了不许把整条流水线判失败')
    // 同一句问题在 review.notes 里只出现一次（闸＝遵循度复核，报告不自相矛盾）
    assert.equal(stage.review.notes.filter((line) => line.includes('第 7 拍')).length, new Set(report.issues.filter((line) => line.includes('第 7 拍'))).size)
  })
})

test('OS-303 S5.4：计划表里的事正文一次没提 → 点名缺哪件（不是「闸没跑」）', async () => {
  await withRoot(async (root) => {
    // 正文里一个物证都不给：五件计划全部落不了地
    const out = await runWorkflow({ root, bookId: 'gates-plan', input: { idea: '撤离' }, llm: stubLlm({ s5: '一、\n\n天亮了。' }), craft, thresholds: { maxRounds: 1 } })
    const stage = out.record.stages.find((s) => s.id === 'S5.4')
    assert.ok(stage, 'S5.4 被跳过＝正文没喂进闸')
    const report = stage.output.plan
    assert.equal(report.ok, false)
    assert.equal(report.measured.steps, PLAN_STEPS.length)
    assert.equal(report.measured.landed, 0)
    assert.ok(report.issues.some((line) => line.includes('正文里一次没露面')))
    assert.equal(stage.status, 'passed', '闸报红不等于段失败')
  })
})

test('OS-303 S5.4：没有计划表也报红（编剧没交代主角在筹划，不是「闸未跑」）', async () => {
  const patch = { 'S3.5': { ...STAGE_JSON['S3.5'], planSteps: [] } }
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'gates-noplan', input: { idea: '撤离' }, llm: stubLlm({ patch }), craft, thresholds: { maxRounds: 1 } })
    const stage = out.record.stages.find((s) => s.id === 'S5.4')
    assert.ok(stage, '没计划表时闸也要跑，不许静默跳过')
    assert.equal(stage.output.plan.ok, false)
    assert.ok(stage.output.plan.issues.some((line) => line.includes('没有计划表')))
  })
})

test('OS-303 闸不进自修重试：纯函数重跑读数一样，只跑一次', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'gates-attempts', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    for (const id of ['S4.6', 'S5.4', 'S5.6']) {
      const stage = out.record.stages.find((s) => s.id === id)
      assert.equal(stage.attempts, 1, id + ' 重试只会白耗一轮预算')
    }
  })
})

// ── OS-303 续跑：闸要的是正文全文，编排态只留 200 字预览（ADR ⑤）──────────────

const GATE_ONLY = Object.freeze({
  spec: 'openstory.workflow-def@1',
  id: 'gate-only',
  name: '只跑一道闸',
  onError: 'stop',
  stages: [{ id: 'G1', label: '计划兑现', score: 'craft', gate: 'planLanded' }]
})

/** 续跑态：没有本次运行的 rawOutputs，只有盘上已有的前序产物。 */
function seededRecord() {
  return {
    spec: 'openstory.craft-workflow@1',
    bookId: 'seed',
    runId: 'run-seed',
    input: { idea: '撤离' },
    stages: [{ id: 'S3.5', status: 'passed', attempt: 1, attempts: 1, score: { form: 100, craft: 100, total: 100, degraded: false, notes: [] }, artifacts: [], output: { planSteps: PLAN_STEPS }, notes: [] }],
    events: []
  }
}

test('OS-303 续跑：没有正文读通道就不假装跑过（记 warn，不落 passed 读数）', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'gate-resume-a', input: { idea: '撤离' }, llm: stubLlm(), craft, definition: GATE_ONLY, record: seededRecord(), thresholds: { maxRounds: 1 } })
    assert.equal(out.record.stages.find((s) => s.id === 'G1'), undefined, '读不到正文时不许写一行「通过」')
    assert.ok(out.record.events.some((e) => e.kind === 'warn' && e.detail.includes('正文不在本次运行里')), JSON.stringify(out.record.events))
    assert.equal(out.record.status, 'partial', '闸未跑≠通过，run 不许记成 done')
  })
})

test('OS-303 续跑：给了 readChapter 就从盘上读回正文照跑（「可复跑」是闸的立身之本）', async () => {
  await withRoot(async (root) => {
    const writers = { readChapter: async () => BODY_WITH_PLAN }
    const out = await runWorkflow({ root, bookId: 'gate-resume-b', input: { idea: '撤离' }, llm: stubLlm(), craft, definition: GATE_ONLY, record: seededRecord(), writers, thresholds: { maxRounds: 1 } })
    const stage = out.record.stages.find((s) => s.id === 'G1')
    assert.ok(stage, '给了正文还不跑＝续跑等于白判')
    assert.equal(stage.output.plan.ok, true, JSON.stringify(stage.output.plan.issues))
    assert.equal(stage.output.plan.measured.landed, PLAN_STEPS.length)
  })
})

// ── OS-297：定义驱动的「任意能力组合」真跑一遍 ────────────────────────────────

test('OS-297 步骤段：llm → prose.render 两步串起来，产物按段 id 流转', async () => {
  const definition = {
    spec: 'openstory.workflow-def@1',
    id: 'combo-live',
    name: '两步组合',
    onError: 'stop',
    stages: [
      {
        id: 'P1',
        label: '让模型拍表',
        score: 'none',
        steps: [{ use: 'llm', args: { prompt: '拍 12 拍', format: 'json' }, into: 'beats' }]
      },
      {
        id: 'P2',
        label: '取渲染契约',
        score: 'none',
        // 跨段引用用阶段 id（resolveRef 的第三种写法）；outputs.x 只在同一段内指本段产物。
        steps: [{ use: 'prose.render', from: 'P1.beats', into: 'contract' }]
      }
    ]
  }
  const llm = async (prompt, stageId) => JSON.stringify({ beats: Array.from({ length: 12 }, (_, i) => ({ i: i + 1, function: '第' + (i + 1) + '拍', prop: '物证' + (i + 1) })) })
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'combo', input: { idea: '撤离' }, llm, craft, definition, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true, JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(out.record.definitionId, 'combo-live')
    assert.deepEqual(out.record.stages.map((s) => s.id), ['P1', 'P2'])
    const p1 = out.record.stages[0]
    assert.equal(p1.output.beats.length, 12, 'llm 的 JSON 产物要按 into 落键')
    const p2 = out.record.stages[1]
    assert.ok(p2.output.contract, 'prose.render 没交出契约')
    assert.equal(p2.output.contract.content.locked.length, 12, '契约的内容锁应当逐拍锁住')
    // 自定义阶段不在内核词表里，也不造 0 分假读数
    assert.equal('score' in p1, false)
    assert.equal('score' in p2, false)
  })
})

// ── OS-304：pause 段（停下来等人）与 inject（清单进分节指令）───────────────────

test('OS-304 pause：跑到暂停段就停，状态 paused 并记下要等什么；后续段不动', async () => {
  const definition = {
    spec: 'openstory.workflow-def@1',
    id: 'pause-live',
    name: '先确认再写',
    onError: 'stop',
    stages: [
      { id: 'P0', label: '起稿', score: 'none', prompt: '给一句话' },
      { id: 'P1', label: '等作者确认', score: 'none', pause: { title: '确认大纲', note: '看完再继续', askId: 'ask-42' } },
      { id: 'P2', label: '续写', score: 'none', prompt: '接着写' }
    ]
  }
  await withRoot(async (root) => {
    const out = await runWorkflow({
      root, bookId: 'pause-1', input: { idea: '撤离' }, definition, craft,
      llm: async (prompt, stageId) => JSON.stringify({ stage: stageId, text: '产物' }),
      thresholds: { maxRounds: 1 }
    })
    assert.equal(out.ok, true)
    assert.equal(out.paused, true)
    assert.equal(out.record.status, 'paused')
    assert.equal(out.record.pause.stageId, 'P1')
    assert.equal(out.record.pause.title, '确认大纲')
    assert.equal(out.record.pause.askId, 'ask-42')
    assert.deepEqual(out.record.stages.map((s) => s.id), ['P0'], '暂停段后面的 P2 不许跑')
    assert.ok(out.record.events.some((e) => e.kind === 'pause' && e.detail.includes('确认大纲')))
    const disk = JSON.parse(await readFile(recordPath(root, 'pause-1'), 'utf-8'))
    assert.equal(disk.status, 'paused')
  })
})

test('OS-304 pause：闸不放行就继续停；放行后跳过暂停段并跑完后面的段', async () => {
  const definition = {
    spec: 'openstory.workflow-def@1',
    id: 'pause-resume',
    name: '先确认再写',
    onError: 'stop',
    stages: [
      { id: 'P0', label: '起稿', score: 'none', prompt: '给一句话' },
      { id: 'P1', label: '等作者确认', score: 'none', pause: true },
      { id: 'P2', label: '续写', score: 'none', prompt: '接着写' }
    ]
  }
  await withRoot(async (root) => {
    const llm = async (prompt, stageId) => JSON.stringify({ stage: stageId, text: '产物' })
    const first = await runWorkflow({ root, bookId: 'pause-2', input: { idea: '撤离' }, definition, craft, llm, thresholds: { maxRounds: 1 } })
    assert.equal(first.record.status, 'paused')

    const stillHeld = await runWorkflow({
      root, bookId: 'pause-2', input: { idea: '撤离' }, definition, craft, llm,
      record: first.record, pauseGate: async () => false, thresholds: { maxRounds: 1 }
    })
    assert.equal(stillHeld.record.status, 'paused', '闸不放行必须继续停')
    assert.equal(stillHeld.record.stages.some((s) => s.id === 'P1'), false, '没放行不许写 passed 行')
    assert.equal(stillHeld.record.stages.some((s) => s.id === 'P2'), false)

    const released = await runWorkflow({
      root, bookId: 'pause-2', input: { idea: '撤离' }, definition, craft, llm,
      record: stillHeld.record, pauseGate: async () => true, thresholds: { maxRounds: 1 }
    })
    assert.equal(released.record.status, 'done', JSON.stringify((released.record.events || []).slice(-3)))
    const p1 = released.record.stages.find((s) => s.id === 'P1')
    assert.equal(p1.status, 'passed')
    assert.equal('score' in p1, false, '暂停段不写门面分')
    assert.equal(p1.output.pause.released, true)
    assert.ok(p1.output.pause.at, '放行时间要留痕')
    assert.ok(released.record.pause.releasedAt)
    assert.equal(released.record.stages.some((s) => s.id === 'P2'), true, '放行后后面的段要跑')
  })
})

test('OS-304/308：写手委派保持简短（18 节各发一次）；计划表由写手用工具取，不硬塞进委派', async () => {
  const prompts = []
  await withRoot(async (root) => {
    const inner = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      if (stageId === 'S5') prompts.push(String(prompt))
      return inner(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({ root, bookId: 'inject-s5', input: { idea: '撤离' }, llm, craft, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
  })
  assert.equal(prompts.length, 18, '18 节各派一次写手 subagent')
  const last = prompts.find((p) => /第 18\/18 节/u.test(p))
  assert.ok(last, '找不到第 18 节的写手委派')
  assert.match(last, /【写手任务 第 18\/18 节】覆盖拍 12–12/u)
  assert.match(last, /prose-craft/u, '写手人设技能要进写手会话')
  assert.match(last, /read_context/u, '工具清单必须让写手看得见')
  assert.equal(last.includes('【计划兑现（最后一节必须摊开；S5.4 闸要查）】'), false, '计划表不再塞进委派，由 read_context(scope=facts) 工具提供')
  for (const step of PLAN_STEPS) assert.equal(last.includes(step.what), false, '委派保持简单，不硬贴素材清单：' + step.what)
})

// ── OS-305：contract 默认 reference（素材可改写），lock 才回到文案锁 ──────────────

test('OS-305/308 默认 S5：委派不含契约提示词，契约仅在写后出读数', async () => {
  await withRoot(async (root) => {
    const prompts = []
    const llm = async (prompt, stageId) => {
      if (stageId === 'S5') prompts.push(String(prompt))
      return stubLlm()(prompt, stageId)
    }
    const out = await runWorkflow({ root, bookId: 's5-ref', input: { idea: '撤离' }, llm, craft, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true, JSON.stringify((out.record.events || []).slice(-3)))
    assert.ok(prompts.length > 0, 'S5 至少发过一节')
    const first = prompts[0]
    assert.match(first, /【写手任务 第 1\/18 节】覆盖拍 1–1/u)
    assert.equal(/【写手单 · 第 1\/18 节/u.test(first), false, '写手不再收到拼好的死写手单，委派要短')
    assert.equal(/【素材（可改写）】/u.test(first), false, '契约提示词不许再进写手提示词')
    assert.equal(/唯一允许写/u.test(first), false, '默认不该再注入「唯一允许写」的锁')
    assert.equal(/不许新增事件/u.test(first), false)
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.equal(s5.output.check.mode, 'reference')
    assert.ok(s5.output.check.readings, 'S5 check 要带 readings 读数')
  })
})

test('OS-305 contract:{mode:"lock"}：显式纯滤镜才注入「内容锁（唯一允许写的东西）」', async () => {
  const definition = {
    spec: 'openstory.workflow-def@1',
    id: 'lock-live',
    name: '契约锁模式',
    onError: 'stop',
    stages: [
      {
        id: 'P1',
        label: '排拍',
        score: 'none',
        steps: [{ use: 'llm', args: { prompt: '拍 8 拍', format: 'json' }, into: 'beats' }]
      },
      { id: 'P2', label: '成稿', score: 'none', prompt: '写正文', sections: 2, contract: { mode: 'lock' } }
    ]
  }
  const llm = async (prompt) => {
    if (String(prompt).includes('拍 8 拍')) {
      return JSON.stringify({
        beats: Array.from({ length: 8 }, (_, i) => ({ i: i + 1, function: '第' + (i + 1) + '拍', prop: '物证' + (i + 1) }))
      })
    }
    return '正文'
  }
  await withRoot(async (root) => {
    const prompts = []
    const out = await runWorkflow({
      root,
      bookId: 'lock-mode',
      input: { idea: '撤离' },
      llm: async (prompt, stageId) => {
        const reply = await llm(prompt, stageId)
        if (String(reply) === '正文') prompts.push(String(prompt))
        return reply
      },
      craft,
      definition,
      thresholds: { maxRounds: 1 }
    })
    assert.equal(out.ok, true, JSON.stringify((out.record.events || []).slice(-3)))
    assert.match(prompts[0], /【内容锁（唯一允许写的东西）】/u)
    assert.match(prompts[0], /不许新增事件/u)
  })
})


// ── OS-306：文学需求（前置递交）＋主编单 S4.8 → 写手按拍区间委派 ───────────────

test('OS-306/308：文学需求进主编持久会话；S4.8 产主编单，写手按节拿简短委派', async () => {
  await withRoot(async (root) => {
    const prompts = []
    const base = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      return base(prompt, stageId, maxTokens)
    }
    const literary = {
      brief: '整体陈述风，反复用物象收住情绪',
      pacing: '八成陈述、一成留白、一成深入——意图不是阈值',
      devices: ['转场：鱼嘴张合与鱼眼白接旧事', '对抗用留白：一边应嗯一边逗猫']
    }
    const out = await runWorkflow({ root, bookId: 'b-literary', input: { idea: '撤离', literary }, llm, craft, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify(out.record.events.slice(-3)))
    const s48Prompts = prompts.filter((p) => p.stageId === 'S4.8').map((p) => p.prompt)
    assert.equal(s48Prompts.length, 4, '主编单分 4 发排拍（每发 3 拍）')
    const s48Prompt = s48Prompts[0]
    assert.match(s48Prompt, /文学需求：整体陈述风，反复用物象收住情绪/u)
    assert.match(s48Prompt, /节奏意图（不是阈值，由编排按全篇起伏分配）：八成陈述/u)
    assert.match(s48Prompt, /手法举例：转场：鱼嘴张合与鱼眼白接旧事/u)
    assert.match(s48Prompt, /【主编技能·story-craft】/u, '文艺主编技能全文注入主编会话系统上下文')
    assert.match(s48Prompt, /编剧职能的统一真源/u, '主编技能正文必须真的在上下文里')
    // 主编是持久会话：后面的发次里已包含前面自己产出的 JSON（不再靠重灌【前序全部产物】）
    assert.match(s48Prompts[1], /【助手】/u, '第二发要带上主编自己上一发的回复（同一会话）')
    const rhythmStage = out.record.stages.find((s) => s.id === 'S4.8')
    assert.equal(rhythmStage.output.rhythm.beats.length, 12, '主编单产物挂 S4.8.rhythm')
    assert.equal(rhythmStage.output.rhythm.arc, '前松后紧，高潮收住', '分 4 发合并 arc')
    assert.equal(rhythmStage.output.rhythm.voice, '克制的陈述', '分 4 发合并 voice')
    // OS-316：谋篇单 plan 按发合并——shape/exit 保留，plan.beats 四发各 3 拍并起来 12 条且按拍号排序
    assert.equal(rhythmStage.output.rhythm.plan.shape, '两口气：前三拍压着，后三拍翻过来；收在关门的动作上')
    assert.equal(rhythmStage.output.rhythm.plan.exit, '物证从第 10 拍起退场，全篇停在关门上，不再盘点')
    assert.equal(rhythmStage.output.rhythm.plan.beats.length, 12, '谋篇单逐拍五格四发合并为 12 条')
    assert.deepEqual(rhythmStage.output.rhythm.plan.beats.map((row) => row.i), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'plan.beats 按拍号排序')
    assert.equal(rhythmStage.output.rhythm.plan.beats[0].share, '拍 1 占全文约一成')
    assert.equal(rhythmStage.output.rhythm.plan.beats[11].blank, '拍 12 不写心理')
    assert.match(s48Prompt, /【主编技能·story-craft】/u, 'OS-316：谋篇技能全文注入主编会话')
    assert.match(s48Prompt, /【主编技能·prose-craft】/u, 'OS-316：白描正例注入主编会话')
    assert.match(s48Prompt, /谋定而后动/u)
    assert.match(s48Prompts[1], /plan\.shape\/plan\.exit/u, '分 4 发时每发都带同一份全篇 plan.shape/exit')
    assert.equal('score' in rhythmStage, false, '主编单不打分（不是阈值闸）')
    const s5Prompts = prompts.filter((p) => p.stageId === 'S5').map((p) => p.prompt)
    assert.equal(s5Prompts.length, 18)
    assert.match(s5Prompts[0], /【写手任务 第 1\/18 节】覆盖拍 1–1/u)
    assert.match(s5Prompts[0], /prose-craft/u)
    assert.equal(s5Prompts[0].includes('【文学需求'), false, '文学需求原文不进写手提示词（须由主编消化）')
    assert.equal(s5Prompts[0].includes('【文风'), false, '文风包不进写手提示词')
    assert.equal(s5Prompts[0].includes('塑造意义：拍 1'), false, '写手要自己用 read_context 工具取主编单')
    assert.match(s5Prompts[17], /【写手任务 第 18\/18 节】覆盖拍 12–12/u)
  })
})

test('OS-306：文学需求形状不对不拦流水线（记警告、忽略）', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b-literary-bad', input: { idea: '撤离', literary: 42 }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    assert.equal(out.record.status, 'done')
    assert.ok(out.record.events.some((e) => e.kind === 'warn' && /文学需求形状不对/u.test(e.detail)))
    assert.equal('literary' in out.record.input, false, '非法形状不留在 input 里')
  })
})


test('OS-307/308：写手会话无句长/文风数字/文学需求原文；主编会话才拿文学需求与文风参考', async () => {
  await withRoot(async (root) => {
    const prompts = []
    const base = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      return base(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({
      root,
      bookId: 'os307-prompt',
      input: {
        idea: '撤离',
        style: 'style-wangbuliao-baiyue',
        literary: { brief: '八成陈述、克制；深入处一句长句写完一个意象', pacing: '不是阈值' }
      },
      llm,
      craft,
      thresholds: { maxRounds: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const editor = prompts.find((p) => p.stageId === 'S4.8')
    assert.ok(editor)
    assert.match(editor.prompt, /【文风参考（审美参考，由主编消化成写法；不给写手数值指标）·style-wangbuliao-baiyue】/u)
    assert.match(editor.prompt, /文学需求：八成陈述、克制/u)
    const s5 = prompts.filter((p) => p.stageId === 'S5')
    assert.ok(s5.length > 0)
    for (const { prompt } of s5) {
      assert.equal(/段落要短|一段最多两句|长句拆开|不超过 40 字|句号多、逗号少/u.test(prompt), false, '句长/段长枷锁必须拆除')
      assert.equal(/句均 13–26|短句占比 ≥40%|段均 ≤28|白月光双向暗恋/u.test(prompt), false, '文风指纹与数字限值不进写手提示词')
      assert.equal(/【文学需求|【文风（/u.test(prompt), false, '文学需求原文与文风块不进写手提示词')
      assert.match(prompt, /【写手任务 第 \d+\/18 节/u)
      assert.match(prompt, /【写手技能·prose-craft】/u)
      assert.match(prompt, /read_context/u)
    }
    const stage = out.record.stages.find((s) => s.id === 'S5')
    // OS-320e 合法改写：旧断言「style.length > 0」要求数值阈值回写手；新口径是阈值不进 workflow 侧。
    // 新断言更强：形状必须是空数组（不许删键让上游读不到），且内容/文风以外的读数仍在。
    assert.deepEqual(stage.output.check.style, [], '数值阈值不进 workflow 写手侧：check.style 恒为空数组')
    assert.equal(stage.output.check.mode, 'reference')
    assert.equal(typeof stage.output.check.content.readings.usedRatio, 'number', '内容兑现读数仍在')
    assert.equal(typeof stage.output.check.content.readings.copyRatio, 'number')
  })
})

/* ── OS-308 返工：主编持久会话＋写手 subagent 工具链＋透明交付 ─────────────── */

test('OS-308 返工：主编是一个持久会话——跨段上下文自带自己此前产出', async () => {
  await withRoot(async (root) => {
    const calls = []
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'persist-editor',
      name: '持久主编',
      stages: [
        { id: 'S0', label: '初定', score: 'none', prompt: '只输出 JSON：{"brief":"ok"}' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', temperature: 0.5, prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '写手', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], temperature: 1.1, prompt: '写' }
      ]
    }
    const agentComplete = async ({ stageId, messages, tools, thinkingEffort, temperature }) => {
      calls.push({ stageId, messages: structuredClone(messages), tools: (tools || []).map((t) => t?.function?.name || t?.name), thinkingEffort, temperature })
      if (stageId === 'S0') return { content: JSON.stringify({ brief: '旧产出记号-ALPHA' }), toolCalls: [] }
      if (stageId === 'S4.8') return { content: JSON.stringify({ arc: '松到紧', voice: '克制', rubric: ['物证先出现', '动作替情绪', '结尾收住'], beats: [{ i: 1, treatment: '陈述', feel: '憋屈压在动作里', purpose: '立住人物并埋钩子', note: '写动作', context: '接前文' }] }), toolCalls: [] }
      return { content: '正文\n\n她坐下。', toolCalls: [] }
    }
    const out = await runWorkflow({ root, bookId: 'persist', input: { idea: '测试' }, llm: async () => '{}', agentComplete, craft, definition, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const s48Calls = calls.filter((c) => c.stageId === 'S4.8')
    assert.ok(s48Calls.length >= 1)
    const flat = JSON.stringify(s48Calls[0].messages)
    assert.match(flat, /旧产出记号-ALPHA/u, 'S4.8 的上下文里必须有主编自己在 S0 产出的旧定调（同一会话）')
    assert.ok(s48Calls[0].messages.some((m) => m.role === 'assistant' && String(m.content).includes('旧产出记号-ALPHA')), '旧产出应作为 assistant 历史消息存在')
    assert.equal(JSON.stringify(s48Calls[0].messages).includes('【前序全部产物】'), false, '不再把上游 JSON 当新提示词重灌')
    assert.equal(s48Calls[0].thinkingEffort, 'high')
    assert.equal(s48Calls[0].temperature, 0.5, 'OS-322：主编阶段温度透传到 agentComplete')
    assert.ok((s48Calls[0].tools || []).includes('read_context'), '主编有工具，但不必每次都用')
    const s5Calls = calls.filter((c) => c.stageId === 'S5')
    assert.equal(s5Calls[0].temperature, 1.1, 'OS-322：写手阶段温度透传到 agentComplete')
    assert.ok(s5Calls[0].tools.includes('read_context'))
    assert.ok(s5Calls[0].tools.includes('check_draft'))
    const wp = JSON.stringify(s5Calls[0].messages)
    assert.equal(wp.includes('旧产出记号-ALPHA'), false, '写手是独立 subagent 会话，不混入主编历史')
  })
})

test('OS-308 返工：写手 subagent 自己调工具取上下文、check_draft 自检改稿，并产出透明交付包', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'agent-tools',
      name: '写手工具链',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const trace = []
    const agentComplete = async ({ stageId, messages, tools }) => {
      if (stageId === 'S4.8') {
        const usedState = messages.some((m) => m.role === 'tool' && m.name === 'read_context')
        if (!usedState) {
          return { content: '', toolCalls: [{ id: 'e1', name: 'read_context', arguments: '{}' }] }
        }
        return { content: JSON.stringify({ arc: '先松后紧', voice: '第一人称克制', plan: { shape: '一口气收住：不铺垫，直接收在动作上', exit: '不再回头点围裙', beats: [{ i: 1, share: '约一成', mood: '压着', transition: '动作接', close: '收在擦围裙上；翻页', blank: '不写心理' }] }, rubric: ['物证先于情绪', '手上动作替台词', '末尾收在碗沿'], beats: [{ i: 1, treatment: '陈述', feel: '她把委屈落在擦围裙的动作上', purpose: '立住她的沉默', note: '只写手上动作', context: '给下一拍留钩子' }] }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        const toolMsgs = messages.filter((m) => m.role === 'tool')
        const names = toolMsgs.map((m) => m.name)
        if (!names.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'w1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'w2', name: 'read_context', arguments: '{"scope":"beats","from":1,"to":1}' },
            { id: 'w3', name: 'read_context', arguments: '{"scope":"facts"}' },
            { id: 'w4', name: 'read_context', arguments: '{"scope":"previous"}' }
          ] }
        }
        if (!names.includes('check_draft')) {
          return { content: '', toolCalls: [{ id: 'w5', name: 'check_draft', arguments: JSON.stringify({ text: '草稿一：她把碗放下。' }) }] }
        }
        return { content: '1、\n\n她把碗放下，手背在围裙上擦了一下。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({ root, bookId: 'agent-tools', input: { idea: '测试', literary: { brief: '克制' } }, llm: async () => '{}', agentComplete, craft, definition, writers, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const proc = out.record.process
    assert.ok(proc, 'process 审计要在')
    assert.equal(proc.agents.blueprint.editorPersistentSession, true)
    assert.equal(proc.agents.blueprint.editorToolCalls, 1, '主编真的调了 read_context')
    assert.equal(proc.agents.blueprint.writerSubagentSections, 1)
    assert.ok(proc.agents.blueprint.writerContextToolCalls >= 4, '写手调了主编单/拍表/事实/前文工具')
    assert.equal(proc.agents.blueprint.writerSelfChecks, 1, '写手调了 check_draft 自检')
    assert.equal(proc.agents.blueprint.writerSectionsRevisedAfterCheck, 1, '自检后改了稿（终稿≠被检草稿）')
    assert.deepEqual(proc.policy.writer.skills, ['prose-craft'])
    assert.ok(out.record.transparency, 'record 里要有透明交付摘要')
    assert.equal(out.record.transparency.file, '001-未命名.透明交付.md')
    assert.equal(out.record.transparency.writer.sections[0].checks, 1)
    assert.ok(out.record.transparency.writer.sections[0].stats.chars > 0)
    assert.equal(transparent.length, 1, '透明交付.md 必须与正文一起写出')
    assert.match(transparent[0].md, /透明交付/u)
    assert.match(transparent[0].md, /写手任务 第 1\/1 节/u)
    assert.match(transparent[0].md, /read_context/u)
    assert.match(transparent[0].md, /check_draft/u)
    assert.match(transparent[0].md, /各段字数/u)
    assert.match(transparent[0].md, /可读性 lint/u)
    // OS-316：透明包展示谋篇单（先谋后落：占比/情绪/转场/收束翻篇/留白＋退场）
    assert.match(transparent[0].md, /谋篇单（先谋后落：占比·情绪·转场·收束翻篇·留白）/u)
    assert.match(transparent[0].md, /一口气收住：不铺垫，直接收在动作上/u)
    assert.match(transparent[0].md, /不再回头点围裙/u)
    assert.match(transparent[0].md, /\| 1 \| 约一成 \| 压着 \| 动作接 \| 收在擦围裙上；翻页 \| 不写心理 \|/u)
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.match(s5.output.textPreview, /她把碗放下，手背在围裙上擦了一下/u)
  })
})

test('OS-308 返工：默认链按角色跑——主编 high 思考档＋文艺技能（持久会话），写手 subagent 工具链；跑完产审计', async () => {
  await withRoot(async (root) => {
    const calls = []
    const base = stubLlm({
      s5: () => '她把钥匙放在桌上，桌面留着杯印，天亮了。',
      patch: {
        'S3.5': { ...STAGE_JSON['S3.5'], planSteps: [{ when: '上周', what: '把钥匙留下', evidence: '钥匙' }] },
        S4: { ...STAGE_JSON.S4, beats: beatsOf().map((beat, index) => ({ ...beat, prop: ['钥匙', '桌面', '杯印'][index % 3] })) }
      }
    })
    const llm = async (prompt, stageId, maxTokens, options = {}) => {
      calls.push({ stageId, options })
      return base(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({
      root,
      bookId: 'os308-policy',
      input: { idea: '撤离' },
      llm,
      craft,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const editorCall = calls.find((c) => c.stageId === 'S4.8')
    assert.equal(editorCall.options.thinkingEffort, 'high', '主编段必须以 high 思考档调用')
    assert.equal(editorCall.options.role, 'editor')
    const writerCall = calls.find((c) => c.stageId === 'S5')
    assert.equal(writerCall.options.role, 'writer')
    assert.equal(writerCall.options.thinkingEffort, undefined, '写手不带主编思考档')
    const process = out.record.process
    assert.ok(process, '跑完必须产流程遵循度审计')
    assert.equal(process.policy.editor.stageId, 'S4.8')
    assert.equal(process.policy.editor.thinkingEffort, 'high')
    assert.equal(process.policy.editor.session, 'persistent')
    assert.equal(process.policy.writer.stageId, 'S5')
    assert.deepEqual(process.policy.writer.skills, ['prose-craft', 'character-craft', 'spatial-craft'])
    assert.equal(process.policy.writer.session, 'subagent')
    assert.ok(process.agents.blueprint.editorPersistentSession)
    assert.equal(process.agents.blueprint.writerSubagentSections, 18)
    assert.equal(process.policy.singleBrief, true)
    assert.equal(process.director.complete, true)
    assert.equal(process.director.fields.purpose, 1)
    assert.equal(process.director.fields.context, 1)
    assert.equal(process.writer.orderAnchored, 1)
    assert.equal(process.writer.planLanded, 1)
    assert.equal(process.ok, true, JSON.stringify(process.findings))
    assert.equal(process.diagnosis.owner, 'editor')
    assert.ok((out.record.events || []).some((e) => e.kind === 'audit' && /遵循蓝图/u.test(e.detail)))
  })
})

test('OS-308 返工：可读性 lint 抓「开篇先代词不交代人物」「碎段」「引号混用」，并给出可改的定位', () => {
  const bad = [
    '塑料袋还挂在他手指上，晃着刮过鞋帮，响。',
    '他坐进沙发，坐得很深。',
    '橘子剥开一半。',
    '“姐，就三万。”',
    '「嗯。」',
    '表弟把牛奶放下。',
    '母亲端鱼出来。'
  ].join('\n\n')
  const lint = readabilityLint(bad, { cast: ['表弟', '母亲', '表弟媳', '她'] })
  assert.equal(lint.ok, false)
  const codes = lint.warnings.map((w) => w.code)
  assert.ok(codes.includes('antecedent'), '「他」先于任何人名出现要报 antecedent')
  assert.ok(codes.includes('fragments'), '一句一段要报 fragments')
  assert.ok(codes.includes('quotes'), '引号混用要报 quotes')
  assert.match(lint.warnings.find((w) => w.code === 'antecedent').message, /表弟、母亲、表弟媳/u)

  const good = [
    '表弟拎着两箱牛奶进门，把箱子靠在鞋柜边，鞋尖正对着她那把椅子。他把橘子剥开一半，指甲掐在橘络上。',
    '母亲端着清蒸鱼出来，白气先进门。她说“都是一家人”，把盘沿往她面前推了半寸。',
    '她没抬头，只应了一声“嗯”，拿筷子把鱼刺挑到碗沿。'
  ].join('\n\n')
  const clean = readabilityLint(good, { cast: ['表弟', '母亲', '表弟媳', '她'] })
  assert.equal(clean.ok, true, JSON.stringify(clean.warnings))

  // 上一节已交代过人物的，本节承接时可以用「她」开头
  const prior = '母亲把酒杯放回桌上。'
  const continued = readabilityLint('她说得像在问明天带不带伞。', { cast: ['母亲'], priorText: prior })
  assert.equal(continued.ok, true)
})

/* ── OS-328：句式读数——无主语短句／非人主语＋动作动词／短句拼接，点名原句（只观察不判死）── */

test('OS-328 句式读数：三类句式硬伤点名原句；正常叙述不被误报', () => {
  const bad = [
    '蹲下，摘，抖掉根上的土，码进篮子；再蹲下。',
    '脚步踩得实。声音劈着出去，撞在对面石壁上。',
    '这一眼落得实。',
    '往前半步。',
    '看了一会儿，摇了摇头。',
    '签筒递到阮细面前。',
    '第二剑带风。',
    '第三剑出。',
    '这一剑出得慢。',
    '石阶上先笑出一声，后面跟上来的就成了一片。'
  ].join('\n\n')
  const probe = sentenceProbe(bad)
  assert.ok(probe.counts.subjectless >= 3, JSON.stringify(probe.counts))
  assert.ok(probe.counts.abstractAgent >= 2, JSON.stringify(probe.counts))
  assert.ok(probe.counts.chopChain >= 1, JSON.stringify(probe.counts))
  assert.ok(probe.subjectless.some((row) => /往前半步/u.test(row.text)))
  assert.ok(probe.abstractAgent.some((row) => /这一眼落得实/u.test(row.text) && row.subject === '这一眼'))
  assert.ok(probe.chopChain.some((row) => /蹲下，摘/u.test(row.text)))
  assert.ok(probe.abstractAgent.some((row) => /签筒递到/u.test(row.text) && row.subject === '签筒' && row.object === true), 'OS-337：器物替人做事（签筒递到）要点名')
  assert.ok(probe.abstractAgent.some((row) => /石阶上先笑出/u.test(row.text) && row.subject === '石阶上' && row.locative === true), 'OS-341：处所顶主语（石阶上先笑出一声）要点名')
  assert.ok(probe.chopChain.some((row) => row.crossPara === true && /第二剑带风/u.test(row.text)), 'OS-337：跨段短句口令（连续三段≤8字）要点名')
  // OS-340：笑声落下是自然说法不误报；笑声涌上来仍要点名；角色称谓（首席/执事）可作代词先行
  const benign = sentenceProbe('笑声落下去，散成一片说话声。')
  assert.equal(benign.counts.abstractAgent, 0, 'OS-340：笑声落下去不误报')
  assert.ok(sentenceProbe('笑声跟着涌上来。').counts.abstractAgent >= 1, '笑声涌上来要报')
  const roleLint = readabilityLint('首席站在台上。他把剑举起来。', { cast: [] })
  assert.equal(roleLint.warnings.some((w) => w.code === 'antecedent'), false, 'OS-340：首席/执事这类称谓先出现即算交代')
  // OS-337：主编单原句搬用读数（只看不改）
  const copy = noteCopyProbe('她伸手把那张纸抽出来：纸角早被摩得发毛。', ['从签筒写起：她伸手把那张纸抽出来，纸角早被摩得发毛'])
  assert.ok(copy.count >= 1 && /她伸手把那张纸抽出来/u.test(copy.hits[0].text), JSON.stringify(copy))

  const lint = readabilityLint(bad, { cast: ['她'] })
  const codes = lint.warnings.map((w) => w.code)
  assert.ok(codes.includes('subjectless'), '无主语短句要单独报 code=subjectless')
  assert.ok(codes.includes('abstractAgent'), '非人主语＋动作动词要单独报 code=abstractAgent')
  assert.ok(codes.includes('chopChain'), '短句拼接要单独报 code=chopChain')
  const subjectless = lint.warnings.find((w) => w.code === 'subjectless')
  assert.match(subjectless.message, /「往前半步。」/u, '消息里必须点名原句')
  assert.match(lint.warnings.find((w) => w.code === 'abstractAgent').message, /这一眼＋落得/u)
  // 读数不是硬闸：没有 pass/fail 字段，不改正文
  assert.ok(!('pass' in probe) && !('ok' in probe))
  assert.equal(lint.sentence.counts.abstractAgent, probe.counts.abstractAgent)

  // 正常叙述（有主语、完整句、引号统一）不应被句式读数误报
  const good = [
    '表弟拎着两箱牛奶进门，把箱子靠在鞋柜边，鞋尖正对着她那把椅子。他把橘子剥开一半，指甲掐在橘络上。',
    '母亲端着清蒸鱼出来，白气先进门。她说“都是一家人”，把盘沿往她面前推了半寸。',
    '她没抬头，只应了一声“嗯”，拿筷子把鱼刺挑到碗沿。'
  ].join('\n\n')
  const clean = readabilityLint(good, { cast: ['表弟', '母亲', '她'] })
  assert.equal(clean.ok, true, JSON.stringify(clean.warnings))
  assert.equal(clean.sentence.counts.subjectless + clean.sentence.counts.abstractAgent + clean.sentence.counts.chopChain, 0)
})

test('OS-328 句式点名进 check_draft 与改稿回执：点名原句、只作观察，不拦交稿', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os328-sentence',
      name: '句式点名',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', prompt: '只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], revise: true, prompt: '写' }
      ]
    }
    const draft = '1、\n\n指甲抵进掌心。声音劈着出去，撞在对面石壁上。\n\n脚步踩得实。往前半步。说得慢。'
    const checks = []
    let reviseUser = ''
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '紧', voice: '冷', rubric: ['一', '二', '三'], motifs: [],
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写动作', context: '接' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        const hasRevise = messages.some((m) => m.role === 'user' && String(m.content).includes('改稿轮'))
        if (hasRevise) {
          reviseUser = messages.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
          return { content: draft, toolCalls: [] }
        }
        const tool = messages.filter((m) => m.role === 'tool' && m.name === 'check_draft').pop()
        if (!tool) {
          return {
            content: '',
            toolCalls: [
              { id: 'a1', name: 'read_context', arguments: '{"scope":"order"}' },
              { id: 'a2', name: 'check_draft', arguments: JSON.stringify({ text: draft }) }
            ]
          }
        }
        checks.push(String(tool.content))
        return { content: draft, toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async () => ({ ref: '001-未命名.透明交付.md' })
    }
    const out = await runWorkflow({
      root, bookId: 'os328-sentence', input: { idea: '断剑', persona: 'nobody' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 10, wordsMax: 100 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.ok(checks.length >= 1, '写手调了 check_draft')
    assert.match(checks[0], /"abstractAgent"/u)
    assert.match(checks[0], /指甲抵进掌心/u, 'check_draft 的句式读数要点名原句')
    assert.match(reviseUser, /句式点名（看可读性 lint 点到的原句）/u)
    assert.match(reviseUser, /指甲抵进掌心/u, '改稿回执要点名原句')
    assert.match(reviseUser, /只作观察，不是必须凑的指标/u)
    const s5 = out.record.stages.find((stage) => stage.id === 'S5')
    assert.equal(s5.attempts, 1, '句式读数再差也不打回重跑')
    assert.equal(s5.status, 'passed')
    const sectionLint = out.record.transparency.writer.sections[0].lint || out.record.transparency.writer.sections[0].review?.lint || {}
    assert.match(JSON.stringify(sectionLint), /abstractAgent/u)
  })
})

/* ── OS-309 AQL：艺术质量环（选择→生成→评判→迭代）＋收敛守卫 ─────────────── */

test('OS-309 质感探针：干稿（无对话/单一感官/套词/直陈心理）与有温度稿的读数能分开；rubric 覆盖可测', () => {
  const dry = [
    '他走进屋子，感到一阵压抑。',
    '空气中弥漫着一种说不清的味道，仿佛时间静止了。',
    '她心里一松，意识到一切都已经结束了。',
    '他坐下，看着窗外那棵光秃秃的树，手指在桌面上轻轻敲了两下。',
    '她点了点头，把杯子往他那边推了推，杯底在桌面上划出一声轻响。',
    '两人都没有说话，过了一会儿，他站起来，走到门口，又回头看了一眼。'
  ].join('\n\n')
  const dryRead = textureProbes(dry)
  assert.equal(dryRead.dialogueCharRatio, 0, '干稿没有引号对白')
  assert.ok(dryRead.slop.total >= 2, '套词命中：' + JSON.stringify(dryRead.slop.hits))
  assert.ok(dryRead.telling.total >= 2, '直陈心理命中：' + JSON.stringify(dryRead.telling.hits))
  assert.ok(dryRead.observations.some((line) => /对白几乎缺席/u.test(line)))
  assert.ok(dryRead.observations.some((line) => /套词/u.test(line)))

  const warm = [
    '表弟把两箱牛奶靠在鞋柜边，箱角在墙上蹭出一道白印。他说：“姐，就三万，两个月准还。”',
    '母亲端着清蒸鱼出来，白气先扑上她的眼镜。她拿筷子把鱼腹最嫩的那块拨到女儿碗边，嘴上还在数落：“你当姐的，拉他一把。”',
    '她把红壳账本翻开，指尖在第三页的借条上停了一下。她没抬头，只应了一声：“嗯。”'
  ].join('\n\n')
  const warmRead = textureProbes(warm)
  assert.ok(warmRead.dialogueCharRatio > 0.15, '有对白：' + warmRead.dialogueCharRatio)
  assert.ok(Object.keys(warmRead.sensory.channels).length >= 2, '至少两路感官：' + JSON.stringify(warmRead.sensory.channels))
  assert.equal(warmRead.slop.total, 0)
  assert.equal(warmRead.telling.total, 0)

  const rubric = rubricCheck(warm, ['借条与账本反复出现', '母亲劝和时手上有动作', '每句对白都带称呼或动作'])
  assert.equal(rubric.total, 3)
  assert.ok(rubric.items[0].matched.includes('账本') && rubric.items[0].matched.includes('借条'), '关键词读数应命中账本/借条：' + JSON.stringify(rubric.items[0]))
  assert.ok(rubric.items[0].coverage > 0)
  assert.equal(typeof rubric.items[2].coverage, 'number', '每条 rubric 都有粗覆盖读数（只作参考）')

  // 文风包的声音样例可被解析（不是空段落）
  const exemplars = exemplarSectionOf('## 声音样例（仿写）\n\n1. 她把碗放下。\n   - 好在哪：动作具体\n\n## 下一节\n不取')
  assert.match(exemplars, /她把碗放下/u)
  assert.equal(exemplars.includes('下一节'), false)
  assert.equal(exemplarSectionOf('没有样例的正文'), '')
})

test('OS-309 收敛守卫：重复工具调用走缓存；连续空转/空回复会中止并给出原因（不烧轮次）', async () => {
  let runs = 0
  const tool = { name: 'echo', description: 'echo', parameters: { type: 'object', properties: {} }, run: async () => { runs += 1; return { ok: true } } }
  let turn = 0
  const okSession = await runAgentSession({
    stageId: 'T', system: '', history: [], user: 'go', tools: [tool], maxTurns: 6,
    complete: async () => {
      turn += 1
      if (turn === 1) return { content: '', toolCalls: [{ id: '1', name: 'echo', arguments: '{"a":1}' }, { id: '2', name: 'echo', arguments: '{"a":1}' }] }
      return { content: 'done', toolCalls: [] }
    }
  })
  assert.equal(okSession.ok, true)
  assert.equal(runs, 1, '同名同参数的第二次调用用缓存，不再真的执行')
  assert.equal(okSession.repeatedToolCalls, 1)

  let spin = 0
  const stalled = await runAgentSession({
    stageId: 'T', system: '', history: [], user: 'go', tools: [tool], maxTurns: 10,
    complete: async () => { spin += 1; return { content: '', toolCalls: [{ id: 'x' + spin, name: 'echo', arguments: '{}' }] } }
  })
  assert.equal(stalled.ok, false)
  assert.match(stalled.note, /重复相同工具调用/u)
  assert.ok(spin <= 4, '连续空转两轮就中止，不烧满 10 轮：' + spin)

  let empty = 0
  const blank = await runAgentSession({
    stageId: 'T', system: '', history: [], user: 'go', tools: [], maxTurns: 8,
    complete: async () => { empty += 1; return { content: '', toolCalls: [] } }
  })
  assert.equal(blank.ok, false)
  assert.match(blank.note, /空内容/u)
  assert.equal(empty, 2, '连续两轮空回复就中止')
})

test('OS-309 AQL：默认写手走 draft→运行时回执→revise 同会话改稿；透明包记 feel/rubric/改稿前后', async () => {
  await withRoot(async (root) => {
    const base48 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S4.8')
    const base5 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S5')
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'aql-revise',
      name: 'AQL 改稿轮',
      stages: [base48, { ...base5, sections: 1 }]
    }
    const s5Messages = []
    let s5Calls = 0
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '先压后松',
            voice: '第一人称克制',
            rubric: ['账本每翻一页有人脸色变', '每次劝和都配一个手上动作', '结尾把借条收回抽屉'],
            motifs: [{ item: '红壳账本', turn: '先压在茶几上，最后并排压住收据' }],
            beats: [{ i: 1, treatment: '陈述', feel: '被当众催着借钱的憋屈', purpose: '立住她的克制', note: '写手上的账本', context: '接家宴开场' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        s5Calls += 1
        s5Messages.push(structuredClone(messages))
        const hasRevise = messages.some((m) => m.role === 'user' && String(m.content).includes('改稿轮'))
        if (hasRevise) return { content: '1、\n\n她把碗沿擦了又擦，擦到第三遍才停手：“姐，就三万。”', toolCalls: [] }
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'c1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'c2', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把碗放下。' }) }
          ] }
        }
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'aql-revise', input: { idea: '家宴对账', style: 'style-wangbuliao-baiyue' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(s5Calls, 3, 'S5 共 3 次模型调用：取上下文 1 次＋交草稿 2 次（草稿＋改稿）')
    const reviseCall = s5Messages[2]
    const reviseUser = reviseCall.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
    assert.match(reviseUser, /【改稿轮（第 1\/1 轮）/u)
    assert.match(reviseUser, /被当众催着借钱的憋屈/u, '改稿回执要带主编 feel')
    assert.match(reviseUser, /账本每翻一页有人脸色变/u, '改稿回执要带本文 rubric')
    assert.match(reviseUser, /只作观察，不是必须凑的指标/u, '读数不得被说成硬指标')
    // OS-314：去 AI 味自检显式进改稿回执；写手会话默认带 prose-craft 技能全文
    assert.match(reviseUser, /去 AI 味自检/u)
    assert.match(reviseUser, /套词\/套喻 \d+ 处、直陈心理 \d+ 处、句长σ/u)
    // OS-315：改稿轮要求等量改写（不是扩写）＋重复读数进回执，改稿后不许越改越长
    assert.match(reviseUser, /这是等量改写，不是扩写/u)
    assert.match(reviseUser, /改后汉字数只能与草稿持平或更少/u)
    // OS-320e 合法改写：去掉「必须处理」强制字眼，保留同一份重复读数（供参考），并额外断言无强制措辞。
    assert.match(reviseUser, /重复读数（供参考/u)
    assert.match(reviseUser, /跨节重复 \d+ 处；节内复读 \d+ 处/u)
    assert.equal(/必须处理/u.test(reviseUser), false, '改稿回执不再逼写手「必须处理」重复')
    assert.ok(reviseCall.some((m) => m.role === 'tool' && m.name === 'check_draft' && String(m.content).includes('repeat')), 'check_draft 结果要带 repeat 重复探针')
    const s5System = s5Messages[0].filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n')
    assert.match(s5System, /【写手技能·prose-craft】/u)
    assert.match(s5System, /【写手技能·prose-craft】/u)
    assert.ok(reviseCall.some((m) => m.role === 'assistant' && String(m.content).includes('她把碗放下')), '改稿轮沿用同一会话：草稿作为 assistant 历史在场')
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    const section = out.record.transparency.writer.sections[0]
    assert.equal(section.revise.enabled, true)
    assert.equal(section.revise.completed, 1)
    assert.equal(section.revise.revised, true)
    assert.equal(section.revise.effort, 'high', '改稿轮用 high 思考档（draft 阶段不耗思考）')
    assert.equal(section.review.rubric.total, 3)
    assert.ok(section.review.texture, '草稿质感读数要进透明包')
    assert.equal(out.record.process.agents.blueprint.writerReviseRounds, 1)
    assert.equal(out.record.process.agents.blueprint.writerSectionsRevisedInRevise, 1)
    const art = out.record.process.art
    assert.equal(art.judgment, 'diagnostic')
    assert.equal(art.feelCoverage, 1)
    assert.equal(art.rubric.items.length, 3)
    assert.equal(art.motifs[0].item, '红壳账本')
    assert.equal(art.revision.sectionsRevised, 1)
    assert.ok(art.texture, '终稿质感读数要进 process.art')
    assert.match(transparent[0].md, /feel（情绪落点）/u)
    assert.match(transparent[0].md, /本文专属好看标准（rubric）/u)
    assert.match(transparent[0].md, /改稿轮（OS-309）：启用 1 轮/u)
    assert.match(transparent[0].md, /草稿质感读数（只作观察，不是硬门槛）/u)
    assert.match(s5.output.textPreview, /擦到第三遍/u, '终稿应是改稿轮之后的文本')
  })
})

test('OS-309 收敛：阈值低于目标也不会反复打回重做；改稿轮只有一轮、不因读数反复重写', async () => {
  await withRoot(async (root) => {
    const counts = {}
    const base48 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S4.8')
    const base5 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S5')
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'aql-converge',
      name: '收敛守卫',
      stages: [base48, { ...base5, sections: 2 }]
    }
    let reviseSeen = 0
    const agentComplete = async ({ stageId, messages }) => {
      counts[stageId] = (counts[stageId] || 0) + 1
      if (stageId === 'S4.8') {
        const idx = counts[stageId]
        const beat = { i: idx, treatment: '陈述', feel: '憋屈', purpose: '推进', note: '写动作', context: '承接' }
        return { content: JSON.stringify({ arc: '紧', voice: '克制', rubric: ['a物证', 'b动作', 'c收尾'], motifs: [{ item: '账本', turn: '从压桌到摊开' }], beats: [beat] }), toolCalls: [] }
      }
      // 两节写手：每节的草稿/改稿都故意带 lint 硬伤（碎段/代词），验证「读数再差也不反复打回」
      const hasRevise = messages.some((m) => m.role === 'user' && String(m.content).includes('改稿轮'))
      if (hasRevise) reviseSeen += 1
      const part = messages.some((m) => String(m.content || '').includes('第 2/2 节')) ? 2 : 1
      if (hasRevise) return { content: `${part}、\n\n他把碗放下。\n\n他走了。`, toolCalls: [] }
      const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
      if (!toolsUsed.includes('read_context')) {
        return { content: '', toolCalls: [
          { id: 't' + part + counts[stageId], name: 'read_context', arguments: '{"scope":"order"}' },
          { id: 'c' + part + counts[stageId], name: 'check_draft', arguments: JSON.stringify({ text: '他把碗放下。' }) }
        ] }
      }
      return { content: `${part}、\n\n他把碗放下。\n\n他走了。`, toolCalls: [] }
    }
    const out = await runWorkflow({
      // OS-320c：这条用例验的是 AQL 收敛，不验人格工具；给它缺包身份，避免强制人格工具改变调用计数。
      root, bookId: 'aql-converge', input: { idea: '测试', persona: 'nobody' },
      llm: async () => '{}', agentComplete, craft, definition,
      thresholds: { maxRounds: 3, maxAttempts: 3, craftTarget: 100, formTarget: 100, wordsMin: 5000, wordsMax: 8000 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    // 生产 S4.8 分 4 发排拍 = 4 次（每发一次，不因低于目标重跑）；
    // S5 = 2 节 ×（取上下文＋草稿＋改稿）= 6 次
    assert.equal(counts['S4.8'], 4, '主编段分 4 发各一次，不因 form/craft 低于目标重跑：' + JSON.stringify(counts))
    assert.equal(counts.S5, 6, '两节各 3 次（工具＋草稿＋改稿），没有第四轮回写：' + JSON.stringify(counts))
    assert.equal(reviseSeen, 2, '每节恰好一轮改稿')
    const s5 = out.record.stages.find((stage) => stage.id === 'S5')
    assert.equal(s5.attempts, 1, '已通过段不重跑（attempts 只记首次）')
    assert.deepEqual(out.record.summary.failedStages, [], '阈值已退场；读数再差也不触发重写')
    assert.equal(s5.status, 'passed')
  })
})

test('OS-309 收敛：默认链在阈值虚高（craftTarget/formTarget=100）时每个阶段也只跑一遍', async () => {
  await withRoot(async (root) => {
    const counts = {}
    const inner = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      counts[stageId] = (counts[stageId] || 0) + 1
      return inner(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({
      root, bookId: 'os309-no-bounce', input: { idea: '撤离' }, llm, craft,
      thresholds: { maxRounds: 3, maxAttempts: 3, craftTarget: 100, formTarget: 100 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(counts.S5, 18, 'S5 十八节各一次，不因死线/分数低重写：' + JSON.stringify(counts))
    assert.equal(counts['S4.8'], 4, 'S4.8 分 4 发各一次')
    assert.equal(counts.S0, 1)
    assert.equal(counts.S6, 1)
    assert.deepEqual(out.record.summary.failedStages, [], '阈值已退场，所有段照常产出')
    for (const stage of out.record.stages) assert.equal(stage.attempts, 1, stage.id + ' 不自动打回重做')
  })
})

/* ── OS-310 AQL Phase 2：主编读稿回批＋技能路由 ─────────────────────────── */

test('OS-310 主编读稿回批：写手交稿后主编读整节出至多 N 条定点批注，写手同会话只按批注定点改一次', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'aql-review',
      name: 'AQL 主编读稿回批',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', skills: ['story-craft'], prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], review: { annotations: 2, effort: 'high' }, prompt: '写' }
      ]
    }
    const reviewCalls = []
    const fixCalls = []
    const counts = { s5: 0, review: 0, fix: 0 }
    const agentComplete = async ({ stageId, messages, thinkingEffort }) => {
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '先压后松', voice: '第一人称克制',
            rubric: ['账本每翻一页有人脸色变', '每次劝和都配一个手上动作', '结尾把借条收回抽屉'],
            motifs: [{ item: '红壳账本', turn: '先压在茶几上，最后并排压住收据' }],
            beats: [{ i: 1, treatment: '陈述', feel: '被当众催着借钱的憋屈', purpose: '立住她的克制', note: '写手上的账本', context: '接家宴开场' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        counts.s5 += 1
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'r1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'r2', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把碗放下。' }) }
          ] }
        }
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      if (stageId === 'S5.review') {
        counts.review += 1
        reviewCalls.push({ messages: structuredClone(messages), thinkingEffort })
        return { content: JSON.stringify({ notes: [{ where: '她把碗放下', issue: '太像交代，没有声音', fix: '加一个擦碗沿的动作' }] }), toolCalls: [] }
      }
      if (stageId === 'S5.fix') {
        counts.fix += 1
        fixCalls.push({ messages: structuredClone(messages), thinkingEffort })
        return { content: '1、\n\n她把碗落下，指腹在碗沿蹭了一圈。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'aql-review', input: { idea: '家宴对账', style: 'style-wangbuliao-baiyue' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(counts.s5, 2, '写手草稿：取上下文＋交稿 2 次')
    assert.equal(counts.review, 1, '主编读稿回批恰好 1 次')
    assert.equal(counts.fix, 1, '有批注才定点修改，且只改一次')
    const reviewBrief = reviewCalls[0].messages.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
    assert.match(reviewBrief, /【主编读稿回批 · 第 1\/1 节】/u)
    assert.match(reviewBrief, /只挑\*\*最影响阅读体验的至多 2 处\*\*/u)
    assert.match(reviewBrief, /被当众催着借钱的憋屈/u, '回批要带主编 feel')
    assert.match(reviewBrief, /账本每翻一页有人脸色变/u, '回批要带本文 rubric')
    assert.match(reviewBrief, /她把碗放下/u, '回批要读完整节终稿')
    assert.equal(reviewCalls[0].thinkingEffort, 'high', '读稿回批用 high 思考档')
    const fixBrief = fixCalls[0].messages.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
    assert.match(fixBrief, /【主编读稿回批 · 第 1\/1 节（定点修改，只改下面这几处）】/u)
    assert.match(fixBrief, /位置：她把碗放下/u)
    assert.match(fixBrief, /改法：加一个擦碗沿的动作/u)
    assert.match(fixBrief, /不动事实（金额、谁垫谁欠、凭证、时序、结局）、不加情节、不换人称/u)
    assert.ok(fixCalls[0].messages.some((m) => m.role === 'assistant' && String(m.content).includes('她把碗放下')), '定点修改沿用写手同一会话历史')
    const section = out.record.transparency.writer.sections[0]
    assert.equal(out.record.transparency.version, 3)
    assert.equal(section.editorReview.enabled, true)
    assert.equal(section.editorReview.notes.length, 1)
    assert.equal(section.editorReview.applied, true)
    assert.equal(section.editorReview.notes[0].where, '她把碗放下')
    const proc = out.record.process
    assert.equal(proc.agents.blueprint.writerEditorReviewSections, 1)
    assert.equal(proc.agents.blueprint.writerEditorReviewNotes, 1)
    assert.equal(proc.agents.blueprint.writerEditorReviewFixes, 1)
    assert.deepEqual(proc.policy.writer.review, { annotations: 2, effort: 'high' })
    assert.equal(proc.art.editorReview.enabled, true)
    assert.equal(proc.art.editorReview.notes, 1)
    assert.equal(proc.art.editorReview.sectionsFixed, 1)
    assert.match(transparent[0].md, /主编读稿回批（OS-310）：至多 2 条 · 实际 1 条 · \*\*已按批注定点修改\*\*/u)
    assert.match(transparent[0].md, /位置：她把碗放下｜问题：太像交代，没有声音｜改法：加一个擦碗沿的动作/u)
    // OS-311：透明包要能看到实际工作方式（截 1600 字时被切掉）；字数指令按汉字计；S4.8/回批带凭证复述与转折触发规则
    assert.match(transparent[0].md, /把这一节写成一小段能读下去的正文/u, '委派不含字数指令，只有正向的量提示')
    assert.match(transparent[0].md, /改稿轮之后主编会读稿回批至多 3 条定点意见/u)
    assert.match(transparent[0].md, /一节之内不要再分小标题或二级编号/u)
    assert.match(reviewBrief, /优先看六类硬伤/u)
    assert.match(reviewBrief, /机器写的/u)
    assert.match(reviewBrief, /对称连接与排比/u)
    assert.match(reviewBrief, /同一张凭证\/旧账第二次出场又重抄/u)
    assert.match(reviewBrief, /牛奶箱前在门口/u)
    // OS-315：回批补拍表事实、前文摘录、自动重复读数与第 ⑥ 类硬伤（重复/复读）
    assert.match(reviewBrief, /本区间拍表事实（账目、债主、物证、时序以它为准/u)
    assert.match(reviewBrief, /读过的前文：\n（这是第 1 节，无前文）/u)
    assert.match(reviewBrief, /自动重复读数：/u)
    assert.match(reviewBrief, /⑥ 重复（复读）/u)
    const s48Prompt = DEFAULT_WORKFLOW.stages.find((item) => item.id === 'S4.8').prompt
    assert.match(s48Prompt, /同一张凭证（借条／收据／账本）第二次出场只写人物反应与物证位置/u)
    assert.match(s48Prompt, /改口前先给一拍可见触发/u)
    assert.match(s48Prompt, /每拍的位置与移动接得上/u)
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.match(s5.output.textPreview, /指腹在碗沿蹭了一圈/u, '终稿应是定点修改后的文本')
    assert.ok((out.record.events || []).some((e) => e.kind === 'audit' && /主编回批 1 条\/改 1 节/u.test(e.detail)))
  })
})

test('OS-310 主编读稿回批：无批注时不触发定点修改（不为了改而改）', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'aql-review-empty',
      name: 'AQL 回批无意见',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], review: true, prompt: '写' }
      ]
    }
    let fixCalls = 0
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S4.8') return { content: JSON.stringify({ arc: '松到紧', voice: '克制', rubric: ['一'], beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写动作', context: '接开场' }] }), toolCalls: [] }
      if (stageId === 'S5') {
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) return { content: '', toolCalls: [{ id: 'e1', name: 'read_context', arguments: '{"scope":"order"}' }] }
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      if (stageId === 'S5.review') return { content: JSON.stringify({ notes: [] }), toolCalls: [] }
      if (stageId === 'S5.fix') { fixCalls += 1; return { content: '1、\n\n不该被调用。', toolCalls: [] } }
      return { content: '{}', toolCalls: [] }
    }
    const out = await runWorkflow({
      root, bookId: 'aql-review-empty', input: { idea: '测试' },
      llm: async () => '{}', agentComplete, craft, definition,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 50, wordsMax: 200 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(fixCalls, 0, '无批注不得触发定点修改')
    const section = out.record.transparency.writer.sections[0]
    assert.equal(section.editorReview.enabled, true)
    assert.equal(section.editorReview.notes.length, 0)
    assert.equal(section.editorReview.applied, false)
    assert.equal(section.editorReview.annotations, 3, 'review:true 默认至多 3 条')
    assert.match(out.record.stages.find((s) => s.id === 'S5').output.textPreview, /她把碗放下/u)
  })
})

test('OS-310 主编回批容错解析：JSON 值里夹原始换行、末尾被截断也能救回完整批注，空 notes 不误报', () => {
  const withNewline = '{"notes":[{"where":"拍2「她应了一声」","issue":"太像交代，\n没有声音","fix":"加一个擦碗沿的动作"}]}'
  const parsed = parseReviewNotes(withNewline, 3)
  assert.equal(parsed.length, 1, '原始换行导致严格 JSON 失败时仍要解析出批注')
  assert.equal(parsed[0].where, '拍2「她应了一声」')
  assert.equal(parsed[0].issue, '太像交代， 没有声音')
  assert.equal(parsed[0].fix, '加一个擦碗沿的动作')

  const truncated = '{"notes":[{"where":"拍3「五千、五万」","issue":"五千没交代","fix":"删掉五千"},{"where":"拍4","issue":"后面这条被截' 
  const saved = parseReviewNotes(truncated, 3)
  assert.equal(saved.length, 1, '截断 JSON 救回前面完整的一条')
  assert.match(saved[0].issue, /五千没交代/u)

  assert.deepEqual(parseReviewNotes('{"notes":[]}', 3), [], '明确空批注就是空，不误报')
  assert.deepEqual(parseReviewNotes('完全不是 JSON', 3), [])
  assert.equal(parseReviewNotes(withNewline, 0).length, 0, 'limit=0 不解析')
})

test('OS-310 节失败告警：AbortError（DOMException code 20）说明为模型调用超时/被中止，不再只打印「20」', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'abort-warn',
      name: '中止告警文案',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', skills: ['story-craft'], prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    let draftCalls = 0
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '先压后松', voice: '第一人称克制', rubric: ['a物证', 'b动作', 'c收尾'],
            motifs: [{ item: '账本', turn: '压桌到摊开' }],
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '推进', note: '写动作', context: '承接' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        draftCalls += 1
        if (draftCalls === 1) throw new DOMException('This operation was aborted', 'AbortError')
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'a1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'a2', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把碗放下。' }) }
          ] }
        }
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }) }
    const out = await runWorkflow({
      root, bookId: 'abort-warn', input: { idea: '家宴对账' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const warn = (out.record.events || []).find((e) => e.kind === 'warn' && /次失败/u.test(e.detail))
    assert.ok(warn, '首次中止要留下失败告警')
    assert.match(warn.detail, /模型调用超时\/被中止（AbortError）/u)
    assert.ok(!/：20$/u.test(warn.detail), '不许只打印裸数字错误码 20')
    assert.equal(draftCalls, 3, '第一次中止后按 ADR 0004 缩目标重试成功（工具 1 次＋交稿 1 次）')
  })
})

test('OS-312 体裁 rubric 库：命中同体裁时给主编单参考（不照抄），未命中不硬塞，并记进 process.art', async () => {
  const runOnce = async (idea) => withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'genre-rubric',
      name: '体裁 rubric 库参考',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', skills: ['story-craft'], prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const editorSeen = []
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S4.8') {
        editorSeen.push(messages.map((m) => String(m.content || '')).join('\n'))
        return {
          content: JSON.stringify({
            arc: '先压后松', voice: '第一人称克制', rubric: ['a物证', 'b动作', 'c收尾'],
            motifs: [{ item: '账本', turn: '压桌到摊开' }],
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '推进', note: '写动作', context: '承接' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'a1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'a2', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把碗放下。' }) }
          ] }
        }
        return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }) }
    const out = await runWorkflow({
      root, bookId: 'genre-rubric', input: { idea },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    return { out, editorText: editorSeen.join('\n') }
  })

  const hit = await runOnce('家宴上表弟又来借钱，她翻出三年前的旧账当众对账')
  assert.equal(hit.out.record.status, 'done')
  assert.match(hit.editorText, /同体裁 rubric 库参考 · 家庭伦理·强对白/u)
  assert.match(hit.editorText, /不照抄/u)
  assert.equal(hit.out.record.process.art.rubricLibrary?.id, 'jia-yan', '命中的体裁库条目要记进 process.art')

  const miss = await runOnce('一个完全无关的星际探险故事')
  assert.equal(miss.out.record.status, 'done')
  assert.equal(miss.editorText.includes('同体裁 rubric 库参考'), false, '未命中不硬塞参考')
  assert.equal(miss.out.record.process.art.rubricLibrary, null)
})

test('OS-311 写手节内自造二级小节号（「5、」「6、」独立成行）→ 落盘前剥掉，一节只留统一编号', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'sec-num',
      name: '节内二级小节号剥除',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', skills: ['story-craft'], prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'form', role: 'writer', order: 'S4.8.rhythm', sections: 2, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const s5 = (prompt) => {
      if (/第 1\/2 节/u.test(String(prompt))) return '1、\n\n她把碗放下。\n\n3、5万元不是编号，要留着。'
      return '2、\n\n门开了。\n\n5、\n\n他把纸推过来。\n\n6、\n\n她没有接。\n\n7、她没有抬头。'
    }
    const written = []
    const writers = { hashes: {}, writeChapter: async (body) => { written.push(String(body)); return { ref: '001-未命名.md', hash: 'h' } } }
    const out = await runWorkflow({
      root, bookId: 'sec-num', input: { idea: '撤离' },
      llm: stubLlm({ s5 }), craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const body = written.join('\n\n')
    assert.equal((body.match(/^\d+、\s*$/gmu) || []).length, 2, '只保留「1、」「2、」两个小节号')
    assert.match(body, /^1、\n\n她把碗放下。/u)
    assert.match(body, /^2、\n\n门开了。/mu)
    assert.equal(body.includes('\n5、'), false, '节内自造的「5、」要被剥掉')
    assert.equal(body.includes('\n6、'), false, '节内自造的「6、」要被剥掉')
    assert.match(body, /他把纸推过来。/u, '编号行后的正文要留下')
    assert.match(body, /她没有接。/u)
    assert.match(body, /她没有抬头。/u, '同行「7、」前缀剥掉、正文留下')
    assert.match(body, /3、5万元不是编号，要留着。/u, '「3、5万」这类数字顿号不是小节号，不误伤')
    const s5Stage = out.record.stages.find((s) => s.id === 'S5')
    assert.equal((s5Stage.score?.notes || []).some((note) => /小节数/u.test(note)), false, '小节数不再超目标')
  })
})

/* ── OS-315：事实一致性修补（S4.8 全篇校对 / 回批见前文与拍表 / 改稿等量改写） ── */

test('OS-315／OS-330 主编单全篇一致性校对：分 4 发合并后修拍间矛盾（一次性会话）；校对失败保留原主编单', async () => {
  // OS-320c：本例验的是拍间矛盾校对桩，桩本身不调人格工具；给它缺包身份，避免强制人格工具让四发变五发。
  const build = (checkReply) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os315-consistency',
      name: '全篇一致性校对',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', split: 4, prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const checkCalls = []
    const checkModels = []
    const agentComplete = async ({ stageId, messages, model }) => {
      if (stageId === 'S4.8') {
        const current = [...messages].reverse().find((m) => m.role === 'user')
        const range = String(current?.content || '').match(/只给第 (\d+)–(\d+) 拍/u)
        const from = range ? Number(range[1]) : 1
        const to = range ? Number(range[2]) : 12
        const beats = []
        for (let i = from; i <= to; i += 1) {
          beats.push({
            i,
            treatment: '陈述',
            feel: '拍 ' + i + ' 的憋屈',
            purpose: '推进旧账',
            note: i === 3 ? '程母把银行卡递过来，住院费就刷在那张卡上' : (i === 5 ? '住院费是你垫的。卡还你。' : '拍 ' + i + ' 写具体动作'),
            context: i === 3 ? '程家替她垫了三万，条件是她离开程砚' : '承接前拍'
          })
        }
        return { content: JSON.stringify({ arc: '松到紧', voice: '克制', plan: { shape: '松到紧，停在推卡的动作上', exit: '银行卡推回桌面后不再点名', beats: [{ i: 12, share: '约一成', mood: '收住', transition: '动作接', close: '停在银行卡推回桌面', blank: '不写心理' }] }, rubric: ['账目逐条能对上', '物证先于情绪', '结尾收住'], motifs: [{ item: '银行卡', turn: '先装信封最后推回桌面' }], beats }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') {
        checkCalls.push(structuredClone(messages))
        checkModels.push(model)
        if (checkReply instanceof Error) throw checkReply
        return { content: checkReply, toolCalls: [] }
      }
      if (stageId === 'S5') {
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 'w1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'w2', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把卡推回去。' }) }
          ] }
        }
        return { content: '1、\n\n她把卡推回去。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    return { definition, agentComplete, checkCalls, checkModels }
  }

  await withRoot(async (root) => {
    const { definition, agentComplete, checkCalls, checkModels } = build(JSON.stringify({
      fixes: [{ i: 5, field: 'note', why: '拍 3 写程母垫钱，拍 5 写成程砚垫钱，账目主语矛盾', to: '住院费是程母垫的。卡还你。' }],
      summary: '统一债主为程母'
    }))
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }) }
    const out = await runWorkflow({
      root, bookId: 'os315-ok', input: { idea: '复诊', persona: 'nobody' },
      llm: async () => '{}', agentComplete, craft, definition, writers, checkModel: 'deepseek-chat',
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(checkCalls.length, 1, '分 4 发合并后恰好一次全篇一致性校对')
    assert.equal(checkModels[0], 'deepseek-chat', 'OS-331：宿主传入的快模型名透传到校对模型步')
    const checkUser = checkCalls[0].filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
    assert.match(checkUser, /全篇一致性校对/u)
    assert.match(checkUser, /"i": 3,/u, '校对要看到合并后的全篇 12 拍（含拍 3）')
    assert.match(checkUser, /"i": 12,/u)
    assert.match(checkUser, /住院费是你垫的/u)
    assert.match(checkUser, /① 账目口径/u)
    assert.match(checkUser, /⑤ 钩子/u)
    // OS-316：谋篇单一并交给校对——plan 随主编单进校对上下文，第 ⑥ 类查「plan 的收束/退场有没有被 beats 兑现」
    assert.match(checkUser, /⑥ 谋篇单与逐拍/u)
    assert.match(checkUser, /银行卡推回桌面后不再点名/u, '退场口径随 plan.exit 进校对')
    assert.match(checkUser, /"exit"/u)
    assert.equal(checkUser.includes('"rubric"'), false, 'OS-330：校对只送会打架的字段，不重灌整份主编单')
    assert.equal(checkUser.includes('"motifs"'), false)
    assert.equal(checkCalls[0].some((m) => m.role === 'assistant'), false, 'OS-330：校对改成一次性会话，只带合并后的拍单，不背主编几发产出与工具的历史')
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.beats.length, 12)
    assert.equal(rhythm.beats.find((b) => b.i === 5).note, '住院费是程母垫的。卡还你。')
    assert.equal(rhythm.beats.find((b) => b.i === 3).note, '程母把银行卡递过来，住院费就刷在那张卡上', '没点的拍不动')
    assert.equal(rhythm.consistency.checked, true)
    assert.equal(rhythm.consistency.applied.length, 1)
    assert.equal(rhythm.consistency.applied[0].i, 5)
    assert.equal(rhythm.consistency.applied[0].field, 'note')
    assert.ok((out.record.events || []).some((e) => /全篇一致性校对：改 1 处/u.test(String(e.detail))), '校对改了要留痕')
  })

  await withRoot(async (root) => {
    const { definition, agentComplete } = build(new Error('校对网络瞬断'))
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }) }
    const out = await runWorkflow({
      root, bookId: 'os315-fail', input: { idea: '复诊', persona: 'nobody' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.beats.find((b) => b.i === 5).note, '住院费是你垫的。卡还你。', '校对失败保留原主编单')
    assert.equal(rhythm.consistency.checked, false)
    assert.ok((out.record.events || []).some((e) => e.kind === 'warn' && /全篇一致性校对失败（保留原主编单）/u.test(e.detail)))
  })
})

test('OS-315 主编回批看得见前文与拍表事实：第 2 节回批带前文摘录、拍表 flashback/payoff 与跨节重复读数', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os315-review-context',
      name: '回批带前文与拍表',
      stages: [
        { id: 'S3', label: '人物', score: 'none', prompt: '只输出 JSON' },
        { id: 'S4', label: '拍表', score: 'none', prompt: '只输出 JSON' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 2, skills: ['prose-craft'], review: { annotations: 3, effort: 'high' }, prompt: '写' }
      ]
    }
    const S1_TEXT = '她把住院缴费单压回病历夹，纸角已经卷了边。'
    // 有主编段时 S3/S4 也走主编持久会话（非写手段一律由主编 Agent 产出），桩放在 agentComplete 里。
    const llm = async () => '{}'
    const reviewCalls = []
    const agentComplete = async ({ stageId, messages }) => {
      if (stageId === 'S3') return { content: JSON.stringify({ cast: [{ name: '许知意' }, { name: '程砚' }], antagonist: { name: '程母' }, relations: [] }), toolCalls: [] }
      if (stageId === 'S4') {
        return { content: JSON.stringify({
          beats: [
            { i: 1, prop: '住院缴费单', function: '她挂号进诊室' },
            { i: 2, prop: '银行卡', flashback: { debt: '三年前程母塞卡让她离开程砚', amount: '三万', prop: '银行卡与住院缴费单' }, payoff: { kind: '当众退回银行卡并摊出旧账', loss: '程母私下劝退被儿子看见', exit: '她起身离开' } }
          ],
          innovation: ''
        }), toolCalls: [] }
      }
      if (stageId === 'S4.8') {
        return { content: JSON.stringify({ arc: '先压后松', voice: '克制', rubric: ['账目逐条能对上', '物证先于情绪', '结尾收住'], motifs: [{ item: '银行卡', turn: '压进信封最后推回桌面' }], beats: [{ i: 1, treatment: '陈述', feel: '难堪', purpose: '铺旧账', note: '写缴费单', context: '接前文' }, { i: 2, treatment: '深入', feel: '解气', purpose: '摊旧账', note: '退卡', context: '收尾' }] }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        const current = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
        const part = /第 2\/2 节/u.test(current) ? 2 : 1
        const toolsUsed = messages.filter((m) => m.role === 'tool').map((m) => m.name)
        if (!toolsUsed.includes('read_context')) {
          return { content: '', toolCalls: [
            { id: 't' + part, name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'c' + part, name: 'check_draft', arguments: JSON.stringify({ text: S1_TEXT }) }
          ] }
        }
        return { content: part === 1 ? '1、\n\n' + S1_TEXT : '2、\n\n' + S1_TEXT + '\n\n住院费是你垫的。卡还你。', toolCalls: [] }
      }
      if (stageId === 'S5.review') {
        reviewCalls.push(structuredClone(messages))
        return { content: JSON.stringify({ notes: [] }), toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }) }
    const out = await runWorkflow({
      root, bookId: 'os315-review', input: { idea: '复诊' },
      llm, agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(reviewCalls.length, 2, '两节各一次主编读稿回批')
    // 回批沿用主编持久会话：messages 里带着更早的 user 提示（含第 1 节的回批），只看本次最后一条 user。
    const lastUser = (call) => String([...call].reverse().find((m) => m.role === 'user')?.content || '')
    const first = lastUser(reviewCalls[0])
    const second = lastUser(reviewCalls[1])
    assert.match(first, /读过的前文：\n（这是第 1 节，无前文）/u)
    assert.match(first, /"prop": "住院缴费单"/u, '第 1 节要看到拍 1 的拍表事实')
    assert.match(second, /【主编读稿回批 · 第 2\/2 节】/u)
    assert.ok(second.includes(S1_TEXT), '第 2 节回批要带上第 1 节已写正文，跨节矛盾才看得见')
    assert.match(second, /三年前程母塞卡让她离开程砚/u, '第 2 节回批要带拍 2 的 flashback 旧账')
    assert.match(second, /当众退回银行卡并摊出旧账/u, '第 2 节回批要带拍 2 的 payoff')
    assert.match(second, /"amount": "三万"/u)
    assert.match(second, /自动重复读数：跨节重复 2 处/u)
    assert.match(second, /跨节重复是\*\*必查项\*\*：上面列出的每一句原句，都要在批注里点名/u, 'OS-325：跨节重复列为必查项')
    assert.match(second, /她把住院缴费单压回病历夹/u, '重复读数要给出原句')
    assert.match(second, /纸角已经卷了边/u)
    assert.match(second, /⑥ 重复（复读）/u)
    assert.match(second, /③ 账目关系/u)
    assert.match(second, /读过的前文：\n1、\n\n/u, '前文摘录保留小节号，便于主编定位')
    const section2 = out.record.transparency.writer.sections[1]
    assert.equal(section2.repeat.crossSection.length, 2, '透明包记终稿跨节重复读数（同一句拆成两个小句）')
  })
})

test('OS-316：先谋篇后落拍——S4.8 每发带谋篇单 plan（四发合并）、写手正例常驻、透明包展示谋篇单、缺 plan 不报错', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const prompts = []
    const base = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      return base(prompt, stageId, maxTokens)
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({ root, bookId: 'os316', input: { idea: '撤离' }, llm, craft, writers, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    // 1）主编每次发问都要求「先谋篇、过艺术自审，再落逐拍 detail」；每发都带同一份 plan.shape/exit
    const s48 = prompts.filter((p) => p.stageId === 'S4.8').map((p) => p.prompt)
    assert.equal(s48.length, 4)
    for (const p of s48) {
      assert.match(p, /谋定而后动（OS-316）：先谋篇、过艺术自审，再落逐拍 detail/u)
      assert.match(p, /plan\.shape\/plan\.exit/u, '分 4 发每发都带同一份全篇 plan.shape/plan.exit')
      assert.match(p, /艺术自审四问/u)
    }
    // 2）写手系统提示常驻白描正例技能（prose-craft），工作方式第 7 条要求按 plan 的 transition/close/blank 落笔、翻篇不回头
    const s5Prompt = prompts.find((p) => p.stageId === 'S5').prompt
    assert.match(s5Prompt, /【写手技能·prose-craft】/u, '白描正例教学随写手常驻')
    assert.match(s5Prompt, /照着这些正例的样子/u)
    assert.match(s5Prompt, /千山鸟飞绝/u)
    assert.match(s5Prompt, /主编单的 plan（谋篇单）是节奏设计图/u)
    // 3）透明包展示谋篇单（占比/情绪/转场/收束翻篇/留白＋退场），并与逐拍主编单分开
    const md = transparent[0].md
    assert.match(md, /谋篇单（先谋后落：占比·情绪·转场·收束翻篇·留白）/u)
    assert.match(md, /节奏骨架（shape）/u)
    assert.match(md, /退场与收束（exit）/u)
    assert.match(md, /\| 1 \| 拍 1 占全文约一成 \| 拍 1 的情绪：压着 \| 拍 1 的转场：动作接 \| 拍 1 收在手上的动作；翻篇信号 \| 拍 1 不写心理 \|/u)
    assert.match(md, /逐拍主编单（为什么这样设计）/u)
    assert.ok(md.indexOf('谋篇单（先谋后落') < md.indexOf('逐拍主编单（为什么这样设计）'), '透明包里谋篇单排在逐拍主编单之前（先谋后落）')
  })

  // 4）旧定义/旧回复没有 plan 时不报错：主编单照常产出（plan 可缺省）
  await withRoot(async (root) => {
    const noPlan = { ...STAGE_JSON['S4.8'] }
    delete noPlan.plan
    const out = await runWorkflow({ root, bookId: 'os316-no-plan', input: { idea: '撤离' }, llm: stubLlm({ patch: { 'S4.8': noPlan } }), craft, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.plan, undefined, '没有 plan 时保持缺省，不造空壳')
    assert.equal(rhythm.beats.length, 12)
  })
})

test('OS-321：分节编排进主编单/本节切片/透明件，透明件先看思考、正文与证据在后', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const slices = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const base = stubLlm()
    const out = await runWorkflow({
      root, bookId: 'os321', input: { idea: '撤离' },
      llm: base, craft, writers, thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    // 1）主编单合并后带编排层，去重（四发都带同一份）
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.plan.parts.map((p) => p.function), ['立处境与第一次挫', '深入：把账翻出来'], '编排层合并去重、按起拍排序')
    // 2）写手本节切片读得到编排层（整段下发，不按拍过滤）
    for (const section of out.record.transparency.writer.sections) slices.push(section.from)
    assert.ok(slices.length >= 1)
    // 3）透明件：谋意→编排→逐拍→正文→附录，顺序不可倒
    const md = transparent[0].md
    const pos = (s) => {
      const i = md.indexOf(s)
      assert.ok(i >= 0, '透明件缺节：' + s)
      return i
    }
    assert.ok(pos('## 一、剧情灵感大纲') < pos('## 二、逐拍细单（剧情细节）'), '大纲在逐拍细单之前')
    assert.ok(pos('**分节编排（拍怎么装成节）**') < pos('逐拍主编单（为什么这样设计）'), '分节编排在逐拍之前')
    assert.ok(pos('逐拍主编单（为什么这样设计）') < pos('## 三、成品正文'), '逐拍在正文之前（先看怎么写，再看写成了什么）')
    assert.ok(pos('## 三、成品正文') < pos('## 附录 A · 作家人格、查书、笔记与执行轨迹'), '正文在执行证据之前')
    assert.match(md, /\| 1 \| 1–3 \| 立处境与第一次挫 \| 平→憋 \| 把糊照片交给下一节 \|/u)
    assert.match(md, /随挂技能（全文见 record\.transparency\.writer\.systemPrompt/u, '9000 字技能全文不重印，全文留 record 可查')
    // 4）record 里写手系统提示全文留档，透明件不重印也不丢
    assert.ok(String(out.record.transparency.writer.systemPrompt || '').length > 0, '写手系统提示全文进 record')
    assert.equal(md.includes('# 去 AI 味写作'), false, '技能正文不再重印进透明件')
    // 5）OS-323／OS-329：主文只留大纲与逐拍，会话流水、人格、查书都挪到附录；审计只印摘要不重印 JSON
    const atMou = md.indexOf('## 一、剧情灵感大纲')
    const atBian = md.indexOf('## 二、逐拍细单（剧情细节）')
    const atFuLu = md.indexOf('## 附录 A · 作家人格、查书、笔记与执行轨迹')
    const mou = md.slice(atMou, atBian)
    assert.equal(mou.includes('主编会话：**持久单会话**'), false, '会话流水不在大纲节')
    assert.ok(md.slice(atFuLu).includes('主编会话：**持久单会话**'), '会话流水在附录')
    assert.match(md, /## 附录 B · 流程遵循度审计（摘要）/u)
    assert.match(md, /完整审计 JSON.*见 `record\.process`/u)
    assert.equal(md.includes('```json'), false, '审计 JSON 不重印进透明件')
    // 6）OS-324：有分节编排时逐拍主编单按节叙述，不再用 6 拍×5 列大表
    assert.match(md, /\*\*第 1 节（拍 1–3）\*\*：立处境与第一次挫/u)
    assert.match(md, /  - 塑造意义：/u)
    assert.match(md, /  - 写法指令：/u)
    assert.equal(md.includes('| 拍 | treatment | feel（情绪落点） | purpose（塑造意义） | note（写法指令） | context（上下文配合） |'), false, '逐拍大表头不再出现')
  })
})

test('OS-325：立意前移到 S0.5——S4.8 沿用早期 intent，后续阶段提示词能看到立意', async () => {
  await withRoot(async (root) => {
    const prompts = []
    const early = {
      why: '我为什么想讲退租那天的体面',
      thesis: '账清了人才能走',
      cuts: ['不写争吵', '深写擦地脚线']
    }
    const base = stubLlm({
      patch: {
        'S0.5': { ...STAGE_JSON['S0.5'], intent: early },
        'S4.8': { ...STAGE_JSON['S4.8'], intent: { why: '主编后补的', thesis: '后补的', cuts: ['后补'] } }
      }
    })
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      return base(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({ root, bookId: 'os325', input: { idea: '撤离' }, llm, craft, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.intent, early, 'S4.8 沿用 S0.5 的立意，不采用后补的')
    const s1 = prompts.find((p) => p.stageId === 'S1')
    assert.ok(s1 && s1.prompt.includes('【立意（S0.5 定的，后面各段照它筛素材）】'), 'S1 提示词能看到立意')
    assert.ok(s1.prompt.includes('账清了人才能走'), '立意内容真进了后续阶段')
  })
})

// ── OS-317：作家人格内核件（persona.runtime@1）接入创作 workflow ──────────────

const OS317_INTENT = {
  why: '那天在菜市场收摊，我看见一个女人把零钱一张张抹平。\n我想写一个人怎么在离开的时候还想体面。',
  thesis: '走的时候还想体面，是普通人最后的自尊。',
  cuts: ['房租与押金的具体数目可以一笔带过', '不写她为什么分手', '深写她把屋子擦干净的三处手部动作']
}

test('OS-317：作家人格常驻（主编核心卡／写手声音卡）＋先谋意 intent 只在首发产出并合并＋透明包含人格与谋意（排在「全篇定调」前）', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const prompts = []
    const base = stubLlm({ patch: { 'S4.8': { ...STAGE_JSON['S4.8'], intent: OS317_INTENT } } })
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      const raw = await base(prompt, stageId, maxTokens)
      if (stageId === 'S4.8') {
        // 后三发故意写另一个 intent：合并时必须只用第 1 发（why 一次写完整，后三发沿用不改）。
        const parsed = JSON.parse(raw)
        if (!parsed.beats.some((beat) => beat.i === 1)) {
          parsed.intent = { why: '后发另写的意图', thesis: '后发的 thesis', cuts: ['后发的 cut'] }
          return JSON.stringify(parsed)
        }
      }
      return raw
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({ root, bookId: 'os317', input: { idea: '撤离' }, llm, craft, writers, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    // 1）主编：system 常驻核心卡（身份常驻），每发要求先谋意、intent 只在第 1 发整段写出；经历库不整库进 system
    const s48 = prompts.filter((p) => p.stageId === 'S4.8').map((p) => p.prompt)
    assert.equal(s48.length, 4)
    for (const p of s48) {
      assert.match(p, /【作家·核心卡】/u)
      assert.match(p, /我是小满（周婷），写东西的人/u)
      assert.match(p, /【作家·习惯卡】/u)
      assert.match(p, /想起一件事只写两三个看得见的名词/u)
      assert.match(p, /先谋意，再谋篇，再落拍（OS-317／OS-316）/u)
      assert.match(p, /intent 只在第 1 发整段写出（why 一次写完整）/u)
      assert.doesNotMatch(p, /m_family_|m_female_|m_sense_|m_craft_/u, '经历库不进 system（两段式：靠 recall_persona 召回）')
    }
    // 2）写手：system 常驻声音卡＋习惯卡＋工作方式第 8 条（只留事实边界；工具怎么用由习惯卡与工具说法带）
    const s5 = prompts.filter((p) => p.stageId === 'S5').map((p) => p.prompt)
    assert.ok(s5.length >= 1)
    assert.match(s5[0], /【作家·声音卡】/u)
    assert.match(s5[0], /# 小满的声音卡/u)
    assert.match(s5[0], /【作家·习惯卡】/u)
    assert.match(s5[0], /一句里塞了两件事，就删掉一件/u)
    assert.match(s5[0], /8\. 人格只定「怎么看、怎么说、什么不写」，不定「写什么」/u)
    assert.doesNotMatch(s5[0], /可先 recall_persona/u, '工具步骤不再写进工作方式')
    // 3）intent 只在第 1 发产出并合并（后 3 发另写的 intent 一律忽略）；缺省 intent 不报错
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.intent, OS317_INTENT)
    assert.notEqual(rhythm.intent.thesis, '后发的 thesis')
    // 4）透明包含人格与谋意，且排在「全篇定调」之前（先看她是谁、想说什么，再看怎么排）
    const tp = out.record.transparency.persona
    assert.equal(out.record.transparency.version, 3)
    assert.equal(tp.id, 'xiaoman')
    assert.equal(tp.name, '小满')
    assert.equal(tp.available, true)
    assert.equal(tp.voiceCard, true)
    assert.equal(tp.habitCard, true)
    assert.ok(String(tp.habits || '').includes('开工'))
    assert.deepEqual(tp.calls, [])
    assert.deepEqual(tp.intent, OS317_INTENT)
    const md = transparent[0].md
    const atPersona = md.indexOf('### 作家人格（她是谁、怎么想）')
    const atAppendix = md.indexOf('## 附录 A · 作家人格、查书、笔记与执行轨迹')
    assert.ok(atPersona > 0, '透明包附录要有作家人格一节（OS-329 降为附录）')
    assert.ok(atPersona > atAppendix, '作家人格在附录 A 里，不再占主文')
    assert.ok(md.indexOf('- **我真正想说的是（thesis）**：走的时候还想体面，是普通人最后的自尊。') > 0, '立意（thesis）留在主文大纲里')
    // OS-329：人格工具不再强制（S4.8 首发的 user 提示里没有旧 nudge 文案）。
    assert.ok(s48.some((p) => p.includes('人格是权重，不是打卡')), '主编提示词写明人格是权重不是打卡')
    assert.equal(s48.some((p) => p.includes('先看看她怎么看这件事')), false, '不再用 nudge 强制调人格工具')
    assert.match(md, /- \*\*作家\*\*：小满（周婷） · 核心卡已进主编 system · 习惯卡已进主编与写手 · 声音卡已交写手/u)
    // OS-323：习惯卡每次都一样，不是这一篇的谋意——透明件只留组数/条数与指针，全文在 persona.json。
    assert.match(md, /- \*\*她的习惯（常驻习惯卡）\*\*：\d+ 组 · \d+ 条，全文见 `personas\/xiaoman\/persona\.json`/u)
    assert.equal(md.includes('写到一半不想被问「这句想表达什么」'), false, '习惯卡全文不重印')
    assert.match(md, /- \*\*我为什么想讲这件事（why）\*\*：\n  > 那天在菜市场收摊，我看见一个女人把零钱一张张抹平。\n  > 我想写一个人怎么在离开的时候还想体面。/u)
    assert.match(md, /- \*\*我真正想说的是（thesis）\*\*：走的时候还想体面，是普通人最后的自尊。/u)
    assert.match(md, /- \*\*这一次的取舍（cuts）\*\*：房租与押金的具体数目可以一笔带过 ／ 不写她为什么分手 ／ 深写她把屋子擦干净的三处手部动作/u)
    assert.match(md, /- \*\*她怎么想的\*\*：（这次没有翻记忆，按核心卡、声音卡与习惯卡判断）/u)
  })
})

test('OS-317：人格工具——主编四把／写手两把，工具说法按她的习惯（不写步骤与阈值），两段式 recall→read_memory、判断台只给眼光不给结论；intent 首发合并与校对；透明包「她怎么想的」如实记', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os317-persona-tools',
      name: '人格工具',
      stages: [
        { id: 'S3', label: '人物', score: 'none', prompt: '只输出 JSON' },
        { id: 'S4', label: '拍表', score: 'none', prompt: '只输出 JSON' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', split: 4, prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const S1_TEXT = '她把缴费单压回病历夹，纸角已经卷了边。'
    const seen = {}
    const editorBeats = Array.from({ length: 12 }, (_, k) => ({
      i: k + 1,
      treatment: k % 4 === 0 ? '留白' : '陈述',
      feel: '拍 ' + (k + 1) + ' 的读者感受：憋屈压在手上动作里',
      purpose: '拍 ' + (k + 1) + ' 的塑造意义：推进旧账并压住情绪',
      note: '拍 ' + (k + 1) + ' 的写法：具体到物象或动作',
      context: '拍 ' + (k + 1) + ' 的上下文配合：承接前拍并给后拍留钩子'
    }))
    const agentComplete = async ({ stageId, messages, tools }) => {
      const system = String(messages.find((m) => m.role === 'system')?.content || '')
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const toolNames = toolMsgs.map((m) => m.name)
      const lastUser = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
      if (stageId === 'S3') return { content: JSON.stringify({ cast: [{ name: '许知意' }, { name: '程砚' }], antagonist: { name: '程母' }, relations: [] }), toolCalls: [] }
      if (stageId === 'S4') return { content: JSON.stringify({ beats: beatsOf(), innovation: '' }), toolCalls: [] }
      if (stageId === 'S4.8') {
        seen.editorSystem = system
        seen.editorTools = (tools || []).map((t) => t.function.name)
        seen.editorSchemas = tools || []
        const ranges = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const range = ranges.length ? { from: Number(ranges[ranges.length - 1][1]), to: Number(ranges[ranges.length - 1][2]) } : { from: 1, to: 12 }
        if (!toolNames.includes('recall_persona')) {
          return { content: '', toolCalls: [
            { id: 'e1', name: 'recall_persona', arguments: JSON.stringify({ query: '彩礼 订婚 饭桌', limit: 2 }) },
            { id: 'e2', name: 'persona_stance', arguments: JSON.stringify({ question: '彩礼谈不拢，女方该不该让步？' }) },
            { id: 'e3', name: 'read_persona', arguments: JSON.stringify({ section: 'taste' }) },
            { id: 'e3b', name: 'read_persona', arguments: JSON.stringify({ section: 'habits' }) }
          ] }
        }
        if (!seen.editorRecall) {
          seen.editorRecall = JSON.parse(toolMsgs.find((m) => m.name === 'recall_persona').content)
          seen.editorStance = JSON.parse(toolMsgs.find((m) => m.name === 'persona_stance').content)
          seen.editorTaste = JSON.parse(toolMsgs.find((m) => m.name === 'read_persona').content)
          seen.editorHabits = JSON.parse(toolMsgs.filter((m) => m.name === 'read_persona')[1].content)
        }
        if (!toolNames.includes('read_memory')) {
          return { content: '', toolCalls: [{ id: 'e4', name: 'read_memory', arguments: JSON.stringify({ id: 'm_female_4' }) }] }
        }
        seen.editorMemory = JSON.parse(toolMsgs.find((m) => m.name === 'read_memory').content)
        return { content: JSON.stringify({
          arc: '先压后松',
          voice: '克制',
          intent: range.from === 1 ? OS317_INTENT : { why: '后发另写的意图', thesis: '后发的 thesis', cuts: ['后发的 cut'] },
          rubric: ['账目逐条能对上', '物证先于情绪', '结尾收住'],
          motifs: [{ item: '银行卡', turn: '压进信封最后推回桌面' }],
          beats: editorBeats.filter((beat) => beat.i >= range.from && beat.i <= range.to)
        }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') {
        seen.checkPrompt = lastUser
        return { content: JSON.stringify({ fixes: [], summary: '无矛盾' }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        seen.writerSystem = system
        seen.writerTools = (tools || []).map((t) => t.function.name)
        seen.writerSchemas = tools || []
        if (!toolNames.includes('recall_persona')) {
          return { content: '', toolCalls: [
            { id: 'w1', name: 'read_context', arguments: '{"scope":"order"}' },
            { id: 'w2', name: 'recall_persona', arguments: JSON.stringify({ query: '深夜 便利店 灯', limit: 1 }) },
            { id: 'w3', name: 'check_draft', arguments: JSON.stringify({ text: S1_TEXT }) }
          ] }
        }
        if (!seen.writerRecall) seen.writerRecall = JSON.parse(toolMsgs.find((m) => m.name === 'recall_persona').content)
        if (!toolNames.includes('read_memory')) {
          return { content: '', toolCalls: [{ id: 'w4', name: 'read_memory', arguments: JSON.stringify({ id: 'm_sense_3' }) }] }
        }
        seen.writerMemory = JSON.parse(toolMsgs.find((m) => m.name === 'read_memory').content)
        return { content: '1、\n\n' + S1_TEXT, toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os317-tools', input: { idea: '复诊' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1, wordsMin: 100, wordsMax: 400 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    // 1）主编：system 常驻核心卡＋习惯卡；工具清单含四把人格工具；工具描述是她的说法（不写步骤、不写 1–3 阈值）
    assert.match(seen.editorSystem, /【作家·核心卡】/u)
    assert.match(seen.editorSystem, /我是小满（周婷），写东西的人/u)
    assert.match(seen.editorSystem, /【作家·习惯卡】/u)
    assert.match(seen.editorSystem, /想起一件事只写两三个看得见的名词/u)
    for (const name of ['read_persona', 'recall_persona', 'read_memory', 'persona_stance']) {
      assert.ok(seen.editorTools.includes(name), '主编工具清单缺 ' + name + '：' + seen.editorTools.join(','))
    }
    const editorFn = (name) => seen.editorSchemas.find((t) => t.function.name === name).function
    const recallFn = editorFn('recall_persona')
    assert.match(recallFn.description, /两三个看得见的词/u)
    assert.match(recallFn.description, /翻到两三条就够/u)
    assert.equal(/1–3|缺省 2|先 recall_persona/u.test(recallFn.description), false, '工具描述不写步骤与硬阈值')
    assert.match(recallFn.parameters.properties.query.description, /两三个看得见的名词/u)
    assert.equal(recallFn.parameters.properties.limit.description.includes('1–'), false, 'limit 描述不写硬区间')
    assert.match(recallFn.parameters.properties.kind.description, /手艺/u)
    assert.match(editorFn('persona_stance').description, /只在写到一个人要做选择、两边又都说得通时/u)
    assert.ok(editorFn('read_persona').parameters.properties.section.enum.includes('habits'), 'read_persona 可展开 habits')
    const writerRecallFn = seen.writerSchemas.find((t) => t.function.name === 'recall_persona').function
    assert.match(writerRecallFn.description, /翻到两三条就够/u)
    assert.equal(/1–3|缺省 2/.test(writerRecallFn.description), false)
    // 2）两段式召回：recall 只给摘要（无 detail、无 score）；判断台只给立场条＋先问的问题＋绝不为（不给结论）；read_persona 分节
    const recallHit = seen.editorRecall.hits[0]
    assert.equal(recallHit.id, 'm_family_4')
    assert.equal('detail' in recallHit, false, 'recall 只给摘要，detail 要 read_memory 才给')
    assert.equal('score' in recallHit, false, '打分不进工具结果')
    assert.ok(Array.isArray(recallHit.tags) && recallHit.tags.length >= 1 && recallHit.use)
    assert.equal(seen.editorStance.lens[0].id, 's4')
    assert.ok(seen.editorStance.lens.length <= 2)
    assert.ok(Array.isArray(seen.editorStance.ask) && seen.editorStance.ask.length >= 3)
    assert.equal(seen.editorStance.avoid.length, 3)
    assert.equal('answer' in seen.editorStance, false, '判断台不给结论')
    assert.equal(seen.editorTaste.section, 'taste')
    assert.match(seen.editorTaste.text, /《/u)
    assert.equal(seen.editorHabits.section, 'habits')
    assert.match(seen.editorHabits.text, /来自：m_craft_1（红笔圈掉后半句）/u, 'habits 展开带来源记忆')
    assert.equal(seen.editorMemory.id, 'm_female_4')
    assert.ok(seen.editorMemory.detail && seen.editorMemory.detail.length <= 450)
    // 3）写手：system 常驻声音卡＋习惯卡＋第 8 条（只留事实边界）；只给两把人格工具（没有判断台/分节）
    assert.match(seen.writerSystem, /【作家·声音卡】/u)
    assert.match(seen.writerSystem, /# 小满的声音卡/u)
    assert.match(seen.writerSystem, /【作家·习惯卡】/u)
    assert.match(seen.writerSystem, /翻到两三条就够/u)
    assert.match(seen.writerSystem, /8\. 人格只定「怎么看、怎么说、什么不写」，不定「写什么」/u)
    assert.doesNotMatch(seen.writerSystem, /可先 recall_persona/u, '工具步骤不写进工作方式')
    assert.ok(seen.writerTools.includes('recall_persona') && seen.writerTools.includes('read_memory'), '写手有两把人格工具')
    assert.equal(seen.writerTools.includes('persona_stance'), false, '写手没有判断台')
    assert.equal(seen.writerTools.includes('read_persona'), false, '分节只有主编能读')
    assert.equal(seen.writerRecall.hits[0].id, 'm_sense_3')
    assert.equal('detail' in seen.writerRecall.hits[0], false)
    assert.equal(seen.writerMemory.id, 'm_sense_3')
    assert.ok(seen.writerMemory.detail && seen.writerMemory.detail.length > 20)
    // 4）intent 只在第 1 发取（后三发另写的 intent 忽略）；OS-330 校对只送会打架的字段，明确「不得改 intent 与 plan」
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.intent, OS317_INTENT)
    assert.equal(rhythm.beats.length, 12)
    assert.match(seen.checkPrompt, /不得改 intent 与 plan/u)
    assert.equal(seen.checkPrompt.includes('"intent"'), false, 'OS-330：intent 不进精简校对包')
    assert.match(seen.checkPrompt, /"exit"/u)
    assert.match(seen.checkPrompt, /⑥ 谋篇单与逐拍/u)
    assert.equal(rhythm.consistency.checked, true)
    // 5）透明包「她怎么想的」如实记录主编与写手的每次调用；record.transparency.persona 带 intent、习惯卡与 calls
    const tp = out.record.transparency.persona
    assert.equal(tp.available, true)
    assert.equal(tp.voiceCard, true)
    assert.equal(tp.habitCard, true)
    assert.ok(String(tp.habits || '').includes('翻到两三条就够'))
    assert.deepEqual(tp.intent, OS317_INTENT)
    const calls = tp.calls
    assert.ok(calls.some((c) => c.by === 'editor' && c.tool === 'recall_persona' && c.query === '彩礼 订婚 饭桌' && c.ids.includes('m_family_4')), '主编召回要记')
    assert.ok(calls.some((c) => c.by === 'editor' && c.tool === 'persona_stance' && c.lens.includes('s4')))
    assert.ok(calls.some((c) => c.by === 'editor' && c.tool === 'read_persona' && c.section === 'taste'))
    assert.ok(calls.some((c) => c.by === 'editor' && c.tool === 'read_persona' && c.section === 'habits'))
    assert.ok(calls.some((c) => c.by === 'editor' && c.tool === 'read_memory' && c.id === 'm_female_4'))
    assert.ok(calls.some((c) => c.by === 'writer' && c.tool === 'recall_persona' && c.query === '深夜 便利店 灯' && c.ids.includes('m_sense_3')))
    assert.ok(calls.some((c) => c.by === 'writer' && c.tool === 'read_memory' && c.id === 'm_sense_3'))
    const md = transparent[0].md
    assert.match(md, /- \*\*作家\*\*：小满（周婷） · 核心卡已进主编 system · 习惯卡已进主编与写手 · 声音卡已交写手/u)
    assert.match(md, /- \*\*她怎么想的\*\*：.*想起\("彩礼 订婚 饭桌"\) → m_family_4/u)
    assert.match(md, /问自己\("彩礼谈不拢，女方该不该让步？"\) → s4/u)
    assert.match(md, /展开\(taste\)/u)
    assert.match(md, /展开\(habits\)/u)
    assert.match(md, /写手·想起\("深夜 便利店 灯"\) → m_sense_3/u)
    assert.match(md, /写手·翻\(m_sense_3\)/u)
    assert.ok(md.indexOf('想起("彩礼 订婚 饭桌")') < md.indexOf('写手·想起("深夜 便利店 灯")'), '她怎么想的按调用先后记')
    // 6）审计留痕：主编 persona 身份与工具清单
    const editorAudit = out.record.process.agents.editor
    assert.deepEqual(editorAudit.persona, { id: 'xiaoman', name: '小满', realName: '周婷' })
    for (const name of ['read_persona', 'recall_persona', 'read_memory', 'persona_stance']) assert.ok(editorAudit.toolManifest.includes(name))
  })
})

test('OS-317：人格包缺失降级——warn 一次、不注入核心卡/声音卡、人格工具不列、无谋意节，流水线照常 done', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const prompts = []
    const base = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      prompts.push({ stageId, prompt: String(prompt) })
      return base(prompt, stageId, maxTokens)
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({ root, bookId: 'os317-missing', input: { idea: '撤离', persona: 'nobody' }, llm, craft, writers, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const warns = (out.record.events || []).filter((e) => e.kind === 'warn' && /作家人格包取不到（nobody）/u.test(String(e.detail)))
    assert.equal(warns.length, 1, '缺包只 warn 一次')
    const s48 = prompts.filter((p) => p.stageId === 'S4.8').map((p) => p.prompt)
    assert.ok(s48.length === 4)
    assert.ok(s48.every((p) => !p.includes('【作家·核心卡】') && !p.includes('【作家·习惯卡】')), '缺包不注入核心卡/习惯卡')
    const s5 = prompts.filter((p) => p.stageId === 'S5').map((p) => p.prompt)
    assert.ok(s5.length >= 1)
    assert.ok(s5.every((p) => !p.includes('【作家·声音卡】') && !p.includes('【作家·习惯卡】') && !p.includes('人格记忆只供质感与眼光')), '缺包不注入声音卡/习惯卡与第 8 条')
    const tp = out.record.transparency.persona
    assert.equal(tp.available, false)
    assert.equal(tp.id, 'nobody')
    assert.equal(tp.voiceCard, false)
    assert.equal(tp.habitCard, false)
    assert.equal(tp.intent, null)
    assert.equal(tp.calls.length, 0)
    assert.equal(transparent[0].md.includes('### 作家人格与谋意'), false, '缺包且无 intent 时不写人格节')
    assert.equal(transparent[0].md.includes('### 作家人格（她是谁、怎么想）'), false, '缺包且无 intent 时不写人格节')
  })
})

test('OS-317 L2（OS-320a 合法改写）：显式 limit/fold 仍截断折叠；默认不截不折', async () => {
  const short = truncateToolResult('短结果', 1600)
  assert.deepEqual(short, { text: '短结果', truncated: false })
  const cut = truncateToolResult('a'.repeat(2000), 1600)
  assert.equal(cut.truncated, true)
  assert.ok(cut.text.startsWith('a'.repeat(1600)))
  assert.match(cut.text, /\n…（工具结果过长已截断：原长 2000 字）$/u)
  assert.ok(cut.text.length < 1700)

  const history = []
  for (let i = 0; i < 8; i += 1) {
    history.push({ role: 'assistant', content: null, tool_calls: [{ id: 'c' + i, type: 'function', function: { name: 'echo', arguments: JSON.stringify({ i }) } }] })
    history.push({ role: 'tool', tool_call_id: 'c' + i, name: 'echo', content: '结果'.repeat(30) + i })
  }
  history.push({ role: 'user', content: '最后一句' })
  const argsById = new Map(Array.from({ length: 8 }, (_, i) => ['c' + i, JSON.stringify({ i })]))
  assert.equal(foldOldToolResults(history, { keep: 6, argsById }), 2, '最近 6 条以外的 2 条被折叠')
  const toolMsgs = history.filter((m) => m.role === 'tool')
  assert.match(toolMsgs[0].content, /^（前面翻过的，只记得这些）echo\(\{"i":0\}\) → 结果/u)
  assert.match(toolMsgs[0].content, /（原 \d+ 字）$/u)
  assert.equal(toolMsgs[0].role, 'tool')
  assert.equal(toolMsgs[0].tool_call_id, 'c0')
  assert.equal(toolMsgs[0].name, 'echo')
  assert.equal(toolMsgs[1].content.startsWith('（前面翻过的，只记得这些）'), true)
  assert.equal(toolMsgs[2].content.startsWith('（前面翻过的，只记得这些）'), false, '最近 6 条不折')
  assert.equal(toolMsgs[7].content, '结果'.repeat(30) + '7')
  assert.equal(foldOldToolResults(history, { keep: 6, argsById }), 0, '已折叠的不再重复折叠')
  assert.equal(history[history.length - 1].content, '最后一句', '非 tool 消息不动')

  const echoTool = { name: 'echo', description: 'echo', parameters: { type: 'object', properties: {} }, run: async (args) => ({ value: '回显-' + args.i + '-' + '长'.repeat(150) }) }

  // OS-320a 合法改写①：runAgentSession 默认不传 limit/fold——7 条工具结果逐字完整、trace 无 truncated、旧 tool 消息不折叠。
  let turnDefault = 0
  const historyDefault = []
  let sawFull = false
  const defaultSession = await runAgentSession({
    stageId: 'T-default', system: '', history: historyDefault, user: 'go', tools: [echoTool], maxTurns: 10,
    complete: async ({ messages }) => {
      turnDefault += 1
      if (turnDefault <= 7) return { content: '', toolCalls: [{ id: 'd' + turnDefault, name: 'echo', arguments: JSON.stringify({ i: turnDefault }) }] }
      const toolContents = messages.filter((m) => m.role === 'tool').map((m) => m.content)
      sawFull = toolContents.length === 7 && toolContents.every((c) => c.includes('长'.repeat(150)) && !c.includes('工具结果过长已截断'))
      return { content: 'done', toolCalls: [] }
    }
  })
  assert.equal(defaultSession.ok, true)
  assert.equal(turnDefault, 8)
  assert.equal(sawFull, true, '默认不截断：7 条工具结果逐字完整')
  assert.equal(defaultSession.trace.filter((t) => t.kind === 'tool_result').every((t) => !t.truncated), true, '默认 trace 无 truncated:true')
  const defaultTools = historyDefault.filter((m) => m.role === 'tool')
  assert.equal(defaultTools.length, 7)
  assert.equal(defaultTools.every((m) => !m.content.startsWith('（前面翻过的，只记得这些）')), true, '默认不折叠')
  assert.equal(defaultTools[0].content, JSON.stringify({ value: '回显-1-' + '长'.repeat(150) }), '最早一条也逐字完整')

  // OS-320a 合法改写②：显式传正数 limit 与 foldOldTools:true，仍按 OS-317 旧行为截断＋折叠。
  let turn = 0
  const history2 = []
  let sawCapped = false
  const session = await runAgentSession({
    stageId: 'T', system: '', history: history2, user: 'go', tools: [echoTool], maxTurns: 10, toolResultLimit: 100, foldOldTools: true,
    complete: async ({ messages }) => {
      turn += 1
      if (turn <= 7) return { content: '', toolCalls: [{ id: 'i' + turn, name: 'echo', arguments: JSON.stringify({ i: turn }) }] }
      const toolContents = messages.filter((m) => m.role === 'tool').map((m) => m.content)
      sawCapped = toolContents.length === 7 && toolContents.every((c) => c.includes('工具结果过长已截断') && c.length < 200)
      return { content: 'done', toolCalls: [] }
    }
  })
  assert.equal(session.ok, true)
  assert.equal(turn, 8)
  assert.equal(sawCapped, true, '每一条工具结果都被截到上限内并带尾注')
  const bigTrace = session.trace.filter((t) => t.kind === 'tool_result' && t.tool === 'echo')
  assert.equal(bigTrace.length, 7)
  assert.ok(bigTrace.every((t) => t.truncated === true), 'trace 记 truncated')
  const toolMsgs2 = history2.filter((m) => m.role === 'tool')
  assert.equal(toolMsgs2.length, 7)
  assert.match(toolMsgs2[0].content, /^（前面翻过的，只记得这些）echo\(.*\) → \{"value":"回显-1-长/u, '会话结束折叠最近 6 条以外的旧工具结果')
  assert.equal(toolMsgs2[1].content.startsWith('（前面翻过的，只记得这些）'), false)
  assert.equal(toolMsgs2[6].content.startsWith('（前面翻过的，只记得这些）'), false)
  assert.ok(toolMsgs2[6].content.startsWith('{"value":"回显-7-长'), '最近 6 条保留原结果（已截断）')
})

/* ── OS-319b：工具归属／Fact 绕过收口／factGuard 读链 ────────────────────────── */

test('OS-319b B4：透明交付包用形态甲点前缀，latestChapterBody 读正文、nextChapterFile 出下一章', async () => {
  await withRoot(async (root) => {
    await mkdir(join(root, '正文'), { recursive: true })
    await writeFile(join(root, '正文', '001-甲.md'), '第一章正文：甲。\n', 'utf8')
    await writeFile(join(root, '正文', '.001-甲.透明交付.md'), '# 透明交付\n\n不是正文\n', 'utf8')
    const body = await latestChapterBody(root)
    assert.match(body, /第一章正文：甲/u, '读回最新章正文，不是透明包')
    assert.equal(body.includes('透明交付'), false, '透明包不混进正文')
    assert.match(await nextChapterFile(root, '未命名'), /^正文\/002-/u, '透明包不计入章号')
    // 形态甲走 prose.write 规范写通道：.history 备份＋recordChange（writeTransparency 用同一调用）
    const saved = await proseCapability['prose.write'].writeChapterWithBackup(
      root, '正文/.001-甲.透明交付.md', '# 透明交付（规范写）\n',
      { module: '正文', actor: 'workflow:b4', meta: { kind: 'transparency' } }
    )
    assert.equal(saved.ok, true, saved.message)
    assert.ok(saved.backup, '透明包写前有 .history 备份')
    const logDir = join(root, '.openstory', 'log', '正文')
    const raw = await readFile(join(logDir, (await readdir(logDir))[0]), 'utf8')
    assert.match(raw, /\.001-甲\.透明交付\.md/u, '透明包有 changelog 记录')
    assert.match(raw, /workflow:b4/u, 'actor 不再写死 author')
  })
})

test('OS-319b B6：降级读正文经 allowProseDirectRead 闸，并在 .openstory/log/正文/ 留持久记录', async () => {
  await withRoot(async (root) => {
    await mkdir(join(root, '正文'), { recursive: true })
    await writeFile(join(root, '正文', '001-甲.md'), '第一章正文：甲。\n', 'utf8')
    await latestChapterBody(root)
    const logDir = join(root, '.openstory', 'log', '正文')
    const files = await readdir(logDir)
    assert.ok(files.length > 0, '降级读正文必须落日志')
    const raw = await readFile(join(logDir, files[0]), 'utf8')
    assert.match(raw, /prose-direct-read/u, '日志里要有 allowProseDirectRead 的放行记录')
    assert.match(raw, /workflow\.latestChapterBody/u, '记录要带调用方')
  })
})

test('OS-319b B9：工作流定义写入补 .history＋recordChange', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os319b-def', name: 'OS319B 定义', version: 1,
      stages: [{ id: 'S0', label: '起', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '起' }]
    }
    const saved = await writeWorkflowDefinition({ root, id: 'os319b-def', definition })
    assert.equal(saved.ok, true, saved.message)
    const logDir = join(root, '.openstory', 'log', '创作流水线')
    const raw = await readFile(join(logDir, (await readdir(logDir))[0]), 'utf8')
    assert.match(raw, /os319b-def\.json/u, 'diff 要指向写过的文件')
    assert.match(raw, /"op":"create"/u)
  })
})

test('OS-319b B11：writeFactEntries 的 actor 可由调用方传入（缺省仍是 author）', async () => {
  await withRoot(async (root) => {
    const entries = [{
      schema: 'fact.data/v3', id: stableEntryId({ layer: 'plot', domain: '测试', slot: '', name: '测试事实' }),
      layer: 'plot', name: '测试事实', domain: '测试', status: 'adopted',
      provenance: { book: '测试', book_id: 'b11', mode: 'analyze', extractor: 'fact-chain/v1', chapters: [1], scenes: [] },
      fingerprint: { vec: null, metrics: {} }, who: ['甲'],
      events: [{ index: 1, who: '甲', channel: 'perceive', content: '门开了', segments: [{ index: 1, chars: 3 }] }],
      validity: { from: 1, to: 1 }
    }]
    const written = await writeFactEntries({ root, bookId: 'b11', entries, actor: 'workflow:b11-S4' })
    assert.equal(written.ok, true, written.message)
    const logDir = join(root, '.openstory', 'log', '故事源')
    const raw = await readFile(join(logDir, (await readdir(logDir))[0]), 'utf8')
    assert.match(raw, /workflow:b11-S4/u, 'workflow 代写不再记成 author')
  })
})

test('OS-319b 验收点 2/3：主编清单含四把人格＋知识库、写手无知识库；read_context(scope=facts) 走 fact.pack 投影并带收据', async () => {
  await withRoot(async (root) => {
    // factGuard 句柄注入（与 test/factGuard.test.mjs 同一路径），确保 buildFactPackView 真被消费。
    proseCapability['prose.write'].setFactGuardHandles({ store: factCapability['fact.store'], pack: factCapability['fact.pack'] })
    await mkdir(join(root, '故事源'), { recursive: true })
    await writeFile(join(root, '故事源', 'os319b-pack.json'), JSON.stringify({
      book: { id: 'os319b-pack', title: '测试' },
      entries: [{ schema: 'fact.data/v3', id: 'plot-1', layer: 'plot', name: '开门', domain: '测试', status: 'fact', validity: { from: 1, to: 1 }, events: [] }]
    }), 'utf8')
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os319b-pack', name: 'fact.pack', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
      ]
    }
    const toolSeen = {}
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const names = toolMsgs.map((m) => m.name)
      if (stageId === 'S4.8') {
        if (!names.includes('read_context')) return { content: '', toolCalls: [{ id: 'e0', name: 'read_context', arguments: '{}' }] }
        return { content: JSON.stringify({ arc: '收住', voice: '克制', rubric: ['一'], motifs: [], beats: [{ i: 1, treatment: '陈述', feel: '感受', purpose: '立人', note: '写', context: '承接' }] }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        if (!names.includes('read_context')) return { content: '', toolCalls: [{ id: 'w0', name: 'read_context', arguments: '{"scope":"facts"}' }] }
        toolSeen.facts = JSON.parse(toolMsgs.find((m) => m.name === 'read_context').content)
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = { hashes: {}, writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }), writeTransparency: async () => ({ ref: '001-未命名.透明交付.md' }) }
    const knowledge = {
      libraries: async () => ({ ok: true, libraries: [{ id: 'k', enabled: true }] }),
      documents: async () => ({ ok: true, items: [] }),
      read: async () => ({ ok: true, document: {} })
    }
    const out = await runWorkflow({ root, bookId: 'os319b-pack', input: { idea: '开门' }, llm: async () => '{}', agentComplete, craft, definition, writers, knowledge, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const editorManifest = out.record.process.agents.editor.toolManifest
    for (const name of ['read_persona', 'recall_persona', 'read_memory', 'persona_stance', 'recall_knowledge', 'read_knowledge']) {
      assert.ok(editorManifest.includes(name), '主编清单缺 ' + name)
    }
    const writerManifest = out.record.process.agents.writer.toolManifest
    assert.equal(writerManifest.includes('recall_knowledge'), false, '写手没有知识库工具')
    assert.equal(writerManifest.includes('read_knowledge'), false, '写手没有知识库工具')
    assert.ok(writerManifest.includes('read_context'), '写手基座不被缩')
    assert.ok(toolSeen.facts, 'read_context(scope=facts) 真的被调用')
    assert.equal(toolSeen.facts.source, 'fact.pack')
    assert.equal(toolSeen.facts.access, 'read')
    assert.equal(toolSeen.facts.from, 'read_context')
    assert.ok(toolSeen.facts.factPack && toolSeen.facts.factPack.counts.entries >= 1, '投影来自 buildFactPackView')
    assert.ok(toolSeen.facts.facts.every((entry) => entry.source === 'fact.pack' && entry.access === 'read'), '每条带收据')
    // B5：每次 writeRecord 都补了 changelog（不再裸 atomicWriteFile）
    const logDir = join(root, '.openstory', 'log', '创作流水线')
    const raw = await readFile(join(logDir, (await readdir(logDir))[0]), 'utf8')
    assert.match(raw, /os319b-pack\.json/u, '编排态写入也有 recordChange')
  })
})

/* ── OS-320a：需求模板逐节交付／工具结果不截断／事实按需投影 ───────────────────── */

test('OS-320a 验收点 2：写手 read_context(scope=order) 逐字收到超 3000 字主编单尾部，默认 trace 无 truncated', async () => {
  const tail = '【尾部片段-' + '尾'.repeat(3200) + '-结束】'
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320a-long', name: '长主编单', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
      ]
    }
    let orderText = ''
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '收住', voice: '克制',
            intent: { why: '为什么讲这件事', thesis: '要说的那句话', cuts: [] },
            plan: { shape: '一口气收住', exit: '停在关门的动作上', beats: [{ i: 1, mood: '压着' }] },
            rubric: ['物证先于情绪'], motifs: [],
            knowledge: [{ documentRef: 'changshi.md', title: '常识', points: [tail] }],
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: tail, context: '承接' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') {
        if (!toolMsgs.some((m) => m.name === 'read_context')) {
          return { content: '', toolCalls: [{ id: 'o1', name: 'read_context', arguments: '{"scope":"order"}' }] }
        }
        orderText = toolMsgs.find((m) => m.name === 'read_context').content
        if (!toolMsgs.some((m) => m.name === 'check_draft')) {
          return { content: '', toolCalls: [{ id: 'c1', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把门打开。' }) }] }
        }
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-x.md', hash: 'h' }),
      writeTransparency: async () => ({ ref: '001-x.透明交付.md' })
    }
    const out = await runWorkflow({
      root, bookId: 'os320a-long', input: { idea: '撤离' }, definition,
      llm: async () => '{}', agentComplete, craft, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.ok(orderText.includes(tail), '工具结果逐字包含超 3000 字长文本的尾部片段')
    assert.equal(orderText.includes('工具结果过长已截断'), false, '没有截断尾注')
  })
  // 生产调用点不传 toolResultLimit；直接以默认参数复跑，证明 trace 不带 truncated:true。
  const traceSession = await runAgentSession({
    stageId: 'T-long', system: '', history: [], user: 'go',
    tools: [{ name: 'long', description: 'long', parameters: { type: 'object', properties: {} }, run: async () => ({ value: tail }) }],
    complete: async ({ messages }) => messages.some((m) => m.role === 'tool')
      ? { content: 'done', toolCalls: [] }
      : { content: '', toolCalls: [{ id: 'x1', name: 'long', arguments: '{}' }] }
  })
  assert.equal(traceSession.ok, true)
  const resultTraces = traceSession.trace.filter((t) => t.kind === 'tool_result')
  assert.equal(resultTraces.length, 1)
  assert.equal(resultTraces.every((t) => !t.truncated), true, '默认 trace 无 truncated:true')
})

test('OS-320a 验收点 3：read_context(scope=facts) 顶层 planSteps/addressMap/infoGap/tricks，带 from/to 只回区间拍', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320a-facts', name: '事实按需', version: 1,
      stages: [
        { id: 'S3.5', label: '视角', score: 'none', role: 'editor', prompt: '定视角' },
        { id: 'S4', label: '拍表', score: 'none', role: 'editor', prompt: '排拍' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '定调' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
      ]
    }
    let factsNoRange = null
    let factsRange = null
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S3.5') return { content: JSON.stringify(STAGE_JSON['S3.5']), toolCalls: [] }
      if (stageId === 'S4') return { content: JSON.stringify(STAGE_JSON.S4), toolCalls: [] }
      if (stageId === 'S4.8') {
        return { content: JSON.stringify({ arc: '收住', voice: '克制', beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写', context: '承接' }] }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        const factsMsgs = toolMsgs.filter((m) => m.name === 'read_context')
        if (factsMsgs.length === 0) return { content: '', toolCalls: [{ id: 'f1', name: 'read_context', arguments: '{"scope":"facts"}' }] }
        if (factsMsgs.length === 1) {
          factsNoRange = JSON.parse(factsMsgs[0].content)
          return { content: '', toolCalls: [{ id: 'f2', name: 'read_context', arguments: '{"scope":"facts","from":2,"to":3}' }] }
        }
        if (!toolMsgs.some((m) => m.name === 'check_draft')) {
          return { content: '', toolCalls: [{ id: 'c1', name: 'check_draft', arguments: JSON.stringify({ text: '1、\n\n她把门打开。' }) }] }
        }
        factsRange = JSON.parse(factsMsgs[1].content)
        return { content: '1、\n\n她把门打开。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-f.md', hash: 'h' }),
      writeTransparency: async () => ({ ref: '001-f.透明交付.md' })
    }
    const out = await runWorkflow({
      root, bookId: 'os320a-facts', input: { idea: '撤离' }, definition,
      llm: async () => '{}', agentComplete, craft, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.ok(factsNoRange && factsRange, '两次 read_context(scope=facts) 都真的被调用')
    assert.deepEqual(factsNoRange.planSteps, PLAN_STEPS, '顶层 planSteps 五条全部可读')
    assert.equal(factsNoRange.planSteps.length, 5)
    assert.deepEqual(factsNoRange.addressMap, STAGE_JSON['S3.5'].addressMap)
    assert.deepEqual(factsNoRange.infoGap, STAGE_JSON['S3.5'].infoGap)
    assert.deepEqual(factsNoRange.tricks, STAGE_JSON['S3.5'].tricks)
    assert.equal(factsNoRange.access, 'read')
    assert.equal(factsNoRange.from, 'read_context')
    assert.ok(factsNoRange.source, '收据带 source')
    assert.equal(factsNoRange.beats.beats.length, 12, '没给区间回全量拍表')
    assert.deepEqual(factsRange.beats.beats.map((b) => b.i), [2, 3], '给了 from/to 只回区间内拍')
    assert.deepEqual(factsRange.planSteps, PLAN_STEPS, '区间查询也带顶层 planSteps')
  })
})

test('OS-320a 验收点 4：18 节委派逐字等于 renderRequirementTemplate 结果，无 {{ 残留', async () => {
  const prompts = []
  await withRoot(async (root) => {
    const inner = stubLlm()
    const llm = async (prompt, stageId, maxTokens) => {
      if (stageId === 'S5') prompts.push(String(prompt))
      return inner(prompt, stageId, maxTokens)
    }
    const out = await runWorkflow({ root, bookId: 'os320a-tpl', input: { idea: '撤离' }, llm, craft, thresholds: { maxRounds: 1, maxAttempts: 1 } })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
  })
  assert.equal(prompts.length, 18, '18 节各发一次')
  for (let i = 0; i < prompts.length; i += 1) {
    const prompt = prompts[i]
    const marker = '【任务】\n'
    const delegation = prompt.slice(prompt.lastIndexOf(marker) + marker.length)
    const head = delegation.match(/【写手任务 第 (\d+)\/(\d+) 节】覆盖拍 (\d+)–(\d+)/u)
    assert.ok(head, '第 ' + (i + 1) + ' 节首行正则匹配：' + delegation.slice(0, 80))
    const targetNote = '，把这一节写成一小段能读下去的正文；分量交给这一拍的塑造意义决定。'
    assert.ok(delegation.includes(targetNote), '第 ' + (i + 1) + ' 节只有正向的量提示，无字数数字')
    assert.equal(/参考约|全篇目标|个汉字/u.test(delegation), false, '委派不含字数指令')
    const expected = renderRequirementTemplate(WRITER_SECTION_TEMPLATE, {
      part: Number(head[1]), total: Number(head[2]), from: Number(head[3]), to: Number(head[4]), targetNote, hint: ''
    })
    assert.equal(delegation, expected, '第 ' + (i + 1) + ' 节委派逐字等于模板渲染')
    assert.equal(delegation.includes('{{'), false, '第 ' + (i + 1) + ' 节无残留占位符')
  }
})

// ── OS-320d：续跑不丢——输入合并＋partial 落透明包/process＋跨次合并 ─────────────

const OS320D_EDITOR_JSON = JSON.stringify({
  arc: '先松后紧',
  voice: '克制',
  plan: { shape: '一口气收住', exit: '收在关门的动作上', beats: [{ i: 1, share: '一成', mood: '压着', transition: '动作接', close: '收在手上', blank: '不写心理' }] },
  rubric: ['物证先于情绪'],
  motifs: [{ item: '钥匙', turn: '从摆设变成判决' }],
  beats: [{ i: 1, treatment: '陈述', feel: '憋屈压在动作里', purpose: '立住人物', note: '写手上的动作', context: '留钩子' }]
})
const OS320D_SEC = { 1: '首次正文标记：她把钥匙放在桌上。', 2: '续跑正文标记：她把门关上。' }

function os320dDefinition(sections = 2) {
  return {
    spec: 'openstory.workflow-def@1',
    id: 'os320d-resume',
    name: 'OS-320d 续跑',
    onError: 'stop',
    stages: [
      { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', skills: ['story-craft'], prompt: '定调，只输出 JSON' },
      { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections, skills: ['prose-craft'], prompt: '写' },
      { id: 'S6', label: '归档', score: 'none', prompt: '只输出 JSON：{"archive":"第一章"}' }
    ]
  }
}

function os320dAgentComplete() {
  return async ({ stageId, messages }) => {
    const toolNames = (Array.isArray(messages) ? messages : []).filter((m) => m && m.role === 'tool').map((m) => m.name)
    // 一致性校对那一步交空串：不产生额外预算读数，也不编内容。
    if (stageId === 'S4.8.check') return { content: '', toolCalls: [] }
    if (stageId === 'S4.8') {
      if (!toolNames.includes('recall_persona')) {
        return { content: '', toolCalls: [
          { id: 'e1', name: 'recall_persona', arguments: JSON.stringify({ query: '退租 账本', limit: 2 }) },
          { id: 'e2', name: 'persona_stance', arguments: JSON.stringify({ question: '该不该把账算清？' }) }
        ] }
      }
      if (!toolNames.includes('recall_knowledge')) {
        return { content: '', toolCalls: [{ id: 'e3', name: 'recall_knowledge', arguments: JSON.stringify({ query: '退租 押金' }) }] }
      }
      return { content: OS320D_EDITOR_JSON, toolCalls: [] }
    }
    if (stageId === 'S5') {
      const userText = String([...(Array.isArray(messages) ? messages : [])].reverse().find((m) => m && m.role === 'user')?.content || '')
      const match = userText.match(/第 (\d+)\/(\d+) 节/u)
      const part = match ? Number(match[1]) : 1
      if (!toolNames.includes('read_context')) {
        return { content: '', toolCalls: [{ id: 'w' + part + 'a', name: 'read_context', arguments: '{"scope":"order"}' }] }
      }
      if (!toolNames.includes('check_draft')) {
        return { content: '', toolCalls: [{ id: 'w' + part + 'b', name: 'check_draft', arguments: JSON.stringify({ text: OS320D_SEC[part] || '' }) }] }
      }
      return { content: part + '、\n\n' + (OS320D_SEC[part] || ('第' + part + '节正文。')), toolCalls: [] }
    }
    return { content: '{}', toolCalls: [] }
  }
}

function os320dKnowledge() {
  return {
    libraries: async () => ({ ok: true, libraries: [{ id: 'kb-os320d', name: '测试库', enabled: true }] }),
    documents: async () => ({ ok: true, items: [{ libraryId: 'kb-os320d', documentRef: '退租常识.md', title: '退租常识', summary: '押金与凭证', tags: ['退租'] }] }),
    read: async () => ({ ok: true, text: '退租要点' })
  }
}

function os320dWriters(transparent, hashes = {}) {
  return {
    hashes,
    writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
    writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
  }
}

/** 预算恰好在 S5 两节写完之后耗尽：停在下一道 S6 之前，S5 产物与透明包已落。 */
function os320dBudget() {
  const s1 = '1、\n\n' + OS320D_SEC[1]
  const s2 = '2、\n\n' + OS320D_SEC[2]
  return Math.ceil(OS320D_EDITOR_JSON.length / 2) + Math.ceil(s1.length / 2) + Math.ceil(s2.length / 2)
}

function os320dRun(root, bookId, input, thresholds, transparent) {
  return runWorkflow({
    root,
    bookId,
    input,
    llm: async () => JSON.stringify({ archive: '第一章' }),
    agentComplete: os320dAgentComplete(),
    knowledge: os320dKnowledge(),
    craft,
    definition: os320dDefinition(),
    writers: os320dWriters(transparent),
    thresholds
  })
}

test('OS-320d §5.1：partial 后续跑用占位入参不覆盖原输入（idea/characters/style/literary）', async () => {
  const transparent = []
  await withRoot(async (root) => {
    const input = { idea: '原想法', characters: ['甲'], style: 'style-wangbuliao-baiyue', literary: { brief: '原需求' } }
    const first = await os320dRun(root, 'd-input', input, { maxRounds: 1, maxAttempts: 1, tokenBudget: os320dBudget() }, transparent)
    assert.equal(first.record.status, 'partial', JSON.stringify((first.record.events || []).slice(-3)))
    assert.ok(first.record.stages.find((s) => s.id === 'S5'), 'S5 两节已写，停在 S6 前')

    const second = await os320dRun(root, 'd-input', { idea: 'resume', characters: [], style: '', literary: '' }, { maxRounds: 1, maxAttempts: 1 }, transparent)
    assert.equal(second.record.status, 'done', JSON.stringify((second.record.events || []).slice(-3)))
    assert.equal(second.record.input.idea, '原想法', 'resume 占位 idea 不入库')
    assert.deepEqual(second.record.input.characters, ['甲'], '空数组不覆盖原人物')
    assert.equal(second.record.input.style, 'style-wangbuliao-baiyue', '空串不覆盖原文风')
    assert.equal(second.record.input.literary?.brief, '原需求', '空串不覆盖原文学需求')
    assert.ok(second.record.transparency.writer.sections.length >= 2, 'S5 即便被判 fresh 跳过，旧节也不丢')
  })
})

test('OS-320d §5.2：deadline/tokenBudget 停在 partial 也落 transparency 与 process（含透明包 md）', async () => {
  const transparent = []
  await withRoot(async (root) => {
    const out = await os320dRun(root, 'd-partial', { idea: '撤离', characters: ['甲'] }, { maxRounds: 1, maxAttempts: 1, tokenBudget: os320dBudget() }, transparent)
    assert.equal(out.record.status, 'partial')
    const tp = out.record.transparency
    assert.ok(tp, 'partial 也必须有 transparency')
    assert.equal(tp.version, 3)
    assert.deepEqual(tp.writer.sections.map((s) => Number(s.part)), [1, 2], '已写的两节都进了透明交付摘要')
    assert.ok(tp.editor.stageTraces.length >= 1, '主编轨迹也在')
    const proc = out.record.process
    assert.ok(proc, 'partial 也必须有 process')
    assert.equal(typeof proc.judgment, 'string', 'auditProcess 形状：judgment')
    assert.ok(Array.isArray(proc.findings), 'auditProcess 形状：findings')
    assert.equal(proc.agents.blueprint.writerSubagentSections, 2)
    assert.equal(transparent.length, 1, '已有 S5 产物→partial 也写出透明包 md')
    assert.match(transparent[0].md, /首次正文标记/u)
    assert.match(transparent[0].md, /续跑正文标记/u)
  })
})

test('OS-320d §5.3：续跑合并旧节/轨迹/人格与知识调用，透明包含旧节与续跑节', async () => {
  const transparent = []
  await withRoot(async (root) => {
    const first = await os320dRun(root, 'd-merge', { idea: '撤离', characters: ['甲'] }, { maxRounds: 1, maxAttempts: 1, tokenBudget: os320dBudget() }, transparent)
    assert.equal(first.record.status, 'partial')
    const firstTp = first.record.transparency
    const firstTurns = first.record.process.agents.blueprint.editorTurns
    assert.ok(firstTp.persona.calls.length >= 1, '首次起跑有作家人格调用')
    assert.ok(firstTp.knowledge.calls.length >= 1, '首次起跑有知识库调用')
    assert.ok(firstTp.editor.stageTraces.length >= 1)

    // 模拟首次运行产出的一个「续跑不会再写」的旧节：验证合并确实保住旧数据（新按 part 覆盖同 part）。
    const stored = structuredClone((await readRecord(root, 'd-merge')).record)
    stored.transparency.writer.sections.push({
      part: 99, total: 99, from: 12, to: 12,
      delegation: '首次独有指令XYZ：把钥匙收回抽屉', turns: 3, checks: 1,
      stats: { chars: 18, paras: [18], avgPara: 18 }, toolCalls: []
    })
    await writeRecord(root, 'd-merge', stored)

    const second = await runWorkflow({
      root, bookId: 'd-merge', input: { idea: 'resume', characters: [], style: '' },
      llm: async () => '{}', agentComplete: os320dAgentComplete(), knowledge: os320dKnowledge(),
      craft, definition: os320dDefinition(),
      // 让 S5 的正文产物判定为 stale→续跑重写全部节（否则 passedAndFresh 跳过，writerSession 为空）。
      writers: os320dWriters(transparent, { '001-未命名.md': 'stale-hash' }),
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(second.record.status, 'done', JSON.stringify((second.record.events || []).slice(-3)))
    const merged = second.record.transparency
    const parts = merged.writer.sections.map((section) => Number(section.part)).sort((a, b) => a - b)
    assert.deepEqual(parts, [1, 2, 99], '旧节（part 99）＋续跑新节都在，按 part 去重')
    assert.ok(merged.writer.sections.find((section) => section.part === 99).delegation.includes('首次独有指令XYZ'))
    assert.ok(merged.editor.stageTraces.length >= firstTp.editor.stageTraces.length, '旧主编轨迹不丢')
    assert.ok(second.record.process.agents.blueprint.editorTurns >= firstTurns, '轮次累计旧+新')
    assert.ok(merged.persona.calls.length >= firstTp.persona.calls.length, '人格调用不丢')
    assert.ok(merged.knowledge.calls.length >= firstTp.knowledge.calls.length, '知识库调用不丢')
    const lastMd = transparent[transparent.length - 1].md
    assert.match(lastMd, /首次独有指令XYZ/u, '透明包含旧节指令')
    assert.match(lastMd, /首次正文标记/u)
    assert.match(lastMd, /续跑正文标记/u)
    assert.match(lastMd, /第 1\/2 节/u)
    assert.match(lastMd, /第 2\/2 节/u)
  })
})

// ── OS-320c：真正的选题＋人格分析前置（topic / personaAnalysis / 强制人格工具） ───

/** OS-320c 集成桩共用的写手分支：每节自己读主编单切片、check_draft 自检后交正文。 */
function os320cWriterTurn({ toolMsgs, slices, body }) {
  const names = toolMsgs.map((m) => m.name)
  if (!names.includes('read_context')) {
    return { content: '', toolCalls: [{ id: 'o1', name: 'read_context', arguments: '{"scope":"order"}' }] }
  }
  if (!names.includes('check_draft')) {
    slices.push(JSON.parse(toolMsgs.find((m) => m.name === 'read_context').content))
    return { content: '', toolCalls: [{ id: 'c1', name: 'check_draft', arguments: JSON.stringify({ text: body }) }] }
  }
  return { content: body, toolCalls: [] }
}

test('OS-320c：选题 S0.5 产出 topic（五字段）进 record 与透明包，并随主编单下发', async () => {
  await withRoot(async (root) => {
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os320c-topic', input: { idea: '撤离' }, llm: stubLlm(), craft, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    const row = out.record.stages.find((s) => s.id === 'S0.5')
    assert.ok(row && row.status === 'passed', '选题是一段独立产出')
    assert.deepEqual(row.output.topic, STAGE_JSON['S0.5'], 'topic 五字段落盘')
    for (const key of ['title', 'angle', 'whyNow', 'reader', 'promise']) assert.ok(row.output.topic[key], '缺 topic.' + key)
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.topic, STAGE_JSON['S0.5'], '选题随主编单下发（写手每节可读）')
    assert.match(transparent[0].md, /### 题目与切口\n- \*\*题名\*\*：退还钥匙那天/u)
  })
})

test('OS-329：人格工具不再强制——真调了 persona_stance 才记 personaNote，进主编单/透明件附录/每节切片', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320c-persona', name: '选题＋人格笔记', version: 1,
      stages: [
        { id: 'S0.5', label: '选题', score: 'none', prompt: '只输出 JSON' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', split: 2, prompt: '定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 2, prompt: '写' }
      ]
    }
    const TOPIC = STAGE_JSON['S0.5']
    const NOTE = '她嫌那句解释太完整，让把话咽回去。'
    const INTENT = { why: '我看见一个人把屋子擦干净', thesis: '走的时候还想体面', cuts: ['深写三处动作'] }
    const beats = Array.from({ length: 12 }, (_, k) => ({
      i: k + 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写动作', context: '承接'
    }))
    const seen = { sawNudge: false, slices: [] }
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      const names = toolMsgs.map((m) => m.name)
      const lastUser = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
      const sawNudge = messages.some((m) => m.role === 'user' && String(m.content || '').includes('先看看她怎么看这件事'))
      if (sawNudge) seen.sawNudge = true
      if (stageId === 'S0.5') return { content: JSON.stringify(TOPIC), toolCalls: [] }
      if (stageId === 'S4.8') {
        const ranges = [...lastUser.matchAll(/只给第 (\d+)–(\d+) 拍/gu)]
        const range = ranges.length
          ? { from: Number(ranges[ranges.length - 1][1]), to: Number(ranges[ranges.length - 1][2]) }
          : { from: 1, to: 12 }
        const mine = beats.filter((b) => b.i >= range.from && b.i <= range.to)
        // 主编自己决定要不要问人格：这里模拟她真调了一次 persona_stance（没有 nudge 逼她）。
        if (!names.includes('persona_stance')) {
          return { content: '', toolCalls: [{ id: 'p1', name: 'persona_stance', arguments: JSON.stringify({ question: '走的时候要不要把话挑明？' }) }] }
        }
        return {
          content: JSON.stringify({
            arc: '先压后松', voice: '克制',
            ...(range.from === 1 ? { intent: INTENT, personaNote: NOTE } : {}),
            beats: mine
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S4.8.check') return { content: JSON.stringify({ fixes: [], summary: '无矛盾' }), toolCalls: [] }
      if (stageId === 'S5') return os320cWriterTurn({ toolMsgs, slices: seen.slices, body: '1、\n\n她把钥匙放在桌上。' })
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os320c-persona', input: { idea: '撤离' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.equal(seen.sawNudge, false, '不再用 nudge 强制调人格工具（人格是权重，不是打卡）')
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.deepEqual(rhythm.topic, TOPIC, '选题进主编单')
    assert.deepEqual(rhythm.intent, INTENT, 'intent 仍是第 1 发产出')
    assert.equal(rhythm.personaNote, NOTE, 'personaNote 只取第 1 发并合并进 rhythm')
    assert.equal(rhythm.personaAnalysis, undefined, '不再收四格 personaAnalysis')
    const tp = out.record.transparency.persona
    assert.ok(tp.calls.length >= 1 && tp.calls.some((c) => c.by === 'editor' && c.tool === 'persona_stance'), '人格工具真跑并记进 calls')
    assert.equal(tp.note, NOTE, 'record.transparency.persona.note 带 personaNote')
    const md = transparent[0].md
    assert.match(md, /### 作家人格（她是谁、怎么想）[\s\S]*?- \*\*她怎么看这篇（只记她改掉的写法）\*\*：她嫌那句解释太完整/u)
    assert.ok(md.indexOf('### 作家人格（她是谁、怎么想）') > md.indexOf('## 三、成品正文'), '人格退到附录（成品正文之后），主文不再露脸')
    assert.equal(seen.slices.length, 2, '两节各读一次切片')
    for (const slice of seen.slices) {
      assert.deepEqual(slice.topic, TOPIC, '写手切片含 topic')
      assert.equal(slice.personaNote, NOTE, '写手切片含 personaNote')
      assert.equal(slice.personaAnalysis, null, '旧字段保留为 null')
      assert.deepEqual(slice.intent, INTENT, '写手切片含 intent')
    }
  })
})

test('OS-329：人格包缺失（persona:nobody）不强制、不写人格节，流程照常 done', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1', id: 'os320c-no-persona', name: '缺包降级', version: 1,
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', split: 1, prompt: '定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, prompt: '写' }
      ]
    }
    const seen = { nudged: false, slices: [] }
    const agentComplete = async ({ stageId, messages }) => {
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (messages.some((m) => m.role === 'user' && String(m.content || '').includes('先看看她怎么看这件事'))) seen.nudged = true
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '先压后松', voice: '克制',
            // 即便模型写了假笔记，缺包时也必须被忽略。
            personaNote: '假笔记：缺包时也不该落盘',
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈', purpose: '立人', note: '写动作', context: '承接' }]
          }),
          toolCalls: []
        }
      }
      if (stageId === 'S5') return os320cWriterTurn({ toolMsgs, slices: seen.slices, body: '1、\n\n她把钥匙放在桌上。' })
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-未命名.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push({ ref, md }); return { ref: '001-未命名.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os320c-no-persona', input: { idea: '撤离', persona: 'nobody' },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(seen.nudged, false, '缺包不强制人格工具')
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.personaNote, undefined, '缺包不把假笔记写进主编单')
    const tp = out.record.transparency.persona
    assert.equal(tp.available, false)
    assert.equal(tp.calls.length, 0)
    assert.equal(tp.note, '')
    assert.equal(transparent[0].md.includes('她怎么看这篇（人格分析）'), false, '缺包不写人格分析节')
    assert.equal(seen.slices[0].personaAnalysis, null, '旧切片字段缺省给 null，不报错')
    assert.equal(seen.slices[0].personaNote, '', '切片 personaNote 缺省给空串')
  })
})

test('OS-320c runAgentSession.anyOf：集合内任一工具即满足；旧 tool / any 规则逐字不变', async () => {
  const tools = [{ name: 'read_persona', description: '', parameters: { type: 'object', properties: {} }, run: async () => ({ ok: true, text: '她怎么看' }) }]
  let turn = 0
  const complete = async ({ messages }) => {
    turn += 1
    const hasTool = messages.some((m) => m.role === 'tool' && m.name === 'read_persona')
    const nudged = messages.some((m) => m.role === 'user' && String(m.content || '').includes('请调一次'))
    if (hasTool) return { content: '交卷', toolCalls: [] }
    if (nudged) return { content: '', toolCalls: [{ id: 't1', name: 'read_persona', arguments: '{}' }] }
    return { content: '先不交', toolCalls: [] }
  }
  const res = await runAgentSession({
    complete, tools, maxTurns: 6,
    ensureTools: [{ key: 'pa', anyOf: ['persona_stance', 'read_persona'], nudge: '请调一次 read_persona' }]
  })
  assert.equal(res.ok, true)
  assert.equal(res.nudges, 1, '没用集合内工具时 nudge 一次')
  assert.ok(res.usedTools.includes('read_persona'))
  // 旧语义：any:true 只要用过任意工具就放行，不 nudge。
  let turnB = 0
  const completeB = async ({ messages }) => {
    turnB += 1
    if (messages.some((m) => m.role === 'tool')) return { content: '交卷', toolCalls: [] }
    return { content: '', toolCalls: [{ id: 't2', name: 'read_persona', arguments: '{}' }] }
  }
  const resB = await runAgentSession({
    complete: completeB, tools, maxTurns: 6,
    ensureTools: [{ key: 'ctx', any: true, nudge: '请调工具' }]
  })
  assert.equal(resB.ok, true)
  assert.equal(resB.nudges, 0, '旧 any:true 行为未变')
  // 旧语义：tool:'name' 只认指定工具。
  const completeC = async ({ messages }) => {
    if (messages.some((m) => m.role === 'tool' && m.name === 'read_persona')) return { content: '交卷', toolCalls: [] }
    return { content: '', toolCalls: [{ id: 't3', name: 'read_persona', arguments: '{}' }] }
  }
  const resC = await runAgentSession({
    complete: completeC, tools, maxTurns: 6,
    ensureTools: [{ key: 'check', tool: 'check_draft', nudge: '请调 check_draft' }]
  })
  assert.equal(resC.ok, true)
  assert.ok(resC.nudges >= 1, '旧 tool 规则仍按指定名字判定')
})

// ── OS-320e：check_draft 降为可选观察 ────────────────────────────────────────
test('OS-320e：S5 写手不调 check_draft 也能交稿——ensureTools 只保留取上下文，不再强制自检', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os320e-no-check',
      name: '不强制自检',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '成稿', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], prompt: '写' }
      ]
    }
    const calls = []
    const agentComplete = async ({ stageId, messages }) => {
      calls.push({ stageId, messages: structuredClone(messages) })
      if (stageId === 'S4.8') {
        return {
          content: JSON.stringify({
            arc: '松到紧', voice: '克制', rubric: ['物证先于情绪'],
            beats: [{ i: 1, treatment: '陈述', feel: '憋屈压在动作里', purpose: '立住人物', note: '写动作', context: '开场' }]
          }),
          toolCalls: []
        }
      }
      // 写手：第 1 发取上下文，第 2 发直接交正文——全程不碰 check_draft。
      if (!messages.some((m) => m.role === 'tool')) {
        return { content: '', toolCalls: [{ id: 'w1', name: 'read_context', arguments: '{"scope":"order"}' }] }
      }
      return { content: '1、\n\n她把旧号纸折好，塞回包里。', toolCalls: [] }
    }
    const out = await runWorkflow({
      root, bookId: 'os320e-nocheck', input: { idea: '撤离' },
      llm: async () => '{}', agentComplete, craft, definition,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    const s5Calls = calls.filter((c) => c.stageId === 'S5')
    assert.equal(s5Calls.length, 2, '取上下文 1 发 + 交正文 1 发；旧强制 check_draft 会多一次 nudge 回合')
    const msgs = s5Calls.flatMap((c) => c.messages)
    const toolMsgs = msgs.filter((m) => m.role === 'tool')
    assert.ok(toolMsgs.some((m) => m.name === 'read_context'), '取上下文的 any 规则仍在')
    assert.equal(toolMsgs.some((m) => m.name === 'check_draft'), false, '写手没有调用 check_draft')
    const userText = msgs.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
    assert.equal(userText.includes('交稿前请先调用 check_draft'), false, '没有 S5 ensureTools 的强制自检 nudge')
    // 注：委派模板那句也已于 OS-320e 收尾改成正向观察（「可以调 check_draft 看一眼读数（只作观察，不设门槛）」）。

    const sys = msgs.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n')
    assert.match(sys, /只作观察，不设通过门槛/u, '写手工作方式改成正向观察口径')
    assert.equal(/通过后才交/u.test(sys), false)
  })
})

/* ── OS-326：作者参数面板（人称起点定死＋四个指数；温度由运行时换算并逐节微调）────────── */

test('OS-326：参数面板进主编与写手提示词；写手逐节温度随拍子与指数动态变化，透明包可核对', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'params-panel',
      name: '参数面板',
      stages: [
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', thinkingEffort: 'high', temperature: 0.5, prompt: '为主编单定调，只输出 JSON' },
        { id: 'S5', label: '写手', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 2, skills: ['prose-craft'], temperature: 1.1, prompt: '写' }
      ]
    }
    const beats = Array.from({ length: 12 }, (_, k) => ({
      i: k + 1,
      treatment: k < 6 ? '深入' : '留白',
      feel: '压在动作里',
      purpose: '推进',
      note: '写动作',
      context: '接前文'
    }))
    const calls = []
    const agentComplete = async ({ stageId, messages, temperature }) => {
      calls.push({ stageId, temperature, messages: structuredClone(messages) })
      if (stageId === 'S4.8') {
        return { content: JSON.stringify({ arc: '先紧后松', voice: '克制', rubric: ['物证先出现', '动作替情绪', '结尾收住'], beats }), toolCalls: [] }
      }
      if (stageId === 'S5') return { content: '1、\n\n她把碗放下。', toolCalls: [] }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-参数.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push(md); return { ref: '001-参数.透明交付.md' } }
    }
    const params = { person: 'third-limited', seriousness: 80, divergence: 70, restraint: 60, pace: 40, segment: 50 }
    const out = await runWorkflow({
      root, bookId: 'params-run',
      input: { idea: '测试', params },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-5)))
    assert.deepEqual(out.record.input.params, params, '作者参数随编排态落盘')

    const editorCall = calls.find((c) => c.stageId === 'S4.8')
    const editorText = JSON.stringify(editorCall.messages)
    assert.match(editorText, /【作者参数（起点定死，全篇照此）】/u, '主编要读到作者参数面板')
    assert.match(editorText, /人称：第三人称限知/u)
    assert.match(editorText, /由这一项定死，不随温度或段落变化/u)
    assert.match(editorText, /严肃指数 80\/100/u)
    assert.equal(editorCall.temperature, 0.44, '主编温度＝0.5＋指数偏移 -0.058，取两位')

    const writerCalls = calls.filter((c) => c.stageId === 'S5')
    const callOfSection = (part) => writerCalls.find((c) => JSON.stringify(c.messages).includes(`第 ${part}/2 节`))
    const section1Call = callOfSection(1)
    const section2Call = callOfSection(2)
    assert.ok(section1Call && section2Call, '两节各有写手会话')
    const writerText = JSON.stringify(section1Call.messages)
    assert.match(writerText, /人称：第三人称限知/u, '写手同样读到起点定死的人称')
    assert.match(writerText, /发散指数 70\/100/u)
    // 偏移 -0.058：基准 1.042；第 1 节全「深入」→ +0.144，第 2 节全「留白」→ -0.144
    assert.ok(Math.abs(section1Call.temperature - 1.19) < 0.011, '深入节升温：' + section1Call.temperature)
    assert.ok(Math.abs(section2Call.temperature - 0.9) < 0.011, '留白节降温：' + section2Call.temperature)
    assert.ok(section1Call.temperature > section2Call.temperature, '同一写手段逐节温度必须真的不同')

    const sections = out.record.transparency.writer.sections
    assert.deepEqual(sections.map((s) => s.temperature), [section1Call.temperature, section2Call.temperature], 'record.transparency 记下每节温度')
    assert.equal(out.record.transparency.params.person, 'third-limited')
    // OS-329：作者参数压成「大纲」起首的一行，不再单开「〇、」一章。
    assert.match(transparent[0], /## 一、剧情灵感大纲\n\n> 作者参数（起点定死）：第三人称限知｜严肃指数 80｜发散指数 70｜克制指数 60｜推进指数 40/u)
    assert.match(transparent[0], /本节温度 1\.19/u)
    assert.match(transparent[0], /本节温度 0\.9/u)
  })
})

test('OS-326：坏参数形状不拦流水线——按默认值跑并记 warn；无 params 时默认人称第一人称', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'params-bad',
      name: '参数兜底',
      stages: [{ id: 'S0', label: '初定', score: 'none', prompt: '只输出 JSON：{"brief":"ok"}' }]
    }
    const out = await runWorkflow({
      root, bookId: 'params-bad',
      input: { idea: '测试', params: { person: 'god', seriousness: 120 } },
      llm: async () => '{"brief":"ok"}', craft, definition,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done')
    assert.equal(out.record.input.params.person, 'first', '坏参数回默认第一人称')
    assert.equal(out.record.input.params.seriousness, 50)
    assert.ok((out.record.events || []).some((e) => e.kind === 'warn' && /作者参数形状不对/u.test(String(e.detail || ''))), '坏参数要留 warn，不静默吞')
  })
})

/* ── OS-327／OS-329：选题先「种子→扩散→收束」，分岔进 S0.5 提示与后续阶段、透明件最前 ──────── */

test('OS-327／OS-329：种子→扩散 5 条→收束；分岔进透明件最前；rhythm.topic 取到真正题名', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'explore-panel',
      name: '分岔',
      stages: [
        { id: 'S0.5', label: '选题', score: 'none', prompt: '摆开走向再选题' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', temperature: 0.5, split: 1, prompt: '出主编单' },
        { id: 'S5', label: '写手', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], temperature: 1.1, prompt: '写' }
      ]
    }
    const seed = '那句「我从不向弱者出手」还没落地，剑先碎了一地'
    const explore = [
      { id: 'A', move: '换主角身份', take: '主角是磨剑房的杂役', spark: '她蹲下去捡碎片时，断面还带着她早上磨过的那道亮', chain: '也许主角是磨剑房的杂役，而当时恰巧她手里有漆；这样写的好处在于不用打赢也能翻案；要考虑的细节有账册与漆钱。' },
      { id: 'B', move: '逆向幌子', take: '对手的剑本来就是水货', spark: '剑从剑尖到剑柄一节一节裂开，像有人从里面数着节拍掰断', chain: '也许这把剑三年前就裂了，而当时恰巧没人肯说；这样写的好处在于剑碎不是阴谋，是瞒了三年；要考虑的细节有漆的来源与磨剑房账册。' }
    ]
    const pick = {
      chosen: 'B',
      why: '最亮的一下是剑像被数着节拍掰断；情理上它瞒了三年，比她递呈单更冷',
      merged: [{ from: 'A', what: '她捡碎片时认出自己早上磨过的那道亮' }],
      nearMiss: [{ id: 'A', why: '还是常见的外门弟子逆袭' }]
    }
    const topic = { title: '剑裂在第七寸', angle: '从台上那声脆响切进去', whyNow: '想写一个不靠赢的人', reader: '看武侠也看职场的人', promise: '看清一次当众碎掉的体面' }
    const intent = { why: '这篇想写不靠赢也能把名字要回来', thesis: '有些碎不是塌，是终于露出来', cuts: ['深写台上一瞬', '一笔带过宗门规矩', '不写复仇'] }
    const calls = []
    const agentComplete = async ({ stageId, temperature, messages }) => {
      calls.push({ stageId, temperature, messages: structuredClone(messages) })
      if (stageId === 'S0.5') return { content: JSON.stringify({ seed, explore, pick, topic, intent }), toolCalls: [] }
      if (stageId === 'S4.8') return { content: JSON.stringify({ arc: '先紧后松', voice: '克制', rubric: ['物证先出现', '动作替情绪', '结尾收住'], beats: [{ i: 1, treatment: '深入', feel: '憋', purpose: '立处境', note: '写碎声', context: '接前' }] }), toolCalls: [] }
      if (stageId === 'S5') return { content: '1、\n\n剑断的时候，她先把台下的名字看了一遍。', toolCalls: [] }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-断剑.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push(md); return { ref: '001-断剑.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'explore-run',
      input: { idea: '断剑', params: { person: 'third-limited', divergence: 80 } },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))

    const s05Text = JSON.stringify(calls.find((c) => c.stageId === 'S0.5').messages)
    assert.match(s05Text, /先找题目里最扎你的一下/u, 'S0.5 先找种子再扩散')
    assert.match(s05Text, /发散指数 80\/100/u, '发散指数进 S0.5 提示')
    assert.match(s05Text, /扩散出 5 条互不相同的走向/u, '发散 80 → 摆 5 条（3–5 上限）')
    assert.match(s05Text, /spark 最亮的那一下/u)
    assert.match(s05Text, /读者定位不能当否决票/u)

    const editorText = JSON.stringify(calls.find((c) => c.stageId === 'S4.8').messages)
    assert.match(editorText, /【选题前的分岔/u, '主编段读得到 S0.5 摆过的走向')
    assert.match(editorText, /种子：那句「我从不向弱者出手」还没落地/u)
    assert.match(editorText, /B｜逆向幌子【选中】/u)
    assert.match(editorText, /A｜换主角身份/u)
    assert.match(editorText, /最亮的一下：剑从剑尖到剑柄一节一节裂开/u)
    assert.match(editorText, /从别的走向吸进来的亮点：A 的 她捡碎片时认出自己早上磨过的那道亮/u)
    assert.match(editorText, /没走它：还是常见的外门弟子逆袭/u)

    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.topic.title, '剑裂在第七寸', 'rhythm.topic 是真正的题名对象，不再多包一层')
    assert.equal(rhythm.intent.thesis, '有些碎不是塌，是终于露出来', 'S0.5 的立意沿用进主编单')

    const tp = out.record.transparency
    assert.equal(tp.topic.title, '剑裂在第七寸', '透明包记录选题')
    assert.equal(tp.explore.candidates.length, 2, '透明包记录摆开的走向')
    assert.equal(tp.explore.seed, seed, '透明包记录种子')
    assert.equal(tp.explore.pick.chosen, 'B')
    assert.equal(tp.explore.pick.merged[0].from, 'A')
    assert.equal(tp.explore.pick.nearMiss[0].id, 'A')
    const md = transparent[0]
    const at = md.indexOf('### 先摆开，再选（分岔）')
    assert.ok(at > 0 && at < md.indexOf('## 二、逐拍细单（剧情细节）'), '分岔在逐拍细单之前（先看怎么想）')
    assert.ok(md.indexOf('### 种子（题目里最扎我的一下）') > 0)
    assert.match(md, /\*\*B｜逆向幌子（选中）\*\*/u)
    assert.match(md, /- \*\*最亮的一下\*\*：剑从剑尖到剑柄一节一节裂开/u)
    assert.match(md, /也许这把剑三年前就裂了/u, '思考链原样进透明件')
    assert.match(md, /### 收束（选了哪条、吸了哪几点）/u)
    assert.match(md, /- \*\*为什么选 B\*\*/u)
    assert.match(md, /- \*\*从别的走向吸进来的亮点\*\*：A 的 她捡碎片时认出自己早上磨过的那道亮/u)
    assert.match(md, /- \*\*没走它\*\*：A：还是常见的外门弟子逆袭/u)
    assert.match(md, /### 题目与切口\n- \*\*题名\*\*：剑裂在第七寸/u, '题名/切口进大纲')
  })
})

test('OS-329：作者参与分岔（ideation 注入 S0.5、透明件标作者选定）；场面/心里按时机进拍单与切片、进关键场面；一致性校对可改 stage/inner', async () => {
  await withRoot(async (root) => {
    const definition = {
      spec: 'openstory.workflow-def@1',
      id: 'os329-ideation-stage',
      name: '交互式分岔＋场面心里',
      stages: [
        { id: 'S0.5', label: '选题', score: 'none', prompt: '沿作者选定的灵感写实' },
        { id: 'S4.8', label: '主编单', score: 'none', role: 'editor', temperature: 0.5, split: 1, prompt: '出主编单' },
        { id: 'S5', label: '写手', score: 'none', role: 'writer', order: 'S4.8.rhythm', sections: 1, skills: ['prose-craft'], temperature: 1.1, prompt: '写' }
      ]
    }
    const ideation = {
      label: 'C 活剑靶',
      direction: '主角是外门唯一没开脉的活剑靶，被当试剑石用了七年，身上每一道疤都是别人的名字；碎剑后她撕开前襟指着最新那道疤：上一剑，也是你。',
      notes: '多点心里话：主角的吐槽、盘算、害怕，以及对手心里的轻蔑与高傲，写得看得见。'
    }
    const TOPIC = { title: '第七年试剑', angle: '从台上那道新疤切进去', whyNow: '想写一个把弱摊开成物证的人', reader: '看女频也看爽文的人', promise: '看一个人把自己受过的每一剑当众认领', setting: { place: '青岚宗外门比试台', year: '入宗第七年', era: '门派按签试剑的年月' } }
    const INTENT = { why: '这一篇想写：弱不是形容词，是可数的', thesis: '他们每试一剑，都替我记了一次名字', cuts: ['深写台上一瞬', '一笔带过七年', '不写和解'] }
    const explore = [{ id: 'A', move: '换主角身份', take: '活剑靶', spark: '她撕开前襟，指着那道还没结痂的新疤：上一剑，也是你', chain: '也许主角七年只做一件事——站在那儿让人试剑；而当时恰巧她记住了每一剑；好处在于弱变成可数的物证；要落的细节有黑布、药渣、新疤。', source: 'user' }]
    const pick = { chosen: 'A', why: '最亮的是她把新疤指给对方看；情理是她记得每一剑', merged: [], nearMiss: [] }
    const beats = [
      { i: 1, treatment: '深入', feel: '憋', purpose: '立处境', note: '台上立定', context: '接抽签', stage: '台下一千多双眼睛，鼓声停在那句“从不向弱者出手”上', inner: '首席心里在想：又一个来凑数的外门', anchor: '墙上一块木牌记着宗门第几条规矩，香插在台角铜炉里', appearance: '素色修服，袖口磨得发白，草鞋踩在土上', bridge: '执事翻名册的指尖停在那一格，台下才静下来' },
      { i: 2, treatment: '陈述', feel: '解气', purpose: '反转', note: '撕开前襟', context: '接碎剑', stage: '', inner: '', anchor: '', appearance: '', bridge: '' }
    ]
    const calls = []
    const slices = []
    const agentComplete = async ({ stageId, messages }) => {
      calls.push({ stageId, messages: structuredClone(messages) })
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (stageId === 'S0.5') return { content: JSON.stringify({ seed: '新疤', explore, pick, topic: TOPIC, intent: INTENT }), toolCalls: [] }
      if (stageId === 'S4.8') {
        return { content: JSON.stringify({ arc: '先压后炸', voice: '冷', personaNote: '', concepts: [{ term: '靶', beat: 1, impression: '被宗门当试剑石用了七年的外门弟子', method: '一眼可见的物象' }], plan: { shape: '两拍收住', exit: '停在疤上', beats: [{ i: 1, share: '一半', mood: '压着', transition: '动作接', close: '停在疤上', blank: '不写七年' }, { i: 2, share: '一半', mood: '炸开', transition: '声音接', close: '停在台下安静', blank: '不写和解' }], parts: [{ from: 1, to: 2, function: '立处境再翻', turn: '压→炸', handoff: '停在疤上' }] }, rubric: ['每道疤都有来处'], motifs: [], beats }), toolCalls: [] }
      }
      if (stageId === 'S4.8.check') {
        return { content: JSON.stringify({ fixes: [{ i: 2, field: 'inner', why: '拍 1 给了首席的轻蔑，拍 2 碎剑时要接住他的心里落差', to: '首席心里那点轻蔑卡在喉咙里：她怎么会有他上次的剑气' }, { i: 2, field: 'appearance', why: '拍 1 已经给过素色修服和草鞋，拍 2 不许换装再描一遍', to: '她仍是那身素色修服，袖口磨白的地方被她攥在手里' }], summary: '补一处心里，修一处亮相复读' }), toolCalls: [] }
      }
      if (stageId === 'S5') {
        if (!toolMsgs.some((m) => m.name === 'read_context')) {
          return { content: '', toolCalls: [{ id: 'r1', name: 'read_context', arguments: '{"scope":"order"}' }] }
        }
        slices.push(JSON.parse(toolMsgs.find((m) => m.name === 'read_context').content))
        return { content: '1、\n\n台下一千多双眼睛。', toolCalls: [] }
      }
      return { content: '{}', toolCalls: [] }
    }
    const transparent = []
    const writers = {
      hashes: {},
      writeChapter: async () => ({ ref: '001-活剑靶.md', hash: 'h' }),
      writeTransparency: async (ref, md) => { transparent.push(md); return { ref: '001-活剑靶.透明交付.md' } }
    }
    const out = await runWorkflow({
      root, bookId: 'os329-run',
      input: { idea: '断剑', ideation, params: { person: 'first', divergence: 90 } },
      llm: async () => '{}', agentComplete, craft, definition, writers,
      thresholds: { maxRounds: 1, maxAttempts: 1 }
    })
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-4)))
    assert.deepEqual(out.record.input.ideation, ideation, 'ideation 随编排态落盘')

    // 1）S0.5：只注入作者方向与补充细节，不再摆别的候选
    const s05Text = JSON.stringify(calls.find((c) => c.stageId === 'S0.5').messages)
    assert.match(s05Text, /【作者已参与分岔（交互式；这条必须走，不换赛道）】/u)
    assert.match(s05Text, /作者选定的灵感：主角是外门唯一没开脉的活剑靶/u)
    assert.match(s05Text, /作者补充的细节（必须落进去）：多点心里话/u)
    assert.equal(s05Text.includes('扩散出 5 条'), false, '作者已选时不重新摆开候选')

    // 2）S4.8：不再强制调人格工具；拍单收 stage/inner，可选字段没被裁掉
    const s48calls = calls.filter((c) => c.stageId === 'S4.8')
    assert.equal(s48calls.length, 1, 'S4.8 主调用一次（split=1）')
    assert.equal(JSON.stringify(s48calls[0].messages).includes('先看看她怎么看这篇'), false, '没有强制人格的 nudge')
    const rhythm = out.record.stages.find((s) => s.id === 'S4.8').output.rhythm
    assert.equal(rhythm.beats[0].stage, beats[0].stage, 'stage 保留在主编单')
    assert.equal(rhythm.beats[0].inner, beats[0].inner, 'inner 保留在主编单')
    assert.equal(rhythm.beats[0].anchor, beats[0].anchor, 'anchor 保留在主编单')
    assert.equal(rhythm.beats[0].appearance, beats[0].appearance, 'appearance 保留在主编单')
    assert.equal(rhythm.beats[0].bridge, beats[0].bridge, 'bridge 保留在主编单')
    assert.equal(rhythm.consistency.applied[0].field, 'inner', '一致性校对允许改 inner')
    assert.equal(rhythm.consistency.applied[1].field, 'appearance', '一致性校对允许改 appearance')
    assert.equal(rhythm.beats[1].inner, '首席心里那点轻蔑卡在喉咙里：她怎么会有他上次的剑气', '校对后的 inner 落进主编单')
    assert.equal(rhythm.beats[1].appearance, '她仍是那身素色修服，袖口磨白的地方被她攥在手里', '校对后的 appearance 落进主编单')

    // 3）写手切片读到五样可选手法（OS-329＋OS-330）
    assert.equal(slices.length, 1)
    assert.equal(slices[0].beats[0].stage, beats[0].stage, '切片带 stage')
    assert.equal(slices[0].beats[0].inner, beats[0].inner, '切片带 inner')
    assert.equal(slices[0].beats[0].anchor, beats[0].anchor, '切片带 anchor')
    assert.equal(slices[0].beats[0].appearance, beats[0].appearance, '切片带 appearance')
    assert.equal(slices[0].beats[0].bridge, beats[0].bridge, '切片带 bridge')
    assert.equal(slices[0].beats[1].stage, '', '没给的拍保持空，不硬凑')
    assert.equal(slices[0].personaNote, '', '没用上人格工具就没有 personaNote')

    // 4）透明件：作者参与分岔在最前；背景锚与关键落笔进大纲；逐拍细单带五样手法
    const tp = out.record.transparency
    assert.equal(tp.explore.user.label, 'C 活剑靶')
    assert.equal(tp.explore.user.notes, ideation.notes)
    const md = transparent[0]
    const atUser = md.indexOf('### 作者参与分岔（交互式）')
    assert.ok(atUser > 0 && atUser < md.indexOf('### 先摆开，再选（分岔）'), '作者参与写在分岔最前')
    assert.match(md, /- \*\*作者选定\*\*：C 活剑靶/u)
    assert.match(md, /- \*\*作者补充的细节\*\*：多点心里话/u)
    assert.match(md, /\*\*A｜换主角身份（选中）（作者选定）\*\*/u)
    assert.match(md, /### 新概念首现（讲法清单）/u)
    assert.match(md, /- \*\*靶\*\*｜拍 1｜被宗门当试剑石用了七年的外门弟子｜手法：一眼可见的物象/u)
    assert.match(md, /- \*\*背景锚\*\*：地点 青岚宗外门比试台｜年头 入宗第七年/u)
    assert.match(md, /### 关键落笔（先看这几拍）/u)
    assert.match(md, /- \*\*拍 1 · 深入\*\*：背景锚：墙上一块木牌/u)
    assert.match(md, /人物亮相：素色修服，袖口磨得发白/u)
    assert.match(md, /铺垫衔接：执事翻名册的指尖停在那一格/u)
    assert.match(md, /- \*\*拍 2 · 陈述\*\*：[\s\S]*心里：首席心里那点轻蔑卡在喉咙里/u)
    assert.match(md, /  - 背景锚：墙上一块木牌/u, '逐拍细单带背景锚')
    assert.match(md, /  - 人物亮相：素色修服，袖口磨得发白/u, '逐拍细单带人物亮相')
    assert.match(md, /  - 铺垫衔接：执事翻名册的指尖停在那一格/u, '逐拍细单带铺垫衔接')
    assert.match(md, /  - 场面：台下一千多双眼睛/u, '逐拍细单带场面')
    assert.match(md, /  - 心里：首席心里在想：又一个来凑数的外门/u, '逐拍细单带心里')
  })
})

test('OS-330：默认定义把背景锚/人物亮相/铺垫写成先判时机的可选手法，不进每拍必填', async () => {
  const s05 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S0.5').prompt
  const s48 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S4.8').prompt
  const s5 = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'S5').prompt
  assert.match(s05, /`setting`（背景锚/u, 'S0.5 落背景锚种子：地点/年头/世道')
  assert.match(s05, /"setting":\{/u, 'S0.5 JSON 带 setting')
  assert.match(s48, /再判铺垫与亮相（OS-330）/u)
  assert.match(s48, /逐拍给出十件东西（前五件必填，后五件只在该放的那一拍填）/u)
  for (const key of ['anchor', 'appearance', 'bridge']) {
    assert.match(s48, new RegExp(`"${key}"`, 'u'), 'S4.8 JSON 带 ' + key)
    assert.match(s5, new RegExp(`「${key === 'anchor' ? '背景锚' : key === 'appearance' ? '人物亮相' : '铺垫／衔接'}」`, 'u'), 'S5 知道 ' + key)
  }
  assert.match(s48, /可选手法：开篇没到就别先摆设定/u, '不把背景锚写成每拍必填')
})

test('OS-331：中文文法正向 skill 与信息链/视角差资产接进主编与写手，概念首现进清单', () => {
  const stage = (id) => DEFAULT_WORKFLOW.stages.find((item) => item.id === id)
  const s35 = stage('S3.5').prompt
  const s4 = stage('S4').prompt
  const s48 = stage('S4.8')
  const s5 = stage('S5')
  assert.ok(s48.skills.includes('prose-craft'), '主编挂中文文法正向规范')
  assert.ok(s48.skills.includes('story-craft'), '主编挂信息揭示四手法')
  assert.ok(s48.skills.includes('story-craft'), '主编挂开场画面律')
  assert.ok(s5.skills.includes('prose-craft'), '写手按文法规范执行')
  assert.match(s35, /新概念也算实体/u, '称呼映射含规矩/身份/场域')
  assert.match(s35, /读者此刻缺什么/u, '信息差账本写读者缺什么')
  assert.match(s4, /firstMention/u, '拍表给 Fact readerCognition 标首现')
  assert.match(s4, /supplementNeeded/u, '拍表标还差补叙')
  assert.match(s48.prompt, /新概念首现（OS-331）/u)
  assert.match(s48.prompt, /"concepts":\[/u)
  assert.match(s48.prompt, /这是哪一种宗门、今天为什么比剑、比试结果对双方意味着什么/u)
  assert.match(s5.prompt, /prose-craft 的文法规范/u)
  assert.match(s5.prompt, /concepts/u, '写手按概念首现清单落笔')
})

test('OS-332：开篇立人/一句话交代/每拍一件事/跳转带锚；主编单正向化且 note 只写意图', () => {
  const stage = (id) => DEFAULT_WORKFLOW.stages.find((item) => item.id === id)
  const s05 = stage('S0.5').prompt
  const s3 = stage('S3').prompt
  const s48 = stage('S4.8')
  const s5 = stage('S5').prompt
  // 背景锚 setting 要写到宗门类型、今天为什么办、结果意味着什么
  assert.match(s05, /比试结果对双方意味着什么/u)
  // 人物卡 name 只写姓名，别称另放 alias（不再把「册上无名」塞进 name 被读成叙述禁令）
  assert.match(s3, /`name` 只写姓名本身/u)
  assert.match(s3, /"alias":"册上或别人叫的称呼（可空）"/u)
  // 主角开场就有名字（不许把「册上无名」写成叙述禁令）
  assert.match(s48.prompt, /主角必须叫得出名字（OS-332/u)
  assert.match(s48.prompt, /主角\/主要人物在叙述第一次出场时就把名字给读者/u)
  assert.match(s48.prompt, /「桩十七」只是册上的称呼/u)
  // 背景锚允许一句叙述/台词把规则说清（删去「不写说明牌、不列设定」的绝对禁令）
  assert.match(s48.prompt, /也可以让叙述者或一个配角用一句话把规则说清/u)
  assert.equal(s48.prompt.includes('不写说明牌'), false, '不再把「不写说明牌」当绝对禁令')
  assert.equal(s48.prompt.includes('不列设定；'), false, '不再把「不列设定」当绝对禁令')
  // 亮相要人物本身（体貌）不只是道具
  assert.match(s48.prompt, /先给 2–3 样只属于这个人的体貌/u)
  assert.match(s48.prompt, /后文接得住是加分，不是只准写道具/u)
  // 每拍一件事 + 顺叙 + 跳转带锚
  assert.match(s48.prompt, /每拍一件事（OS-332）/u)
  assert.match(s48.prompt, /时空默认按时间先后顺叙/u)
  assert.match(s48.prompt, /不许裸切|不裸切/u)
  assert.match(s48.prompt, /每 100|每一拍必须有一个可述事件/u)
  // note 只写意图、不预写成稿句子；正向化，负向指令堆叠点破
  assert.match(s48.prompt, /只写意图，不预写成稿句子/u)
  assert.match(s48.prompt, /不要写可以直接搬进正文的成句/u)
  assert.match(s48.prompt, /note 只写正向要求（OS-332）/u)
  assert.match(s48.prompt, /只有在 intent.cuts 里定下的「干脆不写」才可以写进 note，且一拍最多一条/u)
  assert.match(s48.prompt, /写手会把禁令翻成正文里的否定句/u)
  // 写手侧：优先级、每 100–200 字一件事、锚、去空无强调
  assert.match(s5, /每 100–200 字推进一件事/u)
  assert.match(s5, /不裸切/u)
  assert.match(s5, /不写否定式强调/u)
  assert.match(s5, /改写法、不改事实与意图/u)
  assert.match(s5, /读者要知道她叫什么、长什么样/u)
  assert.match(s5, /note 是意图不是稿子/u)
  // 中文文法 skill 补空无强调与指令优先级
  const grammar = readFileSync(new URL('../skills/prose-craft/SKILL.md', import.meta.url), 'utf8')
  assert.match(grammar, /空无强调/u)
  assert.match(grammar, /指令优先级/u)
  assert.match(grammar, /没有就不写，只写发生了什么/u)
})

test('OS-344 叙述视角读数：代词起段／状态句顶首／多人段代词要被点名；姓名+动作与连续代词不误报', () => {
  const sample = [
    '台上换了人。谢肃走上来，报了自己的名字。台下喊起谢师兄，有人拍掌，有人起哄。',
    '他把剑鞘解下，抽出剑。',
    '剑在手里，他抬右手，指尖在剑背上弹了一下。'
  ].join('\n\n')
  const res = namingProbe(sample, { cast: ['谢肃'] })
  assert.ok(res.pronounOpen.samples.some((x) => /他把剑鞘解下/u.test(x.text)), 'OS-344：换人段以「他」开头要点名')
  assert.ok(res.frontedState.samples.some((x) => /剑在手里，他抬右手/u.test(x.text) && x.state === '剑在手里'), 'OS-344：状态句顶首（剑在手里，他抬右手）要点名')
  const good = '谢肃解下剑鞘，抽出剑。他右手微抬，握紧剑柄，指尖在剑背上弹了一下。'
  const clean = namingProbe(good, { cast: ['谢肃'] })
  assert.equal(clean.pronounOpen.count, 0, '姓名起段不算')
  assert.equal(clean.frontedState.count, 0, '姓名+动作/连续代词不算静态帧')
  assert.equal(clean.ambiguous.count, 0)
  const amb = namingProbe('卢禾把药罐放下，程九翻开册子，他又合上。', { cast: ['卢禾', '程九'] })
  assert.ok(amb.ambiguous.count >= 1, '一段出现两个人名后又有代词要点名')
  const lint = readabilityLint(['谢肃走上台。', '他把剑鞘解下。', '他抬手，剑落下来。'].join('\n\n'), { cast: ['谢肃'] })
  assert.ok(lint.warnings.some((w) => w.code === 'pronounOpen'), 'lint 要报 pronounOpen')
  const lint2 = readabilityLint('剑在手里，他抬右手。', { cast: ['谢肃'] })
  assert.ok(lint2.warnings.some((w) => w.code === 'frontedState'), 'lint 要报 frontedState')
  assert.ok(lint2.naming && lint2.naming.frontedState.count === 1)
})

test('OS-345 否定动作读数：人物行为不写否定句；事实与能力层面的否定不误报', () => {
  const bad = [
    '台面上那罐药摆着。',
    '她走过去，没拿那罐药。',
    '他没有说话，只把手按在桌上。',
    '他不动。'
  ].join('\n\n')
  const res = negativeActionProbe(bad)
  assert.ok(res.count >= 3, JSON.stringify(res))
  assert.ok(res.hits.some((x) => /没拿那罐药/u.test(x.text) && x.verb === '拿'), 'OS-345：没拿那罐药要点名')
  assert.ok(res.hits.some((x) => /没有说话/u.test(x.text)), 'OS-345：没有说话要点名')
  const good = [
    '屋里没有药了。',
    '他不是掌门，只是外门一个编号。',
    '她把话咽回去，指尖在袖口上按了一下。',
    '他走过去，眼神在那罐药上驻留了片刻，又迅速挪走。'
  ].join('\n\n')
  const clean = negativeActionProbe(good)
  assert.equal(clean.count, 0, 'OS-345：事实/能力否定与侧写不误报：' + JSON.stringify(clean.hits))
  const lint = readabilityLint(bad, { cast: ['她', '他'] })
  assert.ok(lint.warnings.some((w) => w.code === 'negativeAction'), 'lint 要报 negativeAction')
  assert.ok(lint.negativeAction && lint.negativeAction.count >= 3)
})
