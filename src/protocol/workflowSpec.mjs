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

/* ---------- OS-326：作者参数面板（起点定死的人称＋四个指数；temperature 由运行时换算） ---------- */

/** 人称（起点定死，全篇不换）。 */
export const PERSON_MODES = Object.freeze(['first', 'third-limited', 'third-omniscient'])
export const PERSON_LABELS = Object.freeze({
  first: '第一人称',
  'third-limited': '第三人称限知',
  'third-omniscient': '第三人称全知'
})
export const PERSON_NOTES = Object.freeze({
  first: '正文里的「我」始终是主视角；由这一项定死，不随温度或段落变化',
  'third-limited': '只写主视角看见、听见与知道的事；由这一项定死，不随温度或段落变化',
  'third-omniscient': '叙述者可进入多个人物的内心；由这一项定死，不随温度或段落变化'
})

/**
 * 四个面向作者的指数（0–100，50 为均衡）。`weight` 是换算内部温度时的最大偏移量：
 * 严肃越高越冷、发散越高越热、克制（白描留白）越高越冷、推进（快刀）越高略热。
 * 作者只调指数，temperature 留在运行时内部。
 */
export const INDEX_PARAMS = Object.freeze({
  seriousness: Object.freeze({ label: '严肃指数', low: '口语化、带吐槽', high: '庄重正式（论文、公告感）', weight: -0.16 }),
  divergence: Object.freeze({ label: '发散指数', low: '严谨、细节闭环', high: '天马行空、出乎意料', weight: 0.16 }),
  restraint: Object.freeze({ label: '克制指数', low: '直给、浓烈', high: '白描、留白', weight: -0.08 }),
  pace: Object.freeze({ label: '推进指数', low: '慢镜铺陈', high: '快刀推进', weight: 0.05 }),
  // OS-334：分段尺度只管段落长度与对话分行，不参与温度（weight: 0）。
  segment: Object.freeze({ label: '分段尺度', low: '一句一段，每句独立成段、节奏更碎更快', high: '鼓励 2–4 句的句群与长句长段', weight: 0 })
})
export const INDEX_KEYS = Object.freeze(Object.keys(INDEX_PARAMS))
export const PARAM_KEYS = Object.freeze(['person', ...INDEX_KEYS])
export const WORKFLOW_PARAM_DEFAULTS = Object.freeze({ person: 'first', seriousness: 50, divergence: 50, restraint: 50, pace: 50, segment: 50 })

function clampIndex(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 50
  return Math.round(Math.max(0, Math.min(100, n)))
}

function clampTemperature(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0.2
  return Math.round(Math.max(0, Math.min(2, n)) * 100) / 100
}

function safeParams(raw) {
  try {
    return normalizeWorkflowParams(raw)
  } catch {
    return { ...WORKFLOW_PARAM_DEFAULTS }
  }
}

/**
 * 作者参数归一：缺省补默认（人称 first／指数 50）；未知键、坏枚举、越界都抛 TypeError
 * （端点转 400 INVALID_ENTRY；编排器内部兜底为默认值并记 warn）。
 */
export function normalizeWorkflowParams(raw) {
  if (raw === undefined || raw === null) return { ...WORKFLOW_PARAM_DEFAULTS }
  if (!isObject(raw)) throw new TypeError('params 只能是对象 {person, seriousness, divergence, restraint, pace, segment}')
  for (const key of Object.keys(raw)) {
    if (!PARAM_KEYS.includes(key)) throw new TypeError(`params 不认字段 ${key}（可选：${PARAM_KEYS.join('／')}）`)
  }
  const out = { ...WORKFLOW_PARAM_DEFAULTS }
  if (raw.person !== undefined && raw.person !== null && raw.person !== '') {
    const person = text(raw.person).trim()
    if (!PERSON_MODES.includes(person)) throw new TypeError(`params.person 只能是 ${PERSON_MODES.join('／')}（读到 ${person}）`)
    out.person = person
  }
  for (const key of INDEX_KEYS) {
    const value = raw[key]
    if (value === undefined || value === null || value === '') continue
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new TypeError(`params.${key} 必须是 0–100 的数字（读到 ${value}）`)
    out[key] = Math.round(n)
  }
  return out
}

/** 单个指数的可读说明（面板、透明件共用）。 */
export function describeParamIndex(key, value) {
  const spec = INDEX_PARAMS[key]
  if (!spec) return null
  const n = clampIndex(value)
  const side = key === 'segment'
    ? (n > 66 ? '偏高→鼓励 2–4 句的句群，允许长句长段' : n < 34 ? '偏低→一句一段、更碎更快，台词独立成段' : '均衡→一段 1–2 句（网络写作常态），台词独立成段，说话后分行承接')
    : n > 66 ? `偏高→${spec.high}` : n < 34 ? `偏低→${spec.low}` : `均衡（偏低→${spec.low}；偏高→${spec.high}）`
  return { key, label: spec.label, value: n, side }
}

/** 参数面板注入提示词的那一块（主编与写手共用同一份文案）。 */
export function renderWorkflowParamsBrief(params) {
  const p = safeParams(params)
  const lines = ['【作者参数（起点定死，全篇照此）】']
  lines.push(`- 人称：${PERSON_LABELS[p.person]}（${PERSON_NOTES[p.person]}）`)
  for (const key of INDEX_KEYS) {
    const d = describeParamIndex(key, p[key])
    lines.push(`- ${d.label} ${d.value}/100：${d.side}`)
  }
  lines.push('前四个指数由运行时换算成内部温度；写手每节按这一节拍子的手法再微调温度。人称只由「人称」这一项决定。分段尺度只管段落大小与台词分行（不参与温度）：越小越碎越快，越大越鼓励长段长句。')
  return lines.join('\n')
}

/** 四个指数对内部温度的偏移（默认全 50 时为 0）。 */
export function paramsTemperatureOffset(params) {
  const p = safeParams(params)
  let offset = 0
  for (const key of INDEX_KEYS) offset += INDEX_PARAMS[key].weight * ((p[key] - 50) / 50)
  return Math.round(offset * 1000) / 1000
}

/**
 * OS-327／OS-329：选题前「先摆开再选」的广度随发散指数走——发散 0 摆 3 条、50 摆 4 条、80 起摆 5 条。
 * OS-329：上限收到 5（3–5 条，宁缺毋滥）：条数越多每条越薄，作者要的是「几条都想看」而不是一张长清单。
 */
export function exploreCandidateCount(params) {
  const p = safeParams(params)
  return Math.max(3, Math.min(5, 3 + Math.round(p.divergence / 40)))
}

/** OS-329：交互式分岔的入参白名单——作者选定的方向＋作者亲手补的细节（label 只作展示）。 */
export const IDEATION_KEYS = Object.freeze(['label', 'direction', 'notes'])

export function normalizeIdeation(raw) {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('ideation 必须是对象（label／direction／notes）')
  for (const key of Object.keys(raw)) {
    if (!IDEATION_KEYS.includes(key)) throw new TypeError(`ideation 不认字段 ${key}（可选：${IDEATION_KEYS.join('／')}）`)
  }
  const out = {}
  for (const key of IDEATION_KEYS) {
    const value = raw[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'string') throw new TypeError(`ideation.${key} 必须是文字`)
    const v = value.trim()
    if (v.length > 6000) throw new TypeError(`ideation.${key} 太长（上限 6000 字）`)
    if (v) out[key] = v
  }
  if (!out.direction) throw new TypeError('ideation.direction 必填（作者选定的灵感走向）')
  return out
}

/**
 * OS-329：交互式分岔——作者已经在候选里选了一条、并可能亲手补了细节。
 * 这一块注入 S0.5 最前：沿作者选定的方向写实，不换赛道、不再摆别的候选。
 */
export function renderIdeationBrief(ideation) {
  if (!ideation || typeof ideation !== 'object') return ''
  const direction = text(ideation.direction).trim()
  const notes = text(ideation.notes).trim()
  if (!direction && !notes) return ''
  const lines = ['【作者已参与分岔（交互式；这条必须走，不换赛道）】']
  if (text(ideation.label).trim()) lines.push(`- 作者选的是：${text(ideation.label).trim()}`)
  if (direction) lines.push(`- 作者选定的灵感：${direction}`)
  if (notes) lines.push(`- 作者补充的细节（必须落进去）：${notes}`)
  lines.push('沿作者选定的方向把它写实、补齐细节：explore 里只放这一条（id 记 A，source 记 user，把 spark/chain 写具体），不要再摆别的候选；pick.chosen 记 A，pick.why 写这条最亮的一下与立得住的情理；然后照常写 topic 与 intent。')
  return lines.join('\n')
}

/**
 * OS-327／OS-329：S0.5 的「怎么想」提示块——把发散指数翻成可执行的摆法与收束流程：
 * 种子 → 扩散 3–5 条（每条 move/take/spark/chain，不写风险、不逐条写落选理由）→ 收束（选最亮的一条＋吸 1–2 个亮点）。
 * 这是剧情创作的思考链，不是选题填空表。作者已参与分岔时，只注入作者的方向与补充细节。
 */
export function renderExploreBrief(params, ideation = null) {
  const p = safeParams(params)
  const d = describeParamIndex('divergence', p.divergence)
  const lines = [`【这一题怎么想（发散指数 ${d.value}/100：${d.side}）】`]
  const userBrief = renderIdeationBrief(ideation)
  if (userBrief) {
    lines.push(userBrief)
    return lines.join('\n')
  }
  const n = exploreCandidateCount(p)
  lines.push(`先不急着定答案。先找题目里最扎你的一下（一个画面、一句台词、一个物件）当种子，从它往外扩散出 ${n} 条互不相同的走向（摆 ${n} 条就够，宁缺毋滥），再收束成一条。`)
  lines.push('每条走向只写四件东西：move 路数（换主角身份或视角、给谁一项别人不知道的能力/系统/信息差、逆向把题面当幌子或设局、钻规则或流程的空子、代价转移……也可以想别的路）；take 一句话说清它是什么；spark 最亮的那一下（这一条里最让人眼前一亮、最想看到的画面、动作或台词，必须具体到能看见）；chain 思考链（也许主角是…，而当时恰巧…；这样写的好处在于…；要落的细节有…）。')
  lines.push('不写「最容易塌在哪」，也不逐条写落选理由。每条走向先问「我想不想看这一幕」，不是「读者会不会喜欢」；读者定位不能当否决票；越安全、越四平八稳的走向越要警惕。')
  if (p.divergence >= 70) lines.push('发散指数偏高：至少两条要敢掀掉题面的一层（身份反转、隐藏能力、逆向设局之类），彼此不要同一种套路；最亮的那一下越具体越好。')
  else if (p.divergence <= 30) lines.push('发散指数偏低：走向收在题面世界里，不引入超自然或系统；靠身份、信息差、规则细节翻出意外，每条都要把细节闭环说得清。')
  lines.push('摆完收束：pick.chosen 选那条最让你眼前一亮、最想动笔的；pick.why 说清为什么是它（最亮的一下＋立得住的情理）；pick.merged 写清从其余走向里吸进来的 1–2 个亮点 {from,what}；pick.nearMiss 只给最接近的至多 2 条各一句为什么没走它。')
  return lines.join('\n')
}

/** 阶段基准温度：定义里显式写了 temperature 就用它；没写时按角色回退（主编 0.5／写手 1.1／其余 0.2）。 */
export function baseStageTemperature(stage) {
  if (Number.isFinite(Number(stage?.temperature))) return Number(stage.temperature)
  if (stage?.role === 'writer') return 1.1
  if (stage?.role === 'editor') return 0.5
  return 0.2
}

/** 阶段温度 = 定义基准 ＋ 四个指数换算的偏移，夹在 0–2。 */
export function resolveStageTemperature(stage, params) {
  return clampTemperature(baseStageTemperature(stage) + paramsTemperatureOffset(params))
}

/**
 * 写手逐节动态温度：阶段温度 ＋ 本节拍子的手法信号（深入/转场升温、留白降温；陈述不动），
 * 摆动幅度随发散指数放大（0.5×–1.5×）。只读主编单给的 treatment，不看模型输出。
 */
export function resolveSectionTemperature(stage, params, { beats = [] } = {}) {
  const p = safeParams(params)
  const list = Array.isArray(beats) ? beats : []
  let signal = 0
  for (const beat of list) {
    const treatment = text(beat?.treatment).trim()
    if (treatment === '深入') signal += 1
    else if (treatment === '转场') signal += 0.5
    else if (treatment === '留白') signal -= 1
  }
  const unit = list.length ? signal / list.length : 0
  const swing = 0.5 + p.divergence / 100
  const delta = unit * 0.12 * swing
  return clampTemperature(baseStageTemperature(stage) + paramsTemperatureOffset(p) + delta)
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
      // OS-322：生成温度（0–2）按阶段配置——证据层压住、起火层放开。与 thinkingEffort 一样是定义数据，
      // 执行器透传给 provider；不传时 provider 用自己的默认（providerTasks 目前 0.2）。
      if (stage.temperature !== undefined && stage.temperature !== null && text(stage.temperature).trim() !== '') {
        const temp = Number(stage.temperature)
        if (!Number.isFinite(temp) || temp < 0 || temp > 2) errors.push(`${where}：temperature 必须是 0–2 的数字（读到 ${stage.temperature}）`)
        else out.temperature = temp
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
      // OS-309：写手改稿轮（AQL 的「迭代」）——draft → 运行时回执 → revise，只做有限轮。
      // 只允许 role:'writer'；轮数硬上限 2（默认 1），是否再改由定义决定，绝不由阈值打回。
      if (stage.revise !== undefined && stage.revise !== null && stage.revise !== false) {
        if (stage.revise === true) out.revise = { rounds: 1, effort: '' }
        else if (isObject(stage.revise)) {
          for (const key of Object.keys(stage.revise)) {
            if (!['rounds', 'effort'].includes(key)) errors.push(`${where}：revise 只认 rounds／effort（读到 ${key}）`)
          }
          const rounds = stage.revise.rounds === undefined ? 1 : Number(stage.revise.rounds)
          if (!Number.isInteger(rounds) || rounds < 1 || rounds > 2) errors.push(`${where}：revise.rounds 只能是 1–2 的整数（读到 ${stage.revise.rounds}）`)
          const effort = text(stage.revise.effort).trim()
          if (effort && !THINKING_EFFORTS.includes(effort)) errors.push(`${where}：revise.effort 只能是 ${THINKING_EFFORTS.join('／')}（读到 ${effort}）`)
          out.revise = { rounds: Number.isInteger(rounds) ? Math.min(2, Math.max(1, rounds)) : 1, effort: THINKING_EFFORTS.includes(effort) ? effort : '' }
        } else {
          errors.push(`${where}：revise 只能是 true 或 {rounds?:1–2, effort?:low|medium|high}`)
        }
      }
      if (out.revise && out.role !== 'writer') errors.push(`${where}：revise 只适用于 role:'writer' 的段（改稿轮只在写手 subagent 内进行）`)
      // OS-310（AQL Phase 2）：主编读稿回批（可选）——写手交稿后主编读整节，挑至多 1–3 条定点意见，
      // 写手只按批注改那几处。只在 role:'writer' 的段生效，绝不因批注反复打回（最多一次定点修改）。
      if (stage.review !== undefined && stage.review !== null && stage.review !== false) {
        if (stage.review === true) out.review = { annotations: 3, effort: '' }
        else if (isObject(stage.review)) {
          for (const key of Object.keys(stage.review)) {
            if (!['annotations', 'effort'].includes(key)) errors.push(`${where}：review 只认 annotations／effort（读到 ${key}）`)
          }
          const annotations = stage.review.annotations === undefined ? 3 : Number(stage.review.annotations)
          if (!Number.isInteger(annotations) || annotations < 1 || annotations > 3) errors.push(`${where}：review.annotations 只能是 1–3 的整数（读到 ${stage.review.annotations}）`)
          const effort = text(stage.review.effort).trim()
          if (effort && !THINKING_EFFORTS.includes(effort)) errors.push(`${where}：review.effort 只能是 ${THINKING_EFFORTS.join('／')}（读到 ${effort}）`)
          out.review = { annotations: Number.isInteger(annotations) ? Math.min(3, Math.max(1, annotations)) : 3, effort: THINKING_EFFORTS.includes(effort) ? effort : '' }
        } else {
          errors.push(`${where}：review 只能是 true 或 {annotations?:1–3, effort?:low|medium|high}`)
        }
      }
      if (out.review && out.role !== 'writer') errors.push(`${where}：review 只适用于 role:'writer' 的段（主编读稿回批针对写手交稿）`)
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
