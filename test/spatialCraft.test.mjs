/**
 * OS-347：时空与分镜（spatial-craft）——拍单的 shot/reveal/cut 字段、时空探针、技能按角色裁剪。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sceneProbe } from '../src/protocol/textProbes.mjs'
import { buildPlanSections } from '../src/host/workflowPlan.mjs'
import { DEFAULT_WORKFLOW } from '../src/modules/craft/defaultWorkflow.mjs'

const s48 = DEFAULT_WORKFLOW.stages.find((s) => s.id === 'S4.8')
const s4 = DEFAULT_WORKFLOW.stages.find((s) => s.id === 'S4')
const s5 = DEFAULT_WORKFLOW.stages.find((s) => s.id === 'S5')

test('OS-347：拍单带 shot/reveal/cut 三个字段（镜头、揭示链、时空切换）', () => {
  assert.match(s48.prompt, /"shot":\{"size"/u)
  assert.match(s48.prompt, /"reveal":\{"question"/u)
  assert.match(s48.prompt, /"cut":\{"type"/u)
  assert.match(s48.prompt, /⑪ shot＝\*\*镜头与景别\*\*/u)
  assert.match(s48.prompt, /⑫ reveal＝\*\*揭示与反应链\*\*/u)
  // 反应链：群众 → 权力层 → 对手 → 主角
  assert.match(s48.prompt, /群众 → 权力层 → 对手 → 主角/u)
  assert.match(s48.prompt, /冲击之后按层次写开/u)
  // 时空锚点
  assert.match(s48.prompt, /切空间先给/u)
  assert.match(s48.prompt, /插完必须回到现场/u)
  // 拍表层同样要求分层反应与读者问题
  assert.match(s4.prompt, /冲击之后必须分层排反应/u)
  assert.match(s4.prompt, /读者此刻的问题要排进拍/u)
  // 写手侧：按 shot 落镜头、按 reveal 给信息
  assert.match(s5.prompt, /按主编单的 shot 落镜头/u)
  assert.match(s5.prompt, /冲击之后先写反应链/u)
  assert.match(s5.prompt, /插叙先给时间锚/u)
  // 人物表给权力层配角留位置
  assert.match(readFileSync(new URL('../src/modules/craft/defaultWorkflow.mjs', import.meta.url), 'utf8'), /重要配角也给名字与位置/u)
})

test('OS-347：时空探针——插叙无回归、冲击后反应链断层、叠跳无地点锚', () => {
  // 插叙后回到现场 → 不报
  const ok = sceneProbe([
    '一刻钟前，洗剑房的水缸边。崔平把役簿掀开，纸边摸得发毛。',
    '一刻钟后，铜炉被人拨得更旺，火声压住看台上的说话声。'
  ].join('\n\n'), { cast: ['宋阿禾', '崔平'] })
  assert.equal(ok.flashbackNoReturn.count, 0, '插叙后有回归标记就不报')

  // 插叙没有回归 → 报
  const lost = sceneProbe([
    '半月前那一剑的痂还挂着，一弯腰就往里扯。',
    '她站在台心，抬头看那块木牌。'
  ].join('\n\n'), { cast: ['宋阿禾'] })
  assert.ok(lost.flashbackNoReturn.count >= 1, '插叙后没回到现场要点名')

  // 冲击之后只有主角反应 → 反应链断层
  const gap = sceneProbe([
    '剑断成三截，落在地上弹了一下。',
    '她扯开领口，肋下一排疤露出来，抬头说：上一剑，也是你。',
    '他站在原地，手还举着。'
  ].join('\n\n'), { cast: ['宋阿禾', '裴知白'] })
  assert.ok(gap.reactionGap.count >= 1, '冲击后只有一层反应要点名')

  // 冲击之后群众＋权力层＋对手三层都在 → 不报
  const full = sceneProbe([
    '剑断成三截，落在地上弹了一下。',
    '台下一片声先起来，有人喊：桩是不是动了什么。',
    '席上的长老把茶盏搁下，没说话。',
    '裴知白的手还举在半空，脸上那点东西掉了下去。'
  ].join('\n\n'), { cast: ['宋阿禾', '裴知白'] })
  assert.equal(full.reactionGap.count, 0, '三层反应都写到就不报')
})

test('OS-347：方案节渲染带镜头、揭示与时空切换三行', () => {
  const rhythm = {
    arc: '先压后炸', voice: '冷调', intent: { why: 'w', thesis: 't', cuts: ['a'] },
    plan: { shape: '两口气', exit: '停在疤上', parts: [{ from: 1, to: 6, function: '开场', turn: '钝到压', handoff: '交疤' }], beats: [] },
    beats: [{
      i: 1, treatment: '陈述', feel: '静', purpose: '立处境', note: '喊号', context: '埋规矩',
      shot: { size: '远景', subject: '全场', focus: '台下的规模' },
      reveal: { question: '她是谁', gives: '只给编号' },
      cut: { type: '插叙', anchor: '半月前', back: '一刻钟后' }
    }],
    rubric: [], motifs: [], concepts: []
  }
  const sections = buildPlanSections({ bookId: 'b1', title: '断剑', rhythm, writerSections: [{ part: 1, from: 1, to: 6 }] })
  const text = sections[1].markdown
  assert.match(text, /- 镜头：景别 远景｜镜头 全场｜焦点 台下的规模/u)
  assert.match(text, /- 揭示：读者问题 她是谁｜本拍给 只给编号/u)
  assert.match(text, /- 时空切换：插叙｜锚点 半月前｜回归 一刻钟后/u)
})

test('OS-347：时空与分镜技能与人物模块平级，并支持按角色裁剪正文', () => {
  const body = readFileSync(new URL('../skills/spatial-craft/SKILL.md', import.meta.url), 'utf8')
  assert.match(body, /蒙太奇/u)
  assert.match(body, /插叙/u)
  assert.match(body, /远景／全景/u)
  assert.match(body, /群众.*权力层.*对手.*主角/u)
  assert.match(body, /<!-- writer-only -->/u, '写手段要能被单独裁出来')
  assert.match(body, /<!-- \/writer-only -->/u)
  const writerScope = (body.match(/<!-- writer-only -->([\s\S]*?)<!-- \/writer-only -->/u) || [])[1] || ''
  assert.ok(writerScope.includes('按主编单的 `shot` 落镜头'), '写手段要留执行要点')
  assert.ok(writerScope.length < body.length * 0.5, '写手段应显著短于全文（主编拿全文）')
  assert.ok(s48.skills.includes('spatial-craft') && s5.skills.includes('spatial-craft'), '主编与写手都挂时空分镜模块')
})
