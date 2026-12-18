/**
 * 创作流水线内核（craft.workflow@1）——阶段定义、遵循度审计、stale 判定、运行时预算。
 *
 * 设计依据 docs/adr/0004-craft-workflow.md 与 OS-320 作者口径（2026-12-18）：
 *   · 不设创作阈值：字数、小节数、句长、段落长度、对话占比一律不作目标／打分；
 *   · 闸是遵循度复核——只跑确定性规则、记 notes，不扣分、不拦路；
 *   · 硬停止只有三种：tokenBudget 用尽、deadlineMs 到达、作者 cancel；
 *   · 每段最多 maxAttempts 次尝试（仅兜空产物/解析失败），整链最多 maxRounds 轮；
 *   · 遵循度收口只有 auditProcess（主编单完整性＋写手兑现，问题归主编维度）。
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

/**
 * 运行时预算控制（不是创作阈值）：作者口径下字数/小节数一律不设限。
 * 这里只留成本保护四项；旧字数键即使被传入也忽略，不当阈值、不报错。
 */
export const DEFAULT_THRESHOLDS = Object.freeze({
  maxAttempts: 2,
  maxRounds: 2,
  tokenBudget: 120000,
  deadlineMs: 1800000
})

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** 合并并夹紧运行时预算；只认四项键，其余入参（含旧字数键）一律忽略。 */
export function normalizeThresholds(patch = {}) {
  const merged = { ...DEFAULT_THRESHOLDS, ...(patch && typeof patch === 'object' ? patch : {}) }
  const out = {}
  for (const [key, fallback] of Object.entries(DEFAULT_THRESHOLDS)) out[key] = num(merged[key], fallback)
  out.maxAttempts = Math.min(5, Math.max(1, Math.trunc(out.maxAttempts)))
  out.maxRounds = Math.min(5, Math.max(1, Math.trunc(out.maxRounds)))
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

function has(text) {
  return String(text ?? '').trim().length > 0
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
 * 整条 run 的判定（供 finalize 用）——只数产出，不打分。
 *
 * `stageIds` 由调用方按**工作流定义**传入（OS-297：阶段表不再固定 7 段）。
 * OS-320b：阶段状态只有 passed/failed（产出了非空产物／空产物且尝试用尽），
 * 分数、门面分与达标标记一律退场；遵循度看 `auditProcess` 与闸段的 review notes。
 */
export function summarizeRun(record, stageIds = STAGE_IDS) {
  const ids = Array.isArray(stageIds) && stageIds.length ? stageIds : STAGE_IDS
  const stages = Array.isArray(record?.stages) ? record.stages : []
  // 只数**本条定义**的段：续跑换一条定义时，旧 record 里残留的别条段的 passed 行
  // 会把 passed 凑满 ids（闸其实一次没跑，界面却写「已完成」）。
  const passedIds = new Set(stages.filter((s) => ids.includes(s?.id) && s.status === 'passed').map((s) => s.id))
  const failedStages = ids.filter((id) => !passedIds.has(id))
  const passed = passedIds.size
  return {
    done: passed === ids.length,
    passed,
    total: ids.length,
    failedStages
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
