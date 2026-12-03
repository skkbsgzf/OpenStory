/** 结算落库（M1-a）：作者选择 → 事件条目（plot）＋知情增量＋假设轨；导演三动作。
 * 事件带 runId/pov/fate|author provenance（成书渲染与「命运之笔/作者之笔」的数据地基）。
 * OS-268：采纳落账把候选五轴的 function／cost 写到 fact 事件上（273／274 的输入）；
 * 「揭示」类采纳调唯一收束函数（OS-263 路径）；「铺垫」类采纳同时种 hypothesis（种收对账必需）。 */
import { getFact } from './factPort.mjs'
import { pushLog } from './sessionState.mjs'
import { advanceFront } from './fronts.mjs'

function trunc(text, n) {
  const s = String(text ?? '')
  return s.length <= n ? s : s.slice(0, n - 1) + '…'
}

function beatEntry({ state, domain, candidate, decidedBy, extra = {} }) {
  const name = `第${state.round}拍·${trunc(candidate.text, 18)}`
  const fn = String(candidate?.function ?? '').trim()
  const cost = String(candidate?.cost ?? '').trim()
  return {
    schema: getFact().factSchema(),
    id: getFact().stableEntryId({ layer: 'plot', domain, slot: '', name }),
    layer: 'plot',
    name,
    domain,
    status: 'adopted',
    definition: candidate.text,
    ...(fn ? { function: fn } : {}),
    ...(cost ? { cost } : {}),
    provenance: {
      mode: 'author',
      book: domain,
      book_id: state.worldHash.slice(0, 8),
      chapters: [], scenes: [],
      extractor: `deduce/${state.runId}@1`,
      runId: state.runId,
      pov: state.pov,
      source: candidate.source,
      decidedBy,
      // OS-268：拍号写进 provenance——factGraph 靠它把 screen-rejected 留痕挂到本拍事件节点上。
      round: state.round
    },
    fingerprint: { vec: null, metrics: {} },
    trace: candidate.trace ?? null,
    ...extra
  }
}

/** 「揭示」类候选解析出要收束的 hypothesis 条目（OS-263 唯一收束函数的输入）。
 *  目标可以给 id，也可以给名字——提议器只见到名字，落账时按两种都匹配。 */
function revealTargetsOf(candidate) {
  const rawTargets = Array.isArray(candidate?.reveals)
    ? candidate.reveals
    : (candidate?.reveals ? [candidate.reveals] : (candidate?.hypothesisId ? [candidate.hypothesisId] : []))
  return new Set(rawTargets.map((item) => String(item ?? '').trim()).filter(Boolean))
}

/** 铺垫事件的新 hypothesis（候选没给已有目标时同拍种一条）：
 *  铺垫＝往账本上种债——种出来的悬念带 seededAt，后续「揭示」类采纳按 id 收束。 */
function seedHypothesisFor({ state, domain, candidate }) {
  const name = `第${state.round}拍·悬而未决·${trunc(candidate.text, 12)}`
  return {
    schema: getFact().factSchema(),
    id: getFact().stableEntryId({ layer: 'plot', domain, slot: '', name }),
    layer: 'plot', name, domain,
    status: 'adopted',
    definition: candidate.text,
    hypothesis: true, open: true,
    seededAt: state.round,
    function: '铺垫',
    fingerprint: { vec: null, metrics: {} },
    provenance: {
      mode: 'author', book: domain, book_id: state.worldHash.slice(0, 8),
      chapters: [], scenes: [], extractor: `deduce/${state.runId}@1`,
      runId: state.runId, pov: state.pov, source: candidate.source, decidedBy: 'author',
      round: state.round
    },
    trace: null
  }
}

/** 铺垫/揭示的 hypothesis 挂靠（种收对账的唯一写路径保护）：
 *  - 「揭示」必须挂靠至少一条已有 hypothesis（收束函数产出更新后的条目）；
 *  - 「铺垫」必须挂靠至少一条已有 hypothesis（事件→悬念建边）；
 *  挂靠不上＝拒收这次采纳（返回错误，不写任何东西）——图上的「种了没收／收了没种」
 *  不该由结算静默造出来。候选层已经把这类候选筛掉了，这里是最后一道确定性护栏。 */
function attachmentTargets(entries, candidate) {
  const targetIds = revealTargetsOf(candidate)
  const matched = []
  if (targetIds.size > 0 && Array.isArray(entries)) {
    for (const item of entries) {
      if (!item || item.layer !== 'plot' || item.hypothesis !== true) continue
      if (!targetIds.has(String(item.id ?? '').trim()) && !targetIds.has(String(item.name ?? '').trim())) continue
      matched.push(item)
    }
  }
  return { targetIds, matched }
}

/** 作者选择一个候选 → 事件落库（必然/命运 fate 笔；戏剧被选中＝作者之笔）＋ POV 知情增量。
 * OS-263：当 candidate.function === '揭示' 且挂靠已有 hypothesis 时，调唯一收束函数产出更新后的 hypothesis 条目。
 * OS-268：采纳事件的 causes 取上一拍的已结算事件（同局事件链），function／cost 一并落账；
 * 「铺垫」/「揭示」类采纳必须挂靠已有 hypothesis（挂不上＝拒收，不静默写坏账）。 */
export function settleChoice({ state, domain, candidate, seedPrompt, entries = [] } = {}) {
  const decidedBy = candidate.proposed ? 'author' : 'fate'
  const settledLog = (Array.isArray(state.log) ? state.log : []).filter((item) => item && item.kind === 'settle')
  const lastSettledId = settledLog.length ? String(settledLog.at(-1).entryId ?? '').trim() : ''
  const fn = String(candidate?.function ?? '').trim()
  const extra = {}
  // OS-268：本局事件链——新拍指向上一条已结算事件（causes），首拍无前驱＝根前提（isRoot）。
  if (lastSettledId) extra.causes = [lastSettledId]
  else extra.isRoot = true
  const gained = [...(candidate.refs ?? []), ...(seedPrompt ? [seedPrompt] : [])].filter((n) => n && n !== state.pov)
  const knowledgeDelta = { pov: state.pov, gained: [...new Set(gained)] }
  const resolvedHypotheses = []
  let seededHypothesis = null
  let targets = null
  if (fn === '揭示' || fn === '铺垫') {
    targets = attachmentTargets(entries, candidate)
    // 铺垫在候选层可能没有现成目标（LLM 只给了走向）——同拍种一条悬念并挂上，
    // 这是「种收对账」允许的种债写法；揭示则必须有现成目标（挂不上＝拒收）。
    if (!targets.matched.length) {
      if (fn === '铺垫') {
        seededHypothesis = seedHypothesisFor({ state, domain, candidate })
        targets = { targetIds: new Set([seededHypothesis.id]), matched: [] }
      } else {
        const error = new TypeError(`「揭示」类候选必须挂靠一条已存在的悬念（reveals 指向的 hypothesis 没找到）：${candidate.text}`)
        error.code = 'INVALID_ENTRY'
        throw error
      }
    }
  }
  // OS-268 返工：落账只认 hypothesis 条目的 id——提议器/模型可能按名字挂靠，
  // 名字写进 fact 条目会让 factGraph 投影悬空（DANGLING_REVEAL_REF）。这里统一归一为
  // matched 条目的 id（铺垫没现成目标时用同拍种下的那条）。
  if (targets && (fn === '铺垫' || fn === '揭示')) {
    extra.reveals = [
      ...targets.matched.map((item) => item.id),
      ...(seededHypothesis ? [seededHypothesis.id] : [])
    ]
  }
  const entry = beatEntry({ state, domain, candidate, decidedBy, extra })
  if (fn === '揭示') {
    for (const item of targets.matched) {
      resolvedHypotheses.push(getFact().resolveHypothesisEntry(item, state.round))
    }
  }
  // P-WIRE：事件流带 pov/goal——M2 投影器把它落进节点、M3 chapterize 才能按「视角∷目标」分章。
  // 旧形状只有 text/source/decidedBy，多视角重演时所有拍都退回按 domain 分组＝分不出章。
  // OS-268：entryId 进日志，后续拍的 causes 才能沿本局事件链回放到根。
  pushLog(state, 'settle', {
    text: candidate.text, source: candidate.source, decidedBy, pov: state.pov, goal: goalOf(candidate),
    entryId: entry.id,
    ...(fn ? { function: fn } : {}),
    ...(entry.cost ? { cost: entry.cost } : {})
  })
  return {
    entry,
    knowledgeDelta,
    ...(seededHypothesis ? { seededHypotheses: [seededHypothesis] } : {}),
    ...(resolvedHypotheses.length ? { resolvedHypotheses } : {})
  }
}

/**
 * 拍的目标标记：只认候选显式给的 goal/objective。
 * 不从 refs 猜——每拍引用不同实体，猜出来的目标每拍都变，chapterize 会按「视角∷目标」
 * 一拍切一章（M3 的分章语义是「目标确立→转折/了结＝一章」，目标必须跨拍稳定）。
 * 缺显式目标时留空，分章退回「同视角连续拍 ＋ 拍数上限」，等 M4 的目标弧来填。
 */
function goalOf(candidate) {
  return String(candidate?.goal ?? candidate?.objective ?? '').trim()
}

/** 导演注入：author 事件直落（命运之笔之外的作者之笔）。
 *  OS-268：导演注入也是本局事件链的一环——带 causes 指向上一条已结算事件，链接可回溯。 */
export function settleInject({ state, domain, name, definition }) {
  const candidate = { text: `${name}——${definition ?? '导演注入'}`, refs: [name], trace: null }
  const settledLog = (Array.isArray(state.log) ? state.log : []).filter((item) => item && item.kind === 'settle')
  const lastSettledId = settledLog.length ? String(settledLog.at(-1).entryId ?? '').trim() : ''
  const entry = beatEntry({ state, domain, candidate, decidedBy: 'author', extra: lastSettledId ? { causes: [lastSettledId] } : { isRoot: true } })
  entry.name = `第${state.round}拍·${trunc(name, 18)}`
  entry.definition = definition ?? '导演注入'
  entry.provenance.source = '导演注入'
  pushLog(state, 'settle', {
    text: entry.name, source: '导演注入', decidedBy: 'author', pov: state.pov, entryId: entry.id, function: '推进'
  })
  return { entry, knowledgeDelta: { pov: state.pov, gained: [name] } }
}

/** 命运受阻 → 假设轨（open 事件：留给后续拍/其他 POV 去解释——叠加微调的钩子）。
 * P-M4：检定受阻也是威胁前线的确定性推进源（世界趁你失手往前挪一步）。 */
export function settleHypothesis({ state, domain, candidate }) {
  if (!candidate.trace || candidate.trace.success) return null
  const name = `第${state.round}拍·悬而未决`
  const entry = {
    schema: getFact().factSchema(),
    id: getFact().stableEntryId({ layer: 'plot', domain, slot: '', name }),
    layer: 'plot', name, domain,
    status: 'adopted',
    definition: candidate.text,
    hypothesis: true, open: true,
    seededAt: state.round,
    fingerprint: { vec: null, metrics: {} },
    provenance: {
      mode: 'author', book: domain, book_id: state.worldHash.slice(0, 8),
      chapters: [], scenes: [], extractor: `deduce/${state.runId}@1`,
      runId: state.runId, pov: state.pov, source: candidate.source, decidedBy: 'fate'
    },
    trace: candidate.trace
  }
  pushLog(state, 'hypothesis', { text: candidate.text, pov: state.pov })
  // 受阻即推进：fronts 存在时给最紧的那条走一格（没有 fronts 就什么都不做，不凭空造压力）。
  const advanced = advanceTightestFront(state, { round: state.round, source: 'fate-fail', note: '命运检定受阻' })
  if (advanced) pushLog(state, 'fronts-advance', advanced)
  return entry
}

/** 推进当前最紧的一条 active front（按 impending 填充率取最大；全零取第一条）。 */
function advanceTightestFront(state, options) {
  const list = (Array.isArray(state.fronts) ? state.fronts : []).filter((item) => item?.status === 'active')
  if (!list.length) return null
  let target = list[0]
  let ratio = -1
  for (const front of list) {
    const clock = front.clocks?.impending
    if (!clock || !Number.isFinite(clock.max) || clock.max <= 0) continue
    const current = (Number(clock.value) || 0) / clock.max
    if (current > ratio) { ratio = current; target = front }
  }
  const result = advanceFront(state.fronts, target.id, options)
  if (!result.ok) return null
  return { frontId: target.id, name: target.name, value: result.value, filled: result.filled, triggered: result.triggered, source: options.source }
}
