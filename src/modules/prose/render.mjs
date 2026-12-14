/**
 * 文学渲染契约（`prose.render@1`）——把「文学」从「情节」里切出来的那一层。
 *
 * 设计口径（作者 2026-12-11 定的三层）：
 *   ① 前置产出情节：fact.data/v3 的可描述数据（worldview/character/plot）；
 *   ② **文学转换器**：各种风格 filter，只负责把 fact 变成文学语言，**不关心内容**；
 *   ③ 精修与后验证：去 AI 味、OOC、一致性。
 * 本文件是 ② 的落点。此前后半层是空的——情节进了 prompt，语言约束无处施加，
 * 于是内容和文风由同一个模型同时决定，机器指纹（三连、破折号、节奏均一）无人负责。
 *
 * 边界（OS-195a / S2.1 静态门禁无白名单）：
 *   · 本文件只 import `node:`；**不 import text/ 与 fact/**，避免跨模块静态引用。
 *   · 文风限值（limits）与度量函数（measure）由调用方**注入**：
 *       - limits 来自 `text` 模块的文风指纹（纯数据）；
 *       - measure 是 `(text) => metrics` 的纯函数（text.analyze 的语言度量）。
 *     这样 prose 保持风格无关，也不复制任何度量实现（R-c 禁止复制实现函数体）。
 *   · 零 I/O：本文件不读盘、不发请求；契约可重算、可测试。
 *
 * 「只负责文学」怎么落成硬约束：`rules` 三条布尔 ＋ `prompt` 里的显式禁令。
 * 内容锁（content.locked）来自 fact，渲染器不得增删；`checkRender` 用 n-gram 覆盖率
 * 做**代理判定**（不是证明）：prop 在正文里有没有落到，够不够。
 */
import { text as toText } from '../../protocol/rootPath.mjs'

export const RENDER_VERSION = 1

/** 内容兑现判定的性质：**锚点代理**，不是证明。
 *  报告必须原样带上，否则调用方会把「物证命中」当成「写得对」——G11 记的就是这个。 */
export const RENDER_JUDGMENT = 'anchor-proxy'
/** 代理判定的口径说明（单一真源：报告字段、MCP 描述、文档都取这一句）。 */
export const RENDER_JUDGMENT_NOTE = '代理判定：只核物证有没有落到正文（引号串／数字／n-gram），不校验位置、上下文与逐拍顺序；不得当作文学质量结论。'

/** 内容锁：只取渲染需要的字段，避免把整份 fact 塞进上下文。 */
function lockOf(beat) {
  return {
    i: Number(beat?.i) || 0,
    function: toText(beat?.function),
    prop: toText(beat?.prop),
    cost: beat?.cost ?? null,
    witness: toText(beat?.witness)
  }
}

/** 三段式渲染提示：把「不许动内容」写在最前面，再说语言。 */
function promptOf(locked, style) {
  const styleLines = (style?.limits ?? []).map((l) => `- ${l.desc || l.metric}`).join('\n')
  const contentLines = locked
    .map((b) => `拍 ${b.i}｜${b.function}${b.prop ? `｜物证：${b.prop}` : ''}${b.cost?.level === 2 ? `｜不可逆代价：${b.cost?.event || ''}` : ''}`)
    .join('\n')
  return [
    '你只负责语言，不负责情节。下面每一拍的事件、人物、物证、代价都已由事实链定死。',
    '你的任务是：用指定文风把它们写出来。不许新增事件，不许改动人物关系，不许解释情节。',
    '',
    '【内容锁（唯一允许写的东西）】',
    contentLines || '（无）',
    '',
    style ? `【文风（${style.label || style.id}）】` : '【文风】未指定',
    styleLines || '- （该风格未提供可计量的语言限值）'
  ].join('\n')
}

/**
 * 生成渲染契约。
 * @param {object} input
 * @param {Array} input.beats        事实链拍表（plot.beats 或 rhythmSpec 展开）
 * @param {object} [input.style]     { id, label, limits:[{metric,min,max,desc}], structure:[{id,desc}] }
 * @param {number} [input.minPropCoverage] 内容兑现的最低覆盖率（默认 0.6）
 */
export function buildRenderContract({ beats = [], style = null, minPropCoverage = 0.6 } = {}) {
  const locked = (Array.isArray(beats) ? beats : []).map(lockOf).filter((b) => b.function || b.prop)
  const limits = (style?.limits ?? []).map((l) => ({
    metric: toText(l.metric),
    min: Number.isFinite(l.min) ? l.min : null,
    max: Number.isFinite(l.max) ? l.max : null,
    desc: toText(l.desc)
  }))
  const contract = {
    version: RENDER_VERSION,
    content: { locked, minPropCoverage: Number(minPropCoverage) || 0 },
    style: {
      id: toText(style?.id),
      label: toText(style?.label),
      limits,
      structure: (style?.structure ?? []).map((s) => ({ id: toText(s.id), desc: toText(s.desc) }))
    },
    rules: {
      // 三条纪律：内容来自事实链、渲染器只碰语言、风格只允许来自选定的那一个包。
      contentIsFixed: true,
      styleOnly: true,
      singleStyle: true
    }
  }
  return { ...contract, prompt: promptOf(locked, style) }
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
  return { hit, ratio: Number(ratio.toFixed(2)), mode: 'anchored' }
}

/**
 * 校验一次渲染结果。
 * @param {object} input
 * @param {string} input.text        渲染出的正文
 * @param {object} input.contract    buildRenderContract 的产物
 * @param {(t:string)=>object} [input.measure] 语言度量函数（由 text 模块注入；缺省则跳过风格判定）
 * @returns {{ok:boolean, content:object, style:Array, failures:string[], notes:string[]}}
 */
export function checkRender({ text = '', contract = {}, measure = null } = {}) {
  const body = toText(text)
  const failures = []
  const notes = []

  // ① 内容兑现：每拍的物证是否落到正文（引号串/数字/n-gram 三路锚，见 anchorsOf）
  const locked = contract?.content?.locked ?? []
  const detail = []
  for (const b of locked) {
    const r = hitOf(anchorsOf(b.prop), body)
    detail.push({ i: b.i, hit: r.hit, ratio: r.ratio, anchored: r.mode === 'anchored' })
  }
  const anchored = detail.filter((d) => d.anchored)
  const coverage = anchored.length ? anchored.filter((d) => d.hit).length / anchored.length : 1
  const need = Number(contract?.content?.minPropCoverage) || 0
  if (coverage < need) {
    failures.push(`内容兑现不足：${(coverage * 100).toFixed(0)}% < ${(need * 100).toFixed(0)}%（未落到的拍：${anchored.filter((d) => !d.hit).map((d) => d.i).join(',') || '无'}）`)
  }
  if (!anchored.length) notes.push('本次契约没有带物证，内容兑现未做判定')

  // ② 风格符合：逐条比对 limits（度量函数缺省则跳过）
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
    if (bad.length) failures.push(`文风不符合：${bad.map((r) => `${r.metric}=${r.value}（${r.desc}）`).join('；')}`)
  } else {
    notes.push('未注入 measure：文风符合度未判定（只验内容兑现）')
  }

  // 代理判定的性质要随报告一起回去：能抓「物证整条没落地」，抓不到「写在了错的位置」。
  const judgmentApplied = anchored.length > 0
  if (judgmentApplied) notes.push(RENDER_JUDGMENT_NOTE)

  return {
    ok: failures.length === 0,
    content: {
      coverage: Number(coverage.toFixed(2)),
      need,
      beats: detail,
      judgment: RENDER_JUDGMENT,
      judgmentApplied,
      judgmentNote: RENDER_JUDGMENT_NOTE
    },
    style: styleRows,
    failures,
    notes
  }
}
