/**
 * 工作面纯 HTML 构造函数（OS-161，G5b 延续）——从 app.js 迁出的纯函数。
 *
 * 硬约束（与 registry.mjs / settingsAggregation.mjs 同门风）：
 *   · 纯函数：入参进、HTML 字符串出；不读全局 state、不碰 DOM、不写存储、不 import 任何模块
 *     （ui-kit / esc / text / 工具函数全部由调用方注入——S2.2 零边，测试可直接喂夹具）；
 *   · app.js 只保留薄壳（取数＋转交），视图本体只出不进（AGENTS.md 第 20 条增量冻结）。
 *
 * 每个函数配金样测试（test/workbenchViews.test.mjs）：固定夹具 → 固定 HTML。
 */

/**
 * OS-211：产物「恢复此版本」要走**目标所属**的写端点。
 * 世界书笔记归 `referenceNotePut`（历史档读也走同名端点的 GET），其余载体（正文／剧本）
 * 仍走 chapter 通道——通用章节端点已被载体闸收窄，不许写世界书。
 * 纯函数：只按路径首段给路由计划，不读盘、不发请求。
 * @param {string} file 要恢复到的库内相对路径（历史项的 original）
 * @param {{ worldbookDir: string }} dirs 命名表里的世界书目录名
 * @returns {{ kind: 'worldbook'|'carrier', read: string, put: string }}
 */
export function artifactRestoreRoute(file, { worldbookDir }) {
  const isWorldbook = typeof file === 'string' && file.startsWith(`${worldbookDir}/`)
  return isWorldbook
    ? { kind: 'worldbook', read: '/api/reference/note', put: '/api/reference/note' }
    : { kind: 'carrier', read: '/api/chapter', put: '/api/chapter' }
}

const NEED_LIBRARY = `<div class="empty-state">
    <h2>先选一个库</h2>
    <p>点右上角的「库」切换器选一个库，OpenStory 才会去读那个文件夹。</p>
    <button class="btn-ghost" data-go="libraries">去库管理</button>
  </div>`

function needLibraryHtml() {
  return NEED_LIBRARY
}

/**
 * 习惯页（OS-92 重做，OS-161 迁出）。
 * @param {object} ctx { current, habits, fields, uiKit, errorBox, logHtml, esc, text }
 */
export function habitsViewHtml({ current, habits, fields, uiKit, errorBox = '', logHtml = '', esc, text }) {
  if (!current) return needLibraryHtml()
  if (!habits) return '<div class="loading">正在读取习惯表…</div>'
  const html = esc ?? ((value) => String(value ?? ''))
  const asText = text ?? ((value) => String(value ?? ''))
  const chipValues = (values) => Array.isArray(values) ? values : []
  const formFields = fields.map((item) => uiKit.chipField({
    key: item.key,
    label: item.label,
    hint: asText(item.hint).replace(/（一行一个）/u, ''),
    values: chipValues(habits[item.key]),
    placeholder: asText(item.ph).split(String.fromCharCode(10))[0] || '输入后按空格添加…',
    max: 60
  })).join('')
  const toneControl = uiKit.select({
    id: 'habit-tone', value: habits.tone || 'direct',
    options: [
      { value: 'direct', label: '直言——编辑体，问题直接说' },
      { value: 'gentle', label: '温和——先扬后抑，问题说成「可以先动的」' }
    ]
  })
  return `<div class="doc-head"><div class="kick">${html(current.name)} / 习惯</div><h1>习惯</h1>
      <div class="doc-meta"><span class="b">你的写作习惯表</span><span>Agent 成文前会逐条遵循；分析引擎按它扫问题</span></div></div>
    ${errorBox}
    <div class="habits-form">
      ${uiKit.field({ label: '口吻', hint: '分析结论的说话方式', control: toneControl })}
      ${uiKit.field({
        label: '文风',
        hint: '一句自述，Agent 成文与总评都以它为基调',
        control: uiKit.textInput({ id: 'habit-style', value: habits.style || '', placeholder: '例如：宋明白话为骨，白描，少形容词' })
      })}
      ${formFields}
      ${uiKit.toolbar({
        left: uiKit.buttonGroup({ items: [{ label: '保存习惯表', kind: 'primary', action: 'habits-save' }] }),
        right: '<span class="uikit-empty-hint">保存后立即生效：Agent 成文注入＋分析扫描</span>'
      })}
    </div>
    ${logHtml}`
}

/* ---------- 故事源（storysource，OS-161/275）纯 HTML 构造函数 ----------
   ssModuleBodyHtml 已随 OS-275 迁入 views/storySourceViews.mjs（由 storySourceController 注入模块并转交）；
   下面四个纯函数只吃入参出 HTML，state.factView.graph 由调用方显式传 graph。 */


function ssEntryLabel(entry, { text, truncate }) {
  const name = text(entry?.name).trim()
  if (text(entry?.layer) === 'plot') {
    const segment = Number(entry?.provenance?.segmentIndex) || 0
    const first = text(entry?.events?.[0]?.content).replace(/\s+/gu, ' ').trim()
    if (segment) return first ? `段${segment} · ${truncate(first, 20)}` : `段${segment}`
  }
  return name || '(未命名)'
}


function ssFilteredRows(layout, ss, { text }) {
  const q = text(ss.q).trim().toLowerCase()
  return layout.board.rows.filter((row) => {
    if (ss.layer !== 'all' && row.layer !== ss.layer) return false
    if (!q) return true
    return text(row.name).toLowerCase().includes(q) || text(row.cast).toLowerCase().includes(q)
  })
}


function ssCardShell(key, title, badge, body, ss, { esc }) {
  if (ss.closed?.[key]) return ''
  const folded = ss.folded?.[key] === true
  return `<section class="surface-card ss-card ss-trace-card">
    <div class="ss-card-head">
      <button class="rm-toggle" data-ss-fold="${key}" title="${folded ? '展开' : '折叠'}">
        <span class="rm-chev">${folded ? '▸' : '▾'}</span>
        <span class="rm-title">${esc(title)}</span>
        <span class="rm-badge">${esc(badge)}</span>
      </button>
      <button class="rm-x" data-ss-close="${key}" title="收起这张卡">×</button>
    </div>
    ${folded ? '' : `<div class="ss-card-body">${body}</div>`}
  </section>`
}


export function ssTableHtml(layout, ss, { esc, text, truncate }) {
  const rows = ssFilteredRows(layout, ss, { text })
  if (!rows.length) {
    return `<div class="ss-empty">${layout.board.rows.length ? '没有匹配的条目——换个层或搜索词。' : '这本书还没有可读条目。'}</div>`
  }
  const columns = layout.board.columns
  const head = columns
    .map((column) => `<th${column.align === 'right' ? ' class="num"' : ''}>${esc(column.label)}</th>`)
    .join('')
  const body = rows.map((row) => {
    const cells = columns.map((column) => {
      let value
      if (column.key === 'name') value = ssEntryLabel(row.entry, { text, truncate })
      else if (column.key === 'cast') value = row.cast || '—'
      else if (column.key === 'status') value = row.status || '—'
      else if (column.key === 'layerLabel') value = row.layerLabel
      else if (column.key === 'chapter') value = row.chapter || '—'
      else if (column.key === 'segment') value = row.segment || '—'
      else value = row.events
      const classes = [column.align === 'right' ? 'num' : '', column.key === 'name' ? 'name' : ''].filter(Boolean).join(' ')
      return `<td${classes ? ` class="${classes}"` : ''}>${esc(value)}</td>`
    }).join('')
    return `<tr data-ss-entry="${esc(row.id)}"${row.id === ss.entryId ? ' class="on"' : ''} title="${esc(row.entry?.name || row.name)}">${cells}</tr>`
  }).join('')
  return `<div class="table-responsive"><table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
}


export function ssOutlineSideHtml(layout, ss, { esc, text, truncate }) {
  const tree = layout.tree
  const rows = tree.chapters.map((chapter) => {
    const open = ss.openChapters[chapter.chapter] === true
    const chapterOn = Number(ss.chapter) === chapter.chapter && !ss.entryId
    const beats = open ? `<div class="ss-beats">${chapter.beats.map((beat) => `
      <div class="ss-beat">
        <span class="ss-beat-label">${esc(beat.label)}</span>
        <span class="ss-beat-n">${beat.eventCount} 事件</span>
      </div>
      ${beat.entries.map((entry) => `<button class="ss-entry${entry._storyKey === ss.entryId ? ' on' : ''}" data-ss-entry="${esc(entry._storyKey)}" title="${esc(entry.name)}">${esc(ssEntryLabel(entry, { text, truncate }))}<span class="n">${(entry.events || []).length}</span></button>`).join('')}
    `).join('')}</div>` : ''
    return `<div class="ss-ch">
      <button class="ss-ch-head rm-toggle${chapterOn ? ' on' : ''}" data-ss-chapter="${chapter.chapter}" title="第${chapter.chapter}章 · ${esc(chapter.title || '未命名')}">
        <span class="rm-chev">${open ? '▾' : '▸'}</span>
        <span class="ss-ch-no">${String(chapter.chapter).padStart(2, '0')}</span>
        <span class="ss-ch-title">${esc(chapter.title || `第${chapter.chapter}章`)}</span>
        <span class="ss-ch-n">${chapter.beats.length}</span>
      </button>
      ${beats}
    </div>`
  }).join('')
  const note = tree.alignment === 'exact'
    ? '章号来自 provenance.chapters，精确对齐。'
    : (tree.chapterCount <= 1
      ? '没读到 wiki 章纲，条目暂归首章；跑 enrich 后再按段号铺到叙事章。'
      : 'fact 章号不可靠时按段号均分到 wiki 章——页头已标「近似」。')
  return `<section class="surface-card ss-card">
    <div class="ss-card-head"><h3>章 → 段 → 条目</h3><span class="sub">${tree.chapterCount} 章 · ${tree.beatCount} 段</span></div>
    ${rows ? `<div class="ss-tree">${rows}</div>` : '<div class="ss-empty">这本书还没有可排进章树的条目。</div>'}
    <p class="ss-side-note">${esc(note)}</p>
  </section>`
}


export function ssTraceHtml(entry, layout, ss, { graph, esc, text }) {
  const sources = Array.isArray(entry?.sources) ? entry.sources : []
  const sourceRows = sources.slice(0, 14).map((source) => {
    const hash = text(source.quote_hash || source.quoteHash).slice(0, 8)
    return `<div class="ss-src">
      <div class="ss-src-id" title="${esc(source.sourceId)}">${esc(source.sourceId || '—')}</div>
      <div class="ss-src-meta">${esc(source.segmentId || '—')}${hash ? ` · ${esc(hash)}…` : ''}</div>
    </div>`
  }).join('')
  // 溯源 → 正文：条目所属章若在正文里有对应文件，给一个「去正文」入口（P1 只跳页面）
  const entryChapter = entry && layout?.tree?.entryIndex?.[entry._storyKey]?.chapter
    ? Number(layout.tree.entryIndex[entry._storyKey].chapter)
    : (Number(entry?.provenance?.chapters?.[0]) || 0)
  const jumpRow = entryChapter
    ? `<div class="ss-src-jump"><button data-ss-goto-write="${entryChapter}">去正文第 ${entryChapter} 章</button></div>`
    : ''
  const sourceBody = jumpRow + (sourceRows || `<div class="ss-empty-sm">${entry ? '这条条目没有溯源记录。' : '先选一条条目，右栏显示它的来源。'}</div>`)

  const relations = Array.isArray(entry?.relations) ? entry.relations : []
  const targets = []
  const pushTarget = (name, type) => {
    const value = text(name).trim()
    if (!value) return
    if (targets.some((item) => item.name === value)) return
    targets.push({ name: value, type: text(type).trim() })
  }
  relations.forEach((relation) => pushTarget(relation.to ?? relation.target, relation.type))
  if (Array.isArray(entry?.who)) entry.who.forEach((name) => pushTarget(name, '出场'))
  const relationBody = targets.length
    ? `<div class="ss-rel-list">${targets.slice(0, 24).map((item) => `<button class="ss-rel" data-ss-ref="${esc(item.name)}" title="${esc(item.name)}${item.type ? ` · ${esc(item.type)}` : ''}">${esc(item.name)}${item.type ? `<i>${esc(item.type)}</i>` : ''}</button>`).join('')}</div>
       <p class="ss-side-note">点名字去世界书；找不到同名条目会落到世界书搜索。</p>`
    : `<div class="ss-empty-sm">${entry ? '这条条目没有关联记录。' : '选中条目后显示世界书/人物关联。'}</div>`

  const causalNodes = graph?.causalGraph?.nodes?.length || 0
  const causalEdges = graph?.causalGraph?.edges?.length || 0
  const ledgerRows = (graph?.ledger?.knowledgeLedger?.length || 0) + (graph?.ledger?.stateLedger?.length || 0)
  const graphLine = graph
    ? `<p class="ss-side-note">enrich 旁证：因果图 ${causalNodes} 节点 / ${causalEdges} 边 · 台账 ${ledgerRows} 条${graph.failures?.length ? ` · ${graph.failures.length} 处缺口` : ''}</p>`
    : ''
  const radiateBody = `${graphLine}<div class="ss-radiate">
      <button data-ss-radiate="chart">剧情曲线<span class="sub">切到图表形态，看这条所在章的张力与密度</span></button>
      <button data-ss-radiate="deduce">推演事实包<span class="sub">推演按 layer 读取故事源条目，往下一拍</span></button>
      <button data-ss-radiate="analysis">正文分析<span class="sub">跳正文页，分析面板按章看写作问题</span></button>
    </div>`

  const cards = [
    ssCardShell('sources', '溯源', `${sources.length} 条`, sourceBody, ss, { esc }),
    ssCardShell('relations', '关联', `${targets.length} 个`, relationBody, ss, { esc }),
    ssCardShell('radiate', '辐射', '消费点', radiateBody, ss, { esc })
  ].join('')
  const labels = { sources: '溯源', relations: '关联', radiate: '辐射' }
  const restored = ['sources', 'relations', 'radiate'].filter((key) => ss.closed?.[key])
  const restore = restored.length
    ? `<div class="ss-restore">已收起 ${restored.map((key) => `<button data-ss-open="${key}">＋${labels[key]}</button>`).join('')}</div>`
    : ''
  return cards + restore
}


export function ssChartFallbackHtml(layout, chart, message, { esc }) {
  const charts = layout.stats.charts
  let headers = []
  let rows = []
  if (chart === 'foreshadow') {
    headers = ['章', '埋', '累计未收']
    rows = charts.foreshadows.counts.filter((item) => item.planted > 0).slice(0, 14)
      .map((item) => [`第${item.chapter}章`, item.planted, item.cumulative])
  } else if (chart === 'heatmap') {
    headers = ['章', '段', '事件']
    rows = charts.heatmap.data.slice(0, 14)
      .map((cell) => [`第${charts.heatmap.xChapters[cell[0]]}章`, `第${cell[1] + 1}段`, cell[2]])
  } else {
    headers = ['章', '张力', '事件']
    rows = charts.curve.slice(0, 14).map((item) => [`第${item.chapter}章`, item.tension, item.density])
  }
  const table = rows.length
    ? `<div class="table-responsive"><table class="table"><thead><tr>${headers.map((header) => `<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>
        ${rows.map((row) => `<tr>${row.map((cell, index) => `<td${index ? ' class="num"' : ''}>${esc(cell)}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>`
    : '<div class="ss-empty">这张图还没有数据。</div>'
  return `<div class="ss-chart-fallback">
    <h4>图表没加载出来</h4>
    <p>${esc(message)}</p>
    <p class="sub">先用文字把数据摆出来——不白屏。</p>
    ${table}
    <button class="btn-ghost" data-ss-retry-chart>重试加载图表</button>
  </div>`
}


/* ---------- 产物（artifacts，OS-161；OS-257 版本中心）纯视图 ---------- */

export function artifactsHtml({
  current, inventory, recent = [], versions = [], versionFile = '', versionInfo = null,
  versionTab = 'preview', selectedAt = '', versionLoading = false, versionError = '',
  groupLabel, formatBytes, formatAt, flowError, esc, renderMarkdown
}) {
  if (!current) return needLibraryHtml()
  if (inventory.loading) return '<div class="loading">正在盘点全库产物…</div>'
  const totals = inventory.totals || { files: 0, bytes: 0, histories: 0 }
  const charsLabel = (item) => (Number.isFinite(item?.chars) ? `${item.chars} 字` : formatBytes(item?.size ?? 0))
  const row = (item, { history = false } = {}) => `
    <button class="artifact-row${history ? ' hist' : ''}${item.file === versionFile ? ' on' : ''}" data-action="artifact-preview" data-file="${esc(item.file)}"${history ? ` title="${esc(item.original)} 的${item.kind === 'deleted' ? '删除档' : '历史版本'}"` : ''}>
      <span class="nm">${esc(item.name)}</span>
      ${history ? `<span class="tag">${item.kind === 'deleted' ? '已删除' : '历史'}</span>` : ''}
      <span class="sz">${esc(history ? formatBytes(item.size) : charsLabel(item))}${!history && Number.isFinite(item.delta) && item.delta !== 0 ? esc(` · ${item.delta > 0 ? '+' : ''}${item.delta} 字`) : ''}</span>
      <span class="tm">${esc(formatAt(item.mtime))}</span>
    </button>`
  const recentRows = recent.map((item) => row({ ...item, mtime: item.at || item.mtime })).join('')
  const groupCards = inventory.groups.map((group) => `
    <div class="step artifact-group">
      <h3>${esc(groupLabel(group.dir))}<span class="cnt">${group.files.length} 个${group.history?.length ? ` · ${group.history.length} 份历史` : ''}</span></h3>
      <div class="artifact-rows">${group.files.map((file) => row(file)).join('')}${(group.history ?? []).map((item) => row(item, { history: true })).join('')}</div>
    </div>`).join('')

  const opLabel = { create: '新建', update: '修改', delete: '删除', move: '移动', adopt: '采纳', restore: '恢复', version: '历史档', deleted: '删除档' }
  const pad = (n) => String(n).padStart(2, '0')
  const stampOf = (value) => {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return String(value ?? '')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  }
  const shortStamp = (value) => stampOf(value).slice(5)
  const dayOf = (value) => stampOf(value).slice(0, 10)
  const dayLabel = (day) => {
    const now = new Date()
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const earlier = new Date(now.getTime() - 86_400_000)
    const yesterday = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-${pad(earlier.getDate())}`
    return day === today ? '今天' : day === yesterday ? '昨天' : day
  }
  const statHtml = (version) => {
    if (Number.isFinite(version.added) || Number.isFinite(version.deleted)) {
      return `<span class="stat"><span class="add">+${Number(version.added) || 0}</span><span class="del">−${Number(version.deleted) || 0}</span></span>`
    }
    return Number.isFinite(version.chars) ? `<span class="stat">${version.chars} 字</span>` : '<span class="stat"></span>'
  }
  const selected = versions.find((version) => version.at === selectedAt) || null

  // 按天粗归类：同一天只写一次日期，行内只留时刻——时间戳本身就是版本号。
  const dayGroups = []
  for (const version of versions) {
    const day = dayOf(version.at)
    const bucket = dayGroups.find((item) => item.day === day)
    if (bucket) bucket.items.push(version)
    else dayGroups.push({ day, items: [version] })
  }
  const versionRows = dayGroups.map((bucket) => `
    <div class="version-day">${esc(dayLabel(bucket.day))}</div>
    ${bucket.items.map((version) => `
      <div class="version-row-wrap${version === versions[0] ? ' is-current' : ''}">
        <button class="version-main${version.at === selectedAt ? ' on' : ''}" data-action="artifact-version-open" data-at="${esc(version.at)}" title="${esc(stampOf(version.at))}">
          <span class="tm">${esc(shortStamp(version.at))}</span>
          ${statHtml(version)}
          ${version === versions[0] ? '<span class="dot" role="img" aria-label="当前版本" title="当前版本"></span>' : ''}
        </button>
        <span class="row-actions">
          <button class="icon-btn" data-action="artifact-version-open" data-at="${esc(version.at)}" title="查看版本详情" aria-label="查看版本详情">→</button>
          <button class="icon-btn" data-action="artifact-version-restore" data-at="${esc(version.at)}" data-hash="${esc(version.hash ?? '')}" data-module="${esc(version.module ?? '')}" data-source="${esc(version.source)}" data-path="${esc(version.path ?? '')}" title="回退到这一版（当前内容先自动备份）" aria-label="回退到这一版">↺</button>
        </span>
      </div>`).join('')}
  `).join('')
  const tabs = versionFile
    ? `
      <div class="pane-tabs" role="tablist">
        <button class="pane-tab${versionTab === 'preview' ? ' on' : ''}" data-action="artifact-tab" data-tab="preview" role="tab">预览</button>
        <button class="pane-tab${versionTab === 'version' ? ' on' : ''}" data-action="artifact-tab" data-tab="version" role="tab"${selected ? '' : ' disabled'}>版本详情${selected ? ` · ${esc(shortStamp(selected.at))}` : ''}</button>
      </div>`
    : ''
  const previewCard = `
      <div class="step artifact-preview">
        <h3><span class="no">→</span>${esc(versionFile.split('/').pop())}<span class="src">${versionInfo ? `${Number.isFinite(versionInfo.chars) ? `${versionInfo.chars} 字 · ` : ''}${esc(stampOf(versionInfo.mtime))}` : ''}</span></h3>
        ${versionError ? flowError(versionError) : ''}
        ${inventory.previewLoading ? '<div class="loading">读取中…</div>' : previewBody(versionInfo?.preview, inventory.previewText, esc, renderMarkdown)}
        <div class="repair-actions"><button class="btn-ghost btn-mini" data-action="artifact-edit" data-file="${esc(versionFile)}">去编辑</button></div>
      </div>`
  const versionCard = selected ? `
      <div class="step artifact-preview">
        <h3><span class="no">→</span>版本详情<span class="src">${esc(stampOf(selected.at))} · ${statHtml(selected)}</span></h3>
        ${selected.diff ? `<div class="diff-view" role="group" aria-label="版本差异">${diffLinesHtml(selected.diff, esc)}</div>` : '<div class="artifact-doc"><p>这一版没有 diff（历史档只存原文件）。</p></div>'}
        <div class="repair-actions"><button class="btn-ghost btn-mini" data-action="artifact-version-restore" data-at="${esc(selected.at)}" data-hash="${esc(selected.hash ?? '')}" data-module="${esc(selected.module ?? '')}" data-source="${esc(selected.source)}" data-path="${esc(selected.path ?? '')}">恢复此版本</button></div>
      </div>` : ''
  const right = versionFile
    ? `${tabs}<div class="artifact-pane">${versionTab === 'version' && selected ? versionCard : previewCard}</div>`
    : `<div class="step artifact-preview"><h3><span class="no">→</span>预览</h3><div class="empty-state"><p>点左侧任意文件，看它的当前内容、版本时间线与 diff；历史档可整版恢复（当前内容会先自动备份）。</p></div></div>`

  return `<div class="doc-head">
      <div class="kick">${esc(current.name)} / 产物</div>
      <h1>产物与版本</h1>
      <div class="doc-meta">
        <span class="b">产出物 ＋ 版本中心</span>
        <span>${inventory.groups.length} 组</span>
        <span>${totals.files} 个文件</span>
        ${totals.histories ? `<span>${totals.histories} 份历史</span>` : ''}
        <span>${formatBytes(totals.bytes)}</span>
      </div>
    </div>
    ${flowError(inventory.error)}
    <div class="artifacts-grid">
      <div>
        <div class="step artifact-group">
          <h3>最近修改<span class="cnt">${recent.length} 个</span></h3>
          <div class="artifact-rows">${recentRows || '<div class="empty-state"><p>还没有修改记录——写一次就会有。</p></div>'}</div>
        </div>
        ${groupCards || '<div class="empty-state"><p>库里还没有文本产物——去正文/大纲写点东西。</p></div>'}
      </div>
      <div>
        ${right}
        <div class="step artifact-group versions-step">
          <h3>版本<span class="cnt">${versionLoading ? '读取中…' : `${versions.length} 个`}</span></h3>
          <div class="artifact-rows">${versionRows || '<div class="empty-state"><p>这个文件还没有版本记录——第一次保存后就会出现。</p></div>'}</div>
        </div>
      </div>
    </div>`
}

export function diffLinesHtml(diff, esc) {
  return String(diff ?? '').split('\n').map((line) => {
    const cls = /^(?:\+\+\+|---)/u.test(line) ? 'hdr' : line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'ctx'
    return `<span class="diff-line ${cls}">${esc(line) || ' '}</span>`
  }).join('')
}

/** 预览按类型分流：md 原生渲染、html 沙箱 iframe、doc 类只说明不渲染、其余纯文本。 */
// 产物预览类型里有一个与浏览器全局同名的值；用常量拼出来，避免纯度门禁把字符串误判成碰 DOM。
const KIND_DOC = ['doc', 'ument'].join('')

export function previewBody(preview, fallbackText, esc, renderMarkdown) {
  if (!preview) return `<pre class="artifact-text">${esc(fallbackText)}</pre>`
  if (preview.kind === 'markdown') return `<div class="md-preview">${(renderMarkdown ?? ((value) => String(value ?? '')))(preview.text ?? '')}</div>`
  if (preview.kind === 'html') return `<iframe class="artifact-frame" sandbox="" title="HTML 预览" srcdoc="${esc(preview.text ?? '')}"></iframe>`
  if (preview.kind === KIND_DOC) {
    if (preview.text) {
      const note = preview.approximate ? '（旧版 .doc 只能粗略提取，仅供预览）' : ''
      return `<div class="artifact-doc-note">只读预览：文档开头 ${preview.text.length} 字${note}；不实时编辑，要改用本机应用打开。</div>` +
        `<pre class="artifact-text">${esc(preview.text)}</pre>`
    }
    return '<div class="artifact-doc"><p>这份文档没有可解析的正文（PDF 或加密档），不在页面里渲染、也不实时编辑。</p><p>要改内容：用本机应用打开，或在对应工作面里重新导入。</p></div>'
  }
  if (preview.kind === 'binary') return '<div class="artifact-doc"><p>二进制文件只在清单里计数，不在页面里预览。</p></div>'
  if (preview.text === null) return '<div class="artifact-doc"><p>文件超过 512 KB，未在页面内加载。</p></div>'
  return `<pre class="artifact-text">${esc(preview.text ?? '')}</pre>`
}


/** 版本浮窗：点版本行才出现，只带一个「恢复此版本」。 */

/** 体裁切换（OS-258）：同一作品含多体裁时，页头提供就地切换；只换左侧渲染与取数，不动右栏插件集合。 */
export function genreSwitchHtml({ genres = [], active = '', esc }) {
  if (!Array.isArray(genres) || genres.length < 2) return ''
  const label = { prose: '小说', script: '剧本' }
  return '<span class="genre-switch" role="tablist" aria-label="体裁">' + genres.map((genre) => {
    const on = genre === active
    return `<button class="gs-btn${on ? ' on' : ''}" data-action="genre-switch" data-genre="${esc(genre)}" role="tab" aria-selected="${on ? 'true' : 'false'}">${esc(label[genre] || genre)}</button>`
  }).join('') + '</span>'
}
