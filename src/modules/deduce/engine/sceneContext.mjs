/**
 * 局面上下文投影（P-WIRE）：factPack → 推演编排输入。
 *
 * 为什么单开这一层：candidates.js 原来的「一致性筛」只问「这个实体在世界里存不存在」，
 * 那是作者视角；第一视角要问的是「POV 此刻知不知道」。两者差一整层知情账本——
 * 世界书里有条目 ≠ 玩家角色认得它。把这两个判据混成一条，就会出现角色在推演里
 * 随口提到他这辈子没见过的地方/组织。这一层把 factPack 的 knowledge 投影与 worldview
 * 槽位合成编排要用的四张清单，让场景卡与戏剧候选都从同一把尺子上取数。
 *
 * 口径（与 ADR「端点固定、路径自由」一致）：
 *   - known      POV 此刻已知的实体名（知情账本 ∩ 时点，含别名归一到规范名，含 POV 自己）；
 *   - present    已知角色（castRole 主导的排序：protagonist → supporting → minor）；
 *   - locations  已知地点（第一视角不认识的场景不进场）；
 *   - rules      世界规则（物理级约束，不按知情筛——规则对谁都成立，但只当约束用）；
 *   - openHypotheses 悬而未决（plot 条目 hypothesis+open，推演张力的现成来源）。
 *
 * 纯函数、零宿主依赖：只 import 协议层 factDomain 转供面（fact 域原语＋factPack），不碰 node 内置 / process / 文件系统。
 */
import { getFact } from './factPort.mjs'

export const SCENE_CONTEXT_VERSION = 'scene-context@1'

/** castRole 档位的进场优先序（越小越靠前）；无 castRole 的排最后。 */
const TIER_ORDER = Object.freeze({ protagonist: 0, supporting: 1, minor: 2 })

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]'
}

function str(value) {
  return String(value ?? '')
}

function trimmed(value) {
  return str(value).trim()
}

/**
 * 已知名字集合（含别名归一到规范名）。
 * extraKnown 是本局结算累积的知情增量——DeducePanel 每拍把 knowledgeDelta.gained 并进来，
 * 于是「局面卡里的在场角色」与「情报面板里列的已知情报」永远是同一份账。
 *
 * OS-276：知情记录的 `atSpan` 参与过滤——atSpan 的获得时点晚于当前时点时不算已知
 * （「他此刻还不知道这件事」），获得之后一直记得（更早知道的仍然记得）。
 * 口径与 `factPack.knowledgeAtSpan` 完全一致：取 atSpan 的获得时点（from，缺省退 to），
 * 与当前时点（查询 span 的起点，无界不裁）比较；无 atSpan 的记录视为无界（旧数据零影响）。
 * 只复用 validity.js 的 `validityBounds`／`normalizeSpan`，不新造时间语义。
 */
function knowledgeKnownAt(record, atSpan) {
  const bounds = getFact().validityBounds(record?.atSpan)
  const knownFrom = bounds.from !== null ? bounds.from : bounds.to
  if (knownFrom === null) return true
  if (atSpan.from === null) return true
  return knownFrom <= atSpan.from
}

export function knownNamesOf(pack, { pov, aliasIndex, extraKnown = [], atSpan } = {}) {
  const canon = (name) => aliasIndex?.resolve(name) ?? trimmed(name)
  const known = new Set()
  const focus = trimmed(pov)
  if (focus) known.add(focus)
  const record = focus ? (pack?.characters?.[focus] ?? pack?.characters?.[canon(focus)]) : null
  const now = getFact().normalizeSpan(atSpan)
  for (const item of Array.isArray(record?.knowledge) ? record.knowledge : []) {
    if (!knowledgeKnownAt(item, now)) continue
    const name = canon(item?.fromEntry)
    if (name) known.add(name)
  }
  for (const raw of Array.isArray(extraKnown) ? extraKnown : []) {
    const name = canon(raw)
    if (name) known.add(name)
  }
  return known
}

/**
 * @param {Object} input
 * @param {Object[]} input.entries fact.data/v2 条目（或已归一的 worldbook 条目）
 * @param {string} input.pov 主视角角色名
 * @param {number|{from:number|null,to:number|null}} [input.span] 时点／区间（缺省无界）
 * @param {string[]} [input.extraKnown] 本局累积的知情增量
 * @returns {{version, pov, atSpan, known:string[], present:Object[], locations:string[],
 *   rules:Object[], openHypotheses:Object[], warnings:Object[], losses:Object[]}}
 */
export function buildSceneContext({ entries, pov, span, extraKnown = [] } = {}) {
  const list = Array.isArray(entries) ? entries.filter(isPlainObject) : []
  const focus = trimmed(pov)
  const aliasIndex = getFact().createAliasIndex(list)
  const atSpan = getFact().normalizeSpan(span)
  const query = span === undefined || span === null ? {} : { span }
  let pack
  try {
    pack = getFact().buildFactPack(list, query, { aliasIndex })
  } catch (error) {
    return {
      version: SCENE_CONTEXT_VERSION,
      pov: focus,
      atSpan,
      known: focus ? [focus] : [],
      present: [],
      locations: [],
      rules: [],
      openHypotheses: [],
      warnings: [{ code: 'FACT_PACK_FAILED', message: `事实包投影失败：${str(error?.message || error)}` }],
      losses: []
    }
  }

  const known = knownNamesOf(pack, { pov: focus, aliasIndex, extraKnown, atSpan })

  // 知情保真度：POV 有条目级 knowledge 记录才叫「按账本裁」；一条都没有时无从判断，
  // 如实降级成世界级可见并记账——绝不假装「玩家知道世界书里的每一条」，也不把局面卡做成空的。
  // OS-276：账本是否存在按**原始条目**判定，不按本时点过滤后的投影判定——
  // 否则「账本有记录、只是此刻还没获得」会被误判成「没有账本」，一路降级成世界级全知，
  // 恰恰把 atSpan 的过滤抵消掉。
  const warnings = Array.isArray(pack.warnings) ? [...pack.warnings] : []
  const canon = (name) => aliasIndex?.resolve(name) ?? trimmed(name)
  // 口径必须与 factPack 的 characters 同源（factPack.mjs:145-165）：只认「角色层或带 castRole」的条目，
  // 且同名时**后写覆盖前写**。否则「皇后」既是 identity/roles 条目又是角色条目、或同层两条同名 character
  // 时，这里会取到第一条（可能没有 knowledge）→ ledgerRecords=0 → 误降级成世界级全知，
  // 正好把 atSpan 过滤抵消掉（复核 P1 回归）。
  const focusEntry = focus
    ? list
      .filter((entry) => entry && (entry.layer === 'character' || entry.castRole !== undefined))
      .filter((entry) => {
        const name = trimmed(entry?.name)
        return name === focus || canon(name) === canon(focus)
      })
      .at(-1) ?? null
    : null
  const ledgerRecords = Array.isArray(focusEntry?.knowledge) ? focusEntry.knowledge.length : 0
  const knowledgeFidelity = ledgerRecords > 0 ? 'ledger' : 'world'
  if (knowledgeFidelity === 'world' && focus) {
    warnings.push({
      code: 'KNOWLEDGE_LEDGER_EMPTY',
      message: `主视角「${focus}」没有知情账本记录：本局按世界级可见降级（不是「他全知」，是「无从判定他知什么」）。补齐 knowledge 后可恢复第一视角裁剪。`
    })
  }
  // 可见域：ledger 模式＝已知集合（POV 只认识他知道的人与地方）；world 模式＝全部条目名。
  // present/locations 都从这一份取数——降级时若仍按 know 集过滤，局面卡会空无一人。
  const visible = new Set(known)
  if (knowledgeFidelity === 'world') {
    for (const entry of list) {
      const name = canon(entry.name)
      if (name) visible.add(name)
    }
  }

  const present = []
  for (const [name, character] of Object.entries(pack.characters ?? {})) {
    if (!isPlainObject(character) || name === focus || !visible.has(name)) continue
    const castRole = isPlainObject(character.castRole) ? character.castRole : null
    present.push({
      name,
      tier: trimmed(castRole?.tier) || null,
      goal: trimmed(castRole?.goal),
      plotFunction: trimmed(castRole?.plotFunction),
      memoryPoints: Array.isArray(character.memoryPoints) ? [...character.memoryPoints] : []
    })
  }
  present.sort((left, right) => {
    const tierLeft = TIER_ORDER[left.tier] ?? 9
    const tierRight = TIER_ORDER[right.tier] ?? 9
    if (tierLeft !== tierRight) return tierLeft - tierRight
    return left.name.localeCompare(right.name, 'zh-Hans-CN')
  })

  const locations = (pack.world?.slots?.locations ?? [])
    .filter((item) => isPlainObject(item) && visible.has(trimmed(item.name)))
    .map((item) => trimmed(item.name))

  const rules = (pack.world?.rules ?? [])
    .filter((item) => isPlainObject(item) && (item.status ?? 'adopted') === 'adopted')
    .map((item) => ({ id: str(item.id), name: trimmed(item.name), definition: trimmed(item.definition) }))

  // 悬置伏笔：plot 条目 hypothesis+open（M1-a settleHypothesis 落的）——有效区间覆盖当前时点的才算。
  const openHypotheses = list
    // OS-272：设计板种的计划债（planned:true）不算已种伏笔——它没写进正文，不进推演的悬置上下文。
    .filter((entry) => entry.layer === 'plot' && entry.hypothesis === true && entry.open === true && entry.planned !== true)
    .filter((entry) => (span === undefined || span === null ? true : getFact().isActiveAt(entry.validity, atSpan)))
    .map((entry) => ({
      id: str(entry.id),
      name: trimmed(entry.name),
      definition: trimmed(entry.definition),
      runId: trimmed(entry.provenance?.runId),
      pov: trimmed(entry.provenance?.pov)
    }))

  // 知情保真度与可见域在上面已算出（present/locations 依赖它），这里只做返回。

  return {
    version: SCENE_CONTEXT_VERSION,
    pov: focus,
    atSpan,
    knowledgeFidelity,
    known: [...known],
    present,
    locations,
    rules,
    openHypotheses,
    warnings,
    losses: Array.isArray(pack.losses) ? pack.losses : []
  }
}

/** 候选可见域：按知情保真度取「已知集合」或「世界全集」（world 降级时用后者，并已在 warnings 记账）。 */
export function visibleNamesOf(context, entries, aliasIndex = null) {
  const source = isPlainObject(context) ? context : {}
  if (source.knowledgeFidelity !== 'world') {
    return new Set(Array.isArray(source.known) ? source.known : [])
  }
  const canon = (name) => aliasIndex?.resolve(name) ?? trimmed(name)
  const all = new Set()
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!isPlainObject(entry)) continue
    const name = canon(entry.name)
    if (name) all.add(name)
  }
  for (const name of Array.isArray(source.known) ? source.known : []) all.add(name)
  return all
}

/**
 * 候选引用是否落在 POV 已知集合内（别名归一后再判）。
 * 用于戏剧✦候选：玩家角色只能顺着自己知道的东西行动——引用未知实体＝玩家视角穿帮。
 */
export function refsWithinKnown(candidate, known, aliasIndex = null) {
  const set = known instanceof Set ? known : new Set(Array.isArray(known) ? known : [])
  const canon = (name) => aliasIndex?.resolve(name) ?? trimmed(name)
  for (const ref of Array.isArray(candidate?.refs) ? candidate.refs : []) {
    const name = canon(ref)
    if (!name || !set.has(name)) return false
  }
  return true
}
