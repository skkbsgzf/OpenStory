/**
 * v4 的两道确定性闸（`craft.workflow@1` 的一部分）——**纯函数零 I/O**。
 *
 * 出处 `tmp/nvpin/创作流程v4-选题体验与可读性.md`：
 *   · S4.5 首现校验：读者第一次遇到每个实体时，能不能认出「这是谁、谁的谁」；
 *   · S5.5 可读性闸：五条规则（直陈／因果／比喻密度／段首主语／人物开口）。
 *
 * 为什么不交给模型自检：v4 文档的原话是「五道闸，全部可复跑」。
 * 让模型自己判自己写得好不好，等于没有闸——它永远说自己写得动情。
 *
 * **判定性质必须随报告带回去**（`judgment:'heuristic'`）：这两道闸都是启发式，
 * 能抓「整节没有直陈句」「首现就是她」，抓不到「直陈了但写错了人」。
 * 报告里绝不许把这层近似说成精确判定。
 */

export const V4_JUDGMENT = 'heuristic'
export const V4_JUDGMENT_NOTE = '启发式判定：抓结构性缺失（整节没直陈句／首现就是代词），不校正误与写法优劣'

/** 比喻词：只用来数密度，不判断比喻好坏。 */
const METAPHOR = /(?:像是|好像|如同|仿佛|似的|一般|一样|宛如|犹如)/gu
/** 转折/因果连接词：R2 只认这一小撮，宁可漏判也不乱判。 */
const CAUSAL = /(?:因为|所以|可是|但是|后来|原来|其实|结果|于是)/
/** 台词：全角双引号或直角引号里有内容。 */
const SPEECH = /(?:[“「][^”」]{2,}[”」])/
/** 代词（段首判定与首现代入用）。 */
const PRONOUN = /^[\s]{0,2}(?:我|他|她|它|你|我们|他们|她们)/u

function body(text) {
  return String(text ?? '').replace(/\r\n/g, '\n')
}

/**
 * cast 名可能是带描述的整串——S3.cast[].name 被写成「方慧（主角／她，34 岁…）」。
 * 取「（」或「(」前的纯人名再做首现精确匹配；对象元素取其 name 字段。
 * addressMap 的键本来就是纯名，走同一函数也不改变结果。
 */
function pureName(value) {
  const raw = value && typeof value === 'object' ? value.name : value
  return String(raw ?? '').trim().split(/[（(]/u)[0].trim()
}

function cjkCount(text) {
  return (text.match(/[\u4e00-\u9fa5]/g) || []).length
}

function sentencesOf(paragraph) {
  return paragraph.split(/[。！？!?]/).map((s) => s.trim()).filter(Boolean)
}

/**
 * 按小节切段：`1、` / `2.` 这类标记行算小节头（与 `textMetrics` 同口径）。
 * 没有标记就整篇当一节——宁可粗，也不假装分得清。
 */
function sectionsOf(text) {
  const paras = body(text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const marker = /^(?:第[一二三四五六七八九十百]{1,3}章|\d{1,2}[、.．]?)$/
  const out = []
  let current = null
  for (const para of paras) {
    if (marker.test(para)) {
      current = { no: parseInt(para, 10) || out.length + 1, title: para, paras: [] }
      out.push(current)
      continue
    }
    if (!current) { current = { no: 1, title: '', paras: [] }; out.push(current) }
    current.paras.push(para)
  }
  if (!out.length) out.push({ no: 1, title: '', paras: [] })
  return out
}

/** R1：这一节有没有一句「人物＋动作＋结果」的直陈句（≥10 汉字、无比喻词）。 */
function hasPlainStatement(paragraphs, names) {
  for (const para of paragraphs) {
    for (const sentence of sentencesOf(para)) {
      if (cjkCount(sentence) < 10) continue
      if (METAPHOR.test(sentence)) { METAPHOR.lastIndex = 0; continue }
      METAPHOR.lastIndex = 0
      const someone = /[我他她你]/u.test(sentence) || names.some((name) => sentence.includes(name))
      if (someone) return true
    }
  }
  return false
}

/** R2：这一节有没有因果/转折句（连接词＋主语明确）。 */
function hasCausal(paragraphs, names) {
  for (const para of paragraphs) {
    for (const sentence of sentencesOf(para)) {
      if (!CAUSAL.test(sentence)) continue
      if (/[我他她你]/u.test(sentence) || names.some((name) => sentence.includes(name))) return true
    }
  }
  return false
}

/** R5：这一节有没有人物把情绪说出口的台词。 */
function hasSpeech(paragraphs) {
  return paragraphs.some((para) => SPEECH.test(para))
}

/**
 * 可读性闸（S5.5）：读者不是福尔摩斯——细节只能烘托，不能承载情节。
 * @param {string} text 正文
 * @param {{cast?: string[]}} [options] 人物名（用来判「段首是人物」）
 * @returns {object} 报告（带 judgment，可直接进 record 与打分）
 */
export function readabilityCheck(text = '', { cast = [] } = {}) {
  const names = (Array.isArray(cast) ? cast : []).map((name) => String(name ?? '').trim()).filter(Boolean)
  const raw = body(text)
  const cjk = cjkCount(raw)
  if (!cjk) {
    return {
      judgment: V4_JUDGMENT, note: V4_JUDGMENT_NOTE, ok: false,
      cjk: 0, passed: 0, total: 5, sections: [],
      rules: {}, failures: ['正文是空的：可读性无可判定']
    }
  }

  const sections = sectionsOf(raw)
  const detail = sections.map((section) => ({
    no: section.no,
    r1: hasPlainStatement(section.paras, names),
    r2: hasCausal(section.paras, names),
    r5: hasSpeech(section.paras)
  }))
  const missing = (key) => detail.filter((row) => !row[key]).map((row) => row.no)

  const metaphorHits = (raw.match(METAPHOR) || []).length
  METAPHOR.lastIndex = 0
  const metaphorPer1000 = cjk ? +((metaphorHits / (cjk / 1000)).toFixed(2)) : 0

  const paras = raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const headPerson = paras.filter((para) => PRONOUN.test(para) || names.some((name) => para.startsWith(name))).length
  const headPronoun = paras.filter((para) => PRONOUN.test(para)).length
  const ratioPerson = paras.length ? +(headPerson / paras.length).toFixed(3) : 0
  const ratioPronoun = paras.length ? +(headPronoun / paras.length).toFixed(3) : 0

  const limits = { metaphorMaxPer1000: 6, headPersonMin: 0.6, headPronounMax: 0.25 }
  const rules = {
    r1: { pass: missing('r1').length === 0, missing: missing('r1'), desc: '每节都有直陈句（人物＋动作＋结果，≥10 字、无比喻词）' },
    r2: { pass: missing('r2').length === 0, missing: missing('r2'), desc: '每节都有因果/转折句（连接词＋主语明确）' },
    r3: { pass: metaphorPer1000 <= limits.metaphorMaxPer1000, value: metaphorPer1000, limit: limits.metaphorMaxPer1000, desc: '比喻密度 ≤6/千字' },
    r4a: { pass: ratioPerson >= limits.headPersonMin, value: ratioPerson, min: limits.headPersonMin, desc: '段首为人物 ≥60%' },
    r4b: { pass: ratioPronoun <= limits.headPronounMax, value: ratioPronoun, max: limits.headPronounMax, desc: '段首为代词 ≤25%' },
    r5: { pass: missing('r5').length === 0, missing: missing('r5'), desc: '每节都有把情绪说出口的台词' }
  }

  const failures = []
  if (!rules.r1.pass) failures.push(`全靠暗示：第 ${rules.r1.missing.join('、')} 节没有直陈句`)
  if (!rules.r2.pass) failures.push(`只有并置：第 ${rules.r2.missing.join('、')} 节没有因果/转折句`)
  if (!rules.r3.pass) failures.push(`比喻密度 ${metaphorPer1000}/千字 > ${limits.metaphorMaxPer1000}`)
  if (!rules.r4a.pass) failures.push(`段首为人物 ${ratioPerson} < ${limits.headPersonMin}`)
  if (!rules.r4b.pass) failures.push(`段首为代词 ${ratioPronoun} > ${limits.headPronounMax}`)
  if (!rules.r5.pass) failures.push(`没人说话：第 ${rules.r5.missing.join('、')} 节没有台词`)

  // 口径是**五条**（R1–R5）：R4 的 a/b 两面同时成立才算这一条过，
  // 不然全过时 passed 会变成 6 > total 5，分数溢出成 120%。
  const passedGroups = [
    rules.r1.pass,
    rules.r2.pass,
    rules.r3.pass,
    rules.r4a.pass && rules.r4b.pass,
    rules.r5.pass
  ].filter(Boolean).length
  const passed = passedGroups
  return {
    judgment: V4_JUDGMENT,
    note: V4_JUDGMENT_NOTE,
    ok: failures.length === 0,
    cjk,
    sections: detail,
    rules,
    passed,
    total: 5,
    failures
  }
}

/**
 * 首现与称呼闸（S4.5）：每个实体在拍表里第一次出现时，读者能不能认出。
 * 认设计意图：**延后首现不是错**（诡计要藏），但「先出现代词、名字很久才给」是错。
 * @param {{beats?: Array, addressMap?: object, cast?: string[]}} input
 */
export function firstMentionReport({ beats = [], addressMap = {}, cast = [] } = {}) {
  const rows = Array.isArray(beats) ? beats : []
  const map = addressMap && typeof addressMap === 'object' ? addressMap : {}
  const names = new Set((Array.isArray(cast) ? cast : []).map(pureName).filter(Boolean))
  for (const key of Object.keys(map)) if (String(key).trim()) names.add(pureName(key))

  const texts = rows.map((beat) => {
    const parts = [beat?.function, beat?.prop, beat?.event, beat?.scene, beat?.summary]
    return parts.filter((part) => typeof part === 'string').join(' ')
  })

  // OS-320e：代词启发只在「这一拍没有任何实体的名/称呼」时才生效——
  // 一拍里出现了别家的 label（或本实体的 label），「他/她」就有先行词，不能算另一个未具名实体的代词先现。
  // 真跑第 1 拍「陈穗…她」本指陈穗，旧逻辑却把朱桂英/方琴都记成「第 1 拍就用他/她」。
  const allLabels = []
  for (const name of names) {
    const labels = [name, ...(Array.isArray(map[name]) ? map[name] : [])]
      .map((item) => String(item ?? '').trim()).filter(Boolean)
    allLabels.push(...labels)
  }
  const beatHasLabel = texts.map((line) => allLabels.some((label) => line.includes(label)))

  const entities = []
  for (const name of names) {
    const labels = [name, ...(Array.isArray(map[name]) ? map[name] : [])].map((item) => String(item ?? '').trim()).filter(Boolean)
    let nameBeat = null
    let token = ''
    let pronounBeat = null
    texts.forEach((line, index) => {
      const beatNo = Number(rows[index]?.i) || index + 1
      const hit = labels.find((label) => line.includes(label))
      if (hit && nameBeat === null) { nameBeat = beatNo; token = hit }
      if (pronounBeat === null && !beatHasLabel[index] && /[他她]/u.test(line) && nameBeat === null) pronounBeat = beatNo
    })
    const ok = nameBeat !== null && (pronounBeat === null || nameBeat <= pronounBeat)
    entities.push({
      name,
      labels,
      firstBeat: nameBeat,
      token,
      pronounFirstAt: pronounBeat,
      ok,
      note: nameBeat === null
        ? '整份拍表没提到这个名字：要么漏了这个人，要么该补称呼映射'
        : (ok ? '' : `第 ${pronounBeat} 拍就用「他/她」，名字到第 ${nameBeat} 拍才给`)
    })
  }

  const covered = entities.filter((row) => row.ok).length
  const failures = entities.filter((row) => !row.ok).map((row) => `${row.name}：${row.note}`)
  return {
    judgment: V4_JUDGMENT,
    note: V4_JUDGMENT_NOTE,
    ok: entities.length > 0 && failures.length === 0,
    beats: rows.length,
    entities,
    covered,
    total: entities.length,
    failures: entities.length ? failures : ['拍表里没有任何具名人物：首现无可判定']
  }
}
