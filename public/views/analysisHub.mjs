/**
 * 智能分析卡（OS-261 P1，OS-269 归一化重写）：四个 tab——文风 / OOC / 剧情 / 点评。
 *
 * 定位：按需、按模块；轻任务（文风）复用现有本地分析，重任务（OOC/剧情/点评）
 * 在未接入模型/runtime 时如实降级，不假装能跑。
 *
 * OS-269 三件事：
 *   ① 状态按 `root + chapterFile` 分键：换章先清四块再重载（修跨章串结果）；
 *   ② 四 tab 共用同一张 annotation 卡片；结果统一归一（`src/protocol/analysisAnnotation.mjs`）；
 *   ③ saveState 只提交变更的模块、dismiss 落库（刷新不复活）。
 */
// OS-269：归一化原语与 daemon 共享同一份（daemon 的 SHARED_PURE_MODULES 精确托管
// /src/protocol/analysisAnnotation.mjs）。此前这里有一份同口径副本，靠测试对照防漂移——
// 指纹算法分叉会让 dismiss 两端对不上，改成共享同一份。
//
// 用**动态** import：浏览器按 /src/ 绝对路径取共享模块；Node 测试环境解析不了这个绝对路径，
// 由测试通过 __setAnnotationPrimitives 注入同一份模块——两端仍是同一套算法，不是两份实现。
const PRIMITIVES_URL = '/src/protocol/analysisAnnotation.mjs'
let primitives = null
async function loadAnnotationPrimitives() {
  if (!primitives) primitives = await import(PRIMITIVES_URL)
  return primitives
}
/** 测试注入口：传入 src/protocol/analysisAnnotation.mjs 的模块命名空间。 */
export function __setAnnotationPrimitives(module) { primitives = module }
function prim() {
  if (!primitives) throw new Error('annotation 归一化原语尚未加载：浏览器由 app 启动时调 loadAnnotationPrimitives，测试用 __setAnnotationPrimitives 注入')
  return primitives
}
export { loadAnnotationPrimitives }

const TABS = [
  { id: 'style', label: '文风' },
  { id: 'ooc', label: 'OOC' },
  { id: 'plot', label: '剧情' },
  { id: 'editor', label: '点评' }
]

const MODULE_LABEL = Object.freeze({ style: '文风', ooc: 'OOC', plot: '剧情', editor: '点评' })

const SEVERITY_LABEL = Object.freeze({ high: '高', medium: '中', low: '低', info: '提示' })

/** 从旧结果挖锚点（与协议层同口径）。 */
function anchorFrom(value, lines) {
  if (value?.anchor && (Number.isInteger(Number(value.anchor.para)) || value.anchor.quote)) {
    return { para: prim().paragraphOf(value.anchor.para), quote: prim().normalizeQuote(value.anchor.quote), offset: Number(value.anchor.offset) || 0, ...(value.anchor.stale ? { stale: true } : {}) }
  }
  const quote = prim().normalizeQuote(value?.quote ?? value?.excerpt ?? value?.evidence)
  let para = prim().paragraphOf(value?.paragraph ?? value?.para)
  if (para === null && quote) {
    const index = lines.findIndex((line) => line.includes(quote))
    para = index >= 0 ? index : null
  }
  return { para, quote, offset: 0 }
}

/** 点评 / OOC / 剧情结果 → 统一 annotation（与协议层适配器同一口径）。 */
export function moduleAnnotationsFrom(module, value, text = '') {
  const lines = prim().splitParagraphs(text)
  if (module === 'editor') {
    return prim().assignIds((Array.isArray(value) ? value : []).map((note) => ({
      module: 'editor',
      severity: prim().severityOf(note?.severity, 'medium'),
      anchor: anchorFrom(note, lines),
      title: String(note?.title ?? '').trim() || '编辑意见',
      detail: String(note?.detail ?? '').trim(),
      suggestion: String(note?.suggestion ?? '').trim(),
      actions: ['locate', 'dismiss', 'discuss'],
      source: String(note?.source ?? 'agent')
    })))
  }
  if (module === 'ooc') {
    const entries = Array.isArray(value) ? value.map((item) => [String(item?.characterId ?? item?.name ?? ''), item]) : Object.entries(value && typeof value === 'object' ? value : {})
    return prim().assignIds(entries.map(([key, note]) => {
      const name = String(note?.name ?? note?.characterName ?? key).split(/[\\/]/u).pop()?.replace(/\.md$/iu, '') || key
      const verdict = String(note?.verdict ?? '').trim()
      return {
        module: 'ooc',
        severity: prim().severityOf(note?.severity, verdict === '不像' ? 'high' : verdict === '有点偏' ? 'medium' : 'info'),
        anchor: anchorFrom(note, lines),
        title: String(note?.title ?? '').trim() || `${name}：${verdict || '未判定'}`,
        detail: String(note?.detail ?? note?.evidence ?? '').trim(),
        suggestion: String(note?.suggestion ?? '').trim(),
        actions: ['locate', 'dismiss', 'discuss'],
        source: String(note?.source ?? 'agent')
      }
    }))
  }
  if (module === 'plot') {
    if (!value || typeof value !== 'object') return []
    return prim().assignIds([{
      module: 'plot',
      severity: prim().severityOf(value.severity, 'medium'),
      anchor: anchorFrom(value, lines),
      title: String(value.title ?? '').trim() || '剧情优化提案',
      detail: String(value.detail ?? value.proposal ?? '').trim(),
      suggestion: String(value.suggestion ?? '').trim(),
      actions: ['discuss', 'propose', 'dismiss'],
      source: String(value.source ?? 'agent'),
      kind: 'proposal',
      diff: typeof value.diff === 'string' ? value.diff : ''
    }])
  }
  return []
}

export function createAnalysisHub({ state, api, render, esc, text, analyzePanelHtml = () => '', chapterText = () => '' }) {
  const s = {
    tab: 'style', cast: null, castLoading: false, pick: '', runtimes: null, perm: 'propose', config: null, lastError: '',
    // OS-269：按 root + chapterFile 分键载入；换键必先清四块。
    key: '', stateLoaded: false, saved: null, stale: false,
    editorNotes: [], oocResults: {}, plotResult: null, annotations: [],
    styleAnnotations: [], dismissed: {}
  }

  const root = () => state.current?.path || ''
  const chapterKey = () => (state.chapterFile ? `${root()}\u0000${state.chapterFile}` : '')

  /** 换章/换库：清空上一章的四块状态与 dismissed，再按新键重载（OS-269 缺陷①）。 */
  function resetChapterState() {
    s.saved = null
    s.stale = false
    s.editorNotes = []
    s.oocResults = {}
    s.plotResult = null
    s.annotations = []
    s.styleAnnotations = []
    s.dismissed = {}
  }

  function syncChapterKey() {
    const key = chapterKey()
    if (key === s.key) return false
    s.key = key
    s.stateLoaded = false
    resetChapterState()
    return true
  }

  async function loadCast() {
    if (s.castLoading || !root()) return
    s.castLoading = true
    render()
    try {
      const payload = await api(`/api/reference?root=${encodeURIComponent(root())}`)
      const notes = (Array.isArray(payload.notes) ? payload.notes : []).filter((note) => !note.isTagNote && (note.tags || []).some((tag) => tag === '人物' || String(tag).startsWith('人物/')))
      const body = String(chapterText() ?? '')
      const rows = notes.map((note) => {
        const name = String(note.title || '').trim()
        const hits = name ? body.split(name).length - 1 : 0
        return { path: note.path, name, hits }
      }).filter((row) => row.name)
      const total = rows.reduce((sum, row) => sum + row.hits, 0)
      s.cast = rows.map((row) => ({ ...row, share: total ? Math.round((row.hits / total) * 100) : 0 })).filter((row) => row.hits > 0).sort((a, b) => b.hits - a.hits)
    } catch {
      s.cast = []
    }
    s.castLoading = false
    render()
  }

  async function loadRuntimes() {
    if (s.runtimes) return
    try {
      const payload = await api('/api/agent/runtimes')
      s.runtimes = Array.isArray(payload.runtimes) ? payload.runtimes : []
    } catch {
      s.runtimes = []
    }
    render()
  }

  /** 统一任务入口：提交 /api/analysis/run → 全局任务球可见 → 轮询取结果。 */
  async function askAgent(prompt, label, maxTokens = 700) {
    s.lastError = ''
    if (!root()) return { text: '', compose: null }
    try {
      const submitted = await api('/api/analysis/run', {
        method: 'POST',
        body: JSON.stringify({
          root: root(),
          module: s.tab,
          label: label || '智能分析',
          prompt,
          maxTokens,
          // OS-269：带章节坐标，宿主据此取备课包（compose 不可用会明确回降级说明）。
          ...(state.chapterFile ? { file: state.chapterFile } : {}),
          ...(chapterNo() ? { chapter: chapterNo() } : {}),
          ...(text(state.bookId).trim() ? { bookId: text(state.bookId).trim() } : {})
        })
      })
      const compose = submitted?.compose ?? null
      const id = submitted?.jobId
      if (!id) return { text: '', compose }
      for (let i = 0; i < 120; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        const snap = await api('/api/jobs?limit=50').catch(() => null)
        const job = (snap?.jobs || []).find((item) => item.id === id)
        if (!job) continue
        if (job.state === 'failed' || job.state === 'cancelled') {
          s.lastError = String(job.error || job.state)
          return { text: '', compose }
        }
        if (job.state === 'done') {
          const result = job.result || {}
          const out = typeof result === 'string' ? result : String(result.text || '')
          if (!out) s.lastError = '分析任务返回空内容（maxTokens 可能太小）'
          return { text: out, compose }
        }
      }
      s.lastError = '任务超时（120 秒）'
      return { text: '', compose }
    } catch (error) {
      s.lastError = String(error?.message || error)
      return { text: '', compose: null }
    }
  }

  /** 从模型文本里抠出 JSON（允许代码块包裹与前后说明）。 */
  function parseJson(raw) {
    const clean = String(raw || '').replace(/^\s*```(?:json)?\s*/u, '').replace(/\s*```\s*$/u, '').trim()
    const start = clean.search(/[\[{]/u)
    if (start < 0) return null
    const end = Math.max(clean.lastIndexOf(']'), clean.lastIndexOf('}'))
    if (end <= start) return null
    try { return JSON.parse(clean.slice(start, end + 1)) } catch { return null }
  }

  /** 正文指纹：结果与文本版本绑定，改过就标过期。 */
  function hashOf(value) {
    let hash = 2166136261
    const textValue = String(value || '')
    for (let i = 0; i < textValue.length; i += 1) {
      hash ^= textValue.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(16)
  }

  const chapterNo = () => {
    const match = String(state.chapterFile || '').match(/(\d+)/u)
    return match ? Number(match[1]) : 0
  }

  /** 文风卡（旧 issue.id）与统一指纹是两套 id：dismiss 落指纹后同步旧卡过滤表，刷新回读也过滤。 */
  function applyDismissedToLegacy() {
    // 文风卡（旧 issue.id）与统一指纹是两套 id：dismiss 落指纹后，同步旧卡的内存过滤表，
    // 刷新回读也能把已忽略项从文风卡里滤掉（OS-269 缺陷③前端侧）。
    const target = state.analyze?.dismissed
    if (!target || typeof target !== 'object') return
    for (const item of s.styleAnnotations || []) {
      if (item.legacyId && s.dismissed?.[item.id]) target[item.legacyId] = true
    }
  }

  function setStyleResult(result) {
    s.styleAnnotations = prim().fromChapterIssues(result?.issues, { text: chapterText() })
    refreshAnnotations()
    applyDismissedToLegacy()
    return s.styleAnnotations
  }

  /** 从三块结果重建统一 annotations（style 由正文实时分析派生，不落库）。 */
  function refreshAnnotations() {
    s.annotations = [
      ...(s.styleAnnotations || []),
      ...moduleAnnotationsFrom('editor', s.editorNotes, chapterText()),
      ...moduleAnnotationsFrom('ooc', s.oocResults, chapterText()),
      ...moduleAnnotationsFrom('plot', s.plotResult, chapterText())
    ]
  }

  /** 载入本章状态：按 root + chapterFile 分键；老档走只读迁移展示（不覆盖旧档）。 */
  async function loadState() {
    syncChapterKey()
    if (s.stateLoaded || !root() || !state.chapterFile) return
    s.stateLoaded = true
    try {
      const payload = await api('/api/analysis/state?root=' + encodeURIComponent(root()) + '&file=' + encodeURIComponent(state.chapterFile))
      const saved = payload?.state || null
      s.saved = saved
      s.dismissed = payload?.dismissed && typeof payload.dismissed === 'object' ? payload.dismissed : {}
      if (saved) {
        s.stale = saved.textHash !== hashOf(chapterText())
        s.editorNotes = Array.isArray(saved.modules?.editor) ? saved.modules.editor : []
        s.oocResults = saved.modules?.ooc && typeof saved.modules.ooc === 'object' ? saved.modules.ooc : {}
        s.plotResult = saved.modules?.plot ?? null
        // 统一 annotations：新档直接读；旧档（只有 modules）按同一套适配器只读派生。
        s.annotations = Array.isArray(saved.annotations) ? saved.annotations : []
        if (!s.annotations.length) refreshAnnotations()
      }
      applyDismissedToLegacy()
    } catch { s.saved = null }
    render()
  }

  /** 只提交变更的模块：跑点评不会带 ooc/plot；跑剧情也不会清点评。 */
  async function saveState(modules) {
    if (!root() || !state.chapterFile) return
    try {
      const payload = await api('/api/analysis/state', {
        method: 'PUT',
        body: JSON.stringify({
          root: root(), file: state.chapterFile, textHash: hashOf(chapterText()),
          modules: modules && Object.keys(modules).length ? modules : {}
        })
      })
      if (payload?.state) s.saved = payload.state
      s.stale = false
    } catch { /* 落盘失败不阻塞展示 */ }
  }

  /** dismiss：落库内 dismissed.json（按 file + 指纹），刷新不复活。 */
  async function dismiss(fingerprint) {
    if (!root() || !state.chapterFile || !fingerprint) return
    s.dismissed = { ...(s.dismissed || {}), [fingerprint]: true }
    render()
    try {
      const payload = await api('/api/analysis/state', {
        method: 'PUT',
        body: JSON.stringify({
          root: root(), file: state.chapterFile,
          dismissed: { [fingerprint]: true }
        })
      })
      if (payload?.dismissed) s.dismissed = payload.dismissed
      applyDismissedToLegacy()
    } catch { /* 内存里已生效，下次刷新回读以库内为准 */ }
    render()
  }

  const paras = () => String(chapterText() || '').split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean)

  /** 本地启发式：未配置模型时给「本地预览」，不冒充 AI 判定。 */
  function fallbackReason() { return s.config?.configured ? ('模型调用失败（' + (s.lastError || '无返回') + '）') : '模型未配置' }

  function localEditor() {
    const lines = paras()
    if (!lines.length) return []
    const picks = lines.map((line, i) => ({ i, line })).sort((a, b) => b.line.length - a.line.length).slice(0, 2)
    return picks.map(({ i, line }, n) => ({
      id: 'editor:local:' + hashOf(line).slice(0, 8),
      module: 'editor',
      severity: n === 0 ? 'medium' : 'low',
      anchor: { para: i, quote: line.slice(0, 26), offset: 0 },
      title: n === 0 ? '这段信息密度偏高' : '这段可以再收一收',
      detail: '本地预览（' + fallbackReason() + '）：这一段共 ' + line.length + ' 字，建议拆成动作与结果两句。',
      suggestion: '把最关键的动作提前，结果放在句尾。',
      actions: ['locate', 'dismiss', 'discuss'],
      source: 'local'
    }))
  }

  async function loadConfig() {
    try {
      const payload = await fetch('/api/agent/config').then((r) => r.json())
      s.config = { configured: Boolean(payload.configured), model: String(payload.model || '') }
    } catch { s.config = { configured: false, model: '' } }
    render()
  }

  function localOoc(row) {
    const lines = paras()
    const hits = lines.map((line, i) => ({ i, line })).filter((item) => item.line.includes(row.name))
    return {
      verdict: '未判定',
      source: 'local',
      evidence: hits.length ? hits[0].line.slice(0, 40) : '本章正文没有出现该角色的名字。',
      suggestion: (s.config?.configured ? ('模型调用失败（' + (s.lastError || '无返回') + '）') : '模型未配置') + '：无法判断「这个人在这个场景会不会这么说、这么做」。',
      cites: hits.length
    }
  }

  function localPlot() {
    return {
      source: 'local',
      kind: 'proposal',
      title: '本地预览：剧情优化提案（' + fallbackReason() + '）',
      proposal: [
        '1. 开场：保留「瘟疫—祈禳」的任务线，把怪风的伏笔提前埋一句（如天师未至、殿门自鸣）。',
        '2. 中段：把连续叙述拆成「人物动作 → 直接后果」两拍，减少概括句。',
        '3. 收束：用一句具体到物件的描写收段（例如殿门上的封条），替掉泛化的情绪词。'
      ].join('\n'),
      // OS-269：提案只留 diff 片段，不存整章正文（缺陷④）。
      diff: '-（原文）同段概括\n+（建议）具体动作 + 直接后果'
    }
  }

  function tabsHtml() {
    return `<div class="an-tabs" role="tablist">${TABS.map((tab) => `<button class="an-tab${s.tab === tab.id ? ' on' : ''}" data-action="an-tab" data-tab="${tab.id}" role="tab" aria-selected="${s.tab === tab.id}">${tab.label}</button>`).join('')}</div>`
  }

  function styleHtml() {
    return analyzePanelHtml() || '<div class="rail-note">还没有分析结果。</div>'
  }

  /** 统一 annotation 卡（四 tab 共用）：module 色点 / severity / title / detail / 段号 / suggestion / actions。 */
  function annotationCardHtml(item) {
    const module = String(item?.module || '')
    const severity = SEVERITY_LABEL[item?.severity] ? item.severity : 'info'
    const para = Number.isInteger(item?.anchor?.para) ? item.anchor.para : null
    const actions = Array.isArray(item?.actions) ? item.actions : []
    const ops = actions.map((action) => {
      if (action === 'locate') return para === null ? '' : `<button class="an-card-act" data-action="analyze-goto" data-paragraph="${para}">定位</button>`
      if (action === 'dismiss') return `<button class="an-card-act" data-action="an-dismiss" data-fingerprint="${esc(item.id)}">忽略</button>`
      if (action === 'discuss') return `<button class="an-card-act" data-action="an-discuss" data-fingerprint="${esc(item.id)}">讨论</button>`
      if (action === 'propose') return `<button class="an-card-act" data-action="an-copy" data-fingerprint="${esc(item.id)}">复制提案</button>`
      return ''
    }).join('')
    return `<div class="an-card sev-${esc(severity)}" data-annotation-id="${esc(item.id)}" data-module="${esc(module)}">`
      + `<div class="an-card-head"><i class="an-dot mod-${esc(module)}" aria-hidden="true"></i>`
      + `<span class="an-sev">${esc(SEVERITY_LABEL[severity])}</span>`
      + `<b class="an-title">${esc(item.title || '')}</b>`
      + (para === null ? '' : `<span class="an-para">第 ${para + 1} 段</span>`)
      + (item.source === 'local' ? '<span class="an-local">本地预览</span>' : '')
      + '</div>'
      + (item.anchor?.stale ? '<p class="an-stale-row">原文已改，锚点按段落保留</p>' : '')
      + (item.anchor?.quote ? `<p class="an-quote">${esc(item.anchor.quote)}</p>` : '')
      + (item.detail ? `<p>${esc(item.detail)}</p>` : '')
      + (item.suggestion ? `<p class="an-suggest">${esc(item.suggestion)}</p>` : '')
      + (ops ? `<div class="an-card-ops">${ops}</div>` : '')
      + '</div>'
  }

  /** 某模块的可见 annotation（已过滤 dismissed）。 */
  function visibleAnnotations(module) {
    return (s.annotations || []).filter((item) => item.module === module && !s.dismissed?.[item.id])
  }

  function annotationsHtml(module, emptyHtml) {
    const list = visibleAnnotations(module)
    if (!list.length) return emptyHtml
    return `<div class="an-list">${list.map(annotationCardHtml).join('')}</div>`
  }

  function noteHtml(note) {
    if (!note) return ''
    return '<div class="an-result"><div class="an-result-head">' + esc(note.title || note.verdict || '分析结果')
      + (note.source === 'local' ? '<span class="an-local">本地预览</span>' : '') + '</div>'
      + (note.detail ? '<p>' + esc(note.detail) + '</p>' : '')
      + (note.evidence ? '<p class="an-quote">' + esc(note.evidence) + '</p>' : '')
      + (note.suggestion ? '<p class="an-suggest">' + esc(note.suggestion) + '</p>' : '')
      + '</div>'
  }

  function oocHtml() {
    if (!s.config) loadConfig()
    if (!s.cast && !s.castLoading) loadCast()
    if (s.castLoading) return '<div class="rail-note">正在统计出场角色…</div>'
    if (!s.cast?.length) return '<div class="rail-note">本章还没有已登场的人物条目；在世界书里建角色卡并让它在正文出现后再检测。</div>'
    const rows = s.cast.map((row) => '<button class="ooc-row' + (s.pick === row.path ? ' on' : '') + '" data-action="an-ooc-pick" data-path="' + esc(row.path) + '">'
      + '<span class="ooc-name">' + esc(row.name) + '</span>'
      + '<span class="ooc-bar"><i style="width:' + row.share + '%"></i></span>'
      + '<span class="ooc-num">' + row.share + '% · ' + row.hits + ' 处' + (s.oocResults?.[row.path] ? ' · 已检测' : '') + '</span></button>').join('')
    const picked = s.cast.find((row) => row.path === s.pick)
    const list = annotationsHtml('ooc', '')
    const detail = picked
      ? '<div class="ooc-check"><div class="ooc-check-head">' + esc(picked.name) + ' · 一致性检测</div>'
        + (s.oocBusy ? '<div class="rail-note">检测中…</div>' : '')
        + noteHtml(s.oocResults?.[picked.path])
        + '<button class="btn-ghost btn-mini" data-action="an-ooc-run"' + (s.oocBusy ? ' disabled' : '') + '>'
        + (s.oocBusy ? '检测中…' : '运行 OOC 检测') + '</button></div>'
      : '<div class="rail-note">点一个角色，只检查它——其他角色不受影响。</div>'
    return '<div class="ooc"><div class="ooc-head">出场角色占比</div>' + rows + detail + '</div>' + list
  }

  async function runOoc() {
    if (!s.config) await loadConfig()
    const row = (s.cast || []).find((item) => item.path === s.pick)
    if (!row || s.oocBusy) return
    s.oocBusy = true
    s.oocResults = s.oocResults || {}
    s.oocResults[row.path] = { title: '检测中…', source: 'local' }
    render()
    let note = null
    let compose = null
    try {
      const notePayload = await api('/api/reference/note?root=' + encodeURIComponent(root()) + '&path=' + encodeURIComponent(row.path))
      const card = String(notePayload?.note?.text || '')
      const prompt = '你是小说编辑。只依据角色卡与本章正文判断角色言行一致性。\n角色卡：\n' + card.slice(0, 1600)
        + '\n本章：\n' + String(chapterText() || '').slice(0, 3000)
        + '\n输出 JSON：{"verdict":"像/有点偏/不像","evidence":"引用原句","suggestion":"具体建议"}。只输出 JSON。'
      const answer = await askAgent(prompt, 'OOC 检测：' + row.name, 1600)
      compose = answer.compose
      const parsed = parseJson(answer.text)
      if (parsed && parsed.verdict) {
        note = { title: row.name + '：' + parsed.verdict, verdict: parsed.verdict, evidence: parsed.evidence || '', suggestion: parsed.suggestion || '', source: 'agent', characterId: row.path }
      }
    } catch { /* 降级 */ }
    s.oocResults[row.path] = note || localOoc(row)
    s.composeNote = compose && compose.degraded ? String(compose.message || '') : ''
    s.oocBusy = false
    refreshAnnotations()
    await saveState({ ooc: s.oocResults })
    render()
  }

  function plotHtml() {
    if (!s.runtimes) loadRuntimes()
    const result = s.plotResult
    const cardHtml = annotationsHtml('plot', '')
    return '<div class="plot"><div class="rail-note">剧情优化交给 agent runtime：读本章/世界书/习惯，产出提案；'
      + (s.perm === 'discuss' ? '仅讨论，不产出提案。' : s.perm === 'propose' ? '提案可复制，不落正文。' : '需你确认后才可申请合入。')
      + '</div><div class="perm"><div class="perm-head">会话权限</div>'
      + [['discuss', '仅讨论'], ['propose', '仅提案（可复制）'], ['merge', '允许申请合入']].map(([id, label]) =>
        '<label class="perm-row"><input type="radio" name="an-perm" data-action="an-perm" data-perm="' + id + '"' + (s.perm === id ? ' checked' : '') + '>' + label + '</label>').join('')
      + '</div>'
      + (s.plotBusy ? '<div class="rail-note">正在生成提案…</div>' : '')
      + cardHtml
      + (result && s.perm !== 'discuss' ? '<textarea class="an-proposal" readonly>' + esc(result.proposal || '') + '</textarea><button class="btn-ghost btn-mini" data-action="an-copy" data-fingerprint="' + esc(result.id || '') + '">复制提案</button>' : '')
      + (result && s.perm === 'merge' ? '<textarea class="an-merge" data-an-merge placeholder="确认要合入的正文全文…">' + esc(result.mergeText || '') + '</textarea><button class="btn-ghost btn-mini" data-action="an-merge">申请合入</button>' : '')
      + '<button class="btn-ghost btn-mini" data-action="an-plot-run"' + (s.plotBusy ? ' disabled' : '') + '>' + (s.plotBusy ? '生成中…' : '生成优化提案') + '</button></div>'
  }

  async function runPlot() {
    if (!s.config) await loadConfig()
    if (s.plotBusy) return
    s.plotBusy = true
    s.plotResult = null
    render()
    let result = null
    let compose = null
    if (s.perm !== 'discuss') {
      try {
        const prompt = '你是小说编辑。依据本章正文给出可执行的剧情优化提案，分三点，每点一句话。\n'
          + String(chapterText() || '').slice(0, 3000)
          + '\n输出 JSON：{"title":"提案标题","proposal":"三点提案","diff":"-原文片段\\n+建议片段"}。只输出 JSON。'
        const answer = await askAgent(prompt, '剧情优化提案', 1600)
        compose = answer.compose
        const parsed = parseJson(answer.text)
        if (parsed?.proposal) {
          // OS-269：提案只留 kind:'proposal'＋diff，不再存整章正文（缺陷④）。
          result = { kind: 'proposal', title: parsed.title || '剧情优化提案', proposal: parsed.proposal, diff: String(parsed.diff || ''), source: 'agent' }
        }
      } catch { /* 降级 */ }
    } else {
      result = { kind: 'proposal', title: '仅讨论模式', proposal: '本会话仅讨论：不产出提案，也不提供复制文本。', diff: '', source: 'local' }
    }
    s.plotResult = result || localPlot()
    s.composeNote = compose && compose.degraded ? String(compose.message || '') : ''
    s.plotBusy = false
    refreshAnnotations()
    await saveState({ plot: s.plotResult })
    render()
  }

  async function mergePlot(target) {
    const box = target?.closest?.('.plot')?.querySelector('[data-an-merge]')
    if (!box || !state.current?.path) return
    const next = box.value
    const file = state.chapterFile
    if (!file) return
    try {
      await api('/api/chapter', { method: 'PUT', body: JSON.stringify({ root: state.current.path, file, text: next }) })
      s.plotResult = { kind: 'proposal', title: '已合入', detail: '提案已按你的确认写入 ' + file, source: 'agent', proposal: '', diff: '' }
    } catch (error) {
      s.plotResult = { kind: 'proposal', title: '合入失败', detail: String(error?.message || error), source: 'local', proposal: '', diff: '' }
    }
    render()
  }

  function editorHtml() {
    return '<div class="editor-pane"><div class="rail-note">细节点评：模拟真人编辑，逐段给意见。</div>'
      + (s.editorBusy ? '<div class="rail-note">点评中…</div>' : '')
      + annotationsHtml('editor', (s.editorNotes || []).map(noteHtml).join(''))
      + '<button class="btn-ghost btn-mini" data-action="an-editor-run"' + (s.editorBusy ? ' disabled' : '') + '>'
      + (s.editorBusy ? '点评中…' : '运行编辑点评') + '</button></div>'
  }

  async function runEditor() {
    if (!s.config) await loadConfig()
    if (s.editorBusy) return
    s.editorBusy = true
    s.editorNotes = []
    render()
    let notes = []
    try {
      const prompt = '你是资深小说编辑。只给最多 2 条最要紧的编辑意见；每条不超过 30 字，一句话，具体可执行；禁止复述原文、禁止泛泛而谈、禁止文学化比喻。\n'
        + String(chapterText() || '').slice(0, 3000)
        + '\n输出 JSON 数组：[{"title":"不超过10字的标题","detail":"不超过30字的问题","suggestion":"不超过30字的改法"}]。只输出 JSON。'
      const answer = await askAgent(prompt, '编辑点评', 1600)
      s.composeNote = answer.compose && answer.compose.degraded ? String(answer.compose.message || '') : ''
      const parsed = parseJson(answer.text)
      if (Array.isArray(parsed) && parsed.length) {
        notes = parsed.slice(0, 4).map((item, i) => ({
          id: 'editor:agent:' + hashOf(String(item.title || '') + i).slice(0, 8), module: 'editor', severity: 'medium',
          title: String(item.title || '编辑意见'), detail: String(item.detail || ''),
          suggestion: String(item.suggestion || ''), actions: ['locate', 'dismiss', 'discuss'], source: 'agent'
        }))
      }
    } catch { /* 降级 */ }
    s.editorNotes = notes.length ? notes : localEditor()
    s.editorBusy = false
    // OS-269：annotation 统一——四 tab 共用同一张卡，指纹用同一套算法现算。
    refreshAnnotations()
    await saveState({ editor: s.editorNotes })
    render()
  }

  function composeNoteHtml() {
    return s.composeNote ? `<div class="an-degraded">${esc(s.composeNote)}</div>` : ''
  }

  function html() {
    syncChapterKey()
    if (!s.stateLoaded) loadState()
    const stale = s.stale ? '<div class="an-stale">结果基于旧稿：正文已改，建议重跑当前模块。</div>' : ''
    const body = s.tab === 'style' ? styleHtml() : (s.tab === 'ooc' ? oocHtml() : (s.tab === 'plot' ? plotHtml() : editorHtml()))
    return '<div class="an-hub">' + tabsHtml() + composeNoteHtml() + stale + '<div class="an-body">' + body + '</div></div>'
  }

  function handle(action, target) {
    if (action === 'an-tab') { s.tab = target?.dataset?.tab || 'style'; if (s.tab === 'ooc') loadCast(); if (s.tab === 'plot') loadRuntimes(); return render() }
    if (action === 'an-ooc-pick') { s.pick = target?.dataset?.path || ''; s.oocResults = s.oocResults || {}; return render() }
    if (action === 'an-ooc-run') return runOoc()
    if (action === 'an-perm') { s.perm = target?.dataset?.perm || 'propose'; return render() }
    if (action === 'an-plot-run') return runPlot()
    if (action === 'an-dismiss') return dismiss(target?.dataset?.fingerprint || '')
    if (action === 'an-discuss') {
      // 讨论：把这条 annotation 当上下文交给 Agent 栏（不新开会话，走现有 pendingContext 惯例）。
      const item = (s.annotations || []).find((entry) => entry.id === target?.dataset?.fingerprint)
      if (!item) return undefined
      state.agent.pendingContext = {
        quote: String(item.anchor?.quote || ''),
        context: Number.isInteger(item.anchor?.para) ? (paras()[item.anchor.para] || '') : '',
        label: `${MODULE_LABEL[item.module] || item.module}：${item.title || ''}`
      }
      state.analyze.open = false
      render()
      return undefined
    }
    if (action === 'an-copy') {
      const box = target?.closest?.('.plot')?.querySelector('.an-proposal')
      if (box && navigator.clipboard) navigator.clipboard.writeText(box.value)
      return undefined
    }
    if (action === 'an-merge') return mergePlot(target)
    if (action === 'an-editor-run') return runEditor()
    return undefined
  }

  /** 供 app.js 薄封装：正文批注条要读的可见 annotation（按指纹过滤 dismissed）。 */
  function annotations() {
    return (s.annotations || []).filter((item) => !s.dismissed?.[item.id])
  }

  function isDismissed(fingerprint) {
    return Boolean(s.dismissed?.[fingerprint])
  }

  /**
   * 正文 gutter 标注（OS-33 本体迁入，OS-269）：优先统一 annotations，旧 result.issues 兜底。
   * 段号来自 `anchor.para`；`anchor.para` 对不上时用 quote 在正文里二次确认，找不到就不画。
   * 返回挂上的段号数组（app.js 只接线，不持有逻辑）。
   */
  function paintAnnotations({ doc = globalThis.document, legacyIssues = () => [] } = {}) {
    if (!doc?.querySelectorAll) return []
    for (const line of doc.querySelectorAll('.doc-line')) {
      line.classList.remove('has-issue', 'sev-high', 'sev-medium', 'sev-low')
      delete line.dataset.issueSeverity
      line.querySelector('.doc-gutter')?.remove()
    }
    const unified = annotations()
    const legacy = unified.length
      ? []
      : (legacyIssues() || []).map((issue) => ({
        id: issue.id,
        severity: ['high', 'medium', 'low', 'info'].includes(issue?.severity) ? issue.severity : 'info',
        paras: Array.isArray(issue.paragraphs) && issue.paragraphs.length ? issue.paragraphs : [issue.paragraph]
      })).filter((item) => !s.dismissed?.[item.id])
    const items = unified.length ? unified : legacy
    if (!items.length) return []
    const rank = { high: 3, medium: 2, low: 1 }
    const painted = []
    const mark = (index, severity) => {
      const line = doc.querySelector(`.doc-line[data-line="${index}"]`)
      // 空块（--- 分隔线等）没有可批注正文，不挂竖条
      if (!line || !line.querySelector('.doc-block')?.textContent.trim()) return
      if ((rank[line.dataset.issueSeverity] || 0) >= (rank[severity] || 0)) return
      line.dataset.issueSeverity = severity
      line.classList.remove('sev-high', 'sev-medium', 'sev-low')
      line.classList.add('has-issue', 'sev-' + severity)
      line.querySelector('.doc-gutter')?.remove()
      line.insertAdjacentHTML('afterbegin', `<button class="doc-gutter has-issue sev-${severity}" data-action="gutter-jump" data-block-index="${index}" title="第 ${index + 1} 段的批注" aria-label="第 ${index + 1} 段的批注"></button>`)
      painted.push(index)
    }
    const body = String(chapterText() || '')
    const lines = body.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean)
    for (const item of items) {
      const paras = item.paras ?? (Number.isInteger(item.anchor?.para) ? [item.anchor.para] : [])
      for (const n of paras) if (Number.isInteger(n) && n >= 0) mark(n, item.severity)
      if (!paras.length && item.anchor?.quote) {
        const index = lines.findIndex((line) => line.includes(item.anchor.quote))
        if (index >= 0) mark(index, item.severity)
      }
    }
    return painted
  }

  return { html, handle, annotations, isDismissed, dismiss, paintAnnotations, setStyleResult, resetChapterState }
}
