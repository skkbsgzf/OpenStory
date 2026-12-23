/**
 * 创作 workflow 编排器（ADR 0004；OS-297 起改为「按定义跑」）。
 *
 * 为什么在宿主侧：S0–S2 要写 brief、S3/S4 要写故事源、S5 要写正文——
 * 这三处都有既有写协议（services/brief、fact.write、hostWrite），工作台模块按边界规则碰不到。
 * 所以编排住宿主，阶段判定住内核件 craft.workflow@1（纯函数），模块只提供页面。
 *
 * 关键语义（ADR 0004；OS-320b 作者口径）：
 *   · 不设创作阈值：字数、小节数、句长、段落长度一律不作目标／打分；
 *   · 闸是遵循度复核，只记 notes、不扣分、不拦路；遵循度收口在 auditProcess；
 *   · 硬停止只有 tokenBudget / deadline / cancel 三种；
 *   · 每段最多 maxAttempts 次尝试（仅兜空产物/解析失败），整链最多 maxRounds 轮；
 *   · 每段结束落 record（含产物引用＋hash），resume 跳过未变段。
 *
 * OS-297：阶段表与提示词不再写死在这里——一律来自**工作流定义**
 * （`craft.workflow@1` 的 `defaultWorkflow()` 或库内 JSON）。定义里两种段：
 *   · 提示词段（prompt／sections／split／contract）＝ 让模型产文学或 JSON；
 *   · 步骤段（steps）＝ 依次调用能力句柄，实现「任意能力组合」。
 * OS-299：`contract: true` 的段写前取 `prose.render` 契约、写后跑 `checkRender`——
 * 旧编排器缺这一位，S5 的 craft 分恒为 0。
 * OS-300：落盘只留分数／引用／hash／度量／前 200 字预览，**不再复制正文**（ADR ⑤）。
 */
import { createHash } from 'node:crypto'
import { readFile, mkdir, copyFile } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { atomicWriteFile } from '../protocol/hostWrite.mjs'
import { recordChange } from '../protocol/changelog.mjs'
import { text } from '../protocol/rootPath.mjs'
import { isGateStage, isStepStage, isPauseStage, injectionApplies, normalizeLiterary, renderInjection, resolveRef, normalizeWorkflowParams, renderWorkflowParamsBrief, renderExploreBrief, normalizeIdeation, resolveStageTemperature, resolveSectionTemperature } from '../protocol/workflowSpec.mjs'
import { renderRequirementTemplate, sectionSliceOf, WRITER_SECTION_TEMPLATE } from '../protocol/workflowRequirement.mjs'
import { noteCopyProbe, namingProbe, negativeActionProbe } from '../protocol/textProbes.mjs'
import {
  runAgentSession, flattenMessages, paragraphStats, readabilityLint,
  textureProbes, compactTexture, textureSummary, rubricCheck, repetitionProbe, exemplarSectionOf, segmentProbe,
  buildTransparencyMarkdown
} from './workflowAgents.mjs'
import { buildPlanSections } from './workflowPlan.mjs'
import { buildRunAppendixMarkdown } from './workflowAppendix.mjs'
import { buildWorldbookArchive, worldbookBriefFromIndex } from './workflowWorldbook.mjs'
import { rubricLibraryFor, rubricLibraryDigest } from '../protocol/genreRubrics.mjs'
import { builtinSkillsDir, loadSkills, routeSkills } from '../services/skills.mjs'
import { resolveCapability } from './capabilityBindings.mjs'
import { translateToolBelonging, declaredToolNames } from './workflowToolBelonging.mjs'
import { runSteps } from './workflowSteps.mjs'
import { rankKnowledgeItems, sliceKnowledgeText, normalizeKnowledgeNotes, mergeKnowledgeNotes, pickGenreLibraries } from './workflowKnowledge.mjs'

export const WORKFLOW_SPEC = 'openstory.craft-workflow@1'
/** 预览长度：编排态里留一小段正文，够人认出是哪一稿，又不构成第二真源。 */
const PREVIEW_CHARS = 200

/**
 * OS-320d §5.1：输入字段合并——只把「确实给了且非空」的字段写进 record.input。
 * 空串／空数组／null／undefined 不覆盖旧值；resume 的 `idea:'resume'` 之类占位也不覆盖。
 * 控制键（resume/workflowId/root…）永不进正文输入。首次起跑（existing=false）不认占位，
 * 免得作者真把「resume」当故事想法时第一次就被吞掉。
 */
const INPUT_CONTROL_KEYS = new Set(['resume', 'workflowId', 'bookId', 'root', 'thresholds', 'definition', 'record', 'seed'])
const RESUME_PLACEHOLDER = 'resume'

function isEmptyInputValue(value) {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

export function mergeWorkflowInput(base, incoming, { existing = false } = {}) {
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) }
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return out
  for (const [key, value] of Object.entries(incoming)) {
    if (INPUT_CONTROL_KEYS.has(key)) continue
    if (isEmptyInputValue(value)) continue
    if (existing && typeof value === 'string' && value.trim().toLowerCase() === RESUME_PLACEHOLDER) continue
    out[key] = value
  }
  return out
}

/** OS-320d §5.3：按 key 去重合并且「新的覆盖旧的同 key」，保序（旧在先，新追加）。 */
function mergeByKey(previous, incoming, keyOf) {
  const out = []
  const index = new Map()
  const put = (row) => {
    if (!row || typeof row !== 'object') return
    const key = keyOf(row)
    if (key === undefined || key === null || key === '') { out.push(row); return }
    if (index.has(key)) out[index.get(key)] = row
    else { index.set(key, out.length); out.push(row) }
  }
  for (const row of Array.isArray(previous) ? previous : []) put(row)
  for (const row of Array.isArray(incoming) ? incoming : []) put(row)
  return out
}

/** OS-320d §5.3：调用事实按对象引用保序去重（同一对象重复引用只留一条）。 */
function mergeCallFacts(previous, incoming) {
  const seen = new Set()
  const out = []
  for (const row of [...(Array.isArray(previous) ? previous : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    if (!row || seen.has(row)) continue
    seen.add(row)
    out.push(row)
  }
  return out
}

let builtinSkillCache = null
function builtinSkillBodies() {
  if (!builtinSkillCache) {
    try {
      const { skills } = loadSkills([builtinSkillsDir()])
      builtinSkillCache = new Map(skills.map((skill) => [skill.name, skill.body]))
    } catch {
      builtinSkillCache = new Map()
    }
  }
  return builtinSkillCache
}

/** OS-308：取技能正文（宿主传入的本机/套件技能优先，缺省退到内置货架）。 */
function skillBodyOf(name, skills) {
  const key = String(name || '').trim()
  if (!key) return ''
  if (skills && typeof skills === 'object') {
    const entry = skills instanceof Map ? skills.get(key) : skills[key]
    if (typeof entry === 'string' && entry.trim()) return entry
    if (entry && typeof entry.body === 'string' && entry.body.trim()) return entry.body
  }
  return builtinSkillBodies().get(key) || ''
}

export function recordPath(root, bookId) {
  return join(root, '.openstory', 'workflow', String(bookId || 'book') + '.json')
}

export function sha256(input) {
  return 'sha256:' + createHash('sha256').update(String(input ?? ''), 'utf8').digest('hex').slice(0, 32)
}

export async function readRecord(root, bookId) {
  const target = recordPath(root, bookId)
  try {
    const raw = await readFile(target, 'utf-8')
    return { ok: true, record: JSON.parse(raw), path: target }
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true, record: null, path: target }
    return { ok: false, code: 'INVALID_ENTRY', message: '编排态读不了：' + String(error?.message || error), path: target }
  }
}

/** OS-319b 收 B5：编排态也走「.history 备份＋recordChange」写通道，形状仍是不变的 craft-workflow@1。 */
const WORKFLOW_RECORD_LOG_MODULE = '创作流水线'

async function backupBeforeWrite(root, target, before) {
  if (before === null) return ''
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const name = basename(target)
  const backupAbs = join(dirname(target), '.history', `${name}.bak-${stamp}`)
  await mkdir(dirname(backupAbs), { recursive: true })
  await copyFile(target, backupAbs)
  const rel = relative(root, backupAbs).split(sep).join('/')
  return rel
}

export async function writeRecord(root, bookId, record) {
  const target = recordPath(root, bookId)
  const rel = relative(root, target).split(sep).join('/')
  await mkdir(dirname(target), { recursive: true })
  let before = null
  try { before = await readFile(target, 'utf-8') } catch { /* 首写无旧档 */ }
  const backup = await backupBeforeWrite(root, target, before)
  const next = { ...record, updatedAt: new Date().toISOString() }
  const after = JSON.stringify(next, null, 2) + '\n'
  await atomicWriteFile(target, after)
  await recordChange({
    root, module: WORKFLOW_RECORD_LOG_MODULE, file: rel,
    op: before === null ? 'create' : 'update', before: before ?? '', after,
    actor: text(next?.actor) || 'workflow', backup
  })
  return { ok: true, record: next, path: target }
}

function nowIso() {
  return new Date().toISOString()
}

/** OS-306：文学需求 → 提示词行。每段都看得到作者要的质感、详略与镜头；比例是意图不是阈值。 */
function literaryLines(literary) {
  if (!literary) return []
  const lines = []
  if (literary.brief) lines.push('文学需求：' + literary.brief)
  if (literary.pacing) lines.push('节奏意图（不是阈值，由编排按全篇起伏分配）：' + literary.pacing)
  for (const device of literary.devices || []) lines.push('手法举例：' + device)
  return lines
}

function pushEvent(record, kind, detail) {
  record.events = Array.isArray(record.events) ? record.events : []
  record.events.push({ at: nowIso(), kind, detail: String(detail ?? '').slice(0, 400) })
  if (record.events.length > 400) record.events = record.events.slice(-400)
}

const FENCE = '\u0060\u0060\u0060'

export function parseJsonLoose(raw) {
  const body = String(raw ?? '').trim().split(FENCE).join('').trim()
  const start = body.search(/[{[]/u)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  if (start < 0 || end <= start) return null
  try { return JSON.parse(body.slice(start, end + 1)) } catch { return null }
}

/**
 * OS-310：主编读稿回批的 notes 容错解析。
 *
 * 真跑踩到的坑（2026-12-15 家宴对账 aql2）：主编回批其实给出了两条很准的批注
 * （同一根鱼刺被处理两遍、凭空多出的「五千」），但 JSON 字符串值里夹了原始换行，
 * `JSON.parse` 严格失败 → notes 被当成空 → 写手没收到回批、透明包还写「无批注」，
 * 等于把主编最值钱的判断静默丢了。这里层层兜底：严格 JSON → 去控制字符重试 → 逐条抠
 * where/issue/fix（末尾被截断也能救回完整条目）。
 */
export function parseReviewNotes(raw, limit = 3) {
  const max = Math.max(0, Math.trunc(Number(limit)) || 0)
  if (!max) return []
  const clean = String(raw ?? '').split(FENCE).join('')
  const normalize = (value) => String(value ?? '')
    .replace(/\\"/gu, '"')
    .replace(/\\n/gu, ' ')
    .replace(/\\t/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  const toList = (value) => {
    const list = Array.isArray(value) ? value : (value && Array.isArray(value.notes) ? value.notes : [])
    return list
      .map((item) => (typeof item === 'string'
        ? { where: '', issue: normalize(item), fix: '' }
        : { where: normalize(item?.where), issue: normalize(item?.issue), fix: normalize(item?.fix) }))
      .filter((item) => item.issue || item.fix)
      .slice(0, max)
  }
  const parsed = parseJsonLoose(clean)
  const direct = toList(parsed)
  if (direct.length) return direct
  const start = clean.search(/[{[]/u)
  const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'))
  if (start >= 0 && end > start) {
    const sanitized = clean.slice(start, end + 1).replace(/[\u0000-\u001F]+/gu, ' ')
    try {
      const list = toList(JSON.parse(sanitized))
      if (list.length) return list
    } catch { /* 继续走逐条抠 */ }
  }
  const spots = []
  const whereRe = /"where"\s*:\s*"((?:[^"\\]|\\[\s\S])*)"/gu
  let match
  while ((match = whereRe.exec(clean))) spots.push({ where: normalize(match[1]), end: whereRe.lastIndex, index: match.index })
  const out = []
  for (let i = 0; i < spots.length && out.length < max; i += 1) {
    const chunk = clean.slice(spots[i].end, i + 1 < spots.length ? spots[i + 1].index : clean.length)
    const grab = (key) => {
      const found = new RegExp('"' + key + '"\\s*:\\s*"((?:[^"\\\\]|\\\\[\\s\\S])*)"').exec(chunk)
      return found ? normalize(found[1]) : ''
    }
    const note = { where: spots[i].where, issue: grab('issue'), fix: grab('fix') }
    if (note.issue || note.fix) out.push(note)
  }
  return out.slice(0, max)
}

// 单发请求受 provider 短任务上限（120s）约束：正文写不完一发，S5 分节连写。
// OS-303 真跑实测（2026-12-14，带 reasoning 的模型）：一节 2200 额度会被思考整段吃掉
// （`reasoning_tokens` 等于额度、content 为空），每节都要先白跑一次再翻倍重试；
// 4400 才是一节真正能出活的基线（同一批真跑里成功的都落在这一档）。
const S5_SECTION_TOKENS = 4400
/**
 * 分节排拍（S4 这类 `split` 段）的单发额度。
 *
 * 为什么不是 4000（OS-303 真跑实测，2026-12-14）：带 reasoning 的模型会把额度先花在思考上——
 * S4 每拍多了 `flashback`／`payoff` 两组字段后，4000 额度实测 `reasoning_tokens: 4000`、
 * `content` 为空、`finish_reason: length`，模型一个字正文都没交；给到 8000 时同一条提示词
 * 81s 交回 1780 字可解析 JSON（reasoning 3713）。这不是「模型不会写」，是额度不够。
 */
const SPLIT_STAGE_TOKENS = 8000
/** OS-308：主编段带 high 思考档＋逐拍四字段，单发额度给足（不够时 handler 会翻倍重试）。 */
const EDITOR_STAGE_TOKENS = 12000

/**
 * 第 part/parts 节的写作指令：只写自己那几拍、承接前文，不替别人收尾（OS-320b：不写字数目标）。
 *
 * OS-303：拍数**不再写死 12**。S5 的 `sections` 提到 18 之后，写死 12 会让第 1 节算出
 * 「只写第 1–0 拍」——区间必须按真实拍表算，且 sections > beats 时至少落一拍（区间不倒退）。
 */
function beatRangeOf(part, parts, beats) {
  const total = Math.max(1, Math.trunc(Number(beats)) || 12)
  const from = Math.floor(((part - 1) * total) / parts) + 1
  const rawTo = Math.floor((part * total) / parts)
  return { from, to: Math.max(from, rawTo), total }
}

function sectionBrief(part, parts, beats = 12) {
  const { from, to } = beatRangeOf(part, parts, beats)
  // OS-307/320b：不写句式长短、不写字数目标——作者从未要求这些，
  // 数字只会逼模型把一处完整描写拆成碎句或凑篇幅。
  return '【分节写作 ' + part + '/' + parts + '】只写第 ' + from + '–' + to + ' 拍，'
    + '承接前文语气与物证，不重复前文、不做全篇总结。'
    + '**这一节的第一行只写小节号「' + part + '、」（阿拉伯数字加顿号），换行再写正文。**'
}

/** 第 part/parts 节的排拍指令：只给这几拍，整份 12 拍的 JSON 一发跑不进 120s。 */
function beatRangeBrief(part, parts, beats = 12) {
  const { from, to } = beatRangeOf(part, parts, beats)
  return '【分节排拍 ' + part + '/' + parts + '】只给第 ' + from + '–' + to + ' 拍，'
    + 'i 用 ' + from + '..' + to + ' 的真实拍号，别的拍一个都别写。'
}

/** 从既有编排态里找拍表（任何一段的 output.beats）——契约的内容锁就取它。 */
function findBeats(record) {
  for (const stage of record?.stages || []) {
    const beats = stage?.output?.beats
    if (Array.isArray(beats) && beats.length) return beats
  }
  return []
}

/** 落盘瘦身：正文只留预览与度量，全文在 `正文/`（ADR ⑤ 不许复制正文）。 */
function slimOutput(outputs) {
  const out = {}
  for (const [key, value] of Object.entries(outputs || {})) {
    if ((key === 'text' || key === 'prose') && typeof value === 'string') {
      out.textPreview = value.slice(0, PREVIEW_CHARS)
      out.textChars = value.length
      continue
    }
    out[key] = value
  }
  return out
}

/** OS-315：重复读数的单行摘要（改稿回执、主编回批共用同一口径）。 */
function repeatSummary(repeat) {
  const r = repeat || {}
  const cross = Array.isArray(r.crossSection) ? r.crossSection : []
  const inside = Array.isArray(r.inSection) ? r.inSection : []
  const parts = [
    '跨节重复 ' + cross.length + ' 处' + (cross.length ? '（' + cross.slice(0, 3).map((row) => '「' + row.text + '」').join('；') + '）' : ''),
    '节内复读 ' + inside.length + ' 处' + (inside.length ? '（' + inside.slice(0, 3).map((row) => '「' + row.text + '」').join('；') + '）' : '')
  ]
  if (Array.isArray(r.hotBigrams) && r.hotBigrams.length) parts.push('高频二字词 ' + r.hotBigrams.slice(0, 5).map((row) => row.word + '×' + row.count).join('、'))
  return parts.join('；')
}

/** OS-315：给提示词引用的前文摘录——过长只留尾部（最近的文字最可能被复读或被后文推翻）。 */
function excerptTail(value, max = 3600) {
  const body = String(value || '').trim()
  if (!body) return ''
  return body.length > max ? '…（前文过长，只截最后 ' + max + ' 字）\n' + body.slice(-max) : body
}

/** 提示词段的 JSON → 各段的产物形状（与 craft 打分的取值键一一对应）。 */
function shapeOutputs(stageId, parsed) {
  // OS-320c：选题阶段独立产出可核对 topic（题名/切口/此刻/读者/承诺），旧 S0 的 brief 形状不动。
  if (stageId === 'S0.5') return { topic: parsed }
  if (stageId === 'S0') return { brief: parsed }
  if (stageId === 'S1') return { concern: parsed }
  if (stageId === 'S2') return { lifeDetails: parsed.lifeDetails || [], works: parsed.works || [] }
  if (stageId === 'S3') {
    // OS-336：name 只许姓名——「沈砚（册上无名…）」这类带说明的名字在结构上拆开，说明并入 alias。
    const cleanName = (value) => String(value ?? '').trim().replace(/[（(].*$/u, '').trim()
    const noteOf = (value) => { const m = String(value ?? '').match(/[（(]([^）)]*)[）)]/u); return m ? m[1].trim() : '' }
    const cleanPerson = (person) => {
      if (!person || typeof person !== 'object') return person
      const raw = String(person.name ?? '').trim()
      const name = cleanName(raw)
      const note = noteOf(raw)
      if (!name || name === raw) return person
      return { ...person, name, alias: String(person.alias ?? '').trim() || note }
    }
    return {
      cast: (parsed.cast || []).map(cleanPerson),
      antagonist: cleanPerson(parsed.antagonist || {}) || {},
      relations: parsed.relations || []
    }
  }
  // v4 视角与信息差：主视角＋称呼映射＋账本＋诡计（OS-300）；
  // OS-303 的 planSteps（主角提前做完的事）也挂在这一段——它是「编剧交代过什么」的一部分。
  if (stageId === 'S3.5') {
    return {
      pov: parsed.pov || {},
      addressMap: parsed.addressMap || {},
      infoGap: parsed.infoGap || [],
      tricks: parsed.tricks || [],
      planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps : []
    }
  }
  if (stageId === 'S4') return { beats: parsed.beats || [], innovation: parsed.innovation || '' }
  // OS-306：编排节奏单（逐拍 treatment/note）挂 S4.8.rhythm，S5 逐节按拍区间注入。
  if (stageId === 'S4.8') return { rhythm: parsed }
  return { archive: parsed }
}

/**
 * 按定义跑一条流水线。
 * @param {object} input
 * @param {string} input.root
 * @param {string} input.bookId
 * @param {object} [input.definition] 工作流定义（缺省＝craft.defaultWorkflow()）
 */
export async function runWorkflow({
  root,
  bookId,
  input = {},
  thresholds = {},
  llm,
  writers = {},
  onStage = null,
  isCancelled = null,
  craft,
  record: seed = null,
  definition = null,
  pauseGate = null,
  skills = null,
  skillCatalog = null,
  agentComplete = null,
  knowledge = null,
  // OS-331：校对点名快模型从宿主 env 传入；进程 env 只作兼容兜底。
  checkModel = '',
  // OS-335：世界书读写适配器（宿主经端点分派注入：{ index, read, write }）；缺省＝不接世界书。
  worldbook = null
}) {
  if (!craft) throw new Error('runWorkflow 需要 craft.workflow 句柄')
  if (typeof llm !== 'function') throw new Error('runWorkflow 需要注入 llm')
  const def = definition && Array.isArray(definition.stages) && definition.stages.length
    ? definition
    : (typeof craft.defaultWorkflow === 'function' ? craft.defaultWorkflow() : null)
  if (!def) throw new Error('runWorkflow 需要工作流定义（definition 或 craft.defaultWorkflow）')

  const t = craft.normalizeThresholds({ ...(def.thresholds || {}), ...thresholds })
  const loaded = seed ?? (await readRecord(root, bookId)).record
  // OS-304：进来时是不是「停在人工环节」的状态——只有这种情况才谈得上放行暂停段。
  const wasPaused = Boolean(loaded && loaded.status === 'paused')
  const record = loaded && loaded.spec === WORKFLOW_SPEC
    ? loaded
    : {
      spec: WORKFLOW_SPEC,
      bookId,
      runId: 'run-' + Date.now().toString(36),
      input,
      thresholds: t,
      stages: [],
      status: 'running',
      events: []
    }

  record.definitionId = def.id
  // OS-320d §5.1：续跑把「空字段／resume 占位」挡在 record.input 之外，不覆盖上一次的真实输入。
  // OS-326：作者参数面板——续跑时只给部分字段就按旧值补齐（旧的四个指数不因只改人称被冲回 50）。
  const prevRawParams = loaded && loaded.spec === WORKFLOW_SPEC && loaded.input && typeof loaded.input.params === 'object'
    ? loaded.input.params : null
  record.input = mergeWorkflowInput(record.input, input, { existing: Boolean(loaded && loaded.spec === WORKFLOW_SPEC) })
  let params
  try {
    const incomingParams = input && typeof input === 'object' && input.params && typeof input.params === 'object' && !Array.isArray(input.params)
      ? input.params : null
    params = normalizeWorkflowParams(prevRawParams && incomingParams ? { ...prevRawParams, ...incomingParams } : (record.input?.params ?? incomingParams))
  } catch (error) {
    pushEvent(record, 'warn', '作者参数形状不对，按默认值跑：' + String(error?.message || error).slice(0, 120))
    params = normalizeWorkflowParams(undefined)
  }
  record.input.params = params
  // OS-329：交互式分岔（作者选定的灵感方向＋亲手补的细节）；形状不对记 warn 并忽略，不拦整条流水线。
  let ideation = null
  try {
    ideation = normalizeIdeation(record.input?.ideation)
  } catch (error) {
    pushEvent(record, 'warn', '分岔的 ideation 形状不对被忽略：' + String(error?.message || error).slice(0, 120))
  }
  if (ideation) record.input.ideation = ideation
  else if (record.input && 'ideation' in record.input) delete record.input.ideation
  // OS-326：temperature 不进作者面板——阶段温度＝定义基准＋四个指数偏移；写手逐节再按本节拍子手法微调。
  // OS-306：文学需求归一（文字或 {brief, pacing, devices[]}）；形状不对记警告并忽略，不拦整条流水线。
  let literary = null
  try {
    literary = normalizeLiterary(record.input?.literary)
  } catch (error) {
    pushEvent(record, 'warn', '文学需求形状不对被忽略：' + String(error?.message || error).slice(0, 120))
  }
  if (literary) record.input.literary = literary
  else if (record.input && 'literary' in record.input) delete record.input.literary
  // 自修轮次只在「同一次起跑」里跨轮进行；换一次起跑就按已完成的还好，不反复重写正文。
  record.attempt = (Number(record.attempt) || 0) + 1
  record.thresholds = t
  record.status = 'running'
  record.leaseUntil = Date.now() + t.deadlineMs
  pushEvent(record, 'start', 'run ' + record.runId + ' 开始 · 定义 ' + def.id)
  await writeRecord(root, bookId, record)

  const startedAt = Date.now()
  let usedTokens = 0
  const hashes = { ...(writers.hashes || {}) }
  const stageIds = def.stages.map((stage) => stage.id)
  // 本次运行内存里的全量产物（含正文全文）。闸段要读正文，而 record 只留 200 字预览，
  // 所以闸只能读这里；续跑时读不到就如实说「闸未跑」，绝不拿预览去判可读性。
  const rawOutputs = {}

  /* ---------- OS-335：世界书读写（事实与设定唯一面；只写 世界书/方案/<bookId>/ 归档区） ---------- */
  const worldbookEnabled = worldbook && typeof worldbook.index === 'function' && typeof worldbook.read === 'function' && typeof worldbook.write === 'function'
  const worldbookWritten = new Set()
  const worldbookIndex = async () => {
    if (!worldbookEnabled) return null
    try {
      const res = await worldbook.index()
      return res && res.ok !== false && Array.isArray(res.notes) ? res : null
    } catch { return null }
  }
  const worldbookBriefForStage = async (stageId) => {
    if (!worldbookEnabled || !['S3', 'S4.8', 'S5'].includes(stageId)) return ''
    const index = await worldbookIndex()
    if (!index) return ''
    const castNames = []
    for (const c of Array.isArray(stageOutputOf('S3')?.cast) ? stageOutputOf('S3').cast : []) if (c?.name) castNames.push(text(c.name))
    const ant = stageOutputOf('S3')?.antagonist
    if (ant?.name) castNames.push(text(ant.name))
    for (const name of Array.isArray(record.input?.characters) ? record.input.characters : []) castNames.push(text(name))
    return worldbookBriefFromIndex(index, { bookId, characters: castNames })
  }
  const worldbookUpsert = async (note) => {
    if (!worldbookEnabled || !note || !note.path || !note.text) return false
    let targetPath = note.path
    try {
      const existing = await worldbook.read(note.path)
      const existingText = existing && existing.ok !== false && existing.note ? String(existing.note.text || '') : ''
      if (existingText && existingText === note.text) return false
      // OS-346：同名词条若属于别的书（frontmatter bookId 不同），另存一份带书号的名字，不覆盖别人的词条。
      const ownerMatch = existingText.match(/^bookId:\s*"?([^"\n]+)"?/mu)
      const owner = ownerMatch ? text(ownerMatch[1]).trim() : ''
      if (owner && owner !== text(bookId)) {
        targetPath = note.path.replace(/\.md$/u, '\u00b7' + String(bookId).replace(/[\\/:*?"<>|]/gu, '') + '.md')
      }
    } catch { /* 读不到＝按新写 */ }
    const res = await worldbook.write({ path: targetPath, text: note.text, actor: 'workflow:' + bookId, meta: { kind: 'workflow-archive', stageId: 'archive' } })
    if (res && res.ok !== false) { worldbookWritten.add(targetPath); return true }
    pushEvent(record, 'warn', '世界书归档写入失败：' + targetPath + '（' + String(res?.message || res?.code || '') + '）')
    return false
  }
  const archiveStageToWorldbook = async (stageId, outputs) => {
    if (!worldbookEnabled) return
    const notes = buildWorldbookArchive({ bookId, runId: record.runId, stageId, outputs, context: { S3: stageOutputOf('S3') } })
    for (const note of notes) await worldbookUpsert(note)
  }
  const worldbookToolFor = () => ({
    name: 'read_worldbook',
    description: '读世界书（事实与设定档案：作者手写词条＋流水线归档的词条，按类型分人物/场景/道具/事件/设定）：不给 path 时按关键词、标签或类型查索引（路径/标题/标签/摘要）；给 path 时读该篇原文。人物词条里有身份、外貌、声口、动作习惯、此刻状态与首次出场拍——写台词与动作前先查它，不要凭空猜。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词（匹配标题/标签/路径/摘要），可空' },
        tag: { type: 'string', description: '标签（如 人物、主角、关系），可空' },
        kind: { type: 'string', description: '词条类型（人物/场景/道具/事件/设定），可空' },
        path: { type: 'string', description: '已知世界书路径，给定时直接读原文' },
        limit: { type: 'number', description: '返回条数上限（默认 8，最多 12）' }
      }
    },
    run: async (args) => {
      if (!worldbookEnabled) return { error: '世界书能力不可用：本次运行没有接入世界书' }
      const path = text(args?.path).trim()
      if (path) {
        const res = await worldbook.read(path)
        if (!res || res.ok === false || !res.note) return { error: res?.message || '世界书笔记不存在：' + path }
        return { path, title: res.note.title || '', tags: res.note.tags || [], text: String(res.note.text || '').slice(0, 6000) }
      }
      const index = await worldbookIndex()
      if (!index) return { notes: [], hint: '世界书暂时读不到' }
      const query = text(args?.query).trim().toLowerCase()
      const tag = text(args?.tag).trim().replace(/^#/u, '')
      const kind = text(args?.kind).trim()
      const limit = Math.max(1, Math.min(12, Number(args?.limit) || 8))
      const notes = []
      for (const n of index.notes || []) {
        if (!n || n.isTagNote) continue
        if (kind && String(n.kind || '') !== kind) continue
        const tags = Array.isArray(n.tags) ? n.tags : []
        if (tag && !tags.some((x) => String(x) === tag || String(x).startsWith(tag + '/'))) continue
        if (query) {
          const hay = (String(n.path || '') + ' ' + String(n.title || '') + ' ' + tags.join(' ') + ' ' + String(n.excerpt || '')).toLowerCase()
          if (!hay.includes(query)) continue
        }
        notes.push({ path: n.path, title: n.title || '', kind: n.kind || '', tags, excerpt: String(n.excerpt || '').slice(0, 100), chars: n.chars || 0 })
        if (notes.length >= limit) break
      }
      return { notes, ...(notes.length ? { hint: '看全文请再调 read_worldbook({path})' } : { hint: '没有命中的世界书词条；可以换关键词或标签再查，或按拍表与常识写' }) }
    }
  })

  const stageContext = () => {
    const outputs = { input: record.input }
    for (const stage of record.stages || []) {
      if (stage?.output) outputs[stage.id] = stage.output
    }
    return outputs
  }

  /**
   * OS-304 注入清单：把定义里 `inject` 指定的上游产物（如 S3.5.planSteps）在指定那节摊进提示词。
   * 取值「本次运行内存优先、续跑退到 record 产物」——续跑时 rawOutputs 是空的。
   * 取不到就记 warn 并不注入（不拿空清单骗模型「已经交代过」）。
   */
  const injectionsFor = (stage, part, sections, beats = 0) => {
    const entries = Array.isArray(stage.inject) ? stage.inject : []
    if (!entries.length) return ''
    const outputs = { ...stageContext() }
    for (const [id, value] of Object.entries(rawOutputs)) outputs[id] = value
    // OS-306：本节覆盖的拍区间——`by:'beat'` 的注入（节奏单）按它筛条目。
    const range = Number(beats) > 0 ? beatRangeOf(part, Math.max(1, Number(sections) || 1), Number(beats)) : null
    const blocks = []
    for (const inject of entries) {
      if (!injectionApplies(inject, part, sections)) continue
      const value = resolveRef(inject.from, { input: record.input, outputs })
      const empty = value === undefined || value === null || (Array.isArray(value) && !value.length)
      if (empty) {
        pushEvent(record, 'warn', stage.id + ' 注入清单取不到：' + inject.from + '（第 ' + part + ' 节没有注入）')
        continue
      }
      const block = renderInjection(inject, value, { part, sections, range })
      if (block) blocks.push(block)
    }
    return blocks.length ? '\n\n' + blocks.join('\n\n') : ''
  }

  const fullStageOutputs = () => {
    const out = {}
    for (const pre of record.stages || []) if (pre?.output) out[pre.id] = pre.output
    for (const [id, value] of Object.entries(rawOutputs)) if (value !== undefined) out[id] = value
    return out
  }
  const stageOutputOf = (id) => rawOutputs[id] || (record.stages || []).find((row) => row.id === id)?.output || null
  // OS-327：S0.5 的选题包（先摆开的走向 explore＋取舍 pick）——旧形状（直接是 topic 字段）也能读。
  // OS-329：多了 seed（种子）与 pick.merged／nearMiss（吸进来的亮点、最接近的落选）。
  const s05Pack = () => {
    const raw = stageOutputOf('S0.5')?.topic
    const parsed = raw && typeof raw === 'object' ? raw : {}
    const nestedTopic = parsed.topic && typeof parsed.topic === 'object' ? parsed.topic : null
    return {
      parsed,
      topic: nestedTopic || parsed,
      seed: text(parsed.seed).trim(),
      explore: Array.isArray(parsed.explore) ? parsed.explore : [],
      pick: parsed.pick && typeof parsed.pick === 'object' && !Array.isArray(parsed.pick) ? parsed.pick : null
    }
  }
  // 分岔摘要（供后续阶段与透明件）：每条走向写「是什么／最亮的一下／思考链」；选中的标出来；
  // OS-329：从别的走向吸进来的亮点（merged），最接近的至多两条（nearMiss）各一句。
  const exploreBrief = () => {
    const pack = s05Pack()
    if (!pack.explore.length) return ''
    const chosen = text(pack.pick?.chosen).trim()
    const near = new Map((Array.isArray(pack.pick?.nearMiss) ? pack.pick.nearMiss : [])
      .filter((row) => row && typeof row === 'object')
      .map((row) => [text(row.id).trim(), text(row.why).trim()]))
    const lines = ['【选题前的分岔（S0.5 摆过哪些走向、为什么选这条；后面各段照选中的那条走）】']
    if (pack.seed) lines.push(`种子：${pack.seed}`)
    pack.explore.forEach((row, index) => {
      if (!row || typeof row !== 'object') return
      const id = text(row.id).trim() || String.fromCharCode(65 + index)
      const head = `${id}${text(row.move).trim() ? '｜' + text(row.move).trim() : ''}`
      const mark = chosen && id === chosen ? '【选中】' : ''
      lines.push(`- ${head}${mark}：${text(row.take).trim()}`)
      if (text(row.spark).trim()) lines.push(`  最亮的一下：${text(row.spark).trim()}`)
      if (text(row.chain).trim()) lines.push(`  思考链：${text(row.chain).trim()}`)
      if (chosen && id !== chosen && near.get(id)) lines.push(`  没走它：${near.get(id)}`)
    })
    if (text(pack.pick?.why).trim()) lines.push(`选它的理由：${text(pack.pick.why).trim()}`)
    const merged = (Array.isArray(pack.pick?.merged) ? pack.pick.merged : [])
      .filter((row) => row && typeof row === 'object')
      .map((row) => `${text(row.from).trim() ? text(row.from).trim() + ' 的 ' : ''}${text(row.what).trim()}`)
      .filter(Boolean)
    if (merged.length) lines.push(`从别的走向吸进来的亮点：${merged.join('；')}`)
    return lines.join('\n')
  }
  const warnedSkills = new Set()
  const skillBlocksOf = (stage, label) => {
    const blocks = []
    for (const name of Array.isArray(stage.skills) ? stage.skills : []) {
      const body = skillBodyOf(name, skills)
      if (!body.trim()) {
        const key = stage.id + ':' + name
        if (!warnedSkills.has(key)) {
          warnedSkills.add(key)
          pushEvent(record, 'warn', stage.id + ' 技能取不到：' + name + '（该技能未注入）')
        }
        continue
      }
      // OS-347：技能正文可用 <!-- writer-only -->…<!-- /writer-only --> 标出「只给写手」的段；
      // 主编拿全文，写手只拿这段——避免把主编用的技法手册整份塞进写手提示。
      const scoped = label.includes('写手')
        ? (body.match(/<!-- writer-only -->([\s\S]*?)<!-- \/writer-only -->/u) || [null, body])[1] || body
        : body
      blocks.push(`【${label}·${name}】\n${scoped.trim()}`)
    }
    return blocks
  }

  let activeContract = null
  const editorEnabled = def.stages.some((stage) => stage.role === 'editor')
  const editorStageDefs = def.stages.filter((stage) => stage.role === 'editor')

  const agentModel = async ({ stageId, messages, tools, maxTokens, thinkingEffort, temperature, model }) => {
    const stageDef = def.stages.find((stage) => stage.id === stageId)
    const role = text(stageDef?.role).trim()
    // OS-322：温度按阶段取，调用方可显式传；不传时回退到定义里的 stage.temperature。
    // OS-326：回退值由定义基准＋作者参数（四个指数）换算；写手分节调用会显式传逐节温度。
    const temp = Number.isFinite(Number(temperature)) ? Number(temperature)
      : (stageDef ? resolveStageTemperature(stageDef, params) : undefined)
    let reply
    if (typeof agentComplete === 'function') {
      reply = await agentComplete({
        stageId,
        messages,
        tools: Array.isArray(tools) ? tools : [],
        maxTokens,
        ...(text(thinkingEffort).trim() ? { thinkingEffort: text(thinkingEffort).trim() } : {}),
        ...(Number.isFinite(temp) ? { temperature: temp } : {}),
        ...(text(model).trim() ? { model: text(model).trim() } : {}),
        ...(role ? { role } : {})
      })
    } else {
      const prompt = flattenMessages(messages)
      const raw = await llm(prompt, stageId, maxTokens, {
        ...(text(thinkingEffort).trim() ? { thinkingEffort: text(thinkingEffort).trim() } : {}),
        ...(Number.isFinite(temp) ? { temperature: temp } : {}),
        ...(role ? { role } : {})
      })
      reply = { content: raw, toolCalls: [] }
    }
    // 与旧口径一致：预算按本次模型交回的产物计（重灌的持久上下文不再重复计进预算，
    // 否则一条 13 段＋18 节的持久会话会在中段被自己的历史 prompt 顶爆 tokenBudget）。
    usedTokens += Math.ceil(String(reply?.content || '').length / 2)
    return {
      content: text(reply?.content),
      toolCalls: Array.isArray(reply?.toolCalls) ? reply.toolCalls : []
    }
  }

  // ── OS-317 作家人格（独立内核件 persona.runtime@1）────────────────────────────
  // 身份常驻、记忆按需：主编 system 常驻核心卡（≤1,500 字），写手 system 常驻声音卡（≤700 字）；
  // 两边都常驻习惯卡（≤700 字：她怎么开工、怎么想起事情、什么时候问立场、怎么改稿）；
  // 经历库不进 system，由主编/写手用 recall_persona → read_memory 按需召回（两段式）。
  // 缺包/句柄不可用：记 warn 一次、不注入、不抛，流水线照旧。
  const personaId = text(record.input?.persona).trim() || 'xiaoman'
  const personaCalls = []
  // OS-319c：本次 run 写出的 study 笔记（透明包「她写过什么笔记」用），与 personaCalls 同生共死。
  const studyNotes = []
  let studyNoteSeq = 0
  // OS-319b：工具归属翻译的入参与告警（透明包如实呈现）；书架句柄供人格/知识库工具共用同一 owner 抽象。
  const toolWarnings = { editor: [], writer: [] }
  let personaDeclaredTools = []
  let shelfHandle = null
  // OS-319c：study 笔记写口经 persona.store 能力句柄取用，不在宿主自写文件（R-b／作者立宪）。
  let storeHandle = null
  let personaLimits = null
  const EDITOR_PERSONA_TOOL_NAMES = ['read_persona', 'recall_persona', 'read_memory', 'persona_stance', 'write_study_note']
  const persona = { id: personaId, available: false, core: '', voice: '', habits: '', name: '', realName: '', handle: null, message: '' }
  let personaLoaded = false
  const loadPersona = async () => {
    if (personaLoaded) return persona
    personaLoaded = true
    let handle = null
    try {
      const resolved = await resolveCapability(root, 'persona.runtime', { min: 1 })
      handle = resolved && resolved.ok && resolved.capability ? resolved.capability : null
    } catch { handle = null }
    if (!handle || typeof handle.core !== 'function') {
      persona.message = 'persona.runtime 不可用'
      pushEvent(record, 'warn', '作家人格不可用（persona.runtime 未登记）：本次不注入核心卡/声音卡，流水线照常')
      return persona
    }
    const coreRes = handle.core(persona.id)
    if (!coreRes || !coreRes.ok || !text(coreRes.text).trim()) {
      persona.message = (coreRes && (coreRes.message || coreRes.error)) || '人格包不可用'
      pushEvent(record, 'warn', '作家人格包取不到（' + persona.id + '）：本次不注入核心卡/声音卡，流水线照常')
      return persona
    }
    persona.handle = handle
    persona.available = true
    persona.core = text(coreRes.text)
    persona.name = coreRes.name || persona.id
    persona.realName = coreRes.realName || ''
    // OS-319c：限幅真源经句柄下发（R-b：宿主不静态 import 模块内部）。
    personaLimits = typeof handle.limits === 'function' ? handle.limits() : null
    // OS-319b：人格声明的工具习惯（tools[]）是清单的唯一新增来源；缺声明＝空，逐字不动基座。
    const pack = typeof handle.load === 'function' ? handle.load(persona.id) : null
    personaDeclaredTools = Array.isArray(pack?.persona?.tools) ? pack.persona.tools : []
    try {
      const shelfResolved = await resolveCapability(root, 'persona.shelf', { min: 1 })
      shelfHandle = shelfResolved && shelfResolved.ok ? shelfResolved.capability : null
    } catch { shelfHandle = null }
    // OS-319c：study 笔记唯一写口——经 persona.store 句柄取 put，宿主绝不自己拼路径写盘。
    try {
      const storeResolved = await resolveCapability(root, 'persona.store', { min: 1 })
      storeHandle = storeResolved && storeResolved.ok ? storeResolved.capability : null
    } catch { storeHandle = null }
    const voiceRes = typeof handle.voice === 'function' ? handle.voice(persona.id) : null
    persona.voice = voiceRes && voiceRes.ok ? text(voiceRes.text).trim() : ''
    const habitsRes = typeof handle.habits === 'function' ? handle.habits(persona.id) : null
    persona.habits = habitsRes && habitsRes.ok ? text(habitsRes.text).trim() : ''
    return persona
  }
  const personaEnabled = editorEnabled || def.stages.some((stage) => stage.role === 'writer')
  if (personaEnabled) await loadPersona()

  // ── OS-318 知识库：主编备资料（查书 → 要点写进主编单）→ 写手只读 ─────────────
  // 作者口径：主编把知识准备好发给写手，不必写手去查，写手无需查资料。
  // 只有主编挂 recall_knowledge／read_knowledge（两段式：先摘要后原文）；写手没有知识库工具，
  // 只从 read_context(scope="order") 拿到主编写进主编单的 `knowledge[]`（出处＋要点）。
  // 没装库／模块停用：不列工具、记一句 info、流水线照常。
  const knowledgeAdapter = knowledge && typeof knowledge === 'object' ? knowledge : null
  const knowledgeCalls = []
  const EDITOR_KNOWLEDGE_TOOL_NAMES = ['recall_knowledge', 'read_knowledge']
  let knowledgeReady = false
  let knowledgeCatalogCache = null
  if (knowledgeAdapter && typeof knowledgeAdapter.libraries === 'function') {
    try {
      const listed = await knowledgeAdapter.libraries()
      const rows = listed && listed.ok !== false && Array.isArray(listed.libraries)
        ? listed.libraries.filter((item) => item && item.enabled !== false)
        : []
      knowledgeReady = rows.length > 0
      if (!knowledgeReady) pushEvent(record, 'info', '知识库没有已启用的库：主编本次不查资料，流水线照常')
    } catch { knowledgeReady = false }
  }
  const loadKnowledgeCatalog = async () => {
    if (knowledgeCatalogCache) return knowledgeCatalogCache
    try {
      const res = await knowledgeAdapter.documents({})
      knowledgeCatalogCache = res && res.ok !== false && Array.isArray(res.items) ? res.items : []
    } catch { knowledgeCatalogCache = [] }
    return knowledgeCatalogCache
  }
  /** 书架工具（只给主编）：recall 只给摘要（库名/篇名/摘要/标签），read 才给原文（分段）。 */
  const knowledgeToolsFor = () => {
    if (!knowledgeReady || !knowledgeAdapter) return []
    const remember = (entry) => { knowledgeCalls.push(entry) }
    return [
      {
        name: 'recall_knowledge',
        description: '翻书架：按两三个看得见的词（如「劳动仲裁」「嫡庶」「短篇节拍」「医院走廊」）翻知识库里的篇目，只回摘要（库名／篇名／documentRef／标签／一句摘要），不给全文。写到硬常识（朝代称谓、职场法律、医疗、房产）或要桥段／结构骨架之前先翻两三篇；哪篇想细看，用 read_knowledge 读它。查不到就说不确定，别编。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '两三个看得见的名词，空格分开' },
            libraryId: { type: 'string', description: '可选：只翻某一个库' },
            limit: { type: 'number', description: '翻几篇；不写就按习惯来（两三篇）' }
          },
          required: ['query']
        },
        run: async (args) => {
          const query = text(args?.query).trim()
          if (!query) return { error: 'query 必填（两三个看得见的词）' }
          const items = await loadKnowledgeCatalog()
          const libraryId = text(args?.libraryId).trim()
          let pool = libraryId ? items.filter((item) => text(item?.libraryId) === libraryId) : items
          const limit = Number.isFinite(Number(args?.limit)) ? Math.trunc(Number(args.limit)) : undefined
          // OS-319b：与 recall_persona 同一个 shelf.query 抽象；知识库缺省 owner=null（全局库／workflow 域）。
          if (shelfHandle) {
            try {
              const shelfRes = await shelfHandle.query({ owner: null, items: pool, q: query, limit: 50 })
              if (shelfRes && shelfRes.ok && shelfRes.counts?.total > 0) pool = shelfRes.items
            } catch { /* 书架不可用时沿用原目录 */ }
          }
          const hits = rankKnowledgeItems(pool, query, limit ? { limit } : undefined).map(({ score, ...hit }) => hit)
          const receipt = { source: `knowledge:${libraryId || 'global'}`, access: 'read', from: 'recall_knowledge' }
          remember({ ...receipt, tool: 'recall_knowledge', query: query.slice(0, 80), libraryId, ids: hits.map((hit) => `${hit.libraryId}:${hit.documentRef}`) })
          if (!hits.length) {
            // OS-342：空命中别再盲翻——回一小段目录（篇名＋标签），主编可挑近的 read_knowledge 或换一次更具体的词。
            const catalog = pool.slice(0, 12).map((item) => ({ libraryId: text(item?.libraryId), documentRef: text(item?.documentRef), title: text(item?.title), tags: Array.isArray(item?.tags) ? item.tags.slice(0, 4) : [] }))
            return { hits: [], ...(catalog.length ? { catalog } : {}), hint: pool.length ? '没有直接命中：从 catalog 里挑最接近的读，或再换一次更具体的词；别连续盲翻。' : '书架是空的：本机没有提供篇目的知识库（只有已登记的库才可翻）', ...receipt }
          }
          return { hits, ...receipt }
        }
      },
      {
        name: 'read_knowledge',
        description: '读知识库一篇的原文（先有 recall_knowledge 里记起的 libraryId 与 documentRef）；一次只回一段，没读完会告诉你接着读的 offset。',
        parameters: {
          type: 'object',
          properties: {
            libraryId: { type: 'string', description: '库 id（recall_knowledge 给的）' },
            documentRef: { type: 'string', description: '篇目 documentRef（recall_knowledge 给的）' },
            offset: { type: 'number', description: '可选：从第几个字符接着读' },
            maxChars: { type: 'number', description: '可选：这一段最多读多少字' }
          },
          required: ['libraryId', 'documentRef']
        },
        run: async (args) => {
          const libraryId = text(args?.libraryId).trim()
          const documentRef = text(args?.documentRef).trim()
          if (!libraryId || !documentRef) return { error: 'libraryId 与 documentRef 必填（用 recall_knowledge 翻到的）' }
          let res
          try { res = await knowledgeAdapter.read({ libraryId, documentRef }) } catch (error) { res = { ok: false, message: String(error?.message || error) } }
          if (!res || res.ok === false) {
            const failure = res?.error && typeof res.error === 'object' ? res.error : res
            return { error: String(failure?.message || failure?.code || '知识库文档读不到') }
          }
          const doc = res.document && typeof res.document === 'object' ? res.document : {}
          const body = text(doc.text ?? doc.body ?? '')
          const slice = sliceKnowledgeText(body, { offset: Number(args?.offset), maxChars: Number(args?.maxChars) })
          const receipt = { source: `knowledge:${libraryId}:${documentRef}`, access: 'read', from: 'read_knowledge' }
          remember({ ...receipt, tool: 'read_knowledge', libraryId, documentRef, title: text(doc.title || documentRef), offset: slice.offset })
          // 元信息放前面：L2 工具结果截断（1600 字）从尾部切，hasMore/nextOffset 必须留在前面才看得到。
          return {
            ...receipt,
            libraryId,
            documentRef,
            title: text(doc.title || documentRef),
            tags: Array.isArray(doc.tags) ? doc.tags.slice(0, 8) : [],
            revision: text(doc.contentHash || doc.contentRevision || '').slice(0, 16),
            total: slice.total,
            offset: slice.offset,
            hasMore: slice.hasMore,
            nextOffset: slice.nextOffset,
            text: slice.text
          }
        }
      }
    ]
  }

  // ── OS-308 返工：主编 Agent 是整条 workflow 的 carry 者（一个持久会话）──────────
  const editorSkillNames = [...new Set(editorStageDefs.flatMap((stage) => Array.isArray(stage.skills) ? stage.skills : []))]
  const styleId = text(record.input.style).trim()
  const styleBody = styleId ? skillBodyOf(styleId, skills) : ''
  // OS-310（AQL Phase 2）：技能路由器——按体裁/阶段/题材装配「可读技法」，不再永远只给固定 6 份摘录。
  // 元数据由宿主从技能货架投影后传入；没有元数据（自定义定义/单测）时不额外路由，不影响旧行为。
  const skillMeta = Array.isArray(skillCatalog) ? skillCatalog : []
  const splitTokens = (value) => text(value).split(/[\s,，、/／;；|]+/u).map((item) => item.trim()).filter(Boolean)
  const routeFormatGenres = [...new Set([
    ...(skillMeta.find((item) => item && item.name === styleId)?.genres || []),
    ...splitTokens(record.input.genre)
  ])].filter((item) => item && item !== '*')
  const routeGenreTags = [...new Set([...splitTokens(record.input.genre), ...(Array.isArray(record.input.tropes) ? record.input.tropes.map((item) => text(item).trim()) : [])])].filter(Boolean)
  const routeFor = (stageKinds, pinned, max = 3) => (skillMeta.length
    ? routeSkills({ catalog: skillMeta, stageKinds, genreTags: routeGenreTags, formatGenres: routeFormatGenres, pinned, max })
    : { skills: [], reasons: {} })
  let editor = null
  if (editorEnabled) {
    const systemParts = [
      '你是这条创作 workflow 的主编 Agent：全程 carry 这条流水线。你的上下文里保留着你此前产出的全部判断（读者体验、人物、视角与信息差、计划表、拍表、定调），不需要别人再把上游 JSON 灌给你；需要核对时可用工具自查状态。你只在需要时调用工具，不要把 JSON 当成给写手的指令清单。',
      '你产出的主编单是唯一写作指令：每拍必须有 feel（情绪落点：读者该被戳到什么感受、落在哪个物象或动作）；全篇给 rubric（3 条本文专属好看标准）与 motifs（要回响的物象）。克制≠无温——不直说心理，也不删干感受。'
    ]
    systemParts.push([
      '【作者输入】想法：' + String(record.input.idea || ''),
      '人物名：' + (record.input.characters || []).join('、'),
      '梗：' + (record.input.tropes || []).join('、')
    ].join('\n'))
    const litLines = literaryLines(literary)
    if (litLines.length) systemParts.push(litLines.join('\n'))
    // OS-326：作者参数面板——人称在起点定死，四个指数按可读文案进主编 system；温度不向作者暴露。
    systemParts.push(renderWorkflowParamsBrief(params))
    // OS-312（AQL Phase 3）：按体裁沉淀的 rubric 库（8 例真跑主编单原话），只在命中同体裁时给参考——
    // 是启发不是模板：主编仍须按本文写出 3 条专属标准；无命中不硬塞。
    const rubricLibEntry = rubricLibraryFor({ idea: record.input.idea, genre: record.input.genre, title: record.input.title, styleId })
    if (rubricLibEntry) systemParts.push('【' + rubricLibraryDigest(rubricLibEntry) + '】')
    // OS-317／OS-327：作家核心卡在 6 份主编技能之前注入——她是谁、信什么，先于技法；人格只借眼光与忌讳，不提供故事人物与情节。
    if (persona.available && persona.core) systemParts.push(`【作家·核心卡】\n${persona.core}\n（人格只定「怎么看、怎么说、什么不写」，不定「写什么」：题材、人物、世界观以作者输入与题面为准，不把她的家人、职业、旧事写成情节。）`)
    // OS-317 追加：习惯卡（她干活时的样子：先想起一件具体的事、翻两三条就够、什么时候问立场、怎么改稿）。
    if (persona.available && persona.habits) systemParts.push(`【作家·习惯卡】\n${persona.habits}`)
    for (const name of editorSkillNames) {
      const body = skillBodyOf(name, skills)
      if (body.trim()) systemParts.push(`【主编技能·${name}】\n${body.trim()}`)
      else pushEvent(record, 'warn', '主编技能取不到：' + name + '（本次未注入）')
    }
    if (styleBody.trim()) {
      systemParts.push(`【文风参考（审美参考，由主编消化成写法；不给写手数值指标）·${styleId}】\n${styleBody.trim()}`)
    } else if (styleId) {
      pushEvent(record, 'warn', '主编文风包技能取不到：' + styleId + '（本次不带文风参考）')
    }
    const editorRouted = routeFor(['outline'], editorSkillNames)
    editor = {
      system: systemParts.join('\n\n'),
      history: [],
      traces: [],
      turns: 0,
      toolCallCount: 0,
      skills: editorSkillNames,
      routedSkills: editorRouted.skills,
      routedReasons: editorRouted.reasons,
      styleId: styleId || '',
      rubricLibrary: rubricLibEntry ? { id: rubricLibEntry.id, title: rubricLibEntry.title } : null,
      // OS-319b：清单由「角色基座 ∪ 人格声明 ∩ 宿主可用」翻译而来，不再手写死名单。
      toolManifest: (() => {
        const editorBase = ['read_context',
          ...(persona.available ? EDITOR_PERSONA_TOOL_NAMES : []),
          ...(knowledgeReady ? EDITOR_KNOWLEDGE_TOOL_NAMES : [])]
        const translated = translateToolBelonging({ roleBase: editorBase, declared: personaDeclaredTools, available: editorBase })
        toolWarnings.editor = translated.warnings
        return translated.manifest
      })(),
      persona: persona.available ? { id: persona.id, name: persona.name, realName: persona.realName } : null
    }
    // 续跑：把此前已产出的段作为主编自己的旧产出放回会话，保持「上下文自带定调」。
    for (const row of record.stages || []) {
      if (row?.status !== 'passed' || !row.output) continue
      editor.history.push({
        role: 'assistant',
        content: `【此前已产出 ${row.id}】\n${JSON.stringify(row.output).slice(0, 12000)}`
      })
    }
  }

  /**
   * OS-317 人格工具：主编四把（read_persona／recall_persona／read_memory／persona_stance），
   * 写手两把（recall_persona／read_memory）。工具只端上她会用到的东西：recall 只给摘要（≤80 字/条），
   * read_memory 才给全文（≤450 字），persona_stance 只给判断台（立场条＋经历摘要＋先问的问题＋绝不为），
   * 不给结论、不设闸。每次成功调用记进 personaCalls，透明包「本次召回」由它拼出。
   */
  const personaToolsFor = (role) => {
    if (!persona.available || !persona.handle) return []
    const handle = persona.handle
    const remember = (entry) => { personaCalls.push({ by: role, ...entry }) }
    // OS-317 追加：工具是「她的东西」——描述按她的习惯说（只写两三个看得见的词、翻两三条就够），
    // 不再是流程步骤（「先 recall 再 read」）或阈值（「1–3 条」）；缺省与空命中提示由人格包 habitTools 给，
    // 1–3 的物理上限留在模块内部，不出现在描述里。
    const recallTool = {
      name: 'recall_persona',
      description: role === 'writer'
        ? '想起小满见过的事（先只记起摘要：id/kind/title/digest/tags/use）。她想起一件事只写两三个看得见的词（如「深夜 便利店 灯」），不写一整句；翻到两三条就够，哪条让你想细看，可以 read_memory(id) 看全文。记忆只供质感与眼光——不把她记忆里的人物、地点、事件写进这个故事。'
        : '想起小满见过的事（先只记起摘要：id/kind/title/digest/tags/use）——只借她看东西的眼光与口气，不把她记忆里的人物、地点、事件当故事场景；她想起一件事只写两三个看得见的词，翻到两三条就够，想细看哪条可以 read_memory(id) 看全文。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '两三个看得见的名词，空格分开（如「深夜 便利店 灯」「相亲 年龄」「医院 陪床 钱」）' },
          kind: { type: 'string', description: '可选：原生家庭｜校园｜职场｜女性｜社会｜感官｜手艺' },
          limit: { type: 'number', description: '翻几条；不写就按她平时的习惯来（两三条）' }
        },
        required: ['query']
      },
      run: async (args) => {
        const query = text(args?.query).trim()
        const kind = text(args?.kind).trim()
        const asked = Number(args?.limit)
        const isStudy = kind === 'study'
        if (!query) return { error: 'recall_persona 需要 query（两三个看得见的词）' }
        // 限幅全部取自 PERSONA_LIMITS（经 persona.runtime.limits() 句柄下发），宿主不另立阈值。
        const limits = personaLimits
        // OS-319b 原路径照旧：shelf 取本 owner 命中，legacy 记忆按 id 过滤（persona 域 kind 由 shelf 校验，
        // 校验不过则不过滤——保持 319a/319b 既有命中不变）。
        let ownedIds = null
        if (shelfHandle && !isStudy) {
          try {
            const shelfRes = await shelfHandle.query({ root, id: persona.id, owner: `persona:${persona.id}`, kind, q: query, limit: 50 })
            if (shelfRes && shelfRes.ok && shelfRes.counts?.total > 0) ownedIds = new Set(shelfRes.hits.map((hit) => text(hit.id)))
          } catch { ownedIds = null }
        }
        // OS-319c：study 笔记经 persona.shelf 召回——kind='study' 硬过滤、owner=persona:<id> 隔离，
        // 跨 owner 不泄漏由 shelf 保证；这是同 run 内 write_study_note 写后能再想起来的回流口。
        let studyHits = []
        if (shelfHandle) {
          try {
            const studyRes = await shelfHandle.query({ root, id: persona.id, owner: `persona:${persona.id}`, kind: 'study', q: query, limit: 50 })
            if (studyRes && studyRes.ok) studyHits = (Array.isArray(studyRes.hits) ? studyRes.hits : []).filter((hit) => text(hit?.kind) === 'study')
          } catch { studyHits = [] }
        }
        // 原 handle.recall 命中照旧保留。kind='study' 是 persona.store 的 kind，persona 域 recall 不认，
        // 故只把 study 交给 shelf，不塞给 handle.recall（避免 PERSONA_KIND_UNKNOWN）。
        let legacyHits = []
        let hint = ''
        if (!isStudy) {
          const opts = { ...(kind ? { kind } : {}) }
          if (Number.isFinite(asked)) opts.limit = Math.trunc(asked)
          const res = handle.recall(persona.id, query, opts)
          if (!res || !res.ok) return { error: (res && (res.message || res.error)) || '没想起来' }
          hint = text(res.hint)
          legacyHits = ownedIds && ownedIds.size ? res.hits.filter((hit) => ownedIds.has(text(hit.id))) : res.hits
        }
        // 合并：去重、按既有字段形状裁剪（digest ≤ PERSONA_LIMITS.recallHit、tags ≤ tags）、score 只用于排序不暴露给模型。
        const seen = new Set(legacyHits.map((hit) => text(hit?.id)))
        const merged = legacyHits.map((hit) => ({ ...hit }))
        for (const hit of studyHits) {
          const id = text(hit?.id)
          if (!id || seen.has(id)) continue
          seen.add(id)
          merged.push({
            id,
            kind: 'study',
            title: text(hit?.title),
            digest: text(hit?.digest ?? hit?.body ?? hit?.detail).slice(0, limits.recallHit),
            tags: Array.isArray(hit?.tags) ? hit.tags.slice(0, limits.tags) : [],
            use: text(hit?.use),
            score: Number(hit?.score) || 0
          })
        }
        merged.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
        const cap = Math.min(limits.recallMax, Math.max(limits.recallMin,
          Number.isFinite(asked) ? Math.trunc(asked) : limits.recallDefault))
        const hits = merged.slice(0, cap).map((hit) => { const copy = { ...hit }; delete copy.score; return copy })
        const receipt = { source: `persona:${persona.id}`, access: 'read', from: 'recall_persona' }
        remember({ ...receipt, tool: 'recall_persona', query: query.slice(0, 80), kind, ids: hits.map((hit) => hit.id) })
        const out = { hits, ...receipt }
        if (hint && !hits.length) out.hint = hint
        if (isStudy && !hits.length) out.hint = '这次还没写过笔记；把读到的、想清楚的记下来，我下次就能想起来。'
        return out
      }
    }
    const memoryTool = {
      name: 'read_memory',
      description: '看小满一条记忆的全文（先有 recall_persona 记起的 id；≤450 字）。只借质感与眼光——不把她记忆里的人物、地点、事件当成故事事实。',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '记忆 id，如 m_female_4' } },
        required: ['id']
      },
      run: async (args) => {
        const mid = text(args?.id).trim()
        const res = handle.memory(persona.id, mid)
        if (!res || !res.ok) return { error: (res && (res.message || res.error)) || '记忆取不到' }
        const receipt = { source: `persona:${persona.id}`, access: 'read', from: 'read_memory' }
        remember({ ...receipt, tool: 'read_memory', id: mid })
        const out = { ...res, ...receipt }
        delete out.ok
        delete out.chars
        return out
      }
    }
    // OS-319c（只给主编）：把读到的、看到的、想清楚的记录下来。写口经 persona.store 能力句柄，
    // 正文上限复用 PERSONA_LIMITS.section（经 handle.limits 下发，不在宿主另立阈值）。
    const writeStudyNoteTool = {
      name: 'write_study_note',
      description: '把读到的、看到的、想清楚的记下来（读书笔记／赏析／一点理论），存进我自己的书桌；写下它从哪篇书或哪条记忆来的（from），这次写作里就还能想起来。kind 只分笔记／赏析／理论，不必写数值或字数。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '这篇笔记的标题，一句看得见的话' },
          body: { type: 'string', description: '真正记下来的正文：读到什么、为什么记住、能用在哪一场戏' },
          kind: { type: 'string', enum: ['note', 'appreciation', 'theory'], description: '笔记／赏析／理论；不写就按笔记' },
          tags: { type: 'array', items: { type: 'string' }, description: '两三个看得见的词，方便以后想起' },
          from: { type: 'array', items: { type: 'string' }, description: '从哪篇书或哪条记忆来的 id；不写就接这次翻过的' }
        },
        required: ['title', 'body']
      },
      run: async (args) => {
        if (!storeHandle || typeof storeHandle.put !== 'function' || !personaLimits) {
          return { error: 'persona.store 不可用，笔记没写成（流水线照常）' }
        }
        const title = text(args?.title).trim()
        const rawBody = text(args?.body).trim()
        if (!title || !rawBody) return { error: 'title 与 body 必填：先写清楚记的是什么' }
        const subKind = ['note', 'appreciation', 'theory'].includes(text(args?.kind).trim()) ? text(args?.kind).trim() : 'note'
        const chars = Array.from(rawBody)
        const max = personaLimits.section
        const truncated = chars.length > max
        const body = truncated ? chars.slice(0, max - 1).join('') + '…' : rawBody
        // from 缺省接本次 run 已翻过的篇目/记忆 id，保证「指回所读」而不靠猜。
        const from = Array.isArray(args?.from) ? args.from.map(text).filter(Boolean)
          : personaCalls.filter((call) => call && (call.tool === 'recall_persona' || call.tool === 'read_memory'))
            .flatMap((call) => (Array.isArray(call.ids) ? call.ids : (call.id ? [call.id] : [])))
        const tags = Array.isArray(args?.tags) ? args.tags.map(text).filter(Boolean).slice(0, personaLimits.tags) : []
        // docId 稳定合法：runId 片段 + 本次 run 内递增序号，多次写不互相覆盖。
        const runTag = text(record.runId).replace(/[^A-Za-z0-9_-]/gu, '').slice(-10) || 'r'
        const docId = `study_${runTag}_${String(++studyNoteSeq).padStart(3, '0')}`
        const saved = await storeHandle.put(root, {
          id: persona.id, docId, kind: 'study',
          owner: `persona:${persona.id}`, declaredOwner: `persona:${persona.id}`,
          title, body, tags, from,
          runId: text(record.runId), source: 'write_study_note'
        })
        if (!saved || !saved.ok) return { error: (saved && (saved.message || saved.code)) || '笔记没写成' }
        const receipt = { source: `persona:${persona.id}`, access: 'write' }
        const result = {
          ok: true,
          file: saved.file,
          id: docId,
          kind: subKind,
          title,
          from,
          tags,
          revision: saved.revision,
          ...receipt,
          ...(truncated ? { truncated: true } : {})
        }
        studyNotes.push({ id: docId, title, kind: subKind, tags, from, revision: saved.revision, file: saved.file })
        remember({ ...receipt, from: 'write_study_note', tool: 'write_study_note', id: docId, title, revision: saved.revision })
        return result
      }
    }
    if (role !== 'editor') return [recallTool, memoryTool]
    return [
      {
        name: 'read_persona',
        description: '展开作家人格的某一节：stance（立场六条＋每条何时用、来自哪条经历）、habits（她干活的习惯：开工、想起事情的方式、什么时候问立场、改稿、不想被打扰的，带来自哪条经历）、voice（声音卡）、taste（她的阅读/观影/游戏锚）、state（近况）、limits（她写不了什么）。核心卡与习惯卡常驻在系统提示里，不用读。',
        parameters: {
          type: 'object',
          properties: { section: { type: 'string', enum: ['stance', 'habits', 'voice', 'taste', 'state', 'limits'] } },
          required: ['section']
        },
        run: async (args) => {
          const sectionName = text(args?.section).trim()
          const res = handle.section(persona.id, sectionName)
          if (!res || !res.ok) return { error: (res && (res.message || res.error)) || '人格节取不到' }
          const receipt = { source: `persona:${persona.id}`, access: 'read', from: 'read_persona' }
          remember({ ...receipt, tool: 'read_persona', section: sectionName })
          return { section: res.section, text: res.text, ...receipt }
        }
      },
      recallTool,
      memoryTool,
      {
        name: 'persona_stance',
        description: '她的判断台（只端上眼光，不替你下结论）：她只在写到一个人要做选择、两边又都说得通时，才拿这件事问自己。给一件两难的事（question）与已知事实（facts?），返回她的立场条（≤2，带相关经历摘要）、她会先问的问题、她绝不为的三条；怎么判断由你在这一步推理里自己拿。',
        parameters: {
          type: 'object',
          properties: {
            question: { type: 'string', description: '拿不准的那件事（一句）' },
            facts: { type: 'array', items: { type: 'string' }, description: '可选：已核实的事实/材料，每条一句' }
          },
          required: ['question']
        },
        run: async (args) => {
          const question = text(args?.question).trim()
          const facts = Array.isArray(args?.facts) ? args.facts.map((item) => text(item)) : []
          const res = handle.stance(persona.id, question, facts)
          if (!res || !res.ok) return { error: (res && (res.message || res.error)) || '判断台取不到' }
          const lens = Array.isArray(res.lens) ? res.lens : []
          const receipt = { source: `persona:${persona.id}`, access: 'read', from: 'persona_stance' }
          remember({ ...receipt, tool: 'persona_stance', question: question.slice(0, 80), lens: lens.map((row) => row.id) })
          return { lens, ask: res.ask, avoid: res.avoid, ...receipt }
        }
      },
      writeStudyNoteTool
    ]
  }

  const editorTools = () => [
    ...(worldbookEnabled ? [worldbookToolFor()] : []),
    {
      name: 'read_context',
      description: '读取当前 workflow 的上下文状态：不给 id 回输入与全部已产出；给 id（如 S3.5、S4）只回那一段。主编自己的会话里已有此前产出，需要核对时再用。创作技法（story-craft／prose-craft／character-craft）已随系统提示常驻，不用再取。',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '可选的段 id，如 S3.5、S4' } }
      },
      run: async (args) => {
        const id = text(args?.id).trim()
        if (id) return { id, output: stageOutputOf(id) ?? null }
        return { input: record.input, outputs: fullStageOutputs() }
      }
    },
    ...personaToolsFor('editor'),
    ...knowledgeToolsFor()
  ]

  // ── OS-308 返工：写手 Agent 是主编派出的 subagent（独立持久会话＋工具链）──────
  let writerSession = null
  const WRITER_TOOL_NAMES = [
    'read_context', 'read_style_reference', 'check_draft',
    // OS-317：写手两把人格工具（人格不可用时不列出，透明包不虚报）。
    ...(persona.available ? ['recall_persona', 'read_memory'] : [])
  ]

  /** 写手段的改稿配置（OS-309）：true → 1 轮；对象 → {rounds:1–2, effort}；没写就是不走改稿轮。 */
  const reviseOf = (stage) => {
    const cfg = stage?.revise
    if (!cfg) return null
    if (cfg === true) return { rounds: 1, effort: '' }
    if (typeof cfg === 'object') {
      const rounds = Number(cfg.rounds)
      return {
        rounds: Number.isInteger(rounds) ? Math.min(2, Math.max(1, rounds)) : 1,
        effort: text(cfg.effort).trim()
      }
    }
    return null
  }

  /** 主编读稿回批配置（OS-310）：true → 至多 3 条；对象 → {annotations:1–3, effort}。 */
  const reviewOf = (stage) => {
    const cfg = stage?.review
    if (!cfg) return null
    if (cfg === true) return { annotations: 3, effort: '' }
    if (typeof cfg === 'object') {
      const annotations = Number(cfg.annotations)
      return {
        annotations: Number.isInteger(annotations) ? Math.min(3, Math.max(1, annotations)) : 3,
        effort: text(cfg.effort).trim()
      }
    }
    return null
  }

  const getWriterSession = (stage) => {
    if (writerSession) return writerSession
    const parts = [
      '你是主编派来的写手 Agent：人设是精通文字、擅长讲故事的小说大师。你只对把这一个章节写得准确、好读、有呼吸感负责，不需要重做总体策划，但必须像一个真正写作的人那样，自己用工具取上下文、查素材、写草稿、自检、改稿，而不是只把一段说明翻成文字。'
    ]
    const skillBlocks = skillBlocksOf(stage, '写手技能')
    if (skillBlocks.length) parts.push('【写手人设与技能】\n' + skillBlocks.join('\n\n'))
    // OS-317：作家声音卡常驻写手（≤700 字）；经历细节仍按需召回，不进 system。
    if (persona.available && persona.voice) parts.push(`【作家·声音卡】\n${persona.voice.trim()}`)
    // OS-317 追加：习惯卡常驻写手——工具怎么用由她的习惯带着走（不写进「必须照做」）。
    if (persona.available && persona.habits) parts.push(`【作家·习惯卡】\n${persona.habits}`)
    // OS-326：作者参数面板随写手 system 常驻——人称起点定死，四个指数管文风松紧；温度只由运行时换算。
    parts.push(renderWorkflowParamsBrief(params))
    parts.push([
      '【工作方式（必须照做）】',
      '1. 落笔前用 read_context 读取素材：scope="order" 取主编单本节切片（谋篇单 plan：占比/情绪/转场/收束翻篇/留白；逐拍 treatment/feel/purpose/note/context；可选 stage 场面／inner 心里／anchor 背景锚／appearance 人物亮相／bridge 铺垫衔接；全篇 topic/concepts 新概念首现清单/rubric/motifs/knowledge 主编备好的资料要点）；scope="beats" 取拍表；scope="facts" 取人物/视角/信息差/计划/伏笔/故事源；scope="previous" 取前文。需要语感用 read_style_reference 读文风参考；人物台词与动作前用 read_worldbook 查人物档；写作技法已常驻系统提示（prose-craft 文笔／character-craft 人物；编剧法已写进主编单）。资料以主编单的 knowledge 为准；没备到的按拍表与常识写、不自己查。**note 是意图不是稿子**：若 note 已写成完整句子或给了「从……写起」的开头句，只取它的意图重新搭句，禁止逐字照搬（包括把 note 的短句、器物做主语搬进叙述）；叙述句里人做主语，签筒、折扇、鞋底这类器物不替人做动作。**人物行为不写否定**：「没拿那罐药」「没有说话」改成侧写（眼神停了一下又挪开、手指收紧、话咽回去）；否定只留给事实与能力层面。**三人称叙述里姓名优先**：换人、转场或另起一段的第一句用「姓名＋动作」重锚（「谢肃解下剑鞘」不写「他把剑鞘解下」），同一人连续动作再用「他／她」；动作句主语前置、人先动（「谢肃右手微抬，握紧剑柄」不写「剑在手里，他抬右手」这种静态帧顶句首）。',
      '2. 写完草稿后可以调 check_draft 看一眼读数（只作观察，不设通过门槛）；按主编单与自己的判断决定改哪里，不必反复调同一工具；改定后直接交正文（第一行只写小节号「k、」）。check_draft 的读数包含事实与物证兑现、可读性 lint（人物第一次出场是否先交代称呼、是否一句一段碎段、引号是否统一，以及句式点名：无主语短句、非人主语＋动作动词、短句拼接——会引用原句；naming：以「他/她」起段的段落、状态句顶在句首、多人段代词歧义；negativeAction：用否定句代替了行为）、重复探针 repeat 与质感 texture——看一遍，自己判断要不要动，没有被非改不可的指标逼着改。',
      '3. 草稿交回后运行时会给你一轮「改稿轮」回执（主编 feel、本文 rubric、质感读数、可读性 lint、重复读数与去 AI 味自检）。那一轮只改语言质感：找最干、最像「交代」而不像「发生」的两三处，把情绪落到具体动作/物象/潜台词上；并对照 prose-craft 的去 AI 味清单逐条查机器味——套词/套喻、对称连接与排比、段末/文末升华、每句一样长或每段一样多（一个速度）、抽象名词壳与虚化副词。再查一类空无强调：不写「没有人…」「没有掌声…」「这一句她没说出口」「这一回她没有再添」这类给空处加分量的话——没有就不写，只写发生了什么。检查主角第一次出场有没有名字和 2–3 样体貌（不能只剩「她」和衣物），每 100–200 字有没有推进一件事，场景挪动第一句有没有时间/空间锚（不许裸切）。回执里「叙述视角与主语」点了代词起段、状态句顶首的，改成姓名＋动作重锚、人先动。**句式照「可读性 lint」点名的原句逐一过**：没主语的短句补回主语（谁做的）或并进前一句；抽象名词/身体部位做人的动作的（「这一眼落得实」「声音劈出去」），把动作还给具体的人；一串碎短句并成一句完整的话——每句先有「谁」，再有「做了什么」。**不动事实（金额、谁垫谁欠、凭证、时序、结局）、不加情节、不换人称**。**这是等量改写，不是扩写**：只换写法或删，不新增动作、不新增对白，汉字数只能与草稿持平或更少；回执里「重复」列出的动作/句子一律删改；回执里「主编单原句搬用」列出的片段也一律改写（换写法、不改事实与意图）；rubric 里的物象名词不是打卡词表（同一物象点到即止，不要每段点名）。读数只是观察不是必须凑的指标（不许靠机械拆句凑「不均匀」）；若已无可改，原样交回即可。',
      '4. 改稿轮之后主编会读稿回批至多 3 条定点意见：只按批注改那几处（不动事实、不加情节、不新增重复动作），整节正文照旧交回；没有批注就无需再动。',
      '5. 只交正文本身：第一行只写小节号「k、」，换行写正文；一节之内不要再分小标题或二级编号（不要出现「2、」「3、」独立成行），不写解释、不写大纲、不加代码围栏。',
      '6. 不新造素材里没有的金额、人物关系或事件结果；不改素材写定的账目主语（谁垫／谁欠／还给谁）与「今天／明天」的时序——素材（拍表事实与上一节已写正文）自相矛盾时，按拍表与上一节正文为准，拿不准就保守照前一节；体裁审美听主编单，不自行改戏。',
      '7. 主编单的 plan（谋篇单）是节奏设计图：按 plan 的 transition/close/blank 落笔——上一拍/上一段已经收住、翻篇的物象与话题不再回头点名（物象该退场就退场，余味留给读者自己回头，不是把桌上的东西再数一遍）；plan 的占比/情绪是节奏意图不是字数配额。白描/留白找手感回看 prose-craft 的正例（只给可核对的事实、最重的事用最轻一句收住）。',
      ...(persona.available ? ['8. 人格只定「怎么看、怎么说、什么不写」，不定「写什么」——声音卡与习惯卡管口吻和手艺，题材、人物、世界观以题面、拍表与主编单为准；不把小满的家人、职业、旧事搬进这个故事；故事事实以拍表与故事源为准。'] : [])
    ].join('\n'))
    const writerRouted = routeFor(['draft', 'revise'], Array.isArray(stage.skills) ? stage.skills : [])
    writerSession = {
      stageId: stage.id,
      system: parts.join('\n\n'),
      history: [],
      sections: [],
      totalTurns: 0,
      totalToolCalls: 0,
      routedSkills: writerRouted.skills,
      routedReasons: writerRouted.reasons,
      // OS-319b：写手基座（含人格两把）永不被声明缩掉；宿主没给写手的知识库工具即便被声明也忽略。
      toolManifest: (() => {
        // OS-336：写手只翻译自己这侧可用的人格工具声明；主编专属工具（read_persona 等）静默不列入，不再每轮报「宿主没有」。
        const writerDeclared = declaredToolNames(personaDeclaredTools).filter((name) => WRITER_TOOL_NAMES.includes(name))
        const translated = translateToolBelonging({ roleBase: WRITER_TOOL_NAMES, declared: writerDeclared, available: WRITER_TOOL_NAMES })
        toolWarnings.writer = translated.warnings
        return translated.manifest
      })()
    }
    return writerSession
  }

  const castLabels = () => {
    const names = new Set()
    const s3 = stageOutputOf('S3') || {}
    for (const c of Array.isArray(s3.cast) ? s3.cast : []) if (c?.name) names.add(text(c.name))
    if (s3.antagonist?.name) names.add(text(s3.antagonist.name))
    const s35 = stageOutputOf('S3.5') || {}
    const map = s35.addressMap && typeof s35.addressMap === 'object' ? s35.addressMap : {}
    for (const key of Object.keys(map)) if (!/^[他她它你我]$/.test(key)) names.add(text(key))
    for (const name of Array.isArray(record.input.characters) ? record.input.characters : []) names.add(text(name))
    return [...names].map((n) => n.trim()).filter(Boolean)
  }

  /** 写手按 order 引用取主编单（本轮内存优先、续跑退到 record）。 */
  const orderOf = (stage) => resolveRef(stage.order || 'S4.8.rhythm', { input: record.input, outputs: fullStageOutputs() })
    || stageOutputOf('S4.8')?.rhythm || null

  const writerTools = (stage, { part, total, range, previousText, checkedDrafts = [] }) => {
    const orderState = () => orderOf(stage)
    const allBeats = () => Array.isArray(stageOutputOf('S4')?.beats) && stageOutputOf('S4').beats.length
      ? stageOutputOf('S4').beats
      : findBeats(record)
    // OS-309：闲置技能第一次真正进生产链路——prose-craft（改稿方法论）、humanizer（人味六症状）。
    // OS-310：基础 6 份之外，按体裁/阶段路由来的技法技能（如长篇连载→prose-continuity-rules、
    // 爽文→shuangwen-chapter-check、恐怖题材→rule-horror-cold-prose）也可读。
    const baseCraftNames = ['prose-craft', 'character-craft']
    const craftNames = [...new Set([...baseCraftNames, ...(writerSession?.routedSkills || [])])]
    const reviewSample = () => {
      const order = orderState() || {}
      return {
        section: { part, total, from: range?.from, to: range?.to },
        beats: (Array.isArray(order.beats) ? order.beats : [])
          .filter((beat) => Number(beat?.i) >= Number(range?.from) && Number(beat?.i) <= Number(range?.to))
          .map((beat) => ({ i: beat.i, treatment: beat.treatment || '', feel: beat.feel || '', purpose: beat.purpose || '', note: beat.note || '', context: beat.context || '', stage: beat.stage || '', inner: beat.inner || '', anchor: beat.anchor || '', appearance: beat.appearance || '', bridge: beat.bridge || '' })),
        rubric: Array.isArray(order.rubric) ? order.rubric : [],
        motifs: Array.isArray(order.motifs) ? order.motifs : []
      }
    }
    return [
      ...(worldbookEnabled ? [worldbookToolFor()] : []),
      {
        name: 'read_context',
        description: '取写作用的上下文素材。scope 四选一（默认 order）——order：主编单本节切片（本节拍的 plan.beats 占比/情绪/转场/收束/留白＋逐拍 treatment/feel/purpose/note/context，可选 stage 场面／inner 心里／anchor 背景锚／appearance 人物亮相／bridge 铺垫衔接；note 是意图不是稿子；另含全篇 topic/concepts/intent/arc/voice/rubric/motifs/knowledge/personaNote 与 plan.parts 分节编排）；beats：拍表事实（function/who/prop/lines/flashback/payoff/cost；from/to 可只取区间）；facts：上游事实（人物 selfLie/hisLogic、视角/称呼映射 addressMap/信息差 infoGap/伏笔 tricks/计划表 planSteps、文学设定、故事源 fact 条目，带 source/access 收据；from/to 只回该区间的 S4 拍）；previous：本节之前已经写好的正文（保持承接、不重复、不推翻）。',
        parameters: {
          type: 'object',
          properties: {
            scope: { type: 'string', enum: ['order', 'beats', 'facts', 'previous'], description: '取哪一类素材，默认 order（主编单切片）' },
            from: { type: 'number', description: 'scope=beats/facts 时可只取起拍' },
            to: { type: 'number', description: 'scope=beats/facts 时可只取止拍' }
          }
        },
        run: async (args) => {
          const scope = ['order', 'beats', 'facts', 'previous'].includes(text(args?.scope)) ? text(args.scope) : 'order'
          const from = Number(args?.from)
          const to = Number(args?.to)
          if (scope === 'beats') {
            let beats = allBeats()
            if (Number.isFinite(from) || Number.isFinite(to)) {
              const lo = Number.isFinite(from) ? from : -Infinity
              const hi = Number.isFinite(to) ? to : Infinity
              beats = beats.filter((beat) => Number(beat?.i) >= lo && Number(beat?.i) <= hi)
            }
            return { beats }
          }
          if (scope === 'previous') return { text: text(previousText) }
          if (scope === 'facts') {
            // OS-319b 收 B3：不再经 writers 的旧故事源直读口——统一走 fact.store 句柄取条目、
            // prose.write 的 buildFactPackView（factGuard 投影口）取值，结果带来源与访问方式收据。
            let pack = null
            let source = 'fact.pack'
            try {
              const storeResolved = await resolveCapability(root, 'fact.store', { min: 3 })
              const entries = storeResolved && storeResolved.ok
                ? ((await storeResolved.capability.createFactFileStore({ root }).list({}))?.entries ?? [])
                : []
              const proseResolved = await resolveCapability(root, 'prose.write', { min: 1 })
              if (proseResolved && proseResolved.ok && typeof proseResolved.capability.buildFactPackView === 'function') {
                pack = proseResolved.capability.buildFactPackView(entries, {})
              } else {
                const packResolved = await resolveCapability(root, 'fact.pack', { min: 1 })
                if (packResolved && packResolved.ok) pack = packResolved.capability.buildFactPack(entries, {})
                source = 'fact.store'
              }
            } catch { pack = null; source = 'fact.store' }
            const receipt = { source, access: 'read', from: 'read_context', scope: 'facts' }
            const facts = Array.isArray(pack?.effective)
              ? pack.effective.map((entry) => ({ ...entry, source, access: 'read' }))
              : []
            const perspective = stageOutputOf('S3.5') || null
            // OS-320a：给区间就只回本区间的 S4 拍，没给则保持全量口径。
            const hasRange = Number.isFinite(from) || Number.isFinite(to)
            let beats = stageOutputOf('S4') || null
            if (hasRange && beats) {
              const lo = Number.isFinite(from) ? from : -Infinity
              const hi = Number.isFinite(to) ? to : Infinity
              const inRange = (beat) => Number(beat?.i) >= lo && Number(beat?.i) <= hi
              if (Array.isArray(beats)) beats = beats.filter(inRange)
              else if (Array.isArray(beats.beats)) beats = { ...beats, beats: beats.beats.filter(inRange) }
            }
            return {
              characters: stageOutputOf('S3') || null,
              perspective,
              beats,
              literary: literary || null,
              factPack: pack ? { ...pack, ...receipt } : null,
              storySource: pack ? { ...pack, ...receipt } : null,
              facts,
              // OS-320a：计划表与视角要素一律放顶层，避免深埋 JSON 后被会话裁掉；缺省给空形状。
              planSteps: Array.isArray(perspective?.planSteps) ? perspective.planSteps : [],
              addressMap: perspective?.addressMap || {},
              infoGap: perspective?.infoGap || [],
              tricks: perspective?.tricks || [],
              ...receipt
            }
          }
          return sectionSliceOf(orderState(), { from: range?.from, to: range?.to })
        }
      },
      {
        name: 'check_draft',
        description: '对当前草稿看读数（只作观察，不设通过门槛）：段落/字数指标、事实与物证兑现读数、可读性 lint（人物第一次出场是否先交代称呼、是否一句一段碎段、引号是否统一；句式点名 sentence：无主语短句 subjectless、非人主语＋动作动词 abstractAgent、短句拼接 chopChain，消息里引用原句）、重复探针 repeat（与前一节/前文重复的动作或句子 crossSection、本节内复读 inSection、高频二字词 hotBigrams）、质感读数 texture（引号对话占比/感官通道/套词/直陈心理/句长波动）与本文 rubric 粗覆盖。没有非改不可的项：看过一遍，按主编单与自己的判断决定改哪里，然后把正文交回即可；不必反复调同一工具，lint/repeat/texture/rubric 都是观察读数，不是必须凑的指标——rubric 里的物象名词也不是让你反复写进正文打卡的词表。',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string', description: '要自检的正文草稿' } },
          required: ['text']
        },
        run: async (args) => {
          const draft = text(args?.text)
          checkedDrafts.push(draft)
          const check = activeContract ? await checkBody(activeContract, draft) : null
          const metrics = typeof craft.textMetrics === 'function' ? craft.textMetrics(draft) : null
          const prior = text(previousText)
          const lint = readabilityLint(draft, { cast: castLabels(), priorText: prior })
          const texture = textureProbes(draft)
          const repeat = repetitionProbe(draft, prior)
          const guide = reviewSample()
          const rubric = rubricCheck(draft, guide.rubric)
          const sectionNotes = (Array.isArray(orderState()?.beats) ? orderState().beats : [])
            .filter((beat) => Number(beat?.i) >= Number(range?.from) && Number(beat?.i) <= Number(range?.to))
            .map((beat) => beat?.note || '')
          const noteCopy = noteCopyProbe(draft, sectionNotes)
          const naming = namingProbe(draft, { cast: castLabels() })
          const negativeAction = negativeActionProbe(draft)
          return { paragraphs: paragraphStats(draft), metrics, check, lint, texture, repeat, rubric, noteCopy, naming, negativeAction, section: guide, segment: segmentProbe(draft) }
        }
      },
      ...personaToolsFor('writer')
    ]
  }

  const callStage = async (stage, hint, extra = '', scope = {}) => {
    if (editor && stage.role !== 'writer') {
      const part = Number(scope.part) || 1
      const isContinue = Boolean(stage.split && part > 1)
      const userParts = []
      if (!isContinue) {
        userParts.push(String(stage.prompt || ''))
        // OS-327／OS-329：选题段先找种子、摆开再选——摆开几条由发散指数决定；作者已参与分岔时只注入作者的方向与补充细节。
        if (stage.id === 'S0.5') userParts.push(renderExploreBrief(params, ideation))
        // OS-325：立意全程可见——agent 分支（有主编段时所有非写手段都走这里）也要读到 S0.5 的 intent。
        const s05out = stageOutputOf('S0.5')
        const early = s05out?.intent || s05out?.topic?.intent
        if (early && typeof early === 'object') userParts.push('【立意（S0.5 定的，后面各段照它筛素材）】\n' + JSON.stringify(early, null, 1))
        // OS-327：选中的走向与没选的走向随立意一起往下传，防止后段又飘回默认套路。
        const ex = exploreBrief()
        if (ex && stage.id !== 'S0.5') userParts.push(ex)
      } else userParts.push(`【继续 ${stage.id} · 第 ${part}/${stage.split} 发】沿用你上一发的决定与 JSON 形状，只补本发要求的区间，不重复已写内容。`)
      if (text(extra).trim()) userParts.push(text(extra).trim())
      if (hint) userParts.push('【上一轮的问题，这次修掉】' + hint)
      if (!isContinue) { const wbBrief = await worldbookBriefForStage(stage.id); if (wbBrief) userParts.push(wbBrief) }
      const user = userParts.filter(Boolean).join('\n\n')
      // OS-328：带 high 默认思考档的上游（deepseek-flash 官方接口）会把 4000 额度先花在思考上，S0/S0.5 的 JSON 半句断掉；
      // 基线抬到 8000（同分拍段），截断另有 PROVIDER_TRUNCATED_RESULT 翻倍重试兜底。
      const maxTokens = stage.role === 'editor' ? EDITOR_STAGE_TOKENS : (stage.split ? SPLIT_STAGE_TOKENS : 8000)
      const res = await runAgentSession({
        complete: agentModel,
        stageId: stage.id,
        system: editor.system,
        history: editor.history,
        user,
        tools: editorTools(),
        maxTokens,
        thinkingEffort: text(stage.thinkingEffort).trim(),
        maxTurns: 8,
        // OS-320c：只有 S4.8 第 1 发传入人格工具门槛；其它主编段与后发传空数组，行为照旧。
        ensureTools: Array.isArray(scope.ensureTools) ? scope.ensureTools : []
      })
      if (!res.ok) throw Object.assign(new Error(res.note || '主编 agent 未交卷'), { code: 'AGENT_NO_FINAL' })
      const toolEvents = res.trace.filter((t) => t.kind === 'tool_result')
      editor.turns += res.turns
      editor.toolCallCount += toolEvents.length
      editor.traces.push({
        stageId: stage.id + (stage.split && scope.part ? '#' + scope.part : ''),
        turns: res.turns,
        toolNames: [...new Set(toolEvents.map((t) => t.tool))],
        outputPreview: String(res.content || '').trim().slice(0, 160)
      })
      return res.content
    }

    if (stage.role === 'writer') {
      const session = getWriterSession(stage)
      const total = Math.max(1, Number(scope.sections) || 1)
      const part = Math.max(1, Math.min(total, Math.trunc(Number(scope.part)) || 1))
      const beatsCount = Math.max(1, Number(scope.beatsCount) || 12)
      const range = scope.range || beatRangeOf(part, total, beatsCount)
      // OS-320a：委派走占位符模板，逐节下发、无残留 {{}}；hint 为空时给 ''（模板末尾不产空行），
      // 有回批时自带前导换行另起一行。OS-320b：targetNote 是正向的「一小段的量」提示，无数字门槛。
      const targetNote = '，把这一节写成一小段能读下去的正文；分量交给这一拍的塑造意义决定。'
      const delegation = renderRequirementTemplate(WRITER_SECTION_TEMPLATE, {
        part,
        total,
        from: range.from,
        to: range.to,
        targetNote,
        hint: hint ? '\n【上一轮的问题，这次修掉】' + hint : ''
      })
      const checkedDrafts = []
      const toolsFor = () => writerTools(stage, { part, total, range, previousText: scope.previousText || '', checkedDrafts })
      const history = []
      const wbBriefForWriter = await worldbookBriefForStage(stage.id)
      const writerUser = wbBriefForWriter ? (delegation + '\n\n' + wbBriefForWriter) : delegation
      // OS-326：写手逐节动态温度——按本节覆盖的拍 treatment（深入/转场升温、留白降温）在指数偏移上再微调。
      const sectionOrder = orderOf(stage) || {}
      const sectionBeats = (Array.isArray(sectionOrder.beats) ? sectionOrder.beats : [])
        .filter((beat) => Number(beat?.i) >= Number(range.from) && Number(beat?.i) <= Number(range.to))
      const sectionTemperature = resolveSectionTemperature(stage, params, { beats: sectionBeats })
      const draftRes = await runAgentSession({
        complete: agentModel,
        stageId: stage.id,
        system: session.system,
        // 写手是「一节一个 subagent」：需要前文时用 read_context(scope=previous) 去取，
        // 不把前 17 节全文与全部工具轨迹一遍遍重灌进上下文。
        history,
        user: writerUser,
        tools: toolsFor(),
        maxTokens: S5_SECTION_TOKENS,
        thinkingEffort: text(stage.thinkingEffort).trim(),
        temperature: sectionTemperature,
        // OS-311：真跑 nian-hui 连续两次 16 轮仍在用工具取上下文/自检未交卷（AGENT_NO_FINAL），
        // 放宽到 24 轮；收敛守卫（重复调用缓存、空转/空回复中止）仍在，不是无上限放任。
        maxTurns: 24,
        // OS-320e：仍要求至少用过一次工具取上下文；check_draft 不再强制——它是可选观察，不是交稿门槛。
        ensureTools: typeof agentComplete === 'function'
          ? [
              { key: 'context', any: true, nudge: '你还没有调用任何工具。请先用工具读取主编单、拍表、事实与前文，再落笔写正文。' }
            ]
          : []
      })
      if (!draftRes.ok) throw Object.assign(new Error(draftRes.note || '写手 agent 未交卷'), { code: 'AGENT_NO_FINAL' })
      const draftContent = String(draftRes.content || '').trim()
      const order = orderOf(stage) || {}
      const rubricList = (Array.isArray(order.rubric) ? order.rubric : []).map((item) => text(item).trim()).filter(Boolean)
      const makeReview = (body) => ({
        lint: readabilityLint(body, { cast: castLabels(), priorText: text(scope.previousText) }),
        texture: textureProbes(body),
        repeat: repetitionProbe(body, text(scope.previousText)),
        rubric: rubricCheck(body, rubricList)
      })
      // 草稿的自动审稿读数（OS-309 AQL「评判」）：只作观察与改稿回执，不设通过/失败门槛。
      const draftReview = makeReview(draftContent)
      let finalContent = draftContent
      let reviewNow = draftReview
      const draftToolEvents = draftRes.trace.filter((t) => t.kind === 'tool_result')
      let reviseToolEvents = []

      // 改稿轮（AQL「迭代」）：只跑定义声明的有限轮，回执只是参考；失败退回草稿，绝不因读数反复打回。
      const reviseCfg = typeof agentComplete === 'function' ? reviseOf(stage) : null
      const reviseInfo = {
        enabled: Boolean(reviseCfg),
        ...(reviseCfg ? { rounds: reviseCfg.rounds, effort: reviseCfg.effort || '' } : {}),
        completed: 0,
        ok: false,
        revised: false,
        turns: 0,
        error: ''
      }
      if (reviseCfg && draftContent) {
        for (let round = 1; round <= reviseCfg.rounds; round += 1) {
          const feels = (Array.isArray(order.beats) ? order.beats : [])
            .filter((beat) => Number(beat?.i) >= Number(range.from) && Number(beat?.i) <= Number(range.to))
            .map((beat) => `拍${beat.i}·${text(beat.treatment)}：${text(beat.feel) || '（主编未写 feel，请按 purpose 与 rubric 判断）'}`)
          const rubricLines = rubricList.length
            ? rubricList.map((item, index) => `${index + 1}. ${item}`).join('\n')
            : '（主编单未给本文 rubric；按 feel 与手法判断）'
          const lintLine = reviewNow.lint.ok ? '通过' : (reviewNow.lint.warnings || []).map((w) => w.message).join('；')
          const segNow = segmentProbe(draftContent)
          const namingNow = namingProbe(draftContent, { cast: castLabels() })
          const negNow = negativeActionProbe(draftContent)
          const noteCopyNow = noteCopyProbe(draftContent, (Array.isArray(order.beats) ? order.beats : [])
            .filter((beat) => Number(beat?.i) >= Number(range.from) && Number(beat?.i) <= Number(range.to))
            .map((beat) => beat?.note || ''))
          const segLine = '段均 ' + segNow.avgSentences + ' 句／' + segNow.paragraphs + ' 段；超 2 句的段 ' + segNow.overTwo.length + ' 段；台词独立成段 ' + (segNow.dialogueParagraphs - segNow.dialogueInline.length) + '/' + segNow.dialogueParagraphs + (segNow.dialogueInline.length ? '（有 ' + segNow.dialogueInline.length + ' 段台词夹在叙述里，应独立成段）' : '') + (segNow.multiDialogue.length ? '；一段多组台词 ' + segNow.multiDialogue.length + ' 段（换人说话另起段）' : '')
          const rubricLine = reviewNow.rubric.items.length
            ? reviewNow.rubric.items.map((item, index) => `${index + 1}) ${Math.round((item.coverage || 0) * 100)}%`).join(' ')
            : '—'
          const reviseBrief = [
            `【改稿轮（第 ${round}/${reviseCfg.rounds} 轮）· 第 ${part}/${total} 节】上面是你的草稿。只动语言质感，不动事实（金额、谁垫谁欠、凭证、时序、结局）、不加情节、不换人称、不改对白信息。**这是等量改写，不是扩写**：只换写法或删，不新增动作、不新增对白；改后汉字数只能与草稿持平或更少，不许越改越长。`,
            '先读主编单这一节的 feel 与本文 rubric：找出最干、最像「交代」而不是「发生」的两三处，把情绪落到具体动作、物象、触感或潜台词上；可调用 read_style_reference 看文风参考校准语感，若要复看可用 check_draft 看一眼读数（只作参考），改稿方法已常驻 prose-craft。',
            '本节情绪落点（feel）：\n' + (feels.join('\n') || '（无）'),
            '本文专属好看标准（rubric）：\n' + rubricLines,
            '草稿读数（**只作观察，不是必须凑的指标；没有可改就原样交回**）：\n- 可读性 lint：' + lintLine
              + '\n- 句式点名（看可读性 lint 点到的原句）：无主语短句就补回主语（谁做的）或并进前一句；抽象名词/身体部位做人的动作，就把动作还给具体的人；一串碎短句并成一句完整的话——每句先有「谁」，再有「做了什么」；没有点名就不动。'
              + '\n- 重复读数（供参考，看到前文/本节复写的动作或句子就顺手改掉）：' + repeatSummary(reviewNow.repeat) + '。rubric 是味道标准，不是让你把 rubric 里的名词（鱼眼、牛奶箱、半拍之类）每段反复写进正文打卡；同一物象点到即止。'
              + '\n- 分段（按作者的分段尺度判断，只作观察）：' + segLine
              + (negNow.count ? '\n- 否定动作（只作观察，按 prose-craft 1.2 改侧写）：' + negNow.count + ' 处（' + negNow.hits.slice(0, 3).map((x) => '「' + x.text.slice(0, 16) + '」').join('') + '）——写他做了什么：眼神在哪停了一下又挪开、手指怎么收紧、话怎么咽回去；否定只留给事实与能力层面。' : '')
              + (namingNow.pronounOpen.count || namingNow.frontedState.count || namingNow.ambiguous.count ? '\n- 叙述视角与主语（按 prose-craft 1.1 判断，只作观察）：' + (namingNow.pronounOpen.count ? '以「他/她」起段 ' + namingNow.pronounOpen.count + ' 处（' + namingNow.pronounOpen.samples.slice(0, 3).map((x) => '第 ' + x.index + ' 段「' + x.text.slice(0, 14) + '」').join('、') + '）——换人/转场/另起段先用姓名＋动作重锚；' : '') + (namingNow.frontedState.count ? '状态句顶首 ' + namingNow.frontedState.count + ' 处（' + namingNow.frontedState.samples.slice(0, 2).map((x) => '「' + x.text.slice(0, 20) + '」').join('') + '）——把人物提到主语位、先写他做了什么；' : '') + (namingNow.ambiguous.count ? '多人段代词 ' + namingNow.ambiguous.count + ' 处——改用姓名或分到不同段；' : '') + '同一人连续动作可用他/她，不是禁代词。' : '')
              + (noteCopyNow.count ? '\n- **主编单原句搬用（改稿轮必改项）**：' + noteCopyNow.count + ' 处片段与 note 几乎一样（' + noteCopyNow.hits.slice(0, 4).map((h) => '「' + h.text + '」').join('、') + '）——note 是意图不是稿子：把这些片段换成自己的写法（同事实、同意图），按 prose-craft 指令优先级只改写法。' : '')
              + '\n- 质感：' + textureSummary(reviewNow.texture)
              + (reviewNow.texture.observations.length ? '\n- 观察：' + reviewNow.texture.observations.join('；') : '')
              + '\n- rubric：照上面三条本文标准自查；关键词粗覆盖百分比噪声大，已不显示。'
              + '\n- 去 AI 味自检（prose-craft 的去 AI 味清单）：套词/套喻 ' + (reviewNow.texture.slop?.total ?? 0) + ' 处、直陈心理 ' + (reviewNow.texture.telling?.total ?? 0) + ' 处、句长σ ' + (reviewNow.texture.sentence?.std ?? 0)
              + '。对照清单逐条查：套词/套喻、对称连接与排比（不仅…而且／不是…而是）、三连排比、段末/文末升华（人性的…／时代的缩影）、每句一样长或每段一样多（全篇一个速度）、抽象名词壳与虚化副词；再查空无强调（「没有人…」「没有掌声…」「这一句她没说出口」——没有就不写，只写发生了什么）；'
              + '命中就改成具体动作、物象或人话（不靠堆形容词、不靠机械拆句凑「不均匀」）；没命中就原样交回。',
            `只交改后的整节正文（第一行只写小节号「${part}、」），不要解释改了什么；若已无可改，原样交回。若要复看可用 check_draft 观察；读数只作参考，仍以主编单的 feel 与本文 rubric 为准。`
          ].join('\n')
          const reviseRes = await runAgentSession({
            complete: agentModel,
            stageId: stage.id,
            system: session.system,
            history,
            user: reviseBrief,
            tools: toolsFor(),
            maxTokens: S5_SECTION_TOKENS,
            thinkingEffort: reviseCfg.effort || text(stage.thinkingEffort).trim(),
            temperature: sectionTemperature,
            maxTurns: 10,
            ensureTools: []
          })
          reviseInfo.completed = round
          reviseInfo.turns += reviseRes.turns
          reviseToolEvents = reviseToolEvents.concat(reviseRes.trace.filter((t) => t.kind === 'tool_result'))
          const revisedText = String(reviseRes.content || '').trim()
          if (reviseRes.ok && revisedText) {
            finalContent = revisedText
            reviseInfo.ok = true
            reviewNow = makeReview(finalContent)
          } else {
            reviseInfo.error = reviseRes.note || '改稿轮未交稿'
            pushEvent(record, 'warn', stage.id + ' 第 ' + part + '/' + total + ' 节改稿轮未交稿，退回草稿：' + reviseInfo.error.slice(0, 80))
            break
          }
        }
        reviseInfo.revised = finalContent.replace(/\s/gu, '') !== draftContent.replace(/\s/gu, '')
      }

      // 主编读稿回批（OS-310 · AQL「评判→迭代」闭环）：写手自改后主编读整节，只挑至多 N 条
      // 可定位的定点意见；写手只按批注改那几处（最多一次，失败保留原稿）。无意见就不动，绝不打回重来。
      const reviewCfg = typeof agentComplete === 'function' ? reviewOf(stage) : null
      const editorReview = {
        enabled: Boolean(reviewCfg && editor),
        annotations: reviewCfg?.annotations || 0,
        notes: [],
        applied: false,
        turns: 0,
        fixTurns: 0,
        error: ''
      }
      let reviewFixToolEvents = []
      if (reviewCfg && editor && finalContent) {
        const feels = (Array.isArray(order.beats) ? order.beats : [])
          .filter((beat) => Number(beat?.i) >= Number(range.from) && Number(beat?.i) <= Number(range.to))
          .map((beat) => `拍${beat.i}·${text(beat.treatment)}：${text(beat.feel) || '（未写 feel）'}`)
        const rubricLines = rubricList.length
          ? rubricList.map((item, index) => `${index + 1}. ${item}`).join('\n')
          : '（未给 rubric）'
        // OS-315：回批过去只给「本节正文 + feel + rubric」，主编看不见前文、也看不见拍表事实，
        // 于是「第 2 节说『住院费是你垫的』与第 1 节矛盾」「两节各写一遍『手停在半路』」
        // 这类跨节/跨表矛盾在结构上就不可见。补：拍表事实（账目/物证/时序）、前文摘录、自动重复读数。
        const sourceBeats = (Array.isArray(stageOutputOf('S4')?.beats) && stageOutputOf('S4').beats.length)
          ? stageOutputOf('S4').beats
          : findBeats(record)
        const rangeBeats = (Array.isArray(sourceBeats) ? sourceBeats : [])
          .filter((beat) => Number(beat?.i) >= Number(range.from) && Number(beat?.i) <= Number(range.to))
        const beatFacts = rangeBeats.map((beat) => {
          const row = { i: beat.i }
          for (const key of ['function', 'who', 'prop', 'lines', 'flashback', 'payoff', 'cost']) {
            const value = beat[key]
            if (value === undefined || value === null || value === '') continue
            row[key] = value
          }
          return row
        })
        const priorExcerpt = excerptTail(scope.previousText)
        const repeatReading = repetitionProbe(finalContent, text(scope.previousText))
        const reviewBrief = [
          `【主编读稿回批 · 第 ${part}/${total} 节】这是写手交上来的第 ${part} 节终稿（${finalContent.length} 字）。你是主编：读完这一节，只挑**最影响阅读体验的至多 ${reviewCfg.annotations} 处**，每条必须能定位（引用原句或点明段/拍）并给出具体改法。`,
          '只批注、不重写全文；不要夸、不要泛泛说「可以更细」；不要改事实、不要要求加情节；如果这一节已达到 feel 与本文 rubric，就返回空 notes。',
          '读稿时优先看六类硬伤，有就列：① 同一张凭证/旧账第二次出场又重抄面额、日期或内容（应只写人物反应与物证位置）；② 人物立场/态度转变没有可见触发或过渡拍；③ 账目关系（谁欠谁、每笔多少、凭证是什么、今天要办的新事）交代不清，或与下面「本区间拍表事实」/「读过的前文」不是同一个口径（前文说程母垫的钱、本节写成「住院费是你垫的」；前文说「今天办完，明天退号」，本节不能变成「号已经退掉了」）；④ 同一件物证/人物位置前后接不上（如牛奶箱前在门口、后文却出现在桌边），或位置移动缺动作交接；也看开篇或前文抛出的悬念人物（如「门内一侧靠墙坐着一个背影」）到这一节有没有交代、会不会被晾着不管；⑤ 读起来像「机器写的」的指纹：AI 套词/套喻（仿佛、空气中弥漫、命运的齿轮、嘴角勾起一抹）、对称连接与排比（不仅……而且、不是……而是、三连排比）、段末/文末升华（「人性的……」「时代的缩影」）、全篇每句一样长或每段一样多（一个速度）——命中就指出具体句子，要求改成具体动作、物象或人话；⑥ 重复（复读）：同一动作、同一句式或同一物象描写在本节里写了两遍，或与前一节/前文重复（如「妈伸出去夹菜的手停在半路」两节各写一遍），以及同一物象词（鱼眼、牛奶箱、半拍）在短篇幅里打卡式反复出现——对照下面的自动重复读数与前面已写正文，指出原句并要求删掉或换写法；⑦ 读法硬伤（OS-332）：开篇有没有让读者知道主角叫什么、长什么样、这是什么地方、今天在干什么；有没有把「册上无名」写成叙述上不叫名字；场景有没有裸切（上一拍还在台上、下一拍直接到通铺或从头再来，没有锚句）；有没有「没有人…／没有掌声…／这一句她没说出口」这类空无强调；有没有整段列物件清单却没发生一件事。',
          '本区间拍表事实（账目、债主、物证、时序以它为准；若主编单 note 与拍表冲突，指出来，让写手按拍表与前文已写正文为准）：\n' + (beatFacts.length ? JSON.stringify(beatFacts, null, 1) : '（拍表无本区间条目）'),
          '读过的前文：\n' + (priorExcerpt ? priorExcerpt : '（这是第 1 节，无前文）'),
          '自动重复读数：' + repeatSummary(repeatReading) + (repeatReading.crossSection.length
            ? '。跨节重复是**必查项**：上面列出的每一句原句，都要在批注里点名（引用原句），要求删掉或换一个不重复的说法；同一动作只写一次。'
            : '。节内复读同样按上面的原句点名处理。'),
          '自动句式读数（无主语短句／非人主语＋动作动词／短句拼接，只作观察）：' + (() => {
            const flagged = (readabilityLint(finalContent, { cast: castLabels(), priorText: text(scope.previousText) }).warnings || [])
              .filter((w) => ['subjectless', 'abstractAgent', 'chopChain'].includes(w.code))
            return flagged.length
              ? flagged.map((w) => w.message).join('；') + '。读着确实碍口的，在批注里引用原句点名改法（补主语／把动作还给人／并句）；读着成立就不必硬改。'
              : '未点名。'
          })(),
          '本节情绪落点（feel）：\n' + (feels.join('\n') || '（无）'),
          '本文专属好看标准（rubric）：\n' + rubricLines,
          '交稿正文（原文如下）：\n' + finalContent,
          '只输出 JSON：{"notes":[{"where":"具体位置（引用原句或段号）","issue":"问题是什么","fix":"怎么改"}]}'
        ].join('\n')
        const reviewRes = await runAgentSession({
          complete: agentModel,
          stageId: stage.id + '.review',
          system: editor.system,
          history: editor.history,
          user: reviewBrief,
          tools: editorTools(),
          maxTokens: 2400,
          thinkingEffort: reviewCfg.effort || 'high',
          temperature: sectionTemperature,
          maxTurns: 4,
          ensureTools: []
        })
        editorReview.turns = reviewRes.turns || 0
        editor.turns += reviewRes.turns || 0
        const reviewToolEvents = reviewRes.trace.filter((t) => t.kind === 'tool_result')
        editor.toolCallCount += reviewToolEvents.length
        editor.traces.push({
          stageId: stage.id + '.review#' + part,
          turns: reviewRes.turns || 0,
          toolNames: [...new Set(reviewToolEvents.map((t) => t.tool))],
          outputPreview: String(reviewRes.content || '').trim().slice(0, 160)
        })
        const notes = reviewRes.ok ? parseReviewNotes(reviewRes.content, reviewCfg.annotations) : []
        editorReview.notes = notes
        if (!reviewRes.ok) editorReview.error = reviewRes.note || '主编读稿未交回'
        if (notes.length) {
          const fixes = notes.map((item, index) => [
            `${index + 1}. 位置：${item.where || '（未指明）'}`,
            `   问题：${item.issue || '（未说明）'}`,
            `   改法：${item.fix || '（自行判断最小改动）'}`
          ].join('\n')).join('\n')
          const fixBrief = [
            `【主编读稿回批 · 第 ${part}/${total} 节（定点修改，只改下面这几处）】`,
            fixes,
            '只按批注改这几处，其余原样保留；不动事实（金额、谁垫谁欠、凭证、时序、结局）、不加情节、不换人称、不改对白信息；不新增与本节前面或前文重复的动作/句子；某条若无法不改事实地落实，就保留原样——批注与拍表事实或上一节已写正文冲突时，保留原样。',
            `只交改后的整节正文（第一行只写小节号「${part}、」），不要解释改了什么。改完可看一眼 check_draft 读数（只作参考）。`
          ].join('\n')
          const fixRes = await runAgentSession({
            complete: agentModel,
            stageId: stage.id + '.fix',
            system: session.system,
            history,
            user: fixBrief,
            tools: toolsFor(),
            maxTokens: S5_SECTION_TOKENS,
            thinkingEffort: reviewCfg.effort || 'high',
            temperature: sectionTemperature,
            maxTurns: 8,
            ensureTools: []
          })
          editorReview.fixTurns = fixRes.turns || 0
          reviewFixToolEvents = fixRes.trace.filter((t) => t.kind === 'tool_result')
          const fixedText = String(fixRes.content || '').trim()
          if (fixRes.ok && fixedText) {
            finalContent = fixedText
            editorReview.applied = true
            reviewNow = makeReview(finalContent)
          } else {
            editorReview.error = fixRes.note || '定点修改未交稿'
            pushEvent(record, 'warn', stage.id + ' 第 ' + part + '/' + total + ' 节主编回批定点修改未交稿，保留原稿：' + editorReview.error.slice(0, 80))
          }
        }
      }
      const allToolEvents = [...draftToolEvents, ...reviseToolEvents, ...reviewFixToolEvents]
      const sectionTurns = draftRes.turns + reviseInfo.turns + editorReview.turns + editorReview.fixTurns
      session.sections.push({
        part,
        total,
        from: range.from,
        to: range.to,
        delegation,
        turns: sectionTurns,
        toolCalls: allToolEvents.map((t) => ({ name: t.tool, argsPreview: t.argsPreview, resultPreview: t.resultPreview })),
        checks: allToolEvents.filter((t) => t.tool === 'check_draft').length,
        revisedAfterCheck: reviseCfg
          ? (reviseInfo.revised || (editorReview.enabled && editorReview.applied))
          : (checkedDrafts.length > 0
            && checkedDrafts.some((draft) => draft.replace(/\s/gu, '') !== finalContent.replace(/\s/gu, ''))),
        usedTools: [...new Set([...(draftRes.usedTools || []), ...allToolEvents.map((t) => t.tool)])],
        stats: paragraphStats(finalContent),
        draftStats: paragraphStats(draftContent),
        draftChars: draftContent.length,
        finalChars: finalContent.length,
        // OS-326：本节实际用的动态温度（透明件「本节温度」与 record.transparency 可核对）。
        temperature: sectionTemperature,
        lint: readabilityLint(finalContent, { cast: castLabels(), priorText: text(scope.previousText) }),
        repeat: repetitionProbe(finalContent, text(scope.previousText)),
        review: {
          lint: draftReview.lint,
          texture: compactTexture(draftReview.texture),
          repeat: draftReview.repeat,
          rubric: draftReview.rubric
        },
        revise: reviseInfo,
        editorReview
      })
      session.totalTurns += sectionTurns
      session.totalToolCalls += allToolEvents.length
      return finalContent
    }

    // 非角色定义的旧口径（自定义定义不含主编/写手角色时仍走这里）。
    let ctx
    {
      const wbCtxBrief = await worldbookBriefForStage(stage.id)
      ctx = [
        '【作者输入】想法：' + String(record.input.idea || ''),
        '人物名：' + (record.input.characters || []).join('、'),
        '梗：' + (record.input.tropes || []).join('、'),
        ...literaryLines(literary),
        // OS-326：作者参数面板（人称定死＋四个指数）——无角色定义/非 agent 路径也照此读。
        renderWorkflowParamsBrief(params),
        // OS-327：选题段先摆开再选（摆开几条由发散指数决定）。
        ...(stage.id === 'S0.5' ? [renderExploreBrief(params)] : []),
        '',
        // OS-325：立意（S0.5.intent）全程可见——它决定人物、拍表与写法，不能只在紧挨着的一两段里出现。
        ...((() => {
          const o = stageOutputOf('S0.5')
          const v = o?.intent || o?.topic?.intent
          return v && typeof v === 'object' ? ['【立意（S0.5 定的，后面各段照它筛素材）】', JSON.stringify(v, null, 1), ''] : []
        })()),
        ...(wbCtxBrief ? [wbCtxBrief, ''] : []),
        '【前序产物】',
        JSON.stringify(record.stages.map((s) => ({ id: s.id, output: s.output })).slice(-3), null, 1).slice(0, 4000),
        hint ? '\n【上一轮的问题，这次修掉】' + hint : '',
        extra
      ].join('\n')
    }
    const maxTokens = stage.split ? SPLIT_STAGE_TOKENS : 8000
    const raw = await llm([stage.prompt, ctx].join('\n\n'), stage.id, maxTokens, {
      ...(text(stage.thinkingEffort).trim() ? { thinkingEffort: text(stage.thinkingEffort).trim() } : {}),
      // OS-326：阶段温度由定义基准＋四个指数换算；不再直接读裸 temperature 字段。
      temperature: resolveStageTemperature(stage, params),
      ...(text(stage.role).trim() ? { role: text(stage.role).trim() } : {})
    })
    usedTokens += Math.ceil(String(raw || '').length / 2)
    return raw
  }

  /** 第 ② 层：写前取契约（素材清单＋文风限值）。取不到就如实记一句，不假装有。
   *  OS-305：`stage.contract === true` 走默认 mode（reference＝素材可改写）；
   *  `{ mode:'lock' }` 才是旧的纯滤镜口径。接口默认与 buildRenderContract 同源。 */
  const contractModeOf = (stage) => {
    if (stage.contract && typeof stage.contract === 'object' && text(stage.contract.mode).trim()) return text(stage.contract.mode).trim()
    return 'reference'
  }
  const buildContract = async (mode) => {
    const beats = findBeats(record)
    if (!beats.length) return { contract: null, note: '没有拍表可用：本次不施加 render 契约（无素材）' }
    const resolved = await resolveCapability(root, 'prose.render', { min: 1 })
    if (!resolved || !resolved.ok) return { contract: null, note: 'prose.render 不可用：本次不施加契约' }
    const styleId = text(record.input.style).trim()
    // OS-306：作者的文学需求随契约提示词带给写手（素材/文风之外的第三块；比例是意图不是阈值）。
    const lit = literary ? { literary } : {}
    if (!styleId) return { contract: resolved.capability.buildRenderContract({ beats, mode, ...lit }), note: '' }
    const textResolved = await resolveCapability(root, 'text.analyze', { min: 1 })
    const limits = textResolved && textResolved.ok && typeof textResolved.capability.styleLimits === 'function'
      ? textResolved.capability.styleLimits(styleId)
      : null
    if (!limits || !limits.ok) {
      return { contract: resolved.capability.buildRenderContract({ beats, mode, ...lit }), note: '文风限值取不到（' + styleId + '）：只施加素材契约（无文风限值）' }
    }
    // OS-320e：数值阈值不进 workflow 写手侧——只把文风 id/label 带进渲染契约，
    // 不传 limits。checkRender 的 style 行随之恒为空数组；content.readings/suspicion 保留。
    return {
      contract: resolved.capability.buildRenderContract({ beats, style: { id: styleId, label: limits.label }, mode, ...lit }),
      note: ''
    }
  }

  /** 写后复核：内容兑现率＋文风逐条。代理判定的性质由 checkRender 自己带回来。 */
  const checkBody = async (contract, body) => {
    if (!contract) return null
    const resolved = await resolveCapability(root, 'prose.render', { min: 1 })
    if (!resolved || !resolved.ok) return null
    const textResolved = await resolveCapability(root, 'text.analyze', { min: 1 })
    const measure = textResolved && textResolved.ok && typeof textResolved.capability.measure === 'function'
      ? textResolved.capability.measure
      : null
    return resolved.capability.checkRender({ text: body, contract, measure })
  }

  const runPromptStage = async (stage, hint) => {
    const extra = []
    // OS-303：分节区间按**真实拍表**算（S4 已跑完，rawOutputs 里有；续跑退到 record）。
    const beatsCount = (Array.isArray(rawOutputs.S4?.beats) && rawOutputs.S4.beats.length)
      ? rawOutputs.S4.beats.length
      : (findBeats(record).length || 12)
    let contract = null
    if (stage.contract) {
      const built = await buildContract(contractModeOf(stage))
      contract = built.contract
      activeContract = contract
      if (built.note) pushEvent(record, 'warn', stage.id + '：' + built.note)
      // OS-308：契约只作写后读数；写手提示词只由主编单拼装，不再塞契约提示词（避免前后打架）。
      if (contract?.prompt && stage.role !== 'writer') extra.push(contract.prompt)
    }
    const extraText = extra.length ? '\n\n' + extra.join('\n\n') : ''
    if (stage.role === 'writer' && Array.isArray(stage.inject) && stage.inject.length) {
      pushEvent(record, 'warn', stage.id + '：写手段的 inject 被忽略（写手单由主编单统一拼装）')
    }

    if (stage.sections) {
      const chunks = []
      for (let part = 1; part <= stage.sections; part += 1) {
        let written = false
        // 单节也可能撞上 provider 的短任务上限（120s）：同一节再要一次，
        // 两次都拿不到就跳过这一节——预算硬停，其它节照常写。
        for (let attempt = 1; attempt <= 2 && !written; attempt += 1) {
          if (isCancelled && isCancelled()) return { cancelled: true }
          const stop = craft.budgetExceeded({ usedTokens, startedAt, now: Date.now(), thresholds: t })
          if (stop) return { stopped: stop }
          try {
            const directive = sectionBrief(part, stage.sections, beatsCount)
            const rawPart = await callStage(
              stage,
              hint,
              stage.role === 'writer'
                ? directive
                : directive + extraText + injectionsFor(stage, part, stage.sections, beatsCount),
              {
                part,
                sections: stage.sections,
                previousText: chunks.join('\n\n'),
                beatsCount,
                range: beatRangeOf(part, stage.sections, beatsCount)
              }
            )
            const body = String(rawPart || '').trim()
            if (body) {
              // 模型常自己带上小节号：剥掉再补，保证一节一个标记、不多不少。
              const marker = part + '、'
              const rest = body.startsWith(marker) ? body.slice(marker.length).replace(/^\s+/, '') : body
              // OS-311：真跑发现写手在一节里又自造二级小节号（「2、」节下再出现「5、」「6、」独立成行，
              // 小节数 4/目标 2、form 70）——落盘前剥掉所有独立成行的「数字、」编号（含同行前缀），
              // 一节只保留统一的「k、」；「3、5万」这类数字顿号不是编号，不误伤。
              const cleaned = rest
                .split(/\r?\n/u)
                .map((line) => {
                  if (/^\s*\d+、\s*$/u.test(line)) return ''
                  return line.replace(/^\s*\d+、(?![0-9０-９])/u, '')
                })
                .join('\n')
                .replace(/\n{3,}/gu, '\n\n')
                .trim()
              chunks.push(marker + '\n\n' + cleaned)
              written = true
            }
          } catch (error) {
            // OS-310：AbortError 的 DOMException 数字码是 20，直接打印只会看到「失败：20」，说清是模型调用超时/被中止。
            const reason = (error && error.name === 'AbortError') || error?.code === 20
              ? '模型调用超时/被中止（AbortError）'
              : String(error && (error.code || error.message) || error)
            pushEvent(record, 'warn', stage.id + ' 第 ' + part + '/' + stage.sections + ' 节第 ' + attempt + ' 次失败：' + reason.slice(0, 80))
          }
        }
        if (!written) pushEvent(record, 'warn', stage.id + ' 第 ' + part + '/' + stage.sections + ' 节跳过（两次都超时/空）')
      }
      const outputs = { text: chunks.join('\n\n') }
      outputs.metrics = craft.textMetrics(outputs.text)
      if (contract) outputs.check = await checkBody(contract, outputs.text)
      if (editor && stage.role === 'writer') {
        // 写手是主编派出的 subagent：交稿回到主编上下文，后续段（如 S6 归档）直接用，不再重灌正文。
        editor.history.push({ role: 'user', content: '【写手子 agent 交稿 · ' + stage.id + '】\n' + outputs.text })
      }
      return { outputs }
    }

    // OS-315：主编单分 4 发时，每发只见自己那几拍（拍 1–3 / 4–6 / …）。真跑两例暴露了分发的盲区：
    // 拍 2「鱼肉夹进碗里」与拍 5 note「鱼腹还空着」矛盾；拍 3 context「程家替她垫了三万」与
    // 拍 5 note「住院费是你垫的」主语打架；拍 5「明天我退号」与拍 6「号我退掉了」时序相反；
    // 拍 1 埋的「门内一侧靠窗坐着一个背影」后无拍回收；note 里冒出 S3 人物表外的「二姨／大舅」。
    // 合并后做一次「全篇一致性校对」：只修拍与拍之间的矛盾，不改文风；失败/解析不了保留原样。
    const editorConsistencyPass = async (editorStage, rhythmObj) => {
      const cast = castLabels()
      // OS-330：全量拍单 21,000 字会把思考模型的额度全吃掉（finish_reason=length / 只有 reasoning_content）。
      // 校对只查矛盾，不重写稿子——只送会打架的字段并截短，压到 ~8,000 字；缺的上下文留给原主编单，不假装查过。
      const clip = (value, limit) => {
        const one = text(value).replace(/\s+/gu, ' ').trim()
        return one.length <= limit ? one : one.slice(0, limit) + '…（节选）'
      }
      // OS-341：note 平均 250+ 字，原来 clip 220 会让 8/12 拍 note 被截；带「…（节选）」的字段不许回写 fix。
      const CLIP_LIMITS = { note: 500, context: 300, stage: 220, inner: 220, anchor: 220, appearance: 220, bridge: 220, shot: 160, reveal: 200, cut: 160 }
      const clippedFields = new Set()
      const clipField = (i, field, value, limit) => {
        const one = text(value).replace(/\s+/gu, ' ').trim()
        if (one.length > limit) clippedFields.add(i + ':' + field)
        return one.length <= limit ? one : one.slice(0, limit) + '…（节选）'
      }
      const compact = {
        exit: clip(rhythmObj.plan?.exit, 300),
        setting: clip(s05Pack().topic?.setting, 400),
        beats: (rhythmObj.beats || []).map((beat) => ({
          i: beat.i,
          note: clipField(beat.i, 'note', beat.note, CLIP_LIMITS.note),
          context: clipField(beat.i, 'context', beat.context, CLIP_LIMITS.context),
          ...(text(beat.stage).trim() ? { stage: clipField(beat.i, 'stage', beat.stage, CLIP_LIMITS.stage) } : {}),
          ...(text(beat.inner).trim() ? { inner: clipField(beat.i, 'inner', beat.inner, CLIP_LIMITS.inner) } : {}),
          ...(text(beat.anchor).trim() ? { anchor: clipField(beat.i, 'anchor', beat.anchor, CLIP_LIMITS.anchor) } : {}),
          ...(text(beat.appearance).trim() ? { appearance: clipField(beat.i, 'appearance', beat.appearance, CLIP_LIMITS.appearance) } : {}),
          ...(text(beat.bridge).trim() ? { bridge: clipField(beat.i, 'bridge', beat.bridge, CLIP_LIMITS.bridge) } : {}),
          ...(beat.shot && typeof beat.shot === 'object' ? { shot: clipField(beat.i, 'shot', JSON.stringify(beat.shot), CLIP_LIMITS.shot) } : {}),
          ...(beat.reveal && typeof beat.reveal === 'object' ? { reveal: clipField(beat.i, 'reveal', JSON.stringify(beat.reveal), CLIP_LIMITS.reveal) } : {}),
          ...(beat.cut && typeof beat.cut === 'object' ? { cut: clipField(beat.i, 'cut', JSON.stringify(beat.cut), CLIP_LIMITS.cut) } : {})
        }))
      }
      const user = [
        `【主编单 · 全篇一致性校对】下面这份完整主编单由 ${editorStage.split} 发排出的 ${compact.beats.length} 拍合并而成。分开发排时每发只看见自己那几拍，拍与拍之间容易留下事实矛盾。逐拍核对，只修矛盾，不重写文风、不改既定情节：`,
        JSON.stringify(compact, null, 1),
        '只查七类矛盾（只送了会打架的字段，没送的就是没查，别猜）：',
        '字段末尾的「…（节选）」是我裁短了给你看的，不是原文截断，别当成矛盾。',
        '① 账目口径：谁垫付／谁欠／还给谁／多少／凭证前后同一个说法；',
        '② 物证与动作状态：前拍已完成的事后拍不许当没发生，物证位置接得上；',
        '③ 时序：今天办与明天办不许前后颠倒；',
        '④ 人物：不许冒出 S3 人物表之外的具名人物，群像写「有人」。人物表：' + (cast.length ? cast.join('、') : '（素材未给）') + '。',
        '⑤ 钩子：抛出的悬念人物或物件要在后一拍交代或回收；',
        '⑥ 谋篇单与逐拍：plan.exit 声明退场的物象后面不许再点名，最后停在哪要兑现；',
        '⑦ 背景锚与亮相：地点/年头/世道前后同一说法（anchor 与 setting 不打架），appearance 只给一次，bridge 给过的小动作后面别当没发生。',
        '⑧ note 写法（OS-339／OS-341）：note 是给写手的意图与写法方向，不是稿子；若某拍 note 写了一串可以直接搬进正文的完整成句（尤其「从……写起」「切入」后把开头整句交出来），**必须把含成句的那段整段改写成意图条目**（这一拍发生什么／要什么效果／注意力落在哪／镜头语气怎么走），保留原塑造意义与事件；**改写结果不得保留原成句的连续 8 字以上片段**，不要只删几个字。',
        '⑨ 景别与揭示链（OS-347）：冲击之后（剑碎、动手、真相落地那一拍）后面必须依次出现群众反应、权力层反应、对手反应，主角收束在最后——缺哪一层就把 shot 改到有反应的那一拍；同一读者问题的 answer 顺序不许倒（先给的答案不许在后一拍又推翻）；cut 标记为插叙/空间切换的那一拍必须有 anchor（时间或空间锚点）与 back（回到现场的标记），没有就补上。',
        '不得改 intent 与 plan：fixes 只允许 treatment/feel/purpose/note/context/stage/inner/anchor/appearance/bridge/shot/reveal/cut 字段；五样可选手法前后也不许打架（前拍给过的群众反应、衣着或铺垫，后拍别当没发生）。',
        '**to 必须是改好的完整字段文本**——不许写「只改一处（其余原文不动）」「把 X 改为 Y」「建议……」这类修改说明；只改一个词也要把整句改好后写进 to。',
        '只输出 JSON：{"fixes":[{"i":拍号,"field":"treatment|feel|purpose|note|context|stage|inner|anchor|appearance|bridge|shot|reveal|cut","why":"矛盾在哪","to":"改后的完整文本"}],"summary":"一句话"}；没有矛盾就输出 {"fixes":[],"summary":"无矛盾"}。不要重抄整份主编单。'
      ].join('\n')
      // OS-330 真跑：原校对带整条会话历史＋全量拍单（21,000 字），思考模型把 8,000/16,000 额度全烧在 reasoning 上。
      // 改成一次性会话：只带会打架的字段、不给工具，并点名快模型（OPENSTORY_CHECK_MODEL，如 deepseek-chat 非思考档）。
      // 没配快模型时退回配置模型，仍按原样 warn 保留主编单——不把半截 JSON 当校对结果。
      const checkModelName = text(checkModel).trim() || text(process.env.OPENSTORY_CHECK_MODEL).trim()
      try {
        let res = null
        let parsed = null
        // OS-341：快模型偶发空内容/非 JSON（OS-336 就丢过一次校对）→ 重试一次，不静默跳过。
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          res = await runAgentSession({
            complete: agentModel,
            stageId: editorStage.id + '.check',
            system: editor.system,
            history: [],
            user,
            tools: [],
            maxTokens: 8000,
            thinkingEffort: 'low',
            ...(checkModelName ? { model: checkModelName } : {}),
            // OS-326：主编后缀调用也走「定义基准＋指数偏移」。
            temperature: resolveStageTemperature(editorStage, params),
            maxTurns: 4,
            ensureTools: []
          })
          const toolEvents = res.trace.filter((t) => t.kind === 'tool_result')
          editor.turns += res.turns || 0
          editor.toolCallCount += toolEvents.length
          editor.traces.push({
            stageId: editorStage.id + '.check',
            turns: res.turns || 0,
            toolNames: [...new Set(toolEvents.map((t) => t.tool))],
            outputPreview: String(res.content || '').replace(/\s+/gu, ' ').trim().slice(0, 160)
          })
          parsed = res.ok ? parseJsonLoose(res.content) : null
          if (parsed && Array.isArray(parsed.fixes)) break
          if (attempt === 1) pushEvent(record, 'warn', editorStage.id + ' 一致性校对首次未成（' + String(res.note || '非 JSON').slice(0, 60) + '），重试一次')
        }
        if (!res || !res.ok) return { checked: false, applied: [], error: (res && res.note) || '一致性校对未交回' }
        if (!parsed || !Array.isArray(parsed.fixes)) return { checked: false, applied: [], error: '一致性校对未交回可解析的 JSON' }
        const fixes = parsed.fixes
        const applied = []
        for (const fix of fixes) {
          const i = Number(fix?.i)
          const field = ['treatment', 'feel', 'purpose', 'note', 'context', 'stage', 'inner', 'anchor', 'appearance', 'bridge'].includes(fix?.field) ? fix.field : ''
          const to = text(fix?.to).trim()
          if (!Number.isFinite(i) || !field || !to) continue
          // OS-339：校对模型有时把「只改一处（其余原文不动）：把 X 改为 Y」当 to 交回来，直接写进 plan 字段会污染写手指令——一律拒收。
          if (/只改|其余原文不动|原文不动|改为[「"『]|改成[「"『]|替换为/u.test(to)) {
            pushEvent(record, 'warn', editorStage.id + ' 一致性校对退回一条修改说明式 fix（拍' + i + '·' + field + '）')
            continue
          }
          if (clippedFields.has(i + ':' + field)) {
            pushEvent(record, 'warn', editorStage.id + ' 一致性校对跳过一条基于节选文本的 fix（拍' + i + '·' + field + '）')
            continue
          }
          const target = (rhythmObj.beats || []).find((beat) => Number(beat?.i) === i)
          if (!target) continue
          // shot/reveal/cut 是对象字段：fix 的 to 必须是 JSON 对象文本，解析不了就退回（不写半截）。
          if (['shot', 'reveal', 'cut'].includes(field)) {
            let parsedField = null
            try { parsedField = JSON.parse(to) } catch { parsedField = null }
            if (!parsedField || typeof parsedField !== 'object' || Array.isArray(parsedField)) {
              pushEvent(record, 'warn', editorStage.id + ' 一致性校对的 ' + field + ' 不是 JSON 对象，跳过（拍' + i + '）')
              continue
            }
            if (applied.some((row) => row.i === i && row.field === field)) continue
            applied.push({ i, field, from: JSON.stringify(target[field] ?? {}).slice(0, 80), to: to.slice(0, 80), why: text(fix?.why).slice(0, 80) })
            target[field] = parsedField
            continue
          }
          if (text(target[field]).trim() === to) continue
          if (applied.some((row) => row.i === i && row.field === field)) continue
          applied.push({ i, field, from: text(target[field]).slice(0, 80), to: to.slice(0, 80), why: text(fix?.why).slice(0, 80) })
          target[field] = to
        }
        if (applied.length) {
          pushEvent(record, 'stage', editorStage.id + ' 全篇一致性校对：改 ' + applied.length + ' 处（' + applied.map((row) => '拍' + row.i + '·' + row.field).join('、') + '）')
        }
        return { checked: true, applied, summary: text(parsed?.summary).slice(0, 160) }
      } catch (error) {
        // 一次性会话不写主编历史，失败也不留半截对话给后续回批。
        const reason = String(error && (error.message || error)).slice(0, 120)
        pushEvent(record, 'warn', editorStage.id + ' 全篇一致性校对失败（保留原主编单）：' + reason.slice(0, 80))
        return { checked: false, applied: [], error: reason }
      }
    }

    if (stage.split) {
      const merged = []
      const meta = {}
      // OS-316：谋篇单 plan 与拍一样分区间产出——shape/exit 每发都带（取非空），plan.beats 合并去重按拍号排序。
      const planRows = []
      // OS-321：编排层 plan.parts（拍怎么装成节）与 plan.beats 同样按发合并、去重排序。
      const planParts = []
      let planShape = ''
      let planExit = ''
      // OS-317：谋意 intent 只在第 1 发产出（why 一次写完整，后三发沿用不改）；合并取首发，缺省不报错。
      let intent = null
      // OS-329：人格是权重不是打卡——不再强制第 1 发调人格工具；只在真用上时记 personaNote（一两句）。
      let personaNote = ''
      // OS-318：主编单的 knowledge 字段（查到的出处与要点）各发都可带，合并去重（同库同篇 points 合）。
      const knowledgeRows = []
      for (let part = 1; part <= stage.split; part += 1) {
        if (isCancelled && isCancelled()) return { cancelled: true }
        const rangeNote = stage.role === 'editor'
          ? '\n每发都必须带同一份全篇 intent/arc/voice/plan.shape/plan.exit；intent 只在第 1 发整段写出（why 一次写完整），后三发沿用不改；plan.beats 与 beats 只给本区间。分开发排时须沿用上一发已经定下的账目主语与物证状态，后拍不许推翻前拍已写的结果；先过 plan 的艺术自审再落 beats。'
          : ''
        const rawPart = await callStage(
          stage,
          hint,
          beatRangeBrief(part, stage.split, beatsCount) + rangeNote + extraText + injectionsFor(stage, part, stage.split, beatsCount),
          {
            part, sections: stage.split, beatsCount, range: beatRangeOf(part, stage.split, beatsCount),
            // OS-329：人格工具不再强制（ensureTools 留空），行为照旧。
            ensureTools: []
          }
        )
        const parsed = parseJsonLoose(rawPart)
        if (!parsed || !Array.isArray(parsed.beats) || !parsed.beats.length) {
          return { empty: true, note: '排拍第 ' + part + '/' + stage.split + ' 节没有可解析 JSON' }
        }
        for (const beat of parsed.beats) merged.push(beat)
        for (const [key, value] of Object.entries(parsed)) {
          if (key === 'beats' || value === undefined || value === null) continue
          if (key === 'intent') {
            // 只在第 1 发取；后发的 intent 一律忽略（沿用第 1 发）。
            if (part === 1 && typeof value === 'object' && !Array.isArray(value)) {
              const why = text(value.why).trim()
              const thesis = text(value.thesis).trim()
              const cuts = (Array.isArray(value.cuts) ? value.cuts : []).map((item) => text(item).trim()).filter(Boolean)
              if (why || thesis || cuts.length) intent = { why, thesis, cuts }
            }
            continue
          }
          if (key === 'personaNote') {
            // OS-329：只在真用上人格工具时记一两句；缺包或没调就留空，不写假分析。
            if (part === 1 && persona.available) {
              const note = text(value).trim()
              if (note) personaNote = note
            }
            continue
          }
          if (key === 'plan' && typeof value === 'object' && !Array.isArray(value)) {
            if (text(value.shape).trim()) planShape = text(value.shape).trim()
            if (text(value.exit).trim()) planExit = text(value.exit).trim()
            for (const row of Array.isArray(value.beats) ? value.beats : []) {
              if (row && Number.isFinite(Number(row.i))) planRows.push(row)
            }
            for (const part of Array.isArray(value.parts) ? value.parts : []) {
              if (part && typeof part === 'object' && Number.isFinite(Number(part.from))) planParts.push(part)
            }
            continue
          }
          if (key === 'knowledge') {
            knowledgeRows.push(value)
            continue
          }
          if (String(value).trim() !== '') meta[key] = value
        }
      }
      // OS-325：立意前移——S0.5 已产出 intent 时沿用，拍表之后才谋意的旧定义保持原行为。
      const s05 = stageOutputOf('S0.5')
      const earlyIntent = s05?.intent || s05?.topic?.intent
      if (earlyIntent && typeof earlyIntent === 'object' && !Array.isArray(earlyIntent)) {
        const why = text(earlyIntent.why).trim()
        const thesis = text(earlyIntent.thesis).trim()
        const cuts = (Array.isArray(earlyIntent.cuts) ? earlyIntent.cuts : []).map((item) => text(item).trim()).filter(Boolean)
        if (why || thesis || cuts.length) meta.intent = { why, thesis, cuts }
      } else if (intent) meta.intent = intent
      if (personaNote) meta.personaNote = personaNote
      if (stage.id === 'S4') return { outputs: { beats: merged, innovation: meta.innovation || '' } }
      if (stage.id === 'S4.8' || stage.role === 'editor') {
        if (planShape || planExit || planRows.length) {
          const seenPlan = new Set()
          const planBeats = planRows
            .filter((row) => {
              const i = Number(row.i)
              if (seenPlan.has(i)) return false
              seenPlan.add(i)
              return true
            })
            .sort((a, b) => Number(a.i) - Number(b.i))
          const seenPart = new Set()
          const planPartsOut = planParts
            .filter((part) => {
              const key = Number(part.from) + '-' + Number(part.to)
              if (seenPart.has(key)) return false
              seenPart.add(key)
              return true
            })
            .sort((a, b) => Number(a.from) - Number(b.from))
          meta.plan = { shape: planShape, exit: planExit, beats: planBeats, parts: planPartsOut }
        }
        const knowledgeNotes = mergeKnowledgeNotes(knowledgeRows)
        if (knowledgeNotes.length) meta.knowledge = knowledgeNotes
        // OS-327／OS-320c：选题产出（S0.5）随主编单下发——写手每节 read_context(scope="order") 都读得到 topic；
        // 修：shapeOutputs 把 S0.5 解析结果包在 { topic: parsed } 里，这里要再拆一层，否则透明件的题名/切口全是「—」。
        const topicOut = s05Pack().topic
        if (topicOut && typeof topicOut === 'object' && Object.keys(topicOut).length && !meta.topic) meta.topic = topicOut
        const rhythmOut = { ...meta, beats: merged }
        if (stage.role === 'editor' && editor && typeof agentComplete === 'function' && merged.length) {
          const consistency = await editorConsistencyPass(stage, rhythmOut)
          if (consistency) rhythmOut.consistency = consistency
        }
        return { outputs: { rhythm: rhythmOut } }
      }
      return { outputs: shapeOutputs(stage.id, { ...meta, beats: merged }) }
    }

    const raw = await callStage(stage, hint, extraText + injectionsFor(stage, 1, 1, beatsCount), {
      part: 1, sections: 1, beatsCount, previousText: ''
    })
    const parsed = parseJsonLoose(raw)
    if (!parsed) return { empty: true, note: '模型没有返回可解析的 JSON' }
    return { outputs: shapeOutputs(stage.id, parsed) }
  }

  const runStepStage = async (stage) => {
    const ctx = {
      root,
      bookId,
      input: record.input,
      outputs: stageContext(),
      llm,
      parseJson: parseJsonLoose,
      writers: {
        writeChapter: async (body, meta) => (writers.writeChapter ? writers.writeChapter(body, meta) : null),
        writeFactEntries: async (entries, into) => (writers.writeFactEntries ? writers.writeFactEntries(entries, into) : null)
      }
    }
    const result = await runSteps(stage, ctx)
    if (result.failed.length) {
      pushEvent(record, 'warn', stage.id + ' 步骤未全成：' + result.failed.map((f) => `${f.use}（${f.error}）`).join('；').slice(0, 300))
      if (stage.optional !== true && result.failed.some((f) => f.required)) {
        return { empty: true, note: '必需步骤失败：' + result.failed.map((f) => f.use).join('、') }
      }
    }
    return { outputs: result.outputs }
  }

  /** 闸段：不问模型，跑 craft 的确定性规则（v4 的「闸可复跑」）。 */
  const runGateStage = async (stage) => {
    const gate = stage.gate
    const cast = []
    for (const row of [...(record.stages || []), { id: 'S3', output: rawOutputs.S3 }]) {
      if (row?.id !== 'S3') continue
      for (const person of row.output?.cast || []) if (person?.name) cast.push(String(person.name))
    }

    const missing = (member) => ({ skipped: true, outputs: {}, note: `闸 ${gate} 的能力不可用（craft 句柄缺 ${member}）——不假装跑过` })
    const beats = (Array.isArray(rawOutputs.S4?.beats) && rawOutputs.S4.beats.length) ? rawOutputs.S4.beats : findBeats(record)
    // 正文只能从本次运行内存里取：record 里的 textPreview 只有 200 字，拿去判可读性是骗人。
    const bodyText = async () => String((rawOutputs.S5?.text || (writers.readChapter ? await writers.readChapter() : '')) ?? '').trim()
    const stageOutput = (id, key) => rawOutputs[id]?.[key] || record.stages?.find((s) => s.id === id)?.output?.[key]

    if (gate === 'readability') {
      if (typeof craft.readabilityCheck !== 'function') return missing('readabilityCheck')
      const text = await bodyText()
      if (!text) return { skipped: true, outputs: {}, note: 'S5 正文不在本次运行里（续跑）：可读性闸未跑' }
      return { outputs: { readability: craft.readabilityCheck(text, { cast }) } }
    }

    if (gate === 'firstMention') {
      if (typeof craft.firstMentionReport !== 'function') return missing('firstMentionReport')
      if (!beats.length) return { skipped: true, outputs: {}, note: '没有拍表：首现闸未跑' }
      const addressMap = stageOutput('S3.5', 'addressMap') || {}
      return { outputs: { firstMention: craft.firstMentionReport({ beats, addressMap, cast }) } }
    }

    // OS-303 三道内容闸：管「情节有没有兑现」。产物键与 craft.GATE_REPORT_KEYS 必须一致。
    if (gate === 'flashbackPaired') {
      if (typeof craft.flashbackPairs !== 'function') return missing('flashbackPairs')
      if (!beats.length) return { skipped: true, outputs: {}, note: '没有拍表：插叙配对闸未跑' }
      return { outputs: { flashback: craft.flashbackPairs({ beats }) } }
    }

    if (gate === 'planLanded') {
      if (typeof craft.planLanding !== 'function') return missing('planLanding')
      const text = await bodyText()
      if (!text) return { skipped: true, outputs: {}, note: 'S5 正文不在本次运行里（续跑）：计划兑现闸未跑' }
      // 没有计划表**不跳过**：那是真红（编剧没交代主角在筹划），不是「闸没跑」。
      const planSteps = stageOutput('S3.5', 'planSteps') || []
      return { outputs: { plan: craft.planLanding(planSteps, text) } }
    }

    if (gate === 'payoffLanded') {
      if (typeof craft.payoffLanded !== 'function') return missing('payoffLanded')
      if (!beats.length) return { skipped: true, outputs: {}, note: '没有拍表：爽点兑现闸未跑' }
      const brief = stageOutput('S0', 'brief') || {}
      return { outputs: { payoff: craft.payoffLanded({ beats, brief }) } }
    }

    return { skipped: true, outputs: {}, note: `闸 ${gate} 没有实现——不假装跑过` }
  }

  const runOneStage = async (stage) => {
    let best = null
    for (let attempt = 1; attempt <= t.maxAttempts; attempt += 1) {
      if (isCancelled && isCancelled()) return { cancelled: true }
      const stop = craft.budgetExceeded({ usedTokens, startedAt, now: Date.now(), thresholds: t })
      if (stop) return { stopped: stop }
      // 上一次只是解析失败/空产物时，带上原因让本次重试有据可依；不因任何读数打回已产出的段。
      const hint = best && best.note ? best.note : ''
      // 三形态分派：闸段不问模型（跑确定性规则），步骤段按能力组合跑，提示词段问模型。
      const produced = isGateStage(stage)
        ? await runGateStage(stage)
        : isStepStage(stage) ? await runStepStage(stage) : await runPromptStage(stage, hint)
      if (produced.cancelled) return { cancelled: true }
      if (produced.stopped) return { stopped: produced.stopped }
      // 闸跑不起来（续跑时正文不在本次运行里／能力不可用）＝闸未跑，不是段失败，也不重试。
      if (produced.skipped) return { skipped: true, note: produced.note }
      if (produced.empty) {
        if (attempt >= t.maxAttempts) return { empty: true, note: produced.note }
        best = { note: produced.note || '模型没有返回可解析的 JSON', outputs: {} }
        continue
      }
      const outputs = produced.outputs || {}
      // 没有产物就没有下游可接：解析失败/空对象当硬失败，用尽尝试后记 failed。
      const hasProduct = (outputs.text !== undefined && outputs.text !== null && String(outputs.text).trim() !== '')
        || Object.keys(outputs).length > 0
      if (!hasProduct) {
        if (attempt >= t.maxAttempts) return { empty: true, note: '没有产出' }
        best = { note: '没有产出', outputs: {} }
        continue
      }
      best = { outputs }
      // 闸是纯函数：同一份输入跑两遍读数一样，重试只会白耗一轮预算（OS-303）。
      if (isGateStage(stage)) break
      // OS-320b：产出非空即 passed；任何分数/读数都不触发重写。
      break
    }
    return best
  }

  for (let round = 1; round <= t.maxRounds; round += 1) {
    for (const stage of def.stages) {
      const stageId = stage.id
      const done = (record.stages || []).find((s) => s.id === stageId)
      const stale = done ? (done.artifacts || []).some((a) => craft.isStale(a, hashes[a.ref])) : true
      // OS-320b：跳过只看状态与过期——已通过且未过期的段一律跳过；
      // 失败/缺产物/过期段才会重跑（受 maxRounds 兜底）。旧 record 里的 score 字段一律忽略。
      const passedAndFresh = done && done.status === 'passed' && !stale
      if (passedAndFresh) continue

      // OS-304：暂停段——停下来等人（Stage1 问作者／Stage3 等作者看稿）。
      // 放行条件两条同时成立：进来时就是 paused 状态，且 pauseGate 放行（有 askId 就等那张卡答完）。
      if (isPauseStage(stage)) {
        const prior = record.pause && record.pause.stageId === stageId ? record.pause : null
        const released = wasPaused && Boolean(prior) && (typeof pauseGate === 'function' ? await pauseGate(prior) : true)
        if (!released) {
          record.pause = {
            stageId,
            title: (prior && prior.title) || stage.pause.title || stage.label || stageId,
            note: (prior && prior.note) || stage.pause.note || '',
            askId: (prior && prior.askId) || stage.pause.askId || '',
            at: nowIso()
          }
          record.status = 'paused'
          record.leaseUntil = 0
          pushEvent(record, 'pause', stageId + ' 停在人工环节：' + record.pause.title
            + (record.pause.askId ? '（等提问卡 ' + record.pause.askId + ' 作答）' : ''))
          await writeRecord(root, bookId, record)
          if (onStage) onStage(stageId, { paused: true })
          return { ok: true, record, paused: true }
        }
        record.pause = { ...prior, releasedAt: nowIso() }
        const pauseRow = {
          id: stageId,
          status: 'passed',
          attempt: record.attempt,
          attempts: (done && done.attempts || 0) + 1,
          artifacts: [],
          output: { pause: { released: true, at: record.pause.releasedAt, title: record.pause.title || '' } },
          notes: ['人工环节已放行'],
          at: nowIso()
        }
        record.stages = [...(record.stages || []).filter((s) => s.id !== stageId), pauseRow]
          .sort((a, b) => stageIds.indexOf(a.id) - stageIds.indexOf(b.id))
        pushEvent(record, 'stage', stageId + ' 人工环节已放行' + (record.pause.askId ? '（提问卡 ' + record.pause.askId + ' 已答）' : ''))
        await writeRecord(root, bookId, record)
        if (onStage) onStage(stageId, { status: 'passed', note: '人工环节已放行' })
        continue
      }

      const result = await runOneStage(stage)
      if (result && result.cancelled) { record.status = 'cancelled'; pushEvent(record, 'cancel', '作者取消'); await writeRecord(root, bookId, record); return { ok: true, record } }
      if (result && result.stopped) {
        record.status = 'partial'
        pushEvent(record, 'stop', result.stopped)
        // OS-320d §5.2：预算/死线硬停也把当次已产出的透明交付与遵循度审计落进 record。
        await assembleRunArtifacts()
        // OS-320e：partial 也要写 summary——面板「已交付 passed/total」在硬停时不能缺失。
        record.summary = craft.summarizeRun(record, stageIds)
        await writeRecord(root, bookId, record)
        return { ok: true, record }
      }
      // 闸未跑 ≠ 闸通过，也 ≠ 段失败：记一条 warn 就走，不给假的 pass 读数（OS-299 第三条）。
      if (result && result.skipped) {
        pushEvent(record, 'warn', stageId + ' ' + (result.note || '闸未跑'))
        await writeRecord(root, bookId, record)
        continue
      }
      if (!result || result.empty || !result.outputs) {
        // onError:stop（默认）——上游缺产物就停，不拿空产物骗下游；
        // onError:continue——记 failed 段继续跑，缺失由后续段自己判断（自定义长链常用）。
        const reason = result?.note || '无产出'
        const row = {
          id: stageId,
          status: 'failed',
          attempt: record.attempt,
          attempts: (done && done.attempts || 0) + 1,
          artifacts: [],
          notes: [reason],
          at: nowIso()
        }
        record.stages = [...(record.stages || []).filter((s) => s.id !== stageId), row]
          .sort((a, b) => stageIds.indexOf(a.id) - stageIds.indexOf(b.id))
        pushEvent(record, 'error', stageId + ' 没有可解析产物：' + reason)
        if (def.onError !== 'continue') {
          record.status = 'failed'
          await writeRecord(root, bookId, record)
          return { ok: false, code: 'WORKFLOW_STAGE_EMPTY', record }
        }
        await writeRecord(root, bookId, record)
        if (onStage) onStage(stageId, { status: 'failed', note: reason })
        continue
      }

      const artifacts = []
      if (stageId === 'S5' && writers.writeChapter && result.outputs.text) {
        try {
          const saved = await writers.writeChapter(result.outputs.text, record.input)
          if (saved && saved.ref) artifacts.push({ kind: 'prose', ref: saved.ref, hash: sha256(result.outputs.text), revision: 1 })
        } catch (error) { pushEvent(record, 'error', 'S5 写正文失败：' + String(error && error.message || error)) }
      }
      // 本次运行内存留全量产物：闸段要读 S5 正文全文，而下面 row.output 只留 200 字预览。
      rawOutputs[stageId] = result.outputs
      if (worldbookEnabled && ['S0.5', 'S3', 'S3.5', 'S4.8'].includes(stageId)) await archiveStageToWorldbook(stageId, result.outputs)

      // 闸段只产一个键（firstMention／readability／flashback／plan／payoff）：第一个值就是报告。
      // OS-320b：闸＝遵循度复核——记 review notes，不打分、不降级、不重跑、不拦路。
      // notes 收齐 issues／failures／headline 三类读数，让面板能列出首条摘要。
      const gateReport = isGateStage(stage) ? Object.values(result.outputs || {})[0] : null
      const review = gateReport && typeof gateReport === 'object'
        ? {
          id: stage.gate,
          ok: gateReport.ok === true,
          // issues 与 failures 可能收同一句（如三道内容闸两样都带），按文本去重，
          // 免得面板把一条提示数成两条。
          notes: [...new Set([
            ...(Array.isArray(gateReport.issues) ? gateReport.issues : []),
            ...(Array.isArray(gateReport.failures) ? gateReport.failures : []),
            ...(gateReport.headline ? [String(gateReport.headline)] : [])
          ])]
        }
        : null

      const row = {
        id: stageId,
        status: 'passed',
        attempt: record.attempt,
        attempts: (done && done.attempts || 0) + 1,
        artifacts,
        // OS-300：只留预览＋度量，正文全文不复制进编排态（ADR ⑤）。
        output: slimOutput(result.outputs),
        notes: [],
        ...(review ? { review } : {}),
        at: nowIso()
      }
      record.stages = [...(record.stages || []).filter((s) => s.id !== stageId), row]
        .sort((a, b) => stageIds.indexOf(a.id) - stageIds.indexOf(b.id))
      pushEvent(record, 'stage', stageId + ' 已产出' + (review ? ' · 遵循度复核 ' + review.notes.length + ' 条提示' : ''))
      // OS-308：主编/写手的角色与装配口径留痕（不是文学评分，只证明蓝图被照做）。
      if (stage.role === 'editor') {
        pushEvent(record, 'stage', stageId + ' 主编单：thinking=' + (stage.thinkingEffort || '') + ' · 技能 ' + (stage.skills || []).length + ' 个 · 拍 ' + (result.outputs?.rhythm?.beats?.length || 0))
      } else if (stage.role === 'writer') {
        pushEvent(record, 'stage', stageId + ' 写手完成：单点技能 ' + ((stage.skills || []).join('、') || '无') + ' · 按主编单 ' + (stage.order || '') + ' 书写')
      }
      await writeRecord(root, bookId, record)
      if (onStage) onStage(stageId, { status: 'passed', review })
    }
    const summary = craft.summarizeRun(record, stageIds)
    // 所有段都产出就收工；遵循度读数只进 record.process，不触发重写。
    if (summary.done) break
  }

  // OS-308 返工：流程遵循度审计（主编单完整性 + 写手兑现）＋真 agent 运行轨迹汇总。
  // OS-320d：抽成函数声明（提升）——正常 done 与 partial 硬停都走同一套组装，partial 也落透明包/process。
  async function assembleRunArtifacts() {
    const hasRoles = def.stages.some((stage) => stage.role === 'editor' || stage.role === 'writer')
    if (!hasRoles) return
    const finalS5Row = (record.stages || []).find((row) => row.id === 'S5')
    const finalText = String(rawOutputs.S5?.text || finalS5Row?.output?.textPreview || (writers.readChapter ? await writers.readChapter() : '') || '')
    const rhythm = rawOutputs['S4.8']?.rhythm || (record.stages || []).find((row) => row.id === 'S4.8')?.output?.rhythm || null
    const beats = Array.isArray(rawOutputs.S4?.beats) && rawOutputs.S4.beats.length ? rawOutputs.S4.beats : findBeats(record)
    const body = String(rawOutputs.S5?.text || (writers.readChapter ? await writers.readChapter() : '') || '')
    const planSteps = rawOutputs['S3.5']?.planSteps
      || (record.stages || []).find((row) => row.id === 'S3.5')?.output?.planSteps || []
    const expectedSections = Number(def.stages.find((stage) => stage.id === 'S5')?.sections) || 0
    const check = rawOutputs.S5?.check || finalS5Row?.output?.check || null
    const audit = typeof craft.auditProcess === 'function'
      ? craft.auditProcess({ rhythm, beats, text: body, planSteps, expectedSections, check })
      : { judgment: 'heuristic', ok: true, director: { complete: false, beats: beats.length, orderBeats: 0, orderCoverage: 0, fields: {}, arc: false, voice: false }, writer: {}, findings: [], diagnosis: { owner: 'editor', retryTarget: 'S4.8', fails: 0 } }
    const editorStage = def.stages.find((stage) => stage.role === 'editor') || null
    const writerStage = def.stages.find((stage) => stage.role === 'writer') || null
    // OS-320d §5.3：续跑时 record 上带着上一次的透明交付——按 part/stageId/id 合并「旧+新」，新的覆盖旧的同键。
    const priorT = record.transparency && typeof record.transparency === 'object' ? record.transparency : null
    const writerSections = priorT?.writer?.sections?.length
      ? mergeByKey(priorT.writer.sections, writerSession?.sections || [], (row) => (row && row.part != null ? String(row.part) : null))
      : (writerSession?.sections || [])
    const reportTraces = priorT?.editor?.stageTraces?.length
      ? mergeByKey(priorT.editor.stageTraces, editor?.traces || [], (row) => row && row.stageId)
      : (editor?.traces || [])
    const reportPersonaCalls = mergeCallFacts(priorT?.persona?.calls, personaCalls)
    const reportKnowledgeCalls = mergeCallFacts(priorT?.knowledge?.calls, knowledgeCalls)
    // studyNotes 按 id 去重（跨次是不同对象，不能按引用）；calls 是按引用保序 concat。
    const reportStudyNotes = priorT?.studyNotes?.length
      ? mergeByKey(priorT.studyNotes, studyNotes, (row) => row && row.id != null ? String(row.id) : null)
      : (studyNotes || [])
    // 累计口径：旧账（上一次透明包/审计里的计数）＋本次内存会话的计数；不靠 trace 反推，避免丢失重试轮次。
    const reportEditorTurns = (Number(priorT?.editor?.turns) || 0) + (editor?.turns || 0)
    const reportEditorToolCalls = (Number(priorT?.editor?.toolCalls) || 0) + (editor?.toolCallCount || 0)
    const reportWriterTurns = (Number(priorT?.writer?.totalTurns) || 0) + (writerSession?.totalTurns || 0)
    const reportWriterToolCalls = (Number(priorT?.writer?.totalToolCalls) || 0) + (writerSession?.totalToolCalls || 0)
    const writerToolEvents = writerSections.flatMap((section) => section.toolCalls || [])
    const ctxTools = writerToolEvents.filter((call) => call.name !== 'check_draft').length
    const selfChecks = writerSections.reduce((sum, section) => sum + (Number(section.checks) || 0), 0)
    const revisions = writerSections.filter((section) => section.revisedAfterCheck).length
    // OS-309 AQL 诊断（不阻塞、不触发重写）：决策层 feel/rubric/motifs + 终稿质感读数 + 草稿→改稿增量。
    const revisedInRevise = writerSections.filter((section) => section.revise?.enabled && section.revise?.revised).length
    const reviseRoundsTotal = writerSections.reduce((sum, section) => sum + (Number(section.revise?.completed) || 0), 0)
    const finalTexture = textureProbes(body)
    const orderBeats = Array.isArray(rhythm?.beats) ? rhythm.beats : []
    const rubricList = (Array.isArray(rhythm?.rubric) ? rhythm.rubric : []).map((item) => text(item).trim()).filter(Boolean)
    const rubricCoverage = rubricCheck(body, rubricList)
    const motifList = (Array.isArray(rhythm?.motifs) ? rhythm.motifs : [])
      .map((item) => (item && typeof item === 'object' ? text(item.item).trim() : text(item).trim()))
      .filter(Boolean)
    const bodyClean = body.replace(/\s+/gu, '')
    const motifCoverage = motifList.map((item) => {
      const clean = item.replace(/\s+/gu, '')
      if (!clean) return { item, ratio: 0, landed: false }
      if (bodyClean.includes(clean)) return { item, ratio: 1, landed: true }
      const grams = []
      for (let i = 0; i + 1 < clean.length; i += 1) grams.push(clean.slice(i, i + 2))
      const ratio = grams.length ? +(grams.filter((gram) => bodyClean.includes(gram)).length / grams.length).toFixed(2) : 0
      return { item, ratio, landed: ratio >= 0.25 }
    })
    const draftCharsTotal = writerSections.reduce((sum, section) => sum + (Number(section.draftChars) || 0), 0)
    const finalCharsTotal = writerSections.reduce((sum, section) => sum + (Number(section.finalChars) || 0), 0)
    const reviewSectionsTotal = writerSections.filter((section) => section.editorReview?.enabled).length
    const reviewNotesTotal = writerSections.reduce((sum, section) => sum + (section.editorReview?.notes?.length || 0), 0)
    const reviewFixesTotal = writerSections.filter((section) => section.editorReview?.applied).length
    const reviewTurnsTotal = writerSections.reduce((sum, section) => sum + (Number(section.editorReview?.turns) || 0), 0)
    const reviewFixTurnsTotal = writerSections.reduce((sum, section) => sum + (Number(section.editorReview?.fixTurns) || 0), 0)
    const art = {
      judgment: 'diagnostic',
      note: '艺术质量诊断（OS-309 AQL）：feel/rubric/motifs/质感读数只读不拦、不触发重写；硬闸只留流程遵循度。',
      feelCoverage: audit.director?.fields?.feel ?? 0,
      feels: [...new Set(orderBeats.map((beat) => text(beat?.feel).trim()).filter(Boolean))],
      rubric: { items: rubricList, coverage: rubricCoverage.items },
      motifs: motifCoverage,
      texture: compactTexture(finalTexture),
      revision: {
        enabled: writerSections.some((section) => section.revise?.enabled),
        sections: writerSections.length,
        sectionsRevised: revisedInRevise,
        rounds: reviseRoundsTotal,
        draftChars: draftCharsTotal,
        finalChars: finalCharsTotal
      },
      editorReview: {
        enabled: reviewSectionsTotal > 0,
        sections: reviewSectionsTotal,
        notes: reviewNotesTotal,
        sectionsFixed: reviewFixesTotal,
        turns: reviewTurnsTotal,
        fixTurns: reviewFixTurnsTotal
      },
      // OS-312：本次主编单参考的同体裁 rubric 库条目（null＝未命中/未注入）。
      rubricLibrary: editor?.rubricLibrary || null
    }
    const agents = {
      blueprint: {
        editorPersistentSession: reportTraces.length > 0,
        editorStageCalls: reportTraces.length,
        editorTurns: reportEditorTurns,
        editorToolCalls: reportEditorToolCalls,
        writerSubagentSections: writerSections.length,
        writerContextToolCalls: ctxTools,
        writerSelfChecks: selfChecks,
        writerSectionsRevisedAfterCheck: revisions,
        writerReviseRounds: reviseRoundsTotal,
        writerSectionsRevisedInRevise: revisedInRevise,
        writerExemplarCalls: writerToolEvents.filter((call) => call.name === 'read_exemplars').length,
        writerEditorReviewSections: reviewSectionsTotal,
        writerEditorReviewNotes: reviewNotesTotal,
        writerEditorReviewFixes: reviewFixesTotal
      },
      editor: (editor || reportTraces.length) ? {
        session: 'persistent',
        stages: reportTraces.length,
        turns: reportEditorTurns,
        toolCalls: reportEditorToolCalls,
        skills: editor?.skills || priorT?.editor?.skills || [],
        routedSkills: editor?.routedSkills || priorT?.editor?.routedSkills || [],
        styleId: editor?.styleId || priorT?.editor?.styleId || '',
        toolManifest: editor?.toolManifest || priorT?.editor?.toolManifest || [],
        persona: editor?.persona || null
      } : null,
      writer: (writerSession || writerSections.length) ? {
        session: 'subagent',
        sectionCount: writerSections.length,
        totalTurns: reportWriterTurns,
        totalToolCalls: reportWriterToolCalls,
        toolManifest: writerSession?.toolManifest || priorT?.writer?.toolManifest || [],
        routedSkills: writerSession?.routedSkills || priorT?.writer?.routedSkills || [],
        contextToolCalls: ctxTools,
        selfChecks,
        revisionsAfterCheck: revisions,
        reviseRounds: reviseRoundsTotal,
        sectionsRevisedInRevise: revisedInRevise
      } : null
    }
    record.process = {
      ...audit,
      policy: {
        editor: editorStage ? {
          stageId: editorStage.id,
          thinkingEffort: text(editorStage.thinkingEffort).trim(),
          skills: Array.isArray(editorStage.skills) ? editorStage.skills : [],
          routedSkills: editor?.routedSkills || [],
          session: 'persistent'
        } : null,
        writer: writerStage ? {
          stageId: writerStage.id,
          skills: Array.isArray(writerStage.skills) ? writerStage.skills : [],
          routedSkills: writerSession?.routedSkills || [],
          session: 'subagent',
          revise: writerStage.revise ?? null,
          review: writerStage.review ?? null
        } : null,
        singleBrief: Boolean(editorStage && writerStage)
      },
      art,
      agents
    }
    const pct = (value) => (value === null || value === undefined ? '—' : Math.round(Number(value) * 100) + '%')
    pushEvent(record, 'audit',
      (audit.ok ? '遵循蓝图' : '未完全遵循蓝图')
      + '：主编 purpose ' + pct(audit.director.fields.purpose) + '／feel ' + pct(audit.director.fields.feel) + '／context ' + pct(audit.director.fields.context)
      + ' · 写手物证兑现 ' + pct(audit.writer.orderAnchored)
      + ' · 改稿 ' + revisedInRevise + '/' + writerSections.length
      + ' · 主编回批 ' + reviewNotesTotal + ' 条/改 ' + reviewFixesTotal + ' 节'
      + ' · 问题 ' + audit.findings.length + ' 条（归主编维度复核）')

    // 透明交付包：随正文一起交给作者（主编怎么想 + 写手实际指令/工具/落笔形态）。
    // OS-320d：续跑若没有新会话（S5 判定 fresh 被跳过），旧摘要仍要在——只取并集，不因为本轮没产出就丢。
    const editorSummary = (editor || reportTraces.length) ? {
      stageCount: reportTraces.length,
      turns: reportEditorTurns,
      toolCalls: reportEditorToolCalls,
      skills: editor?.skills || priorT?.editor?.skills || [],
      routedSkills: editor?.routedSkills || priorT?.editor?.routedSkills || [],
      styleId: editor?.styleId || priorT?.editor?.styleId || '',
      toolManifest: editor?.toolManifest || priorT?.editor?.toolManifest || [],
      stageTraces: reportTraces,
      systemPrompt: editor?.system || ''
    } : null
    const writerSummary = (writerSession || writerSections.length) ? {
      sectionCount: writerSections.length,
      totalTurns: reportWriterTurns,
      totalToolCalls: reportWriterToolCalls,
      toolManifest: writerSession?.toolManifest || priorT?.writer?.toolManifest || [],
      routedSkills: writerSession?.routedSkills || priorT?.writer?.routedSkills || [],
      systemPrompt: writerSession?.system || '',
      sections: writerSections
    } : null
    const metricsForReport = rawOutputs.S5?.metrics || finalS5Row?.output?.metrics
      || (typeof craft.textMetrics === 'function' ? craft.textMetrics(finalText) : null)
    // OS-317：作家人格与谋意（who / intent / 她怎么想的）随透明包交付，便于对照正文。
    const personaSummary = {
      id: persona.id,
      name: persona.name || '',
      realName: persona.realName || '',
      available: persona.available,
      voiceCard: Boolean(persona.voice),
      habitCard: Boolean(persona.habits),
      habits: persona.habits || '',
      intent: rhythm && rhythm.intent && typeof rhythm.intent === 'object' ? rhythm.intent : null,
      // OS-329：人格工具不再强制；只有主编真用上、写了 personaNote 才有这一条，否则 null。
      note: persona.available && rhythm && typeof rhythm.personaNote === 'string'
        ? rhythm.personaNote.trim() : '',
      calls: reportPersonaCalls
    }
    // OS-318：她翻过什么书（主编查的知识库：过程 + 写进主编单的出处与要点）。
    const knowledgeNotes = rhythm && Array.isArray(rhythm.knowledge) ? normalizeKnowledgeNotes(rhythm.knowledge) : []
    const knowledgeSummary = {
      available: knowledgeReady,
      calls: reportKnowledgeCalls,
      notes: knowledgeNotes
    }
    // OS-327：选题前的分岔（候选走向＋取舍）进透明件，排在最前——先看怎么想，再看选了什么。
    const exploreSummary = (() => {
      const pack = s05Pack()
      if (!pack.explore.length) return null
      const pick = pack.pick && typeof pack.pick === 'object' ? pack.pick : null
      return {
        seed: pack.seed || '',
        // OS-329：作者参与分岔的方向与补充细节（交互式）；没参与就没有这一项。
        ...(ideation ? { user: { label: ideation.label || '', direction: ideation.direction || '', notes: ideation.notes || '' } } : {}),
        candidates: pack.explore.filter((row) => row && typeof row === 'object').map((row) => ({
          id: text(row.id).trim(),
          move: text(row.move).trim(),
          take: text(row.take).trim(),
          spark: text(row.spark).trim(),
          chain: text(row.chain).trim(),
          risk: text(row.risk).trim(),
          source: text(row.source).trim()
        })).filter((row) => row.take || row.chain || row.spark),
        pick: pick ? {
          chosen: text(pick.chosen).trim(),
          why: text(pick.why).trim(),
          merged: (Array.isArray(pick.merged) ? pick.merged : [])
            .filter((row) => row && typeof row === 'object')
            .map((row) => ({ from: text(row.from).trim(), what: text(row.what).trim() }))
            .filter((row) => row.what),
          nearMiss: (Array.isArray(pick.nearMiss) ? pick.nearMiss : [])
            .filter((row) => row && typeof row === 'object')
            .map((row) => ({ id: text(row.id).trim(), why: text(row.why).trim() }))
            .filter((row) => row.why),
          // 旧记录兼容（OS-327 的 dropped 逐条落选理由；OS-329 不再要求）。
          dropped: (Array.isArray(pick.dropped) ? pick.dropped : [])
            .filter((row) => row && typeof row === 'object')
            .map((row) => ({ id: text(row.id).trim(), why: text(row.why).trim() }))
        } : null
      }
    })()
    record.transparency = {
      version: 3,
      judgment: 'runtime-trace',
      note: '透明交付（OS-310 AQL）：主编持久会话轨迹（含读稿回批）、主编单 feel/rubric/motifs、写手 subagent 实际指令/工具/草稿→改稿回执→主编回批定点修改、落笔段落与质感读数；OS-317 起附作家人格与谋意（intent、她怎么想的）；OS-318 起附「她翻过什么书」（主编查的知识库出处与要点）；OS-320c 起附选题与她怎么看这篇（人格分析）；OS-326 起附作者参数面板（人称起点定死＋四个指数，逐节动态温度）；OS-327 起附选题前的分岔（先摆开多条走向、写清思考链再选，摆在透明件最前）；OS-330 起附 topic.setting 背景锚与逐拍可选的背景锚／人物亮相／铺垫衔接；OS-331 起附新概念首现清单（concepts 地点/规矩/身份第一次出现时怎么让读者懂）；OS-332 起主角开场就给名字与体貌、开篇允许一句交代规则、每拍一件事、跳转带锚、主编单正向化且 note 只写意图。随正文另存透明交付.md。艺术读数只读不拦。',
      // OS-326：起点定死的作者参数（人称＋四个指数）进透明包摘要。
      params: { ...params },
      // OS-327：选题前摆开的走向与取舍（先摆开再选；旧记录无此节则省略）。
      ...(exploreSummary ? { explore: exploreSummary } : {}),
      ...(s05Pack().topic && typeof s05Pack().topic === 'object' && Object.keys(s05Pack().topic).length ? { topic: s05Pack().topic } : {}),
      persona: {
        id: personaSummary.id,
        name: personaSummary.name,
        available: personaSummary.available,
        voiceCard: personaSummary.voiceCard,
        habitCard: personaSummary.habitCard,
        habits: personaSummary.habits,
        intent: personaSummary.intent,
        // OS-329：人格工具不再强制；只有真用上时的一两句 personaNote（旧记录可能带 analysis，保留兼容）。
        note: personaSummary.note || '',
        ...(personaSummary.analysis ? { analysis: personaSummary.analysis } : {}),
        calls: personaSummary.calls
      },
      knowledge: {
        available: knowledgeSummary.available,
        calls: knowledgeSummary.calls,
        notes: knowledgeSummary.notes
      },
      // OS-319c：本次写过的笔记（{id,title,kind,tags,from,revision,file}[]），无笔记时省略；续跑合并旧笔记。
      ...(reportStudyNotes.length ? { studyNotes: reportStudyNotes } : {}),
      // OS-319b：工具归属翻译告警（人格声明的宿主没有／宿主有但人格没声明），随透明包如实交付。
      toolBelonging: {
        editor: (toolWarnings.editor || []).map((item) => item.message),
        writer: (toolWarnings.writer || []).map((item) => item.message)
      },
      editor: editorSummary ? {
        session: 'persistent', stages: editorSummary.stageCount, turns: editorSummary.turns,
        toolCalls: editorSummary.toolCalls, skills: editorSummary.skills,
        routedSkills: editorSummary.routedSkills, styleId: editorSummary.styleId,
        toolManifest: editorSummary.toolManifest, stageTraces: editorSummary.stageTraces
      } : null,
      writer: writerSummary ? {
        session: 'subagent', sections: writerSummary.sectionCount, totalTurns: writerSummary.totalTurns,
        totalToolCalls: writerSummary.totalToolCalls, toolManifest: writerSummary.toolManifest,
        routedSkills: writerSummary.routedSkills,
        // OS-321：写手系统提示全文留档（透明件只印实际约束一节，全文从这里查，不重印也不丢）。
        systemPrompt: writerSummary.systemPrompt || '',
        sections: writerSummary.sections.map((section) => ({
          part: section.part, total: section.total, from: section.from, to: section.to,
          delegation: section.delegation, turns: section.turns, checks: section.checks,
          temperature: section.temperature,
          revisedAfterCheck: section.revisedAfterCheck, stats: section.stats,
          draftStats: section.draftStats, review: section.review, repeat: section.repeat,
          revise: section.revise, editorReview: section.editorReview,
          toolCalls: section.toolCalls
        }))
      } : null,
      art,
      agents
    }
    // OS-333：方案交付件——逐节方案＋批次历史（不再写 .透明交付.md；运行轨迹只留 record.transparency 内部审计）。
    const planSections = buildPlanSections({
      bookId,
      title: record.input?.title || bookId,
      rhythm,
      writerSections,
      totalSections: expectedSections,
      input: { topic: s05Pack().topic || null },
      explore: exploreSummary
    })
    // OS-339：运行附卷（旧透明件附录 A/B 的核心：分岔/人格/查书/主编轨迹/写手每节执行与回批/审计）。
    const appendixProseRef = (finalS5Row?.artifacts || []).find((artifact) => artifact?.kind === 'prose')?.ref || bookId
    const runAppendixMarkdown = buildRunAppendixMarkdown({
      bookId,
      title: record.input?.title || bookId,
      runId: record.runId,
      at: nowIso(),
      params,
      transparency: record.transparency,
      proseFile: appendixProseRef,
      summary: record.summary || null,
      worldbookFiles: [...worldbookWritten]
    })
    if (planSections.length && typeof writers.writePlan === 'function') {
      try {
        const saved = await writers.writePlan({
          bookId,
          title: record.input?.title || bookId,
          runId: record.runId,
          params: { ...params },
          sections: planSections,
          runAppendix: { runId: record.runId, markdown: runAppendixMarkdown }
        })
        if (saved && saved.ok) {
          record.plan = {
            batchId: saved.batchId || '',
            file: saved.file || '',
            added: Array.isArray(saved.added) ? saved.added : [],
            revised: Array.isArray(saved.revised) ? saved.revised : [],
            unchanged: Array.isArray(saved.unchanged) ? saved.unchanged : [],
            noChange: saved.noChange === true,
            ...(saved.runFile ? { runFile: saved.runFile } : {}),
            at: nowIso()
          }
          pushEvent(record, 'plan', saved.noChange === true
            ? '方案交付件无改动（沿用上一批）' + (saved.runFile ? ' · 运行附卷已写：' + saved.runFile : '')
            : '方案交付件已写出：' + (saved.file || '') + ' · 新增 ' + record.plan.added.length + ' 节／改写 ' + record.plan.revised.length + ' 节' + (saved.runFile ? ' · 运行附卷：' + saved.runFile : ''))
        } else if (saved && saved.ok === false) {
          pushEvent(record, 'warn', '方案交付件写出失败：' + String(saved.message || saved.code || '').slice(0, 160))
        }
      } catch (error) {
        pushEvent(record, 'warn', '方案交付件写出失败：' + String(error?.message || error).slice(0, 160))
      }
    }
    // OS-333：透明交付件退役——生产侧不再写 <base>.透明交付.md；仅当调用方显式提供 legacy writeTransparency 回调时生成旧格式（测试夹具/迁移对照用）。
    if (typeof writers.writeTransparency === 'function') {
      try {
        const transparencyMarkdown = buildTransparencyMarkdown({
          bookId,
          title: record.input?.title || bookId,
          text: finalText,
          rhythm,
          literary,
          params,
          explore: exploreSummary,
          editor: editorSummary,
          writer: writerSummary,
          check,
          metrics: metricsForReport,
          process: record.process,
          persona: personaSummary,
          knowledge: knowledgeSummary,
          studyNotes: reportStudyNotes,
          toolBelonging: toolWarnings
        })
        const ref = (finalS5Row?.artifacts || []).find((artifact) => artifact?.kind === 'prose')?.ref || bookId
        const saved = await writers.writeTransparency(ref, transparencyMarkdown)
        if (saved && saved.ref) {
          record.transparency.file = saved.ref
          pushEvent(record, 'transparency', '透明交付包已写出（legacy）：' + saved.ref)
        }
      } catch (error) {
        pushEvent(record, 'warn', '透明交付包写出失败：' + String(error?.message || error).slice(0, 160))
      }
    }
  }

  // OS-320d：正常走完也组装（此前只在正常结尾组装一次）。
  await assembleRunArtifacts()

  const summary = craft.summarizeRun(record, stageIds)
  record.status = summary.done ? 'done' : 'partial'
  record.summary = summary
  record.leaseUntil = 0
  pushEvent(record, 'done', '已交付 ' + summary.passed + '/' + summary.total + (summary.failedStages.length ? ' · 未产出：' + summary.failedStages.join('、') : ''))
  await writeRecord(root, bookId, record)
  return { ok: true, record }
}
