/**
 * 创作工具参数面（OS-283）——「哪支笔该多热、写多长」的唯一真源。
 *
 * 两层分工（作者裁定）：agent 在 tool 的上层，管 chat/ask/discuss/需求传递；
 * tool 是直连的单发执行层，管 写/编/审/改。所以 tool 的参数必须配置化——
 * 同一支笔，抽事实要冷（0.4），写高潮要热（0.9），写死一个数必然两头不讨好。
 *
 * 四层覆盖链（后者盖前者，逐键合并，来源记在 sources 里）：
 *   ① 套件默认：本文件 CRAFT_TOOL_CATALOG 的 defaults（tool 声明层，产品兜底）
 *   ①.5 套件声明：套件自己包里的 tools.json（`mergeSuiteToolParams` 合出来的，
 *        经 protocol/suiteToolParams.mjs 只读装载）——「这套书的这支笔该多热」
 *   ② 用户全局：agent-config.json 的 toolParams.tools.<toolId>（设置页「创作工具参数」）
 *   ③ 调用点传参：端点请求体 / MCP input 的 params（单次生效，不落盘）
 *
 * 为什么套件声明比产品兜底更靠前：套件就是「给这一类作品配的默认」，比宿主写死的那份更贴近
 * 这本书的文体；作者仍然能在设置页盖掉它——声明是起点，不是锁。
 *
 * 通道能力差异（实测，不是猜）：HTTP 端点真发 temperature/top_p/penalty；
 * cli 只认 model；dsh-cli 只认 reasoningEffort。没有采样旋钮的通道上，
 * 温度意图经 channelDirective() 翻成 system 前缀＋推理档位，并在返回里标 emulated，
 * 让上层知道「这次是语义近似，不是真采样」——绝不假装参数生效。
 *
 * 纯函数：不读文件、不碰配置、不发请求。读配置是 config.mjs 的事，发送是 chatUpstream.mjs 的事。
 */

/** 参数合法区间（越界一律夹紧，不报错——用户拖滑块不该被 400 拦住）。 */
export const TOOL_PARAM_RANGES = Object.freeze({
  temperature: Object.freeze({ min: 0, max: 2, step: 0.05, kind: 'number', label: '温度' }),
  maxTokens: Object.freeze({ min: 64, max: 32000, step: 1, kind: 'integer', label: '字数上限' }),
  topP: Object.freeze({ min: 0.01, max: 1, step: 0.01, kind: 'number', label: '核采样' }),
  presencePenalty: Object.freeze({ min: -2, max: 2, step: 0.1, kind: 'number', label: '话题新鲜度' }),
  frequencyPenalty: Object.freeze({ min: -2, max: 2, step: 0.1, kind: 'number', label: '重复抑制' })
})

export const TOOL_PARAM_KEYS = Object.freeze(Object.keys(TOOL_PARAM_RANGES))

/** 没有 toolId 的老调用（provider 短任务等）兜底：与改动前的 chatCompleteViaUpstream 默认值一致。 */
export const DEFAULT_TOOL_PARAMS = Object.freeze({ temperature: 0.7, maxTokens: 1500 })

/**
 * 工具目录：产品内所有直连模型补全的创作工具，一支笔一条。
 * defaults 是**套件默认**（第 ① 层），改这里等于改全套件的手感，须连带改测试。
 * enginePinned 是「引擎自己按窗口钉死的键」——这类键用户改不了（改了也会被调用点盖回），
 *   所以写侧直接拒收、设置页不摆滑块。OS-146：界面上出现的每个设置项必须有真实消费者。
 * channelNote 是通道降级说明，给设置页与 MCP 声明用——agent 要知道「这条路调不细」。
 */
export const CRAFT_TOOL_CATALOG = Object.freeze({
  'deduce.prose': Object.freeze({
    id: 'deduce.prose',
    label: '推演 · 拍级正文',
    group: '推演',
    what: '把拍板的行动写成 200–400 字小说正文（叙述体，对玩家称「你」）',
    defaults: Object.freeze({ temperature: 0.7, maxTokens: 1500 }),
    enginePinned: Object.freeze([]),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  }),
  'deduce.draft': Object.freeze({
    id: 'deduce.draft',
    label: '推演 · ✦候选成书草稿',
    group: '推演',
    what: '把一条被采纳的戏剧候选写成可直接进卷的成书叙述体',
    defaults: Object.freeze({ temperature: 0.8, maxTokens: 1600 }),
    enginePinned: Object.freeze([]),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  }),
  'deduce.candidates': Object.freeze({
    id: 'deduce.candidates',
    label: '推演 · 戏剧候选提议器',
    group: '推演',
    what: '给出玩家下一步可执行的分支选项（JSON 数组，回给推演引擎）',
    // 出点子该比写点子热：明确高于成文(0.7)。再往 0.85+ 是 JSON 结构风险区——
    // 提议器要回 JSON，解析失败会静默退成「必然/命运」两层，代价比多样性更贵。
    defaults: Object.freeze({ temperature: 0.8, maxTokens: 400 }),
    // 提议器的字数由 vendor 按轮给（400/500），属结构约束：改小会截断 JSON。
    enginePinned: Object.freeze(['maxTokens']),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  }),
  'roleplay.opening': Object.freeze({
    id: 'roleplay.opening',
    label: '扮演 · 开场',
    group: '扮演',
    what: '多角色分别成文后由主持人收束的一场开场白',
    defaults: Object.freeze({ temperature: 0.9, maxTokens: 700 }),
    // 开场引擎按子调用给字数（主持人裁决 400／角色 500／世界 800／开场 700）。
    enginePinned: Object.freeze(['maxTokens']),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  }),
  'roleplay.turn': Object.freeze({
    id: 'roleplay.turn',
    label: '扮演 · 回合',
    group: '扮演',
    what: '玩家行动之后，主持人裁决＋各角色分别成文的一段推进',
    defaults: Object.freeze({ temperature: 0.85, maxTokens: 600 }),
    enginePinned: Object.freeze(['maxTokens']),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  }),
  'fact.enrich': Object.freeze({
    id: 'fact.enrich',
    label: '富化 · 语义抽取',
    group: '富化',
    what: '从章节切窗里抽结构化事实（JSON），要求逐字对齐原文',
    // 抽事实要冷：低温＋只输出 JSON 的硬约束，宁可少发挥也不能编。
    defaults: Object.freeze({ temperature: 0.4, maxTokens: 2000 }),
    // 富化引擎 12 个窗各自钉字数（1200–5200），改一律截断 JSON。
    enginePinned: Object.freeze(['maxTokens']),
    channelNote: 'CLI/DSH 无采样旋钮：温度以 system 前缀近似'
  })
})

export const CRAFT_TOOL_IDS = Object.freeze(Object.keys(CRAFT_TOOL_CATALOG))

/** 温度档分界线：低于 strict 走保守前缀，高于 free 走放开前缀，中段不加前缀（避免每处都塞指令）。 */
export const TEMPERATURE_BANDS = Object.freeze({ strict: 0.45, free: 0.75 })

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function clampNumber(range, value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  const bounded = Math.min(range.max, Math.max(range.min, number))
  return range.kind === 'integer' ? Math.round(bounded) : Math.round(bounded * 1000) / 1000
}

/** 单值夹紧：非法（非数/NaN）回 null，表示「这个键不要」；越界夹到边界。 */
export function clampToolParam(key, value) {
  const range = TOOL_PARAM_RANGES[key]
  if (!range) return null
  return clampNumber(range, value)
}

/**
 * 单条覆盖规整：只留合法键、值夹紧。返回 { values, dropped }（dropped 是丢掉的键名）。
 * values 为空＝这条覆盖不生效（回目录默认）。
 */
export function normalizeToolParamOverride(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const values = {}
  const dropped = []
  for (const [key, value] of Object.entries(source)) {
    if (!TOOL_PARAM_KEYS.includes(key)) {
      dropped.push(key)
      continue
    }
    const clamped = clampToolParam(key, value)
    if (clamped === null) {
      dropped.push(key)
      continue
    }
    values[key] = clamped
  }
  return { values, dropped }
}

/** 该 tool 里「引擎按窗口钉死、用户改不了」的键。 */
function enginePinnedOf(toolId) {
  const entry = CRAFT_TOOL_CATALOG[toolId]
  return Array.isArray(entry?.enginePinned) ? entry.enginePinned : []
}

/**
 * 整张覆盖表规整：未知 tool id 丢弃（本版消费不了，留着只会误导设置页）；
 * 引擎钉死的键也丢弃（手改配置文件才会走到这条路，写侧本来会拒收）。
 * 返回 { <toolId>: { <param>: number } }，空值条目不落。
 */
export function normalizeToolParamMap(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const out = {}
  for (const [toolId, override] of Object.entries(source)) {
    if (!CRAFT_TOOL_CATALOG[toolId]) continue
    const { values } = normalizeToolParamOverride(override)
    for (const key of enginePinnedOf(toolId)) delete values[key]
    if (Object.keys(values).length) out[toolId] = values
  }
  return out
}

/** 写入前校验：越界夹紧是读侧的事，写侧要拦下明显不对的值（0 以上/以下不论，只拦非数与越界）。 */
export function validateToolParamMap(raw) {
  const errors = []
  if (!isPlainObject(raw)) return [{ field: 'toolParams.tools', message: 'toolParams.tools 必须是对象' }]
  for (const [toolId, override] of Object.entries(raw)) {
    if (override === null) continue // null ＝清除该 tool 的覆盖，回目录默认
    if (!CRAFT_TOOL_CATALOG[toolId]) {
      errors.push({ field: `toolParams.tools.${toolId}`, message: `未知的创作工具：${toolId}（可选：${CRAFT_TOOL_IDS.join('、')}）` })
      continue
    }
    if (!isPlainObject(override)) {
      errors.push({ field: `toolParams.tools.${toolId}`, message: `${toolId} 的参数必须是对象` })
      continue
    }
    const pinned = enginePinnedOf(toolId)
    for (const [key, value] of Object.entries(override)) {
      const field = `toolParams.tools.${toolId}.${key}`
      if (!TOOL_PARAM_KEYS.includes(key)) {
        errors.push({ field, message: `未知参数：${key}（可选：${TOOL_PARAM_KEYS.join('、')}）` })
        continue
      }
      if (pinned.includes(key)) {
        // 这条路调不动：调用方每次都会显式给值，界面摆出来就是假开关。
        errors.push({ field, message: `${toolId} 的 ${key} 由引擎按窗口给定，不可覆盖（本工具可调：${TOOL_PARAM_KEYS.filter((item) => !pinned.includes(item)).join('、')}）` })
        continue
      }
      const range = TOOL_PARAM_RANGES[key]
      const number = Number(value)
      if (!Number.isFinite(number)) {
        errors.push({ field, message: `${key} 必须是数字` })
        continue
      }
      if (number < range.min || number > range.max) {
        errors.push({ field, message: `${key} 必须在 ${range.min}–${range.max} 之间` })
      }
    }
  }
  return errors
}

/**
 * 调用点传参校验（OS-283 P2）：端点与 MCP 收 `params` 时用它。
 *
 * 与 `validateToolParamMap` 的差别：这里已经知道是哪支笔，不必再验 toolId；field 直接写
 * `params.<key>`，报错能指到请求体那一格。
 *
 * 为什么写侧拒收而不是悄悄夹紧：调用点传参是**一次性**的，作者看不到结果里的夹紧痕迹；
 * 传 12 却拿到 2，agent 会以为自己调过了。所以越界/未知键/引擎钉死的键一律拒收，
 * 只有配置文件（作者手改）与套件声明走夹紧那条路。
 *
 * @returns {{field: string, message: string}[]} 空数组＝可以放行
 */
export function validateCallSiteParams(toolId, raw) {
  if (raw === undefined || raw === null) return []
  const entry = CRAFT_TOOL_CATALOG[toolId]
  if (!entry) return [{ field: 'params', message: `未知的创作工具：${toolId}` }]
  if (!isPlainObject(raw)) return [{ field: 'params', message: 'params 必须是对象，形如 { temperature: 0.9 }' }]
  const pinned = enginePinnedOf(toolId)
  const tunable = TOOL_PARAM_KEYS.filter((key) => !pinned.includes(key))
  const errors = []
  for (const [key, value] of Object.entries(raw)) {
    const field = `params.${key}`
    if (!TOOL_PARAM_KEYS.includes(key)) {
      errors.push({ field, message: `未知参数：${key}（这支笔可传：${tunable.join('、')}）` })
      continue
    }
    if (pinned.includes(key)) {
      // 这支笔的该键由引擎按窗口给：调用点传了也会被显式实参盖回去，收下就是骗人。
      errors.push({ field, message: `${toolId} 的 ${key} 由引擎按窗口给定，调用点也盖不动；这支笔可传：${tunable.join('、')}` })
      continue
    }
    const range = TOOL_PARAM_RANGES[key]
    const number = Number(value)
    if (!Number.isFinite(number)) {
      errors.push({ field, message: `${key} 必须是数字` })
      continue
    }
    if (number < range.min || number > range.max) {
      errors.push({ field, message: `${key} 必须在 ${range.min}–${range.max} 之间` })
    }
  }
  return errors
}

/**
 * 把「各套件声明的参数」合成一层：逐键合并，冲突如实报（不静默吞）。
 *
 * 入参是 protocol/suiteToolParams.mjs 的 `declarations`（按装载顺序：内置目录在前、本机在后）。
 * 合并规则：
 *   · 未知 tool id / 未知键 / 引擎钉死的键，用 normalizeToolParamMap 直接丢（与用户层同口径）；
 *   · 越界值夹紧——这是读侧，套件是别人写的包，夹紧比拒载更合适，但要留 warning 让人看见；
 *   · 两个套件给同一支笔的同一个键写了不同值＝冲突，按装载顺序取后者并留 warning，
 *     不假装它们能共存（作者改了哪个包、为什么没生效，靠这条 warning 才查得到）。
 *
 * @returns {{tools: object, sources: object, warnings: object[]}}
 *   tools    —— { <toolId>: { <param>: number } }，可直接挂到 upstream.suiteToolParams
 *   sources  —— { <toolId>: { <param>: suiteId } }，供覆盖链溯源写 `suite:<id>`
 */
export function mergeSuiteToolParams(declarations = []) {
  const tools = {}
  const sources = {}
  const warnings = []
  for (const declaration of Array.isArray(declarations) ? declarations : []) {
    const suiteId = String(declaration?.id ?? '').trim()
    if (!suiteId) continue
    const params = isPlainObject(declaration?.params) ? declaration.params : {}
    const errors = validateToolParamMap(params)
    if (errors.length) {
      // 不整块丢弃：合法的那几支笔照常生效（读侧夹紧），坏的那几处逐条报出来。
      warnings.push({
        code: 'SUITE_TOOL_PARAMS_INVALID',
        suiteId,
        message: `套件 ${suiteId} 的创作工具参数有 ${errors.length} 处不合法：${errors.map((item) => `${item.field}：${item.message}`).join('；')}`
      })
    }
    for (const [toolId, values] of Object.entries(normalizeToolParamMap(params))) {
      const merged = { ...(tools[toolId] ?? {}) }
      const owners = { ...(sources[toolId] ?? {}) }
      for (const [key, value] of Object.entries(values)) {
        const previous = owners[key]
        if (previous && previous !== suiteId && merged[key] !== value) {
          warnings.push({
            code: 'SUITE_TOOL_PARAMS_CONFLICT',
            suiteId,
            message: `${toolId}.${key}：套件 ${previous} 声明 ${merged[key]}，套件 ${suiteId} 声明 ${value}——按装载顺序取后者`
          })
        }
        merged[key] = value
        owners[key] = suiteId
      }
      tools[toolId] = merged
      sources[toolId] = owners
    }
  }
  return { tools, sources, warnings }
}

/**
 * 四层覆盖链求值：目录默认 ← 套件声明 ← 用户全局 ← 调用点传参。
 * upstream 只用来取两层上游的值（套件声明 `suiteToolParams` 与用户覆盖 `toolParams`）——
 * 上游解析时把这些挂上去，调用点因此不必知道配置在哪、套件在哪。
 */
export function resolveToolParams({ toolId = '', upstream = null, callSite = {} } = {}) {
  const entry = CRAFT_TOOL_CATALOG[toolId] ?? null
  const values = { ...(entry ? entry.defaults : DEFAULT_TOOL_PARAMS) }
  const sources = {}
  for (const key of Object.keys(values)) sources[key] = 'catalog'
  const pinned = enginePinnedOf(toolId)

  // ①.5 套件声明层：套件自带的手感，盖产品兜底、让位给作者。
  const suiteTools = isPlainObject(upstream?.suiteToolParams?.tools) ? upstream.suiteToolParams.tools : {}
  const suiteOwners = isPlainObject(upstream?.suiteToolParams?.sources) ? upstream.suiteToolParams.sources : {}
  for (const [key, value] of Object.entries(normalizeToolParamOverride(suiteTools[toolId]).values)) {
    if (pinned.includes(key)) continue
    values[key] = value
    sources[key] = `suite:${String(suiteOwners[toolId]?.[key] ?? '?')}`
  }

  const userMap = isPlainObject(upstream?.toolParams) ? upstream.toolParams : {}
  const userOverride = isPlainObject(userMap[toolId]) ? userMap[toolId] : {}
  for (const [key, value] of Object.entries(normalizeToolParamOverride(userOverride).values)) {
    // 引擎钉死的键用户层不生效——调用点每次都会显式给值，摆个滑块只是骗人。
    if (pinned.includes(key)) continue
    values[key] = value
    sources[key] = 'user'
  }

  const callOverride = normalizeToolParamOverride(isPlainObject(callSite) ? callSite : {})
  for (const [key, value] of Object.entries(callOverride.values)) {
    values[key] = value
    sources[key] = 'callSite'
  }

  return { toolId, values, sources }
}

/**
 * 通道能力差异：无采样旋钮的通道把温度意图翻成语义指令。
 * 返回 { band, systemPrefix, reasoningEffort, emulated, note }——
 * emulated=true 表示「参数没真发出去」；中段温度不做近似（不加前缀、不指定档位），
 * 也不谎称近似过——note 会如实写明。
 */
export function channelDirective({ channel = 'http', temperature = DEFAULT_TOOL_PARAMS.temperature } = {}) {
  if (channel === 'http') return { band: 'native', systemPrefix: '', reasoningEffort: '', emulated: false, note: '' }
  const value = Number.isFinite(Number(temperature)) ? Number(temperature) : DEFAULT_TOOL_PARAMS.temperature
  const strict = value < TEMPERATURE_BANDS.strict
  const free = value >= TEMPERATURE_BANDS.free
  const band = strict ? 'strict' : free ? 'free' : 'mid'
  const systemPrefix = strict
    ? '【采样档：保守】严格遵循上面给定的结构与事实，只做必要措辞；不新增情节与细节、不扩写、不换叙述视角。'
    : free
      ? '【采样档：放开】表达可以更放开：允许意外的比喻、口吻与节奏变化、更锋利的措辞；不要为了稳妥把话写平。'
      : ''
  // 推理档位：要冷（结构化/抽事实）＝多想一步；要热（创作）＝少想多写，别把句子推平。
  const reasoningEffort = channel === 'dsh-cli' ? (strict ? 'high' : free ? 'low' : '') : ''
  const note = channel === 'dsh-cli'
    ? band === 'mid'
      ? 'DSH 通道无温度参数：本次温度档在中段，未指定推理档位'
      : 'DSH 通道无温度参数：以 system 前缀＋reasoningEffort 近似'
    : band === 'mid'
      ? 'CLI 通道只认 model：本次温度档在中段，未做语义近似；字数上限不生效'
      : 'CLI 通道只认 model：温度以 system 前缀近似，字数上限不生效'
  return { band, systemPrefix, reasoningEffort, emulated: true, note }
}

/** 设置页/MCP 用的公开目录：给渲染要的全套形状（默认值、区间、哪些键用户能调）。 */
export function toolCatalogPublic() {
  return CRAFT_TOOL_IDS.map((id) => {
    const entry = CRAFT_TOOL_CATALOG[id]
    const pinned = enginePinnedOf(id)
    return {
      id,
      label: entry.label,
      group: entry.group,
      what: entry.what,
      channelNote: entry.channelNote,
      defaults: { ...entry.defaults },
      enginePinned: [...pinned],
      // 只摆有真实消费者的键：被引擎钉死的键不进可调清单（OS-146）。
      userTunable: TOOL_PARAM_KEYS.filter((key) => !pinned.includes(key)),
      ranges: Object.fromEntries(TOOL_PARAM_KEYS.map((key) => [key, { ...TOOL_PARAM_RANGES[key] }]))
    }
  })
}
