/* 推演叙事上下文构建（OS-79）
 *
 * 作者口径：现在的推演是「裸跑团」——给了局面但没告诉玩家：
 *   我是谁 / 我在哪 / 前面发生了什么 / 我现在该做什么决策
 *
 * 本模块从库里已有的数据（wiki + fact 条目 + 推演会话历史）拼出这三层，
 * 让推演页能像 galgame 那样开场：先有场景与身份，再有选择。
 *
 * 数据来源（全部只读，不改任何文件）：
 *   · wiki.storySummary        → 前情提要（整本书讲了什么）
 *   · wiki.chapterSummaries    → 到当前进度为止的章节回顾
 *   · wiki.characterProfiles   → POV 角色的身份/目标/性格
 *   · fact character 条目      → 角色的 identity / anchors.speech
 *   · 推演会话 nodes           → 前几拍实际发生了什么（最近 3 拍正文）
 *
 * OS-268：✦ 候选采纳后的「成书叙述体」草稿提示词也住这里（DEDUCE_DRAFT_SYSTEM_PROMPT）。
 * 双叙述纪律：它与提议器 system prompt（engine/candidates.mjs 的 DEDUCE_DRAMA_SYSTEM_PROMPT）
 * 绝不共用、绝不拼接——一个产出候选 JSON，一个产出可直接入卷的小说正文。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { namingEntry } from '../../protocol/naming.mjs'

const FACT_DIR = namingEntry('storysource').dir

const text = (v) => String(v ?? '')

/**
 * OS-268 成书叙述体 system prompt（草稿侧常量）。
 * 与提议器（DEDUCE_DRAMA_SYSTEM_PROMPT）是两份不同文体：这里写第三视角的小说正文，
 * 不是候选 JSON。测试断言两者互不相等、互不包含。
 */
export const DEDUCE_DRAFT_SYSTEM_PROMPT = '你是这本小说的作者。把这一拍发生的事写成可直接入卷的正文：成书叙述体，第三人称；只写发生了什么——场景、动作、对话、必要的心理侧写；不称读者为「你」，不写候选、不写选项、不写解释或标题，不要 markdown 围栏。保持与前后文的视角和语气一致，细节具体，对话贴人物；篇幅 300–500 字。'

/** 草稿 user 提示（纯函数）：局面四字段＋选定走向＋人物身份提示＋上一拍正文结尾。 */
export function buildDraftPrompt({ candidateText, pov, round, narrative = null, previousProse = '' } = {}) {
  const identity = narrative?.identity ?? null
  const scene = narrative?.scene ?? {}
  const lines = [
    `【第 ${Number(round) || 0} 拍 · 选定走向】${text(candidateText)}`,
    `【视角人物】${text(pov) || text(identity?.name) || '未标记'}`
  ]
  if (identity && !identity.missing) {
    const bits = [identity.archetype, identity.identity].filter(Boolean).join('，')
    if (bits) lines.push(`【人物档案】${bits}${identity.goal ? `；目标：${identity.goal}` : ''}`)
  }
  if (scene.where) lines.push(`【地点】${text(scene.where)}`)
  if (Array.isArray(scene.others) && scene.others.length) {
    lines.push(`【在场】${scene.others.map((item) => text(item?.name)).filter(Boolean).join('、')}`)
  }
  const tail = text(previousProse).trim().slice(-240)
  if (tail) lines.push(`【上一拍正文结尾（自然衔接，不要重复）】……${tail}`)
  lines.push('把这一拍写成 300–500 字的成书正文。')
  return lines.join('\n')
}

/** OS-92：把文本里的 POV 角色名换成人称——选项＝「我」（我的决定），世界反馈/场景＝「你」（对你说）。
 *  POV 名字不再当第三人称主语（引擎侧与叙事侧共用同一份转换）。 */
export function firstPersonify(str, pov, pronoun = '我') {
  const name = text(pov).trim()
  if (!name) return text(str)
  return text(str).split(name).join(pronoun)
}

/** 读兄弟 wiki 文件（<bookId>.wiki.json）；没有就返回 null。 */
export function readWikiSafe(root, bookId) {
  const p = join(root, FACT_DIR, `${bookId}.wiki.json`)
  if (!existsSync(p)) return null
  try { return JSON.parse(readFileSync(p, 'utf-8')) } catch { return null }
}

/** 从 fact 条目里挑出某个角色的档案。 */
function findCharacterEntry(entries, name) {
  const wanted = text(name).trim()
  if (!wanted) return null
  return (Array.isArray(entries) ? entries : [])
    .find((e) => text(e?.layer).toLowerCase() === 'character' && text(e?.name).trim() === wanted) ?? null
}

/** wiki 里的角色档（enrich 产出，字段更全）。 */
function findProfile(wiki, name) {
  const wanted = text(name).trim()
  if (!wanted) return null
  return (Array.isArray(wiki?.characterProfiles) ? wiki.characterProfiles : [])
    .find((p) => text(p?.name).trim() === wanted) ?? null
}

/**
 * 构建「我是谁」——POV 角色的身份卡。
 * 优先 wiki 角色档（identity/goal/personality），回落 fact 条目（identity/anchors）。
 */
export function buildIdentity({ entries, wiki, pov }) {
  const name = text(pov).trim()
  if (!name) return null
  const profile = findProfile(wiki, name)
  const entry = findCharacterEntry(entries, name)
  const identity = text(profile?.identity) || text(entry?.identity) || ''
  const goal = text(profile?.goal) || ''
  const personality = Array.isArray(profile?.personality) ? profile.personality.filter(Boolean) : []
  const archetype = text(profile?.archetype) || ''
  const speech = Array.isArray(entry?.anchors?.speech) ? entry.anchors.speech.filter(Boolean).slice(0, 3) : []
  const summary = text(profile?.summary) || text(entry?.definition) || ''
  if (!identity && !goal && !personality.length && !summary) {
    // 什么档案都没有——至少给名字，别让玩家猜自己是谁
    return { name, identity: '', goal: '', personality: [], archetype: '', speech: [], summary: '', missing: true }
  }
  return { name, identity, goal, personality, archetype, speech, summary, missing: false }
}

/**
 * 构建「前情提要」——三段：
 *   · story  整本书讲了什么（wiki.storySummary，压到 160 字）
 *   · soFar  到当前进度为止发生了什么（chapterSummaries 里 ≤ 当前章的摘要）
 *   · recent 最近几拍实际正文（推演会话 nodes，取最近 3 拍的 prose 首句）
 */
export function buildRecap({ wiki, session, currentChapter = 0, recentLimit = 3 }) {
  const story = text(wiki?.storySummary).slice(0, 220)
  const chapters = Array.isArray(wiki?.chapterSummaries) ? wiki.chapterSummaries : []
  const soFar = chapters
    .filter((c) => Number(c?.chapter) <= Math.max(1, Number(currentChapter) || 1))
    .map((c) => ({ chapter: Number(c.chapter) || 0, title: text(c.title), summary: text(c.summary) }))
    .filter((c) => c.summary)
  // 最近几拍：从会话 nodes 里取带 prose 的，按 round 倒序取 N 条，再正序返回
  const nodes = Array.isArray(session?.nodes) ? session.nodes : []
  const withProse = nodes
    .filter((n) => text(n?.prose).trim())
    .sort((a, b) => (Number(b.round) || 0) - (Number(a.round) || 0))
    .slice(0, Math.max(0, Number(recentLimit) || 0))
    .map((n) => ({
      round: Number(n.round) || 0,
      branchId: text(n.branchId) || 'main',
      excerpt: text(n.prose).replace(/\s+/gu, ' ').trim().slice(0, 100)
    }))
    .reverse()
  return { story, soFar, recent: withProse }
}

/**
 * 构建「我看见什么」——场景卡的人话版。
 * 引擎给的 sceneCard 只有 who/where/tension/hook 四个字段，这里把它翻译成一段可读的场景描写 +
 * 在场人物的身份提示（从条目里取 identity，让人知道「面前这人是谁」）。
 */
export function buildScene({ sceneCard, entries, wiki, pov }) {
  const card = sceneCard ?? {}
  const who = Array.isArray(card.who) ? card.who.filter(Boolean) : []
  const where = text(card.where)
  const whereKnown = where && where !== '未标记地点'
  const tension = text(card.tension)
  const hook = text(card.hook)
  const hookKnown = hook && hook !== '……'
  // 在场人物档案（除 POV 自己）
  const others = who
    .filter((name) => text(name) !== text(pov))
    .map((name) => {
      const p = findProfile(wiki, name)
      const e = findCharacterEntry(entries, name)
      return {
        name,
        identity: text(p?.identity) || text(e?.identity) || '',
        archetype: text(p?.archetype) || ''
      }
    })
  // 场景描写（OS-92）：世界对「你」说话——POV 自己不再当第三人称主语（「叙述者在场」是黑话）
  const othersNames = others.map((o) => o.name)
  const sceneText = [
    whereKnown ? `你在${where}。` : '',
    othersNames.length ? `你面前：${othersNames.join('、')}。` : (who.length ? '这里只有你自己。' : '四下无人。'),
    tension ? `气氛${tension.includes('顺遂') ? '暂且松下来' : tension.includes('受阻') ? '紧了起来' : '悬着'}。` : '',
    hookKnown ? firstPersonify(hook, pov, '你') : ''
  ].filter(Boolean).join('')
  return { where: whereKnown ? where : '', who, others, tension, hook: hookKnown ? hook : '', text: sceneText }
}

/**
 * 总装：一次拼齐 galgame 开场需要的所有上下文。
 * @returns {{identity, recap, scene, pov, ready:boolean, missing:string[]}}
 */
export function buildNarrativeContext({ entries, wiki, session, sceneCard, pov, currentChapter }) {
  const identity = buildIdentity({ entries, wiki, pov })
  const recap = buildRecap({ wiki, session, currentChapter })
  const scene = buildScene({ sceneCard, entries, wiki, pov })
  const missing = []
  if (!identity) missing.push('pov')
  else if (identity.missing) missing.push('character-profile')
  if (!scene.where) missing.push('location')
  if (!recap.story && !recap.soFar.length) missing.push('recap')
  return {
    pov: text(pov),
    identity,
    recap,
    scene,
    ready: missing.length === 0,
    missing
  }
}
