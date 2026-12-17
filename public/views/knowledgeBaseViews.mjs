/** 全局参考文档库纯视图：没有 Wiki 标签树、反链、双链导航或图谱。 */
import { wikiMarkdownReaderHtml } from '../wiki/markdown.mjs'

const esc = (value) => String(value ?? '').replace(/[&<>"']/gu, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))

function bodyWithoutFrontmatter(source) {
  const value = String(source ?? '')
  const match = value.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u)
  return match ? value.slice(match[0].length) : value
}

function categoriesOf(library) {
  return [...new Set([library?.classification?.category, ...(library?.classification?.categories || [])].filter(Boolean))]
}

function primaryCategoryOf(library) {
  return String(library?.classification?.category || '').trim()
}

/** 「问」模式的答案卡：答案 + 可点开的引用；无依据时明说，不硬凑（OS-264）。 */
function askResultHtml(state) {
  if (state.asking) return '<div class="loading" role="status">正在检索依据并作答…</div>'
  if (state.askError) return `<div class="error-box" role="alert">${esc(state.askError)}</div>`
  const ask = state.ask
  if (!ask) return '<div class="kb-search-note">提问后只使用知识库里的资料作答；资料不足时会明说没有依据，不凭记忆编。</div>'
  const citations = Array.isArray(ask.citations) ? ask.citations : []
  const diagnostics = Array.isArray(ask.diagnostics) ? ask.diagnostics : []
  const head = `<div class="kb-answer-head"><h3>答案</h3>${ask.cached ? '<span class="kb-answer-flag">复用上次结果</span>' : ''}${ask.noEvidence ? '<span class="kb-answer-flag">无依据</span>' : ''}</div>`
  const body = `<p class="kb-answer-text">${esc(ask.answer)}</p>`
  const list = citations.length
    ? `<div class="kb-answer-citations"><h4>引用</h4>${citations.map((citation) => `<button type="button" class="kb-citation" data-action="kb-open-hit" data-kb-hit-ref="${esc(citation.documentRef)}" data-kb-hit-library="${esc(citation.libraryId)}">[${esc(citation.index)}] ${esc(citation.title || citation.documentRef)} · ${esc(citation.libraryId)}</button>`).join('')}</div>`
    : ''
  const diag = diagnostics.length
    ? `<div class="kb-search-diagnostics">${diagnostics.map((item) => `<span>${esc(item.code)}：${esc(item.message)}</span>`).join('')}</div>`
    : ''
  return `<article class="kb-answer">${head}${body}${list}${diag}</article>`
}

function searchPanelHtml(state) {
  if (!state.searchOpen) return `<button class="kb-global-search-trigger" type="button" data-action="kb-search-open" aria-expanded="false"><span aria-hidden="true">⌕</span><span>搜索全部文档</span></button>`
  const diagnostics = state.searchDiagnostics || []
  const failed = diagnostics.filter((item) => item.ok === false)
  return `<section id="kb-global-search" class="kb-global-search" aria-label="搜索全部知识库文档"><div class="kb-global-search-head"><div><h2>搜索全部文档</h2><p>全局 RAG 检索 · 可随时按知识库或内容分类缩小范围</p></div><button class="kb-search-close" type="button" data-action="kb-search-close" aria-label="关闭搜索">×</button></div><div class="kb-search-mode" role="group" aria-label="问答或搜索"><button type="button" class="kb-mode-btn${state.askMode ? '' : ' on'}" data-action="kb-ask-toggle" aria-pressed="${state.askMode ? 'false' : 'true'}">搜索</button><button type="button" class="kb-mode-btn${state.askMode ? ' on' : ''}" data-action="kb-ask-toggle" aria-pressed="${state.askMode ? 'true' : 'false'}">问</button></div><form class="kb-global-search-form" data-kb-search-form><label class="sr-only" for="kb-global-query">${state.askMode ? '向全部知识库提问' : '搜索全部知识库文档'}</label><input id="kb-global-query" type="search" data-kb-query placeholder="${state.askMode ? '输入问题，例如：三品官员的老婆该叫什么？' : '输入关键词或问题，例如：林冲'}" value="${esc(state.query || '')}" autocomplete="off"><button class="btn-primary" type="button" data-action="${state.askMode ? 'kb-ask' : 'kb-search'}"${state.searching || state.asking ? ' disabled' : ''}>${state.askMode ? (state.asking ? '正在作答…' : '问') : '搜索'}</button></form>${state.askMode ? askResultHtml(state) : ''}${state.searching ? '<div class="loading" role="status">正在检索全部知识库…</div>' : state.searchError ? `<div class="error-box" role="alert">${esc(state.searchError)}</div>` : (state.hits || []).length ? `<div class="kb-hit-list">${state.hits.map((hit) => {
    const ref = String(hit.ref || hit.provenance?.documentRef || '')
    const libraryId = String(hit.libraryId || '')
    const revision = String(hit.provenance?.contentRevision || '').slice(0, 8)
    return `<article class="kb-hit"><div class="kb-hit-head"><b>${esc(hit.title || ref)}</b><span class="kb-hit-score">${Number(hit.score || 0).toFixed(3)}</span></div><button class="kb-hit-open" type="button" data-action="kb-open-hit" data-kb-hit-ref="${esc(ref)}" data-kb-hit-library="${esc(libraryId)}">${esc(libraryId)} · ${esc(ref)} · 打开原文 →</button><p>${esc(hit.text)}</p><small>${esc(hit.source || 'RAG')}${revision ? ` · revision ${esc(revision)}` : ''}${hit.provenance?.chunkId ? ` · chunk ${esc(hit.provenance.chunkId)}` : ''}</small></article>`  }).join('')}</div>` : state.searchedQuery ? '<div class="empty">没有找到相关内容。</div>' : '<div class="kb-search-note">输入问题后搜索所有已启用且索引就绪的知识库。</div>'}${failed.length ? `<div class="kb-search-diagnostics">${failed.map((item) => `<span>${esc(item.libraryId || item.id)}：${esc(item.error?.code || item.status || '不可检索')}</span>`).join('')}</div>` : ''}</section>`
}

function registrationHtml(state) {
  if (!state.form) return ''
  const form = state.form
  return `<section class="kb-form"><h3>${form.kind === 'create' ? '新建知识库' : '登记知识库'}</h3><p class="kb-form-hint">${form.kind === 'create' ? '创建一个包含 manifest 与入口文档的空知识库目录。' : '指向已有知识库源目录；先预览，再确认登记。'}</p><label>库 id<input data-kb-field="id" value="${esc(form.id || '')}" placeholder="my-knowledge"></label><label>显示名<input data-kb-field="name" value="${esc(form.name || '')}"></label><label>源目录（绝对路径）<input data-kb-field="root" value="${esc(form.root || '')}"></label>${state.formError ? `<div class="error-box">${esc(state.formError)}</div>` : ''}${form.preview ? `<div class="kb-preview"><b>${esc(form.preview.preview.name)}</b><span>${form.preview.preview.documentCount} 篇文档 · revision ${esc(form.preview.preview.contentRevision.slice(0, 12))}</span></div>` : ''}<div class="kb-actions">${form.preview ? '<button class="btn-primary" data-action="kb-register-confirm">确认登记</button>' : '<button class="btn-primary" data-action="kb-preview">预览</button>'}${form.kind === 'create' ? '<button class="btn-primary" data-action="kb-create-confirm">创建</button>' : ''}<button class="btn-ghost" data-action="kb-form-cancel">取消</button></div></section>`
}

function documentReaderHtml(state) {
  const document = state.document
  if (!document) return '<div class="kb-reader-empty"><h2>文档阅读</h2><p>从左侧全局目录或搜索结果选择一篇文档。</p></div>'
  const library = state.documentLibrary || state.libraries.find((item) => item.id === state.documentLibraryId)
  const categories = categoriesOf(library)
  return `<article class="kb-document-reader"><header><h1>${esc(document.title)}</h1><div class="kb-document-meta"><span>${esc(library?.name || state.documentLibraryId)}</span>${categories.map((category) => `<span>${esc(category)}</span>`).join('')}<span>${esc(document.ref)}</span>${library?.version ? `<span>v${esc(library.version)}</span>` : ''}</div>${state.documentHashWarning ? `<div class="kb-hash-warning">${esc(state.documentHashWarning)}</div>` : ''}</header>${state.documentLoading ? '<div class="loading">正在读取文档…</div>' : `<div class="kb-document-body">${wikiMarkdownReaderHtml(bodyWithoutFrontmatter(document.text), { md: state.md })}</div>`}</article>`
}

/** 产品货架：随应用发布的题材知识包，一包一题材；装上才进知识库清单（OS-282）。 */
function shelfHtml(state) {
  const shelf = Array.isArray(state.shelf) ? state.shelf : []
  if (!shelf.length) return ''
  const rows = shelf.map((pack) => {
    const installed = pack.installed === true
    const detail = [pack.category, Number.isFinite(pack.docCount) ? `${pack.docCount} 篇` : ''].filter(Boolean).join(' · ')
    return `<div class="kb-library-row"><div><b>${esc(pack.name || pack.id)}</b><span>${esc(detail || '未分类')}</span></div>${installed
      ? '<span class="kb-status">已装</span>'
      : `<button class="btn-ghost" data-action="kb-install-pack" data-kb-pack="${esc(pack.id)}"${state.installingPack === pack.id ? ' disabled' : ''}>${state.installingPack === pack.id ? '装…' : '装这个包'}</button>`}</div>`
  }).join('')
  return `<div class="kb-shelf"><h3>产品货架 <span class="count">${shelf.length}</span></h3><p class="kb-form-hint">随应用发布的题材知识包，装哪个由你定；装完即进上面的清单，可检索、可让 Agent 按需查。</p>${rows}</div>`
}

/* ── OS-319d 作家书桌（知识库页内子视图，不新增顶层页签） ───────────────── */

const DESK_KINDS = ['memory', 'taste', 'stance', 'study', 'habit']
const DESK_KIND_LABELS = { memory: '记忆', taste: '审美', stance: '立场', study: '读书笔记', habit: '习惯' }

/** 知识库工具栏里的模式切换：全局文档 ⇄ 作家书桌（复用搜索/问的 .kb-mode-btn）。 */
function deskModeSwitchHtml(state) {
  const desk = state.mode === 'desk'
  const button = (mode, label, on) => `<button type="button" class="kb-mode-btn${on ? ' on' : ''}" data-action="kb-desk-mode" data-kb-desk-mode="${mode}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`
  return `<div class="kb-search-mode kb-desk-mode-switch" role="group" aria-label="视图模式">${button('docs', '全局文档', !desk)}${button('desk', '作家书桌', desk)}</div>`
}

/** 一条人格库篇目：owner 与来自都上屏；旧档另标。 */
function deskRowHtml(item, active) {
  const id = String(item?.id ?? '')
  const owner = String(item?.owner || 'persona:xiaoman')
  const from = Array.isArray(item?.from) ? item.from.filter((value) => String(value) !== owner) : []
  const fromText = from.length ? ` · 来自 ${from.map((value) => esc(value)).join(', ')}` : ''
  const legacy = item?.legacy ? '<span class="kb-desk-legacy">旧档</span>' : ''
  const tags = Array.isArray(item?.tags) && item.tags.length
    ? `<span class="kb-desk-tags">${item.tags.map((tag) => `#${esc(tag)}`).join(' ')}</span>` : ''
  return `<button type="button" class="kb-catalog-row kb-desk-row${active ? ' on' : ''}" data-action="kb-desk-open" data-kb-desk-doc="${esc(id)}"><b>${esc(item?.title || id)}</b><span>owner: ${esc(owner)}${fromText}${legacy}</span>${tags}</button>`
}

/** 写笔记表单（内存态 desk.form，不落浏览器存储）。 */
function deskFormHtml(state) {
  const desk = state.desk || {}
  const form = desk.form || {}
  const kind = ['note', 'appreciation', 'theory'].includes(form.kind) ? form.kind : 'note'
  const options = [['note', '笔记'], ['appreciation', '赏析'], ['theory', '理论']]
    .map(([value, label]) => `<option value="${value}"${kind === value ? ' selected' : ''}>${label}</option>`).join('')
  return `<section class="kb-form kb-desk-form"><h3>写一条笔记</h3><p class="kb-form-hint">落到她的人格库（study），写前会把 owner 与操作者声明对齐校验。</p><label>标题<input id="kb-desk-title" type="text" value="${esc(form.title || '')}" placeholder="这篇讲什么"></label><label>类型<select id="kb-desk-kind">${options}</select></label><label>标签（逗号分隔）<input id="kb-desk-tags" type="text" value="${esc(form.tags || '')}" placeholder="技法,人物"></label><label>来自（逗号分隔）<input id="kb-desk-from" type="text" value="${esc(form.from || '')}" placeholder="m_family_3, m_work_2"></label><label>正文<textarea id="kb-desk-body" rows="6" placeholder="写下你想记的…">${esc(form.body || '')}</textarea></label>${desk.error ? `<div class="error-box" role="alert">${esc(desk.error)}</div>` : ''}${desk.notice ? `<div class="kb-notice" role="status">${esc(desk.notice)}</div>` : ''}<div class="kb-actions"><button type="button" class="btn-primary" data-action="kb-desk-save"${desk.saving ? ' disabled' : ''}>${desk.saving ? '正在保存…' : '保存笔记'}</button></div></section>`
}

/** 作家书桌整页：左栏按 kind 分组目录，右栏阅读区＋写笔记表单。 */
function personaDeskHtml(state) {
  const desk = state.desk || {}
  const items = Array.isArray(desk.items) ? desk.items : []
  const counts = desk.counts || {}
  const activeId = String(desk.activeId || '')
  const active = items.find((item) => String(item?.id ?? '') === activeId) || null
  const groups = DESK_KINDS.filter((kind) => items.some((item) => String(item?.kind ?? '') === kind)).map((kind) => {
    const rows = items.filter((item) => String(item?.kind ?? '') === kind)
    const label = DESK_KIND_LABELS[kind] || kind
    return `<section class="kb-desk-group" data-kb-desk-kind="${kind}"><h3>${esc(label)} <span class="count">${rows.length}</span></h3>${rows.map((item) => deskRowHtml(item, String(item?.id ?? '') === activeId)).join('')}</section>`
  }).join('')
  const catalog = `<aside class="kb-catalog kb-desk-catalog"><div class="kb-catalog-tools"><h2>她的书桌</h2><p class="kb-form-hint">共 ${Number(counts.total ?? items.length)} 篇 · ${DESK_KINDS.map((kind) => `${DESK_KIND_LABELS[kind]} ${Number(counts[kind] ?? 0)}`).join(' · ')}</p></div><div class="kb-catalog-list">${groups || '<div class="empty">人格库还没有篇目。</div>'}</div></aside>`
  let readerBody
  if (!active) {
    readerBody = '<div class="kb-reader-empty"><h2>她的书桌</h2><p>从左边挑一篇读她写下的东西，也可以在下面写一条读书笔记。</p></div>'
  } else {
    const kind = String(active.kind || 'study')
    const owner = String(active.owner || 'persona:xiaoman')
    const when = active.when ? `<span>${esc(active.when)}</span>` : ''
    const tags = Array.isArray(active.tags) && active.tags.length ? `<span>${active.tags.map((tag) => esc(tag)).join('、')}</span>` : ''
    const from = Array.isArray(active.from) ? active.from.map((value) => esc(value)).join('、') : ''
    const meta = `<div class="kb-document-meta"><span>${esc(DESK_KIND_LABELS[kind] || kind)}</span><span>${esc(owner)}</span>${when}${tags}${from ? `<span>来自 ${from}</span>` : ''}<span>revision ${esc(String(active.revision ?? 0))}</span>${active.legacy ? '<span>旧档</span>' : ''}</div>`
    readerBody = `<article class="kb-document-reader kb-desk-reader"><header><h1>${esc(active.title || active.id)}</h1>${meta}</header><div class="kb-desk-reader-body">${esc(active.body || '') || '（这条还没有正文）'}</div></article>`
  }
  const reader = `<main class="kb-reader kb-desk-reader-col">${readerBody}${deskFormHtml(state)}</main>`
  return `<div class="topic-workspace kb-workspace kb-desk"><div class="topic-main"><header class="kb-toolbar"><div><h1>作家书桌</h1><p class="kb-global-summary">她的人格库 · ${Number(counts.total ?? items.length)} 篇</p></div><span class="sp"></span>${deskModeSwitchHtml(state)}${searchPanelHtml(state)}</header>${desk.loading ? '<div class="loading" role="status">正在读取她的人格库…</div>' : ''}<div class="kb-global-layout">${catalog}${reader}</div></div></div>`
}

export function knowledgeBaseHtml(state = {}) {
  if (state.loading && !state.loaded) return '<div class="topic-workspace kb-workspace"><div class="topic-main"><div class="loading">正在读取全局文档…</div></div></div>'
  if (state.error) return `<div class="topic-workspace kb-workspace"><div class="topic-main"><div class="error-box">${esc(state.error)}</div></div></div>`
  // OS-319d：作家书桌是知识库页内子视图——即便没有登记任何知识库也能读人格库，故先于空库早退。
  if (state.mode === 'desk') return personaDeskHtml(state)
  const libraries = state.libraries || []
  // 首屏加载已在上一行单独处理；这里不再看 loading——否则「已加载、后台刷新中、零个库」会落进正常布局，空态消失。
  if (!libraries.length) return `<div class="topic-workspace kb-workspace"><div class="topic-main"><header class="kb-toolbar"><div><h1>知识库</h1><p class="kb-global-summary">全局参考文档</p></div><span class="sp"></span>${deskModeSwitchHtml(state)}${searchPanelHtml(state)}</header>${registrationHtml(state)}<div class="empty">还没有知识库。装一个产品包，或登记已有目录／新建空库。</div>${shelfHtml(state)}</div></div>`
  const documents = state.documents || []
  const categories = [...new Set(libraries.map(primaryCategoryOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  const needle = String(state.documentQuery || '').trim().toLowerCase()
  const visible = needle ? documents.filter((item) => [item.title, item.ref, item.libraryName, ...(item.tags || [])].join(' ').toLowerCase().includes(needle)) : documents
  const enabled = libraries.filter((item) => item.enabled)
  const body = `<div class="topic-workspace kb-workspace"><div class="topic-main"><header class="kb-toolbar"><div><h1>知识库</h1><p class="kb-global-summary">全局参考文档 · ${enabled.length} 个知识库 · ${documents.length} 篇文档</p></div><span class="sp"></span>${deskModeSwitchHtml(state)}${searchPanelHtml(state)}</header>${state.notice ? `<div class="kb-notice" role="status">${esc(state.notice)}</div>` : ''}${state.documentError ? `<div class="error-box" role="alert">${esc(state.documentError)}</div>` : ''}${categories.length ? `<nav class="kb-category-bar" aria-label="知识库内容分类"><button type="button" data-kb-category="" class="${state.category ? '' : 'on'}" aria-pressed="${state.category ? 'false' : 'true'}"${state.catalogLoading ? ' disabled' : ''}>全部</button>${categories.map((category) => `<button type="button" data-kb-category="${esc(category)}" class="${state.category === category ? 'on' : ''}" aria-pressed="${state.category === category ? 'true' : 'false'}"${state.catalogLoading ? ' disabled' : ''}>${esc(category)}</button>`).join('')}</nav>` : ''}${registrationHtml(state)}<div class="kb-global-layout"><aside class="kb-catalog"><div class="kb-catalog-tools"><h2>${state.catalogLoading ? '正在筛选文档…' : '全部文档'}</h2><input id="kb-document-filter" type="search" placeholder="按标题或路径过滤" value="${esc(state.documentQuery || '')}"${state.catalogLoading ? ' disabled' : ''}></div><div class="kb-catalog-list">${visible.length ? visible.map((item) => `<button class="kb-catalog-row${item.libraryId === state.documentLibraryId && item.ref === state.activeRef ? ' on' : ''}" type="button" data-action="kb-open-document" data-kb-library="${esc(item.libraryId)}" data-kb-ref="${esc(item.ref)}"><b>${esc(item.title || item.ref)}</b><span>${esc(item.libraryName || item.libraryId)} · ${esc(item.ref)}</span></button>`).join('') : '<div class="empty">这个范围内没有文档。</div>'}</div></aside><main class="kb-reader">${documentReaderHtml(state)}</main></div><details class="kb-library-manager"><summary>管理知识库 <span class="count">${libraries.length}</span></summary><div class="kb-library-admin"><button class="btn-ghost" data-action="kb-register">登记已有目录</button><button class="btn-ghost" data-action="kb-create">新建空库</button></div>${shelfHtml(state)}${libraries.map((library) => `<div class="kb-library-row"><div><b>${esc(library.customization?.displayName || library.name)}</b><span>${categoriesOf(library).join(' / ') || '未分类'}${Number.isFinite(library.documentCount) ? ` · ${library.documentCount} 篇` : ''}</span></div>${library.fixture ? '<span class="kb-fixture" title="测试/参考夹具，不是产品知识库">夹具</span>' : ''}<span class="kb-status ${esc(library.index?.status || 'never-indexed')}">${esc(library.index?.status || 'never-indexed')}</span><button class="btn-ghost" data-action="kb-sync" data-kb-library="${esc(library.id)}">同步索引</button><button class="btn-ghost" data-action="kb-toggle-enabled" data-kb-library="${esc(library.id)}">${library.enabled ? '停用' : '启用'}</button></div>`).join('')}</details></div></div>`
  return body
}
