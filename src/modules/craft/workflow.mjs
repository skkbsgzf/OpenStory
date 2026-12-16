/**
 * 创作流水线内核（craft.workflow@1）——阶段定义、双维打分、自修判据、stale 判定。
 *
 * 设计依据 docs/adr/0004-craft-workflow.md：
 *   · 形式死线（字数、小节数）只计分，权重 10%，**永不阻塞**；
 *     （OS-307：句长/段长/对话占比/标点密度是文风读数，不进形式分、不进自修提示——
 *     作者从未要求句式长短，之前把它们写进打分只会逼模型把完整描写拆成碎句。）
 *   · 硬停止只有三种：tokenBudget 用尽、deadlineMs 到达、作者 cancel；
 *   · 每段最多 maxAttempts 次自修，整链最多 maxRounds 轮，用尽带 degraded 前进。
 *
 * 本文件纯函数零 I/O：不读盘、不发请求；只 import 协议层纯函数 `textProbes.repetitionProbe`（OS-315）。
 */
import { repetitionProbe } from '../../protocol/textProbes.mjs'

export const WORKFLOW_VERSION = 1

/**
 * 阶段顺序（S6 是归档记分，不是写作段）。
 *
 * v4（OS-300，2026-12-14）补进三段——出处 `tmp/nvpin/创作流程v4-选题体验与可读性.md`：
 *   · S3.5 视角与信息差：主视角设定＋称呼映射表＋信息差账本（上帝知道≠读者知道）；
 *   · S4.5 首现校验：读者第一次遇到每个实体能否认出（确定性闸，`v4gates.firstMentionReport`）；
 *   · S5.5 可读性闸：直陈／因果／比喻密度／段首主语／人物开口（`v4gates.readabilityCheck`）。
 * 后两段是**闸不是写作**：它们不问模型，只跑规则，所以「可复跑」。
 */
export const STAGES = Object.freeze([
  Object.freeze({ id: 'S0', label: '读者体验', produces: 'brief' }),
  Object.freeze({ id: 'S1', label: '一件具体的事', produces: 'brief' }),
  Object.freeze({ id: 'S2', label: '研究（细节＋同类）', produces: 'brief' }),
  Object.freeze({ id: 'S3', label: '人物（selfLie／hisLogic）', produces: 'fact' }),
  Object.freeze({ id: 'S3.5', label: '视角与信息差（称呼映射＋账本）', produces: 'fact' }),
  Object.freeze({ id: 'S4', label: '拍表（12 拍＋代价＋创新）', produces: 'fact' }),
  Object.freeze({ id: 'S4.5', label: '首现校验（闸）', produces: 'check' }),
  // OS-303：三道内容闸，管「情节有没有兑现」，与 S4.5／S5.5 那两道「写得好不好读」分工不同。
  Object.freeze({ id: 'S4.6', label: '插叙配对（闸）', produces: 'check' }),
  Object.freeze({ id: 'S5', label: '成稿（分块写）', produces: 'prose' }),
  // 计划兑现要读正文（「每件计划在正文露面」），所以它必须排在成稿之后，不是 S4.7。
  Object.freeze({ id: 'S5.4', label: '计划兑现（闸）', produces: 'check' }),
  Object.freeze({ id: 'S5.5', label: '可读性闸（五条）', produces: 'check' }),
  Object.freeze({ id: 'S5.6', label: '爽点兑现（闸）', produces: 'check' }),
  Object.freeze({ id: 'S6', label: '归档记分', produces: 'record' })
])

export const STAGE_IDS = Object.freeze(STAGES.map((stage) => stage.id))

/** 默认阈值：作者口径 1–2 万字；死线权重 0.1。 */
export const DEFAULT_THRESHOLDS = Object.freeze({
  wordsMin: 10000,
  wordsMax: 20000,
  formWeight: 0.1,
  formTarget: 60,
  craftTarget: 60,
  maxAttempts: 2,
  maxRounds: 2,
  tokenBudget: 120000,
  deadlineMs: 1800000,
  detailMin: 8,
  worksMin: 3,
  beatsMin: 10,
  beatsMax: 14,
  // 形式分项（只影响 form 分，不拦路）：只剩「写够了没有」两个完成度指标——
  // 字数与小节数。风格类读数（句长/段长/对话/标点）归 text 分析与 check 报告，不再当尺寸。
  sectionsMin: 8,
  sectionsMax: 14
})

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** 合并并夹紧阈值；作者口径与语料口径都不写死在调用处。 */
export function normalizeThresholds(patch = {}) {
  const merged = { ...DEFAULT_THRESHOLDS, ...(patch && typeof patch === 'object' ? patch : {}) }
  const out = {}
  for (const [key, fallback] of Object.entries(DEFAULT_THRESHOLDS)) out[key] = num(merged[key], fallback)
  out.formWeight = Math.min(1, Math.max(0, out.formWeight))
  out.maxAttempts = Math.min(5, Math.max(1, Math.trunc(out.maxAttempts)))
  out.maxRounds = Math.min(5, Math.max(1, Math.trunc(out.maxRounds)))
  if (out.wordsMax < out.wordsMin) out.wordsMax = out.wordsMin
  return out
}

/** 正文形式指纹（与 tools/pipeline 同口径：段=空行分段，小节=纯数字段落）。 */
export function textMetrics(text = '') {
  const raw = String(text ?? '').replace(/\r\n/g, '\n')
  const cjk = (raw.match(/[\u4e00-\u9fa5]/g) || []).length
  const paras = raw.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  const body = paras.filter((p) => !/^\d{1,2}、$/.test(p))
  const dialogue = body.filter((p) => /^[“「"]/.test(p)).length
  const sentences = raw.split(/[。！？]/).filter((x) => x.trim()).length
  const ellipsis = (raw.match(/…{1,}/g) || []).length
  const exclaim = (raw.match(/！/g) || []).length
  // 小节按全部段落数（标记段本身即小节），与 tools/pipeline 同口径。
  const sections = paras.filter((p) => /^(?:第[一二三四五六七八九十百]{1,3}章|\d{1,2}[、.．]?)$/.test(p)).length
  const inner = [...raw.matchAll(/“([^”]*)”/g)].reduce((sum, m) => sum + m[1].length, 0)
  return {
    cjk,
    paras: body.length,
    avgPara: body.length ? +(cjk / body.length).toFixed(1) : 0,
    sentences,
    avgSentence: sentences ? +(cjk / sentences).toFixed(2) : 0,
    dialogueParas: dialogue,
    dialogueRatio: body.length ? +(dialogue / body.length).toFixed(3) : 0,
    dialogueCharRatio: cjk ? +((inner / cjk) * 100).toFixed(1) : 0,
    ellipsisPer1000: cjk ? +((ellipsis / (cjk / 1000))).toFixed(2) : 0,
    exclaimPer1000: cjk ? +((exclaim / (cjk / 1000))).toFixed(2) : 0,
    sections
  }
}

function scoreRange(value, min, max) {
  if (!Number.isFinite(value)) return 0
  if (value >= min && value <= max) return 1
  const span = Math.max(1e-6, max - min)
  if (value < min) return Math.max(0, 1 - (min - value) / span)
  return Math.max(0, 1 - (value - max) / span)
}

function has(text) {
  return String(text ?? '').trim().length > 0
}

/**
 * 三个内容闸的产物键（OS-303）：闸名 → `outputs` 里的键。
 * 与 `workflowRunner.runGateStage` 写回时用同一张表，两处不一致就会「闸跑了但打 0 分」。
 */
export const GATE_REPORT_KEYS = Object.freeze({ 'S4.6': 'flashback', 'S5.4': 'plan', 'S5.6': 'payoff' })

function gateReportOf(stageId, outputs = {}) {
  const key = GATE_REPORT_KEYS[stageId]
  return key ? (outputs?.[key] ?? null) : null
}

/** 形式分（0–100）：只用于计分与报告，不参与是否前进的判定。 */
export function formScore(stageId, outputs = {}, thresholds = DEFAULT_THRESHOLDS) {
  const t = thresholds
  const notes = []
  let ratio = 0

  if (stageId === 'S0') {
    const brief = outputs.brief ?? {}
    const keys = ['reader', 'situation', 'wantsToSee', 'pov', 'readerPosition', 'cost', 'viable', 'diagnosis']
    const filled = keys.filter((k) => has(brief[k])).length
    const lists = ['resonance', 'thrill', 'tears', 'laugh'].filter((k) => Array.isArray(brief[k])).length
    const score = filled / keys.length
    const listScore = lists / 4
    ratio = score * 0.8 + listScore * 0.2
    if (filled < keys.length) notes.push(`读者体验缺 ${keys.length - filled} 项`)
    if (lists < 4) notes.push(`共鸣/爽/泪/笑 只给了 ${lists} 类`)
  } else if (stageId === 'S1') {
    const why = String(outputs.concern?.why ?? '')
    const confusion = String(outputs.concern?.confusion ?? '')
    ratio = (Math.min(1, why.length / 60) * 0.6) + (Math.min(1, confusion.length / 10) * 0.4)
    if (why.length < 60) notes.push(`关切只有 ${why.length} 字（目标 ≥60）`)
    if (confusion.length < 10) notes.push('困惑太短或缺失')
  } else if (stageId === 'S2') {
    const details = Array.isArray(outputs.lifeDetails) ? outputs.lifeDetails : []
    const withWhere = details.filter((d) => has(d?.where)).length
    const works = Array.isArray(outputs.works) ? outputs.works : []
    ratio = (Math.min(1, details.length / t.detailMin) * 0.5)
      + (details.length ? (withWhere / details.length) * 0.3 : 0)
      + (Math.min(1, works.length / t.worksMin) * 0.2)
    if (details.length < t.detailMin) notes.push(`细节 ${details.length} 条（目标 ≥${t.detailMin}）`)
    if (withWhere < details.length) notes.push(`${details.length - withWhere} 条细节没出处`)
    if (works.length < t.worksMin) notes.push(`同类作品 ${works.length} 部（目标 ≥${t.worksMin}）`)
  } else if (stageId === 'S3') {
    const cast = Array.isArray(outputs.cast) ? outputs.cast : []
    const hasLie = cast.some((c) => has(c?.selfLie))
    const hasLogic = has(outputs.antagonist?.hisLogic)
    ratio = (hasLie ? 0.5 : 0) + (hasLogic ? 0.5 : 0)
    if (!hasLie) notes.push('主角没有 selfLie')
    if (!hasLogic) notes.push('对手没有站得住的逻辑')
  } else if (stageId === 'S3.5') {
    // 视角与信息差：判「有没有把上帝知道的东西翻译成读者能知道的」。
    // 上帝知道≠读者知道，所以称呼映射表与信息差账本都要有；缺一样就点名缺哪样。
    const pov = outputs.pov ?? {}
    const map = outputs.addressMap && typeof outputs.addressMap === 'object' ? outputs.addressMap : {}
    const gap = Array.isArray(outputs.infoGap) ? outputs.infoGap : []
    const tricks = Array.isArray(outputs.tricks) ? outputs.tricks : []
    const povSaid = has(pov.who) || has(pov.position)
    const named = Object.keys(map).filter((key) => Array.isArray(map[key]) ? map[key].length : has(map[key]))
    const filled = [povSaid, named.length > 0, gap.length > 0, tricks.length > 0].filter(Boolean).length
    ratio = filled / 4
    if (!povSaid) notes.push('没有主视角设定（who／position）')
    if (!named.length) notes.push('称呼映射表是空的：上帝名没翻译成读者能懂的说法')
    if (!gap.length) notes.push('没有信息差账本（谁在第几拍还不知道什么）')
    if (!tricks.length) notes.push('没有诡计伏笔清单')
  } else if (stageId === 'S4') {
    const beats = Array.isArray(outputs.beats) ? outputs.beats : []
    const irreversible = beats.filter((b) => b?.cost?.level === 2 && has(b?.cost?.event)).length
    const innovation = has(outputs.innovation)
    ratio = (Math.min(1, beats.length / t.beatsMin) * 0.5)
      + (irreversible > 0 ? 0.3 : 0)
      + (innovation ? 0.2 : 0)
    if (beats.length < t.beatsMin) notes.push(`拍表 ${beats.length} 拍（目标 ≥${t.beatsMin}）`)
    if (!irreversible) notes.push('没有锁死不可逆代价')
    if (!innovation) notes.push('没有指认创新落点')
  } else if (stageId === 'S4.5') {
    // 首现闸：报告由 v4gates.firstMentionReport 出，这里只读覆盖率，不重算。
    const report = outputs.firstMention
    if (!report) {
      notes.push('没有首现报告（闸没跑）')
    } else {
      const total = Number(report.total) || 0
      ratio = total ? (Number(report.covered) || 0) / total : 0
      for (const failure of report.failures || []) notes.push(failure)
    }
  } else if (stageId === 'S5') {
    // OS-307：形式分只管完成度（写够字数、分够小节）。句长/段长/对话占比/省略号频次是文风读数，
    // 不参与打分，也不再出现在自修提示里——以前「长达标的句均」会把深入描写的长句逼回碎句。
    const m = outputs.metrics ?? textMetrics(outputs.text)
    const words = scoreRange(m.cjk, t.wordsMin, t.wordsMax)
    const secs = scoreRange(m.sections, t.sectionsMin, t.sectionsMax)
    ratio = words * 0.7 + secs * 0.3
    if (words < 1) notes.push(`字数 ${m.cjk}（目标 ${t.wordsMin}–${t.wordsMax}）`)
    if (secs < 1) notes.push(`小节数 ${m.sections}（目标 ${t.sectionsMin}–${t.sectionsMax}）`)
  } else if (stageId === 'S5.5') {
    // 可读性闸：五条规则过几条就是几分之几。报告由 v4gates.readabilityCheck 出，这里不重算。
    const report = outputs.readability
    if (!report) {
      notes.push('没有可读性报告（闸没跑）')
    } else {
      const total = Number(report.total) || 5
      ratio = (Number(report.passed) || 0) / total
      for (const failure of report.failures || []) notes.push(failure)
    }
  } else if (stageId === 'S4.6' || stageId === 'S5.4' || stageId === 'S5.6') {
    // 内容闸的形式分只回答「闸有没有跑起来并带回报告」：闸未跑一律 0，
    // 不产「看起来通过」的假读数；闸的严格程度由 craftScore 按问题条数算（OS-303 批注 B）。
    const report = gateReportOf(stageId, outputs)
    ratio = report ? 1 : 0
    // 问题条目由 craftScore 逐条带回（`scoreStage` 会把两份 notes 合起来）：
    // 这里再 push 一遍，同一句话会在报告里出现两次。
    if (!report) notes.push('闸没有带回报告：不产假分数')
  } else if (stageId === 'S6') {
    // 定位是「归档有没有交代」：模型给的是 `{archive:"一句话"}`，编排器也可能给 `{ref}`，
    // 两种都算有。旧版只认 ref，于是默认流程的 S6 form 恒为 0（永远 degraded）——那是量错了对象。
    const archive = outputs.archive
    const said = archive && (typeof archive === 'string' ? archive.trim() : (archive.ref || archive.archive))
    ratio = said ? 1 : 0
    if (ratio < 1) notes.push('没有归档记录')
  }

  return { score: Math.round(Math.min(1, Math.max(0, ratio)) * 100), notes }
}

/** 创作分（0–100）：品类覆盖／设计深度／创新，三条都从交付物里取证据。 */
export function craftScore(stageId, outputs = {}) {
  const notes = []
  let score = 0

  if (stageId === 'S0') {
    const brief = outputs.brief ?? {}
    const specificity = Math.min(1, String(brief.reader ?? '').length / 40)
    const thrill = Number(brief.thrillScore)
    const judged = has(brief.viable) ? 1 : 0
    score = specificity * 40 + (Number.isFinite(thrill) ? (Math.min(3, Math.max(0, thrill)) / 3) * 40 : 0) + judged * 20
    if (!Number.isFinite(thrill)) notes.push('爽点强度未打分')
  } else if (stageId === 'S1') {
    const why = String(outputs.concern?.why ?? '')
    const confusion = String(outputs.concern?.confusion ?? '')
    const provenance = has(outputs.concern?.provenance) ? 1 : 0
    score = Math.min(1, why.length / 120) * 40 + Math.min(1, confusion.length / 60) * 40 + provenance * 20
    if (!provenance) notes.push('关切没有 provenance（禁止伪造亲历）')
  } else if (stageId === 'S2') {
    const details = Array.isArray(outputs.lifeDetails) ? outputs.lifeDetails : []
    const kinds = new Set(details.map((d) => String(d?.kind ?? 'unknown')))
    const concrete = details.filter((d) => String(d?.detail ?? '').length >= 12).length
    const works = Array.isArray(outputs.works) ? outputs.works : []
    const worksDeep = works.filter((w) => has(w?.good) && has(w?.bad)).length
    score = Math.min(1, concrete / 8) * 40 + Math.min(1, kinds.size / 3) * 30 + Math.min(1, worksDeep / 3) * 30
    if (kinds.size < 2) notes.push('细节来源单一')
  } else if (stageId === 'S3') {
    const cast = Array.isArray(outputs.cast) ? outputs.cast : []
    const lie = cast.map((c) => String(c?.selfLie ?? '').length).sort((a, b) => b - a)[0] ?? 0
    const logic = String(outputs.antagonist?.hisLogic ?? '').length
    const relations = Array.isArray(outputs.relations) ? outputs.relations.length : 0
    score = Math.min(1, lie / 40) * 40 + Math.min(1, logic / 60) * 40 + (relations ? 20 : 0)
  } else if (stageId === 'S3.5') {
    // 深度看三件事：称呼给得够不够（读者能不能对上号）、账本条目能不能落地到拍、诡计有没有兑现拍。
    const map = outputs.addressMap && typeof outputs.addressMap === 'object' ? outputs.addressMap : {}
    const gap = Array.isArray(outputs.infoGap) ? outputs.infoGap : []
    const tricks = Array.isArray(outputs.tricks) ? outputs.tricks : []
    const names = Object.keys(map)
    const aliases = names.map((key) => (Array.isArray(map[key]) ? map[key].length : (has(map[key]) ? 1 : 0)))
    const mapDepth = names.length ? aliases.reduce((sum, n) => sum + n, 0) / names.length : 0
    const landed = gap.filter((row) => Number.isFinite(Number(row?.beat)) && String(row?.what ?? row?.note ?? '').length >= 12).length
    const paid = tricks.filter((row) => Number.isFinite(Number(row?.payBeat)) || has(row?.pay)).length
    score = Math.min(1, mapDepth / 2) * 40
      + (gap.length ? Math.min(1, landed / gap.length) * 40 : 0)
      + (tricks.length ? Math.min(1, paid / tricks.length) * 20 : 0)
    if (names.length && mapDepth < 2) notes.push('称呼平均不到 2 个：读者可能对不上号')
    if (gap.length && landed < gap.length) notes.push(`${gap.length - landed} 条信息差没落到具体拍`)
    if (tricks.length && paid < tricks.length) notes.push(`${tricks.length - paid} 个诡计没写兑现拍`)
  } else if (stageId === 'S4') {
    const beats = Array.isArray(outputs.beats) ? outputs.beats : []
    const withProp = beats.filter((b) => has(b?.prop)).length
    const irreversible = beats.filter((b) => b?.cost?.level === 2).length
    const innovation = String(outputs.innovation ?? '').length
    score = Math.min(1, withProp / Math.max(1, beats.length)) * 40 + Math.min(1, irreversible / 2) * 30 + Math.min(1, innovation / 60) * 30
    if (!withProp) notes.push('拍表没有物证')
  } else if (stageId === 'S4.5') {
    const report = outputs.firstMention
    if (report) {
      const total = Number(report.total) || 0
      const covered = Number(report.covered) || 0
      const firsts = (report.entities || []).map((row) => Number(row?.firstBeat)).filter((n) => Number.isFinite(n))
      const earliest = firsts.length ? Math.min(...firsts) : null
      // 首现要早：v4 的痛点就是「第 10 字是『她』、第 129 字才给名字」。
      const early = earliest !== null && earliest <= 3 ? 1 : 0
      score = (total ? covered / total : 0) * 70 + early * 30
      if (earliest !== null && !early) notes.push(`主角首现在第 ${earliest} 拍：开头三拍内认不出是谁`)
    }
  } else if (stageId === 'S5') {
    const check = outputs.check
    const mode = check?.mode === 'reference' || check?.mode === 'lock' ? check.mode : (check ? 'lock' : '')
    const styleRows = Array.isArray(check?.style) ? check.style : []
    const styleOk = styleRows.length ? styleRows.filter((r) => r.ok !== false).length / styleRows.length : 0
    if (mode === 'reference') {
      // OS-305：素材是素材不是锁——覆盖率不当门槛，也不拿文风限值当合规门槛。
      // OS-307：reference 下文风限值只是 check 里的读数（style[]），不再乘分——
      // 文学需求与文风指纹冲突时（例如多留白让对话占比偏低）不扣分、不逼自修、不许拆句凑指标。
      // 创作分只看「素材用上几成（60）＋没有整段照抄（40）」；照抄率越高反而扣分。
      const readings = check?.content?.readings || {}
      const used = Number(readings.usedRatio)
      const copied = Number(readings.copyRatio)
      const usedOk = Number.isFinite(used) ? Math.min(1, Math.max(0, used)) : 0
      const freshOk = Number.isFinite(copied) ? 1 - Math.min(1, Math.max(0, copied)) : 0
      score = usedOk * 60 + freshOk * 40
      // OS-308：素材兑现读数留在 check.readings 里，不再写进 score.notes——
      // 否则会被编排器当作「上一轮的问题」回灌给写手，形成又一条越权提示。
    } else {
      const coverage = Number(check?.content?.coverage)
      score = (Number.isFinite(coverage) ? Math.min(1, coverage) : 0) * 60 + styleOk * 40
      if (!Number.isFinite(coverage)) notes.push('没有内容兑现读数（代理判定）')
    }
  } else if (stageId === 'S5.5') {
    // 五条规则不等重：读者读不下去，多半是「全靠暗示」「逻辑跟不上」「没人说话」这三条。
    const rules = outputs.readability?.rules
    if (rules) {
      const weights = { r1: 25, r2: 25, r5: 20, r3: 15, r4a: 8, r4b: 7 }
      for (const [key, weight] of Object.entries(weights)) {
        if (rules[key]?.pass) score += weight
        else if (rules[key] && Number.isFinite(Number(rules[key].value))) notes.push(`${key} 不达标：${rules[key].value}（${rules[key].desc}）`)
      }
    }
  } else if (stageId === 'S4.6' || stageId === 'S5.4' || stageId === 'S5.6') {
    // 通过＝100，每条问题扣 20。闸不阻塞流程，但这个分进均值——
    // 「红着继续跑」必须在报告里看得见，否则等于没有闸。
    const report = gateReportOf(stageId, outputs)
    if (!report) {
      notes.push('没有内容闸报告（闸没跑）')
    } else {
      const issues = Array.isArray(report.issues) ? report.issues.length : 0
      score = Math.max(0, 100 - issues * 20)
      for (const issue of (report.issues || [])) notes.push(issue)
    }
  } else if (stageId === 'S6') {
    const parts = ['archive', 'score', 'events'].filter((k) => outputs[k]).length
    score = (parts / 3) * 100
  }

  return { score: Math.round(Math.min(100, Math.max(0, score))), notes }
}

/** 总分：形式只占 formWeight（默认 0.1）。 */
export function totalScore(form, craft, formWeight = DEFAULT_THRESHOLDS.formWeight) {
  const w = Math.min(1, Math.max(0, num(formWeight, DEFAULT_THRESHOLDS.formWeight)))
  return +(Number(craft || 0) * (1 - w) + Number(form || 0) * w).toFixed(1)
}

/**
 * 一段的完整评分。
 * @returns {{form:number, craft:number, total:number, degraded:boolean, notes:string[]}}
 */
export function scoreStage(stageId, outputs = {}, thresholds = DEFAULT_THRESHOLDS) {
  const t = normalizeThresholds(thresholds)
  const form = formScore(stageId, outputs, t)
  const craft = craftScore(stageId, outputs)
  const total = totalScore(form.score, craft.score, t.formWeight)
  return {
    form: form.score,
    craft: craft.score,
    total,
    // 死线不达标＝degraded，不改状态（ADR 0004）
    degraded: form.score < t.formTarget,
    notes: [...craft.notes, ...form.notes]
  }
}

/** 产物是否过期：hash 与当前内容不一致即 stale（不阻塞，只触发重算）。 */
export function isStale(artifact, currentHash) {
  if (!artifact) return true
  if (!has(artifact.hash)) return true
  if (!has(currentHash)) return false
  return String(artifact.hash) !== String(currentHash)
}

/** 下一个该跑的阶段：第一个未通过或 stale 的段；全通过返回 null。 */
export function nextStage(record, hashes = {}) {
  const stages = Array.isArray(record?.stages) ? record.stages : []
  for (const id of STAGE_IDS) {
    const row = stages.find((s) => s?.id === id)
    if (!row || row.status !== 'passed') return id
    const stale = (row.artifacts ?? []).some((a) => isStale(a, hashes[a?.ref]))
    if (stale) return id
  }
  return null
}

/**
 * 整条 run 的判定（供 finalize 用）。
 *
 * `stageIds` 由调用方按**工作流定义**传入（OS-297：阶段表不再固定 7 段）；
 * 自定义段若不带打分（`score.scored === false`），只算「跑过」，不进均值——
 * 否则一个「纯能力组合段」会把全链分数稀释成假读数。
 * `qualified` 区分「跑完」与「达标」：字数/文风未达标时 done 仍为 true（ADR ④ 不阻塞），
 * 但 qualified 为 false，界面与报告不许再把「跑完」说成「写好了」。
 */
export function summarizeRun(record, stageIds = STAGE_IDS) {
  const ids = Array.isArray(stageIds) && stageIds.length ? stageIds : STAGE_IDS
  const stages = Array.isArray(record?.stages) ? record.stages : []
  // 只数**本条定义**的段：续跑换一条定义时，旧 record 里残留的别条段的 passed 行
  // 会把 `passed.length === ids.length` 凑成 done（闸其实一次没跑，界面却写「已完成」）。
  const passed = stages.filter((s) => ids.includes(s?.id) && s.status === 'passed')
  // OS-297：没有打分的段只算跑过，不进均值。
  const scored = passed.filter((s) => !s?.score || s.score.scored !== false)
  const degraded = passed.filter((s) => s?.score?.degraded)
  const avg = (key) => (scored.length ? +(scored.reduce((sum, s) => sum + Number(s?.score?.[key] || 0), 0) / scored.length).toFixed(1) : 0)
  const t = record?.thresholds ?? DEFAULT_THRESHOLDS
  const form = avg('form')
  const craft = avg('craft')
  return {
    done: passed.length === ids.length,
    passed: passed.length,
    total: ids.length,
    degradedStages: degraded.map((s) => s.id),
    form,
    craft,
    score: avg('total'),
    qualified: form >= num(t.formTarget, DEFAULT_THRESHOLDS.formTarget) && craft >= num(t.craftTarget, DEFAULT_THRESHOLDS.craftTarget)
  }
}

/* ---------- OS-308：流程遵循度审计（纯函数，跑完后给「蓝图是否被遵循」一个确定性判断） ---------- */

function trimmed(value) {
  return String(value ?? '').trim()
}

/** 物证/计划锚是否落到正文：整串命中或 2-gram 覆盖 ≥25%（允许改写，不要求逐字照抄）。 */
function anchorLanded(anchor, bodyText) {
  const clean = trimmed(anchor).replace(/\s+/gu, '')
  if (!clean) return { checked: false, hit: true, ratio: 1 }
  const body = trimmed(bodyText).replace(/\s+/gu, '')
  if (body.includes(clean)) return { checked: true, hit: true, ratio: 1 }
  if (clean.length < 2) return { checked: true, hit: false, ratio: 0 }
  const grams = []
  for (let i = 0; i + 1 < clean.length; i += 1) grams.push(clean.slice(i, i + 2))
  const hitCount = grams.filter((gram) => body.includes(gram)).length
  const ratio = +(hitCount / grams.length).toFixed(2)
  return { checked: true, hit: ratio >= 0.25, ratio }
}

/**
 * 流程遵循度审计：不判文学好坏，只判「蓝图有没有被照做」——
 *   ① 主编单完整性：每拍有没有 treatment/purpose（塑造意义）/note（写法）/context（上下文配合），
 *      arc/voice 是否给出；
 *   ② 写手单兑现：小节标记是否齐、主编单指到的物证有没有落到正文、计划表是否摊开、
 *      写后 check 有没有可疑新造金额；
 *   ③ 诊断一律回主编维度（owner:'editor', retryTarget:'S4.8'）——写手不背锅，
 *      出问题先查主编有没有把「怎么写出这个效果」交代清楚。
 */
export function auditProcess({ rhythm = null, beats = [], text = '', planSteps = [], expectedSections = 0, check = null } = {}) {
  const bodyText = String(text ?? '')
  const rawBeats = Array.isArray(beats) ? beats : []
  const orders = Array.isArray(rhythm?.beats) ? rhythm.beats : []
  const orderByI = new Map()
  for (const row of orders) {
    const i = Number(row?.i)
    if (Number.isFinite(i)) orderByI.set(i, row)
  }
  const findings = []
  const add = (level, code, detail, owner = 'editor') => findings.push({
    level, code, detail, owner, retryTarget: owner === 'editor' ? 'S4.8' : 'S5'
  })

  const count = (list, ok) => list.filter(ok).length
  const hasTreatment = count(orders, (row) => trimmed(row?.treatment)) / Math.max(1, orders.length)
  const purposeOk = count(orders, (row) => trimmed(row?.purpose)) / Math.max(1, orders.length)
  const noteOk = count(orders, (row) => trimmed(row?.note)) / Math.max(1, orders.length)
  const contextOk = count(orders, (row) => trimmed(row?.context)) / Math.max(1, orders.length)
  // OS-309：第五字段 feel（情绪落点）——读者此刻该被戳到什么感受、落在哪个物象/动作。
  const feelOk = count(orders, (row) => trimmed(row?.feel)) / Math.max(1, orders.length)
  const rubricItems = (Array.isArray(rhythm?.rubric) ? rhythm.rubric : []).map(trimmed).filter(Boolean)
  const motifItems = (Array.isArray(rhythm?.motifs) ? rhythm.motifs : [])
    .map((item) => (item && typeof item === 'object' ? trimmed(item.item) : trimmed(item)))
    .filter(Boolean)
  const matched = rawBeats.length
    ? rawBeats.filter((beat) => orderByI.has(Number(beat?.i)))
    : orders
  const orderCoverage = rawBeats.length ? matched.length / rawBeats.length : (orders.length ? 1 : 0)
  const missingOrderBeats = rawBeats.filter((beat) => !orderByI.has(Number(beat?.i))).map((beat) => Number(beat?.i)).filter(Number.isFinite)

  const hasArc = Boolean(trimmed(rhythm?.arc))
  const hasVoice = Boolean(trimmed(rhythm?.voice))
  const directorComplete = Boolean(orders.length)
    && hasArc && hasVoice
    && orderCoverage >= 1
    && hasTreatment >= 1 && purposeOk >= 1 && noteOk >= 1 && contextOk >= 1
    && feelOk >= 1 && rubricItems.length >= 1

  if (!orders.length) {
    add('fail', 'NO_DIRECTOR_ORDER', '没有主编单（S4.8.rhythm.beats 为空）：写作指令必须由主编段递交')
  } else {
    if (!hasArc || !hasVoice) add('fail', 'DIRECTOR_VOICE_MISSING', '主编单缺全篇弧线（arc）或叙述基调（voice）')
    if (missingOrderBeats.length) add('fail', 'DIRECTOR_BEAT_MISSING', `拍表有 ${missingOrderBeats.length} 拍没有主编指令：${missingOrderBeats.join(',')}`)
    if (hasTreatment < 1) add('fail', 'DIRECTOR_TREATMENT_MISSING', '有拍没给 treatment（陈述/留白/深入/转场）')
    if (purposeOk < 1) add('fail', 'DIRECTOR_PURPOSE_MISSING', `有 ${orders.length - Math.round(purposeOk * orders.length)} 拍没写「塑造意义」`)
    if (noteOk < 1) add('fail', 'DIRECTOR_NOTE_MISSING', `有 ${orders.length - Math.round(noteOk * orders.length)} 拍没写「写法指令」`)
    if (contextOk < 1) add('fail', 'DIRECTOR_CONTEXT_MISSING', `有 ${orders.length - Math.round(contextOk * orders.length)} 拍没写「上下文配合」`)
    if (feelOk < 1) add('fail', 'DIRECTOR_FEEL_MISSING', `有 ${orders.length - Math.round(feelOk * orders.length)} 拍没写「情绪落点」feel（读者该被戳到什么感受、落在哪个物象或动作）`)
    if (!rubricItems.length) add('fail', 'DIRECTOR_RUBRIC_MISSING', '主编单没给本文专属好看标准 rubric（3 条可被正文兑现的具体标准）')
    else if (rubricItems.length < 3) add('warn', 'DIRECTOR_RUBRIC_THIN', `本文专属标准只给了 ${rubricItems.length} 条（建议 3 条）`)
    if (!motifItems.length) add('warn', 'DIRECTOR_MOTIFS_MISSING', '主编单没给要回响的物象 motifs（建议补，便于检查物象回收）')
  }

  const metrics = textMetrics(bodyText)
  const sectionsFound = metrics.sections
  const markerOk = expectedSections > 0 ? sectionsFound >= expectedSections : sectionsFound > 0

  let anchorChecked = 0
  let anchorHit = 0
  for (const beat of rawBeats) {
    const prop = trimmed(beat?.prop)
    if (!prop) continue
    anchorChecked += 1
    if (anchorLanded(prop, bodyText).hit) anchorHit += 1
  }
  const orderLandedRatio = anchorChecked ? +(anchorHit / anchorChecked).toFixed(2) : null
  if (anchorChecked >= 3 && orderLandedRatio !== null && orderLandedRatio < 0.5) {
    add('fail', 'ORDER_NOT_LANDED', `主编单点名的物证只有 ${Math.round(orderLandedRatio * 100)}% 落到正文`)
  }

  const steps = Array.isArray(planSteps) ? planSteps : []
  let planChecked = 0
  let planHit = 0
  for (const step of steps) {
    const what = trimmed(step?.what)
    const evidence = trimmed(step?.evidence)
    if (!what && !evidence) continue
    planChecked += 1
    const hit = (what && anchorLanded(what, bodyText).hit) || (evidence && anchorLanded(evidence, bodyText).hit)
    if (hit) planHit += 1
  }
  const planLandedRatio = planChecked ? +(planHit / planChecked).toFixed(2) : null
  if (planChecked > 0 && planLandedRatio < 0.6) {
    add('fail', 'PLAN_NOT_LANDED', `计划表只有 ${Math.round(planLandedRatio * 100)}% 在正文露面（回主编复核是否排进主编单）`)
  }

  const suspicionAmounts = Array.isArray(check?.suspicion?.amounts) ? check.suspicion.amounts : []
  if (suspicionAmounts.length) {
    add('fail', 'SUSPICIOUS_AMOUNT', `正文出现素材里没有的金额：${suspicionAmounts.map((a) => a.raw || a).join('、')}（回主编核对事实交代）`)
  }
  // OS-315：复读属「蓝图有没有被照做」的确定性事实（不是文学质量）——同一动作/同一句在两节各写一遍，
  // 或一节之内原样复读，都是可测的；只 warn 不 fail（不设文学硬闸），进 findings 让主编与作者看见。
  // 跨节判定要先按小节标记拆开，再逐节拿前文当 priorText（repetitionProbe 一次只比 input 与 priorText）。
  const sectionBlocks = bodyText
    .split(/^[ \t]*(?:第[一二三四五六七八九十百]{1,3}章|\d{1,2}、)[ \t]*$/mu)
    .map((block) => block.trim())
    .filter(Boolean)
  const repeat = { crossSection: [], inSection: [], hotBigrams: [] }
  const seenCross = new Set()
  const seenIn = new Set()
  let priorBlock = ''
  for (const block of (sectionBlocks.length ? sectionBlocks : (bodyText.trim() ? [bodyText] : []))) {
    const probe = repetitionProbe(block, priorBlock)
    for (const row of probe.crossSection) {
      if (seenCross.has(row.text)) continue
      seenCross.add(row.text)
      repeat.crossSection.push(row)
    }
    for (const row of probe.inSection) {
      const key = row.text + '｜' + row.of
      if (seenIn.has(key)) continue
      seenIn.add(key)
      repeat.inSection.push(row)
    }
    priorBlock += (priorBlock ? '\n\n' : '') + block
  }
  repeat.crossSection = repeat.crossSection.slice(0, 8)
  repeat.inSection = repeat.inSection.slice(0, 8)
  repeat.hotBigrams = repetitionProbe(bodyText).hotBigrams
  const repeatSample = (list) => list.slice(0, 3).map((row) => `「${row.text}」`).join('、')
  if (repeat.crossSection.length) {
    add('warn', 'REPEAT_ACROSS_SECTIONS', `不同小节写了近乎同一的动作/句子（${repeatSample(repeat.crossSection)}）：同一动作只写一次，读者会当成作者忘性`)
  }
  if (repeat.inSection.length) {
    add('warn', 'REPEAT_IN_SECTION', `同一节内复读（${repeatSample(repeat.inSection)}）：换写法或删掉，别把同一个动作写两遍`)
  }
  if (!bodyText.trim()) {
    add('fail', 'NO_BODY', '没有正文：写手未产出')
  } else if (!markerOk) {
    add('fail', 'SECTION_MARKERS_MISSING', `正文小节标记不齐（见到 ${sectionsFound} 节，应 ${expectedSections} 节）：回主编/编排复核写作单`)
  }

  const failCount = findings.filter((f) => f.level === 'fail').length
  return {
    judgment: 'heuristic',
    note: '流程遵循度审计：只判主编单完整性、写手单兑现、事实与重复一致性（OS-315），不判文学质量；所有问题归主编维度复核（retryTarget:S4.8）。',
    ok: failCount === 0,
    director: {
      complete: directorComplete,
      beats: rawBeats.length || orders.length,
      orderBeats: orders.length,
      orderCoverage: +Number(orderCoverage).toFixed(2),
      fields: {
        treatment: +Number(hasTreatment).toFixed(2),
        purpose: +Number(purposeOk).toFixed(2),
        note: +Number(noteOk).toFixed(2),
        context: +Number(contextOk).toFixed(2),
        feel: +Number(feelOk).toFixed(2)
      },
      arc: hasArc,
      voice: hasVoice,
      rubric: { count: rubricItems.length, items: rubricItems },
      motifs: { count: motifItems.length, items: motifItems }
    },
    writer: {
      chars: metrics.cjk,
      sectionsFound,
      expectedSections,
      markerOk,
      orderAnchored: orderLandedRatio,
      planLanded: planLandedRatio,
      suspiciousAmounts: suspicionAmounts.length,
      repeat: {
        crossSection: repeat.crossSection.length,
        inSection: repeat.inSection.length,
        hotBigrams: repeat.hotBigrams.slice(0, 6)
      }
    },
    findings,
    diagnosis: { owner: 'editor', retryTarget: 'S4.8', fails: failCount }
  }
}

/** 预算判定：只有这三种能硬停（ADR 0004）。 */
export function budgetExceeded({ usedTokens = 0, startedAt = 0, now = Date.now(), thresholds = DEFAULT_THRESHOLDS } = {}) {
  const t = normalizeThresholds(thresholds)
  if (usedTokens >= t.tokenBudget) return 'tokenBudget'
  if (startedAt && now - startedAt >= t.deadlineMs) return 'deadline'
  return ''
}
