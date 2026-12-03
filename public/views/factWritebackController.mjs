/**
 * OS-267 事实回写右栏卡：列出待确认卡、勾选采纳/拒收、发起抽取。
 *
 * 触发纪律：只在显式按钮上发 preview；正文失焦自动保存不经过这里。
 */
export function createFactWritebackController({ state, api, render, esc, text }) {
  const s = { loaded: false, loading: false, cards: [], picked: new Set(), busy: '', error: '', notice: '' }
  const root = () => state.current?.path || ''
  const file = () => state.chapterFile || ''

  async function load() {
    if (!root()) return
    s.loading = true
    s.error = ''
    render()
    try {
      const payload = await api(`/api/fact/increment/cards?root=${encodeURIComponent(root())}`)
      s.cards = (Array.isArray(payload?.cards) ? payload.cards : []).filter((card) => card.state === 'open')
      s.loaded = true
    } catch (error) {
      s.error = String(error?.message || error)
    }
    s.loading = false
    render()
  }

  async function preview() {
    if (!root() || !file() || s.busy) return
    s.busy = 'preview'
    s.notice = '正在抽取（后台任务中心可看进度）…'
    s.error = ''
    render()
    try {
      const payload = await api('/api/fact/increment/preview', {
        method: 'POST',
        body: JSON.stringify({ root: root(), file: file(), chapter: Number(state.chapterMeta?.no) || 0 })
      })
      if (payload?.jobId) s.notice = `已提交抽取任务 ${payload.jobId}——完成后回来刷新卡片`
      else s.notice = '增量卡已生成'
      await load()
    } catch (error) {
      s.error = String(error?.message || error)
      s.notice = ''
    }
    s.busy = ''
    render()
  }

  async function decide(action, cardId) {
    if (!cardId || s.busy) return
    s.busy = action
    s.error = ''
    render()
    try {
      const card = s.cards.find((item) => item.id === cardId)
      const entryIds = card ? (card.entries || []).filter((entry) => s.picked.has(entry.id)).map((entry) => entry.id) : []
      const payload = await api('/api/fact/increment/adopt', {
        method: 'POST',
        body: JSON.stringify({ root: root(), cardId, action, entryIds })
      })
      s.notice = action === 'reject' ? '已拒收这张卡' : `已采纳 ${payload.entryIds?.length || 0} 条${payload.backup ? '（含 .history 备份）' : ''}`
      s.cards = s.cards.filter((item) => item.id !== cardId)
    } catch (error) {
      s.error = String(error?.message || error)
    }
    s.busy = ''
    render()
  }

  function html() {
    if (!s.loaded && !s.loading) load()
    if (!root()) return '<div class="rail-note">先打开一个库，才能回写事实。</div>'
    if (!file()) return '<div class="rail-note">先选中一章，再抽取本章事实增量。</div>'
    const cards = s.cards.map((card) => {
      const entries = (card.entries || []).map((entry) => `<label class="fw-row">
        <input type="checkbox" data-fw-pick="${esc(entry.id)}"${s.picked.has(entry.id) ? ' checked' : ''}>
        <span class="fw-name">${esc(entry.name || '（未命名）')}</span>
        <span class="fw-layer">${esc(entry.layer)}</span>
      </label>`).join('')
      const warnings = (card.warnings || []).map((warning) => `<div class="fw-warn">${esc(warning.message)}</div>`).join('')
      return `<section class="fw-card" data-fw-card="${esc(card.id)}">
        <header class="fw-card-head"><b>第 ${Number(card.chapter) || 0} 章增量</b>
          <span>${(card.entries || []).length} 条</span></header>
        <div class="fw-entries">${entries || '<div class="rail-note">这张卡没有条目。</div>'}</div>
        ${warnings ? `<div class="fw-warnings"><div class="fw-warn-head">对账提示（只读）</div>${warnings}</div>` : ''}
        <div class="fw-ops">
          <button class="btn-ghost btn-mini" data-action="fw-reject" data-card="${esc(card.id)}">拒收</button>
          <button class="btn-ghost btn-mini" data-action="fw-adopt" data-card="${esc(card.id)}"${s.busy ? ' disabled' : ''}>采纳勾选</button>
        </div>
      </section>`
    }).join('')
    return `<div class="fw">
      <div class="fw-top"><button class="btn-ghost btn-mini" data-action="fw-preview"${s.busy ? ' disabled' : ''}>${s.busy === 'preview' ? '抽取中…' : '回写事实'}</button></div>
      ${s.error ? `<div class="outline-err">${esc(s.error)}</div>` : ''}
      ${s.notice ? `<div class="rail-note">${esc(s.notice)}</div>` : ''}
      ${cards || (s.loading ? '<div class="rail-note">正在读草稿…</div>' : '<div class="rail-note">还没有待确认的增量卡。</div>')}
    </div>`
  }

  function handle(action, target) {
    if (action === 'fw-preview') return preview()
    if (action === 'fw-adopt') return decide('adopt', target?.dataset?.card)
    if (action === 'fw-reject') return decide('reject', target?.dataset?.card)
    if (action === 'fw-pick') {
      const id = target?.dataset?.fwPick
      if (!id) return undefined
      if (target.checked) s.picked.add(id)
      else s.picked.delete(id)
      return undefined
    }
    return undefined
  }

  return { html, handle, load }
}
