/**
 * OS-312（AQL Phase 3）：probes / rubric 共享真源与跨功能复用用例。
 *   node --test test/textProbes.test.mjs
 *
 * 覆盖：
 *   ① `src/protocol/textProbes.mjs` 的质感读数与 rubric 粗覆盖（工作流转供同一实现）；
 *   ② `src/protocol/genreRubrics.mjs` 的 8 例体裁 rubric 库与匹配/摘要；
 *   ③ 分析引擎（编辑点评面板数据源）输出 texture 与 rubric，且与工作流同一套读数；
 *   ④ 编辑点评面板渲染「质感读数」卡片（chapter-rewrite 技能文档同口径，见 skills/chapter-rewrite/SKILL.md）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { textureProbes, rubricCheck, textureSummary, compactTexture, paragraphStats, repetitionProbe } from '../src/protocol/textProbes.mjs'
import { GENRE_RUBRIC_LIBRARY, rubricLibraryFor, rubricLibraryDigest } from '../src/protocol/genreRubrics.mjs'
import { analyzeChapter } from '../src/modules/text/index.mjs'
import { moduleById } from '../public/analysisModules.mjs'

const WARM = `她把碗搁回桌上，瓷底磕出一声轻响。

“你回来了。”她说，手指在围裙上擦了两下。

汤还温着，酱油的咸味浮在厨房里。窗外的雨声压着楼下偶尔驶过的车。她没有回头，只把火关小了一点。`

test('textureProbes：质感读数只观察不判定（有字段、无通过/失败）', () => {
  const read = textureProbes(WARM)
  assert.equal(typeof read.dialogueCharRatio, 'number')
  assert.ok(read.sensory.total > 0)
  assert.ok(read.paras >= 3)
  assert.equal(typeof read.sentence.std, 'number')
  assert.ok(Array.isArray(read.observations))
  assert.equal('ok' in read, false)
  assert.equal('pass' in read, false)
})

test('textureProbes：直陈心理与套词可被数出来', () => {
  const read = textureProbes('她心里一紧，感到一阵不安，不禁觉得仿佛空气凝固了。')
  assert.ok(read.slop.total >= 2)
  assert.ok(read.telling.total >= 2)
  assert.ok(read.observations.some((line) => line.includes('直陈心理')))
})

test('OS-315 repetitionProbe：跨节复读、节内复读与高频二字词只报读数（无 ok/pass）', () => {
  const first = '1、\n\n妈伸出去夹菜的手停在半路，眼睛落在那张纸的角上，过一会儿才收回去。\n\n鱼腹上那块最嫩的肉被她挑干净了细刺，夹进我碗里。'
  const second = '2、\n\n妈伸出去夹菜的手停在半路，眼睛在那张纸的角上落了一下，收回去，没吭声。\n\n鱼眼白了一层，鱼眼又亮了一下，鱼眼不动了。'
  const read = repetitionProbe(second, first)
  assert.ok(read.crossSection.some((row) => row.text.includes('妈伸出去夹菜的手停在半路')), JSON.stringify(read.crossSection))
  assert.equal('ok' in read, false, '只观察，不返回通过/失败')
  assert.equal('pass' in read, false)
  const inside = repetitionProbe('2、\n\n她把牛奶箱挪到门边。牛奶箱的角上落了灰。牛奶箱还搁在那儿。牛奶箱的角上落了灰。', '')
  assert.ok(inside.inSection.some((row) => row.text.includes('牛奶箱的角上落了灰')), JSON.stringify(inside.inSection))
  assert.ok(inside.hotBigrams.some((row) => row.word === '牛奶' && row.count >= 4), JSON.stringify(inside.hotBigrams))
  const clean = repetitionProbe('2、\n\n她把伞靠在门边，回头看了一眼院子里的雨。', first)
  assert.equal(clean.crossSection.length, 0)
  assert.equal(clean.inSection.length, 0)
})

test('rubricCheck：给出逐条粗覆盖（命中/未命中都保留）', () => {
  const result = rubricCheck(WARM, ['每一拍都有一个手上动作', '对白里读出人物关系', '全篇从不出现心理独白'])
  assert.equal(result.total, 3)
  assert.equal(result.items.length, 3)
  assert.equal(typeof result.hits, 'number')
  assert.ok(result.items.every((item) => typeof item.coverage === 'number' && typeof item.hit === 'boolean'))
})

test('textureSummary / compactTexture / paragraphStats：紧凑读数可回读', () => {
  assert.equal(textureSummary(null), '—')
  const read = textureProbes(WARM)
  assert.match(textureSummary(read), /引号对话 \d+%/)
  const compact = compactTexture(read)
  assert.equal(compact.slopTotal, read.slop.total)
  assert.equal(compact.tellingTotal, read.telling.total)
  assert.deepEqual(paragraphStats(WARM).chars, WARM.replace(/\s/gu, '').replace(/^\d+、/u, '').length)
})

test('体裁 rubric 库：8 例真跑沉淀、按体裁匹配不串（无命中不硬塞）', () => {
  assert.equal(GENRE_RUBRIC_LIBRARY.length, 8)
  const ideas = {
    'jia-yan': '家宴上表弟又来借钱，她翻出三年前的旧账当众对账',
    'fu-zhen': '分手三年后她挂了他的专家号，把当年的住院缴费单推回诊室桌面',
    'ding-hun': '订婚宴上准婆婆要她把婚前房加上小叔子名字，她当场摊出购房合同与三年还贷流水，退婚',
    'tuan-gou': '封控前四小时她发现小区团购价翻了十倍，把前一晚的超市小票钉在接龙二维码旁',
    'jing-pin': '竞聘名单公示她被关系户顶掉，她把三年的值班记录放到评审会桌上',
    'fen-jia': '分家那天嫂子把她的陪嫁缝纫机抬走，她摊出三年前替家里垫的住院借条',
    'lao-wu': '老屋拆迁前夜，她在夹墙里摸到一叠自己小学的作业本，页脚写着同一个日期',
    'nian-hui': '年会上她发现自己做的项目被写成关系户主导，当场把排期记录投上大屏'
  }
  for (const [id, idea] of Object.entries(ideas)) {
    const entry = rubricLibraryFor({ idea })
    assert.ok(entry, `${id} 应命中体裁库`)
    assert.equal(entry.id, id)
    assert.ok(entry.rubric.length >= 3)
  }
  assert.equal(rubricLibraryFor({ idea: '一个完全无关的科幻故事' }), null)
  const digest = rubricLibraryDigest(rubricLibraryFor({ idea: ideas['fen-jia'] }))
  assert.match(digest, /同体裁 rubric 库参考/)
  assert.match(digest, /不照抄/)
})

test('分析引擎复用同一套 probes：analyzeChapter 输出 texture 与工作流一致', () => {
  const result = analyzeChapter(WARM)
  const direct = textureProbes(WARM.replace(/\n+/gu, '\n'))
  assert.ok(result.texture)
  assert.equal(result.texture.slop.total, direct.slop.total)
  assert.equal(result.texture.telling.total, direct.telling.total)
  assert.equal(result.texture.sentence.std, direct.sentence.std)
  assert.equal(result.rubric, null)
})

test('分析引擎承接 rubric 粗覆盖；编辑点评面板渲染「质感读数」卡片', () => {
  const rubric = ['对白里读出人物关系', '每一拍都有一个手上动作']
  const result = analyzeChapter(WARM, { rubric })
  assert.ok(result.rubric)
  assert.equal(result.rubric.total, 2)
  assert.equal(result.rubric.items.length, 2)
  const html = moduleById('chapter-editorial').render(result, {})
  assert.match(html, /质感读数/)
  assert.match(html, /与创作工作流同源 · 只观察不设闸/)
  assert.match(html, /引号对话 \d+%/)
  assert.match(html, /rubric 1 粗覆盖 \d+%/)
})
