/**
 * 扮演纯视图金样测试（OS-164）：固定夹具 → 固定 HTML；纯度（零 import/DOM/存储）；
 * app.js 薄壳测试。状态机/打字机/定时器留宿主，不在本测试范围。内存夹具，不碰真库。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  deduceTreePickHtml, deduceTreeHtml, dedPackHtml, deducePrologueHtml,
  fateHumanFromLegacy, deduceTurnLineHtml, deducePendingFactHtml, deduceProseMsgHtml,
  deduceWhoChipsHtml, deducePendingHtml, deduceSideHtml, deduceAgentHtml
} from '../public/views/deduceViews.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
function esc(value) { return String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;') }
function text(value) { return String(value ?? '') }

test('剧情树：选中提示与树视图金样', () => {
  const engine = { session: { nodes: [{ id: 'n1', round: 2, branchId: 'main' }, { id: 'n2', round: 1, branchId: 'b1' }] }, treePick: 'n1', turnBusy: false }
  const pick = deduceTreePickHtml({ engine, esc })
  assert.match(pick, /选中：第 2 拍 · 主线/u)
  assert.match(pick, /data-action="deduce-tree-branch"/u)
  assert.equal(pick, deduceTreePickHtml({ engine, esc }))
  const tree = deduceTreeHtml({ engine, esc, pickHtml: pick })
  assert.match(tree, /共 2 拍 · 2 条分支/u)
  assert.match(tree, /id="deduce-tree-host"/u)
  assert.equal(deduceTreePickHtml({ engine: {}, esc }), '')
})

test('事实包健康度：缺口如实标 gap，齐全标 ok', () => {
  const html = dedPackHtml({ data: { sceneCard: { who: ['a', 'b'], where: '山神庙', hook: '雪' }, fronts: [{}], candidates: [{ source: '必然' }], debt: { count: 0, overdue: 0 } }, esc })
  assert.match(html, /1 条在走/u)
  assert.equal((html.match(/ded-pack-row ok/gu) || []).length, 6)
  const thin = dedPackHtml({ data: { candidates: [{ source: '命运' }] }, esc })
  assert.match(thin, /只有命运骰/u)
  assert.equal(thin, dedPackHtml({ data: { candidates: [{ source: '命运' }] }, esc }))
})

/* OS-279：负债读数上到「世界底账」——欠了多少、超期几笔、最老多少拍，都要一句话说清。 */
test('世界底账：伏笔负债行按账本读数如实标 ok/gap', () => {
  const base = { sceneCard: { who: ['a', 'b'], where: '山神庙', hook: '雪' }, fronts: [{}], candidates: [{ source: '必然' }] }
  const clean = dedPackHtml({ data: { ...base, debt: { count: 0, overdue: 0, interest: 0, oldest: null } }, esc })
  assert.match(clean, /伏笔负债/u)
  assert.match(clean, /账上不欠/u)
  assert.match(clean, /ded-pack-row ok">\s*<span class="ded-pack-ic">✓<\/span>\s*<span class="ded-pack-label">伏笔负债/u)

  const backlog = dedPackHtml({ data: { ...base, debt: { count: 4, overdue: 2, interest: 1, oldest: 29 } }, esc })
  assert.match(backlog, /欠 4 笔，超期 2 笔/u)
  assert.match(backlog, /1 笔读者快当作者忘了/u)
  assert.match(backlog, /最老 29 拍/u)
  assert.match(backlog, /ded-pack-row gap">\s*<span class="ded-pack-ic">○<\/span>\s*<span class="ded-pack-label">伏笔负债/u)

  // 欠着但都没超期：照样标 ok（账还没到期，不是缺陷），文案只说欠多少。
  const fresh = dedPackHtml({ data: { ...base, debt: { count: 2, overdue: 0, interest: 0, oldest: 4 } }, esc })
  assert.match(fresh, /都还没超期/u)
  // 没有 debt 字段（旧响应/peek 老档）：不渲染负债行，不伪造读数。
  const legacy = dedPackHtml({ data: base, esc })
  assert.ok(!/伏笔负债/u.test(legacy))
})

test('序章：身份/场景/前情三段金样，收起态默认不渲染正文', () => {
  const narrative = {
    identity: { name: '林砚', archetype: '教头', identity: '禁军教头', goal: '复仇', personality: ['隐忍'] },
    scene: { text: '风雪山神庙', others: [{ name: '鲁达' }], where: '山神庙' },
    recap: { story: '八十万禁军教头被陷害。', soFar: [{ chapter: 1, title: '夜', summary: '起因' }], recent: [{ round: 2, excerpt: '推门' }] },
    missing: []
  }
  const closed = deducePrologueHtml({ narrative, recapOpen: false, esc })
  assert.match(closed, /你扮演 <b>林砚<\/b>/u)
  assert.match(closed, /▸ 前情提要/u)
  assert.doesNotMatch(closed, /八十万禁军教头被陷害/u)
  const open = deducePrologueHtml({ narrative, recapOpen: true, esc })
  assert.match(open, /第1章 夜/u)
  assert.match(open, /第2拍/u)
  assert.equal(open, deducePrologueHtml({ narrative, recapOpen: true, esc }))
})

test('命运骰人话：旧黑话翻人话，新文案原样', () => {
  const chosen = { id: 'c1', text: '剧情检定 2d6=3+2=5：顺遂' }
  assert.match(fateHumanFromLegacy(chosen, { text }), /世界不拦你/u)
  assert.match(fateHumanFromLegacy({ text: '剧情检定 2d6=1+1=2：受阻' }, { text }), /世界设了坎/u)
  assert.equal(fateHumanFromLegacy({ text: '已经是人话' }, { text }), '')
  const line = deduceTurnLineHtml({ choiceId: 'c1', candidates: [chosen] }, { esc, text })
  assert.match(line, /fl-you-text/u)
  assert.equal(deduceTurnLineHtml({ candidates: [] }, { esc, text }), '')
})

test('事实待确认卡：裁定来源与两条动作按钮', () => {
  const html = deducePendingFactHtml({ id: 'p1', round: 3, decidedBy: 'author', entry: { layer: 'plot', name: '伏笔', definition: '一封密信' } }, { esc, text })
  assert.match(html, /作者裁定/u)
  assert.match(html, /data-action="deduce-pending-write"/u)
  assert.match(html, /data-action="deduce-pending-dismiss"/u)
  assert.equal(html, deducePendingFactHtml({ id: 'p1', round: 3, decidedBy: 'author', entry: { layer: 'plot', name: '伏笔', definition: '一封密信' } }, { esc, text }))
})

test('本拍正文：历史拍静态回放 / 最新拍打字机槽与编辑态', () => {
  const history = deduceProseMsgHtml({ round: 1, prose: '推开庙门。', beats: [{ name: '林砚', text: '冷。' }] }, false, { esc, text })
  assert.match(history, /推开庙门/u)
  assert.match(history, /林砚/u)
  const live = deduceProseMsgHtml({ round: 2 }, true, { engine: { draft: { prose: '风雪压城' } }, esc, text })
  assert.match(live, /id="deduce-dialog-text" data-stage-text="风雪压城"/u)
  const editing = deduceProseMsgHtml({ round: 2 }, true, { engine: { draft: { prose: '草稿' }, draftEdit: true, turnBusy: false }, esc, text })
  assert.match(editing, /id="deduce-draft"/u)
  assert.match(editing, /data-action="deduce-promote-flow"/u)
})

test('在场头像：无人空态 + 首字色块 + 资产图注入', () => {
  assert.match(deduceWhoChipsHtml([], { esc }), /这一拍无人在场/u)
  const fallback = deduceWhoChipsHtml(['林冲'], { esc })
  assert.match(fallback, /林/u)
  const withAsset = deduceWhoChipsHtml(['林冲'], { esc, assets: { characters: [{ name: '林冲', file: 'a.png' }] }, dedAssetUrl: (a) => `/asset/${a.file}` })
  assert.match(withAsset, /src="\/asset\/a.png"/u)
})

test('待决回合：空候选兜底三条（修掉原 who/where 后置声明的 TDZ）', async () => {
  const data = { round: 4, pov: '林砚', sceneCard: { who: ['鲁达'], where: '山神庙', hook: '林砚该动手了' }, candidates: [] }
  const html = deducePendingHtml(data, { engine: {}, esc, text, whoChipsHtml: (list) => deduceWhoChipsHtml(list, { esc }) })
  assert.match(html, /data-action="deduce-engine-choose"/u)
  assert.match(html, /data-candidate-id="fallback-talk"/u, '兜底候选落到按钮 id 上')
  assert.match(html, /我在山神庙里再仔细看一圈/u)
  assert.match(html, /我开口对鲁达说点什么/u)
  const withCand = deducePendingHtml({ ...data, candidates: [{ id: 'c1', source: '命运', text: '掷骰' }, { id: 'c2', source: '戏剧', text: '追出去' }] }, { engine: {}, esc, text })
  assert.doesNotMatch(withCand, /掷骰/u, '命运不进玩家选项')
  assert.match(withCand, /追出去/u)
})

test('OS-268 候选五轴面板：功能徽标与代价上卡；戏剧候选带 ✦ 草稿；被筛候选折叠列出三档', () => {
  const data = {
    round: 2, pov: '林砚', root: '/库/根',
    sceneCard: { who: ['林砚', '沈禾'], where: '山神庙', hook: '雾' },
    candidates: [
      { id: 'c1', source: '必然', text: '雾起封渡', function: '推进', cost: '' },
      { id: 'c2', source: '戏剧', text: '我举灯照向雾里', function: '揭示', cost: '灯油见底' }
    ],
    screenRejected: [
      { tier: 'world', text: '我向鬼王借兵', reason: '世界级拒：引用了世界里不存在的实体「鬼王」' },
      { tier: 'pov', text: '我向旧主问事', reason: '视角级拒：主视角此刻不知晓「旧主」' },
      { tier: 'author', text: '我独自离场', reason: '作者否决这条走向' }
    ]
  }
  const html = deducePendingHtml(data, { engine: {}, esc, text })
  // 功能徽标（每个候选一枚）与代价行
  assert.match(html, /class="ded-fn" data-function="推进"/u)
  assert.match(html, /class="ded-fn" data-function="揭示"/u)
  assert.match(html, /代价：灯油见底/u, '候选卡要显示代价')
  // 戏剧候选才有 ✦ 草稿按钮（带 root 与候选 id，纯视图自己发端点）
  assert.match(html, /data-candidate-id="c2"[^>]*data-root="\/库\/根"/u)
  assert.match(html, /✦ 草稿/u)
  assert.doesNotMatch(html, /data-candidate-id="c1"[^>]*data-root/u, '必然候选不该有草稿按钮')
  // 被筛候选折叠：三档标签与理由都在，只列文本与理由
  assert.match(html, /本拍筛掉 3 条/u)
  assert.match(html, /世界级拒/u)
  assert.match(html, /视角级拒/u)
  assert.match(html, /作者否决/u)
  assert.match(html, /我向鬼王借兵/u)
  // 纯函数可复现
  assert.equal(html, deducePendingHtml(data, { engine: {}, esc, text }))
})

test('已知信息牌与 Agent 表单：分区金样', () => {
  // fronts 用 summarizeFronts 的真实输出形状（OS-266 返工）：filled 是布尔＝账本已满格，
  // 侧栏 Number(true)=1 折算成「已点亮格数」。不再保留固化错误键（filled:1）的手工夹具。
  const data = { narrative: { identity: { name: '林砚' }, scene: { others: [{ name: '鲁达' }], where: '山神庙' }, recap: { story: '前情' } }, fronts: [{ id: 'front-1', name: '追兵', value: 4, filled: true, max: 4, resolved: false }] }
  const side = deduceSideHtml(data, { esc })
  assert.match(side, /你扮演/u)
  assert.match(side, /在你面前/u)
  assert.match(side, /width:25%/u)
  assert.equal(side, deduceSideHtml(data, { esc }))
  const agent = deduceAgentHtml({ deduce: { premise: '设定', variables: '变量', question: '问题', reply: '回答' }, configured: true, esc })
  assert.match(agent, /data-action="deduce-start"/u)
  assert.match(agent, /转为待确认卡/u)
  assert.doesNotMatch(agent, /先在右上角设置里配好模型端点/u)
})

test('纯度：deduceViews 零 import/DOM/存储；app.js 十二个函数只留薄壳', () => {
  const src = readFileSync(join(REPO, 'public/views/deduceViews.mjs'), 'utf-8')
  assert.doesNotMatch(src, /\bimport\s*\(/u)
  assert.doesNotMatch(src, /^\s*import\s/u)
  assert.doesNotMatch(src, /document|window|localStorage|sessionStorage|indexedDB/u)
  const app = readFileSync(join(REPO, 'public/app.js'), 'utf-8')
  const names = ['deduceTreePickHtml', 'deduceTreeHtml', 'dedPackHtml', 'deducePrologueHtml', 'fateHumanFromLegacy',
    'deduceTurnLineHtml', 'deducePendingFactHtml', 'deduceProseMsgHtml', 'deduceWhoChipsHtml',
    'deducePendingHtml', 'deduceSideHtml', 'deduceAgentHtml']
  for (const name of names) {
    const start = app.indexOf(`function ${name}(`)
    assert.ok(start >= 0, `${name} 薄壳应在 app.js`)
    const open = app.indexOf('{', start)
    let depth = 0; let close = open
    for (; close < app.length; close++) {
      if (app[close] === '{') depth++
      else if (app[close] === '}' && --depth === 0) break
    }
    const body = app.slice(open + 1, close)
    assert.ok(body.length < 700, `${name} 应是薄壳（<700），实际 ${body.length}`)
    assert.match(body, /deduceViews\./u, `${name} 必须转交 views`)
  }
})
