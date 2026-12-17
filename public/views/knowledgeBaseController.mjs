/** 知识库工作台：全局参考文档目录与轻量 RAG 搜索。世界书 Wiki 语义不进入此页。 */
export function createKnowledgeBaseController(scope) {
  const { state, api, render, text, go, registryModule } = scope
  const kb = () => state.knowledgeBase
  let catalogGeneration = 0
  let searchGeneration = 0
  let askGeneration = 0
  let documentGeneration = 0

  const failureText = (error) => `${error?.code ? `${error.code} · ` : ''}${text(error?.message || error)}`
  const libraryName = (id) => kb().libraries.find((item) => item.id === id)?.name || id
  const categoriesOf = (library) => [library?.classification?.category, ...(library?.classification?.categories || [])].filter(Boolean)
  const clearDocument = () => {
    const current = kb()
    current.document = null
    current.documentHash = ''
    current.documentHashWarning = ''
    current.documentLoading = false
  }
  /** OS-319d：书桌状态惰性挂在 state.knowledgeBase.desk 上，不动 app.js 的初始对象。 */
  const deskState = () => {
    const current = kb()
    if (!current.desk || typeof current.desk !== 'object') {
      current.desk = { loaded: false, loading: false, error: '', items: [], counts: {}, activeId: '', saving: false, notice: '', form: {} }
    }
    const desk = current.desk
    if (!Array.isArray(desk.items)) desk.items = []
    if (!desk.counts || typeof desk.counts !== 'object') desk.counts = {}
    if (!desk.form || typeof desk.form !== 'object') desk.form = { kind: 'note', title: '', tags: '', from: '', body: '' }
    return desk
  }
  const splitList = (value) => String(value ?? '').split(/[,，、\n]/u).map((item) => item.trim()).filter(Boolean)
  const controller = {
    attachGlobalSearch() {
      if (typeof document === 'undefined') return
      if (document.getElementById('knowledge-global-search-trigger')?.dataset.bound === '1') return
      const trigger = document.getElementById('knowledge-global-search-trigger')
      if (!trigger) return
      const registry = scope.registryModule?.() || registryModule
      if (typeof registry?.slotState === 'function' && !registry.slotState(state.plugins?.slots, 'host-actions', 'knowledge-base').present) trigger.hidden = true
      trigger.dataset.bound = '1'
      trigger.addEventListener('click', () => controller.openSearch())
      document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          event.preventDefault()
          controller.openSearch()
        }
      })
    },
    async load(force = false) {
      const current = kb()
      if (current.loading || (current.loaded && !force)) { if (state.view === 'knowledge-base') render(); return }
      current.loading = true
      current.error = ''
      try {
        const list = await api('/api/knowledge/libraries')
        current.libraries = Array.isArray(list.libraries) ? list.libraries : []
        current.shelf = Array.isArray(list.shelf) ? list.shelf : []
        current.activeLibraryId = list.activeLibraryId || ''
        current.loaded = true
        await controller.loadDocuments()
      } catch (error) { current.error = failureText(error) } finally { current.loading = false }
      // 进页即恢复书桌：pageMatrix/深链在 desks 模式下也能直接拿到人格库数据。
      if (current.mode === 'desk') await controller.loadDesk()
      if (state.view === 'knowledge-base') render()
    },
    /** 读小满人格库：列表项自带已剥 front matter 的 body，点开直接显示。 */
    async loadDesk(force = false) {
      const current = kb()
      const desk = deskState()
      if (desk.loading || (desk.loaded && !force)) return
      desk.loading = true
      desk.error = ''
      if (state.view === 'knowledge-base') render()
      const root = String(state.current?.path || '')
      try {
        const payload = await api(`/api/knowledge/persona/desk?root=${encodeURIComponent(root)}&id=xiaoman`)
        desk.items = Array.isArray(payload.items) ? payload.items : []
        desk.counts = payload.counts && typeof payload.counts === 'object' ? payload.counts : {}
        desk.id = String(payload.id || 'xiaoman')
        desk.loaded = true
      } catch (error) {
        desk.error = failureText(error)
      } finally {
        desk.loading = false
      }
      if (state.view === 'knowledge-base') render()
    },
    /** 写一条 study 笔记：唯一写口是后端的 persona.store.put 句柄。 */
    async saveDeskNote() {
      const desk = deskState()
      if (desk.saving) return
      const form = desk.form
      const title = String(form.title || '').trim()
      const body = String(form.body || '').trim()
      if (!title || !body) { desk.error = '标题与正文都不能为空。'; render(); return }
      desk.saving = true
      desk.error = ''
      desk.notice = ''
      render()
      try {
        const payload = await api('/api/knowledge/persona/note', {
          method: 'POST',
          body: JSON.stringify({
            root: String(state.current?.path || ''),
            id: 'xiaoman', title, body,
            kind: form.kind || 'note',
            tags: splitList(form.tags),
            from: splitList(form.from)
          })
        })
        desk.form = { kind: form.kind || 'note', title: '', tags: '', from: '', body: '' }
        desk.notice = '笔记已写入。'
        desk.activeId = String(payload.doc?.id || '')
        await controller.loadDesk(true)
      } catch (error) {
        desk.error = failureText(error)
      } finally {
        desk.saving = false
      }
      render()
    },
    async loadDocuments() {
      const current = kb()
      const generation = ++catalogGeneration
      current.documentError = ''
      const query = current.category ? `&categories=${encodeURIComponent(current.category)}` : ''
      try {
        const payload = await api(`/api/knowledge/documents${query}`)
        if (generation !== catalogGeneration) return
        current.documents = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.documents) ? payload.documents : []
        current.catalogLibraries = Array.isArray(payload.libraries) ? payload.libraries : []
        current.scanErrors = Array.isArray(payload.errors) ? payload.errors : []
        current.scanWarnings = Array.isArray(payload.warnings) ? payload.warnings : []
        current.searchDiagnostics = Array.isArray(payload.libraries) ? payload.libraries : []
        current.loaded = true
        if (state.view === 'knowledge-base') render()
        if (!current.documents.some((item) => item.libraryId === current.documentLibraryId && item.ref === current.activeRef)) {
          current.activeRef = ''
          clearDocument()
        }
      } catch (error) {
        if (generation === catalogGeneration) {
          current.documentError = failureText(error)
          if (state.view === 'knowledge-base') render()
        }
      }
    },
    async openDocument(ref, libraryId) {
      const current = kb()
      const id = String(libraryId || current.documentLibraryId || current.activeLibraryId || '').trim()
      if (!id || !ref) return
      const generation = ++documentGeneration
      current.documentLibraryId = id
      current.activeRef = ref
      current.searchOpen = false
      current.documentLibraryId = id
      current.documentLibrary = current.libraries.find((item) => item.id === id) || null
      clearDocument()
      current.documentLoading = true
      render()
      try {
        const payload = await api(`/api/knowledge/document?libraryId=${encodeURIComponent(id)}&documentRef=${encodeURIComponent(ref)}`)
        if (generation !== documentGeneration || current.documentLibraryId !== id || current.activeRef !== ref) return
        current.document = payload.document || null
        current.documentLibrary = current.libraries.find((item) => item.id === id) || null
        current.documentHash = payload.document?.contentHash || payload.document?.documentHash || ''
        const hit = current.hits.find((item) => item.libraryId === id && String(item.ref || item.provenance?.documentRef || '') === ref)
        const hitHash = String(hit?.provenance?.documentHash || hit?.hash || '')
        current.documentHashWarning = hitHash && current.documentHash && hitHash !== current.documentHash ? '源文档已变化，当前显示最新原文；检索片段来自旧版本。' : ''
      } catch (error) {
        if (generation === documentGeneration && current.documentLibraryId === id && current.activeRef === ref) current.documentError = failureText(error)
      } finally {
        if (generation === documentGeneration && current.documentLibraryId === id && current.activeRef === ref) current.documentLoading = false
      }
      render()
    },
    async openHit(hit) {
      const ref = String(hit?.kbHitRef || hit?.ref || hit?.provenance?.documentRef || '').trim()
      const libraryId = String(hit?.kbHitLibrary || hit?.libraryId || '').trim()
      if (ref && libraryId) await controller.openDocument(ref, libraryId)
    },
    openSearch() {
      const current = kb()
      current.loaded = true
      current.searchOpen = true
      if (!current.libraries.length) void controller.load(true)
      if (!current.documents.length && current.libraries.length) void controller.loadDocuments()
      go('knowledge-base')
      queueMicrotask(() => document.getElementById('kb-global-query')?.focus())
    },
    closeSearch() {
      const current = kb()
      current.searchOpen = false
      current.searching = false
      current.hits = []
      current.searchError = ''
      searchGeneration += 1
      render()
    },
    async setCategory(category) {
      const current = kb()
      current.category = current.category === category ? '' : category
      current.documentError = ''
      current.catalogLoading = true
      render()
      await controller.loadDocuments()
      current.catalogLoading = false
      render()
    },
    async search() {
      const current = kb()
      const query = String(current.query || '').trim()
      if (!query || current.searching) return
      const generation = ++searchGeneration
      current.searchedQuery = query
      current.searching = true
      current.searchError = ''
      // 换问题时清掉上一次的问答结果，避免新旧答案混在一起
      current.ask = null
      current.askError = ''
      render()
      try {
        const payload = await api('/api/knowledge/search', { method: 'POST', body: JSON.stringify({ scope: 'global', categories: current.category ? [current.category] : [], query }) })
        if (generation === searchGeneration) {
          current.hits = Array.isArray(payload.hits) ? payload.hits : []
          current.searchDiagnostics = Array.isArray(payload.libraries) ? payload.libraries : []
        }
      } catch (error) { if (generation === searchGeneration) current.searchError = failureText(error) } finally {
        if (generation === searchGeneration) current.searching = false
      }
      render()
    },
    /**
     * 「问」模式（OS-264）：检索 → 模型单次 → 答案＋引用。
     * 答案进 state.ask；引用可点开原文（复用 kb-open-hit 的落点）。
     */
    async ask() {
      const current = kb()
      const query = String(current.query || '').trim()
      if (!query || current.asking) return
      const generation = ++askGeneration
      current.asking = true
      current.askError = ''
      current.ask = null
      render()
      try {
        const payload = await api('/api/knowledge/ask', {
          method: 'POST',
          body: JSON.stringify({
            query,
            wait: true,
            // 库清单记录里的字段是 path（不是 root）；不发 root 会导致问答不落草稿、不进缓存。
            ...(state.current?.path ? { root: state.current.path } : {}),
            categories: current.category ? [current.category] : []
          })
        })
        if (generation !== askGeneration) return
        current.ask = {
          answer: String(payload.answer || ''),
          citations: Array.isArray(payload.citations) ? payload.citations : [],
          evidence: Array.isArray(payload.evidence) ? payload.evidence : [],
          noEvidence: payload.noEvidence === true,
          diagnostics: Array.isArray(payload.diagnostics) ? payload.diagnostics : [],
          cached: payload.cached === true
        }
      } catch (error) {
        if (generation === askGeneration) current.askError = failureText(error)
      } finally {
        if (generation === askGeneration) current.asking = false
      }
      render()
    },
    async preview() {
      const current = kb()
      current.formError = ''
      try {
        const payload = await api('/api/knowledge/library/preview', { method: 'POST', body: JSON.stringify({ root: current.form.root, id: current.form.id || undefined, name: current.form.name || undefined }) })
        current.form.preview = payload
      } catch (error) { current.formError = failureText(error) }
      render()
    },
    async register() {
      const current = kb()
      current.formError = ''
      try {
        await api('/api/knowledge/library/register', { method: 'POST', body: JSON.stringify({ previewId: current.form.preview.previewId, confirm: true }) })
        current.form = null
        current.notice = '知识库已登记。'
      } catch (error) { current.formError = failureText(error) }
      await controller.load(true)
    },
    async create() {
      const current = kb()
      current.formError = ''
      try {
        await api('/api/knowledge/library/create', { method: 'POST', body: JSON.stringify({ id: current.form.id, name: current.form.name || undefined, root: current.form.root }) })
        current.form = null
        current.notice = '空知识库已创建。'
      } catch (error) { current.formError = failureText(error) }
      await controller.load(true)
    },
    /**
     * 装一个产品知识包（OS-282）：走与「登记已有目录」同一条预览→确认写路径的确认段，
     * 只是源目录由货架解析——所以界面上点一下就装，不需要作者抄路径。
     */
    async installPack(packId) {
      const current = kb()
      if (!packId || current.installingPack) return
      const pack = (current.shelf || []).find((item) => item.id === packId)
      if (pack?.installed) return
      current.installingPack = packId
      current.documentError = ''
      render()
      try {
        await api('/api/knowledge/pack/install', { method: 'POST', body: JSON.stringify({ id: packId, confirm: true }) })
        current.notice = `已装上「${pack?.name || packId}」。`
      } catch (error) { current.documentError = failureText(error) } finally { current.installingPack = '' }
      await controller.load(true)
    },
    async sync(libraryId) {
      const current = kb()
      try {
        const payload = await api('/api/knowledge/index/sync', { method: 'POST', body: JSON.stringify({ libraryId, confirm: true }) })
        current.indexJobId = payload.jobId || ''
        current.notice = `索引任务已提交：${payload.jobId || '任务中心'}`
        await controller.loadDocuments()
      } catch (error) { current.documentError = failureText(error) }
      render()
    },
    async toggleEnabled(libraryId) {
      const current = kb()
      const library = current.libraries.find((item) => item.id === libraryId)
      try {
        await api('/api/knowledge/library/state', { method: 'PUT', body: JSON.stringify({ libraryId, enabled: !library?.enabled }) })
        await controller.load(true)
      } catch (error) { current.documentError = failureText(error); render() }
    },
    owns(target) {
      return Boolean(target?.closest?.('#kb-global-search') || String(target?.dataset?.action || '').startsWith('kb-') || target?.hasAttribute?.('data-kb-category'))
    },
    async keydown(target, event) {
      if (event?.key === 'Escape' && target?.closest?.('#kb-global-search')) { controller.closeSearch(); return true }
      if (target?.id === 'kb-global-query' && event?.key === 'Enter') { event.preventDefault(); if (kb().askMode) await controller.ask(); else await controller.search(); return true }
      return false
    },
    async click(target) {
      const current = kb()
      const action = target.dataset.action
      if (action === 'kb-search-open') { controller.openSearch(); return true }
      if (action === 'kb-ask-toggle') { kb().askMode = !kb().askMode; render(); return true }
      if (action === 'kb-search-close') { controller.closeSearch(); return true }
      if (action === 'kb-search') { await controller.search(); return true }
      if (action === 'kb-ask') { await controller.ask(); return true }
      if (action === 'kb-open-document') { await controller.openDocument(target.dataset.kbRef, target.dataset.kbLibrary); return true }
      if (action === 'kb-open-hit') { await controller.openHit(target.dataset); return true }
      if (target.hasAttribute('data-kb-category')) { controller.setCategory(target.dataset.kbCategory); return true }
      if (action === 'kb-register') { current.form = { kind: 'register', root: '', id: '', name: '', preview: null }; render(); return true }
      if (action === 'kb-create') { current.form = { kind: 'create', root: '', id: '', name: '', preview: null }; render(); return true }
      if (action === 'kb-form-cancel') { current.form = null; render(); return true }
      if (action === 'kb-preview') { await controller.preview(); return true }
      if (action === 'kb-register-confirm') { await controller.register(); return true }
      if (action === 'kb-create-confirm') { await controller.create(); return true }
      if (action === 'kb-sync') { await controller.sync(target.dataset.kbLibrary); return true }
      if (action === 'kb-install-pack') { await controller.installPack(target.dataset.kbPack); return true }
      if (action === 'kb-toggle-enabled') { await controller.toggleEnabled(target.dataset.kbLibrary); return true }
      if (action === 'kb-desk-mode') {
        const mode = target.dataset.kbDeskMode === 'desk' ? 'desk' : 'docs'
        current.mode = mode
        if (mode === 'desk' && !deskState().loaded) await controller.loadDesk()
        render()
        return true
      }
      if (action === 'kb-desk-open') { deskState().activeId = String(target.dataset.kbDeskDoc || ''); render(); return true }
      if (action === 'kb-desk-save') { await controller.saveDeskNote(); return true }
      return false
    },
    attach() {
      const view = document.getElementById('view')
      if (!view || view.dataset.kbSearchBound === '1') return
      view.dataset.kbSearchBound = '1'
      view.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && event.target.closest?.('#kb-global-search')) { event.preventDefault(); controller.closeSearch() }
      })
    },
    async input(target) {
      const current = kb()
      if (target.id === 'kb-global-query') { current.query = target.value; return true }
      if (target.id === 'kb-document-filter') { current.documentQuery = target.value; render(); return true }
      if (target.dataset?.kbField) { current.form[target.dataset.kbField] = target.value; return true }
      // OS-319d：正文输入只更新内存态，不整页重绘——否则输入框会丢焦点。
      if (target.id === 'kb-desk-title' || target.id === 'kb-desk-tags' || target.id === 'kb-desk-from' || target.id === 'kb-desk-body') {
        deskState().form[target.id.slice('kb-desk-'.length)] = target.value
        return true
      }
      return false
    },
    change(target) {
      if (target?.id === 'kb-desk-kind') { deskState().form.kind = String(target.value || 'note'); return true }
      return false
    },
    markdown() {
      const md = scope.md?.() ?? null
      if (!md?.renderMarkdown) return md
      return { ...md, renderMarkdown: (source) => md.renderMarkdown(source, { resolveWikiLink: () => null, plainWikiLinks: true }) }
    },
    html() {
      controller.attachGlobalSearch()
      return scope.knowledgeBaseViews?.()?.knowledgeBaseHtml({ ...state.knowledgeBase, md: controller.markdown() }) || '<div class="loading">知识库视图载入中…</div>'
    },
    async enter() { await controller.load(); go('knowledge-base') }
  }
  queueMicrotask(() => controller.attachGlobalSearch())
  return controller
}
