/**
 * 创作流水线内核（craft.workflow@1）——阶段定义、双维打分、自修判据、stale 判定。
 *
 * 设计依据 docs/adr/0004-craft-workflow.md：
 *   · 形式死线（字数/标点/段均/对话占比/小节数）只计分，权重 10%，**永不阻塞**；
 *   · 硬停止只有三种：tokenBudget 用尽、deadlineMs 到达、作者 cancel；
 *   · 每段最多 maxAttempts 次自修，整链最多 maxRounds 轮，用尽带 degraded 前进。
 *
 * 本文件纯函数零 I/O：不读盘、不发请求、不 import 其他模块。
 */

export const WORKFLOW_VERSION = 1

/** 阶段顺序（S6 是归档记分，不是写作段）。 */
export const STAGES = Object.freeze([
  Object.freeze({ id: 'S0', label: '读者体验', produces: 'brief' }),
  Object.freeze({ id: 'S1', label: '一件具体的事', produces: 'brief' }),
  Object.freeze({ id: 'S2', label: '研究（细节＋同类）', produces: 'brief' }),
  Object.freeze({ id: 'S3', label: '人物（selfLie／hisLogic）', produces: 'fact' }),
  Object.freeze({ id: 'S4', label: '拍表（12 拍＋代价＋创新）', produces: 'fact' }),
  Object.freeze({ id: 'S5', label: '成稿（分块写）', produces: 'prose' }),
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
  // 形式分项（只影响 form 分，不拦路）
  avgParaMin: 11,
  avgParaMax: 25,
  dialogueRatioMin: 0.11,
  dialogueRatioMax: 0.34,
  avgSentenceMin: 11,
  avgSentenceMax: 22,
  sectionsMin: 8,
  sectionsMax: 14,
  ellipsisPer1000Min: 0.3,
  ellipsisPer1000Max: 5.6,
  exclaimPer1000Max: 8.4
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
  } else if (stageId === 'S5') {
    const m = outputs.metrics ?? textMetrics(outputs.text)
    const words = scoreRange(m.cjk, t.wordsMin, t.wordsMax)
    const para = scoreRange(m.avgPara, t.avgParaMin, t.avgParaMax)
    const dlg = scoreRange(m.dialogueRatio, t.dialogueRatioMin, t.dialogueRatioMax)
    const sent = scoreRange(m.avgSentence, t.avgSentenceMin, t.avgSentenceMax)
    const secs = scoreRange(m.sections, t.sectionsMin, t.sectionsMax)
    const ell = scoreRange(m.ellipsisPer1000, t.ellipsisPer1000Min, t.ellipsisPer1000Max)
    ratio = words * 0.34 + para * 0.12 + dlg * 0.18 + sent * 0.12 + secs * 0.12 + ell * 0.12
    if (words < 1) notes.push(`字数 ${m.cjk}（目标 ${t.wordsMin}–${t.wordsMax}）`)
    if (dlg < 1) notes.push(`对话段占比 ${m.dialogueRatio}（目标 ${t.dialogueRatioMin}–${t.dialogueRatioMax}）`)
    if (secs < 1) notes.push(`小节数 ${m.sections}（目标 ${t.sectionsMin}–${t.sectionsMax}）`)
    if (para < 1) notes.push(`段均 ${m.avgPara}（目标 ${t.avgParaMin}–${t.avgParaMax}）`)
    if (sent < 1) notes.push(`句均 ${m.avgSentence}（目标 ${t.avgSentenceMin}–${t.avgSentenceMax}）`)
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
  } else if (stageId === 'S4') {
    const beats = Array.isArray(outputs.beats) ? outputs.beats : []
    const withProp = beats.filter((b) => has(b?.prop)).length
    const irreversible = beats.filter((b) => b?.cost?.level === 2).length
    const innovation = String(outputs.innovation ?? '').length
    score = Math.min(1, withProp / Math.max(1, beats.length)) * 40 + Math.min(1, irreversible / 2) * 30 + Math.min(1, innovation / 60) * 30
    if (!withProp) notes.push('拍表没有物证')
  } else if (stageId === 'S5') {
    const coverage = Number(outputs.check?.content?.coverage)
    const styleRows = Array.isArray(outputs.check?.style) ? outputs.check.style : []
    const styleOk = styleRows.length ? styleRows.filter((r) => r.ok !== false).length / styleRows.length : 0
    score = (Number.isFinite(coverage) ? Math.min(1, coverage) : 0) * 60 + styleOk * 40
    if (!Number.isFinite(coverage)) notes.push('没有内容兑现读数（代理判定）')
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
  const passed = stages.filter((s) => s?.status === 'passed')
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

/** 预算判定：只有这三种能硬停（ADR 0004）。 */
export function budgetExceeded({ usedTokens = 0, startedAt = 0, now = Date.now(), thresholds = DEFAULT_THRESHOLDS } = {}) {
  const t = normalizeThresholds(thresholds)
  if (usedTokens >= t.tokenBudget) return 'tokenBudget'
  if (startedAt && now - startedAt >= t.deadlineMs) return 'deadline'
  return ''
}
