/**
 * 都市女频短篇验收（手工跑，不进 33 道自动门禁——它要真模型，不可重复）。
 *
 * 验的不是「模型会不会写小说」，而是三件事同时成立：
 *   ① 知识包从产品货架装载 → 内容真被读进创作输入（不是空壳）；
 *   ② 产品内 Agent 用作者本机配置的真模型（agent-config.json）出提案与大纲；
 *   ③ 大纲真落成故事源事实链，推演引擎真跑起来，剧情图谱（因果图／张力／标准线／负债）
 *      是从库里的真数据投影出来的，不是脚本编的。
 *
 * 用法：
 *   node tools/verify/verify-dushi-nvpin-acceptance.mjs [--out docs/verify] [--rounds 3]
 *
 * 隔离：端口 0 的临时 daemon、临时 LOCALAPPDATA/APPDATA、临时库目录；不连 8807、不碰作者真库。
 * 唯一读作者本机的只有 agent-config.json（真模型凭据），且只报模型名与端点主机，不回显 key。
 * 缺凭据 → BLOCKED 如实退出，不伪造提案、不用假上游冒充「真跑」。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDaemon } from '../../src/host/daemon.mjs'
import { stableEntryId, validateFactEntry } from '../../src/modules/fact/fact/domain/index.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PACK_ID = 'dushi-nvpin'
const BOOK_ID = 'dushi-duanpian'
const DOMAIN = '都市女频短篇'
const DRAMATIC = ['推进', '转折', '揭示', '压制', '缓冲', '铺垫', '人物']
const SLOTS = ['power_levels', 'abilities', 'rules', 'locations', 'items', 'orgs', 'roles', 'creatures', 'concepts', 'events', 'other']

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? String(process.argv[index + 1] ?? '') : fallback
}

const options = {
  out: resolve(arg('out', join(REPO, 'docs', 'verify'))),
  rounds: Math.max(1, Math.min(6, Number(arg('rounds', '3')) || 3))
}

function block(code, message, details = {}) {
  console.log(JSON.stringify({ ok: false, blocked: true, code, message, ...details }, null, 2))
  process.exit(2)
}

const agentConfigPath = join(String(process.env.LOCALAPPDATA || ''), 'OpenStory', 'openstory', 'agent-config.json')
if (!existsSync(agentConfigPath)) {
  block('AGENT_NOT_CONFIGURED', '本机没有 agent-config.json：真模型验收无法进行（不降级成假上游）', { lookedAt: '%LOCALAPPDATA%/OpenStory/openstory/agent-config.json' })
}

/* ---------- 临时 daemon 与 API 薄壳 ---------- */

const base = await mkdtemp(join(tmpdir(), 'os-dushi-acceptance-'))
const appData = join(base, 'appdata')
await mkdir(appData, { recursive: true })
const env = { ...process.env, LOCALAPPDATA: appData, APPDATA: appData }
const preferencesPath = join(base, 'libraries.json')
await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [] }, null, 2), 'utf-8')

const daemon = await startDaemon({ port: 0, root: '', preferencesPath, agentConfigPath, env, logger: { log() {} } })
const origin = `http://127.0.0.1:${daemon.port}`

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(240_000)
  })
  const payload = await response.json().catch(() => null)
  return { status: response.status, payload }
}

async function must(path, spec, label) {
  const result = await api(path, spec)
  if (result.status !== 200 || result.payload?.ok !== true) {
    throw new Error(`${label} 失败：${result.status} ${JSON.stringify(result.payload)?.slice(0, 400)}`)
  }
  return result.payload
}

/* ---------- 真模型（产品内 Agent 通道） ---------- */

async function agentChat({ root, content, label }) {
  // 上游联网偶发 fetch failed：重试两次（真模型调用有成本，但比一次抖动就整轮作废便宜）。
  let response = null
  let last = ''
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      response = await fetch(`${origin}/api/agent/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ root, content, ephemeral: true }),
        signal: AbortSignal.timeout(300_000)
      })
    } catch (error) {
      last = String(error?.message ?? error)
      response = null
    }
    if (response?.status === 200) break
    if (response) last = `${response.status} ${await response.text().catch(() => '')}`
    await new Promise((done) => setTimeout(done, 3000 * attempt))
  }
  if (!response || response.status !== 200) {
    throw new Error(`${label}：/api/agent/chat 不可用（重试 3 次）${last}`.slice(0, 400))
  }
  const raw = await response.text()
  let text = ''
  let thinking = 0
  let applied = null
  const notices = []
  let failure = null
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue
    let frame = null
    try { frame = JSON.parse(line.slice(5).trim()) } catch { continue }
    if (frame.type === 'start') applied = frame.applied ?? null
    else if (frame.type === 'notice') notices.push(String(frame.text ?? ''))
    else if (frame.type === 'delta') text += String(frame.text ?? '')
    else if (frame.type === 'thinking') thinking += String(frame.text ?? '').length
    else if (frame.type === 'error') failure = frame.error ?? { code: 'ERROR', message: '未知错误' }
  }
  if (failure) throw new Error(`${label}：${failure.code} ${failure.message}`)
  if (!text.trim()) throw new Error(`${label}：模型回空正文`)
  return { text: text.trim(), applied, notices, thinkingChars: thinking }
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)```/u)
  const body = fenced ? fenced[1] : text
  const start = body.indexOf('{')
  if (start < 0) throw new Error('模型输出里没有 JSON 对象')
  let depth = 0
  for (let index = start; index < body.length; index += 1) {
    const ch = body[index]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        const slice = body.slice(start, index + 1)
        try { return JSON.parse(slice) } catch { return JSON.parse(slice.replace(/,\s*([}\]])/gu, '$1')) }
      }
    }
  }
  throw new Error('模型输出的 JSON 不闭合')
}

/* ---------- 事实条目（信封由脚本构造，内容来自模型） ---------- */

function entryOf(layer, name, extra = {}) {
  const slot = layer === 'worldview' ? (extra.slot ?? 'other') : ''
  const provenance = {
    mode: 'author', book: extra.book ?? '验收样书', book_id: BOOK_ID,
    chapters: Number.isInteger(extra.chapter) ? [extra.chapter] : [1],
    scenes: [], extractor: 'dushi-nvpin-acceptance'
  }
  const value = {
    schema: 'fact.data/v3',
    id: stableEntryId({ layer, domain: DOMAIN, slot, name }),
    layer, name, domain: DOMAIN, status: 'adopted', provenance,
    fingerprint: { vec: null, metrics: { source: 'dushi-nvpin-acceptance' } },
    ...extra
  }
  if (layer === 'worldview') value.slot = slot
  delete value.chapter
  delete value.book
  return value
}

function buildEntries(spec) {
  const entries = []
  const settings = Array.isArray(spec.settings) ? spec.settings : []
  for (const item of settings) {
    const name = String(item?.name ?? '').trim()
    if (!name) continue
    entries.push(entryOf('worldview', name, {
      slot: SLOTS.includes(String(item?.slot)) ? String(item.slot) : 'other',
      definition: String(item?.definition ?? '').trim() || name
    }))
  }
  for (const item of Array.isArray(spec.characters) ? spec.characters : []) {
    const name = String(item?.name ?? '').trim()
    if (!name) continue
    const tier = ['protagonist', 'supporting', 'minor'].includes(item?.castRole) ? item.castRole : 'supporting'
    entries.push(entryOf('character', name, {
      // castRole 是对象不是字符串：tier ＋ 塑造目标 ＋ 剧情作用（作者模式缺后两项只告警不拦）。
      castRole: { tier, goal: String(item?.trajectory ?? '').trim(), plotFunction: String(item?.identity ?? '').trim() },
      identity: String(item?.identity ?? '').trim(),
      personality: String(item?.personality ?? '').trim(),
      trajectory: String(item?.trajectory ?? '').trim()
    }))
  }
  const beats = (Array.isArray(spec.beats) ? spec.beats : []).map((beat, index) => ({
    id: `b${index + 1}`,
    chapter: Number.isInteger(beat?.chapter) ? beat.chapter : 1,
    function: DRAMATIC.includes(beat?.function) ? beat.function : '推进',
    title: String(beat?.title ?? `第${index + 1}拍`).trim(),
    summary: String(beat?.summary ?? '').trim(),
    causes: Array.isArray(beat?.causes) ? beat.causes.map((ref) => String(ref).trim()).filter(Boolean) : [],
    cost: beat?.cost === true,
    reveals: Array.isArray(beat?.reveals) ? beat.reveals.map((ref) => String(ref).trim()).filter(Boolean) : []
  }))
  const beatIds = new Set(beats.map((beat) => beat.id))
  for (const beat of beats) beat.causes = beat.causes.filter((ref) => beatIds.has(ref) && ref !== beat.id)

  // 先建伏笔条目：模型给的是 h1／h2 这类短引用，因果图的揭示边认的是条目 id，必须映射一次。
  const hypothesisEntries = []
  const hypothesisIdByRef = new Map()
  for (const item of Array.isArray(spec.hypotheses) ? spec.hypotheses : []) {
    const name = String(item?.name ?? '').trim()
    if (!name) continue
    const ref = String(item?.id ?? '').trim()
    const seedRound = beatIndex(beats, String(item?.seedBeat ?? '').trim())
    const chapter = seedRound ? beats[seedRound - 1].chapter : 1
    const entry = entryOf('plot', name, {
      chapter,
      hypothesis: true, open: true,
      definition: String(item?.definition ?? '').trim() || name,
      seededAt: { round: seedRound || 1, chapter }
    })
    if (ref) hypothesisIdByRef.set(ref, entry.id)
    hypothesisEntries.push(entry)
  }
  const hypothesisIds = new Set(hypothesisIdByRef.values())

  for (const beat of beats) {
    const reveals = beat.reveals.map((ref) => hypothesisIdByRef.get(ref) ?? ref).filter((ref) => hypothesisIds.has(ref))
    entries.push(entryOf('plot', beat.title, {
      chapter: beat.chapter,
      definition: beat.summary,
      events: [{
        id: beat.id, index: 1, title: beat.title, content: beat.summary,
        function: beat.function, causes: beat.causes, reveals,
        // 没有前序因的拍＝根前提（开局已成立的事实）。不标它，标准线会判整条链「孤岛无根」。
        isRoot: beat.causes.length === 0,
        chapter: beat.chapter, round: beat.chapter, cost: beat.cost ? { kind: '代价', note: '本拍以代价收束' } : null
      }]
    }))
  }
  entries.push(...hypothesisEntries)
  return { entries, beats, hypothesisIds, hypothesisRefs: [...hypothesisIdByRef] }
}

function beatIndex(beats, beatId) {
  const index = beats.findIndex((beat) => beat.id === beatId)
  return index < 0 ? 0 : index + 1
}

/* ---------- 编排图（从真实因果图投影渲染 SVG） ---------- */

function escapeXml(value) {
  return String(value ?? '').replace(/[<>&"']/gu, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]))
}

/** 交付件里只用到 markdown 的一小撮（标题／列表／引用／粗体／行内码），自己转一下，不引依赖。 */
function mdToHtml(source) {
  const inline = (value) => escapeXml(value)
    .replace(/\*\*(.+?)\*\*/gu, '<strong>$1</strong>')
    .replace(/`([^`]+?)`/gu, '<code>$1</code>')
  const out = []
  let inList = false
  for (const raw of String(source ?? '').split(/\r?\n/u)) {
    const line = raw.trim()
    if (!line) {
      if (inList) { out.push('</ul>'); inList = false }
      continue
    }
    const heading = /^(#{1,4})\s+(.*)$/u.exec(line)
    if (heading) {
      if (inList) { out.push('</ul>'); inList = false }
      const level = Math.min(6, heading[1].length + 1)
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }
    if (/^>\s?/u.test(line)) {
      if (inList) { out.push('</ul>'); inList = false }
      out.push(`<blockquote>${inline(line.replace(/^>\s?/u, ''))}</blockquote>`)
      continue
    }
    if (/^[-*]\s+/u.test(line)) {
      if (!inList) { out.push('<ul>'); inList = true }
      out.push(`<li>${inline(line.replace(/^[-*]\s+/u, ''))}</li>`)
      continue
    }
    if (inList) { out.push('</ul>'); inList = false }
    out.push(`<p>${inline(line)}</p>`)
  }
  if (inList) out.push('</ul>')
  return out.join('\n')
}

function renderGraphSvg({ graph, title, hypoRefs = new Map() }) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const eventNodes = nodes.filter((node) => node.kind === 'event')
  const hypNodes = nodes.filter((node) => node.kind === 'hypothesis')
  const clockNodes = nodes.filter((node) => node.kind === 'clock')
  const chapters = [...new Set(eventNodes.map((node) => (Number.isInteger(node.chapter) ? node.chapter : 1)))].sort((a, b) => a - b)
  const colWidth = 250
  const boxH = 74
  const gap = 26
  const top = 92
  const left = 28
  const pos = new Map()
  for (const chapter of chapters) {
    const column = eventNodes.filter((node) => (Number.isInteger(node.chapter) ? node.chapter : 1) === chapter)
    column.forEach((node, row) => {
      pos.set(node.id, { x: left + (chapter - 1) * colWidth, y: top + row * (boxH + gap), w: colWidth - 56, h: boxH })
    })
  }
  const hypY = top + Math.max(1, ...[...new Set(chapters.map((chapter) => eventNodes.filter((node) => (Number.isInteger(node.chapter) ? node.chapter : 1) === chapter).length))]) * (boxH + gap) + 28
  hypNodes.forEach((node, index) => pos.set(node.id, { x: left + index * colWidth, y: hypY, w: colWidth - 56, h: 58, dashed: true }))
  const clockY = hypY + (hypNodes.length ? 96 : 0)
  clockNodes.forEach((node, index) => pos.set(node.id, { x: left + index * colWidth, y: clockY, w: colWidth - 56, h: 58, clock: true }))

  const height = Math.max(320, clockY + (clockNodes.length ? 100 : hypNodes.length ? 90 : 40))
  const width = left * 2 + Math.max(1, chapters.length) * colWidth
  const tones = { 推进: '#3b82f6', 转折: '#f97316', 揭示: '#a855f7', 压制: '#ef4444', 缓冲: '#14b8a6', 铺垫: '#eab308', 人物: '#64748b' }
  const parts = []
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif">`)
  parts.push('<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8"/></marker><marker id="arrowHyp" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a855f7"/></marker></defs>')
  parts.push(`<rect width="${width}" height="${height}" fill="#0f1115"/>`)
  parts.push(`<text x="${left}" y="34" fill="#e8eaed" font-size="18" font-weight="600">${escapeXml(title)}</text>`)
  parts.push(`<text x="${left}" y="58" fill="#8b93a1" font-size="12">实线=因果（causes）｜紫虚线=揭示（reveals）｜底部灰框=伏笔悬念（未收）与时钟线头</text>`)
  for (const chapter of chapters) {
    parts.push(`<text x="${left + (chapter - 1) * colWidth}" y="${top - 14}" fill="#5f6b7d" font-size="12">第 ${chapter} 章</text>`)
  }
  for (const edge of edges) {
    const from = pos.get(edge.from)
    const to = pos.get(edge.to)
    if (!from || !to) continue
    const x1 = from.x + from.w / 2
    const y1 = from.y + from.h
    const x2 = to.x + to.w / 2
    const y2 = to.y
    const mid = (y1 + y2) / 2
    const hyp = edge.kind === 'reveals'
    parts.push(`<path d="M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}" fill="none" stroke="${hyp ? '#a855f7' : '#94a3b8'}" stroke-width="1.6" ${hyp ? 'stroke-dasharray="5 4"' : ''} marker-end="url(#${hyp ? 'arrowHyp' : 'arrow'})" opacity="0.85"/>`)
  }
  for (const node of [...eventNodes, ...hypNodes, ...clockNodes]) {
    const box = pos.get(node.id)
    if (!box) continue
    const tone = node.kind === 'event' ? (tones[node.function] || '#475569') : node.kind === 'hypothesis' ? '#a855f7' : '#eab308'
    const dash = box.dashed || box.clock ? 'stroke-dasharray="4 4"' : ''
    parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10" fill="#171a21" stroke="${tone}" stroke-width="1.5" ${dash}/>`)
    parts.push(`<rect x="${box.x}" y="${box.y}" width="4" height="${box.h}" rx="2" fill="${tone}"/>`)
    const short = hypoRefs.get(node.id) ?? ''
    const label = `${short ? `${short} ` : ''}${String(node.label ?? '')}`.slice(0, 18)
    const tag = node.kind === 'event'
      ? [node.source ? `${node.badge || ''}${node.source}` : '', node.function ?? ''].filter(Boolean).join(' · ') || '事件'
      : node.kind === 'hypothesis' ? (node.open ? '伏笔 · 未收' : '伏笔 · 已收') : `线头 ${node.value ?? 0}/${node.max ?? 6}`
    parts.push(`<text x="${box.x + 16}" y="${box.y + 28}" fill="#e8eaed" font-size="14" font-weight="600">${escapeXml(label)}</text>`)
    parts.push(`<text x="${box.x + 16}" y="${box.y + 50}" fill="#8b93a1" font-size="11">${escapeXml(tag)}</text>`)
  }
  parts.push('</svg>')
  return parts.join('\n')
}

/* ---------- 主流程 ---------- */

const report = { ok: false, spec: 'openstory.dushi-nvpin-acceptance@1', steps: [], model: {}, knowledge: {}, graph: {}, agent: {}, artifacts: {} }

try {
  const config = await must('/api/agent/config', {}, '读 Agent 配置')
  const endpointHost = (() => { try { return new URL(config.endpoint).host } catch { return '' } })()
  report.model = { configured: config.configured === true, model: config.model ?? '', endpointHost, apiKeyMasked: config.apiKeyMasked ?? '' }
  if (config.configured !== true) block('AGENT_NOT_CONFIGURED', 'agent-config 未配置 text 端点/模型')

  // 1) 建库 + 简报（体裁＝短故事，篇幅 6000–16000 字）
  const root = join(base, '都市女频短篇（验收）')
  await must('/api/library/create', { method: 'POST', body: { path: root, name: '都市女频短篇（验收）', primaryCarrier: 'openstory.carrier.novel' } }, '建库')
  await must('/api/brief', { method: 'PUT', body: { root, genre: 'short-story', deliverables: ['novel'], length: { unit: 'chars', total: { min: 6000, target: 9000, max: 16000 } } } }, '写简报')
  report.steps.push({ name: '建库与简报', ok: true, genre: 'short-story' })

  // 2) 知识包：货架上看得见 → 装 → 读原文
  const shelfBefore = await must('/api/knowledge/libraries', {}, '列知识库')
  const shelfRow = (shelfBefore.shelf ?? []).find((item) => item.id === PACK_ID)
  if (!shelfRow) throw new Error(`产品货架上没有 ${PACK_ID}：${JSON.stringify((shelfBefore.shelf ?? []).map((item) => item.id))}`)
  const installed = shelfRow.installed === true
    ? { library: shelfRow }
    : await must('/api/knowledge/pack/install', { method: 'POST', body: { id: PACK_ID, confirm: true } }, `装包 ${PACK_ID}`)
  const catalog = await must(`/api/knowledge/documents?libraryId=${PACK_ID}`, {}, '列包内文档')
  const docs = Array.isArray(catalog.documents) ? catalog.documents : []
  const digest = []
  for (const doc of docs) {
    const read = await must(`/api/knowledge/document?libraryId=${PACK_ID}&documentRef=${encodeURIComponent(doc.ref)}`, {}, `读文档 ${doc.ref}`)
    const text = String(read.document?.text ?? '').trim()
    if (text) digest.push({ ref: doc.ref, title: read.document?.title ?? doc.title ?? doc.ref, chars: text.length, text })
  }
  const knowledgeInput = digest.map((doc) => `## ${doc.title}（${doc.ref}）\n${doc.text}`).join('\n\n').slice(0, 12_000)
  report.knowledge = {
    packId: PACK_ID, shelfVisible: true, installedNow: installed.library ? true : false,
    librarySource: installed.library?.source ?? shelfRow.source ?? '',
    docs: digest.map((doc) => ({ ref: doc.ref, chars: doc.chars })),
    docsRead: digest.length, inputChars: knowledgeInput.length
  }
  report.steps.push({ name: `装知识包 ${PACK_ID}`, ok: true, docs: digest.length, inputChars: knowledgeInput.length })

  // 2b) 创作通路：短故事体裁下，知识包导览技能必须在「会被注入的 craft 技能」里。
  //     HTTP 上游不发 applied 帧（那是 DSH 通道才有的），所以从产品自己的技能端点证实：
  //     /api/skills?genre=short-story 是 systemPromptFor 注入 craft 的同一份过滤结果。
  const skillShelf = await must('/api/skills?genre=short-story', {}, '列体裁技能')
  const craftSkills = (skillShelf.skills ?? []).filter((skill) => skill.category === 'craft')
  const routerSkill = craftSkills.find((skill) => skill.name === 'knowledge-pack-router')
  report.agent.craftSkills = craftSkills.map((skill) => skill.name)
  report.agent.routerInjected = Boolean(routerSkill)
  report.steps.push({ name: '创作通路（craft 注入面）', ok: Boolean(routerSkill), craft: craftSkills.length })

  // 3) Agent 第一轮：提案 + 分拍大纲（真模型）
  const proposalPrompt = [
    '任务：为一个「现代都市女频短篇」写一份可直接开工的故事提案。字数控制在 900–1300 字。',
    '',
    '硬约束：',
    '- 单篇短故事，6000–16000 字，一段式张力：开头三句定生死，中段单冲突递进，结尾回扣开头。',
    '- 不许铺世界观、不许写背景介绍、不许章末升华、不许多线并进。',
    '- 主角必须是当代都市女性，职业与处境要具体（公司、行业、岗位、城市层级都要落地）。',
    '- 冲突要有现实抓手：钱、职位、名声、亲密关系、原生家庭，任选一条做主线，其余做压力。',
    '',
    '请严格按下面小节输出（用 markdown 标题）：',
    '## 一句话卖点',
    '## 目标读者',
    '## 人物（主角／对手／关键配角，各一段，写清欲望、软肋、手里有什么牌）',
    '## 分拍大纲（8–10 拍，每拍一行：拍名｜地点｜目标｜受阻｜转折与代价｜结果｜戏剧功能）',
    '## 伏笔（2 条：什么时候种、什么时候收、收了以后改写哪一拍的意思）',
    '## 结尾回扣',
    '',
    '下面是从产品知识包里读到的题材资料（都市女频套路、经典桥段、常识硬伤、人物三件套、短篇结构）。',
    '这些是你唯一的题材依据：能用就用，用了要贴合本篇，别把资料原文抄进提案。',
    '',
    knowledgeInput
  ].join('\n')
  const proposal = await agentChat({ root, content: proposalPrompt, label: '提案' })
  report.agent.proposal = { chars: proposal.text.length, thinkingChars: proposal.thinkingChars, notices: proposal.notices }
  report.steps.push({ name: 'Agent 提案（真模型）', ok: true, chars: proposal.text.length })

  // 4) Agent 第二轮：结构化编排（喂回提案，出机械可落库的 JSON）
  const structurePrompt = [
    '下面是一份已经写好的都市女频短篇提案。请把它转成结构化编排 JSON —— 只输出一个 JSON 对象，不要任何解释。',
    '',
    'JSON 形状（字段一个都不能少，数组别省）：',
    '{',
    '  "title": "书名",',
    '  "logline": "一句话卖点",',
    '  "settings": [ { "name": "设定名", "slot": "locations|rules|roles|orgs|concepts|items|events|other", "definition": "一句话说清这条设定在本篇怎么用" } ],',
    '  "characters": [ { "name": "人名", "castRole": "protagonist|supporting|minor", "identity": "身份", "personality": "性格", "trajectory": "本篇里的走向" } ],',
    '  "beats": [ { "chapter": 1, "function": "推进|转折|揭示|压制|缓冲|铺垫|人物", "title": "拍名", "summary": "80–140 字：谁在哪要什么、被什么挡住、付了什么代价、局面变成什么样", "causes": ["前序拍 id"], "cost": true, "reveals": ["h1"] } ],',
    '  "hypotheses": [ { "id": "h1", "name": "伏笔名", "definition": "这条伏笔是什么、读者此刻知道多少", "seedBeat": "种在第几拍的 id", "payoffBeat": "收在第几拍 id" } ]',
    '}',
    '',
    '规则：',
    '- beats 按时间顺序，8–10 条。**拍 id 由数组位置决定**：第 1 条是 b1、第 2 条 b2……以此类推；causes 只能引用这些 id，别自造 id。',
    '- chapter 只能取 1／2／3：短篇分三章（起、转、收），各拍按 3／3／3 左右分配，别一拍一章。',
    '- 第一拍的 causes 必须是空数组；后面每拍至少 1 条 causes，指向真实存在的前序拍。',
    '- 因果必须是「因为前拍发生X，所以这拍才有Y」，不是时间先后。',
    '- function 只从给定枚举里选；全篇至少 2 拍是「转折」，至少 1 拍是「揭示」。',
    '- 凡 function 标「揭示」或「铺垫」的拍，reveals 里必须给一条伏笔 id：铺垫＝在这一拍种下，揭示＝在这一拍收束；其余拍的 reveals 给空数组。',
    '- hypotheses 2 条，id 用 h1／h2；reveals 只写确实在这一拍被点破的伏笔 id（h1／h2），没有就写空数组。',
    '- cost：这一拍是否以主角付出代价收束（true/false）。',
    '- settings 3–5 条，characters 3–4 条。',
    '',
    '提案原文：',
    proposal.text
  ].join('\n')
  const structured = await agentChat({ root, content: structurePrompt, label: '结构化编排' })
  const spec = extractJson(structured.text)
  spec.title = String(spec.title ?? '').trim()
  spec.logline = String(spec.logline ?? '').trim()
  report.agent.structure = { chars: structured.text.length, beats: (spec.beats ?? []).length, settings: (spec.settings ?? []).length, characters: (spec.characters ?? []).length, hypotheses: (spec.hypotheses ?? []).length }
  report.steps.push({ name: 'Agent 结构化编排（真模型）', ok: true, beats: report.agent.structure.beats })

  // 5) 落事实链（信封脚本构造 → validateFactEntry → 唯一写通道）
  let built = buildEntries(spec)
  // 「揭示／铺垫」拍必须挂靠一条伏笔，否则标准线会判「收了没种／种了没账」。
  // 模型常漏这一步：漏了就让它只回一份 {拍id: 伏笔id} 的补丁，再重建条目（只补挂靠，不改内容）。
  const orphans = built.beats.filter((beat) => (beat.function === '揭示' || beat.function === '铺垫') && beat.reveals.length === 0)
  if (orphans.length && built.hypothesisRefs.length) {
    const refList = built.hypothesisRefs.map(([ref]) => ref).join('／')
    const patchPrompt = [
      '下面这些拍被标成「揭示」或「铺垫」，但没有指明揭示／种下哪一条伏笔。',
      `现有伏笔 id：${refList}。`,
      ...orphans.map((beat) => `- ${beat.id}｜${beat.title}｜${beat.function}`),
      '',
      '只输出一个 JSON 对象：键是拍 id，值是一条伏笔 id（字符串），不要解释、不要其他字段。',
      '例：{"b8":"h1"}'
    ].join('\n')
    const patched = await agentChat({ root, content: patchPrompt, label: '伏笔挂靠补丁' })
    const map = extractJson(patched.text)
    for (const beat of spec.beats ?? []) {
      const index = (spec.beats ?? []).indexOf(beat)
      const id = `b${index + 1}`
      const ref = String(map?.[id] ?? '').trim()
      if (!ref) continue
      beat.reveals = [...new Set([...(Array.isArray(beat.reveals) ? beat.reveals : []), ref])]
    }
    built = buildEntries(spec)
    report.steps.push({ name: '伏笔挂靠补丁（真模型）', ok: true, patched: orphans.length })
  }
  // 伏笔条目 id 是 12 位哈希；交付件里用模型给的 h1／h2 短引用标，读者才对得上大纲。
  const hypoRefById = new Map(built.hypothesisRefs.map(([ref, id]) => [id, ref]))
  const invalid = []
  for (const entry of built.entries) {
    const checked = validateFactEntry(entry)
    if (!checked.ok) invalid.push({ name: entry.name, layer: entry.layer, errors: checked.errors })
  }
  if (invalid.length) throw new Error(`条目校验未过：${JSON.stringify(invalid).slice(0, 800)}`)
  await must('/api/fact/entries/import', { method: 'POST', body: { root, bookId: BOOK_ID, title: spec.title || '都市女频短篇（验收）', entries: built.entries, operationId: 'dushi-acceptance-1' } }, '写事实链')
  report.steps.push({ name: '事实链落库', ok: true, entries: built.entries.length })

  // 6) 推演引擎真跑：开局 → 结算几拍（确定性 2d6，戏剧候选走同一个模型）
  const opening = await must('/api/deduce/present', { method: 'POST', body: { root, bookId: BOOK_ID, pov: String(spec.characters?.[0]?.name ?? ''), seedPrompt: built.beats[0]?.summary ?? '', reset: true } }, '推演开局')
  const rounds = []
  let current = opening
  for (let round = 0; round < options.rounds; round += 1) {
    const candidates = Array.isArray(current.candidates) ? current.candidates : []
    // 候选五轴：优先取戏剧候选（真模型），没有再按拍号轮换，免得每拍都落在同一条「必然」上。
    const pick = candidates.find((item) => item?.source === '戏剧') ?? candidates[(round + 1) % candidates.length]
    rounds.push({
      round: current.round, candidates: candidates.length,
      tension: current.tension ?? null, fronts: Array.isArray(current.fronts) ? current.fronts.length : 0,
      picked: pick?.id ?? '', pickedSource: pick?.source ?? '', rejected: Array.isArray(current.screenRejected) ? current.screenRejected.length : 0
    })
    if (!pick) break
    current = await must('/api/deduce/settle', { method: 'POST', body: { root, bookId: BOOK_ID, candidateId: pick.id } }, `结算第 ${round + 1} 拍`)
    const next = await must('/api/deduce/present', { method: 'POST', body: { root, bookId: BOOK_ID } }, `续拍 ${round + 2}`)
    current = { ...next, round: next.round ?? current.round }
  }
  report.deduce = { rounds, lastTension: current.tension ?? null, fronts: Array.isArray(current.fronts) ? current.fronts : [] }
  report.steps.push({ name: '推演引擎真跑', ok: true, rounds: rounds.length })

  // 7) 剧情图谱：因果图 + 标准线读数 + 伏笔负债
  const graphPayload = await must(`/api/fact/graph?root=${encodeURIComponent(root)}&bookId=${BOOK_ID}`, {}, '读因果图')
  const debtPayload = await api(`/api/fact/debt?root=${encodeURIComponent(root)}&bookId=${BOOK_ID}`)
  const graph = graphPayload.graph ?? {}
  const validation = graphPayload.validation ?? {}
  const metrics = graphPayload.metrics ?? {}
  const counts = (graph.nodes ?? []).reduce((acc, node) => { acc[node.kind] = (acc[node.kind] ?? 0) + 1; return acc }, {})
  const edgeCounts = (graph.edges ?? []).reduce((acc, edge) => { acc[edge.kind] = (acc[edge.kind] ?? 0) + 1; return acc }, {})
  report.graph = {
    nodes: graph.nodes?.length ?? 0, edges: graph.edges?.length ?? 0, nodeKinds: counts, edgeKinds: edgeCounts,
    warnings: (graph.warnings ?? []).length,
    warningCodes: [...new Set((graph.warnings ?? []).map((item) => item.code))],
    validation: { cycles: validation.cycles ?? null, audit: validation.audit ?? null, lint: validation.lint ?? null },
    metrics: {
      version: metrics.version ?? null,
      dataStatus: metrics.dataStatus ?? null,
      hardDefects: (metrics.hardDefects ?? []).filter((item) => item.hit === true).map((item) => `${item.label}×${item.count}`),
      intervals: (metrics.intervals ?? []).map((item) => ({ id: item.id, label: item.label, value: item.value, band: item.band })),
      quadrants: metrics.quadrants ?? null
    },
    debt: debtPayload.payload ? { ok: debtPayload.payload.ok, dueCount: debtPayload.payload.dueCount, ledgerItems: debtPayload.payload.ledger?.items?.length ?? 0, fronts: debtPayload.payload.fronts?.length ?? 0 } : { ok: false, status: debtPayload.status }
  }
  report.steps.push({ name: '剧情图谱投影', ok: true, nodes: report.graph.nodes, edges: report.graph.edges })

  // 8) 交付：提案 + 大纲 + 编排图
  await mkdir(options.out, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 16)
  const svg = renderGraphSvg({ graph, title: `${spec.title || '都市女频短篇'} · 故事编排图（因果图投影）`, hypoRefs: hypoRefById })
  const svgPath = join(options.out, `dushi-nvpin-graph-${stamp}.svg`)
  await writeFile(svgPath, svg, 'utf-8')

  const roundLines = rounds.map((row) => `| 第 ${row.round} 拍 | ${row.candidates} | ${row.picked || '—'}（${row.pickedSource || '—'}） | ${row.rejected} |`).join('\n')
  const beatLines = built.beats.map((beat, index) => `| ${index + 1} | ${beat.title} | ${beat.chapter} | ${beat.function} | ${beat.causes.join('、') || '—'} | ${beat.cost ? '是' : '否'} | ${beat.reveals.join('、') || '—'} |`).join('\n')
  const knowledgeLines = digest.map((doc) => `- \`${doc.ref}\` · ${doc.title} · ${doc.chars} 字`).join('\n')
  const lintIssues = validation.lint?.issues ?? []
  const lintLine = validation.lint
    ? (lintIssues.length
      ? `未通过（${lintIssues.map((issue) => `${issue.code}@${String(issue.nodeId).slice(0, 8)}`).join('、')}）`
      : '通过（无因果环、无死支线、无超龄悬空）')
    : '未产出'
  const md = [
    `# ${spec.title || '都市女频短篇'} · 验收交付`,
    '',
    `> 生成时间 ${new Date().toISOString()}｜模型 \`${report.model.model}\`｜知识包 \`${PACK_ID}\`（${digest.length} 篇 / ${knowledgeInput.length} 字输入）`,
    '> 提案与大纲由产品内 Agent 真调模型产出；编排图由推演模块从库里的事实链投影，不是手画的。',
    '',
    '## 一、故事提案',
    '',
    proposal.text,
    '',
    '## 二、分拍大纲（结构化）',
    '',
    `| # | 拍 | 章 | 戏剧功能 | 因果来源 | 有代价 | 揭示 |`,
    '|---|---|---|---|---|---|---|',
    beatLines,
    '',
    '## 三、故事编排图',
    '',
    `![故事编排图](${svgPath.split(/[\\/]/u).pop()})`,
    '',
    '```mermaid',
    'flowchart TD',
    ...(graph.nodes ?? []).filter((node) => node.kind === 'event').map((node) => `  ${node.id}["${String(node.label).replace(/"/gu, "'")}<br/>${node.function ?? ''}"]`),
    ...(graph.edges ?? []).filter((edge) => edge.kind === 'causes' && edge.from && edge.to).map((edge) => `  ${edge.from} --> ${edge.to}`),
    ...(graph.edges ?? []).filter((edge) => edge.kind === 'reveals' && edge.from && edge.to).map((edge) => `  ${edge.from} -.-> ${hypoRefById.get(edge.to) ?? edge.to}`),
    ...(graph.nodes ?? []).filter((node) => node.kind === 'hypothesis').map((node) => `  ${hypoRefById.get(node.id) ?? node.id}{{"${String(node.label).replace(/"/gu, "'")}"}}`),
    '```',
    '',
    '## 四、推演读数（真跑）',
    '',
    `- 因果图：${report.graph.nodes} 节点 / ${report.graph.edges} 边（${Object.entries(counts).map(([kind, value]) => `${kind} ${value}`).join('、')}）`,
    `- 边类型：${Object.entries(edgeCounts).map(([kind, value]) => `${kind} ${value}`).join('、') || '无'}`,
    `- 图告警：${report.graph.warnings} 条${report.graph.warningCodes.length ? `（${report.graph.warningCodes.join('、')}）` : ''}`,
    `- 结构 lint：${lintLine}`,
    `- 五硬伤：${report.graph.metrics.hardDefects.length ? report.graph.metrics.hardDefects.join('、') : '无命中'}`,
    `- 标准线四象限：${metrics.quadrants?.label ?? '数据不足'}${metrics.quadrants?.organization === null || metrics.quadrants?.organization === undefined ? '' : `（组织度 ${metrics.quadrants.organization}／线头 ${metrics.quadrants.x}）`}`,
    '',
    '| 区间 | 读数 | 档位 |',
    '|---|---|---|',
    ...report.graph.metrics.intervals.map((item) => `| ${item.label} | ${item.value === null ? '数据不足' : item.value} | ${item.band} |`),
    '',
    `- 张力（最后一拍）：${report.deduce.lastTension ? `heat ${report.deduce.lastTension.heat}／level ${report.deduce.lastTension.level}／active ${report.deduce.lastTension.active}` : '无读数'}`,
    `- 伏笔负债：应收 ${report.graph.debt.dueCount ?? '—'} 条，账本 ${report.graph.debt.ledgerItems ?? '—'} 条，收利息立线 ${report.graph.debt.fronts ?? '—'} 条`,
    '',
    '| 拍 | 候选数 | 采纳 | 被筛 |',
    '|---|---|---|---|',
    roundLines,
    '',
    '## 五、验收清单',
    '',
    '| 项 | 结果 |',
    '|---|---|',
    `| 货架可见 \`${PACK_ID}\` | ${report.knowledge.shelfVisible ? '通过' : '未过'} |`,
    `| 装包并标 \`source=${report.knowledge.librarySource || '?'}\` | ${report.knowledge.librarySource === 'seed' ? '通过' : '未过'} |`,
    `| 包内文档可读（${digest.length} 篇） | ${digest.length >= 5 ? '通过' : '未过'} |`,
    `| Agent 真模型产出提案（${proposal.text.length} 字） | ${proposal.text.length > 600 ? '通过' : '未过'} |`,
    `| craft 技能注入（${craftSkills.length} 条） | ${routerSkill ? '通过（含 knowledge-pack-router）' : '未过'} |`,
    `| 结构化编排可解析（${built.beats.length} 拍） | ${built.beats.length >= 8 ? '通过' : '未过'} |`,
    `| 事实链落库（${built.entries.length} 条） | 通过 |`,
    `| 推演真跑 ${rounds.length} 拍 | ${rounds.length === options.rounds ? '通过' : '未过'} |`,
    `| 因果图有 causes 边 | ${(edgeCounts.causes ?? 0) > 0 ? '通过' : '未过'} |`,
    '',
    '## 六、知识包读取明细',
    '',
    knowledgeLines,
    ''
  ].join('\n')
  const mdPath = join(options.out, `dushi-nvpin-acceptance-${stamp}.md`)
  await writeFile(mdPath, md, 'utf-8')

  // 同时出一份 HTML：内联 SVG，打开即看编排图，不依赖外网与 mermaid。
  const htmlPath = join(options.out, `dushi-nvpin-acceptance-${stamp}.html`)
  const beatRows = built.beats.map((beat, index) => `<tr><td>${index + 1}</td><td>${beat.title}</td><td>${beat.chapter}</td><td>${beat.function}</td><td>${beat.causes.join('、') || '—'}</td><td>${beat.cost ? '是' : '否'}</td><td>${beat.reveals.join('、') || '—'}</td></tr>`).join('')
  const intervalRows = report.graph.metrics.intervals.map((item) => `<tr><td>${item.label}</td><td>${item.value === null ? '数据不足' : item.value}</td><td>${item.band}</td></tr>`).join('')
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(spec.title || '都市女频短篇')} · 验收交付</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#0f1115;color:#e8eaed;font:16px/1.85 "Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
main{max-width:960px;margin:0 auto;padding:40px 24px 80px}
h1{font-size:30px;line-height:1.35;margin:0 0 10px}
h3{font-size:20px;margin:34px 0 10px;padding-left:12px;border-left:3px solid #a855f7}
p{margin:10px 0}
strong{color:#fff;background:rgba(168,85,247,.14);padding:0 2px;border-radius:3px}
blockquote{margin:12px 0;padding:10px 14px;border-left:3px solid #3b82f6;background:#171a21;color:#c7cdd8}
ul{margin:10px 0 10px 4px;padding-left:20px}
li{margin:4px 0}
.meta{color:#8b93a1;font-size:13px;border-bottom:1px solid #232733;padding-bottom:14px;margin-bottom:8px}
table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px}
th,td{border:1px solid #232733;padding:7px 9px;text-align:left}
th{background:#171a21;color:#b9c0cc;font-weight:600}
td{color:#d6dae2}
figure{margin:22px 0;background:#0b0d11;border:1px solid #232733;border-radius:12px;padding:10px;overflow:auto}
figure svg{display:block;max-width:100%;height:auto}
figcaption{color:#8b93a1;font-size:12px;padding:8px 4px 2px}
code{background:#171a21;padding:1px 5px;border-radius:4px;color:#f0abfc}
</style>
<main>
<h1>${escapeXml(spec.title || '都市女频短篇')}</h1>
<p class="meta">生成 ${escapeXml(new Date().toISOString())}｜模型 <code>${escapeXml(report.model.model)}</code>｜知识包 <code>${PACK_ID}</code>（${digest.length} 篇 / ${report.knowledge.inputChars} 字输入）<br>提案与大纲由产品内 Agent 真调模型产出；编排图由推演模块从库里的 ${built.entries.length} 条事实条目投影，不是手画的。</p>
${mdToHtml(proposal.text)}
<h3>分拍大纲（结构化，落库同源）</h3>
<table><thead><tr><th>#</th><th>拍</th><th>章</th><th>戏剧功能</th><th>因果来源</th><th>有代价</th><th>揭示</th></tr></thead><tbody>${beatRows}</tbody></table>
<h3>故事编排图</h3>
<figure>${svg}<figcaption>节点＝事件（颜色＝戏剧功能）／伏笔／线头；实线＝因果，紫虚线＝揭示。数据来自 <code>GET /api/fact/graph</code>。</figcaption></figure>
<h3>推演读数</h3>
<ul>
<li>因果图 ${report.graph.nodes} 节点 / ${report.graph.edges} 边（${Object.entries(edgeCounts).map(([kind, value]) => `${kind} ${value}`).join('、')}），告警 ${report.graph.warnings} 条</li>
<li>结构 lint：${escapeXml(lintLine)}</li>
<li>五硬伤：${report.graph.metrics.hardDefects.length ? escapeXml(report.graph.metrics.hardDefects.join('、')) : '无命中'}</li>
<li>四象限：${escapeXml(metrics.quadrants?.label ?? '数据不足')}</li>
<li>伏笔负债：应收 ${report.graph.debt.dueCount ?? '—'}／账本 ${report.graph.debt.ledgerItems ?? '—'}／立线 ${report.graph.debt.fronts ?? '—'}</li>
</ul>
<table><thead><tr><th>标准线区间</th><th>读数</th><th>档位</th></tr></thead><tbody>${intervalRows}</tbody></table>
</main></html>`
  await writeFile(htmlPath, html, 'utf-8')
  report.artifacts = { markdown: mdPath, svg: svgPath, html: htmlPath }

  report.ok = (edgeCounts.causes ?? 0) > 0 && built.beats.length >= 8 && rounds.length === options.rounds && report.knowledge.librarySource === 'seed'
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.ok ? 0 : 1
} catch (error) {
  report.error = { message: String(error?.message ?? error) }
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = 1
} finally {
  await daemon.close().catch(() => {})
  await rm(base, { recursive: true, force: true }).catch(() => {})
}
