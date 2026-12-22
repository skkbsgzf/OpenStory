/**
 * 创作流水线面板（ADR 0004 / OS-297 / OS-301）。
 *
 * 作者只填三样：故事想法、人物名、梗。其余由 agent 按**工作流定义**在受控 loop 里自产。
 * 定义是数据：内置一条（v4 十段），库内/指定目录还能放自定义的（任意能力组合），
 * 所以这里的阶段表与下拉都跟着定义走，不再写死阶段表——写死就等于把「任意组合」又焊死了。
 * OS-320b：面板只计产出与遵循度——阶段行显示「已产出／未产出（原因）／遵循度复核 N 条提示」，
 * 不看字数、不设阈值，degraded 与 form/craft 门面分一律不显示。
 * OS-301：定义能在面板里直接改（JSON），不用手放文件；内置不可覆盖，只能拷一份改。
 */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// OS-308：十三段（v4 结构＋内容闸＋主编单 S4.8；可读性五条式审美闸不再在默认链里）。这里只是没有定义可读时的兜底与标签，
// 真源仍是工作流定义；写死段表的唯一理由是「定义读不到时面板也不能空着」。
const STAGE_LABEL = {
  'S0.5': '选题（讲哪一件事）',
  S0: '读者体验',
  S1: '一件具体的事',
  S2: '研究',
  S3: '人物',
  'S3.5': '视角与信息差',
  S4: '拍表',
  'S4.5': '首现校验（闸）',
  'S4.6': '插叙配对（闸）',
  'S4.8': '主编单（审美·详略·镜头·上下文）',
  S5: '成稿（写手 Agent）',
  'S5.4': '计划兑现（闸）',
  'S5.5': '可读性闸（自定义可选）',
  'S5.6': '爽点兑现（闸）',
  S6: '归档'
}
const FALLBACK_STAGE_IDS = ['S0', 'S0.5', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S4.8', 'S5', 'S5.4', 'S5.6', 'S6']

/** 编辑器展开状态：重渲染（每次轮询）不许把作者正在改的 JSON 面板关掉。 */
let editorOpen = false
/** 未保存的草稿：重渲染时靠它把文本框写回，否则作者一按保存（哪怕失败）改动就没了。 */
let draftJson = ''
/** 编辑器的两行回显也要活过重渲染：数据取回来还会有一次异步 render，直接写 DOM 会被冲掉。 */
let editorStatus = ''
let editorError = ''

export function workflowHtml({ root = '', record = null, definitions = [], storage = null, busy = false, error = '' } = {}) {
  const stages = record && Array.isArray(record.stages) ? record.stages : []
  const currentId = (record && record.definitionId) || (definitions[0] && definitions[0].id) || ''
  const current = definitions.find((row) => row.id === currentId) || null
  const stageIds = current && Array.isArray(current.stageIds) && current.stageIds.length
    ? current.stageIds
    : (stages.length ? stages.map((s) => s.id) : FALLBACK_STAGE_IDS)
  const row = (id) => {
    const stage = stages.find((s) => s.id === id)
    if (!stage) {
      return '<li class="wf-stage"><span class="wf-id">' + esc(id) + '</span><span class="wf-label">' + esc(STAGE_LABEL[id] || id) + '</span><span class="wf-score">未产出</span></li>'
    }
    // OS-320b：阶段只有 passed/failed。闸段另有 review（遵循度复核），记 notes 不打分。
    const passed = stage.status === 'passed'
    const cls = passed ? 'wf-stage wf-passed' : 'wf-stage wf-failed'
    const reason = Array.isArray(stage.notes) && stage.notes.length ? String(stage.notes[0]).slice(0, 40) : ''
    const review = stage.review && typeof stage.review === 'object' ? stage.review : null
    const reviewNotes = review && Array.isArray(review.notes) ? review.notes : []
    const detail = (passed ? '已产出' : '未产出' + (reason ? '：' + reason : '：原因未记'))
      + (review ? ' · 遵循度复核：' + reviewNotes.length + ' 条提示' + (reviewNotes.length ? '（' + String(reviewNotes[0]).slice(0, 40) + '）' : '') : '')
    return '<li class="' + cls + '"><span class="wf-id">' + esc(id) + '</span><span class="wf-label">' + esc(stage.label || STAGE_LABEL[id] || id) + '</span><span class="wf-score">' + esc(detail) + '</span></li>'
  }
  const status = record ? record.status : 'idle'
  const optionOf = (row, selectedId) => '<option value="' + esc(row.id) + '"' + (row.id === selectedId ? ' selected' : '') + '>'
    + esc(row.name || row.id) + (row.builtin ? '（内置）' : '（' + (row.source === 'library' ? '库内' : '指定目录') + '）')
    + (row.error ? ' ⚠ ' + esc(row.error.slice(0, 40)) : '') + '</option>'
  const options = definitions.length
    ? definitions.map((row) => optionOf(row, currentId)).join('')
    : '<option value="">（读不到定义）</option>'
  // 编辑器默认载入当前跑的那条；内置只读，改它必须先「拷一份」。
  const editing = definitions.find((row) => row.id === currentId) || null
  const editOptions = definitions.length
    ? definitions.map((row) => optionOf(row, currentId)).join('')
    : '<option value="">（读不到定义）</option>'
  const editor = '<details class="wf-editor"' + (editorOpen ? ' open' : '') + ' data-wf-editor="1">'
    + '<summary>编辑工作流定义（JSON）</summary>'
    + '<div class="wf-actions">'
    + '<select id="wf-edit-source"' + (busy || !definitions.length ? ' disabled' : '') + '>' + editOptions + '</select>'
    + '<button class="btn-ghost" data-wf="load"' + (busy || !definitions.length ? ' disabled' : '') + '>载入</button>'
    + '<button class="btn-ghost" data-wf="template"' + (busy || !definitions.length ? ' disabled' : '') + '>拷一份内置当模板</button>'
    + '</div>'
    + '<textarea id="wf-json" rows="16" spellcheck="false" placeholder="点「载入」把当前定义取出来改；改完点「保存定义」。">' + esc(draftJson) + '</textarea>'
    + '<div class="wf-actions">'
    + '<button class="btn-primary" data-wf="save"' + (busy ? ' disabled' : '') + '>保存定义</button>'
    + '<span class="wf-status" id="wf-json-status">' + esc(editorStatus || (editing && editing.builtin ? '当前是内置定义：保存会失败，请先拷一份' : '')) + '</span>'
    + '</div>'
    + '<div class="wf-error" id="wf-json-error">' + esc(editorError) + '</div>'
    + '<p class="wf-hint">保存前先校验形状：坏定义不落盘，错误逐条回在这里。内置定义不可覆盖（换了 id 另存），覆盖库内定义会先留 .history 备份。</p>'
    + '</details>'
  // OS-326：作者参数面板——人称起点定死；四个可理解的指数（0–100）在运行时换算成内部温度。
  const rawParams = record && record.input && record.input.params && typeof record.input.params === 'object' ? record.input.params : {}
  const PERSON_OPTIONS = [['first', '第一人称'], ['third-limited', '第三人称限知'], ['third-omniscient', '第三人称全知']]
  const person = PERSON_OPTIONS.some(([value]) => value === rawParams.person) ? rawParams.person : 'first'
  const idx = (key) => (Number.isFinite(Number(rawParams[key])) ? Math.max(0, Math.min(100, Math.round(Number(rawParams[key])))) : 50)
  const indexRow = (key, label, hint) => '<label class="wf-field wf-index"><span class="wf-index-head"><span>' + esc(label) + '</span><output class="wf-index-val" id="wf-' + key + '-val">' + idx(key) + '</output></span>'
    + '<input id="wf-' + key + '" data-wf-index="1" type="range" min="0" max="100" step="5" value="' + idx(key) + '"' + (busy ? ' disabled' : '') + '>'
    + '<small>' + esc(hint) + '</small></label>'
  const paramsPanel = '<div class="wf-params">'
    + '<h4>参数面板（人称起点定死＋四个指数＋分段尺度）</h4>'
    + '<label class="wf-field"><span>人称（起点定死，全篇不换）</span><select id="wf-person"' + (busy ? ' disabled' : '') + '>'
    + PERSON_OPTIONS.map(([value, label]) => '<option value="' + value + '"' + (value === person ? ' selected' : '') + '>' + label + '</option>').join('')
    + '</select></label>'
    + indexRow('seriousness', '严肃指数', '低＝口语化、带吐槽；高＝庄重正式（论文、公告感）')
    + indexRow('divergence', '发散指数', '低＝严谨、细节闭环；高＝天马行空、出乎意料')
    + indexRow('restraint', '克制指数', '低＝直给、浓烈；高＝白描、留白')
    + indexRow('pace', '推进指数', '低＝慢镜铺陈；高＝快刀推进')
    + indexRow('segment', '分段尺度', '低＝一句一段、更碎更快；高＝鼓励长段长句；默认一段 1–2 句、台词独立成段')
    + '<p class="wf-hint">前四个指数由运行时换算成内部温度（作者只看指数）；写手逐节按这一节的拍子手法再微调温度。人称只由这一项定死；分段尺度只管段落大小与台词分行，不参与温度。</p>'
    + '</div>'
  return [
    '<div class="wf-panel" data-root="' + esc(root) + '">',
    '<div class="wf-form">',
    '<h3>写什么</h3>',
    '<label class="wf-field"><span>工作流</span><select id="wf-definition"' + (busy || !definitions.length ? ' disabled' : '') + '>' + options + '</select></label>',
    '<label class="wf-field"><span>故事想法</span><textarea id="wf-idea" rows="5" placeholder="一句具体的事，不要主题。例：退租那天，租客把屋子擦得比住进来时还干净。">' + esc(record && record.input ? record.input.idea : '') + '</textarea></label>',
    '<label class="wf-field"><span>人物名（逗号分隔）</span><input id="wf-characters" type="text" placeholder="沈青桐，周砚" value="' + esc(record && record.input ? (record.input.characters || []).join('，') : '') + '"></label>',
    '<label class="wf-field"><span>梗（逗号分隔）</span><input id="wf-tropes" type="text" placeholder="撤离式清算，白月光" value="' + esc(record && record.input ? (record.input.tropes || []).join('，') : '') + '"></label>',
    paramsPanel,
    '<div class="wf-actions">',
    '<button class="btn-primary" data-wf="start"' + (busy ? ' disabled' : '') + '>开始创作</button>',
    '<button class="btn-ghost" data-wf="cancel"' + (busy ? '' : ' disabled') + '>停止</button>',
    '<span class="wf-status">' + esc(status) + '</span>',
    '</div>',
    error ? '<div class="wf-error">' + esc(error) + '</div>' : '',
    '<p class="wf-hint">流程只计产出与遵循度：不看字数、不设阈值。</p>',
    storage && storage.base
      ? '<p class="wf-hint">定义落点：' + esc(storage.base) + '（' + esc(storage.source === 'env' ? '由 OPENSTORY_WORKFLOW_DIR 指定' : '默认库内') + '）</p>'
      : '',
    '</div>',
    '<div class="wf-progress"><h3>进度</h3><ol class="wf-stages">' + stageIds.map(row).join('') + '</ol>',
    record && record.summary ? '<p class="wf-summary">已交付 ' + record.summary.passed + '/' + record.summary.total + (Array.isArray(record.summary.failedStages) && record.summary.failedStages.length ? ' · 未产出：' + esc(record.summary.failedStages.join('、')) : '') + '</p>' : '',
    record && Array.isArray(record.events) ? '<ul class="wf-events">' + record.events.slice(-8).map((e) => '<li>' + esc(e.kind) + ' · ' + esc(e.detail) + '</li>').join('') + '</ul>' : '',
    '</div>',
    editor,
    '</div>'
  ].join('')
}

let bound = false

/** 编辑器里的小回显：不重渲染（重渲染会把作者正在改的 JSON 冲掉）。 */
function say(id, text, isError = false) {
  const el = typeof document === 'undefined' ? null : document.getElementById(id)
  if (!el) return
  el.textContent = String(text ?? '')
  el.className = id === 'wf-json-error' ? 'wf-error' : (isError ? 'wf-error' : 'wf-status')
  if (id === 'wf-json-error') editorError = String(text ?? '')
  else editorStatus = String(text ?? '')
}

/** 事件委托只挂一次；轮询只在 running 时开。 */
export function bindWorkflow({ getRoot, request, read } = {}) {
  if (bound || typeof document === 'undefined') return
  bound = true
  const json = () => document.getElementById('wf-json')
  const picked = () => String((document.getElementById('wf-edit-source') || {}).value || '').trim()

  document.addEventListener('toggle', (event) => {
    if (event.target && event.target.matches('[data-wf-editor]')) editorOpen = event.target.open === true
  }, true)

  document.addEventListener('click', async (event) => {
    const startBtn = event.target.closest('[data-wf="start"]')
    const cancelBtn = event.target.closest('[data-wf="cancel"]')
    const loadBtn = event.target.closest('[data-wf="load"]')
    const templateBtn = event.target.closest('[data-wf="template"]')
    const saveBtn = event.target.closest('[data-wf="save"]')
    if (!startBtn && !cancelBtn && !loadBtn && !templateBtn && !saveBtn) return
    const root = getRoot ? getRoot() : ''
    if (!root) return

    if (loadBtn || templateBtn) {
      editorOpen = true
      const id = picked()
      if (!id || typeof read !== 'function') return say('wf-json-status', '读不了定义（缺 id 或读通道未接）', true)
      try {
        const payload = await read('/api/workflow/definition?root=' + encodeURIComponent(root) + '&id=' + encodeURIComponent(id))
        const definition = payload?.definition ?? null
        if (!definition) return say('wf-json-status', '这个 id 没有定义', true)
        if (templateBtn) {
          // 拷一份：换 id 是唯一合法的「改内置」路径（内置定义随代码走，覆盖它＝静默改掉所有人的默认）。
          definition.id = (id + '-copy').slice(0, 40)
          definition.name = String(definition.name || id) + '（副本）'
        }
        draftJson = JSON.stringify(definition, null, 2)
        if (json()) json().value = draftJson
        say('wf-json-status', templateBtn ? '已拷一份：id 改成 ' + definition.id + '，改完点保存' : '已载入 ' + id + '（' + (payload.source === 'builtin' ? '内置，只读' : '库内') + '）')
        say('wf-json-error', '')
      } catch (error) {
        say('wf-json-status', String(error?.message || error), true)
      }
      return
    }

    const idea = (document.getElementById('wf-idea') || {}).value || ''
    const characters = String((document.getElementById('wf-characters') || {}).value || '').split(/[，,]/).map((s) => s.trim()).filter(Boolean)
    const tropes = String((document.getElementById('wf-tropes') || {}).value || '').split(/[，,]/).map((s) => s.trim()).filter(Boolean)
    // OS-326：参数面板随起跑提交——人称起点定死；四个指数 0–100（缺省 50）。
    const paramIndex = (key) => {
      const n = Number((document.getElementById('wf-' + key) || {}).value)
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 50
    }
    const params = {
      person: String((document.getElementById('wf-person') || {}).value || 'first'),
      seriousness: paramIndex('seriousness'),
      divergence: paramIndex('divergence'),
      restraint: paramIndex('restraint'),
      pace: paramIndex('pace'),
      segment: paramIndex('segment')
    }
    if (startBtn) {
      if (!idea.trim()) return
      // workflowId 跟着下拉走：作者在库内/指定目录放了自己的定义，就该能直接跑它。
      const workflowId = String((document.getElementById('wf-definition') || {}).value || '').trim()
      try {
        await request('/api/workflow/start', { method: 'POST', body: { root, bookId: root.split(/[\\/]/).pop(), idea, characters, tropes, params, workflowId } })
      } catch { /* 错误已由 request 落到面板顶部那行 wf-error，这里不再重复 */ }
      return
    }
    if (cancelBtn) {
      try {
        await request('/api/workflow/cancel', { method: 'POST', body: { root, bookId: root.split(/[\\/]/).pop() } })
      } catch { /* 同上 */ }
      return
    }

    // 保存：先本地解析，parse 失败不必打端点（错误就在作者眼前）。
    editorOpen = true
    const raw = String((json() || {}).value || '').trim()
    if (!raw) return say('wf-json-status', '还没有内容可存：先点「载入」', true)
    let definition = null
    try {
      definition = JSON.parse(raw)
    } catch (error) {
      return say('wf-json-status', 'JSON 语法错：' + String(error?.message || error), true)
    }
    const id = String(definition?.id || picked() || '').trim()
    if (!id) return say('wf-json-status', '定义里要有 id（它同时是文件名）', true)
    say('wf-json-status', '保存中…')
    // 保存成功后宿主会重渲染（定义列表要刷新），所以先把草稿留在模块变量里：
    // 渲染要靠它把文本框原样写回，否则成功失败都会把作者刚改的 JSON 冲掉。
    draftJson = raw
    try {
      await request('/api/workflow/definitions', { method: 'POST', body: { root, id, definition } })
    } catch (error) {
      // 服务端原文回显（「stages[0]：…必须给一个」这种），不翻译成「保存失败」了事。
      say('wf-json-error', String(error?.message || error))
      say('wf-json-status', '没有存进去：' + id)
      return
    }
    try {
      const back = typeof read === 'function'
        ? await read('/api/workflow/definition?root=' + encodeURIComponent(root) + '&id=' + encodeURIComponent(id))
        : null
      if (back?.definition) {
        draftJson = JSON.stringify(back.definition, null, 2)
        if (json()) json().value = draftJson
      }
      say('wf-json-error', '')
      say('wf-json-status', '已保存 ' + id + (back?.source === 'library' ? '（库内）' : ''))
    } catch (error) {
      // 存进去了但读不回来：如实说存进去了，别让作者重复保存。
      say('wf-json-status', '已保存 ' + id + '（回读失败：' + String(error?.message || error) + '）')
    }
  })

  // 打字就更新草稿：面板每轮轮询都会重渲染，靠这个变量把未保存的编辑带过去。
  document.addEventListener('input', (event) => {
    const target = event.target
    if (target && target.id === 'wf-json') draftJson = String(target.value ?? '')
    // OS-326：指数滑块旁边即时回显当前数值（不重渲染整块面板）。
    if (target && target.dataset && target.dataset.wfIndex === '1') {
      const out = document.getElementById(target.id + '-val')
      if (out) out.textContent = String(target.value ?? '')
    }
  }, true)
}
