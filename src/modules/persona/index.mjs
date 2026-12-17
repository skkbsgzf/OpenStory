/**
 * OS-317 作家人格内核（persona.runtime@1）：纯读、零依赖、确定性。
 *
 * 数据货架：仓根 `personas/<id>/`（persona.json ＋ memories.json ＋ voice.md）。
 * 设计口径（output/persona/2026-12-16-writer-persona-architecture.md）：
 * - 身份常驻、记忆按需：core() ≤1,500 字常驻主编 system；voice() ≤700 字常驻写手 system；
 * - habits() ≤700 字（常驻习惯卡：开工、想起事情的方式、什么时候问立场、改稿、不想被打扰的；
 *   每条 ≤60 字、带 from 指回真实记忆；section('habits') 展开时附「来自：…」）；
 * - recall() 只给摘要（≤80 字/条，缺省与空命中提示来自人格包的 habitTools，缺省 2 条、物理上限 3 条）；
 *   memory() 才给全文（≤450 字）；stance() 只给判断台（立场条＋经历摘要＋先问的问题＋绝不为），不给结论；
 * - 一切超限只截断并告警，不抛（缺包时返回 error 信封，流水线照旧）。
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// OS-319a：人格自有库（persona.store/domain/graph）经本模块统一暴露，
// 与 persona.runtime 一起由 capabilityImplementations.mjs 登记（R-a 单一静态入口）。
import { personaStoreCapability } from './personaStore.mjs'
// OS-319b：人格书架（persona.shelf@1）与 store/domain/graph 一起由本模块统一暴露。
import { shelfCapability } from './shelf.mjs'

export const PERSONA_SPEC = 'openstory-persona@1'
export const PERSONA_MEMORIES_SPEC = 'openstory-persona-memories@1'
export const PERSONA_LIMITS = Object.freeze({
  core: 1500,
  voice: 700,
  habits: 700,
  habit: 60,
  recallHit: 80,
  recallDefault: 2,
  recallMin: 1,
  recallMax: 3,
  memory: 450,
  stance: 600,
  section: 1500,
  self: 300,
  from: 30,
  tags: 4
})

const KINDS = Object.freeze(['原生家庭', '校园', '职场', '女性', '社会', '感官', '手艺'])
const SECTIONS = Object.freeze(['stance', 'habits', 'voice', 'taste', 'state', 'limits'])
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/u
const DEFAULT_ROOT = resolve(fileURLToPath(new URL('../../../personas/', import.meta.url)))

/** 她会先问的问题（判断台固定五问；不替她下结论）。 */
const STANCE_ASK = Object.freeze([
  '这事里，谁在说话、谁没说话？',
  '钱从谁兜里出、最后落到谁兜里？',
  '哪一边是让日子能过下去的那一边？',
  '有没有哪句话听着体面，其实在替谁省事？',
  '先别急着站：等三天，反对的声音里有没有站得住的？'
])

const warned = new Set()
function warnOnce(key, message) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[persona] ${message}`)
}

function cp(str) {
  return Array.from(String(str ?? ''))
}

function chars(str) {
  return cp(str).length
}

function cut(str, max) {
  const list = cp(str)
  if (list.length <= max) return list.join('')
  return `${list.slice(0, Math.max(0, max - 1)).join('')}…`
}

function envelopeError(error, message, extra = {}) {
  return { ok: false, error, message, ...extra }
}

function personasRoot(options) {
  const dir = options && typeof options === 'object' ? options.dir || options.personasDir : ''
  if (dir && typeof dir === 'string') return resolve(dir)
  if (process.env.OPENSTORY_PERSONAS_DIR) return resolve(process.env.OPENSTORY_PERSONAS_DIR)
  return DEFAULT_ROOT
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function readJson(file) {
  const raw = readText(file)
  if (raw === null) return { ok: false, missing: true }
  try {
    return { ok: true, value: JSON.parse(raw) }
  } catch (error) {
    return { ok: false, missing: false, message: `JSON 解析失败：${error.message}` }
  }
}

/**
 * 装载人格包。返回 {ok:true, id, dir, persona, memories, voiceText, byId} 或 error 信封。
 * 缺包不抛：调用方（workflowRunner）按 ok=false 走「不注入、照常」。
 */
export function loadPersonaPack(id, options = {}) {
  const pid = String(id ?? '').trim()
  if (!ID_RE.test(pid)) return envelopeError('PERSONA_ID_INVALID', `人格 id 非法：${pid || '(空)'}`)
  const root = personasRoot(options)
  const dir = join(root, pid)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return envelopeError('PERSONA_NOT_FOUND', `人格包不存在：${dir}`, { id: pid })
  }
  const personaRes = readJson(join(dir, 'persona.json'))
  if (!personaRes.ok) {
    return envelopeError('PERSONA_INVALID', personaRes.missing ? '缺 persona.json' : personaRes.message, { id: pid })
  }
  const persona = personaRes.value
  if (!persona || typeof persona !== 'object' || Array.isArray(persona)) {
    return envelopeError('PERSONA_INVALID', 'persona.json 必须是对象', { id: pid })
  }
  if (persona.spec !== PERSONA_SPEC) {
    return envelopeError('PERSONA_INVALID', `persona.json spec 必须是 ${PERSONA_SPEC}`, { id: pid })
  }
  const memoriesRes = readJson(join(dir, 'memories.json'))
  let items = []
  if (memoriesRes.ok) {
    const value = memoriesRes.value
    if (value && Array.isArray(value.items)) items = value.items.filter((item) => item && typeof item === 'object' && item.id)
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      return envelopeError('PERSONA_INVALID', `memories.json spec 必须是 ${PERSONA_MEMORIES_SPEC}`, { id: pid })
    }
  } else if (!memoriesRes.missing) {
    return envelopeError('PERSONA_INVALID', memoriesRes.message, { id: pid })
  }
  const voiceFile = typeof persona.voice === 'string' && persona.voice.trim() ? persona.voice.trim() : 'voice.md'
  const voiceText = readText(join(dir, voiceFile))
  const byId = new Map()
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item)
  return {
    ok: true,
    id: pid,
    dir,
    persona,
    memories: items,
    voiceText,
    byId,
    counts: { memories: items.length, stance: Array.isArray(persona.stance) ? persona.stance.length : 0, taste: Array.isArray(persona.taste) ? persona.taste.length : 0, habits: Array.isArray(persona.habits) ? persona.habits.length : 0 }
  }
}

function loadOrError(id, options) {
  const pack = loadPersonaPack(id, options)
  return pack
}

/* ─────────────── 核心卡（主编常驻，≤1,500 字） ─────────────── */

function renderCore(pack) {
  const p = pack.persona
  const lines = []
  const who = [p.name, p.realName && p.realName !== p.name ? `（${p.realName}）` : ''].join('')
  lines.push(`我是${who}，写东西的人。${p.oneLine || ''}`.trim())
  if (p.self) lines.push(cut(p.self, PERSONA_LIMITS.self))
  const stance = Array.isArray(p.stance) ? p.stance : []
  if (stance.length) {
    lines.push('')
    lines.push('我的立场（遇到取舍，从这里出发）：')
    stance.forEach((item, index) => {
      const text = String(item?.text ?? '').trim()
      if (text) lines.push(`${index + 1}. ${text}`)
    })
  }
  if (p.thesis) {
    lines.push('')
    lines.push(`我真正想写的：${p.thesis}`)
  }
  const never = Array.isArray(p.never) ? p.never.filter(Boolean) : []
  if (never.length) {
    lines.push('')
    lines.push('我绝不为：')
    for (const item of never) lines.push(`- ${item}`)
  }
  const habit = Array.isArray(p.infoHabit) ? p.infoHabit.filter(Boolean) : []
  if (habit.length) {
    lines.push('')
    lines.push(`我怎么形成看法：${habit.join(' → ')}`)
  }
  let text = lines.join('\n').trim()
  if (chars(text) > PERSONA_LIMITS.core) {
    warnOnce(`core:${pack.id}`, `核心卡 ${chars(text)} 字超过上限 ${PERSONA_LIMITS.core}，已截断（persona=${pack.id}）`)
    text = `${cut(text, PERSONA_LIMITS.core - 6)}（已截断）`
  }
  return text
}

export function core(id, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  const text = renderCore(pack)
  const p = pack.persona
  return { ok: true, id: pack.id, name: p.name || pack.id, realName: p.realName || '', text, chars: chars(text) }
}

/* ─────────────── 声音卡（写手常驻，≤700 字） ─────────────── */

export function voice(id, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  if (pack.voiceText === null) {
    return envelopeError('PERSONA_VOICE_MISSING', `缺声音卡文件：${pack.dir}/voice.md`, { id: pack.id })
  }
  let text = pack.voiceText.trim()
  if (chars(text) > PERSONA_LIMITS.voice) {
    warnOnce(`voice:${pack.id}`, `声音卡 ${chars(text)} 字超过上限 ${PERSONA_LIMITS.voice}，已截断（persona=${pack.id}）`)
    text = `${cut(text, PERSONA_LIMITS.voice - 6)}（已截断）`
  }
  return { ok: true, id: pack.id, text, chars: chars(text) }
}

/* ─────────────── 习惯卡（她干活时的样子，≤700 字；每条 ≤60 字、来自记忆） ─────────────── */

function habitItems(pack) {
  const raw = pack.persona.habits
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : [])
  return list
    .map((item) => (item && typeof item === 'object' ? {
      id: String(item.id ?? '').trim(),
      group: String(item.group ?? '').trim() || '习惯',
      text: String(item.text ?? '').trim(),
      from: Array.isArray(item.from) ? item.from.map((mid) => String(mid ?? '').trim()).filter(Boolean) : []
    } : null))
    .filter((item) => item && item.text)
}

function renderHabits(pack, { withFrom = false } = {}) {
  const items = habitItems(pack)
  if (!items.length) return ''
  const order = []
  const groups = new Map()
  for (const item of items) {
    if (!groups.has(item.group)) {
      groups.set(item.group, [])
      order.push(item.group)
    }
    let line = `- ${cut(item.text, PERSONA_LIMITS.habit)}`
    if (withFrom && item.from.length) {
      const from = item.from.map((mid) => `${mid}（${memoryTitle(pack, mid)}）`).join('、')
      line += `（来自：${from}）`
    }
    groups.get(item.group).push(line)
  }
  return order.map((group) => `${group}\n${groups.get(group).join('\n')}`).join('\n')
}

export function habits(id, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  let text = renderHabits(pack, { withFrom: false }).trim()
  if (chars(text) > PERSONA_LIMITS.habits) {
    warnOnce(`habits:${pack.id}`, `习惯卡 ${chars(text)} 字超过上限 ${PERSONA_LIMITS.habits}，已截断（persona=${pack.id}）`)
    text = `${cut(text, PERSONA_LIMITS.habits - 6)}（已截断）`
  }
  return { ok: true, id: pack.id, text, chars: chars(text) }
}

/* ─────────────── 记忆召回（两段式第一段：只给摘要） ─────────────── */

function norm(value) {
  return String(value ?? '').toLowerCase().replace(/\s+/gu, ' ').trim()
}

const SPLIT_RE = /[\s,，。、；;：:？?！!「」『』"'“”‘’（）()【】\[\]…·—\-_/\\|]+/u

function queryTerms(query) {
  return norm(query).split(SPLIT_RE).filter(Boolean)
}

function queryGrams(terms) {
  const set = new Set()
  for (const term of terms) {
    const list = cp(term)
    if (list.length === 1) {
      set.add(term)
      continue
    }
    set.add(term)
    for (let i = 0; i < list.length - 1; i += 1) set.add(list[i] + list[i + 1])
  }
  return [...set]
}

function tagHit(tag, joined, terms) {
  const t = norm(tag)
  if (!t) return false
  if (joined.includes(t)) return true
  if (chars(t) < 2) return false
  return terms.some((term) => chars(term) >= 2 && (t.includes(term) || term.includes(t)))
}

function scoreMemory(item, joined, terms, grams) {
  const tags = (Array.isArray(item.tags) ? item.tags : []).map(norm)
  const tagHits = tags.filter((tag) => tagHit(tag, joined, terms)).length
  const title = norm(item.title)
  const digest = norm(item.digest)
  const detail = norm(item.detail)
  const use = norm(item.use)
  const countIn = (text) => (text ? grams.filter((gram) => text.includes(gram)).length : 0)
  // use 是「写什么场面能用」的桥：场景词（饭桌／深夜／医院）多半先撞上它。
  return tagHits * 3 + countIn(title) * 2 + countIn(digest) * 1 + countIn(use) * 1 + countIn(detail) * 0.5
}

function clampLimit(limit, fallback = PERSONA_LIMITS.recallDefault, max = PERSONA_LIMITS.recallMax) {
  const n = Number(limit)
  const base = Number.isFinite(n) ? Math.trunc(n) : Math.trunc(Number(fallback))
  const int = Number.isFinite(base) ? base : PERSONA_LIMITS.recallDefault
  if (int < PERSONA_LIMITS.recallMin) return PERSONA_LIMITS.recallMin
  if (int > max) return max
  return int
}

function habitToolsOf(pack) {
  const cfg = pack.persona.habitTools
  return cfg && typeof cfg === 'object' ? cfg : {}
}

/**
 * recall(id, query, { kind?, limit? }, options?)
 * 打分：tags 命中 ×3 ＋ title 二元组 ×2 ＋ digest 二元组 ×1 ＋ use 二元组 ×1 ＋ detail 二元组 ×0.5；
 * kind 给了硬过滤；同分按 id 升序；确定性、零依赖、不联网。
 * 缺省条数与空命中提示来自人格包的 habitTools（她平时翻两三条就够、没想起来就先不找）；
 * 1–3 只是物理上限（防上下文爆），不在提示里对人设说。
 */
export function recall(id, query, opts = {}, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  const safeOpts = opts && typeof opts === 'object' ? opts : {}
  const text = String(query ?? '').trim()
  const terms = queryTerms(text)
  if (!terms.length) {
    return envelopeError('PERSONA_QUERY_EMPTY', 'recall 需要 query（场景词，如「相亲 年龄」「深夜 便利店」）', { id: pack.id })
  }
  let kind = null
  if (safeOpts.kind !== undefined && safeOpts.kind !== null && String(safeOpts.kind).trim() !== '') {
    kind = String(safeOpts.kind).trim()
    if (!KINDS.includes(kind)) {
      return envelopeError('PERSONA_KIND_UNKNOWN', `kind 只能是：${KINDS.join('、')}`, { id: pack.id, kind })
    }
  }
  const habitTools = habitToolsOf(pack)
  const limit = clampLimit(safeOpts.limit, habitTools.recallDefault)
  const joined = norm(text)
  const grams = queryGrams(terms)
  const pool = kind ? pack.memories.filter((item) => item.kind === kind) : pack.memories
  const ranked = pool
    .map((item, index) => ({ item, index, score: scoreMemory(item, joined, terms, grams) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (a.item.id !== b.item.id) return a.item.id < b.item.id ? -1 : 1
      return a.index - b.index
    })
    .slice(0, limit)
    .map(({ item, score }) => ({
      id: item.id,
      kind: item.kind || '',
      title: item.title || '',
      digest: cut(item.digest || '', PERSONA_LIMITS.recallHit),
      tags: (Array.isArray(item.tags) ? item.tags : []).slice(0, PERSONA_LIMITS.tags),
      use: item.use || '',
      score: Math.round(score * 100) / 100
    }))
  const payload = { ok: true, id: pack.id, query: text, kind, limit, hits: ranked }
  if (!ranked.length) {
    const miss = typeof habitTools.recallMiss === 'string' ? habitTools.recallMiss.trim() : ''
    payload.hint = miss || (kind ? `「${kind}」里没有直接命中：换个更具体的词，或去掉 kind 再试` : '没有直接命中：换成更具体的场景词（如「相亲」「加班」「租房」「菜市场」）再试')
  }
  payload.chars = chars(JSON.stringify({ hits: ranked.map(({ score, ...hit }) => hit) }))
  return payload
}

/* ─────────────── 单条记忆全文（≤450 字） ─────────────── */

export function memory(id, mid, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  const key = String(mid ?? '').trim()
  const item = pack.byId.get(key)
  if (!item) return envelopeError('PERSONA_MEMORY_NOT_FOUND', `没有这条记忆：${key || '(空)'}`, { id: pack.id, memoryId: key })
  const detail = cut(item.detail || '', PERSONA_LIMITS.memory)
  return {
    ok: true,
    id: item.id,
    kind: item.kind || '',
    when: item.when || '',
    title: item.title || '',
    detail,
    tone: item.tone || '',
    use: item.use || '',
    chars: chars(detail)
  }
}

/* ─────────────── 判断台（立场条＋经历摘要＋先问的问题＋绝不为；不给结论） ─────────────── */

function compressNever(list) {
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const text = String(item ?? '').trim()
    if (!text) continue
    const head = norm(text).includes('——') || text.includes('——') ? text.split('——')[0].trim() : text
    out.push(cut(head, 18))
  }
  return out
}

function memorySnippet(pack, mid) {
  const item = pack.byId.get(mid)
  if (!item) return String(mid)
  const text = `${item.title || ''}${item.title ? '：' : ''}${item.digest || ''}`
  return cut(text, PERSONA_LIMITS.from)
}

export function stance(id, question, facts = [], options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  const q = String(question ?? '').trim()
  if (!q) return envelopeError('PERSONA_QUERY_EMPTY', 'persona_stance 需要 question（拿不准的那件事）', { id: pack.id })
  const factList = Array.isArray(facts) ? facts.map((item) => String(item ?? '').trim()).filter(Boolean) : (facts ? [String(facts).trim()] : [])
  const qText = norm([q, ...factList].join(' '))
  const qGrams = queryGrams(queryTerms(qText)).filter((gram) => chars(gram) >= 2)
  const stances = Array.isArray(pack.persona.stance) ? pack.persona.stance : []
  const scored = stances
    .map((item, index) => {
      const body = norm(item?.text)
      let score = 0
      for (const word of Array.isArray(item?.when) ? item.when : []) {
        const w = norm(word)
        if (w && qText.includes(w)) score += 2
      }
      const shared = body ? qGrams.filter((gram) => body.includes(gram)).length : 0
      if (shared >= 2) score += shared * 0.3
      return { item, index, score }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index))
    .slice(0, 2)
  const lens = scored.map(({ item }) => ({
    id: item.id || '',
    text: item.text || '',
    from: (Array.isArray(item.from) ? item.from : []).map((mid) => memorySnippet(pack, mid))
  }))
  const payload = {
    ok: true,
    id: pack.id,
    question: q,
    lens,
    ask: [...STANCE_ASK],
    avoid: compressNever(pack.persona.never)
  }
  payload.chars = chars(JSON.stringify({ lens, ask: payload.ask, avoid: payload.avoid }))
  if (payload.chars > PERSONA_LIMITS.stance) {
    warnOnce(`stance:${pack.id}`, `判断台 ${payload.chars} 字超过上限 ${PERSONA_LIMITS.stance}，已裁短 from（persona=${pack.id}）`)
    payload.lens = lens.map((row) => ({ ...row, from: row.from.map((s) => cut(s, 16)) }))
    payload.ask = payload.ask.slice(0, 3)
    payload.chars = chars(JSON.stringify({ lens: payload.lens, ask: payload.ask, avoid: payload.avoid }))
  }
  return payload
}

/* ─────────────── 分节展开（read_persona；每节 ≤1,500 字） ─────────────── */

function memoryTitle(pack, mid) {
  const item = pack.byId.get(mid)
  return item ? item.title || mid : mid
}

function renderSection(pack, name) {
  const p = pack.persona
  if (name === 'stance') {
    const stances = Array.isArray(p.stance) ? p.stance : []
    return stances.map((item) => {
      const from = (Array.isArray(item.from) ? item.from : []).map((mid) => `${mid}（${memoryTitle(pack, mid)}）`).join('、')
      return [`${item.id}｜${item.text}`, `  何时用：${(item.when || []).join('、')}`, from ? `  来自：${from}` : ''].filter(Boolean).join('\n')
    }).join('\n\n')
  }
  if (name === 'limits') {
    return (Array.isArray(p.limits) ? p.limits : []).map((item) => `- ${item}`).join('\n')
  }
  if (name === 'state') {
    const state = p.state && typeof p.state === 'object' ? p.state : {}
    return [`近况：${state.recent || '（未填）'}`, state.updatedAt ? `更新：${state.updatedAt}` : ''].filter(Boolean).join('\n')
  }
  if (name === 'taste') {
    const groups = new Map()
    for (const item of Array.isArray(p.taste) ? p.taste : []) {
      const kind = item.kind || '其他'
      if (!groups.has(kind)) groups.set(kind, [])
      groups.get(kind).push(`- 《${item.work}》：${item.took}`)
    }
    return [...groups.entries()].map(([kind, rows]) => `${kind}：\n${rows.join('\n')}`).join('\n\n')
  }
  if (name === 'voice') {
    return pack.voiceText === null ? '' : pack.voiceText.trim()
  }
  if (name === 'habits') {
    return renderHabits(pack, { withFrom: true }).trim()
  }
  return ''
}

export function section(id, name, options = {}) {
  const pack = loadOrError(id, options)
  if (!pack.ok) return pack
  const key = String(name ?? '').trim()
  if (!SECTIONS.includes(key)) {
    return envelopeError('PERSONA_SECTION_UNKNOWN', `section 只能是：${SECTIONS.join('、')}（核心卡已常驻，不收 core）`, { id: pack.id, section: key })
  }
  if (key === 'voice' && pack.voiceText === null) {
    return envelopeError('PERSONA_VOICE_MISSING', `缺声音卡文件：${pack.dir}/voice.md`, { id: pack.id })
  }
  let text = renderSection(pack, key)
  if (chars(text) > PERSONA_LIMITS.section) {
    warnOnce(`section:${pack.id}:${key}`, `节 ${key} 共 ${chars(text)} 字超过上限 ${PERSONA_LIMITS.section}，已截断（persona=${pack.id}）`)
    text = `${cut(text, PERSONA_LIMITS.section - 6)}（已截断）`
  }
  return { ok: true, id: pack.id, section: key, text, chars: chars(text) }
}

/* ─────────────── 清单（工具/测试用：列出可用人格包） ─────────────── */

export function list(options = {}) {
  const root = personasRoot(options)
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return envelopeError('PERSONA_ROOT_MISSING', `人格货架不存在：${root}`)
  }
  const rows = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue
    const pack = loadPersonaPack(entry.name, { dir: root })
    if (!pack.ok) continue
    rows.push({
      id: pack.id,
      name: pack.persona.name || pack.id,
      oneLine: pack.persona.oneLine || '',
      memories: pack.counts.memories
    })
  }
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { ok: true, root, personas: rows }
}

export const personaCapability = Object.freeze({
  'persona.runtime': Object.freeze({
    core,
    voice,
    habits,
    recall,
    memory,
    stance,
    section,
    list,
    load: loadPersonaPack,
    // OS-319c：限幅真源经能力句柄下发（解析器只转发函数属性，故用函数形态）——
    // 宿主不静态 import 模块实现（R-b），也不另立游离于 PERSONA_LIMITS 之外的新阈值常量。
    // write_study_note 的正文上限复用 section，study 笔记的召回摘要复用 recallHit（≤80 字）。
    limits: () => PERSONA_LIMITS
  }),
  ...personaStoreCapability,
  ...shelfCapability
})

export async function activate(context) {
  return { capabilities: personaCapability }
}
