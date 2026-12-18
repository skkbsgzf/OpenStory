/**
 * OS-297：v4 的两道确定性闸（`craft/v4gates.mjs`）。
 *
 * 这两道闸是「闸可复跑」的落地：不问模型，只跑规则，所以必须能用死数据钉住正反例。
 * 同时钉住一件事——报告里的 `judgment` 恒为 `heuristic`：
 * 启发式能抓结构性缺失，抓不到「直陈了但写错了人」，不许把这层近似说成精确判定。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readabilityCheck,
  firstMentionReport,
  V4_JUDGMENT,
  V4_JUDGMENT_NOTE
} from '../src/modules/craft/v4gates.mjs'

const GOOD = [
  '1、',
  '沈青桐把钥匙放在桌上，退租手续办完了。',
  '周砚站在门口没有说话，因为他不知道怎么开口。',
  '她抬头看他一眼。',
  '沈青桐说：“账我算清了，你走吧。”',
  '周砚把门带上，走了。'
].join('\n\n')

const HINT_ONLY = [
  '1、',
  '天光像被水冲淡了一样，桌上的钥匙仿佛一块冷铁。',
  '2、',
  '风从窗缝里挤进来，像谁在门外站了很久。'
].join('\n\n')

test('S5.5 可读性闸：五条全过的正文给 ok，判定性质是启发式', () => {
  const out = readabilityCheck(GOOD, { cast: ['沈青桐', '周砚'] })
  assert.equal(out.judgment, V4_JUDGMENT)
  assert.equal(out.judgment, 'heuristic', '判定性质必须写清是启发式')
  assert.equal(out.note, V4_JUDGMENT_NOTE)
  assert.equal(out.ok, true, JSON.stringify(out.failures))
  assert.equal(out.passed, out.total)
  assert.equal(out.total, 5)
  assert.ok(out.cjk > 0)
  assert.equal(out.sections.length, 1, '只有一个「1、」标记 → 只切出一节')
})

test('S5.5 可读性闸：全靠暗示的正文，R1／R2／R5 都要报，并点出节号', () => {
  const out = readabilityCheck(HINT_ONLY, { cast: ['沈青桐'] })
  assert.equal(out.ok, false)
  assert.equal(out.rules !== undefined, true)
  assert.equal(out.rules.r1.pass, false, '只有比喻、没有直陈句 → R1 必须红')
  assert.deepEqual(out.rules.r1.missing, [1, 2])
  assert.equal(out.rules.r2.pass, false, '只有并置、没有因果转折 → R2 必须红')
  assert.equal(out.rules.r5.pass, false, '没人开口 → R5 必须红')
  assert.equal(out.rules.r3.pass, false, '比喻密度过头 → R3 必须红')
  assert.ok(out.failures.some((line) => line.startsWith('全靠暗示：第 1、2 节')), out.failures.join('｜'))
  assert.ok(out.failures.some((line) => line.startsWith('只有并置：')), out.failures.join('｜'))
  assert.ok(out.failures.some((line) => line.startsWith('没人说话：')), out.failures.join('｜'))
})

test('S5.5 可读性闸：段首全是代词 → R4b 红，并给出实测比值', () => {
  const text = ['他们走进屋子。', '她坐在椅子上。', '他不知道说什么。', '他们都没开口。'].join('\n\n')
  const out = readabilityCheck(text, { cast: ['沈青桐'] })
  assert.equal(out.rules.r4b.pass, false)
  assert.equal(out.rules.r4b.value, 1)
  assert.ok(out.failures.some((line) => line.includes('段首为代词')), out.failures.join('｜'))
})

test('S5.5 可读性闸：空正文不许假装通过', () => {
  const out = readabilityCheck('   ', {})
  assert.equal(out.ok, false)
  assert.equal(out.cjk, 0)
  assert.equal(out.passed, 0)
  assert.deepEqual(out.failures, ['正文是空的：可读性无可判定'])
})

test('S4.5 首现闸：先代词后名字必须报（这是 v4 抓的那类错）', () => {
  const beats = [
    { i: 1, function: '他把钥匙放在桌上' },
    { i: 2, function: '她看着他，没有说话' },
    { i: 3, function: '沈青桐走了' }
  ]
  const out = firstMentionReport({ beats, addressMap: { 沈青桐: ['沈青桐'] }, cast: ['沈青桐'] })
  assert.equal(out.judgment, 'heuristic')
  assert.equal(out.ok, false)
  assert.equal(out.covered, 0)
  assert.equal(out.total, 1)
  const entity = out.entities[0]
  assert.equal(entity.name, '沈青桐')
  assert.equal(entity.firstBeat, 3)
  assert.equal(entity.pronounFirstAt, 1)
  assert.ok(entity.note.includes('第 1 拍就用'), entity.note)
  assert.ok(out.failures[0].startsWith('沈青桐：'), out.failures.join('｜'))
})

test('S4.5 首现闸：名字先到就算过；整份拍表没提这个人也要点出来', () => {
  const okBeats = [
    { i: 1, function: '沈青桐把钥匙放在桌上' },
    { i: 2, function: '他站在门口' }
  ]
  const okOut = firstMentionReport({ beats: okBeats, cast: ['沈青桐'] })
  assert.equal(okOut.ok, true, JSON.stringify(okOut.failures))
  assert.equal(okOut.covered, 1)

  const missOut = firstMentionReport({ beats: [{ i: 1, function: '他站在门口' }], cast: ['沈青桐'] })
  assert.equal(missOut.ok, false)
  assert.equal(missOut.entities[0].firstBeat, null)
  assert.ok(missOut.entities[0].note.includes('没提到这个名字'), missOut.entities[0].note)
})

test('S4.5 首现闸：没有任何具名人物时不许回「通过」', () => {
  const out = firstMentionReport({ beats: [{ i: 1, function: '门开了' }], addressMap: {}, cast: [] })
  assert.equal(out.ok, false)
  assert.equal(out.total, 0)
  assert.ok(out.failures[0].includes('没有任何具名人物'), out.failures.join('｜'))
})

test('S4.5 首现闸（OS-320e）：首拍已出现别家名/称呼时，代词不算未具名实体的先现', () => {
  const beats = [
    { i: 1, function: '陈穗把旧号纸放进包里，她站在黄线后面' },
    { i: 2, function: '朱桂英坐在走廊的长椅上' },
    { i: 3, function: '方琴从值班室出来' }
  ]
  const out = firstMentionReport({
    beats,
    cast: ['陈穗', '朱桂英', '方琴'],
    addressMap: { 陈穗: ['我'], 朱桂英: ['我妈', '母亲'], 方琴: ['方护士'] }
  })
  assert.equal(out.ok, true, JSON.stringify(out.failures))
  assert.equal(out.covered, 3)
  assert.equal(out.total, 3)
  assert.deepEqual(out.failures, [])
  for (const name of ['朱桂英', '方琴']) {
    const entity = out.entities.find((row) => row.name === name)
    assert.equal(entity.pronounFirstAt, null, name + ' 不该被记成第 1 拍就用代词')
    assert.equal(entity.firstBeat, name === '朱桂英' ? 2 : 3)
  }
})

test('S4.5 首现闸（OS-320e）：真跑同款 4 实体（带描述 cast + addressMap）→ covered 4/4、failures []', () => {
  // 内联真跑同款最小样例（不读 tmp 绝对路径）：cast 带描述、addressMap 含别名与「她」。
  const beats = [
    { i: 1, function: '陈穗第二次来医保大厅，她在包里翻身份证；窗口里那个女的工牌上写着徐敏' },
    { i: 2, function: '徐敏抬头说系统里查不到，她把屏幕侧过来一点' },
    { i: 3, function: '我妈朱桂英当年自己垫了自付部分，母亲没跟任何人提过' },
    { i: 4, function: '病区的护士方琴翻了护理记录，方护士把复印件递过来' },
    { i: 5, function: '她把身份证推进去，陈穗问了一句名字打错了吗' },
    { i: 6, function: '徐敏低头按鼠标，陈穗站在黄线后面等' },
    { i: 7, function: '她接过便签，朱桂英的收据照片还在包里' },
    { i: 8, function: '方琴翻到那一行，她把复印件推过来' },
    { i: 9, function: '陈穗把便签推回去，要一个能负责的名字' },
    { i: 10, function: '徐敏签了名，她替她拨了内线' },
    { i: 11, function: '她关掉相册，朱桂英那五张照片还在手机里' },
    { i: 12, function: '方琴把记录合上，陈穗起身拎包' }
  ]
  const out = firstMentionReport({
    beats,
    cast: ['陈穗', '徐敏（医保窗口经办，九年窗口经验）'],
    addressMap: {
      陈穗: ['我'],
      朱桂英: ['我妈', '母亲'],
      徐敏: ['工牌上写着徐敏', '她'],
      方琴: ['病区的护士', '方护士']
    }
  })
  assert.equal(out.total, 4, '带描述的 cast 取纯人名后共 4 个实体')
  assert.equal(out.covered, 4, JSON.stringify(out.failures))
  assert.deepEqual(out.failures, [])
  assert.equal(out.ok, true)
  assert.deepEqual(out.entities.map((row) => row.name).sort(), ['朱桂英', '方琴', '徐敏', '陈穗'].sort())
  assert.equal(out.entities.find((row) => row.name === '徐敏').firstBeat, 1, '带描述 cast 走 pureName 匹配')
})
