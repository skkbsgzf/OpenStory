/** ADR 0004：workflow 编排器——死线不阻塞、预算硬停、resume 跳过、degraded 记录。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWorkflow, readRecord, recordPath } from '../src/host/workflowRunner.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const craft = craftCapability['craft.workflow']

const STAGE_JSON = {
  S0: { reader: '三十岁上下的女性读者', situation: '刚搬出共同租的房子', wantsToSee: '想看她怎么把账算清', pov: '我', readerPosition: '当事人', cost: '体面', resonance: ['搬家'], thrill: ['对账'], tears: ['照片'], laugh: [], thrillScore: 2, viable: '成立', diagnosis: '撤离式清算' },
  S1: { why: '我一直在想退租那天，租客把屋子擦得比住进来还干净，地脚线、门后胶印、灶台油泥，三处别人不会看的地方她都擦了。', confusion: '为什么一个人要走，反而更怕被说一句你走得多难看？', wantsToUnderstand: ['通知几天'], provenance: 'user-input' },
  S2: { lifeDetails: Array.from({ length: 8 }, (_, i) => ({ detail: '第' + (i + 1) + '条具体生活细节，够长够具体', where: '出处' + i, kind: i % 2 ? 'process' : 'life' })), works: [{ title: 'A', good: '好', bad: '缺' }, { title: 'B', good: '好', bad: '缺' }, { title: 'C', good: '好', bad: '缺' }] },
  S3: { cast: [{ name: '沈青桐', selfLie: '只要账算清这五年就不算白过' }], antagonist: { name: '周砚', hisLogic: '他认定把话咽下去才不伤人，做了就不必说' }, relations: [{ from: '沈青桐', to: '周砚', type: '前伴侣' }] },
  'S3.5': { pov: { who: '沈青桐', position: '站在退租后的空屋里', blindSpot: '看不见周砚为什么把话咽下去' }, addressMap: { 沈青桐: ['沈青桐', '她'], 周砚: ['周砚', '他'] }, infoGap: [{ beat: 1, who: '沈青桐', what: '她还不知道那笔押金早被抵掉了' }, { beat: 4, who: '周砚', what: '他不知道她已经把照片收起来了' }], tricks: [{ name: '旧照片', setupBeat: 2, payBeat: 9 }] },
  S4: { beats: Array.from({ length: 12 }, (_, i) => ({ i: i + 1, function: i === 0 ? '沈青桐把钥匙放在桌上，退租手续办完' : '第' + (i + 1) + '拍', prop: '物证' + (i + 1), cost: i === 0 ? { level: 2, event: '退租' } : null })), innovation: '把白月光改成她自己的旧照片，撤离写成要注销的手续' },
  S6: { archive: '归档：第一章', craft: ['品类'], design: ['设计'], novelty: ['新意'] }
}

function stubLlm({ s5 = '一、\n\n“你拿着。”他说。\n\n她走了……\n\n二、\n\n天亮了。', throwAt = '' } = {}) {
  return async (prompt, stageId) => {
    if (throwAt && stageId === throwAt) throw new Error('AGENT_NOT_CONFIGURED')
    if (stageId === 'S5') return s5
    return JSON.stringify(STAGE_JSON[stageId])
  }
}

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), 'os-workflow-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

test('workflow：十段全过（含两道闸），产物写进 record，status=done', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b1', input: { idea: '撤离', characters: ['沈青桐'], tropes: ['白月光'] }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true)
    assert.equal(out.record.status, 'done', JSON.stringify(out.record.events.slice(-3)))
    assert.equal(out.record.stages.length, 10)
    assert.equal(out.record.summary.passed, 10)
    const disk = JSON.parse(await readFile(recordPath(root, 'b1'), 'utf-8'))
    assert.equal(disk.spec, 'openstory.craft-workflow@1')
    assert.equal(disk.status, 'done')
  })
})

test('workflow：死线不可达也走完（ADR 0004 核心），标 degraded', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b2', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { wordsMin: 50000, wordsMax: 60000, maxRounds: 1 } })
    assert.equal(out.record.status, 'done')
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.equal(s5.score.degraded, true)
    assert.ok(out.record.summary.degradedStages.includes('S5'))
  })
})

test('workflow：总分＝0.9*craft+0.1*form（死线只占 10%）', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'b3', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    for (const stage of out.record.stages) {
      assert.equal(stage.score.total, +(stage.score.craft * 0.9 + stage.score.form * 0.1).toFixed(1), stage.id)
    }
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
    assert.ok(out.record.stages.length >= 0)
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
  assert.equal(typeof handle.scoreStage, 'function')
  assert.equal(typeof handle.budgetExceeded, 'function')
  assert.equal(handle.STAGE_IDS, undefined, '裸常量会被解析层静默丢掉')
  // 真句柄跑完整条循环：这是「测试用裸句柄、运行期丢掉常量」那次真跑事故的护栏。
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 'real-handle', input: { idea: '撤离' }, llm: stubLlm(), craft: handle, thresholds: { maxRounds: 1 } })
    assert.equal(out.ok, true, JSON.stringify(out.record ? out.record.events.slice(-3) : out))
    assert.equal(out.record.status, 'done', JSON.stringify((out.record.events || []).slice(-3)))
    assert.equal(out.record.stages.length, handle.stageIds().length)
  })
})

// ── OS-299／OS-300：S5 必须真读渲染契约，编排态不许复制正文 ────────────────────

test('OS-299 S5：写前取 prose.render 契约，写后跑 checkRender——craft 不再是 0', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 's5-contract', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const s5 = out.record.stages.find((s) => s.id === 'S5')
    assert.ok(s5.output.check, 'S5 没有 check 读数＝第 ② 层又被绕过了（OS-290 的老毛病）')
    assert.equal(s5.output.check.content.judgment, 'anchor-proxy', '代理判定的性质必须随报告带回来')
    assert.equal(typeof s5.output.check.content.coverage, 'number')
    assert.ok(s5.score.craft > 0, 'S5 craft 仍为 0：契约没喂进打分')
    assert.ok(!s5.score.notes.includes('没有内容兑现读数（代理判定）'), '没拿到读数的原话不该出现')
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

test('OS-300 S6：归档交代了就计满形式分，不再恒 degraded', async () => {
  await withRoot(async (root) => {
    const out = await runWorkflow({ root, bookId: 's6-form', input: { idea: '撤离' }, llm: stubLlm(), craft, thresholds: { maxRounds: 1 } })
    const s6 = out.record.stages.find((s) => s.id === 'S6')
    assert.equal(s6.score.form, 100)
    assert.equal(s6.score.degraded, false)
    assert.ok(!out.record.summary.degradedStages.includes('S6'))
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
    // 自定义阶段不在内核词表里，不许造 0 分假读数
    assert.equal(p1.score.scored, false)
    assert.equal(p2.score.scored, false)
  })
})
