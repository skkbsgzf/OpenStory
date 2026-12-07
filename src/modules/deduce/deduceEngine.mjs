/**
 * 推演引擎封装（OS-29；OS-155 引擎归位到 `./engine/`）——把确定性推演链接进 OpenStory daemon。
 *
 * 复用面（扮演模块自有，`src/modules/deduce/engine/`：OS-155 自 core 平移、逻辑逐字未改）：
 *   openDeduceSession（开局：worldview 必需，无则 WORLD_EMPTY 如实报）→ presentTurn（定局面卡＋候选）
 *   → applyDirectorAction（导演动作）→ settle（作者选择→事件条目）。
 * 引擎本身确定性（mulberry32 种子化 2d6），LLM 只是「戏剧」候选的可选来源——没配模型也能跑。
 * llmPort 规范接口见 docs/deduce-llm-port.md（本封装做显式形状校验，坏形状＝当 null 不炸）。
 *
 * 会话状态：一个库一个推演会话文件 `.openstory/deduce/<bookId>.json`（原子写，不碰旧元数据目录）。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { getFactStore } from './engine/factPort.mjs' // OS-193 K2：fact 能力只经 activate 注入的句柄取用
import { openDeduceSession, presentTurn, applyDirectorAction, settleChoice, resolveFront } from './engine/index.mjs'
// OS-279：收债结线的留痕走引擎同一份 pushLog（日志口径只此一处）。
import { pushLog } from './engine/sessionState.mjs'
// OS-280：分析页与推演共用同一份负债实现（悬龄／账本／催收勾选），不再各算一套。
import { foreshadowDebtLedger, debtDueNow } from './engine/fronts.mjs'
import { normalizeDeduceRules } from './engine/candidates.mjs'
import { buildNarrativeContext, firstPersonify, readWikiSafe } from './deduceNarrative.mjs'
import { readActiveSessionId } from './deduceSession.mjs'
import { atomicWriteFile } from '../../protocol/hostWrite.mjs'
import { namingEntry } from '../../protocol/naming.mjs'

// OS-125 出口组的 fact 存储协议（经句柄转出）；推演端子 OS-155 起归本模块 engine/。
const factStore = { createFactFileStore: (...args) => getFactStore().createFactFileStore(...args) }

function text(value) {
  return String(value ?? '')
}

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]'
}

export const DEDUCE_DIR = `${namingEntry('libraryStorage').metadataDir}/deduce`

/** 推演会话文件路径（库内，不碰旧元数据目录）。OS-86：sessionId='main'＝legacy 单文件，
 *  其余局走 <bookId>@<sid>.json——引擎状态（round/seed/lastCandidates/fronts）跟局走。 */
export function deduceStatePath(root, bookId, sessionId = '') {
  const safe = text(bookId).replace(/[^\w-]/gu, '_').slice(0, 64) || 'default'
  const sid = text(sessionId).trim() || 'main'
  if (sid === 'main') return join(root, DEDUCE_DIR, `${safe}.json`)
  return join(root, DEDUCE_DIR, `${safe}@${sid}.json`)
}

/** 读库内故事源条目（fact 通道，与 /api/entries 同源）。
 *  OS-266 返工：不带 limit——store.list 的 limit 是「合并清单」的全局截断，
 *  旧的 {limit:5000} 会把排在后面的书整本静默丢掉（aaa 5005 条 + zzz 10 条 → zzz 拿 0）。
 *  这里必须取全量，条目数与 total 不符直接报错，不许静默丢。 */
export function loadEntries(root) {
  const store = factStore.createFactFileStore({ root })
  const listed = store.list({})
  if (!listed.ok) return { ok: false, message: text(listed.error?.message || '条目读取失败') }
  const entries = listed.entries ?? []
  if (entries.length !== Number(listed.total)) {
    return { ok: false, message: `故事源条目读取不完整（声明 ${Number(listed.total)} 条、实读 ${entries.length} 条）：拒绝静默丢条目` }
  }
  return { ok: true, entries }
}

/**
 * 开局三件套（OS-93，照酒馆：选角色卡 → 选世界书 → 选开头）：
 *   books     故事源目录里的书（bookId＋标题＋各类条目数）＝世界书候选
 *   characters 角色卡（character 条目：名字/identity/archetype/出场数）
 *   openings  开头候选：引擎摆局（默认）＋剧情条目（每条剧情事实都是一个可进入的开头，
 *             对应酒馆 alternate_greetings 的位置——选它＝戏剧候选围绕这段锚定）
 */
export function deduceOpening({ root }) {
  const loaded = loadEntries(root)
  if (!loaded.ok) return { ok: false, code: 'INVALID_ENTRY', message: loaded.message }
  const entries = loaded.entries
  const books = []
  const dir = join(root, namingEntry('storysource').dir)
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json') || name.endsWith('.wiki.json')) continue  // wiki 是派生档不是世界书
      const bookId = name.replace(/\.json$/u, '')
      try {
        const doc = JSON.parse(readFileSync(join(dir, name), 'utf-8'))
        const list = Array.isArray(doc?.entries) ? doc.entries : []
        const count = (layer) => list.filter((entry) => text(entry?.layer).toLowerCase() === layer).length
        books.push({
          bookId,
          title: text(doc?.book?.title) || bookId,
          total: list.length,
          worldview: count('worldview'),
          characters: count('character'),
          plot: count('plot'),
          // OS-96：条目的首次出现章节分布（世界书按章过滤的依据）
          firstChapterOf: (entry) => {
            const fc = Number(entry?.firstChapter)
            if (Number.isFinite(fc) && fc >= 0) return fc
            const chapters = Array.isArray(entry?.chapters) ? entry.chapters.filter(Number.isInteger) : []
            return chapters.length ? Math.min(...chapters) : 0
          }
        })
      } catch { /* 坏档跳过 */ }
    }
  } catch { /* 没有故事源目录 */ }
  const characters = entries
    .filter((entry) => text(entry?.layer).toLowerCase() === 'character')
    .map((entry) => ({
      name: text(entry?.name).trim(),
      identity: text(entry?.identity) || text(entry?.definition),
      archetype: text(entry?.archetype),
      appearances: Number(entry?.appearances) || 0
    }))
    .filter((entry) => entry.name)
  characters.sort((left, right) => right.appearances - left.appearances)
  const openings = [
    { id: 'free', label: '引擎摆局', detail: '不锚定具体剧情——世界按现状摆一个局面，从眼前的动静开始' },
    ...entries
      .filter((entry) => text(entry?.layer).toLowerCase() === 'plot' && (text(entry?.definition) || text(entry?.fact)))
      .slice(0, 12)
      .map((entry) => ({ id: text(entry.id), label: text(entry.name), detail: text(entry.definition) || text(entry.fact) }))
  ]
  return { ok: true, books, characters, openings }
}

function loadState(root, bookId, sessionId = '') {
  const path = deduceStatePath(root, bookId, sessionId)
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf-8'))
  } catch {
    return null
  }
}

export function readLastTurn(root, bookId, sessionId = '') {
  return loadState(root, bookId, sessionId)?.lastTurn ?? null
}

async function saveState(root, bookId, state, sessionId = '') {
  const path = deduceStatePath(root, bookId, sessionId)
  await mkdir(dirname(path), { recursive: true })
  await atomicWriteFile(path, JSON.stringify(state, null, 2))
}

/**
 * 呈现一拍：开局（或续用已有会话）→ 局面卡＋候选。
 * 返回 {ok, round, sceneCard, candidates, tension, fronts, budget} 或 {ok:false, code, message}
 */
/** 缺省主视角：character 层里出场最多者；没有 character 条目返回 null（如实报 POV_NOT_FOUND）。 */
function defaultPov(entries) {
  const chars = (Array.isArray(entries) ? entries : [])
    .filter((entry) => text(entry?.layer).trim().toLowerCase() === 'character')
    .map((entry) => ({ name: text(entry?.name).trim(), appearances: Number(entry?.appearances) || 0 }))
    .filter((item) => item.name)
  chars.sort((left, right) => right.appearances - left.appearances)
  return chars[0]?.name ?? null
}

/**
 * llmPort 归一（OS-155，规范接口见 docs/deduce-llm-port.md）：
 *   propose({ prompt, refs }) → [{ text, refs }] | null     ← 规范形状
 *   complete({ system, maxTokens }) → { text }              ← 宿主历史形状（等价支持）
 * 返回 { port, notes }：port 是给引擎的 `{ complete }`（形状坏＝null）；notes 收集形状问题
 * 由调用方在响应里如实带出——坏端口只让本拍戏剧候选缺席，绝不让整拍抛错。
 */
function normalizeLlmPort(llmPort) {
  if (!llmPort || typeof llmPort !== 'object') return { port: null, notes: [] }
  if (typeof llmPort.complete === 'function') {
    return { port: { complete: (payload) => llmPort.complete(payload) }, notes: [] }
  }
  if (typeof llmPort.propose !== 'function') {
    return { port: null, notes: ['llmPort 既没有 propose 也没有 complete：本拍戏剧候选缺席'] }
  }
  const notes = []
  const port = {
    async complete({ system = '' } = {}) {
      let answer
      try {
        answer = await llmPort.propose({ prompt: system, refs: [] })
      } catch (error) {
        notes.push(`llmPort.propose 抛错：${text(error?.message || error)}`)
        return { text: '' }
      }
      if (answer === null || answer === undefined) return { text: '' }
      if (!Array.isArray(answer)) {
        notes.push('llmPort.propose 返回值不是数组：按 null 处理（本拍戏剧候选缺席）')
        return { text: '' }
      }
      const proposals = []
      for (const item of answer) {
        if (!item || typeof item.text !== 'string' || !item.text.trim()) {
          notes.push('llmPort.propose 有条目形状坏（缺 text）：已丢弃')
          continue
        }
        proposals.push({
          text: item.text,
          refs: Array.isArray(item.refs) ? item.refs.map(String) : [],
          // OS-268：旧 propose 形状只有 text/refs，表达不了戏剧功能——适配层补默认「推进」，
          // 不让老端口因为缺新字段整条被拒（提议器 v2 的枚举校验只针对显式给错的 function）。
          ...(typeof item.function === 'string' ? { function: item.function } : { function: '推进' }),
          ...(item.cost !== undefined ? { cost: item.cost } : {}),
          ...(item.reveals !== undefined ? { reveals: item.reveals } : {})
        })
      }
      return { text: JSON.stringify({ proposals }) }
    }
  }
  return { port, notes }
}

export async function deducePresent({ root, bookId = 'default', pov = '', seed = null, reset = false, peek = false, llmPort = null, sessionId = '', seedPrompt = '', chapterLimit = null, rules = null, functionRecipe = null } = {}) {
  const loaded = loadEntries(root)
  if (!loaded.ok) return { ok: false, code: 'INVALID_ENTRY', message: loaded.message }
  // OS-96：chapterLimit 给了＝世界书词条按首次出现章节过滤（写 到30 章 的库不给 31 章以后的知识）
  const limit = Number.isFinite(Number(chapterLimit)) && Number(chapterLimit) > 0 ? Number(chapterLimit) : null
  const entries = limit == null
    ? loaded.entries
    : loaded.entries.filter((entry) => {
      const fc = Number(entry?.firstChapter)
      if (Number.isFinite(fc) && fc >= 0) return fc <= limit
      const chapters = Array.isArray(entry?.chapters) ? entry.chapters.filter(Number.isInteger) : []
      return chapters.length ? Math.min(...chapters) <= limit : true
    })
  if (!entries.length) {
    return { ok: false, code: 'INVALID_ENTRY', message: '这个库还没有故事源条目（worldview/角色/剧情），推演引擎需要事实包才能开局' }
  }
  let state = reset ? null : loadState(root, bookId, sessionId)
  let normalizedRules
  try {
    normalizedRules = normalizeDeduceRules(rules ?? state?.rules ?? undefined)
  } catch (error) {
    return { ok: false, code: 'INVALID_ENTRY', message: text(error?.message || error) }
  }
  // peek（OS-60）：界面进入时只读当前局面，**不推进一拍**。
  if (peek) {
    if (!state) return { ok: false, code: 'NO_DEDUCE_SESSION', message: '这个库还没有推演会话' }
    const last = state.lastTurn || null
    const pov = text(state.pov || (last?.sceneCard?.who ?? [])[0] || '').trim()
    // OS-79：peek 也带叙事上下文（前情/身份/场景）——进页面就能看到「我是谁、前面发生了什么」
    const wiki = readWikiSafe(root, bookId)
    const narrative = buildNarrativeContext({
      entries, wiki, session: state, sceneCard: last?.sceneCard ?? null, pov,
      currentChapter: Number(state.chapter) || 1
    })
    return {
      ok: true,
      peek: true,
      // OS-268：响应带 root——✦ 草稿按钮在纯视图里直接发 POST（视图拿不到 state.current，只能从数据带）。
      root,
      bookId,
      round: state.round ?? 0,
      seed: state.seed ?? null,
      sceneCard: last?.sceneCard ?? null,
      // OS-92：选项＝我的决定——存量候选显示层纠偏（命运补人话文案、其余把 POV 名换成「我」）
      candidates: Array.isArray(last?.candidates)
        ? last.candidates.map((candidate) => ({
            ...candidate,
            text: text(candidate.source) === '命运' && candidate.trace
              ? humanizeFateText(candidate.trace)
              : firstPersonify(candidate.text, pov)
          }))
        : [],
      tension: last?.tension ?? null,
      fronts: summarizeFronts(state.fronts),
      // OS-279：peek 也回放负债表（只读投影，不重算——重算会用到「现在」而不是「那一拍」）。
      ...(last?.debt ? { debt: last.debt } : {}),
      budget: { used: state.aiSpent ?? 0, max: state.budgetMax ?? 8 },
      pov,
      narrative,
      // OS-268：这一拍被筛候选留痕（重建/刷新后仍如实显示，上限 8 由引擎落档时保证）。
      ...(Array.isArray(last?.screenRejected) && last.screenRejected.length ? { screenRejected: last.screenRejected } : {}),
      characters: entries
        .filter((entry) => text(entry?.layer).trim().toLowerCase() === 'character')
        .map((entry) => text(entry?.name).trim())
        .filter(Boolean)
    }
  }
  if (!state) {
    let opened
    try {
      // POV 缺省（OS-54）：没填就取出场最多的角色——条目页签剔除后角色名单从 present
      // 响应的 characters 来，第一次点「呈现」就能直接开局
      opened = openDeduceSession({ entries, pov: pov || (state ? state.pov : null) || defaultPov(entries), runId: `os-${Date.now().toString(36)}` })
    } catch (error) {
      // 引擎的前置校验（如 WORLD_EMPTY）如实透传，不伪造开局
      return { ok: false, code: text(error?.code || 'INVALID_ENTRY'), message: text(error?.message || error) }
    }
    state = opened.state ?? opened
  } else if (pov) {
    state.pov = pov
  }
  const useSeed = Number.isSafeInteger(seed) ? seed : (state.seed ?? (Math.floor(Math.random() * 1e9)))
  state.seed = useSeed
  state.rules = normalizedRules
  // OS-155：llmPort 显式形状校验（docs/deduce-llm-port.md）——坏形状只让戏剧候选缺席，不炸拍。
  const { port: safeLlmPort, notes: llmPortNotes } = normalizeLlmPort(llmPort)
  let turn
  try {
    // OS-82：llmPort 透传给引擎——「戏剧✦」候选从配置的文本模型来（没配模型时 dramaCandidates
    // 自己返回空数组，必然/命运两层照常跑，推演永远不被模型不可用卡死）。
    // OS-93：seedPrompt＝玩家选的开头（剧情骨架段）——戏剧候选围绕它锚定。
    turn = await presentTurn({
      state, entries, root, pov: pov || state.pov || null, seed: useSeed,
      ...(seedPrompt ? { seedPrompt } : {}), ...(safeLlmPort ? { llmPort: safeLlmPort } : {}), rules: normalizedRules,
      // OS-268：功能配方占位——本单只是透传字段，273 才自动算。
      ...(functionRecipe && typeof functionRecipe === 'object' ? { functionRecipe } : {}),
      // OS-279：章号进引擎——负债表按「拍优先、章次之」量悬龄；调用方没给章号就按拍计。
      ...(limit !== null ? { chapter: Number(state.chapter) || null } : {})
    })
  } catch (error) {
    return { ok: false, code: text(error?.code || 'INVALID_ENTRY'), message: text(error?.message || error) }
  }
  // OS-88/92：候选统一映射——命运文案人话化（骰点收尾）；其余候选把 POV 名换成「我」
  // （选项＝我的决定，哪怕 vendor/存量给的是第三人称）。一处重写全链路受益。
  const mappedCandidates = (turn.candidates ?? []).map((candidate, index) => ({
    id: text(candidate.id) ? `${text(candidate.id)}-${index}` : `c${index}`,
    source: text(candidate.source),
    text: text(candidate.source) === '命运'
      ? humanizeFateText(candidate.trace)
      : firstPersonify(candidate.text, state.pov),
    refs: Array.isArray(candidate.refs) ? candidate.refs : [],
    trace: candidate.trace ?? null,
    // OS-268：戏剧候选被选中＝作者之笔——proposed 必须随候选带下去，否则结算一律记成命运之笔。
    ...(candidate.proposed === true ? { proposed: true } : {}),
    // OS-268 候选五轴：功能徽标与代价是面板与 273/274 的输入；其余三轴原样透传（没给＝空）。
    // OS-268：五轴恒在形状里（function 单选、cost 可空串）——面板与 273/274 都按字段存在读。
    function: candidate.function || '推进',
    ...(candidate.reveals !== undefined ? { reveals: candidate.reveals } : {}),
    cost: text(candidate.cost),
    ...(Array.isArray(candidate.clockEffects) && candidate.clockEffects.length ? { clockEffects: candidate.clockEffects } : {}),
    ...(Array.isArray(candidate.ledgerWrites) && candidate.ledgerWrites.length ? { ledgerWrites: candidate.ledgerWrites } : {}),
    ...(candidate.characterDelta && typeof candidate.characterDelta === 'object' ? { characterDelta: candidate.characterDelta } : {})
  }))
  // OS-93 候选保底：命运不进选项，模型缺席＋事实包薄时可见候选可能为 0——
  // 开局永远有得选：从局面本身（在场/钩子/地点）推确定性分支，标记「眼前」。
  const visible = mappedCandidates.filter((candidate) => candidate.source !== '命运')
  if (visible.length < 2) {
    const card = turn.sceneCard ?? {}
    const others = (Array.isArray(card.who) ? card.who : []).filter((name) => text(name) && text(name) !== text(state.pov))
    const where = text(card.where)
    const pool = [
      others.length ? { id: `scene-greet-${state.round}`, text: `叫住${others[0]}，先把眼前这个人的来历问清楚`, refs: [others[0]] } : null,
      text(card.hook) ? { id: `scene-hook-${state.round}`, text: '顺着眼前的动静查下去，看个究竟', refs: [] } : null,
      { id: `scene-look-${state.round}`, text: where && where !== '未标记地点' ? `在${where}附近转一圈，把周围的环境摸清楚` : '原地观察一会儿，等事情自己露头', refs: [] }
    ].filter(Boolean)
    for (const item of pool.slice(0, 2)) {
      mappedCandidates.push({
        // OS-268：保底分支也带五轴（功能单选取「推进」）——每拍候选都必须有功能可读。
        id: item.id, source: '眼前', text: item.text, refs: item.refs, trace: null, function: '推进', cost: ''
      })
    }
  }
  // 存最后一面（OS-60）：进入推演页时 peek 回放这一面，不额外推进
  // OS-268：lastTurn 带 round 与筛除留痕计数——✦ 草稿端点要知道这一拍是哪一拍。
  state.lastTurn = {
    round: state.round ?? 0,
    sceneCard: turn.sceneCard ?? null,
    candidates: mappedCandidates,
    // OS-270：知识库不可用/未接入时如实带出，前端据此标「无考据」，不靠模型回显。
    research: turn.research ? { status: turn.research.status, note: turn.research.note || '', items: turn.research.items || [], error: turn.research.error || null } : null,
    tension: turn.tension ?? null,
    // OS-279：负债表随最后一面落盘——peek 回放时面板照样能显示「欠了多少」。
    ...(turn.debt ? { debt: turn.debt } : {})
  }
  // OS-268：本拍被筛候选留痕（state.log 里 kind='screen-rejected'）原样带出，
  // 面板可如实显示「这一拍筛掉了什么」，幽灵边也能立刻对上拍号。
  const screenRejected = (Array.isArray(state.log) ? state.log : [])
    .filter((item) => item && item.kind === 'screen-rejected' && item.round === state.round)
  state.lastTurn.screenRejected = screenRejected
  await saveState(root, bookId, state, sessionId)
  // OS-79：present 也带叙事上下文（与 peek 同结构），开局那一次就能看到「我是谁/前情/场景」
  const presentPov = text(state.pov || (turn.sceneCard?.who ?? [])[0] || '').trim()
  const presentWiki = readWikiSafe(root, bookId)
  const presentNarrative = buildNarrativeContext({
    entries, wiki: presentWiki, session: state, sceneCard: turn.sceneCard ?? null, pov: presentPov,
    currentChapter: Number(state.chapter) || 1
  })
  return {
    ok: true,
    // OS-268：响应带 root／sessionId（同上——纯视图里的 ✦ 草稿按钮要它们才能打端点）。
    root,
    sessionId: text(sessionId).trim() || 'main',
    bookId,
    round: state.round ?? 0,
    seed: useSeed,
    sceneCard: turn.sceneCard,
    candidates: mappedCandidates,
    // OS-270：生产链研究状态（前端据此标「无考据」，不靠模型回显）。
    research: state.lastTurn?.research ?? null,
    // OS-279：负债表与「这一拍因收利息立起的线」如实带出（面板显示欠多少、催了哪笔）。
    ...(turn.debt ? { debt: turn.debt } : {}),
    ...(Array.isArray(turn.debtFronts) && turn.debtFronts.length ? { debtFronts: turn.debtFronts } : {}),
    tension: turn.tension ?? null,
    fronts: summarizeFronts(state.fronts),
    budget: { used: state.aiSpent ?? 0, max: state.budgetMax ?? 8 },
    pov: presentPov,
    narrative: presentNarrative,
    // OS-268：本拍被筛候选（档位＋理由＋候选文本）如实带出——面板显示「筛掉了什么」，
    // 也是幽灵边在界面侧的即时数据（持久数据在引擎 state.log）。
    ...(Array.isArray(state.lastTurn?.screenRejected) && state.lastTurn.screenRejected.length
      ? { screenRejected: state.lastTurn.screenRejected }
      : {}),
    // OS-155：坏 llmPort 的形状问题如实带出（前端可忽略；不写日志、不落库，纯本拍信息）
    ...(llmPortNotes.length ? { llmPortNote: llmPortNotes.join('；') } : {}),
    // POV 候选（OS-54）：条目页签剔除后，角色名单由 present 响应直接带——
    // 前端 datalist 不再依赖 /api/entries 侧通道
    characters: entries
      .filter((entry) => text(entry?.layer).trim().toLowerCase() === 'character')
      .map((entry) => text(entry?.name).trim())
      .filter(Boolean)
  }
}

/**
 * 命运候选的人话文案（OS-88，作者实测「检定 2d6=6+2=8：顺遂到底是什么意思」）：
 * vendor 的 `剧情检定 2d6=a+b=sum：顺遂/受阻` 是跑团黑话——玩家不知道自己选的是什么。
 * 这里按骰点翻成一句话：先说人话结论，骰点收尾（条目名截 18 字也截在语义上）。
 * 纯函数：同 trace 同文案，不破坏引擎「同种子同事实＝同一拍」的可复现承诺。
 */
export function humanizeFateText(trace) {
  const t = trace ?? {}
  const a = Number.isFinite(Number(t.a)) ? Number(t.a) : null
  const b = Number.isFinite(Number(t.b)) ? Number(t.b) : null
  const sum = Number.isFinite(Number(t.sum)) ? Number(t.sum) : (a !== null && b !== null ? a + b : null)
  const success = t.success === undefined || t.success === null ? (sum !== null && sum >= 7) : t.success === true
  const dice = Array.isArray(t.rolls) && t.rolls.length ? t.rolls.map(Number).join('+') : `${a}+${b}`
  const roll = sum !== null ? `（${text(t.label) || '命运骰'} ${sum}：${dice} ${success ? '顺遂' : '受阻'}）` : ''
  if (success) return `世界不拦你——事情按眼下最自然的走向推进${roll}`
  return `世界设了坎——这一步会受阻，有代价要收拾${roll}`
}

function summarizeFronts(fronts) {
  const list = Array.isArray(fronts) ? fronts : (fronts?.fronts ?? [])
  return list.map((front) => {
    // OS-266：原实现读 front.value / front.max / front.resolved——fronts 账本里根本没有
    // 这些顶层字段（时钟在 fronts[].clocks.impending、结清在 fronts[].status），
    // 结果 value/max 恒 0/6、resolved 恒 false。改读真实账本位置；
    // 补 filled（旧扮演侧栏 deduceViews 读 f.filled），账本 filled 与「已满格」都算点亮。
    const clock = front?.clocks?.impending
    const value = Number(clock?.value)
    const max = Number(clock?.max)
    const safeValue = Number.isFinite(value) ? value : 0
    const safeMax = Number.isFinite(max) && max > 0 ? max : 6
    return {
      id: text(front.id),
      name: text(front.name),
      value: safeValue,
      max: safeMax,
      filled: clock?.filled === true || safeValue >= safeMax,
      resolved: front?.status === 'resolved'
    }
  })
}

/**
 * OS-266：因果图只读状态（`deduce.factGraphState`）。
 *
 * 返回 { ok, entries, fronts, session, bookId }：
 *   · entries 取该书全部 fact 条目（与 /api/entries 同源，含 bookId/sourceFile 投影）；
 *   · fronts 原样透出引擎账本（clocks / trace / fromHypothesis / status / resolvedAtRound 全保留），
 *     不是 summarizeFronts 的裁剪版——因果图投影要靠 trace 画时钟走格边；
 *   · session 是当前推演会话（引擎态 .openstory/deduce/<bookId>@<sid>.json），没有则 null。
 *
 * OS-266 返工：规范 bookId＝文件名（与 factBooksGet／factEntriesGet 同口径）。顶层 book.id
 * 与文件名不一致时（推演结算把 provenance.book_id 写成 worldHash.slice(0,8)），建
 * 「book.id → 文件名」别名映射把查询归一到文件名——同一份文件绝不数成两本书；
 * 两个身份都对不上的 bookId → NOT_FOUND（details.books 带现有书名），不回静默空图。
 */
export function readFactGraphState({ root, bookId } = {}) {
  const loaded = loadEntries(root)
  if (!loaded.ok) return { ok: false, code: 'INVALID_ENTRY', message: loaded.message }
  const allEntries = loaded.entries
  const fileIds = listFactBookFileIds(root)
  const aliasToFileName = new Map()
  for (const entry of allEntries) {
    const alias = text(entry?.bookId).trim()
    const file = text(entry?.sourceFile).trim().replace(/\.json$/u, '')
    if (alias && file && fileIds.includes(file)) aliasToFileName.set(alias, file)
  }
  const normalize = (id) => aliasToFileName.get(id) ?? id
  const candidates = [...new Set([...fileIds, ...aliasToFileName.keys()])]
  const canonicalBooks = [...new Set(candidates.map(normalize))]
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
  const wanted = text(bookId).trim()
  let resolved = ''
  if (wanted) {
    if (!candidates.includes(wanted)) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: `故事源里没有这本书：${wanted}`,
        details: { bookId: wanted, books: canonicalBooks }
      }
    }
    resolved = normalize(wanted)
  } else if (canonicalBooks.length === 1) {
    resolved = canonicalBooks[0]
  } else if (canonicalBooks.length > 1) {
    return {
      ok: false,
      code: 'INVALID_ENTRY',
      message: `库里有 ${canonicalBooks.length} 本事实书，请用 bookId 指定因果图按哪本书生成`,
      details: { books: canonicalBooks }
    }
  } else {
    return { ok: false, code: 'INVALID_ENTRY', message: '这个库还没有故事源条目' }
  }
  const fileName = `${resolved}.json`
  const entries = allEntries.filter((entry) => (text(entry?.sourceFile).trim()
    ? text(entry.sourceFile).trim() === fileName
    : text(entry?.bookId).trim() === resolved))
  const sid = readActiveSessionId(root, resolved)
  const session = loadState(root, resolved, sid)
  const fronts = Array.isArray(session?.fronts) ? session.fronts : []
  return { ok: true, bookId: resolved, entries, fronts, session }
}

/**
 * OS-280：伏笔负债的只读投影（分析页与推演**同一函数**）。
 *
 * 为什么要一个独立端子：分析页的负债卡此前自己算「悬拍」（图里最大拍号 − 种点拍号，
 * 口径与推演不同），分析页也没有「该不该催」。这里把推演那套账本原样端出来：
 *   · 悬龄：拍优先、章次之（debtAgeOf 同一实现）；
 *   · 超期／超两倍阈值（foreshadowDebtLedger 同一实现，阈值 10 拍 / 3 章）；
 *   · 催收：debtDueNow 勾出「这一拍会被要求收」的那几笔；
 *   · 在跑：从 session.fronts 里按 fromHypothesis 找收利息立起的前线（时钟读数、推进源 debt）。
 * 纯读：不写盘、不落日志、不改任何状态。
 *
 * @returns {{ok:true, bookId, round, chapter, ledger, due, fronts}} 或 {ok:false, code, message}
 */
export function readForeshadowDebt({ root, bookId = '', entries = null } = {}) {
  let list = Array.isArray(entries) ? entries : null
  let resolvedBook = text(bookId).trim()
  if (!list) {
    const loaded = loadEntries(root)
    if (!loaded.ok) return { ok: false, code: 'INVALID_ENTRY', message: loaded.message }
    list = loaded.entries
    if (!resolvedBook) {
      const fileIds = listFactBookFileIds(root)
      if (fileIds.length === 1) resolvedBook = fileIds[0]
      else if (fileIds.length > 1) {
        return { ok: false, code: 'INVALID_ENTRY', message: `库里有 ${fileIds.length} 本事实书，请用 bookId 指定按哪本算负债`, details: { books: fileIds } }
      } else {
        return { ok: false, code: 'INVALID_ENTRY', message: '这个库还没有故事源条目' }
      }
    }
  }
  // 条目与 session 同步口径：有 bookId 就只量这本书的账，避免跨书悬龄混算。
  const fileName = resolvedBook ? `${resolvedBook}.json` : ''
  const scoped = fileName
    ? list.filter((entry) => (text(entry?.sourceFile).trim()
      ? text(entry.sourceFile).trim() === fileName
      : text(entry?.bookId).trim() === resolvedBook))
    : list
  const sid = resolvedBook ? readActiveSessionId(root, resolvedBook) : ''
  const session = resolvedBook ? loadState(root, resolvedBook, sid) : null
  const round = Number.isInteger(session?.round) ? session.round : 0
  const chapter = Number.isInteger(session?.chapter) ? session.chapter : null
  const ledger = foreshadowDebtLedger(scoped, { round, chapter })
  const due = debtDueNow(ledger, { round })
  const dueIds = new Set(due.map((item) => item.id))
  const fronts = []
  for (const front of Array.isArray(session?.fronts) ? session.fronts : []) {
    if (!front || front.status !== 'active' || !front.fromHypothesis) continue
    const id = text(front.fromHypothesis)
    const clock = front.clocks?.impending ?? null
    fronts.push({
      id: text(front.id),
      name: text(front.name),
      hypothesisId: id,
      danger: text(front.danger),
      value: Number.isInteger(clock?.value) ? clock.value : 0,
      max: Number.isInteger(clock?.max) ? clock.max : 0,
      filled: clock?.filled === true,
      // 与 due 对齐：正在被催的债，界面上要能一眼看出「这条线就是来要账的」。
      chasing: dueIds.has(id),
      debt: isPlainObject(front.debt) ? { ...front.debt } : null
    })
  }
  return { ok: true, bookId: resolvedBook, round, chapter, dueCount: due.length, ledger, due, fronts }
}

/**
 * 库内事实书 id（按 `故事源/<id>.json` 文件名枚举）——规范 bookId 就是文件名，
 * 与 `src/modules/fact/fact/books.mjs` 的 `isFactBookFileName` 及 prose/compose 的
 * listBookIds 口径等价（纯函数按 S2.1 不能跨模块 import，故此处等价实现）：
 *   · 必须是真实文件（同名目录不算）；排除 `.wiki.json`、`.operations`；
 *   · 排除点开头隐藏档（编辑器临时档）；排除旧库旁路档 拆解汇总.json／拆解索引.json。
 * 顶层 book.id ≠ 文件名的书不在这里出现——别名归一在 readFactGraphState 的映射里做。
 */
function listFactBookFileIds(root) {
  let names = []
  try { names = readdirSync(join(root, namingEntry('storysource').dir), { withFileTypes: true }) } catch { names = [] }
  const ids = new Set()
  for (const item of names) {
    if (!item.isFile()) continue
    const name = item.name
    const lower = name.toLowerCase()
    if (!lower.endsWith('.json')) continue
    if (lower.endsWith('.wiki.json')) continue
    if (lower.includes('.operations')) continue
    if (name.startsWith('.')) continue
    if (name === '拆解汇总.json' || name === '拆解索引.json') continue
    ids.add(name.replace(/\.json$/u, ''))
  }
  return [...ids].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

/**
 * 结算一拍：作者选择某候选（或否决）。
 * 返回 {ok, action, entry?} —— entry 是引擎产出的事件条目（不自动写回库，交由待确认卡/后续批次）。
 */
export async function deduceSettle({ root, bookId = 'default', candidateId = '', action = 'choose', note = '', frontId = '', sessionId = '' } = {}) {
  const state = loadState(root, bookId, sessionId)
  if (!state) return { ok: false, code: 'NOT_FOUND', message: '还没有推演会话：先呈现一拍' }
  const loaded = loadEntries(root)
  if (!loaded.ok) return { ok: false, code: 'INVALID_ENTRY', message: loaded.message }
  // OS-268：引擎态的候选可能还没桥接进 lastCandidates（veto 等非 choose 动作不经过 bridge）——
  // 只为「找到这一拍候选」读 lastTurn 的同源副本，不写回、不伪造。
  const candidates = Array.isArray(state.lastCandidates) && state.lastCandidates.length
    ? state.lastCandidates
    : (Array.isArray(state.lastTurn?.candidates) ? state.lastTurn.candidates : [])
  const candidate = candidates.find((item) => text(item.id) === text(candidateId))
  if (action === 'choose' && !candidate) {
    return { ok: false, code: 'INVALID_ENTRY', message: `候选不在本拍里：${text(candidateId)}` }
  }
  let settled
  try {
    if (action === 'choose') {
      settled = settleChoice({ state, domain: 'deduce', candidate, entries: loaded.entries })
    } else {
      settled = applyDirectorAction({ state, action, candidate, name: note, frontId, note, entries: loaded.entries })
    }
  } catch (error) {
    return { ok: false, code: text(error?.code || 'INVALID_ENTRY'), message: text(error?.message || error) }
  }
  await saveState(root, bookId, state, sessionId)
  // OS-279：回收侧闭环——这一拍若收了债（揭示类候选经唯一收束函数收掉伏笔），
  // 由被收伏笔 id 上溯它在跑的收利息前线，把那条线一并结掉（旧账已还，线就不该再催）。
  const collected = (settled?.resolvedHypotheses ?? []).map((item) => text(item?.id)).filter(Boolean)
  const closedFronts = []
  if (collected.length) {
    for (const front of Array.isArray(state.fronts) ? state.fronts : []) {
      if (front?.status !== 'active' || !front?.fromHypothesis) continue
      if (!collected.includes(text(front.fromHypothesis))) continue
      const resolved = resolveFront(state.fronts, front.id, { round: state.round ?? 0, note: '伏笔已收，负债结清' })
      if (resolved.ok) {
        closedFronts.push({ id: front.id, name: front.name, fromHypothesis: text(front.fromHypothesis) })
        pushLog(state, 'fronts-resolve', { frontId: front.id, note: '伏笔已收，负债结清', source: 'debt' })
      }
    }
    if (closedFronts.length) {
      state.debtCollected = [...(Array.isArray(state.debtCollected) ? state.debtCollected : []), { round: state.round ?? 0, hypotheses: collected, fronts: closedFronts }]
      await saveState(root, bookId, state, sessionId)
    }
  }
  return { ok: true, action, result: settled ?? null, round: state.round ?? 0, ...(closedFronts.length ? { closedDebtFronts: closedFronts } : {}) }
}
