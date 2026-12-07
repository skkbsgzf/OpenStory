/** 三层候选生成（M1-a）：必然▮（世界事实确定性推导）／命运⚙（2d6 剧情检定）／戏剧✦（LlmPort 提议）。
 * 每候选带来源徽章；全部过一致性筛（引用未知实体＝与已确认世界矛盾，候选层确定性拒——端点固定路径自由）。
 * P-WIRE：筛子有两档——世界级（实体存在）与视角级（POV 此刻是否知晓，见 sceneContext.js）。
 * OS-268：候选五轴 `{ function, clockEffects, ledgerWrites, characterDelta, cost }`；
 * 被筛候选落 `state.log`（kind='screen-rejected'，tier=world|pov|author，每拍 ≤8 条）——幽灵边唯一数据源。 */
import { getFact } from './factPort.mjs'
import { spendAi, pushScreenRejected, SCREEN_REJECT_LIMIT_PER_ROUND } from './sessionState.mjs'
import { buildSceneContext, refsWithinKnown, visibleNamesOf } from './sceneContext.mjs'
import defaultRules from '../../../../suites/deduce-rules/rules.json' with { type: 'json' }

/* ---------- OS-270：推演 ✦ 知识通道（考据段＝引用，不是转述答案） ---------- */

/** 装载期注入：经 handlerFor 分派 knowledgeAsk 的宿主适配（deduce/index.mjs 注入）。 */
let knowledgeAskHandle = null
export function setKnowledgeAskHandle(ask = null) {
  knowledgeAskHandle = typeof ask === 'function' ? ask : null
}
function knowledgeAsk() { return knowledgeAskHandle }

/** 考据段条数上限（可溯源引用，宁少不滥）。 */
export const RESEARCH_BRIEF_LIMIT = 3
/** ✦ 简报字符预算：超限先砍考据段，再砍 factPack 的非事实装饰。 */
export const BRIEF_MAX_CHARS = 1400
/** 考据场景判定词：官礼/考据类（世界书考据标记由 seedPrompt / 实体名透传进来）。 */
const RESEARCH_HINTS = Object.freeze(['考据', '典故', '形制', '诰命', '封号', '朝仪', '礼制', '官制'])

/**
 * 考据段：只从 citations/evidence 取「命中文档段＋引用形态」，绝不带 answer 转述。
 * 每条 = { index, title, documentRef, libraryId, contentRevision, quote }，
 * quote 来自 evidence.body（检索命中的原文段），按 (库, 文档, 段) 去重。
 */
export function researchBriefOf(result = {}, limit = RESEARCH_BRIEF_LIMIT) {
  const citations = Array.isArray(result?.citations) ? result.citations : []
  const evidence = Array.isArray(result?.evidence) ? result.evidence : []
  // 按 (库, 文档) 去重：citations 带 chunkId 而 evidence 不一定带，按三段键会把同一处
  // 命中算成两条；考据段宁少不滥，同文档只留一条，quote 取检索命中的原文段。
  const keyOf = (item) => [
    String(item?.libraryId ?? '').trim(),
    String(item?.documentRef ?? item?.ref ?? '').trim()
  ].join('\u0000')
  const items = new Map()
  for (const entry of citations) {
    const key = keyOf(entry)
    items.set(key, {
      index: Number(entry?.index) || 0,
      title: String(entry?.title ?? '').trim() || String(entry?.documentRef ?? '').trim() || '未命名文档',
      documentRef: String(entry?.documentRef ?? '').trim(),
      libraryId: String(entry?.libraryId ?? '').trim(),
      contentRevision: String(entry?.contentRevision ?? '').trim(),
      quote: ''
    })
  }
  for (const entry of evidence) {
    const key = keyOf(entry)
    const quote = String(entry?.body ?? entry?.text ?? entry?.quote ?? entry?.snippet ?? '').trim().slice(0, 600)
    const hit = items.get(key)
    if (hit) { if (quote && !hit.quote) hit.quote = quote; continue }
    if (!quote) continue
    items.set(key, {
      index: Number(entry?.index) || 0,
      title: String(entry?.title ?? '').trim() || String(entry?.documentRef ?? '').trim() || '未命名文档',
      documentRef: String(entry?.documentRef ?? '').trim(),
      libraryId: String(entry?.libraryId ?? '').trim(),
      contentRevision: String(entry?.contentRevision ?? '').trim(),
      quote
    })
  }
  return [...items.values()].slice(0, Math.max(0, limit))
}

/** 考据问的生成规则写死：POV 可见实体/规则名（≤3）＋场景锚定（≤60 字）。 */
export function buildResearchQuestion({ sceneContext = {}, seedPrompt = '' } = {}) {
  const names = [
    ...(Array.isArray(sceneContext?.present) ? sceneContext.present.map((item) => item?.name ?? item) : []),
    ...(Array.isArray(sceneContext?.rules) ? sceneContext.rules.map((item) => item?.name ?? item) : [])
  ].map((name) => String(name ?? '').trim()).filter(Boolean)
  const anchor = String(seedPrompt ?? '').trim().slice(0, 60)
  const top = [...new Set(names)].slice(0, 3).join('、')
  return `${top ? `${top}相关` : '本场景'}官礼、形制与典故有什么可考据的出处？${anchor ? ` 场景锚定：${anchor}` : ''}`
}

/** 官礼/考据类场景判定：确定性词面匹配，不调模型。 */
export function needsResearch({ sceneContext = {}, seedPrompt = '' } = {}) {
  const names = [
    ...(Array.isArray(sceneContext?.present) ? sceneContext.present.map((item) => item?.name ?? item) : []),
    ...(Array.isArray(sceneContext?.rules) ? sceneContext.rules.map((item) => item?.name ?? item) : [])
  ].map((name) => String(name ?? '').trim())
  return RESEARCH_HINTS.some((word) => [...names, String(seedPrompt ?? '')].join(' ').includes(word))
}

/**
 * 简报预算：先砍考据段，factPack 完整保留；只有 factPack 自身仍超预算时才裁其
 * 「叙述性装饰」（recentEvents/fixedEndpoints/present/rules/openHooks 的条数），
 * 实体名与悬念 id 本体不丢。返回 { brief, researchKept, factPackKept, clipped }。
 */
export function composeBrief({ factPack = {}, research = null, maxChars = BRIEF_MAX_CHARS } = {}) {
  const withResearch = research ? { ...factPack, research } : { ...factPack }
  if (JSON.stringify(withResearch).length <= maxChars) {
    return { brief: withResearch, researchKept: Boolean(research), factPackKept: true, clipped: false }
  }
  // 第一刀：砍考据段——fact 素材优先级高于外部考据。
  if (research) {
    const plain = { ...factPack }
    if (JSON.stringify(plain).length <= maxChars) {
      return { brief: plain, researchKept: false, factPackKept: true, clipped: true }
    }
    // 第二刀：factPack 本身仍超预算——只裁装饰，不裁实体/悬念本体。
    const trimmed = { ...plain }
    if (Array.isArray(trimmed.recentEvents)) trimmed.recentEvents = trimmed.recentEvents.slice(0, 1).map((line) => String(line ?? '').slice(0, 40))
    if (Array.isArray(trimmed.fixedEndpoints)) trimmed.fixedEndpoints = trimmed.fixedEndpoints.slice(0, 2)
    if (Array.isArray(trimmed.present)) trimmed.present = trimmed.present.slice(0, 4)
    if (Array.isArray(trimmed.rules)) trimmed.rules = trimmed.rules.slice(0, 3)
    if (Array.isArray(trimmed.openHooks)) trimmed.openHooks = trimmed.openHooks.slice(0, 2)
    return { brief: trimmed, researchKept: false, factPackKept: false, clipped: true }
  }
  return { brief: withResearch, researchKept: false, factPackKept: false, clipped: true }
}

/** 调一次知识库取考据段；不可用时回类型化降级信封，不静默成「没有这格」。 */
export async function researchSectionOf({ root, sceneContext, seedPrompt = '' } = {}) {
  const ask = knowledgeAsk()
  if (!ask || !root) {
    return { status: 'unavailable', reason: 'KNOWLEDGE_UNAVAILABLE', note: '无考据（知识库端点未接入）', items: [], error: { code: 'KNOWLEDGE_UNAVAILABLE', message: '知识库端点未接入' } }
  }
  if (!needsResearch({ sceneContext, seedPrompt })) return { status: 'not-needed', note: '', items: [] }
  const question = buildResearchQuestion({ sceneContext, seedPrompt })
  let result
  try {
    result = await ask(root, { query: question, scope: 'global', wait: true })
  } catch (error) {
    result = { ok: false, code: String(error?.code || 'PLUGIN_DEGRADED'), message: String(error?.message || error) }
  }
  if (!result?.ok) {
    const code = String(result?.code || 'PLUGIN_DEGRADED')
    return {
      status: 'unavailable', reason: code, items: [],
      note: `无考据（${code}）`,
      error: { code, message: String(result?.message || '知识库问答失败') }
    }
  }
  const items = researchBriefOf(result)
  if (!items.length) return { status: 'no-evidence', question, items: [], note: '无考据（知识库无相关依据）' }
  return { status: 'ok', question, items, note: '' }
}
/**
 * 游玩 / 推演提议用的 system prompt（双叙述纪律的「游玩侧」常量）。
 * 这是主持问答 / 候选提议体：提议剧情走向、输出候选 JSON，面向推演会话，
 * 不是小说叙述体。成书渲染走 turnProse.mjs 的 DEDUCE_PROSE_SYSTEM，
 * 两者绝不共用、绝不拼接（fact-render.test.mjs 断言两常量互不等）。
 *
 * OS-268 提议器 v2：proposals schema 扩 function/cost/reveals；「功能配方」段 OS-273 起
 * 由近 N 拍功能分布自动算出，只是建议——不硬限候选数、不替作者选。
 */
export const DEDUCE_DRAMA_SYSTEM_PROMPT = '你是剧情推演提议器。基于事实包提出候选剧情走向，输出 JSON：{"proposals":[{"text":"一句话走向","refs":["涉及的已有实体名"],"function":"推进|转折|揭示|压制|缓冲|铺垫|人物","cost":"这一步要付出的代价，没有就空串","reveals":["已埋悬念的 id 或名字（仅揭示/铺垫用）"]}]}。refs 只能引用事实包里存在的实体；function 必须从给定枚举里单选；reveals 只能指向事实包里已存在的悬念条目。本拍功能配方段：下方「本拍功能配方」由近五拍功能分布算出，只是建议权重，不强制、不替作者选，请按局面自然分配功能。OS-270 考据纪律：简报「考据段」只给命中文档与引用（[来源：文档名]），不是可转述的答案——官礼/考据类场景的 ✦ 候选须在文本内带【考据：文档名】来源徽章，只写有出处的说法；简报标「无考据」时须写「（无考据）」，不许凭记忆补考据。'

/** 台面五种戏剧功能（词表唯一真源在 fact.domain；句柄没给时退回同一枚举字面量）。 */
export function dramaticFunctions() {
  try {
    const list = getFact()?.DRAMATIC_FUNCTIONS
    if (Array.isArray(list) && list.length) return list
  } catch { /* 句柄未注入时用本地同值枚举（测试直调） */ }
  return ['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物']
}

function functionOf(value) {
  const text = String(value ?? '').trim()
  return text || '推进'
}

/** 候选五轴（OS-268）：function 单选＋clockEffects/ledgerWrites/characterDelta/cost。
 * 五轴全部有默认值；调用方（三层生成与提议器）用它们补全缺省，非模型给的候选也带齐。 */
function withAxes(candidate, { functionTag = '推进', cost = '', clockEffects = [], ledgerWrites = [], characterDelta = null } = {}) {
  return {
    ...candidate,
    function: functionTag,
    clockEffects: Array.isArray(clockEffects) ? clockEffects : [],
    ledgerWrites: Array.isArray(ledgerWrites) ? ledgerWrites : [],
    characterDelta: characterDelta && typeof characterDelta === 'object' ? characterDelta : null,
    cost: String(cost ?? '').trim()
  }
}



/** 种子化 PRNG（mulberry32）——2d6 可复现（重掷＝换 seed）。 */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function normalizeDeduceRules(raw = defaultRules) {
  const dice = raw?.dice ?? {}
  const limits = raw?.limits ?? {}
  const positive = (value, label) => {
    if (!Number.isInteger(value) || value < 1) throw new TypeError(`推演规则 ${label} 必须是正整数`)
    return value
  }
  // OS-268：录好的骰点（确定性重放用）——dice.script 是 [[a,b], …]，按拍序取用；
  // 不给就走种子化 PRNG，生产默认零变化。
  const script = Array.isArray(dice.script)
    ? dice.script
      .filter((pair) => Array.isArray(pair) && pair.length >= 1)
      .map((pair) => Object.freeze(pair.map((n) => Number(n)).filter((n) => Number.isFinite(n))))
    : []
  return Object.freeze({
    dice: Object.freeze({
      count: positive(dice.count, 'dice.count'),
      sides: positive(dice.sides, 'dice.sides'),
      successThreshold: positive(dice.successThreshold, 'dice.successThreshold'),
      label: String(dice.label || `${dice.count}d${dice.sides}`),
      ...(script.length ? { script: Object.freeze(script) } : {})
    }),
    limits: Object.freeze({
      necessity: positive(limits.necessity, 'limits.necessity'),
      fate: positive(limits.fate, 'limits.fate'),
      drama: positive(limits.drama, 'limits.drama'),
      mixed: positive(limits.mixed, 'limits.mixed'),
      minimum: positive(limits.minimum, 'limits.minimum')
    })
  })
}

/** 骰点：有录好的 script[index] 就用录好的，否则走 rng。index 由拍号决定（同拍同点，可复算）。 */
export function roll2d6(rng, rules = defaultRules, index = null) {
  const normalized = normalizeDeduceRules(rules)
  const scripted = Number.isInteger(index) ? normalized.dice.script?.[index] : null
  const rolls = scripted && scripted.length
    ? Array.from({ length: normalized.dice.count }, (_, i) => Number(scripted[i] ?? scripted[scripted.length - 1] ?? 1))
    : Array.from({ length: normalized.dice.count }, () => 1 + Math.floor(rng() * normalized.dice.sides))
  const sum = rolls.reduce((total, value) => total + value, 0)
  return {
    a: rolls[0], b: rolls[1] ?? 0, sum, success: sum >= normalized.dice.successThreshold,
    ...(normalized.dice.count === 2 ? {} : { rolls })
  }
}

function knownNames(entries) {
  const index = getFact().createAliasIndex(Array.isArray(entries) ? entries : [])
  const names = new Set()
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry && entry.name) names.add(entry.name)
  }
  for (const alias of index.aliases ?? []) names.add(alias)
  return names
}

/** 一致性筛：候选引用的实体必须存在于已确认世界（否则拒——引用未知＝矛盾）。
 *  返回 { ok, tier, reason }——OS-268：拒收要落档（world 档），不再筛掉即丢。 */
function screen(candidate, known) {
  for (const ref of candidate.refs ?? []) {
    if (!known.has(ref)) {
      return { ok: false, tier: 'world', reason: `世界级拒：引用了世界里不存在的实体「${ref}」` }
    }
  }
  return { ok: true }
}

/** L-必然▮：rules/events 槽位里生效的世界事实确定性推导（直接 adopted——世界自己在推进）。 */
export function necessityCandidates(entries, limit = 2) {
  const out = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry?.layer !== 'worldview') continue
    if (entry.slot !== 'rules' && entry.slot !== 'events') continue
    if (entry.status !== 'adopted') continue
    out.push(withAxes({
      id: `necessity-${entry.id}`,
      source: '必然', badge: '▮',
      text: `${entry.name}——${entry.definition ?? '世界规则在推进'}`,
      adopted: true, proposed: false,
      refs: [entry.name]
    }, { functionTag: '推进' }))
    if (out.length >= limit) break
  }
  return out
}

/** OS-279：负债催收候选的稳态上限（占总候选名额的比例，向下取整，至少 1）。 */
export const DEBT_COLLECT_RATIO = 0.34
/** OS-279：催收候选的文本模板——点明「旧账 + 悬龄」，作者一眼看得出这是在收债。 */
export function debtCollectText(item) {
  const name = String(item?.name ?? '').trim() || '那件旧事'
  const unit = item?.metric === 'chapter' ? '章' : '拍'
  const age = Number.isInteger(item?.age) ? item.age : null
  return age !== null
    ? `揭破「${name}」——这笔账已经悬了 ${age} ${unit}，再不收读者就当作者忘了`
    : `揭破「${name}」——这笔旧账该有个说法了`
}

/**
 * OS-279 回收侧候选：从负债表勾出「已超期」的伏笔，物化成「揭示」候选。
 *
 * 这是负债表进推演的唯一入口，且必须**物化**而不是只喂简报：
 *   简报只影响模型愿不愿意写；候选层才是作者真正能选的东西。
 *   伏笔要能被收，账本上的债就必须自己长成一条能点的选项。
 * 纪律：
 *   - 只产出「揭示」，不产出「铺垫」（回收侧不种新债）；
 *   - 目标必须是账本里真实存在的 id（Settle 侧还有一道挂靠护栏）；
 *   - 稳态上限：占本拍名额约三分之一，不让收债把推进/转折挤没。
 */
export function debtCandidates(debtLedger = null, { limit = 2 } = {}) {
  const due = Array.isArray(debtLedger?.due) ? debtLedger.due : []
  const items = Array.isArray(debtLedger?.items) ? debtLedger.items : []
  const byId = new Map(items.map((item) => [item.id, item]))
  const out = []
  for (const debt of due) {
    const item = byId.get(debt?.id)
    if (!item) continue
    out.push(withAxes({
      id: `debt-${item.id}`,
      source: '负债', badge: '债',
      text: debtCollectText(item),
      adopted: true, proposed: false,
      refs: [],
      reveals: [item.id]
    }, { functionTag: '揭示' }))
    if (out.length >= Math.max(1, limit)) break
  }
  return out
}

/** L-命运⚙：2d6 剧情检定（结算确定、结果真不确定；骰点 trace 全留）。 */
export function fateCandidates(state, rng, limit = 1, rules = defaultRules) {
  const normalized = normalizeDeduceRules(rules)
  const out = []
  for (let i = 0; i < limit; i++) {
    // OS-268：拍号进骰点索引——录好的骰点按拍序对位（同拍同点，重放可复算）。
    const trace = roll2d6(rng, normalized, Number.isInteger(state?.round) ? state.round - 1 + i : null)
    const diceText = trace.rolls ? trace.rolls.join('+') : `${trace.a}+${trace.b}`
    out.push(withAxes({
      id: `fate-${state.round}-${i}`,
      source: '命运', badge: '⚙',
      text: `剧情检定 ${normalized.dice.label}=${diceText}=${trace.sum}：${trace.success ? '顺遂' : '受阻'}`,
      adopted: true, proposed: false,
      trace: { ...trace, ...(normalized.dice.count === 2 && normalized.dice.label === '2d6' ? {} : { label: normalized.dice.label, rolls: trace.rolls }) }, refs: []
    }, { functionTag: '推进' }))
  }
  return out
}

/** 功能配方段：本拍请求的功能分布。空＝不指定（OS-268 占位，OS-273 起自动算）。 */
export function recipeText(recipe = {}) {
  const entries = Object.entries(recipe ?? {}).filter(([, weight]) => Number(weight) > 0)
  if (!entries.length) return '（本拍未指定功能配方——按局面自然推进，功能自选）'
  return entries.map(([fn, weight]) => `${fn}×${Number(weight)}`).join('、')
}

/* ---------- OS-273：节奏调节配方（纯函数；词表只有 OS-268 的七功能枚举） ---------- */

/** 近 N 拍窗口与「同类过密」阈值——常量起步，不落设置页、不持久化。 */
export const RECIPE_WINDOW = 5
export const RECIPE_COUNTER_THRESHOLD = 3
/** 对冲映射只列需要纠偏的两类：连续铺垫过密→转折、压制过久→缓冲。 */
const RECIPE_COUNTERS = Object.freeze({ 铺垫: '转折', 压制: '缓冲' })

/** 近 N 拍功能分布：喂字符串数组或 settle 日志行（读 item.function），只数枚举内的功能。
 *  纯函数——不读 state、不碰文件；functions 缺省取 OS-268 的唯一枚举。 */
export function functionDistribution(recent = [], options = {}) {
  const window = Number.isInteger(options.window) && options.window > 0 ? options.window : RECIPE_WINDOW
  const functions = Array.isArray(options.functions) && options.functions.length ? options.functions : dramaticFunctions()
  const counts = Object.fromEntries(functions.map((fn) => [fn, 0]))
  for (const item of (Array.isArray(recent) ? recent : []).slice(-window)) {
    const fn = typeof item === 'string' ? item.trim() : String(item?.function ?? '').trim()
    if (Object.prototype.hasOwnProperty.call(counts, fn)) counts[fn] += 1
  }
  return counts
}

/** 分布 → 下一拍配方建议：同类 ≥3 推对冲功能（权重 1）；正常分布空对象。
 *  只是建议——调用方绝不据此过滤候选、不改 limit。 */
export function computeFunctionRecipe(distribution = {}, options = {}) {
  const functions = Array.isArray(options.functions) && options.functions.length ? options.functions : dramaticFunctions()
  const threshold = Number.isInteger(options.threshold) && options.threshold > 0 ? options.threshold : RECIPE_COUNTER_THRESHOLD
  const recipe = {}
  for (const [source, target] of Object.entries(RECIPE_COUNTERS)) {
    // 同源守卫：source 也必须仍在该词表里，否则词表演进后配方会静默失效。
    if (!functions.includes(source) || !functions.includes(target)) continue
    if (Number(distribution?.[source] ?? 0) >= threshold) recipe[target] = 1
  }
  return recipe
}

/** 一步到位：日志 → { distribution, recipe }（引擎调用点用；纯函数，直接喂对象即可测）。 */
export function recentFunctionRecipe(log = [], options = {}) {
  const distribution = functionDistribution(log, options)
  return { distribution, recipe: computeFunctionRecipe(distribution, options) }
}

/** L-戏剧✦：LlmPort 基于事实包提议（proposed——作者选了才转正）。预算耗尽/端口缺失/解析失败→隔离返回空。
 * P-WIRE：简报只给 POV 此刻可用的东西（sceneContext），不给整本世界书的目录。
 * OS-268 提议器 v2：schema 扩 function/cost/reveals；拒收规则（function 不在枚举、
 * reveals 指向不存在的 hypothesis、refs 含未知实体）拒收该条并留痕（reason 进 rejected）。 */
export async function dramaCandidates({ state, pov, llmPort, seedPrompt, limit = 2, sceneContext = null, known = null, aliasIndex = null, root = '' } = {}) {
  if (!llmPort || typeof llmPort.complete !== 'function') return { candidates: [], rejected: [] }
  if (state.aiActionsLeft <= 0) return { candidates: [], rejected: [] }
  const hooks = (sceneContext?.openHypotheses ?? [])
  // OS-270：考据段经端点分派取「命中文档段＋引用」；不可用照常出 ✦，只是带「无考据」标注。
  const research = await researchSectionOf({ root, sceneContext, seedPrompt })
  const factPack = {
    pov,
    round: state.round,
    // P-WIRE：简报里给的是「POV 此刻可用的东西」，不是整个世界的目录。
    // 悬置伏笔一并喂进去——戏剧层最擅长的就是在已埋的钩子上加码，而不是另起一条线。
    present: (sceneContext?.present ?? []).slice(0, 6).map((item) => item.name),
    locations: (sceneContext?.locations ?? []).slice(0, 4),
    rules: (sceneContext?.rules ?? []).map((item) => item.name).slice(0, 5),
    openHooks: hooks.slice(0, 3).map((item) => item.definition || item.name),
    // OS-268：揭示目标只认简报里列出的已埋悬念（id 与名字都给，模型照抄）。
    hypothesisIds: hooks.slice(0, 3).map((item) => ({ id: item.id, name: item.name })),
    functionRecipe: recipeText(state.functionRecipe),
    // P-M5 换视角重演：先跑视角已确认的拍是固定端点——后跑视角只能换路径，不能改写结果。
    ...(Array.isArray(state.replayEndpoints) && state.replayEndpoints.length
      ? { fixedEndpoints: state.replayEndpoints.slice(0, 6).map((item) => `第${item.round ?? '?'}拍：${item.text}`) }
      : {}),
    recentEvents: state.log.filter((l) => l.kind === 'settle').slice(-3).map((l) => l.text ?? '')
  }
  // 预算：先砍考据段，factPack 完整保留（fact 素材优先级高于外部考据）。
  const composed = composeBrief({ factPack, research })
  const brief = JSON.stringify(composed.brief)
  const spend = spendAi(state, 1)
  if (spend === 0) return { candidates: [], rejected: [], research }
  try {
    const answer = await llmPort.complete({
      system: DEDUCE_DRAMA_SYSTEM_PROMPT + '最多 ' + limit + ' 条。' + (seedPrompt ? `\n锚定：${seedPrompt}` : '') + `\n本拍功能配方：${recipeText(state.functionRecipe)}\n事实包简报：${brief}` + (research?.note ? `\n考据状态：${research.note}` : ''),
      maxTokens: 500
    })
    const match = /\{[\s\S]*\}/.exec(String(answer?.text ?? ''))
    if (!match) return { candidates: [], rejected: [], research }
    const parsed = JSON.parse(match[0])
    // spendAi 已扣预算：模型调用之后才判预算只在调用前有意义，这里不再二次扣。
    // OS-268：不先按 limit 切——被拒收的条目不占名额，合格条数到达 limit 才停（坏条目不能挤掉好条目）。
    const proposes = Array.isArray(parsed?.proposals) ? parsed.proposals.slice(0, Math.max(limit * 3, limit)) : []
    const functions = dramaticFunctions()
    const hookIds = new Set(hooks.map((item) => String(item?.id ?? '').trim()).filter(Boolean))
    const hookNames = new Set(hooks.map((item) => String(item?.name ?? '').trim()).filter(Boolean))
    const knownSet = known instanceof Set ? known : null
    const canon = (name) => (aliasIndex?.resolve ? aliasIndex.resolve(name) : String(name ?? '').trim())
    const candidates = []
    const rejected = []
    for (let i = 0; i < proposes.length; i += 1) {
      if (candidates.length >= limit) break
      const item = proposes[i]
      const text = String(item?.text ?? '').slice(0, 120)
      // OS-268 返工：空文本只拒收这一条并留痕——不能 return 掉整层候选
      // （循环体内 return 会让已收的合格候选与拒收留痕全丢）。
      if (!text.trim()) {
        rejected.push({ tier: 'world', text, reason: '提议器拒收：text 为空' })
        continue
      }
      const fn = String(item?.function ?? '').trim()
      if (!functions.includes(fn)) {
        rejected.push({ tier: 'world', text, reason: `提议器拒收：function「${fn || '空'}」不在枚举 ${functions.join('/')}` })
        continue
      }
      const refs = Array.isArray(item?.refs) ? item.refs.map(String) : []
      const unknownRef = knownSet ? refs.find((ref) => !knownSet.has(ref) && !knownSet.has(canon(ref))) : null
      if (unknownRef) {
        rejected.push({ tier: 'world', text, reason: `提议器拒收：refs 含世界里不存在的实体「${unknownRef}」` })
        continue
      }
      const rawReveals = Array.isArray(item?.reveals) ? item.reveals.map((x) => String(x ?? '').trim()).filter(Boolean) : []
      const reveals = []
      let danglingReveal = ''
      for (const target of rawReveals) {
        if (hookIds.has(target) || hookNames.has(target)) reveals.push(target)
        else { danglingReveal = target; break }
      }
      if (danglingReveal) {
        rejected.push({ tier: 'world', text, reason: `提议器拒收：reveals 指向不存在的悬念「${danglingReveal}」` })
        continue
      }
      // 种收对账前置：铺垫/揭示必须挂靠已有悬念——没有目标的这两类候选在候选取舍就拒，
      // 不放进选项（结算侧还有最后一道确定性护栏）。
      if ((fn === '铺垫' || fn === '揭示') && reveals.length === 0) {
        rejected.push({ tier: 'world', text, reason: `提议器拒收：「${fn}」类候选没有挂靠任何已有悬念（reveals 为空）` })
        continue
      }
      candidates.push(withAxes({
        id: `drama-${state.round}-${i}`,
        source: '戏剧', badge: '✦',
        text,
        adopted: false, proposed: true,
        refs,
        ...(reveals.length ? { reveals } : {})
      }, {
        functionTag: fn,
        cost: item?.cost,
        // OS-268：提议器可以顺带给五轴其余三轴；没给＝空，不伪造。
        clockEffects: Array.isArray(item?.clockEffects) ? item.clockEffects : [],
        ledgerWrites: Array.isArray(item?.ledgerWrites) ? item.ledgerWrites : [],
        characterDelta: item?.characterDelta
      }))
    }
    return { candidates, rejected, research, brief: composed }
  } catch {
    // 失败隔离：戏剧层缺席不阻塞必然/命运；考据状态照回，便于如实标「无考据」。
    return { candidates: [], rejected: [], research }
  }
}

/**
 * 混合呈现：必然 ≤2 ＋ 命运 1 ＋ 戏剧 ≤2，筛一致性后 2–4 条；不足用命运补位。
 *
 * 两道筛（P-WIRE）：
 *   1) 世界级——候选引用的实体必须真实存在（引用未知＝与已确认世界矛盾，恒拒）；
 *   2) 视角级——POV 此刻不知晓的实体不出现在候选里（第一视角不穿帮）。
 *      只在知情账本有条目时生效；账本为空时 sceneContext 已降级成 world 并记账，
 *      此时不拿「不知道」当「不可能」，避免把局面卡做成空的。
 *
 * OS-268：每一次筛落都写 state.log（kind='screen-rejected'，tier=world|pov，≤8／拍）——
 * 这就是 factGraph ghost 边的生产数据源；被筛候选只留文本与理由，不留推演展开。
 */
export async function generateCandidates({ entries, state, pov, llmPort, seed = 1, seedPrompt, sceneContext = null, rules = defaultRules, root = '', debtLedger = null } = {}) {
  const normalized = normalizeDeduceRules(rules)
  const known = knownNames(entries)
  const aliasIndex = getFact().createAliasIndex(Array.isArray(entries) ? entries : [])
  const context = sceneContext ?? buildSceneContext({ entries, pov, extraKnown: state?.knownExtra ?? [] })
  const visible = visibleNamesOf(context, entries, aliasIndex)
  const rng = mulberry32(seed)
  // OS-279：催收候选的名额＝本拍名额约三分之一（至少 1）；负债表来自 presentTurn 的只读投影。
  const collectQuota = Math.max(1, Math.floor(normalized.limits.mixed * DEBT_COLLECT_RATIO))
  const debts = debtCandidates(debtLedger, { limit: collectQuota })
  const drama = await dramaCandidates({
    state, pov, llmPort, seedPrompt, sceneContext: context, limit: normalized.limits.drama,
    known, aliasIndex, root
  })
  // 提议器自身拒收的条目：拒收即留痕（world 档，理由由拒收规则给出）。
  for (const item of Array.isArray(drama.rejected) ? drama.rejected : []) {
    pushScreenRejected(state, item)
  }
  const pool = [
    ...necessityCandidates(entries, normalized.limits.necessity),
    ...fateCandidates(state, rng, normalized.limits.fate, normalized),
    ...(Array.isArray(drama.candidates) ? drama.candidates : []),
    // OS-279：回收侧候选排在最后——筛与去重同走，但占位在 mixed 里优先于「命运补位」。
    ...debts
  ]
  const accepted = []
  for (const candidate of pool) {
    const worldCheck = screen(candidate, known)
    if (!worldCheck.ok) {
      pushScreenRejected(state, { tier: worldCheck.tier, text: candidate.text, reason: worldCheck.reason })
      continue
    }
    if (!refsWithinKnown(candidate, visible, aliasIndex)) {
      const unknown = (Array.isArray(candidate.refs) ? candidate.refs : [])
        .map((ref) => aliasIndex?.resolve ? aliasIndex.resolve(ref) : String(ref ?? '').trim())
        .filter((name) => name && !visible.has(name))
      pushScreenRejected(state, {
        tier: 'pov',
        text: candidate.text,
        reason: `视角级拒：主视角「${pov || '未知'}」此刻不知晓「${unknown.join('、') || '引用实体'}」`
      })
      continue
    }
    accepted.push(candidate)
  }
  const deduped = []
  for (const c of accepted) {
    if (!deduped.some((x) => x.text === c.text)) deduped.push(c)
  }
  const mixed = [...deduped.filter((c) => c.source !== '命运'), ...deduped.filter((c) => c.source === '命运')]
  const picked = mixed.slice(0, normalized.limits.mixed)
  // OS-279：收债候选不许被「名额已满」挤掉——占位在命运之前、在推进/转折之后。
  // 具体做法：若名额里一条负债候选都没有，且池里有负债候选，替换掉最靠后的一条非「必然」候选。
  if (debts.length && !picked.some((c) => c.source === '负债')) {
    const debt = mixed.find((c) => c.source === '负债')
    const victim = [...picked].reverse().find((c) => c.source !== '必然') ?? null
    if (debt && victim) picked.splice(picked.indexOf(victim), 1, debt)
  }
  while (picked.length < normalized.limits.minimum) {
    const extra = fateCandidates(state, rng, 1, normalized)
    if (extra.length === 0) break
    if (!picked.some((x) => x.text === extra[0].text)) picked.push(extra[0])
    else break
  }
  return { candidates: picked.slice(0, normalized.limits.mixed), rng, sceneContext: context, research: drama.research ?? null, debts }
}
