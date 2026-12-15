/**
 * 创作流水线定义（`openstory.workflow-def@1`）——形状与「可被调用的能力」的唯一真源。
 *
 * 为什么要有这一层（作者 2026-12-14 口径）：workflow 必须能**封装内部的任意能力组合**，
 * 而不是把 S0→S6 写死在编排器里。写死的代价已经在 OS-290 付过一次：
 * 第 ② 层（prose.render）明明有能力、有端点、有 MCP，编排器却绕过它去裸调模型。
 *
 * 因此定义是**数据**，执行器只认这份数据：
 *   · `stages[]` 里每段必须是四种形态之一（互斥）：提示词段（prompt，产文学/JSON）、
 *     步骤段（steps，依次调用能力句柄）、闸段（gate，跑确定性规则）、
 *     OS-304 起的暂停段（pause，停下来等人：Stage1 问作者／Stage3 等作者看稿）；
 *   · 提示词段还能带 `inject`（OS-304）：把上游产物里的清单在指定那节摊进分节指令
 *     （G13：S5 第 18 节必须摊开计划表），只渲染、不改数据；
 *   · 步骤只能取 `STEP_USES` 里登记的能力 id——白名单与执行器**同源**，
 *     登记了没实现等于能存不能跑，所以两边必须一起改（判据：`test/workflowSpec.test.mjs`）。
 *
 * 本文件纯函数零 I/O：不读盘、不发请求、不 import 模块实现（R-a/R-c）。
 * 内置定义的内容（七段与其提示词）住在 `src/modules/craft/defaultWorkflow.mjs`，
 * 由 `craft.workflow@1` 句柄交出——协议层只管形状，不管产品文案。
 */

export const WORKFLOW_DEF_SPEC = 'openstory.workflow-def@1'
export const WORKFLOW_DEF_VERSION = 1

/** 定义的落点档位：库内默认目录（可由环境变量改指到库外）。 */
export const WORKFLOW_DIR_ENV = 'OPENSTORY_WORKFLOW_DIR'

/**
 * 步骤可用的能力 id（白名单，改这里必须同时改 `src/host/workflowSteps.mjs` 的适配器表）。
 * `llm` 与 `chapter.write` 不是内核能力，是宿主给编排器的两个扶手：
 * 前者是「调模型」，后者是「落正文（原子写＋.history）」。
 */
export const STEP_USES = Object.freeze([
  'llm',
  'text.analyze',
  'prose.render',
  'prose.check',
  'fact.read',
  'fact.plan',
  'fact.write',
  'chapter.write'
])

/** 每个步骤能力的一句话说明（错误提示、文档、控制台共用同一句，不许各写一套）。 */
export const STEP_USE_NOTES = Object.freeze({
  llm: '调一次模型：args.prompt 必填，args.maxTokens／args.format（json|text）可选',
  'text.analyze': '语言度量：对 args.text 或上游产物跑 text.analyze 的 measure，回 metrics',
  'prose.render': '取渲染契约：由 args.beats（或上游拍表）＋可选 args.styleId／args.mode（reference 默认＝素材可改写；lock＝纯滤镜）／args.literary（文学需求；缺省取 input.literary）生成素材清单与文风限值',
  'prose.check': '复核渲染：args.text（或上游正文）＋契约 → 内容兑现率与文风逐条判定',
  'fact.read': '读故事源：args.layer 可选，回 entries（只读，零写入）',
  'fact.plan': '拍表 → 过 schema 的 plot 条目（纯投影，零写入）',
  'fact.write': '写故事源：args.entries 必填，按稳定 id 覆盖，带 .history 备份',
  'chapter.write': '落正文：args.text＋args.title，章号接在既有正文之后，不覆盖上一轮'
})

const SCORE_MODES = Object.freeze(['craft', 'none'])
const ON_ERROR = Object.freeze(['stop', 'continue'])

/**
 * 闸段可用的确定性规则（v4 的「五道闸，全部可复跑」）。
 * 闸段不问模型：跑的是 `src/modules/craft/v4gates.mjs` 里的纯函数，
 * 所以同一份稿子跑两遍结果一样。改这里必须同时改那边（判据：`test/workflowSpec.test.mjs`）。
 */
export const GATES = Object.freeze([
  'firstMention',
  'readability',
  // OS-303 三道内容闸：管「情节有没有兑现」，与上面两道「写得好不好读」分工不同。
  'flashbackPaired',
  'planLanded',
  'payoffLanded'
])
export const GATE_NOTES = Object.freeze({
  firstMention: '首现校验：每个实体在拍表里第一次出现时，读者能不能认出（先代词后名字要报）',
  readability: '可读性闸：直陈句／因果句／比喻密度／段首主语／人物开口，五条逐项判',
  flashbackPaired: '插叙配对：每条旧账都要有金额与物证，且它之后必须有一次回击',
  planLanded: '计划兑现：主角提前做完的事每件都要在正文露面，至少三件在高潮那节摊开',
  payoffLanded: '爽点兑现：高潮那拍必须写清对手失去什么、主角怎么全身而退'
})

function text(value) {
  return value === null || value === undefined ? '' : String(value)
}

/**
 * 暂停段（OS-304，第四种形态）：跑到这里**停下来等人**，不是失败也不是闸。
 *
 * 作者的三阶段蓝图里，Stage1（确认细节／更新大纲）与 Stage3（看改稿）都是「人进来」的点；
 * 没有 pause 就只能一口气跑到底，把「问作者」硬写成提示词。形状：
 *   `pause: true` 或 `pause: { title?, note?, askId? }`
 * askId 指向 `.openstory/collab/asks.json` 的一张提问卡：卡答完（status=answered）才放行，
 * 判定在宿主 handler（读文件），编排器只问 `pauseGate(info)`——编排器不碰 collab 存储。
 */
function normalizePause(raw) {
  const out = {}
  if (text(raw.title).trim()) out.title = text(raw.title).trim()
  if (text(raw.note).trim()) out.note = text(raw.note).trim()
  if (text(raw.askId).trim()) out.askId = text(raw.askId).trim()
  return out
}

/**
 * 注入清单（OS-304）：把上游产物里的**一份表**在指定那节摊进提示词。
 *
 * 为什么是数据不是代码：G13 缺的不是「S5 要记得写计划」，而是「第 18 节必须摊开这几件」
 * 这份具体清单没进分节指令。清单从哪来（`from` 引用）、摊在哪节（`at`）、拿哪几个字段
 * （`fields`）都写在定义里；编排器只负责取值与渲染，换条流水线不用改代码。
 *
 * 渲染规则（`renderInjection`）：只在该节出文本（`at: 'last'` ＝最后一节），
 * 空清单不出文本——注入了却没有内容，是会骗模型「已经交代过了」的假指令。
 *
 * OS-306 扩三处（都为「节奏单」这类写法指导服务，旧清单写法逐字兼容）：
 *   · `at: 'each'` 每节都摊（节奏单要逐节给，不是只在最后一节）；
 *   · `by: 'beat'` 按本节覆盖的拍区间筛清单（`renderInjection` 收 `range`）；
 *   · `guide: true` 渲染成「写法指导」（`【标题（第 k/N 节，覆盖拍 a–b）】＋- 条目`），
 *     不再写成「必须全部摊进正文、不许留到别的节」的兑现清单。
 */
function normalizeInject(raw, where, errors) {
  if (!isObject(raw)) {
    errors.push(`${where}：inject 条目必须是对象`)
    return null
  }
  const from = text(raw.from).trim()
  if (!from) {
    errors.push(`${where}：inject 缺 from（引用，如 S3.5.planSteps）`)
    return null
  }
  let at = 'last'
  if (raw.at === 'each') at = 'each'
  else if (raw.at !== undefined && raw.at !== null && raw.at !== '' && raw.at !== 'last') {
    const n = Number(raw.at)
    if (Number.isInteger(n) && n > 0) at = n
    else {
      errors.push(`${where}：at 只能是正整数、'last' 或 'each'`)
      return null
    }
  }
  let by = ''
  if (raw.by !== undefined && raw.by !== null && raw.by !== '') {
    if (text(raw.by).trim() === 'beat') by = 'beat'
    else {
      errors.push(`${where}：by 目前只支持 'beat'（按本节覆盖的拍区间筛清单）`)
      return null
    }
  }
  const fields = Array.isArray(raw.fields) ? raw.fields.map((item) => text(item).trim()).filter(Boolean) : []
  return {
    from,
    at,
    ...(by ? { by } : {}),
    ...(raw.guide === true ? { guide: true } : {}),
    ...(text(raw.title).trim() ? { title: text(raw.title).trim() } : {}),
    ...(text(raw.note).trim() ? { note: text(raw.note).trim() } : {}),
    ...(fields.length ? { fields } : {})
  }
}

/* ---------- OS-308：主编段／写手段的角色字段（定义即数据，执行器只认这些字段） ---------- */

export const STAGE_ROLES = Object.freeze(['editor', 'writer'])
export const THINKING_EFFORTS = Object.freeze(['low', 'medium', 'high'])

/**
 * OS-308 写手单（纯函数）：把主编单（S4.8.rhythm）与本节素材拼成**唯一**一份写手提示词块。
 *
 * 蓝图口径（作者 2026-12-18 裁定）：
 *   · 文艺审美全部在主编段完成；写手只拿数据干活，不判断体裁、不背锅；
 *   · 所有提示词封装在同一环节由主编单递交——写手单只由主编单＋事实数据组成，
 *     **不注入文风指纹限值、不注入文学需求原文、不接收前后打架的零散提示**；
 *   · 每个特殊写法（长描写/白描/留白/转场）都要带「塑造意义（purpose）」与
 *     「上下文配合（context）」，防止单句漂亮却全局混乱。
 *
 * @param {object} input
 * @param {number} input.part 第几节（1 起）
 * @param {number} input.sections 共几节
 * @param {{from:number,to:number}|null} [input.range] 本节覆盖拍区间
 * @param {{beats?:Array, arc?:string, voice?:string}} [input.order] 主编单
 * @param {Array} [input.beats] 本节原始拍素材（S4）
 * @param {Array} [input.planSteps] 主角提前做完的事（S3.5.planSteps；只在最后一节摊开）
 * @param {object} [input.addressMap] 称呼映射
 * @param {Array} [input.infoGap] 信息差账本
 * @param {object} [input.pov] 主视角设定
 * @param {Array} [input.cast] 人物名
 * @param {string} [input.previousText] 前文已写全文
 * @param {number} [input.targetChars] 本节目标字数（参考）
 */
export function renderWriterSection({
  part = 1,
  sections = 1,
  range = null,
  order = null,
  beats = [],
  planSteps = [],
  addressMap = {},
  infoGap = [],
  pov = {},
  cast = [],
  previousText = '',
  targetChars = 0
} = {}) {
  const total = Math.max(1, Math.trunc(Number(sections)) || 1)
  const current = Math.max(1, Math.min(total, Math.trunc(Number(part)) || 1))
  const orders = Array.isArray(order?.beats) ? order.beats : []
  const orderByI = new Map()
  for (const item of orders) {
    const i = Number(item?.i)
    if (Number.isFinite(i)) orderByI.set(i, item)
  }
  const allBeats = Array.isArray(beats) ? beats : []
  const inRange = (beat) => {
    if (!range) return true
    const i = Number(beat?.i)
    if (!Number.isFinite(i)) return false
    return i >= Number(range.from) && i <= Number(range.to)
  }
  const sectionBeats = allBeats.filter(inRange)
  const scope = total > 1 && range ? `，覆盖拍 ${range.from}–${range.to}` : ''
  const lines = [`【写手单 · 第 ${current}/${total} 节${scope}${targetChars > 0 ? `｜参考约 ${targetChars} 字` : ''}】`]
  lines.push('你是外包写手：只精确执行这份写手单，不自行决定体裁审美，不评判文艺风格；不清楚处以本单为准。')
  lines.push('')
  lines.push('【全篇主编单】')
  lines.push(`节奏弧线：${text(order?.arc).trim() || '（主编未给）'}`)
  lines.push(`叙述基调：${text(order?.voice).trim() || '（主编未给）'}`)
  if (orders.length) {
    lines.push('全篇拍目（只看本节相关拍，不越节写）：')
    for (const item of orders) {
      lines.push(`- 拍 ${text(item?.i)}｜${text(item?.treatment) || '陈述'}｜${text(item?.purpose).trim() || '（未写塑造意义）'}`)
    }
  }
  lines.push('')
  lines.push('【本节主编指令与素材】')
  if (!sectionBeats.length) lines.push('（本单本节没有拍素材：按主编全篇节奏与前后文衔接书写）')
  for (const beat of sectionBeats) {
    const i = Number(beat?.i)
    const item = orderByI.get(i)
    lines.push(`拍 ${Number.isFinite(i) ? i : text(beat?.i)}`)
    if (!item) lines.push('  （主编单缺这一拍的指令：只按事实素材与全篇节奏写，不许自行加戏）')
    if (item) {
      lines.push(`  塑造意义：${text(item.purpose).trim() || '（未写）'}`)
      lines.push(`  写法：${text(item.treatment).trim() || '陈述'}｜${text(item.note).trim() || '（未写写法）'}`)
      lines.push(`  上下文配合：${text(item.context).trim() || '（未写上下文配合）'}`)
    }
    const facts = []
    if (text(beat?.function).trim()) facts.push('事件：' + text(beat.function).trim())
    if (text(beat?.who).trim()) facts.push('人物：' + text(beat.who).trim())
    if (text(beat?.prop).trim()) facts.push('物证：' + text(beat.prop).trim())
    if (text(beat?.witness).trim()) facts.push('见证：' + text(beat.witness).trim())
    for (const line of Array.isArray(beat?.lines) ? beat.lines : []) {
      if (text(line?.text).trim()) facts.push(`${text(line.who).trim() ? text(line.who).trim() + '：' : ''}原话「${text(line.text).trim()}」`)
    }
    if (beat?.flashback && text(beat.flashback.debt).trim()) {
      facts.push(`旧账：${text(beat.flashback.debt).trim()}${text(beat.flashback.amount).trim() ? `（${text(beat.flashback.amount).trim()}）` : ''}${text(beat.flashback.prop).trim() ? `｜物证：${text(beat.flashback.prop).trim()}` : ''}`)
    }
    if (beat?.payoff && text(beat.payoff.kind).trim()) {
      facts.push(`回击：${text(beat.payoff.kind).trim()}${text(beat.payoff.loss).trim() ? `｜对手失去：${text(beat.payoff.loss).trim()}` : ''}${text(beat.payoff.exit).trim() ? `｜全身而退：${text(beat.payoff.exit).trim()}` : ''}`)
    }
    if (beat?.cost && typeof beat.cost === 'object' && Number(beat.cost.level) === 2 && text(beat.cost.event).trim()) {
      facts.push('不可逆代价：' + text(beat.cost.event).trim())
    }
    if (facts.length) lines.push('  事实素材（可组织语言，不许改动金额/人物关系/事件结果）：' + facts.join('｜'))
  }
  lines.push('')
  const povBits = [text(pov?.who).trim(), text(pov?.position).trim(), text(pov?.blindSpot).trim() ? `盲区：${text(pov.blindSpot).trim()}` : ''].filter(Boolean)
  const mapKeys = addressMap && typeof addressMap === 'object' ? Object.keys(addressMap) : []
  const castNames = (Array.isArray(cast) ? cast : []).map((name) => text(name).trim()).filter(Boolean)
  if (povBits.length || mapKeys.length || castNames.length || (Array.isArray(infoGap) && infoGap.length)) {
    lines.push('【人物与视角】')
    if (povBits.length) lines.push('主视角：' + povBits.join('｜'))
    if (castNames.length) lines.push('人物：' + castNames.join('、'))
    for (const key of mapKeys) {
      const aliases = Array.isArray(addressMap[key]) ? addressMap[key] : [addressMap[key]]
      const shown = aliases.map((v) => text(v).trim()).filter(Boolean)
      if (shown.length) lines.push(`称呼映射：${key} → ${shown.join('／')}`)
    }
    for (const gap of Array.isArray(infoGap) ? infoGap : []) {
      if (!gap || typeof gap !== 'object') continue
      const beatNo = Number(gap.beat)
      if (range && Number.isFinite(beatNo) && (beatNo < Number(range.from) || beatNo > Number(range.to))) continue
      const who = text(gap.who).trim()
      const what = text(gap.what).trim()
      if (what) lines.push(`信息差：${Number.isFinite(beatNo) ? `拍 ${beatNo}｜` : ''}${who ? who + '｜' : ''}${what}`)
    }
    lines.push('')
  }
  if (current === total && Array.isArray(planSteps) && planSteps.length) {
    lines.push('【计划兑现（最后一节必须摊开；S5.4 闸要查）】')
    planSteps.forEach((step, index) => {
      const when = text(step?.when).trim()
      const what = text(step?.what).trim()
      const evidence = text(step?.evidence).trim()
      lines.push(`${index + 1}. ${when ? when + '｜' : ''}${what}${evidence ? `｜物证：${evidence}` : ''}`)
    })
    lines.push('')
  }
  if (text(previousText).trim()) {
    lines.push('【前文已写（必须承接，不重复、不推翻）】')
    lines.push(text(previousText).trim())
    lines.push('')
  }
  lines.push(`【本节只写第 ${current}/${total} 节】第一行只写小节号「${current}、」，换行再写正文；不写别的节、不做全篇总结。`)
  return lines.join('\n')
}

/** 这条注入是否落在第 part 节（'last' 指最后一节，'each' 每节都落；只有一节时都是它）。 */
export function injectionApplies(inject, part, sections) {
  if (!inject) return false
  const total = Math.max(1, Math.trunc(Number(sections)) || 1)
  const current = Math.max(1, Math.min(total, Math.trunc(Number(part)) || 1))
  if (inject.at === 'each') return true
  if (inject.at === 'last' || inject.at === undefined) return current === total
  return current === Number(inject.at)
}

/**
 * 渲染一条注入清单（纯函数）。空清单回空串——没东西可摊就不许假装交代过。
 * @param {object} inject 归一化后的 inject 条目 `{ from, at, by?, guide?, title?, note?, fields? }`
 * @param {*} value 取值结果（数组＝清单；单值也收）
 * @param {{ part?: number, sections?: number, range?: {from:number,to:number}\|null }} [where]
 *     `range` 是本节覆盖的拍区间（编排器按拍表算好传入），`by:'beat'` 时用来筛条目。
 */
export function renderInjection(inject, value, { part = 1, sections = 1, range = null } = {}) {
  if (!inject || !injectionApplies(inject, part, sections)) return ''
  let list = (Array.isArray(value) ? value : (value === null || value === undefined || value === '' ? [] : [value]))
    .filter((item) => item !== null && item !== undefined && String(item).trim() !== '')
  if (inject.by === 'beat') {
    if (!range || !Number.isFinite(Number(range.from)) || !Number.isFinite(Number(range.to))) return ''
    list = list.filter((item) => isObject(item) && Number.isFinite(Number(item.i))
      && Number(item.i) >= Number(range.from) && Number(item.i) <= Number(range.to))
  }
  if (!list.length) return ''
  const total = Math.max(1, Math.trunc(Number(sections)) || 1)
  const at = Math.max(1, Math.min(total, Math.trunc(Number(part)) || 1))
  const lines = list.map((item, index) => {
    if (isObject(item)) {
      const keys = Array.isArray(inject.fields) && inject.fields.length ? inject.fields : Object.keys(item)
      const bits = keys
        .map((key) => {
          const val = item[key]
          if (val === undefined || val === null) return ''
          const shown = isObject(val) || Array.isArray(val) ? JSON.stringify(val) : String(val)
          return shown.trim() === '' ? '' : `${key} ${shown.trim()}`
        })
        .filter(Boolean)
      const tag = inject.by === 'beat' && item.i !== undefined && item.i !== null && String(item.i).trim() !== ''
        ? `拍 ${String(item.i).trim()}｜`
        : ''
      return inject.guide ? `- ${tag}${bits.join('；')}` : `${index + 1}. ${bits.join('；')}`
    }
    return inject.guide ? `- ${String(item).trim()}` : `${index + 1}. ${String(item).trim()}`
  })
  if (inject.guide) {
    const title = inject.title || '写法指导'
    const scope = total > 1
      ? `（第 ${at}/${total} 节${range && Number.isFinite(Number(range.from)) ? `，覆盖拍 ${range.from}–${range.to}` : ''}）`
      : ''
    const head = `【${title}${scope}】` + (inject.note ? inject.note : '')
    return [head, ...lines].join('\n')
  }
  const title = inject.title || '必须兑现的清单'
  const head = `【必须摊开：${title}】这一节（第 ${at} 节，共 ${total} 节）必须把下面 ${list.length} 件全部摊进正文，不许留到别的节。`
    + (inject.note ? inject.note : '')
  return [head, ...lines].join('\n')
}

/**
 * 文学需求（OS-306）：「前置环节递交需求」里的那一块——作者对文字质感、详略、镜头、留白
 * 的具体描述。接受纯文字或对象 `{brief?, pacing?, devices?}`，归一成 `{brief, pacing, devices[]}`；
 * 全空回 null（不拿空对象占位「有需求」）。类型不对抛 TypeError（handler 转 INVALID_ENTRY）。
 * 比例（如 80% 陈述＋10% 留白＋10% 深入）只是意图：原样保留、不解析、不当阈值。
 */
export function normalizeLiterary(raw) {
  if (raw === undefined || raw === null) return null
  if (typeof raw === 'string') {
    const brief = raw.trim()
    return brief ? { brief, pacing: '', devices: [] } : null
  }
  if (!isObject(raw)) throw new TypeError('literary 只能是文字或对象 {brief, pacing, devices[]}')
  const brief = text(raw.brief ?? raw.text ?? '').trim()
  const pacing = text(raw.pacing ?? raw.rhythm ?? '').trim()
  const devices = (Array.isArray(raw.devices) ? raw.devices : []).map((item) => text(item).trim()).filter(Boolean)
  if (!brief && !pacing && !devices.length) return null
  return { brief, pacing, devices }
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** 定义 id：小写字母/数字/连字符，首个必须是字母或数字（会被当文件名用）。 */
export function validWorkflowId(id) {
  return /^[a-z0-9][a-z0-9-]{1,40}$/u.test(text(id))
}

/** 阶段 id：允许 S0／S5.5／P1 这类写法，会被当排序与引用键用。 */
function validStageId(id) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/u.test(text(id))
}

function normalizeStep(raw, where, errors) {
  if (!isObject(raw)) {
    errors.push(`${where}：步骤必须是对象`)
    return null
  }
  const use = text(raw.use).trim()
  if (!use) {
    errors.push(`${where}：步骤缺 use`)
    return null
  }
  if (!STEP_USES.includes(use)) {
    errors.push(`${where}：use="${use}" 不在白名单（可选：${STEP_USES.join('／')}）`)
    return null
  }
  const step = { use }
  if (isObject(raw.args)) step.args = raw.args
  // from：从上游取主要输入的引用（`input.idea`／`outputs.beats`／`S4.beats`）
  if (text(raw.from).trim()) step.from = text(raw.from).trim()
  if (text(raw.into).trim()) step.into = text(raw.into).trim()
  if (raw.required === true) step.required = true
  if (text(raw.label).trim()) step.label = text(raw.label).trim()
  return step
}

/**
 * 校验并归一化一份工作流定义。
 * @param {object} raw 定义原文（JSON 解析后的对象）
 * @returns {{ok:boolean, errors:string[], definition:object|null}}
 */
export function validateWorkflowDefinition(raw) {
  const errors = []
  if (!isObject(raw)) return { ok: false, errors: ['定义不是对象'], definition: null }

  const spec = text(raw.spec || WORKFLOW_DEF_SPEC).trim()
  if (spec !== WORKFLOW_DEF_SPEC) errors.push(`spec 必须是 ${WORKFLOW_DEF_SPEC}（读到 ${spec}）`)
  const id = text(raw.id).trim()
  if (!validWorkflowId(id)) errors.push(`id 不合法（小写字母/数字/连字符，2–41 字）：${id || '空'}`)
  const name = text(raw.name).trim()
  if (!name) errors.push('name 必填')

  const stagesRaw = Array.isArray(raw.stages) ? raw.stages : []
  if (!stagesRaw.length) errors.push('stages 至少要有一段')
  if (stagesRaw.length > 24) errors.push('stages 最多 24 段')

  const seen = new Set()
  const stages = []
  stagesRaw.forEach((stage, index) => {
    const where = `stages[${index}]`
    if (!isObject(stage)) { errors.push(`${where}：必须是对象`); return }
    const stageId = text(stage.id).trim()
    if (!validStageId(stageId)) { errors.push(`${where}：id 不合法（${stageId || '空'}）`); return }
    if (seen.has(stageId)) { errors.push(`${where}：id 重复（${stageId}）`); return }
    seen.add(stageId)

    const out = { id: stageId, label: text(stage.label).trim() || stageId }
    const stepsRaw = Array.isArray(stage.steps) ? stage.steps : null
    const prompt = text(stage.prompt).trim()
    const gate = text(stage.gate).trim()
    // 第四种形态（OS-304）：暂停等人。`pause: true` 或 `pause: {title,note,askId}`。
    const pauseGiven = stage.pause !== undefined && stage.pause !== null && stage.pause !== false
    if (pauseGiven && stage.pause !== true && !isObject(stage.pause)) {
      errors.push(`${where}：pause 只能是 true 或对象（{title,note,askId}）`)
      return
    }
    const pauseRaw = pauseGiven ? (stage.pause === true ? {} : stage.pause) : null
    const injectGiven = stage.inject !== undefined && stage.inject !== null
    if (injectGiven && !Array.isArray(stage.inject)) errors.push(`${where}：inject 必须是数组`)
    // 四种形态互斥，给两种就直接拒：静默取其一会让作者以为另一半生效了。
    const forms = [
      stepsRaw && stepsRaw.length ? 'steps' : '',
      prompt ? 'prompt' : '',
      gate ? 'gate' : '',
      pauseRaw ? 'pause' : ''
    ].filter(Boolean)
    if (forms.length > 1) {
      errors.push(`${where}：prompt／steps／gate／pause 只能给一个（读到 ${forms.join('＋')}）`)
      return
    }
    if (pauseRaw) {
      out.pause = normalizePause(pauseRaw)
      if (injectGiven) errors.push(`${where}：inject 只能挂在提示词段（pause 段不喂提示词）`)
    } else if (gate) {
      if (!GATES.includes(gate)) {
        errors.push(`${where}：gate="${gate}" 不在白名单（可选：${GATES.join('／')}）`)
        return
      }
      out.gate = gate
      if (injectGiven) errors.push(`${where}：inject 只能挂在提示词段（闸段不问模型）`)
    } else if (stepsRaw && stepsRaw.length) {
      const steps = stepsRaw.map((s, i) => normalizeStep(s, `${where}.steps[${i}]`, errors)).filter(Boolean)
      if (!steps.length) errors.push(`${where}：steps 全都没通过校验`)
      out.steps = steps
      if (injectGiven) errors.push(`${where}：inject 只能挂在提示词段（步骤段请用步骤参数）`)
    } else if (prompt) {
      out.prompt = prompt
      // 分节连写（S5）与分节排拍（S4）：字数与拍区间由编排器切，提示词只管写法。
      if (Number(stage.sections) > 0) out.sections = Math.min(24, Math.trunc(Number(stage.sections)))
      if (Number(stage.split) > 1) out.split = Math.min(6, Math.trunc(Number(stage.split)))
      // OS-305：`contract: true` 或 `{ mode:'reference'|'lock' }`。true 保持原值（默认 reference＝素材可改写）；
      // 对象只认 mode，其它键直接报错（写错键名却被静默忽略＝作者以为生效了）。
      if (stage.contract === true) out.contract = true
      else if (stage.contract !== undefined && stage.contract !== null && stage.contract !== false) {
        if (!isObject(stage.contract)) errors.push(`${where}：contract 只能是 true 或 {mode:'reference'|'lock'}`)
        else {
          const mode = text(stage.contract.mode || 'reference').trim()
          if (!['reference', 'lock'].includes(mode)) errors.push(`${where}：contract.mode 只能是 reference／lock（读到 ${mode}）`)
          else out.contract = { mode }
        }
      }
      if (Array.isArray(stage.inject) && stage.inject.length) {
        const inject = stage.inject.map((entry, i) => normalizeInject(entry, `${where}.inject[${i}]`, errors)).filter(Boolean)
        if (inject.length) out.inject = inject
      }
      // OS-308：主编/写手角色与提示词装配口径（都只是定义数据，执行器读字段办事）。
      if (stage.role !== undefined && stage.role !== null && text(stage.role).trim() !== '') {
        const role = text(stage.role).trim()
        if (!STAGE_ROLES.includes(role)) errors.push(`${where}：role 只能是 ${STAGE_ROLES.join('／')}（读到 ${role}）`)
        else out.role = role
      }
      if (stage.thinkingEffort !== undefined && stage.thinkingEffort !== null && text(stage.thinkingEffort).trim() !== '') {
        const effort = text(stage.thinkingEffort).trim()
        if (!THINKING_EFFORTS.includes(effort)) errors.push(`${where}：thinkingEffort 只能是 ${THINKING_EFFORTS.join('／')}（读到 ${effort}）`)
        else out.thinkingEffort = effort
      }
      if (stage.context !== undefined && stage.context !== null && text(stage.context).trim() !== '') {
        const contextMode = text(stage.context).trim()
        if (contextMode !== 'full') errors.push(`${where}：context 目前只支持 'full'（全量上游产物）`)
        else out.context = contextMode
      }
      if (stage.skills !== undefined && stage.skills !== null) {
        if (!Array.isArray(stage.skills)) errors.push(`${where}：skills 必须是技能名数组`)
        else {
          const skills = stage.skills.map((item) => text(item).trim()).filter(Boolean)
          if (skills.length) out.skills = [...new Set(skills)]
        }
      }
      if (stage.order !== undefined && stage.order !== null && text(stage.order).trim() !== '') {
        out.order = text(stage.order).trim()
      }
      // 口径守门：主编角色必须高思考档时由定义自己声明；写手角色必须给主编单引用（order）。
      if (out.role === 'writer' && !out.order) errors.push(`${where}：role:'writer' 必须给 order（主编单引用，如 S4.8.rhythm）`)
      if (out.role === 'editor' && !['high'].includes(out.thinkingEffort || '')) errors.push(`${where}：role:'editor' 必须声明 thinkingEffort:'high'（文艺审美在主编段一次完成）`)
    } else {
      errors.push(`${where}：prompt（提示词段）／steps（能力段）／gate（闸段）／pause（暂停等人）必须给一个`)
      return
    }

    const score = text(stage.score || 'craft').trim()
    if (!SCORE_MODES.includes(score)) errors.push(`${where}：score 只能是 ${SCORE_MODES.join('／')}`)
    out.score = SCORE_MODES.includes(score) ? score : 'craft'
    if (stage.optional === true) out.optional = true
    stages.push(out)
  })

  const onError = text(raw.onError || 'stop').trim()
  if (!ON_ERROR.includes(onError)) errors.push(`onError 只能是 ${ON_ERROR.join('／')}`)

  const thresholds = {}
  if (isObject(raw.thresholds)) {
    for (const [key, value] of Object.entries(raw.thresholds)) {
      const n = Number(value)
      if (Number.isFinite(n)) thresholds[key] = n
    }
  }

  if (errors.length) return { ok: false, errors, definition: null }
  return {
    ok: true,
    errors: [],
    definition: {
      spec: WORKFLOW_DEF_SPEC,
      version: Number(raw.version) > 0 ? Math.trunc(Number(raw.version)) : WORKFLOW_DEF_VERSION,
      id,
      name,
      description: text(raw.description).trim(),
      builtin: raw.builtin === true,
      onError: ON_ERROR.includes(onError) ? onError : 'stop',
      thresholds,
      stages
    }
  }
}

/** 阶段 id 顺序（编排与打分共用的唯一序列）。 */
export function stageIdsOf(definition) {
  return (Array.isArray(definition?.stages) ? definition.stages : []).map((stage) => stage.id)
}

/** 步骤段判定：有 steps 就是步骤段（三种形态互斥，校验阶段已拒）。 */
export function isStepStage(stage) {
  return Array.isArray(stage?.steps) && stage.steps.length > 0
}

/** 闸段判定：只跑确定性规则，不问模型（v4 的「闸可复跑」就靠这条）。 */
export function isGateStage(stage) {
  return text(stage?.gate).trim().length > 0
}

/** 暂停段判定（OS-304）：跑到这里停下等人，不当失败也不当闸。 */
export function isPauseStage(stage) {
  return Boolean(stage && (stage.pause === true || isObject(stage.pause)))
}

/**
 * 引用取值：`input.idea`／`outputs.beats`／`S4.beats`／`$input.tropes`。
 * 只在编排器内部用，解析不出就回 undefined（调用方决定是否 required 失败）。
 */
export function resolveRef(ref, { input = {}, outputs = {} } = {}) {
  const raw = text(ref).trim().replace(/^\$/u, '')
  if (!raw) return undefined
  // 阶段 id 允许带点（S3.5／S5.5）：先按「最长前缀＝已有阶段 id」匹配，
  // 否则 `S3.5.planSteps` 会被切成 S3→5→planSteps，永远解析不出（OS-304 注入清单踩到）。
  const dotted = Object.keys(outputs || {})
    .filter((key) => key.includes('.') && (raw === key || raw.startsWith(key + '.')))
    .sort((a, b) => b.length - a.length)[0]
  if (dotted) {
    const tail = raw === dotted ? [] : raw.slice(dotted.length + 1).split('.')
    return tail.reduce((acc, key) => (acc == null ? acc : acc[key]), outputs[dotted])
  }
  const parts = raw.split('.')
  const head = parts.shift()
  if (head === 'input') return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), input)
  if (head === 'outputs') return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), outputs)
  const stage = outputs[head]
  if (stage !== undefined) return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), stage)
  return undefined
}
