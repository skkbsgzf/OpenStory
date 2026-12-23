/**
 * 方案交付件页：列方案/<bookId>/ 的节与批次；内容预览走产物中心（artifacts/file，带版本链）。
 * 自包含挂载：app.js 只负责导入与 load(root)；交互在本模块里绑。
 */
const esc = (v) => String(v ?? '').replace(/[&<>"']/gu, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

let currentRoot = ''
let state = { loading: false, error: '', plans: [], openFile: '', text: '', loadingText: false }

export function planHtml() {
  if (state.loading) return '<div class="doc"><div class="loading">方案交付件载入中…</div></div>'
  if (state.error) return '<div class="doc"><div class="empty">' + esc(state.error) + '</div></div>'
  if (!state.plans.length) return '<div class="doc"><div class="empty">这个库还没有方案交付件。跑一次创作流水线后，逐节方案与批次历史会出现在这里（方案/&lt;bookId&gt;/）。</div></div>'
  return '<div class="doc plan-page" id="plan-page">' + state.plans.map((plan) => {
    const batches = Array.isArray(plan.batches) ? plan.batches.slice().reverse() : []
    const sections = Array.isArray(plan.sections) ? plan.sections : []
    const runs = Array.isArray(plan.runs) ? plan.runs.slice().reverse() : []
    const deliverable = plan.deliverable || ('方案/' + plan.bookId + '/方案.md')
    return '<section class="plan-book" data-book="' + esc(plan.bookId) + '">'
      + '<div class="doc-head"><h1>' + esc(plan.title || plan.bookId) + '</h1><span class="hint">方案交付件 · ' + sections.length + ' 节 · ' + batches.length + ' 批</span></div>'
      + '<h3>归档交付件</h3><div class="plan-list"><button class="btn-primary plan-open" data-file="' + esc(deliverable) + '">打开《方案》全文（总方案＋逐节方案＋变更历史）</button></div>'
      + '<h3>逐节原件（内部件）</h3><div class="plan-list">' + sections.map((s) =>
        '<button class="btn-ghost plan-open" data-file="' + esc(s.file) + '">' + String(s.no).padStart(2, '0') + '｜' + esc(s.title) + ' <span class="hint">' + esc(s.chars) + ' 字</span></button>').join('') + '</div>'
      + '<h3>运行附卷（过程记录：人格/查书/轨迹/回批/审计）</h3><div class="plan-list">' + (runs.length ? runs.map((r) =>
        '<button class="btn-ghost plan-open" data-file="' + esc(r.file) + '">' + esc(r.runId) + '｜' + esc(String(r.at || '').replace('T', ' ').slice(0, 19)) + ' <span class="hint">' + esc(r.chars) + ' 字</span></button>').join('') : '<span class="hint">还没有运行附卷（下一次流水线写出时会生成）</span>') + '</div>'
      + '<h3>批次变更记录（内部件）</h3><div class="plan-list">' + (batches.length ? batches.map((b) =>
        '<button class="btn-ghost plan-open" data-file="' + esc(b.file) + '">' + esc(b.id) + '｜' + esc(String(b.at || '').replace('T', ' ').slice(0, 19))
        + '｜新增 ' + ((b.added || []).length) + '／改写 ' + ((b.revised || []).length) + '</button>').join('') : '<span class="hint">还没有批次（下一次流水线写出时会生成批次记录）</span>') + '</div>'
      + '</section>'
  }).join('') + '</div>'
    + '<div class="doc plan-preview" id="plan-preview">' + (state.loadingText ? '<div class="loading">读取中…</div>' : (state.openFile ? '<div class="hint">' + esc(state.openFile) + '</div><pre>' + esc(state.text) + '</pre>' : '<div class="hint">点上方《方案》全文看归档交付件；逐节原件、批次记录与运行附卷是内部件。</div>')) + '</div>'
}

function rerender() {
  const el = document.getElementById('view')
  if (el) el.innerHTML = planHtml()
}

export async function load(root) {
  currentRoot = String(root || '')
  if (state.loading) return
  if (state.root === currentRoot && state.plans.length) { rerender(); return }
  state = { loading: true, error: '', plans: [], openFile: '', text: '', loadingText: false, root: currentRoot }
  try {
    const res = await fetch('/api/plan?root=' + encodeURIComponent(currentRoot))
    const payload = await res.json()
    if (!payload || payload.ok === false) throw new Error(payload?.error?.message || payload?.message || '方案读取失败')
    state.plans = Array.isArray(payload.plans) ? payload.plans : []
  } catch (error) { state.error = String(error?.message || error) }
  state.loading = false
  rerender()
}

export async function openFile(file) {
  state.openFile = file
  state.loadingText = true
  rerender()
  try {
    const res = await fetch('/api/artifacts/file?root=' + encodeURIComponent(currentRoot) + '&file=' + encodeURIComponent(file))
    const payload = await res.json()
    state.text = payload?.file?.preview?.text || payload?.preview?.text || ''
    if (!state.text && payload && payload.ok === false) state.text = '读不到：' + (payload?.error?.message || '')
  } catch (error) { state.text = '读取失败：' + String(error?.message || error) }
  state.loadingText = false
  rerender()
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const btn = event.target && event.target.closest ? event.target.closest('.plan-open') : null
    if (btn) openFile(btn.dataset.file)
  })
}
