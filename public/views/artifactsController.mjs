import { renderMarkdown } from '../md.mjs'
/**
 * 产物与版本中心（OS-257）：全库盘点、单文件版本链、页签式版本详情与恢复。
 * 数据取数与动作都在这里；app.js 只留「页面加载 → 转交」的接线（壳只减不增）。
 */
export function createArtifactsController(scope) {
  const { state, api, render, text } = scope
  const inventory = () => state.artifacts
  const failure = (error) => `${error?.code ? `${error.code} · ` : ''}${text(error?.message || error)}`

  const html = () => {
    const views = scope.workbenchViews?.()
    if (!views) return '<div class="loading">产物视图载入中…</div>'
    const current = inventory()
    return views.artifactsHtml({
      current: state.current, inventory: current,
      recent: current.recent, versions: current.versions,
      versionFile: current.versionFile, versionInfo: current.versionInfo,
      versionTab: current.versionTab, selectedAt: current.selectedAt,
      versionLoading: current.versionLoading, versionError: current.versionError,
      groupLabel: scope.groupLabel, formatBytes: scope.formatBytes, formatAt: scope.formatAt,
      flowError: scope.flowError, esc: scope.esc, renderMarkdown
    })
  }

  function resetDetail() {
    const current = inventory()
    current.versionTab = 'preview'
    current.selectedAt = ''
  }

  async function load({ force = false } = {}) {
    state.view = 'artifacts'
    const current = inventory()
    if (!force && current.root === state.current?.path && current.groups.length) { render(); return }
    current.loading = true
    current.error = ''
    current.previewFile = ''
    current.previewText = ''
    current.versions = []
    current.versionFile = ''
    current.versionInfo = null
    resetDetail()
    render()
    try {
      const root = state.current.path
      const [payload, recent] = await Promise.all([
        api(`/api/artifacts?root=${encodeURIComponent(root)}`),
        api(`/api/artifacts/recent?root=${encodeURIComponent(root)}&limit=30`).catch(() => ({ items: [] }))
      ])
      current.root = root
      current.groups = Array.isArray(payload.groups) ? payload.groups : []
      current.totals = payload.totals ?? null
      current.recent = Array.isArray(recent.items) ? recent.items : []
    } catch (error) {
      current.error = failure(error)
    }
    current.loading = false
    render()
  }

  async function preview(file) {
    const current = inventory()
    current.previewFile = file
    current.versionFile = file
    current.previewLoading = true
    current.versionLoading = true
    current.versionError = ''
    current.versions = []
    current.versionInfo = null
    resetDetail()
    render()
    const root = state.current.path
    try {
      // 预览与版本链同源：artifacts/file 带 preview.kind（md/html/doc/text），
      // 不再单独读 chapter 通道——HTML/doc 会被它拒，md 也要交给视图原生渲染。
      const payload = await api(`/api/artifacts/file?root=${encodeURIComponent(root)}&file=${encodeURIComponent(file)}`)
      current.versions = Array.isArray(payload.versions) ? payload.versions : []
      current.versionInfo = payload.file ?? null
      current.previewText = payload.file?.preview?.text ?? ''
    } catch (error) {
      current.versionError = `版本链读不出来：${text(error?.message || error)}`
    }
    current.previewLoading = false
    current.versionLoading = false
    render()
  }

  /** 点版本行：右侧切到「版本详情」页签；再点同一行回「预览」。 */
  function openVersion(at) {
    const current = inventory()
    if (current.selectedAt === at && current.versionTab === 'version') {
      current.versionTab = 'preview'
      render()
      return
    }
    current.selectedAt = at
    current.versionTab = 'version'
    render()
  }

  function setTab(tab) {
    const current = inventory()
    if (tab === 'version' && !current.selectedAt) return
    current.versionTab = tab === 'version' ? 'version' : 'preview'
    render()
  }

  async function restoreVersion({ at, hash, module, source, path }) {
    const current = inventory()
    const file = current.versionFile
    if (!file) return
    const confirmed = globalThis.confirm?.(`把「${file}」恢复到这个版本？当前内容会先自动备份。`)
    if (!confirmed) return
    try {
      if (source === 'history' && path) { await scope.restoreHistory(path, file); return }
      await api('/api/log/restore', {
        method: 'POST',
        body: JSON.stringify({ root: state.current.path, module, at, afterHash: hash })
      })
      await load({ force: true })
      await preview(file)
    } catch (error) {
      current.versionError = failure(error)
      render()
    }
  }

  function edit(file) {
    const topDir = file.includes('/') ? file.split('/')[0] : ''
    if (topDir === '正文') { scope.go('chapters'); scope.loadChapter(file); return }
    if (topDir) { scope.openDirWork(topDir).then(() => scope.loadDirFile(topDir, file)) }
  }

  return { html, load, preview, openVersion, setTab, restoreVersion, edit }
}
