/**
 * OS-303 的三道内容闸（`craft.workflow@1` 的一部分）——**纯函数零 I/O**。
 *
 * 出处：作者 2026-12-14 三条口径——①「需要一点插叙，把大头铺垫在主角小时候」；
 * ②「主角理智隐忍，前期无情绪防守，实际一直在筹划」；③「高潮要把准备工作一起甩出来，
 * 对方气急败坏时美美遁走，恶有恶报」。它们对应三件事，都与 v4gates 那两道「写得好不好读」
 * 的闸不同：**这三道管「情节有没有兑现」**。
 *
 *   · S4.6 flashbackPairs：每条旧账都带金额与物证，且必须在当下有一次回击；
 *   · S5.4 planLanding：主角提前做完的事是表，每件都要在正文露面，至少三件在高潮那节摊开；
 *   · S5.6 payoffLanded：爽点有价——高潮那拍必须写清对手失去什么、主角怎么全身而退。
 *
 * 为什么不交给模型自检：让模型自评「我埋的线回收了」，它永远说回收了。
 * 闸只认结构事实：字段在不在、值真不真、正文里有没有对应锚。
 *
 * **判定性质必须随报告带回去**（`judgment:'heuristic'`）：这三道闸能抓「旧账根本没写回击」
 * 「计划表里的东西正文一次没提」，抓不到「回击写得不够解气」「摊开的顺序不够巧」。
 * 报告里绝不许把这层近似说成精确判定。
 */

export const PLOT_JUDGMENT = 'heuristic'
export const PLOT_JUDGMENT_NOTE = '启发式判定：抓结构性缺失（旧账没回击／计划没在正文露面／爽点没有代价），不判情节是否好看'

function text(value) {
  return value === null || value === undefined ? '' : String(value)
}

function body(value) {
  return text(value).replace(/\r\n/g, '\n')
}

/** 拍号：缺 i 的拍按位置补，与 plotGates 的调用方口径一致。 */
function beatNo(beat, index) {
  const n = Number(beat?.i)
  return Number.isInteger(n) && n > 0 ? n : index + 1
}

/**
 * OS-320e：模型按 schema 填空时爱用「无（此拍不插叙…）」/「无（此拍不设回击）」这类占位句。
 * 它们表示**这一拍没有实质旧账/爽点**，不能再当真条目去查金额物证、配对或 loss/exit，
 * 否则真跑会冒出 8 条「没写金额/物证」+ 1 条「旧账后无回击」的假项。
 * 口径：trim 后为空，或以 无/不插叙/不设回击/没有 开头（含「无（…）」/「无(…)」）均视为占位。
 */
function isPlaceholderKind(s) {
  const v = text(s).trim()
  return !v || /^(?:无|不插叙|不设回击|没有)/u.test(v)
}

/**
 * 落地锚：引号串、数字、3 字 n-gram 三路；OS-321 补 2 字物证词兜底。
 * 与 `prose.render` 的 anchorsOf 同思路但**不复用**——跨模块 import 实现是边界违规（R-b），
 * 而且闸要的只是「这句话有没有落到正文里」，不需要质量判定的那套细节。
 *
 * V15 根因：planSteps 写「把糊收据照片放大，认出了住院号前几位和日期」，
 * 正文写「双指一寸寸往开推…能看见：住院号前四位」，3-gram 一个都不挨 → 假「没露面」。
 * 2 字锚只收能核对的名词性词组（住院号／照片／收据），停用虚词格栅，不放宽到随便两个字都算命中。
 */
const STOP_BIGRAMS = new Set(['一个', '这一', '没有', '不是', '就是', '什么', '可以', '已经', '还是', '这样', '那个', '这个', '我们', '自己', '把一', '的时', '了以', '和她', '他把', '一会', '一样', '一下', '一直', '先不', '不去'])
function anchorsOf(raw) {
  const s = text(raw)
  const clean = s.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/gu, '')
  const grams = []
  for (let i = 0; i + 3 <= clean.length; i += 1) grams.push(clean.slice(i, i + 3))
  const bigrams = []
  for (let i = 0; i + 2 <= clean.length; i += 1) {
    const g = clean.slice(i, i + 2)
    if (!STOP_BIGRAMS.has(g)) bigrams.push(g)
  }
  return {
    quotes: [...s.matchAll(/[「“『]([^」”』]{2,40})[」”』]/gu)].map((m) => m[1]),
    nums: [...s.matchAll(/\d+(?:\.\d+)?/gu)].map((m) => m[0]),
    grams: [...new Set(grams)],
    bigrams: [...new Set(bigrams)]
  }
}

/** 任一锚命中即算落到；返回命中的方式，便于报告写清「凭什么说它落地了」。
 * OS-321：2 字锚只作兜底，命中优先级低于引号/数字/3-gram，避免泛词抢走真物证的落点节。
 */
function hitOf(raw, bodyText) {
  const anchors = anchorsOf(raw)
  const quote = anchors.quotes.find((item) => bodyText.includes(item))
  if (quote) return { hit: true, mode: 'quote', token: quote, score: 4 }
  const num = anchors.nums.find((item) => bodyText.includes(item))
  if (num) return { hit: true, mode: 'number', token: num, score: 3 }
  const gram = anchors.grams.find((item) => bodyText.includes(item))
  if (gram) return { hit: true, mode: 'ngram', token: gram, score: 2 }
  const bigram = anchors.bigrams.find((item) => bodyText.includes(item))
  if (bigram) return { hit: true, mode: 'word', token: bigram, score: 1 }
  return { hit: false, mode: 'none', token: '', score: 0 }
}

/** 同一计划在多节都有锚时，取**命中分最高**的节为真落点（V15：泛词在第一节抢落点）。 */
function landingSectionOf(step, sections) {
  let best = null
  for (const section of sections) {
    const hit = hitOf(step.anchor, section.paras.join('\n'))
    if (hit.hit && (!best || hit.score > best.score)) best = { section: section.no, ...hit }
  }
  return best
}

/**
 * 按小节切段：`1、` / `1.` 这类标记行算小节头（与 `v4gates.sectionsOf` 同口径）。
 * 没有标记就整篇当一节——宁可粗，也不假装分得清。
 */
function sectionsOf(raw) {
  const paras = body(raw).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const marker = /^(?:第[一二三四五六七八九十百]{1,3}章|\d{1,2}[、.．]?)$/
  const out = []
  let current = null
  for (const para of paras) {
    if (marker.test(para)) {
      current = { no: parseInt(para, 10) || out.length + 1, paras: [] }
      out.push(current)
      continue
    }
    if (!current) { current = { no: 1, paras: [] }; out.push(current) }
    current.paras.push(para)
  }
  if (!out.length) out.push({ no: 1, paras: [] })
  return out
}

/**
 * S4.6 插叙配对闸：旧账要带金额与物证，且当下必须有一次回击。
 *
 * 「配对」的判据是顺序，不是内容：回击拍的拍号必须**大于**旧账拍。
 * 先回击后补叙等于没有铺垫，读者不会觉得这是清算，只会觉得这是插播。
 *
 * @param {{beats?: Array}} input 拍表（`flashback:{debt,amount,prop}`／`payoff:{kind,loss,exit}`）
 */
export function flashbackPairs({ beats = [] } = {}) {
  const rows = Array.isArray(beats) ? beats : []
  const flashcards = []
  const payoffs = []
  rows.forEach((beat, index) => {
    const no = beatNo(beat, index)
    const flash = beat?.flashback
    if (flash && typeof flash === 'object' && !Array.isArray(flash) && !isPlaceholderKind(flash.debt)) flashcards.push({ no, beat, flash })
    const pay = beat?.payoff
    if (pay && typeof pay === 'object' && !Array.isArray(pay) && !isPlaceholderKind(pay.kind)) payoffs.push({ no, beat, pay })
  })

  const issues = []
  const pairs = []
  for (const row of flashcards) {
    const debt = text(row.flash.debt).trim()
    const amount = text(row.flash.amount).trim()
    const prop = text(row.flash.prop).trim()
    if (!debt) issues.push(`第 ${row.no} 拍的插叙没写旧账是什么（flashback.debt）`)
    if (!amount) issues.push(`第 ${row.no} 拍的插叙没写金额或数量（flashback.amount）`)
    if (!prop) issues.push(`第 ${row.no} 拍的插叙没写物证（flashback.prop）`)
    const after = payoffs.filter((pay) => pay.no > row.no)
    if (!after.length) {
      issues.push(`第 ${row.no} 拍的旧账（${debt || '未命名'}）在它之后没有任何回击：铺垫成了白铺垫`)
      pairs.push({ flashback: row.no, payoff: null, debt, ok: false })
      continue
    }
    pairs.push({ flashback: row.no, payoff: after[0].no, debt, ok: true })
  }

  const paired = pairs.filter((row) => row.ok).length
  // 零插叙也要进 issues：只写 failures 会让「ok:false 但 craft 100 分」——报告自相矛盾。
  if (!flashcards.length) issues.push('拍表里没有插叙：旧账没有铺垫，配对无从判定')
  const failures = issues
  return {
    judgment: PLOT_JUDGMENT,
    note: PLOT_JUDGMENT_NOTE,
    ok: flashcards.length > 0 && issues.length === 0,
    measured: {
      flashbacks: flashcards.length,
      payoffs: payoffs.length,
      paired,
      unpaired: pairs.filter((row) => !row.ok).map((row) => row.flashback)
    },
    pairs,
    issues,
    failures
  }
}

/**
 * S5.4 计划兑现闸：主角提前做完的事必须都在正文露面，至少三件在高潮那节摊开。
 *
 * 第二参是**正文全文**，不是分节数组：闸段跑在编排器里，只有 `rawOutputs.S5.text`，
 * 分节要自己切（口径同 `v4gates.sectionsOf`）。
 *
 * @param {Array} planSteps `[{when,what,evidence,landedAt}]`
 * @param {string} rawBody 正文全文
 * @param {{minInClimax?: number}} [options] 高潮节至少摊开几件（默认 3，且不超过总件数）
 */
export function planLanding(planSteps = [], rawBody = '', { minInClimax = 3 } = {}) {
  const steps = (Array.isArray(planSteps) ? planSteps : [])
    .map((step, index) => ({ step, index }))
    .filter((row) => row.step && typeof row.step === 'object')
    .map((row) => {
      const what = text(row.step.what).trim()
      const evidence = text(row.step.evidence).trim()
      const when = text(row.step.when).trim()
      const landedAt = text(row.step.landedAt).trim()
      return {
        no: row.index + 1,
        what,
        evidence,
        when,
        landedAt,
        // 判定用它：有物证认物证（更硬），没有物证退到「做了什么」本身。
        anchor: evidence || what
      }
    })

  if (!steps.length) {
    return {
      judgment: PLOT_JUDGMENT,
      note: PLOT_JUDGMENT_NOTE,
      ok: false,
      measured: { steps: 0, landed: 0, inClimax: 0, missing: [] },
      rows: [],
      issues: ['没有计划表（planSteps）：主角「提前做完的事」没有交代，兑现无从判定'],
      failures: ['没有计划表（planSteps）：主角「提前做完的事」没有交代，兑现无从判定']
    }
  }

  const sections = sectionsOf(rawBody)
  const lastNo = sections[sections.length - 1].no
  const issues = []
  const missing = []
  const rows = steps.map((step) => {
    const best = landingSectionOf(step, sections)
    const landedSection = best ? best.section : null
    const mode = best ? best.mode : 'none'
    const token = best ? best.token : ''
    const landed = landedSection !== null
    if (!landed) missing.push(step.what || step.anchor)
    return { no: step.no, what: step.what, landed, section: landedSection, inClimax: landed && landedSection === lastNo, mode, token }
  })

  for (const row of rows) {
    if (!row.landed) issues.push(`第 ${row.no} 件计划（${row.what || '未命名'}）正文里一次没露面`)
  }
  // OS-321（V15）：高潮节不硬取「正文最后一节」——planSteps 声明的落点拍号与正文节号本就不同尺度，
  // 硬取末节会把「摊开在另一节」的真兑现判成假红。改按实际落点最集中的节读数；末节另报作对照。
  const bySection = new Map()
  for (const row of rows) {
    if (row.section === null) continue
    bySection.set(row.section, (bySection.get(row.section) || 0) + 1)
  }
  const climaxNo = bySection.size
    ? [...bySection.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
    : lastNo
  const inClimax = rows.filter((row) => row.section === climaxNo).length
  const need = Math.min(Number(minInClimax) || 0, rows.length)
  if (inClimax < need) {
    issues.push(`准备工作摊开最集中的是第 ${climaxNo} 节，只摊开 ${inClimax} 件准备工作，少于 ${need} 件；正文末节是第 ${lastNo} 节`)
  }

  return {
    judgment: PLOT_JUDGMENT,
    note: PLOT_JUDGMENT_NOTE,
    ok: issues.length === 0,
    measured: { steps: rows.length, landed: rows.filter((row) => row.landed).length, inClimax, missing },
    // OS-321：落点读数单列，不动 measured 既有形状（测试与下游按原键读）。
    landing: { climaxSection: climaxNo, lastSection: lastNo, bySection: Object.fromEntries(bySection) },
    rows,
    issues,
    failures: issues
  }
}

/**
 * S5.6 爽点兑现闸：爽点要付账——高潮那拍必须写清对手失去什么、主角怎么全身而退。
 *
 * 「爽点拍」＝拍表里带 `payoff` 的拍。不要求每拍都带，但高潮（拍号最大）必须带，
 * 而且 `loss`／`exit` 都不能空：只赢不付账是爽文里最廉价的一种，也很难让读者记住。
 *
 * @param {{beats?: Array, brief?: object}} input
 * @param {{minPayoffs?: number}} [options] 至少几个爽点拍（默认 3）
 */
export function payoffLanded({ beats = [], brief = null } = {}, { minPayoffs = 3 } = {}) {
  const rows = Array.isArray(beats) ? beats : []
  const payoffs = []
  rows.forEach((beat, index) => {
    const pay = beat?.payoff
    if (pay && typeof pay === 'object' && !Array.isArray(pay) && !isPlaceholderKind(pay.kind)) {
      payoffs.push({
        no: beatNo(beat, index),
        kind: text(pay.kind).trim(),
        loss: text(pay.loss).trim(),
        exit: text(pay.exit).trim()
      })
    }
  })

  const issues = []
  const need = Number(minPayoffs) || 0
  if (payoffs.length < need) {
    issues.push(`爽点拍只有 ${payoffs.length} 个，少于 ${need} 个：清算没有节奏，读者等不到`)
  }
  if (!payoffs.length) {
    issues.push('拍表里没有任何爽点拍（payoff）：爽点兑现无从判定')
    const failures = issues
    return {
      judgment: PLOT_JUDGMENT,
      note: PLOT_JUDGMENT_NOTE,
      ok: false,
      measured: { payoffs: 0, climax: null, hasLoss: false, hasExit: false },
      rows: [],
      issues,
      failures
    }
  }

  const climax = payoffs.reduce((best, row) => (row.no > best.no ? row : best), payoffs[0])
  const hasLoss = Boolean(climax.loss)
  const hasExit = Boolean(climax.exit)
  if (!hasLoss) issues.push(`高潮那拍（第 ${climax.no} 拍）没写对手失去什么（payoff.loss）`)
  if (!hasExit) issues.push(`高潮那拍（第 ${climax.no} 拍）没写主角怎么全身而退（payoff.exit）`)
  const noKind = payoffs.filter((row) => !row.kind).map((row) => row.no)
  if (noKind.length) issues.push(`第 ${noKind.join('、')} 拍的爽点没写类型（payoff.kind）`)

  const diagnosis = brief && typeof brief === 'object' ? text(brief.diagnosis).trim() : ''

  return {
    judgment: PLOT_JUDGMENT,
    note: PLOT_JUDGMENT_NOTE,
    ok: issues.length === 0,
    measured: {
      payoffs: payoffs.length,
      climax: climax.no,
      hasLoss,
      hasExit,
      need,
      ...(diagnosis ? { briefDiagnosis: diagnosis.slice(0, 60) } : {})
    },
    rows: payoffs,
    issues,
    failures: issues
  }
}
