/**
 * OpenStory 协议层 · 形态路由（纯函数，零 I/O）。
 *
 * OS-248 立：一个库「该看见哪些页签」过去只有前端说话，而且说了两遍、还顺手改了磁盘事实
 * （`public/app.js` 的 `pickGenre` 与 `openLibrary` 各自把 `excludedPages` 映射成目录名再
 * `.filter()` 掉 `state.libDirs`）。本文件把这条判定收成**一个纯函数**：输入形态与体裁，
 * 输出「裁哪些页、为什么、哪些不是页」，由 `/api/plugins` 随投影下发，前端只消费不重算。
 *
 * 三条纪律：
 *   · **不猜形态**：健壮回退只在三处真源里找（`structure.form` → `carriers.primary` → `kind`），
 *     全不认返回 `null`，调用方自己兜底——绝不默认成小说。
 *   · **不越权**：`excludedPages` 里 `wiki`／`大纲` 这类是数据层概念，不是页签，归别的子系统管；
 *     本文件只把它们如实列进 `nonPageExclusions`，既不裁页也不报警。
 *   · **fail-open**：不认识的页名只报警（`warnings`），**不因此裁页**——路由猜错就藏工作面，
 *     比多露一个页签坏得多。
 *
 * 载体表只有两个（`openstory.carrier.novel` / `.short`），但六个体裁里三个仍按旧世界声明
 * `openstory.carrier.script`（剧本自 OS-247 起不是载体，稿子写进 `正文/`，按内容识别）。
 * 货架冻结，所以这里**认下**这个历史 id 并按 script 形态路由，不报警。
 */
export const ROUTING_SPEC = 'openstory-form-routing@1'

const CARRIER_PREFIX = 'openstory.carrier.'

/** 形态词表（与 `projectDoc.FORM_NAMES` 同口径；协议层不 import 模块层，故本地一份）。 */
export const ROUTING_FORMS = Object.freeze(['novel', 'short', 'script'])

/**
 * 载体 id（去前缀）→ 路由语义。`page` 为 null 表示「这个载体没有独占页签」：
 * 大纲是 `正文/大纲/` 子目录，资料位（notes/dossier/material）不是页。
 */
export const CARRIER_ROUTES = Object.freeze({
  novel: Object.freeze({ form: 'novel', dir: '正文', page: 'chapters' }),
  short: Object.freeze({ form: 'short', dir: '短故事', page: 'chapters' }),
  script: Object.freeze({ form: 'script', dir: '正文', page: 'chapters' }),
  outline: Object.freeze({ form: null, dir: null, page: null }),
  worldbook: Object.freeze({ form: null, dir: '世界书', page: 'worldbook' }),
  notes: Object.freeze({ form: null, dir: null, page: null }),
  dossier: Object.freeze({ form: null, dir: null, page: null }),
  material: Object.freeze({ form: null, dir: null, page: null })
})

/** `excludedPages` 里不是页签的概念词——由数据层（enrich／大纲分区）负责，路由只登记不裁页。 */
export const NON_PAGE_CONCEPTS = Object.freeze(['wiki', '大纲'])

function text(value) {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}

/** 载体 id（带不带前缀都认）→ 路由项；不认得＝null。 */
export function carrierRoute(carrierId) {
  const key = text(carrierId).trim()
  if (!key) return null
  const bare = key.startsWith(CARRIER_PREFIX) ? key.slice(CARRIER_PREFIX.length) : key
  return CARRIER_ROUTES[bare] ?? null
}

/**
 * 库的形态判定：`structure.form` → `carriers.primary` → `kind` 三处真源依次取。
 * `generic`（通用库）与全部不认＝`null`——不默认成小说。
 */
export function formOfProject(project = {}) {
  const structured = text(project?.structure?.form).trim()
  if (ROUTING_FORMS.includes(structured)) return structured
  const primary = carrierRoute(project?.carriers?.primary)
  if (primary?.form) return primary.form
  const kind = text(project?.kind).trim()
  if (ROUTING_FORMS.includes(kind)) return kind
  // 旧库的 kind 用过 screenplay：认作剧本形态，不认作未知。
  if (kind === 'screenplay') return 'script'
  return null
}

/**
 * 页签路由：形态 × 体裁 → 裁哪些页。
 *
 * `pages` 传「本次安装真有这些页 id」时，不认识的串进 warnings（不裁）；不传则不做校验
 * （调用方拿不到页清单时仍要一个确定性结果）。
 */
export function routePages({ form = null, genre = null, pages = null } = {}) {
  const hide = []
  const nonPageExclusions = []
  const warnings = []
  const known = Array.isArray(pages) && pages.length ? new Set(pages.map((page) => text(page).trim()).filter(Boolean)) : null
  const seen = new Set()
  for (const raw of Array.isArray(genre?.excludedPages) ? genre.excludedPages : []) {
    const page = text(raw).trim()
    if (!page || seen.has(page)) continue
    seen.add(page)
    if (NON_PAGE_CONCEPTS.includes(page)) {
      nonPageExclusions.push(page)
      continue
    }
    if (known && !known.has(page)) {
      warnings.push({ code: 'ROUTING_UNKNOWN_PAGE', page, message: `体裁「${text(genre?.id) || '未命名'}」声明排除了未知页「${page}」，本次不裁（可能拼错或页面已退役）` })
      continue
    }
    hide.push({ page, reason: 'genre' })
  }
  return { spec: ROUTING_SPEC, form: ROUTING_FORMS.includes(form) ? form : null, hide, nonPageExclusions, warnings }
}

/** 页是否被裁（前端消费的便捷判定；`hide` 里任一条命中）。 */
export function isHiddenPage(routing, pageId) {
  const page = text(pageId).trim()
  if (!page || !routing || !Array.isArray(routing.hide)) return false
  return routing.hide.some((item) => item.page === page)
}
