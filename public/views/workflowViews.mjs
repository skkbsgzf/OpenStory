/**
 * 创作流水线面板（ADR 0004 / OS-297）。
 *
 * 作者只填三样：故事想法、人物名、梗。其余由 agent 按**工作流定义**在受控 loop 里自产。
 * 定义是数据：内置一条（S0–S6），库内/指定目录还能放自定义的（任意能力组合），
 * 所以这里的阶段表与下拉都跟着定义走，不再写死七段——写死就等于把「任意组合」又焊死了。
 * 形式死线只计分（10%），不达标不会中断——面板如实显示 degraded，而不是把流程卡住。
 */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

const STAGE_LABEL = { S0: '读者体验', S1: '一件具体的事', S2: '研究', S3: '人物', S4: '拍表', S5: '成稿', S6: '归档' }
const FALLBACK_STAGE_IDS = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6']

export function workflowHtml({ root = '', record = null, definitions = [], storage = null, busy = false, error = '' } = {}) {
  const stages = record && Array.isArray(record.stages) ? record.stages : []
  const currentId = (record && record.definitionId) || (definitions[0] && definitions[0].id) || ''
  const current = definitions.find((row) => row.id === currentId) || null
  const stageIds = current && Array.isArray(current.stageIds) && current.stageIds.length
    ? current.stageIds
    : (stages.length ? stages.map((s) => s.id) : FALLBACK_STAGE_IDS)
  const row = (id) => {
    const stage = stages.find((s) => s.id === id)
    const score = stage && stage.score ? stage.score : null
    const cls = !stage ? 'wf-stage' : (score && score.degraded ? 'wf-stage wf-degraded' : 'wf-stage wf-passed')
    const detail = !score ? '未跑'
      : (score.scored === false ? '已跑（此段无打分口径）'
        : 'form ' + score.form + ' · craft ' + score.craft + (score.degraded ? ' · 死线未达标（不阻塞）' : ''))
    return '<li class="' + cls + '"><span class="wf-id">' + esc(id) + '</span><span class="wf-label">' + esc((stage && stage.label) || STAGE_LABEL[id] || id) + '</span><span class="wf-score">' + esc(detail) + '</span></li>'
  }
  const status = record ? record.status : 'idle'
  const options = definitions.length
    ? definitions.map((row) => '<option value="' + esc(row.id) + '"' + (row.id === currentId ? ' selected' : '') + '>'
      + esc(row.name || row.id) + (row.builtin ? '（内置）' : '（' + (row.source === 'library' ? '库内' : '指定目录') + '）')
      + (row.error ? ' ⚠ ' + esc(row.error.slice(0, 40)) : '') + '</option>').join('')
    : '<option value="">（读不到定义）</option>'
  return [
    '<div class="wf-panel" data-root="' + esc(root) + '">',
    '<div class="wf-form">',
    '<h3>写什么</h3>',
    '<label class="wf-field"><span>工作流</span><select id="wf-definition"' + (busy || !definitions.length ? ' disabled' : '') + '>' + options + '</select></label>',
    '<label class="wf-field"><span>故事想法</span><textarea id="wf-idea" rows="5" placeholder="一句具体的事，不要主题。例：退租那天，租客把屋子擦得比住进来时还干净。">' + esc(record && record.input ? record.input.idea : '') + '</textarea></label>',
    '<label class="wf-field"><span>人物名（逗号分隔）</span><input id="wf-characters" type="text" placeholder="沈青桐，周砚" value="' + esc(record && record.input ? (record.input.characters || []).join('，') : '') + '"></label>',
    '<label class="wf-field"><span>梗（逗号分隔）</span><input id="wf-tropes" type="text" placeholder="撤离式清算，白月光" value="' + esc(record && record.input ? (record.input.tropes || []).join('，') : '') + '"></label>',
    '<div class="wf-actions">',
    '<button class="btn-primary" data-wf="start"' + (busy ? ' disabled' : '') + '>开始创作</button>',
    '<button class="btn-ghost" data-wf="cancel"' + (busy ? '' : ' disabled') + '>停止</button>',
    '<span class="wf-status">' + esc(status) + '</span>',
    '</div>',
    error ? '<div class="wf-error">' + esc(error) + '</div>' : '',
    '<p class="wf-hint">字数与标点是软指标（占 10%）：不达标会标 degraded 并继续，不会卡住流程。</p>',
    storage && storage.base
      ? '<p class="wf-hint">定义落点：' + esc(storage.base) + '（' + esc(storage.source === 'env' ? '由 OPENSTORY_WORKFLOW_DIR 指定' : '默认库内') + '）</p>'
      : '',
    '</div>',
    '<div class="wf-progress"><h3>进度</h3><ol class="wf-stages">' + stageIds.map(row).join('') + '</ol>',
    record && record.summary ? '<p class="wf-summary">通过 ' + record.summary.passed + '/' + record.summary.total + ' · 总分 ' + record.summary.score + (record.summary.degradedStages.length ? ' · degraded：' + esc(record.summary.degradedStages.join(',')) : '') + '</p>' : '',
    record && Array.isArray(record.events) ? '<ul class="wf-events">' + record.events.slice(-8).map((e) => '<li>' + esc(e.kind) + ' · ' + esc(e.detail) + '</li>').join('') + '</ul>' : '',
    '</div>',
    '</div>'
  ].join('')
}

let bound = false

/** 事件委托只挂一次；轮询只在 running 时开。 */
export function bindWorkflow({ getRoot, request } = {}) {
  if (bound || typeof document === 'undefined') return
  bound = true
  document.addEventListener('click', async (event) => {
    const startBtn = event.target.closest('[data-wf="start"]')
    const cancelBtn = event.target.closest('[data-wf="cancel"]')
    if (!startBtn && !cancelBtn) return
    const root = getRoot ? getRoot() : ''
    if (!root) return
    const idea = (document.getElementById('wf-idea') || {}).value || ''
    const characters = String((document.getElementById('wf-characters') || {}).value || '').split(/[，,]/).map((s) => s.trim()).filter(Boolean)
    const tropes = String((document.getElementById('wf-tropes') || {}).value || '').split(/[，,]/).map((s) => s.trim()).filter(Boolean)
    if (startBtn) {
      if (!idea.trim()) return
      // workflowId 跟着下拉走：作者在库内/指定目录放了自己的定义，就该能直接跑它。
      const workflowId = String((document.getElementById('wf-definition') || {}).value || '').trim()
      await request('/api/workflow/start', { method: 'POST', body: { root, bookId: root.split(/[\\/]/).pop(), idea, characters, tropes, workflowId } })
    } else {
      await request('/api/workflow/cancel', { method: 'POST', body: { root, bookId: root.split(/[\\/]/).pop() } })
    }
  })
}
