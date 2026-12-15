/**
 * OS-309 quality-lab 离线裁判（研发/验收用，不进运行时）。
 *
 * 作者裁定（2026-12-15）：
 *   · 允许用外部强模型当离线裁判 → 指定「MiniMax M4」（本机 OpenStory provider 网关里的 minimax-m4）；
 *   · 强模型只做离线裁判，不做运行时写手/改稿工（北极星是小模型出高级文章）。
 *
 * 评测口径来自 SOTA，但做了「翻译」而不是抄名字：
 *   · EQ-Bench Creative Writing v3：Nuanced Characters / Emotionally Engaging / Imagery &
 *     Descriptive / Elegant Prose / Sentences Flow / Adherence，以及负向项
 *     Tell-Don't-Show / Purple Prose / Overwrought / Weak Dialogue / Incongruent Ending；
 *   · WritingBench：每篇专属标准 → 在本项目里由主编 rubric 承担，裁判按通用维度+可读性打分；
 *   · Antislop / Humanizer 2.1.1：套词套喻、直陈心理、干燥（soulless）作为负向旗标。
 *
 * 裁判只返回结构化分数与胜者；位置偏置用双序（A/B 互换）对消。
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_JUDGE_MODEL = process.env.QUALITY_JUDGE_MODEL || 'minimax-m4'
export const DEFAULT_JUDGE_EFFORT = process.env.QUALITY_JUDGE_EFFORT || 'low'

export const DIMENSIONS = Object.freeze([
  {
    key: 'voice',
    label: '人物口吻与潜台词',
    desc: '人物是否像活人：对白去掉“某某说”还认不认得是谁；有没有潜台词、有没有把话说破；态度是否是单色标签（心软手硬、心疼与怨同时成立才算复杂）；叙述者有没有自己的态度与声音。'
  },
  {
    key: 'emotion',
    label: '情绪落点与感染力',
    desc: '读者是否被戳到：情绪是否落在具体动作/物象/手的迟疑上，而不是直说“她很委屈”“他心里一松”；克制但有没有温度；转折是否赚来的、结尾温度是否与全篇一致。'
  },
  {
    key: 'imagery',
    label: '具体感官与意象',
    desc: '场景是否可感：是否只停在视觉；关键物象有没有触觉/气味/温度；意象是否新鲜、不落套喻；反复出现的物象有没有含义或情绪上的变化（母题回收）；是否具体到生活细节。'
  },
  {
    key: 'prose',
    label: '语言质感与节奏',
    desc: '句子有没有呼吸：长短快慢是否随情绪松紧变化；用词是否准确、干净；有没有堆形容词/紫色散文/过度修辞；是否干瘪得像交代材料；是否每句一个速度。'
  },
  {
    key: 'craft',
    label: '结构与连贯',
    desc: '事件衔接、时间线、人称与指代是否清楚（人物第一次出场有没有交代称呼）；段落是否是完整的节奏单位；是否按拍表推进、物证与原话是否兑现；首尾是否立得住。'
  }
])

export const DIMENSION_KEYS = Object.freeze(DIMENSIONS.map((d) => d.key))

const NEGATIVE_FLAGS = Object.freeze([
  ['slop', 'AI 套词/套喻（仿佛、空气中弥漫、命运的齿轮、嘴角勾起一抹等）'],
  ['purple', '紫色散文/堆辞藻（形容词与比喻堆叠、用力过猛）'],
  ['overwrought', '过度煽情/狗血（情绪被喊出来而不是写出来）'],
  ['telling', '直陈心理/说教（她感到、她觉得、心里一松、段末升华）'],
  ['dry', '干燥/像交代材料（只有信息没有发生，没有温度）'],
  ['confusion', '混乱（指代不清、人物没交代、时间线或事实读不通）']
])

export function providerEndpoint(env = process.env) {
  const candidates = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'OpenStory', 'provider-config.json') : '',
    join(homedir(), '.config', 'opencode', 'opencode.jsonc')
  ].filter(Boolean)
  for (const file of candidates) {
    try {
      const raw = readFileSync(file, 'utf-8')
      if (file.endsWith('.jsonc')) continue
      const text = JSON.parse(raw)?.text
      if (text?.endpoint && text?.apiKey) return { endpoint: text.endpoint, apiKey: text.apiKey }
    } catch { /* 换下一个候选 */ }
  }
  throw new Error('找不到 provider 配置（%LOCALAPPDATA%/OpenStory/provider-config.json）：裁判需要网关地址与密钥')
}

function textOf(value) {
  return value === null || value === undefined ? '' : String(value)
}

/** 从模型回复里抠 JSON（允许代码围栏、前后废话）。 */
export function parseJsonFromText(raw) {
  const body = textOf(raw).replace(/```(?:json)?/giu, '').trim()
  const start = body.search(/[{[]/u)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  if (start < 0 || end <= start) return null
  try { return JSON.parse(body.slice(start, end + 1)) } catch { return null }
}

export async function callJudge({ system, user, maxTokens = 1600, model = DEFAULT_JUDGE_MODEL, reasoningEffort = DEFAULT_JUDGE_EFFORT, timeoutMs = 240000, env = process.env } = {}) {
  const { endpoint, apiKey } = providerEndpoint(env)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'x-opencode-session': 'quality-lab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
    },
    body: JSON.stringify({
      model,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: user }
      ],
      max_tokens: maxTokens,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      stream: false
    }),
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw Object.assign(new Error(`裁判 HTTP ${res.status}：${detail.slice(0, 200)}`), { code: 'JUDGE_HTTP' })
  }
  const payload = await res.json()
  const message = payload?.choices?.[0]?.message || {}
  const content = textOf(message.content)
  const reasoning = textOf(message.reasoning_content)
  const usage = payload?.usage || null
  if (!content.trim()) {
    // 推理模型偶尔把答案写在 reasoning_content 里，或被 max_tokens 截空：
    // 把 reasoning 一并带回，由 askJson 决定「先抠 JSON、再翻倍预算重试」，不在这里直接判死。
    throw Object.assign(new Error('裁判返回空内容（可能只回了 reasoning_content）'), {
      code: 'JUDGE_EMPTY', usage, reasoning, model: payload?.model || model
    })
  }
  return { content, reasoning, model: payload?.model || model, usage, reasoningChars: reasoning.length }
}

async function askJson({ system, user, maxTokens = 1800, model, reasoningEffort, retry = 1 }) {
  let lastError = null
  let budget = maxTokens
  let formatHint = false
  for (let attempt = 0; attempt <= retry + 1; attempt += 1) {
    try {
      const result = await callJudge({
        system,
        user: formatHint ? user + '\n\n【格式提醒】上一次输出不是合法 JSON。请只输出一个 JSON 对象，不要解释、不要代码围栏。' : user,
        maxTokens: budget,
        model,
        reasoningEffort
      })
      const parsed = parseJsonFromText(result.content)
      if (parsed && typeof parsed === 'object') return { parsed, meta: { model: result.model, usage: result.usage } }
      lastError = result.content.slice(0, 200)
      formatHint = true
    } catch (error) {
      if (error.code !== 'JUDGE_EMPTY') throw error
      // 空回复（答案只落在 reasoning_content，或 content 被截断）：先从 reasoning 里试抠 JSON
      const fromReasoning = parseJsonFromText(error.reasoning)
      if (fromReasoning && typeof fromReasoning === 'object') {
        return { parsed: fromReasoning, meta: { model: error.model || model, usage: error.usage, fromReasoning: true } }
      }
      lastError = '裁判返回空内容'
      budget = Math.min(budget * 2, 12000)
    }
  }
  throw Object.assign(new Error('裁判输出无法解析为 JSON：' + textOf(lastError)), { code: 'JUDGE_BAD_JSON' })
}

function dimensionsBlock() {
  return DIMENSIONS.map((d, i) => `${i + 1}. **${d.key}（${d.label}）**：${d.desc}`).join('\n')
}

function flagsBlock() {
  return NEGATIVE_FLAGS.map(([key, desc]) => `- ${key}：${desc}`).join('\n')
}

/** 单稿绝对评分（1–10 分/维；flags 列负向旗标；revise_notes 给 3 条可执行改稿点）。 */
export async function scoreText({ text, title = '', context = '', model, reasoningEffort, maxTokens = 3000 } = {}) {
  const system = [
    '你是资深文学编辑与创意写作评测裁判。你不改稿，只按下面维度给一篇中文短篇正文打分。',
    '评分只看文本本身的艺术完成度，不看它声称要写什么；克制不等于无温，具体不等于堆形容词。',
    '严格区分「准确、清楚、稳定」与「有温度、有味道、有人味」——后者才给高分。'
  ].join('\n')
  const user = [
    `【待评正文】${title ? '（' + title + '）' : ''}`,
    ...(context ? ['【本题背景（裁判参考，不是加分项）】\n' + context] : []),
    '```text',
    textOf(text).trim(),
    '```',
    '',
    '【评分维度】',
    dimensionsBlock(),
    '',
    '【负向旗标（命中就置 true，并在理由里点出）】',
    flagsBlock(),
    '',
    '只输出 JSON：',
    '{"scores":{"voice":0-10,"emotion":0-10,"imagery":0-10,"prose":0-10,"craft":0-10},',
    '"overall":0-100,',
    '"flags":{"slop":false,"purple":false,"overwrought":false,"telling":false,"dry":false,"confusion":false},',
    '"strongest":"最打动你的一处（引用原句）",',
    '"weakest":"最干/最假的一处（引用原句）",',
    '"revise_notes":["改稿建议1","建议2","建议3"],',
    '"rationale":"一段总评"}'
  ].join('\n')
  const { parsed, meta } = await askJson({ system, user, maxTokens, model, reasoningEffort })
  return { ...parsed, meta }
}

function normalizeWinner(value) {
  const v = textOf(value).trim().toUpperCase()
  if (['A', 'B', 'TIE', '平', '平局'].includes(v)) return v.startsWith('T') || v === '平' || v === '平局' ? 'tie' : v
  return 'tie'
}

/**
 * 两稿多稿对比（pairwise）。双序对消位置偏置：每次把两稿分别放 X/Y 与 Y/X 各问一次，
 * 同一稿在两个顺序都赢才算赢；一边赢一边输则记平。
 */
export async function compareTexts({ a, b, aName = 'A', bName = 'B', title = '', model, reasoningEffort, maxTokens = 6000 } = {}) {
  const system = [
    '你是资深文学编辑与创意写作评测裁判。你要在两个匿名版本 X/Y 中判断哪一版作为小说正文更高级。',
    '不要因为哪一版更长、信息更多就偏向它；只看人物口吻、潜台词、情绪落点、感官具体、句子质感、节奏与连贯。',
    '克制不等于无温；具体不等于堆形容词；不要被辞藻骗。若两稿真的难分高下，判 tie。',
    '推理从简：先定结论，只核对两稿的关键差异，不逐段复述原文；预算有限，结论必须写在最终 JSON 里。'
  ].join('\n')
  const ask = async (xName, yName, xText, yText) => {
    const user = [
      `【对比任务】${title ? title + '：' : ''}两版正文写的是同一道题的不同稿。请以盲评方式判断哪一版更有艺术气息、更打动读者。`,
      `------ 版本 X（${xName}） ------`,
      '```text',
      textOf(xText).trim(),
      '```',
      `------ 版本 Y（${yName}） ------`,
      '```text',
      textOf(yText).trim(),
      '```',
      '',
      '【评判维度】',
      dimensionsBlock(),
      '',
      '【负向旗标（命中哪版就在 dim_winners 里判它输）】',
      flagsBlock(),
      '',
      '只输出 JSON：',
      '{"winner":"X|Y|tie","confidence":0-1,',
      '"dim_winner":{"voice":"X|Y|tie","emotion":"X|Y|tie","imagery":"X|Y|tie","prose":"X|Y|tie","craft":"X|Y|tie"},',
      '"flags":{"x":["slop"],"y":[]},',
      '"reason":"为什么这一版更好（具体到句子/手法，不要空话）"}'
    ].join('\n')
    const { parsed, meta } = await askJson({ system, user, maxTokens, model, reasoningEffort })
    return { ...parsed, meta }
  }
  const forward = await ask(aName, bName, a, b) // X=A, Y=B
  const backward = await ask(bName, aName, b, a) // X=B, Y=A
  const winnerOf = (res, xName, yName) => {
    const w = textOf(res?.winner).trim().toUpperCase()
    if (w === 'TIE' || w === '平' || w === '平局') return 'tie'
    if (w === 'X') return xName
    if (w === 'Y') return yName
    return 'tie'
  }
  const first = winnerOf(forward, aName, bName)
  const second = winnerOf(backward, bName, aName)
  const winner = first === second ? first : 'tie'
  const mapDims = (res, xName, yName) => {
    const out = {}
    for (const key of DIMENSION_KEYS) {
      const v = textOf(res?.dim_winner?.[key]).trim().toUpperCase()
      out[key] = v === 'X' ? xName : v === 'Y' ? yName : 'tie'
    }
    return out
  }
  const dimsForward = mapDims(forward, aName, bName)
  const dimsBackward = mapDims(backward, bName, aName)
  const dims = {}
  for (const key of DIMENSION_KEYS) dims[key] = dimsForward[key] === dimsBackward[key] ? dimsForward[key] : 'tie'
  return {
    a: aName,
    b: bName,
    winner,
    dimensionWinners: dims,
    orders: {
      forward: { winner: first, raw: forward },
      backward: { winner: second, raw: backward }
    }
  }
}

export function aggregateScores(scoreResult) {
  const s = scoreResult?.scores || {}
  const avg = DIMENSION_KEYS.reduce((sum, key) => sum + (Number(s[key]) || 0), 0) / DIMENSION_KEYS.length
  return { average: +avg.toFixed(2), overall: Number(scoreResult?.overall) || 0 }
}
