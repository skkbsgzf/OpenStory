/**
 * 知识库问答服务（OS-264）——检索 → 组装 → 模型单次 → 答案＋引用。
 *
 * 为什么单独一层：检索（KnowledgeSearchService）已经能给出「命中文档段」，
 * 但「回答问题并给出处」还需要三件检索不该管的事：
 *   ① 把命中段编号后交给模型，要求它按编号引用；
 *   ② 拒收越界引用（模型编了个不存在的编号＝这句话没有出处，不许留引用标记）；
 *   ③ 空命中不调模型——**知识库没有依据时必须明说没依据**，不许模型凭记忆答。
 *
 * 纪律（AGENTS.md「独立知识库与检索」）：
 *   · 不可用时空 hits 是违规 → 这里把检索失败原样上抛成类型化失败，不回空答案；
 *   · 引用身份恒为 (libraryId, documentRef, chunkId/locatorHash)，与检索/打开原文同一套；
 *   · 本文件零 I/O、零 import：检索与模型都靠注入，落盘由调用方（handler）负责。
 *
 * 出处：OS-264 工单；蓝图见 docs/plan/quality-three-faces-blueprint.md §4.3。
 */

/** 引用编号上限：提示词里给模型的段落编号从 1 开始。 */
const MAX_CONTEXT_CHUNKS = 8
/** 每段喂给模型的最大字符数——这是「给依据」，不是「倒库」。 */
const MAX_CHUNK_CHARS = 1200

function text(value) {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}

function trimmed(value) {
  return text(value).trim()
}

/** 引用的稳定身份：(libraryId, documentRef, chunkId|locatorHash)。 */
export function citationKeyOf(hit) {
  const provenance = hit?.provenance && typeof hit.provenance === 'object' ? hit.provenance : {}
  const libraryId = trimmed(hit?.libraryId) || trimmed(provenance.libraryId)
  const documentRef = trimmed(hit?.documentRef ?? hit?.ref) || trimmed(provenance.documentRef)
  const locator = trimmed(provenance.chunkId) || trimmed(provenance.locatorHash) || trimmed(hit?.chunkId)
  return [libraryId, documentRef, locator].join('\u0000')
}

/** 一条命中 → 引用对象（前端据此打开原文）。 */
export function citationOf(hit, index) {
  const provenance = hit?.provenance && typeof hit.provenance === 'object' ? hit.provenance : {}
  return {
    index: Number.isInteger(index) ? index : 0,
    libraryId: trimmed(hit?.libraryId) || trimmed(provenance.libraryId),
    documentRef: trimmed(hit?.documentRef ?? hit?.ref) || trimmed(provenance.documentRef),
    chunkId: trimmed(provenance.chunkId) || trimmed(hit?.chunkId),
    locatorHash: trimmed(provenance.locatorHash),
    title: trimmed(hit?.title),
    contentRevision: trimmed(hit?.contentRevision) || trimmed(provenance.contentRevision)
  }
}

/**
 * 把命中段编成给模型的依据块。
 * 同一 (库, 文档, 段) 只留一条——多库合并时同段可能重复出现。
 */
export function buildEvidence(hits = []) {
  const seen = new Set()
  const items = []
  for (const hit of Array.isArray(hits) ? hits : []) {
    const key = citationKeyOf(hit)
    if (seen.has(key)) continue
    seen.add(key)
    const body = trimmed(hit?.text).slice(0, MAX_CHUNK_CHARS)
    if (!body) continue
    items.push({ index: items.length + 1, hit, body })
    if (items.length >= MAX_CONTEXT_CHUNKS) break
  }
  return items
}

/** 给模型的提示词。要求「只用依据回答、按编号引用、没依据就说没有」。 */
export function buildAskPrompt({ query, evidence }) {
  const lines = [
    '你在回答一个关于创作资料的问题。',
    '只能使用下面给出的【资料】回答。不许使用你自己的知识，不许推测资料里没有的内容。',
    '每句用到资料的话，在句末标注依据编号，格式如 [1]；一句话用到多条就写 [1][3]。',
    '如果【资料】不足以回答，直接回答「知识库中没有找到相关依据」，不要编。',
    '',
    `问题：${trimmed(query)}`,
    '',
    '【资料】'
  ]
  for (const item of evidence) {
    const title = trimmed(item.hit?.title) || trimmed(item.hit?.documentRef ?? item.hit?.ref) || '未命名文档'
    lines.push(`[${item.index}] ${title}`)
    lines.push(item.body)
    lines.push('')
  }
  return lines.join('\n')
}

/**
 * 解析模型的回答，抽出引用编号并校验。
 * 越界编号：从正文里抹掉该标记（那句话没有出处，不许冒充有引用），并记一条诊断。
 */
export function parseAnswer(raw, evidence) {
  const answer = text(raw).trim()
  const valid = new Set(evidence.map((item) => item.index))
  const used = new Set()
  const rejected = new Set()
  const cleaned = answer.replace(/\[(\d{1,3})\]/gu, (whole, digits) => {
    const index = Number(digits)
    if (valid.has(index)) {
      used.add(index)
      return whole
    }
    rejected.add(index)
    return ''
  }).replace(/[ \t]+(?=[，。；：、！？])/gu, '').trim()
  return { answer: cleaned, usedIndexes: [...used].sort((a, b) => a - b), rejectedIndexes: [...rejected].sort((a, b) => a - b) }
}

/** 命中 → 引用（只保留模型真正引用的段；没有引用时返回空数组，不硬凑）。 */
export function citationsFor(evidence, usedIndexes) {
  const wanted = new Set(usedIndexes)
  return evidence
    .filter((item) => wanted.has(item.index))
    .map((item) => citationOf(item.hit, item.index))
}

/**
 * 问答主流程。
 *
 * @param {object} input
 * @param {{search:Function}} input.service   KnowledgeSearchService 实例（只用 search）
 * @param {string} input.query
 * @param {'global'|'active'} [input.scope]
 * @param {string[]} [input.categories]
 * @param {string[]} [input.libraryIds]
 * @param {(prompt:string)=>Promise<{text:string}>} input.llm  注入的模型端口
 * @returns {Promise<{ok:true, answer:string, citations:object[], evidence:object[], libraries:object[], noEvidence:boolean, diagnostics:object[]}
 *   | {ok:false, code:string, message:string, details?:object}>}
 */
export async function askKnowledge({ service, query, scope, categories, libraryIds, llm } = {}) {
  const question = trimmed(query)
  if (!question) return { ok: false, code: 'INVALID_ENTRY', message: 'query 必填' }
  if (!service || typeof service.search !== 'function') return { ok: false, code: 'PLUGIN_DEGRADED', message: '知识检索不可用' }

  const search = await service.search({
    query: question,
    ...(scope ? { scope } : {}),
    ...(Array.isArray(categories) ? { categories } : {}),
    ...(Array.isArray(libraryIds) ? { libraryIds } : {})
  })
  if (!search?.ok) {
    return {
      ok: false,
      code: text(search?.code) || 'PLUGIN_DEGRADED',
      message: text(search?.message) || '知识库检索失败',
      ...(search?.details ? { details: search.details } : {})
    }
  }

  const hits = Array.isArray(search.hits) ? search.hits : []
  const libraries = Array.isArray(search.libraries) ? search.libraries : []
  const evidence = buildEvidence(hits)

  // 空命中：不调模型，明说没有依据。这是纪律，不是降级。
  if (!evidence.length) {
    return {
      ok: true,
      answer: '知识库中没有找到相关依据。',
      citations: [],
      evidence: [],
      libraries,
      noEvidence: true,
      diagnostics: []
    }
  }

  if (typeof llm !== 'function') {
    return { ok: false, code: 'PROVIDER_UNAVAILABLE', message: '问答需要文本模型，但当前没有可用的模型端口' }
  }

  let raw
  try {
    const result = await llm(buildAskPrompt({ query: question, evidence }))
    raw = typeof result === 'string' ? result : result?.text
  } catch (error) {
    return {
      ok: false,
      code: text(error?.code) || 'PROVIDER_UNAVAILABLE',
      message: text(error?.message) || '模型调用失败'
    }
  }

  const parsed = parseAnswer(raw, evidence)
  const diagnostics = parsed.rejectedIndexes.map((index) => ({
    code: 'CITATION_OUT_OF_RANGE',
    message: `回答引用了不存在的依据编号 [${index}]，已从正文中移除`
  }))

  return {
    ok: true,
    answer: parsed.answer || '知识库中没有找到相关依据。',
    citations: citationsFor(evidence, parsed.usedIndexes),
    evidence: evidence.map((item) => ({
      index: item.index,
      libraryId: trimmed(item.hit?.libraryId),
      documentRef: trimmed(item.hit?.documentRef ?? item.hit?.ref),
      title: trimmed(item.hit?.title),
      // OS-270：带上命中的文档段原文（限 MAX_CHUNK_CHARS）——推演考据段要「引用」而不是
      // 模型转述；这不是答案正文，回答纪律（引用序号校验）完全不变。
      body: item.body
    })),
    libraries,
    noEvidence: !parsed.answer,
    diagnostics
  }
}

export const ASK_LIMITS = Object.freeze({ MAX_CONTEXT_CHUNKS, MAX_CHUNK_CHARS })
