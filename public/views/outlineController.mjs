/**
 * 大纲插件（OS-260 v2）：按章存、按卷分片、只编辑当前章。
 *
 * 口径（作者 2026-12-01）：
 *   · 数据本源是 Markdown：`正文/大纲/part-NN.md`，100 章一片，每章 `## 第N章` 一节；
 *   · 节内按 `### 子标题` 切块，插件把每一块渲染成「小标题 + 独立输入框」；
 *   · 默认模板三段（一句话概括 / 核心故事经过 / 本节塑造目标），用户可增删块、改标题；
 *   · 插件只负责当前章，不做整本编辑器。
 */
const PART_SIZE = 100

export const OUTLINE_TEMPLATE = `### 一句话概括
（按 STAR 交代：谁 · 在哪 · 遇到什么 · 结果如何——用一句话说清本章要讲的故事）

### 核心故事经过
- 

### 本节塑造目标
- 人物：
- 剧情：
- 氛围：
`

export function createOutlineController({ state, api, render, esc, text, renderMd = (value) => esc(value), currentChapter = () => null }) {
  const scope = () => state.outline
  const fail = (error) => `${error?.code ? `${error.code} · ` : ''}${text(error?.message || error)}`
  const chapterOf = () => {
    const value = Number(currentChapter())
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  }
  const partOf = (chapter) => Math.max(1, Math.ceil(chapter / PART_SIZE))
  const fileOf = (chapter) => `正文/大纲/part-${String(partOf(chapter)).padStart(2, '0')}.md`
  const headingOf = (chapter) => `## 第${chapter}章`

  function sectionOf(fullText, chapter) {
    const lines = String(fullText ?? '').split('\n')
    const start = lines.findIndex((line) => new RegExp(`^##\\s*第\\s*${chapter}\\s*章`, 'u').test(line))
    if (start < 0) return ''
    let end = lines.length
    for (let i = start + 1; i < lines.length; i += 1) {
      if (/^##\s/u.test(lines[i])) { end = i; break }
    }
    return lines.slice(start + 1, end).join('\n').replace(/^\n+/u, '').replace(/\s+$/u, '')
  }

  function spliceSection(fullText, chapter, body) {
    const base = String(fullText ?? '').replace(/\s+$/u, '')
    const block = `${headingOf(chapter)}\n\n${String(body ?? '').replace(/\s+$/u, '')}\n`
    const lines = base ? base.split('\n') : []
    const start = lines.findIndex((line) => new RegExp(`^##\\s*第\\s*${chapter}\\s*章`, 'u').test(line))
    if (start < 0) return base ? `${base}\n\n${block}` : `# 大纲\n\n${block}`
    let end = lines.length
    for (let i = start + 1; i < lines.length; i += 1) {
      if (/^##\s/u.test(lines[i])) { end = i; break }
    }
    const before = lines.slice(0, start).join('\n').replace(/\s+$/u, '')
    const after = lines.slice(end).join('\n').replace(/^\n+/u, '')
    return `${[before, block.trim(), after].filter(Boolean).join('\n\n')}\n`
  }

  async function load() {
    const current = scope()
    const chapter = chapterOf()
    current.chapter = chapter
    current.part = chapter ? partOf(chapter) : 0
    if (!chapter || !state.current?.path) {
      current.loaded = true
      current.loading = false
      current.mode = 'view'
      return render()
    }
    current.loading = true
    current.error = ''
    render()
    try {
      const payload = await api(`/api/chapter?root=${encodeURIComponent(state.current.path)}&file=${encodeURIComponent(fileOf(chapter))}`)
      current.fullText = String(payload.text ?? '')
      const section = sectionOf(current.fullText, chapter)
      current.hasSection = Boolean(section)
      current.draft = section
    } catch (error) {
      if (error?.code === 'NOT_FOUND' || error?.status === 404) {
        current.fullText = ''
        current.hasSection = false
        current.draft = ''
      } else {
        current.error = fail(error)
        current.draft = ''
      }
    }
    current.loaded = true
    current.loading = false
    render()
  }

  async function save(target) {
    const current = scope()
    const chapter = chapterOf()
    if (current.saving || !chapter || !state.current?.path) return
    // 从表单读回各块内容（数量以当前渲染出的块为准）
    const box = target?.closest?.('.outline-card')?.querySelector('[data-outline-raw]')
    if (box) current.draft = box.value
    current.saving = true
    current.error = ''
    render()
    try {
      const next = spliceSection(current.fullText, chapter, current.draft)
      const payload = await api('/api/chapter', {
        method: 'PUT',
        body: JSON.stringify({ root: state.current.path, file: fileOf(chapter), text: next })
      })
      current.fullText = String(payload.text ?? next)
      current.hasSection = true
      current.mode = 'view'
      current.savedAt = new Date().toISOString()
    } catch (error) {
      current.error = fail(error)
    }
    current.saving = false
    render()
  }

  function html() {
    const current = scope()
    if (!current.loaded || current.chapter !== chapterOf()) {
      if (!current.loading) load()
    }
    if (current.loading) return '<div class="rail-note">正在读大纲…</div>'
    if (!current.chapter) return '<div class="rail-note">先在左侧选中一章，再写这一章的大纲。</div>'
    current.mode = current.mode === 'edit' ? 'edit' : 'view'
    const editing = current.mode === 'edit'
    const body = editing
      ? '<textarea class="outline-raw" data-outline-raw spellcheck="false" placeholder="这一章要讲什么…">' + esc(current.draft || '') + '</textarea>'
      : '<div class="outline-preview">' + (current.draft ? renderMd(current.draft) : '<div class="rail-note">这一章还没有大纲。</div>') + '</div>'
    return '<div class="outline-card">' +
      '<div class="outline-head"><span class="outline-title">第 ' + current.chapter + ' 章</span>' +
        '<span class="outline-count">part-' + String(current.part).padStart(2, '0') + '</span>' +
        (current.savedAt ? '<span class="outline-saved">已保存</span>' : '') +
        '<span class="outline-sp"></span>' +
        (editing
          ? '<button class="btn-ghost btn-mini" data-action="outline-cancel">取消</button><button class="btn-ghost btn-mini" data-action="outline-save">保存</button>'
          : '<button class="btn-ghost btn-mini" data-action="outline-edit">编辑</button>') +
      '</div>' +
      (current.error ? '<div class="outline-err">' + esc(current.error) + '</div>' : '') +
      body +
      '<div class="outline-foot"><span class="outline-hint">Markdown：### 分节，可自由改</span>' +
        '<span class="outline-ops">' +
        (current.hasSection ? '' : '<button class="btn-ghost btn-mini" data-action="outline-template">插入模板</button>') +
        '</span></div>' +
      '</div>'
  }

  function handle(action, target) {
    const current = scope()
    if (action === 'outline-save') return save(target)
    if (action === 'outline-edit') { const box = target?.closest?.('.outline-card')?.querySelector('[data-outline-raw]'); current.draft = box ? box.value : current.draft; current.mode = 'edit'; return render() }
    if (action === 'outline-cancel') { current.mode = 'view'; return render() }
    if (action === 'outline-template') { current.draft = OUTLINE_TEMPLATE; current.mode = 'edit'; current.hasSection = false; return render() }
    if (action === 'outline-reload') {
      current.loaded = false
      return load()
    }
    return undefined
  }

  return { html, handle, load }
}
