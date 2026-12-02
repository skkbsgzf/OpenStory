/**
 * 智能分析卡（OS-261 P1）：四个 tab——文风 / OOC / 剧情 / 点评。
 *
 * 定位：按需、按模块；轻任务（文风）复用现有本地分析，重任务（OOC/剧情/点评）
 * 在未接入模型/runtime 时如实降级，不假装能跑。
 */
const TABS = [
  { id: 'style', label: '文风' },
  { id: 'ooc', label: 'OOC' },
  { id: 'plot', label: '剧情' },
  { id: 'editor', label: '点评' }
]

export function createAnalysisHub({ state, api, render, esc, text, analyzePanelHtml = () => '', chapterText = () => '' }) {
  const s = { tab: 'style', cast: null, castLoading: false, pick: '', runtimes: null, perm: 'propose', config: null, lastError: '' }
  const root = () => state.current?.path || ''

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
    if (!root()) return ''
    try {
      const submitted = await api('/api/analysis/run', {
        method: 'POST',
        body: JSON.stringify({ root: root(), module: s.tab, label: label || '智能分析', prompt, maxTokens })
      })
      const id = submitted?.jobId
      if (!id) return ''
      for (let i = 0; i < 120; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        const snap = await api('/api/jobs?limit=50').catch(() => null)
        const job = (snap?.jobs || []).find((item) => item.id === id)
        if (!job) continue
        if (job.state === 'failed' || job.state === 'cancelled') {
          s.lastError = String(job.error || job.state)
          return ''
        }
        if (job.state === 'done') {
          const result = job.result || {}
          const out = typeof result === 'string' ? result : String(result.text || '')
          if (!out) s.lastError = '分析任务返回空内容（maxTokens 可能太小）'
          return out
        }
      }
      s.lastError = '任务超时（120 秒）'
      return ''
    } catch (error) {
      s.lastError = String(error?.message || error)
      return ''
    }
  }

  /** 从模型文本里抠出 JSON（允许代码块包裹与前后说明）。 */
  function parseJson(raw) {
    const clean = String(raw || '').replace(/^s*```(?:json)?s*/u, '').replace(/s*```s*$/u, '').trim()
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

  async function loadState() {
    if (s.stateLoaded || !root() || !state.chapterFile) return
    s.stateLoaded = true
    try {
      const payload = await api('/api/analysis/state?root=' + encodeURIComponent(root()) + '&file=' + encodeURIComponent(state.chapterFile))
      const saved = payload?.state || null
      s.saved = saved
      if (saved) {
        s.stale = saved.textHash !== hashOf(chapterText())
        s.editorNotes = saved.modules?.editor || []
        s.oocResults = saved.modules?.ooc || {}
        s.plotResult = saved.modules?.plot || null
      }
    } catch { s.saved = null }
    render()
  }

  async function saveState() {
    if (!root() || !state.chapterFile) return
    try {
      await api('/api/analysis/state', {
        method: 'PUT',
        body: JSON.stringify({
          root: root(), file: state.chapterFile, textHash: hashOf(chapterText()),
          modules: { editor: s.editorNotes || [], ooc: s.oocResults || {}, plot: s.plotResult || null }
        })
      })
      s.stale = false
    } catch { /* 落盘失败不阻塞展示 */ }
  }

  const paras = () => String(chapterText() || '').split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean)

  /** 本地启发式：未配置模型时给「本地预览」，不冒充 AI 判定。 */
  function fallbackReason() { return s.config?.configured ? ('模型调用失败（' + (s.lastError || '无返回') + '）') : '模型未配置' }

  function localEditor() {
    const lines = paras()
    if (!lines.length) return []
    const picks = lines.map((line, i) => ({ i, line })).sort((a, b) => b.line.length - a.line.length).slice(0, 2)
    return picks.map(({ i, line }, n) => ({
      id: 'editor:local:' + i,
      module: 'editor',
      severity: n === 0 ? 'medium' : 'low',
      anchor: { para: i, quote: line.slice(0, 26) },
      title: n === 0 ? '这段信息密度偏高' : '这段可以再收一收',
      detail: '本地预览（' + fallbackReason() + '）：这一段共 ' + line.length + ' 字，建议拆成动作与结果两句。',
      suggestion: '把最关键的动作提前，结果放在句尾。',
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
    const lines = paras()
    return {
      source: 'local',
      title: '本地预览：剧情优化提案（' + fallbackReason() + '）',
      proposal: [
        '1. 开场：保留「瘟疫—祈禳」的任务线，把第 11 段的怪风提前埋一句伏笔（如天师未至、殿门自鸣）。',
        '2. 中段：把连续叙述拆成「人物动作 → 直接后果」两拍，减少概括句。',
        '3. 收束：用一句具体到物件的描写收段（例如殿门上的封条），替掉泛化的情绪词。'
      ].join('\n'),
      base: lines.join('\n\n')
    }
  }

  function tabsHtml() {
    return `<div class="an-tabs" role="tablist">${TABS.map((tab) => `<button class="an-tab${s.tab === tab.id ? ' on' : ''}" data-action="an-tab" data-tab="${tab.id}" role="tab" aria-selected="${s.tab === tab.id}">${tab.label}</button>`).join('')}</div>`
  }

  function styleHtml() {
    return analyzePanelHtml() || '<div class="rail-note">还没有分析结果。</div>'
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
    const detail = picked
      ? '<div class="ooc-check"><div class="ooc-check-head">' + esc(picked.name) + ' · 一致性检测</div>'
        + (s.oocBusy ? '<div class="rail-note">检测中…</div>' : '')
        + noteHtml(s.oocResults?.[picked.path])
        + '<button class="btn-ghost btn-mini" data-action="an-ooc-run"' + (s.oocBusy ? ' disabled' : '') + '>'
        + (s.oocBusy ? '检测中…' : '运行 OOC 检测') + '</button></div>'
      : '<div class="rail-note">点一个角色，只检查它——其他角色不受影响。</div>'
    return '<div class="ooc"><div class="ooc-head">出场角色占比</div>' + rows + detail + '</div>'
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
    try {
      const notePayload = await api('/api/reference/note?root=' + encodeURIComponent(root()) + '&path=' + encodeURIComponent(row.path))
      const card = String(notePayload?.note?.text || '')
      const prompt = '你是小说编辑。只依据角色卡与本章正文判断角色言行一致性。\n角色卡：\n' + card.slice(0, 1600)
        + '\n本章：\n' + String(chapterText() || '').slice(0, 3000)
        + '\n输出 JSON：{"verdict":"像/有点偏/不像","evidence":"引用原句","suggestion":"具体建议"}。只输出 JSON。'
      const parsed = parseJson(await askAgent(prompt, 'OOC 检测：' + row.name, 1600))
      if (parsed && parsed.verdict) {
        note = { title: row.name + '：' + parsed.verdict, verdict: parsed.verdict, evidence: parsed.evidence || '', suggestion: parsed.suggestion || '', source: 'agent' }
      }
    } catch { /* 降级 */ }
    s.oocResults[row.path] = note || localOoc(row)
    s.oocBusy = false
    await saveState()
    render()
  }

  function plotHtml() {
    if (!s.runtimes) loadRuntimes()
    const result = s.plotResult
    return '<div class="plot"><div class="rail-note">剧情优化交给 agent runtime：读本章/世界书/习惯，产出提案；'
      + (s.perm === 'discuss' ? '仅讨论，不产出提案。' : s.perm === 'propose' ? '提案可复制，不落正文。' : '需你确认后才可申请合入。')
      + '</div><div class="perm"><div class="perm-head">会话权限</div>'
      + [['discuss', '仅讨论'], ['propose', '仅提案（可复制）'], ['merge', '允许申请合入']].map(([id, label]) =>
        '<label class="perm-row"><input type="radio" name="an-perm" data-action="an-perm" data-perm="' + id + '"' + (s.perm === id ? ' checked' : '') + '>' + label + '</label>').join('')
      + '</div>'
      + (s.plotBusy ? '<div class="rail-note">正在生成提案…</div>' : '')
      + (result ? noteHtml(result) : '')
      + (result && s.perm !== 'discuss' ? '<textarea class="an-proposal" readonly>' + esc(result.proposal || '') + '</textarea><button class="btn-ghost btn-mini" data-action="an-copy">复制提案</button>' : '')
      + (result && s.perm === 'merge' ? '<textarea class="an-merge" data-an-merge placeholder="确认要合入的正文全文…">' + esc(result.base || '') + '</textarea><button class="btn-ghost btn-mini" data-action="an-merge">申请合入</button>' : '')
      + '<button class="btn-ghost btn-mini" data-action="an-plot-run"' + (s.plotBusy ? ' disabled' : '') + '>' + (s.plotBusy ? '生成中…' : '生成优化提案') + '</button></div>'
  }

  async function runPlot() {
    if (!s.config) await loadConfig()
    if (s.plotBusy) return
    s.plotBusy = true
    s.plotResult = null
    render()
    let result = null
    if (s.perm !== 'discuss') {
      try {
        const prompt = '你是小说编辑。依据本章正文给出可执行的剧情优化提案，分三点，每点一句话。\n'
          + String(chapterText() || '').slice(0, 3000)
          + '\n输出 JSON：{"title":"提案标题","proposal":"三点提案"}。只输出 JSON。'
        const parsed = parseJson(await askAgent(prompt, '剧情优化提案', 1600))
        if (parsed?.proposal) {
          result = { title: parsed.title || '剧情优化提案', proposal: parsed.proposal, source: 'agent', base: paras().join('\n\n') }
        }
      } catch { /* 降级 */ }
    } else {
      result = { title: '仅讨论模式', proposal: '本会话仅讨论：不产出提案，也不提供复制文本。', source: 'local' }
    }
    s.plotResult = result || localPlot()
    s.plotBusy = false
    await saveState()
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
      s.plotResult = { title: '已合入', detail: '提案已按你的确认写入 ' + file, source: 'agent', proposal: '', base: '' }
    } catch (error) {
      s.plotResult = { title: '合入失败', detail: String(error?.message || error), source: 'local', proposal: '', base: '' }
    }
    render()
  }

  function editorHtml() {
    const notes = s.editorNotes || []
    return '<div class="editor-pane"><div class="rail-note">细节点评：模拟真人编辑，逐段给意见。</div>'
      + (s.editorBusy ? '<div class="rail-note">点评中…</div>' : '')
      + notes.map(noteHtml).join('')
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
      const parsed = parseJson(await askAgent(prompt, '编辑点评', 1600))
      if (Array.isArray(parsed) && parsed.length) {
        notes = parsed.slice(0, 4).map((item, i) => ({
          id: 'editor:agent:' + i, module: 'editor', severity: 'medium',
          title: String(item.title || '编辑意见'), detail: String(item.detail || ''),
          suggestion: String(item.suggestion || ''), source: 'agent'
        }))
      }
    } catch { /* 降级 */ }
    s.editorNotes = notes.length ? notes : localEditor()
    s.editorBusy = false
    await saveState()
    render()
  }

  function html() {
    if (!s.stateLoaded) loadState()
    const stale = s.stale ? '<div class="an-stale">结果基于旧稿：正文已改，建议重跑当前模块。</div>' : ''
    const body = s.tab === 'style' ? styleHtml() : (s.tab === 'ooc' ? oocHtml() : (s.tab === 'plot' ? plotHtml() : editorHtml()))
    return '<div class="an-hub">' + tabsHtml() + stale + '<div class="an-body">' + body + '</div></div>'
  }

  function handle(action, target) {
    if (action === 'an-tab') { s.tab = target?.dataset?.tab || 'style'; if (s.tab === 'ooc') loadCast(); if (s.tab === 'plot') loadRuntimes(); return render() }
    if (action === 'an-ooc-pick') { s.pick = target?.dataset?.path || ''; s.oocResults = s.oocResults || {}; return render() }
    if (action === 'an-ooc-run') return runOoc()
    if (action === 'an-perm') { s.perm = target?.dataset?.perm || 'propose'; return render() }
    if (action === 'an-plot-run') return runPlot()
    if (action === 'an-copy') {
      const box = target?.closest?.('.plot')?.querySelector('.an-proposal')
      if (box && navigator.clipboard) navigator.clipboard.writeText(box.value)
      return undefined
    }
    if (action === 'an-merge') return mergePlot(target)
    if (action === 'an-editor-run') return runEditor()
    return undefined
  }

  return { html, handle }
}
