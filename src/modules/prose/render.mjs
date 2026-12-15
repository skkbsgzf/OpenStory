/**
 * 文学渲染契约（`prose.render@1`）——把「文学」从「情节」里切出来的那一层。
 *
 * 设计口径（作者 2026-12-11 三层 ＋ 2026-12-15 OS-305 修正）：
 *   ① 前置产出情节：fact.data/v3 的可描述数据（worldview/character/plot）；
 *   ② **文学转换器**：各种风格 filter，只管语言；fact 是**素材**（可量化的高级细纲），
 *      **不是枷锁**——「不许新增事件」那套锁法只保留给显式 `mode:'lock'`（纯滤镜改写）；
 *   ③ 精修与后验证：去 AI 味、OOC、一致性（闸归 v4gates 那类确定性规则）。
 * 本文件是 ② 的落点，默认 `mode:'reference'`：素材是参考，写手决定用不用、怎么改写。
 * 只有 `mode:'lock'` 才是「照抄只换皮」的锁（旧口径，留作显式选项与兼容）。
 *
 * 边界（OS-195a / S2.1 静态门禁无白名单）：
 *   · 本文件只 import `node:`；**不 import text/ 与 fact/**，避免跨模块静态引用。
 *   · 文风限值（limits）与度量函数（measure）由调用方**注入**：
 *       - limits 来自 `text` 模块的文风指纹（纯数据）；
 *       - measure 是 `(text) => metrics` 的纯函数（text.analyze 的语言度量）。
 *     这样 prose 保持风格无关，也不复制任何度量实现（R-c 禁止复制实现函数体）。
 *   · 零 I/O：本文件不读盘、不发请求；契约可重算、可测试。
 *
 * 「只负责文学」怎么落成硬约束：`rules` 布尔 ＋ `prompt` 文案按 mode 分两套：
 *   · reference（默认）：「素材（可改写）」＋「不许新造关键事实」；提示词**没有**「唯一允许写」；
 *   · lock（旧口径）：「内容锁（唯一允许写的东西）」＋「不许新增事件」。
 * `checkRender` 是**读数**（素材用到几成／改写幅度／段句读数／可疑新造金额），
 * 只有可疑新造金额与显式 lock 模式下的原口径才进 `failures`。
 */
import { text as toText } from '../../protocol/rootPath.mjs'

export const RENDER_VERSION = 1
/** 渲染契约的两种模式：reference＝素材可改写（默认）；lock＝纯滤镜只换皮（旧口径，显式选择）。 */
export const RENDER_MODES = Object.freeze(['reference', 'lock'])
export const RENDER_MODE_DEFAULT = 'reference'

/** 内容兑现判定的性质：**锚点代理**，不是证明。
 *  报告必须原样带上，否则调用方会把「物证命中」当成「写得对」——G11 记的就是这个。 */
export const RENDER_JUDGMENT = 'anchor-proxy'
/** 代理判定的口径说明（单一真源：报告字段、MCP 描述、文档都取这一句）。 */
export const RENDER_JUDGMENT_NOTE = '代理判定：只核物证有没有落到正文（引号串／数字／n-gram），不校验位置、上下文与逐拍顺序；不得当作文学质量结论。'

function modeOf(value) {
  const mode = toText(value).trim()
  if (!mode) return RENDER_MODE_DEFAULT
  if (!RENDER_MODES.includes(mode)) throw new TypeError(`渲染契约 mode 只能是 ${RENDER_MODES.join('／')}（读到 ${mode}）`)
  return mode
}

/** 一条素材：保留渲染需要的字段，**不丢**人物／原话／旧账／回击／字数预算（OS-305）。 */
function materialOf(beat) {
  const out = {
    i: Number(beat?.i) || 0,
    function: toText(beat?.function),
    prop: toText(beat?.prop),
    cost: beat?.cost ?? null,
    witness: toText(beat?.witness)
  }
  if (toText(beat?.who)) out.who = toText(beat.who)
  const chars = Number(beat?.chars)
  if (Number.isFinite(chars) && chars > 0) out.chars = Math.round(chars)
  if (Array.isArray(beat?.lines)) {
    const lines = beat.lines
      .filter((line) => line && typeof line === 'object' && toText(line.text).trim())
      .map((line) => ({ ...(toText(line.who).trim() ? { who: toText(line.who).trim() } : {}), text: toText(line.text).trim() }))
    if (lines.length) out.lines = lines
  }
  if (beat?.flashback && typeof beat.flashback === 'object' && !Array.isArray(beat.flashback)) {
    const f = beat.flashback
    out.flashback = { debt: toText(f.debt), amount: toText(f.amount), prop: toText(f.prop) }
  }
  if (beat?.payoff && typeof beat.payoff === 'object' && !Array.isArray(beat.payoff)) {
    const p = beat.payoff
    out.payoff = { kind: toText(p.kind), loss: toText(p.loss), exit: toText(p.exit) }
  }
  if (beat?.firstMention !== undefined) out.firstMention = beat.firstMention === true
  return out
}

/** 一段素材的一行文字（reference 用：带人物／原话／旧账／回击）。 */
function materialLine(b) {
  const bits = [`拍 ${b.i}｜${b.function}`]
  if (b.who) bits.push(`人物：${b.who}`)
  if (b.prop) bits.push(`物证：${b.prop}`)
  if (b.cost?.level === 2 && b.cost?.event) bits.push(`不可逆代价：${b.cost.event}`)
  for (const line of b.lines ?? []) bits.push(`${line.who ? `${line.who}：「${line.text}」` : `原话：「${line.text}」`}`)
  if (b.flashback?.debt) bits.push(`旧账：${b.flashback.debt}${b.flashback.amount ? `（${b.flashback.amount}）` : ''}`)
  if (b.payoff?.kind) bits.push(`回击：${b.payoff.kind}${b.payoff.loss ? `，对手失去${b.payoff.loss}` : ''}`)
  return bits.join('｜')
}

/** 旧 lock 口径的一行（逐字保留，便于与 OS-290 的提示词逐字对照）。 */
function lockedLine(b) {
  return `拍 ${b.i}｜${b.function}${b.prop ? `｜物证：${b.prop}` : ''}${b.cost?.level === 2 ? `｜不可逆代价：${b.cost?.event || ''}` : ''}`
}

/** 文学需求（OS-306）：文字或 `{brief, pacing, devices[]}` → `{brief, pacing, devices[]}`；空/无效回 null。 */
function literaryOf(raw) {
  if (!raw) return null
  if (typeof raw === 'string') {
    const brief = toText(raw).trim()
    return brief ? { brief, pacing: '', devices: [] } : null
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null
  const brief = toText(raw.brief ?? raw.text ?? '').trim()
  const pacing = toText(raw.pacing ?? raw.rhythm ?? '').trim()
  const devices = (Array.isArray(raw.devices) ? raw.devices : []).map((x) => toText(x).trim()).filter(Boolean)
  if (!brief && !pacing && !devices.length) return null
  return { brief, pacing, devices }
}

/** 文学需求块：写进提示词，明说「意图不是阈值」——比例由编排（S4.8 节奏单）分配。 */
function literaryBlock(literary, style = null) {
  if (!literary) return []
  const lines = ['【文学需求（作者给的意图，不是硬性阈值）】']
  if (literary.brief) lines.push(literary.brief)
  if (literary.pacing) lines.push('节奏意图（不是阈值，按全篇起伏分配）：' + literary.pacing)
  for (const device of literary.devices ?? []) lines.push('- ' + device)
  // OS-307：作者裁定——文学需求与文风读数冲突时以文学需求为准（不许为了凑句长/段长/对话占比拆句改节奏）。
  if (style) lines.push('- 与文风读数冲突时以文学需求为准：一处描写能用一句写完就一句写完，不许为凑句长、段长、短句占比或对话占比拆句、改节奏。')
  return lines
}

/** 文风块：reference 只给风格名与「读数不是指令」的边界（OS-307：不把数字限值写进写作提示）；
 *  lock 是旧口径纯滤镜，逐字保留原数字限值列表。 */
function styleBlockOf(style, mode) {
  if (!style) return ['【文风】未指定', '- （按内容与文学需求的自然语感写）']
  const head = `【文风（${style.label || style.id}）】`
  if (mode === 'lock') {
    const styleLines = (style.limits ?? []).map((l) => `- ${l.desc || l.metric}`).join('\n')
    return [head, styleLines || '- （该风格未提供可计量的语言限值）']
  }
  return [
    head,
    '按这个风格的语感写；风格指纹是写完后 check 的读数参考，不是写作指令——不要求凑句长、段长、短句占比或对话占比，句式与段落随内容与节奏走。'
  ]
}

/** 提示词：reference（素材可改写）与 lock（纯滤镜锁死）两套文案。 */
function promptOf(materials, style, mode, literary = null) {
  const styleBlock = styleBlockOf(style, mode)
  const litBlock = literaryBlock(literary, mode === 'reference' ? style : null)
  const tail = [...styleBlock, ...(litBlock.length ? ['', ...litBlock] : [])]
  if (mode === 'lock') {
    const contentLines = materials.map(lockedLine).join('\n')
    return [
      '你只负责语言，不负责情节。下面每一拍的事件、人物、物证、代价都已由事实链定死。',
      '你的任务是：用指定文风把它们写出来。不许新增事件，不许改动人物关系，不许解释情节。',
      '',
      '【内容锁（唯一允许写的东西）】',
      contentLines || '（无）',
      '',
      ...tail
    ].join('\n')
  }
  const materialLines = materials.map(materialLine).join('\n')
  return [
    '下面每一拍的事实、物证、人物原话是**素材**——可量化的细纲，不是逐字条款。',
    '用哪些拍、怎么改写、详略与顺序由你定；可以补细节、补对白、写人物的判断；但不许新造关键事实（金额、人物关系、事件结果）。',
    '',
    '【素材（可改写）】',
    materialLines || '（无）',
    '',
    ...tail
  ].join('\n')
}

/**
 * 生成渲染契约。
 * @param {object} input
 * @param {Array} input.beats        拍表（plot.beats / rhythmSpec 展开；可带 lines 人物原话）
 * @param {object} [input.style]     { id, label, limits:[{metric,min,max,desc}], structure:[{id,desc}] }
 * @param {number} [input.minPropCoverage] 内容兑现参考阈值（默认 0.6；**reference 下只作读数参考，不判失败**）
 * @param {'reference'|'lock'} [input.mode] 契约模式（默认 reference＝素材可改写）
 * @param {string|object} [input.literary] 文学需求（OS-306：文字或 {brief, pacing, devices[]}；进提示词，不当阈值）
 */
export function buildRenderContract({ beats = [], style = null, minPropCoverage = 0.6, mode = RENDER_MODE_DEFAULT, literary = null } = {}) {
  const resolved = modeOf(mode)
  const lit = literaryOf(literary)
  // filter 条件刻意宽松：哪怕只有 function 也要留住这一拍（素材清单本身也是信息）。
  const materials = (Array.isArray(beats) ? beats : []).map(materialOf).filter((b) => b.function || b.prop || (b.lines?.length ?? 0))
  const limits = (style?.limits ?? []).map((l) => ({
    metric: toText(l.metric),
    min: Number.isFinite(l.min) ? l.min : null,
    max: Number.isFinite(l.max) ? l.max : null,
    desc: toText(l.desc)
  }))
  const contract = {
    version: RENDER_VERSION,
    mode: resolved,
    content: {
      materials,
      // 兼容别名：旧读侧仍读 `content.locked`（只读；新写侧请用 materials）。
      locked: materials,
      minPropCoverage: Number(minPropCoverage) || 0
    },
    style: {
      id: toText(style?.id),
      label: toText(style?.label),
      limits,
      structure: (style?.structure ?? []).map((s) => ({ id: toText(s.id), desc: toText(s.desc) }))
    },
    // 文学需求只在给了的时候出现（不为「没有需求」造一个空对象）。
    ...(lit ? { literary: lit } : {}),
    rules: {
      mode: resolved,
      // lock＝纯滤镜（内容定死）；reference＝素材可改写（内容不锁）。
      contentIsFixed: resolved === 'lock',
      styleOnly: true,
      singleStyle: true
    }
  }
  return { ...contract, prompt: promptOf(materials, style, resolved, lit) }
}

/** 从物证里抽出可核对的锚：引号串、数字、3 字 n-gram。
 *  只用精确子串会误杀忠实改写（契约写"A4 横放的哺乳记录表"、正文写"A4 纸横着印的"），
 *  所以改成"引号串或数字命中即算落到"，n-gram 只做兜底。 */
function anchorsOf(s) {
  const raw = toText(s)
  const clean = raw.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/gu, '')
  const grams = []
  for (let i = 0; i + 3 <= clean.length; i++) grams.push(clean.slice(i, i + 3))
  return {
    quotes: [...raw.matchAll(/[「“『]([^」”』]{2,40})[」”』]/gu)].map((m) => m[1]),
    nums: [...raw.matchAll(/\d+(?:\.\d+)?|[一二三四五六七八九十百千两]{1,4}(?=个小时|分钟|格|次|岁|斤|两|点|天|周|月|年|万|千|百)/gu)].map((m) => m[0]),
    grams: [...new Set(grams)]
  }
}

/** 一拍是否落到正文：引号串命中 / 数字命中过半数 / n-gram 覆盖达 15%。 */
function hitOf(anchors, body) {
  if (!anchors.grams.length && !anchors.quotes.length && !anchors.nums.length) return { hit: true, ratio: 1, mode: 'no-anchor' }
  const q = anchors.quotes.length ? anchors.quotes.filter((x) => body.includes(x)).length / anchors.quotes.length : 0
  const n = anchors.nums.length ? anchors.nums.filter((x) => body.includes(x)).length / anchors.nums.length : 0
  const g = anchors.grams.length ? anchors.grams.filter((x) => body.includes(x)).length / anchors.grams.length : 0
  const hit = (anchors.quotes.length > 0 && q >= 0.5) || (anchors.nums.length > 0 && n >= 0.5) || g >= 0.15
  const ratio = Math.max(q, n, g)
  return { hit, ratio: Number(ratio.toFixed(2)), gram: Number(g.toFixed(2)), mode: 'anchored' }
}

/* ---------- OS-305 读数：照抄率、可疑新造金额 ---------- */

function cleanOf(value) {
  return toText(value).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/gu, '')
}

const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

/** 中文数字转数值（覆盖日常金额写法：三万／八万六／两万五／一千二／一百零五）。解析不了回 NaN。 */
function cnToNumber(raw) {
  const s = toText(raw).trim()
  if (!s) return NaN
  if (/^\d+(?:\.\d+)?$/u.test(s)) return Number(s)
  let total = 0
  let section = 0
  let number = 0
  let lastUnit = 1
  let zeroFlag = false
  let seen = false
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      number = CN_DIGITS[ch]
      if (ch === '零' || ch === '〇') zeroFlag = true
      seen = true
    } else if (ch === '十' || ch === '百' || ch === '千') {
      const unit = ch === '十' ? 10 : (ch === '百' ? 100 : 1000)
      section += (number || (ch === '十' && !section && total === 0 ? 1 : 0)) * unit
      number = 0
      lastUnit = unit
      zeroFlag = false
      seen = true
    } else if (ch === '万') {
      total += (section + number) * 10000
      section = 0
      number = 0
      lastUnit = 10000
      zeroFlag = false
      seen = true
    } else if (ch === '亿') {
      total = (total + section + number) * 100000000
      section = 0
      number = 0
      lastUnit = 100000000
      zeroFlag = false
      seen = true
    } else {
      return NaN
    }
  }
  if (!seen) return NaN
  // 口语省略：八万六＝八万六千、两万五＝两万五千、一千二＝一千二百；带「零」则按字面（一百零五＝105）。
  const tail = number > 0 && lastUnit >= 10 && !zeroFlag ? number * (lastUnit / 10) : number
  return total + section + tail
}

const AMOUNT_RE = /([0-9０-９]+(?:\.[0-9]+)?|[零〇一二两三四五六七八九十百千万亿]+)\s*(万|千|百)?\s*(?:元|块钱|块|毛|角钱|角)/gu
const OTHER_NUMBER_RE = /([0-9０-９]+(?:\.[0-9]+)?|[零〇一二两三四五六七八九十百千两]+)\s*(岁|年|个月|月|天|小时|分钟|秒|层|楼|公里|斤|公斤|米|厘米|页|份|次|遍|个|只|条|张|封|通|杯|瓶|盒|袋)/gu

function asciiDigits(value) {
  return toText(value).replace(/[０-９]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
}

/** 抽金额：统一成数值（同一笔钱写成 3 万／三万／30000 视为同一笔）。 */
function amountsOf(source) {
  const found = []
  const textValue = asciiDigits(toText(source))
  for (const match of textValue.matchAll(AMOUNT_RE)) {
    const baseText = match[1]
    const multiplier = match[2] || ''
    let base = cnToNumber(baseText)
    if (!Number.isFinite(base)) continue
    if (multiplier === '万') base *= 10000
    else if (multiplier === '千') base *= 1000
    else if (multiplier === '百') base *= 100
    const value = Math.round(base * 100) / 100
    found.push({ raw: match[0].trim(), value })
  }
  return found
}

/** 抽一般数量词（岁／年／天…）：只作读数提示，不判失败。 */
function otherNumbersOf(source) {
  const out = []
  const textValue = asciiDigits(toText(source))
  for (const match of textValue.matchAll(OTHER_NUMBER_RE)) {
    const raw = match[0].trim()
    if (!out.includes(raw)) out.push(raw)
  }
  return out
}

function materialTextOf(materials) {
  const parts = []
  for (const b of materials) {
    parts.push(b.function, b.prop, b.who, b.witness)
    for (const line of b.lines ?? []) parts.push(line.who, line.text)
    if (b.flashback) parts.push(b.flashback.debt, b.flashback.amount, b.flashback.prop)
    if (b.payoff) parts.push(b.payoff.kind, b.payoff.loss, b.payoff.exit)
    if (typeof b.cost === 'object' && b.cost) parts.push(b.cost.event)
    else if (typeof b.cost === 'string') parts.push(b.cost)
  }
  return parts.filter((part) => toText(part).trim()).join('\n')
}

/** 「一块」（一块儿）、「四角」（四角翘起）多半不是钱：不当金额判，否则满篇误报。
 *  OS-305 真跑实测：A 案工作流稿「封皮磨白，四角翘起」曾被判「可疑新造金额：四角」——角字歧义要单列。
 *  真正写钱会带「钱」（四角钱）或写「毛」（四毛），那两种照抓。 */
function isAmbiguousAmount(raw) {
  const norm = toText(raw).replace(/\s/gu, '')
  if (norm === '一块') return true
  return /^[一二两三四五六七八九0-9０-９]角$/u.test(norm)
}

/** 可疑新造事实：正文里的金额在素材里找不到同一笔（读数＋reference 下唯一的失败判据）。 */
function bareNumbersOf(source) {
  const values = []
  const textValue = asciiDigits(toText(source))
  for (const match of textValue.matchAll(/\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿]+/gu)) {
    const value = cnToNumber(match[0])
    if (Number.isFinite(value) && value > 0) values.push(value)
  }
  return values
}

function suspicionOf(materials, body) {
  const materialText = materialTextOf(materials)
  const knownAmounts = amountsOf(materialText)
  const knownValues = new Set([...knownAmounts.map((item) => item.value), ...bareNumbersOf(materialText)])
  const seen = new Set()
  const amounts = []
  for (const item of amountsOf(body)) {
    if (isAmbiguousAmount(item.raw)) continue
    if (knownValues.has(item.value) || seen.has(item.value)) continue
    seen.add(item.value)
    amounts.push(item)
  }
  const knownNumbers = new Set(otherNumbersOf(materialTextOf(materials)))
  const newNumbers = otherNumbersOf(body).filter((raw) => !knownNumbers.has(raw)).slice(0, 20)
  return { amounts, newNumbers }
}

function metricsOf(measure, body) {
  if (typeof measure !== 'function') return null
  try {
    const m = measure(body) || {}
    const pick = (key) => (Number.isFinite(Number(m[key])) ? Number(m[key]) : null)
    return {
      totalChars: pick('totalChars'),
      avgSentence: pick('avgSentence'),
      paraAvg: pick('paraAvg'),
      dialogueRatio: pick('dialogueRatio'),
      shortRatio: pick('shortRatio'),
      longRatio: pick('longRatio')
    }
  } catch {
    return null
  }
}

/**
 * 校验一次渲染结果。
 * @param {object} input
 * @param {string} input.text        渲染出的正文
 * @param {object} input.contract    buildRenderContract 的产物
 * @param {(t:string)=>object} [input.measure] 语言度量函数（由 text 模块注入；缺省则跳过风格判定）
 * @returns {{mode:string, ok:boolean, content:object, style:Array, readings:object, suspicion:object, failures:string[], notes:string[]}}
 */
export function checkRender({ text = '', contract = {}, measure = null } = {}) {
  const body = toText(text)
  const failures = []
  const notes = []
  // 旧快照里的契约没有 mode/rules.mode：按 lock（旧口径）判，同一输入同一结论。
  const mode = contract?.mode === 'reference' || contract?.rules?.mode === 'reference' ? 'reference' : 'lock'
  const materials = contract?.content?.materials ?? contract?.content?.locked ?? []

  // ① 素材兑现：每拍的物证是否落到正文（引号串/数字/n-gram 三路锚，见 anchorsOf）
  const detail = []
  for (const b of materials) {
    const r = hitOf(anchorsOf(b.prop), body)
    detail.push({ i: b.i, hit: r.hit, ratio: r.ratio, gram: r.gram ?? 0, anchored: r.mode === 'anchored' })
  }
  const anchored = detail.filter((d) => d.anchored)
  const used = anchored.filter((d) => d.hit)
  const unused = anchored.filter((d) => !d.hit)
  const coverage = anchored.length ? used.length / anchored.length : 1
  const usedRatio = detail.length ? used.length / detail.length : 0

  const bodyClean = cleanOf(body)
  const copied = anchored.filter((d) => {
    const src = materials.find((b) => b.i === d.i)
    const clean = cleanOf(src?.prop)
    return clean.length >= 4 && bodyClean.includes(clean)
  })
  const copyRatio = anchored.length ? copied.length / anchored.length : 0
  // 改写保留度看 n-gram 覆盖（不看数字/引号命中——「A4」里的 4 会让 max 恒 1，读不出改写）。
  const anchorRetention = anchored.length
    ? anchored.reduce((sum, d) => sum + (Number(d.gram) || 0), 0) / anchored.length
    : 0
  const readings = {
    coverage: Number(coverage.toFixed(2)),
    usedRatio: Number(usedRatio.toFixed(2)),
    used: used.map((d) => d.i),
    unused: unused.map((d) => d.i),
    copyRatio: Number(copyRatio.toFixed(2)),
    anchorRetention: Number(anchorRetention.toFixed(2)),
    materials: detail.length,
    metrics: metricsOf(measure, body)
  }
  const suspicion = suspicionOf(materials, body)

  const need = Number(contract?.content?.minPropCoverage) || 0
  const shortfall = anchored.length > 0 && coverage < need
    ? `素材用到 ${(coverage * 100).toFixed(0)}%（参考阈值 ${(need * 100).toFixed(0)}%；未用到拍：${unused.map((d) => d.i).join(',') || '无'}）`
    : ''
  if (unused.length) notes.push(shortfall || `素材未用到拍：${unused.map((d) => d.i).join(',')}（读数，不是错误）`)
  if (!anchored.length) notes.push('本次契约没有带物证，素材兑现未做判定')

  // 风格逐条：有 measure 才判；lock 下越界进 failures，reference 下只进 notes 读数。
  const styleRows = []
  if (typeof measure === 'function') {
    let metrics = {}
    try { metrics = measure(body) || {} } catch { metrics = {} }
    for (const l of contract?.style?.limits ?? []) {
      const v = metrics[l.metric]
      if (!Number.isFinite(v)) { styleRows.push({ metric: l.metric, value: null, ok: null, desc: l.desc }); continue }
      const okMin = l.min === null ? true : v >= l.min
      const okMax = l.max === null ? true : v <= l.max
      styleRows.push({ metric: l.metric, value: Number(v.toFixed(2)), ok: okMin && okMax, desc: l.desc })
    }
    const bad = styleRows.filter((r) => r.ok === false)
    if (bad.length) {
      const details = bad.map((r) => `${r.metric}=${r.value}（${r.desc}）`).join('；')
      if (mode === 'lock') failures.push(`文风不符合：${details}`)
      else notes.push(`文风偏离：${details}（读数，不判失败；${contract?.literary ? '文学需求优先，' : ''}不拿句长/段长数字拆句）`)
    }
  } else {
    notes.push('未注入 measure：文风符合度未判定（只验素材兑现）')
  }

  if (mode === 'reference') {
    if (suspicion.amounts.length) {
      failures.push(`可疑新造金额：${suspicion.amounts.map((a) => a.raw).join('、')}（素材里没有这笔钱）`)
    }
  } else if (shortfall) {
    failures.push(`内容兑现不足：${(coverage * 100).toFixed(0)}% < ${(need * 100).toFixed(0)}%（未落到的拍：${unused.map((d) => d.i).join(',') || '无'}）`)
  }

  // 代理判定的性质要随报告一起回去：能抓「物证整条没落地」，抓不到「写在了错的位置」。
  const judgmentApplied = anchored.length > 0
  if (judgmentApplied) notes.push(RENDER_JUDGMENT_NOTE)
  if (mode === 'reference' && suspicion.amounts.length) notes.push('可疑新造金额是启发式（按金额词表与素材比对），不是文学质量结论')

  return {
    mode,
    ok: failures.length === 0,
    content: {
      coverage: Number(coverage.toFixed(2)),
      need,
      beats: detail,
      readings,
      suspicion,
      judgment: RENDER_JUDGMENT,
      judgmentApplied,
      judgmentNote: RENDER_JUDGMENT_NOTE
    },
    style: styleRows,
    readings,
    suspicion,
    failures,
    notes
  }
}
