/**
 * 创作流水线定义（`openstory.workflow-def@1`）——形状与「可被调用的能力」的唯一真源。
 *
 * 为什么要有这一层（作者 2026-12-14 口径）：workflow 必须能**封装内部的任意能力组合**，
 * 而不是把 S0→S6 写死在编排器里。写死的代价已经在 OS-290 付过一次：
 * 第 ② 层（prose.render）明明有能力、有端点、有 MCP，编排器却绕过它去裸调模型。
 *
 * 因此定义是**数据**，执行器只认这份数据：
 *   · `stages[]` 里每段要么是「提示词段」（prompt，产文学/JSON），
 *     要么是「步骤段」（steps，依次调用能力句柄）；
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
  'prose.render': '取渲染契约：由 args.beats（或上游拍表）＋可选 args.styleId 生成内容锁与文风限值',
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
    // 三种形态互斥，给两种就直接拒：静默取其一会让作者以为另一半生效了。
    const forms = [stepsRaw && stepsRaw.length ? 'steps' : '', prompt ? 'prompt' : '', gate ? 'gate' : ''].filter(Boolean)
    if (forms.length > 1) {
      errors.push(`${where}：prompt／steps／gate 只能给一个（读到 ${forms.join('＋')}）`)
      return
    }
    if (gate) {
      if (!GATES.includes(gate)) {
        errors.push(`${where}：gate="${gate}" 不在白名单（可选：${GATES.join('／')}）`)
        return
      }
      out.gate = gate
    } else if (stepsRaw && stepsRaw.length) {
      const steps = stepsRaw.map((s, i) => normalizeStep(s, `${where}.steps[${i}]`, errors)).filter(Boolean)
      if (!steps.length) errors.push(`${where}：steps 全都没通过校验`)
      out.steps = steps
    } else if (prompt) {
      out.prompt = prompt
      // 分节连写（S5）与分节排拍（S4）：字数与拍区间由编排器切，提示词只管写法。
      if (Number(stage.sections) > 0) out.sections = Math.min(24, Math.trunc(Number(stage.sections)))
      if (Number(stage.split) > 1) out.split = Math.min(6, Math.trunc(Number(stage.split)))
      if (stage.contract === true) out.contract = true
    } else {
      errors.push(`${where}：prompt（提示词段）／steps（能力段）／gate（闸段）必须给一个`)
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

/**
 * 引用取值：`input.idea`／`outputs.beats`／`S4.beats`／`$input.tropes`。
 * 只在编排器内部用，解析不出就回 undefined（调用方决定是否 required 失败）。
 */
export function resolveRef(ref, { input = {}, outputs = {} } = {}) {
  const raw = text(ref).trim().replace(/^\$/u, '')
  if (!raw) return undefined
  const parts = raw.split('.')
  const head = parts.shift()
  if (head === 'input') return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), input)
  if (head === 'outputs') return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), outputs)
  const stage = outputs[head]
  if (stage !== undefined) return parts.reduce((acc, key) => (acc == null ? acc : acc[key]), stage)
  return undefined
}
