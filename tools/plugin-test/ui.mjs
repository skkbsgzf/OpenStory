/**
 * 前端可交互性验收（真 Chromium，非静态断言）。
 *
 * 每个 flow＝一段可执行脚本：打开页签 → 操作（点/改/选）→ 断言（DOM 或回读落盘）→ 还原现场。
 * 断言必须落到**产品行为**上（正文真的改了、习惯表真的存了），不是「元素存在」。
 *
 * 没有编列 flow 的插件不会被伪造成通过：报告里如实写「未编列交互脚本」。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function httpJson(fixture, method, path, body) {
  const options = { method }
  if (method !== 'GET' && body !== undefined) {
    options.headers = { 'content-type': 'application/json' }
    options.body = JSON.stringify(body)
  }
  const result = await fixture.json(path, options)
  return { status: result.status, payload: result.payload }
}

async function poll(run, message, { timeout = 8000, interval = 150 } = {}) {
  const deadline = Date.now() + timeout
  let last = null
  while (Date.now() < deadline) {
    last = await run()
    if (last) return last
    await sleep(interval)
  }
  throw new Error(`等待超时：${message}`)
}

async function openPage(browser, fixture, pageId) {
  await browser.goto(`${fixture.origin}/`)
  await browser.wait('#view', 12000)
  await browser.evaluate(`(() => { const card = document.querySelector('[data-lib-path]'); if (card) card.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true })()`)
  await browser.wait('#tabs .tab[data-view]', 12000)
  await browser.click(`#tabs .tab[data-view="${pageId}"]`)
  await browser.wait('#view', 12000)
}

const step = (log, name, extra) => { log.push(extra ? `${name}：${extra}` : name) }

/** 通用冒烟：页签能打开、主区有内容、无页面脚本错误。 */
async function smokeFlow(browser, fixture, pageId, log) {
  await openPage(browser, fixture, pageId)
  step(log, '打开页签', pageId)
  const size = await browser.evaluate(`(() => { const el = document.querySelector('#view'); if (!el) return 0; const r = el.getBoundingClientRect(); return Math.round(r.width) * Math.round(r.height) })()`)
  if (!size) throw new Error('主区无尺寸')
  step(log, '主区渲染', `${size}px²`)
  const text = await browser.evaluate(`(document.querySelector('#view')?.innerText || '').trim().length`)
  if (text < 2) throw new Error('主区没有文本内容')
  step(log, '主区文本', `${text} 字`)
}

/** 正文：块编辑 → 失焦保存 → 回读落盘 → 变更日志留痕 → 还原。 */
async function chaptersFlow(browser, fixture, log) {
  const file = '正文/001-第一回 张天师祈禳瘟疫.md'
  const query = `/api/chapter?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent(file)}`
  const before = await httpJson(fixture, 'GET', query)
  if (before.status !== 200 || typeof before.payload?.text !== 'string') throw new Error(`读原稿失败：${before.status}`)
  const marker = `【验收标记 ${Date.now()}】`
  try {
    await openPage(browser, fixture, 'chapters')
    await browser.wait('.doc-block[data-block]', 10000)
    step(log, '打开正文')
    const blockCount = await browser.evaluate(`document.querySelectorAll('.doc-block[data-block]').length`)
    step(log, '文本块', `${blockCount} 块`)
    await browser.evaluate(`(() => {
      const el = document.querySelector('.doc-block[data-block="0"]')
      el.focus()
      el.innerText = el.innerText + ${JSON.stringify(marker)}
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      el.blur()
      return true
    })()`)
    step(log, '编辑第 1 块并失焦')
    await poll(async () => {
      const current = await httpJson(fixture, 'GET', query)
      return current.payload?.text?.includes(marker) ? current : null
    }, '正文落盘含验收标记')
    step(log, '回读正文', '标记已落盘')
    const logResult = await httpJson(fixture, 'GET', `/api/log?root=${encodeURIComponent(fixture.root)}&module=${encodeURIComponent('正文')}`)
    if (logResult.status !== 200) throw new Error(`读变更日志失败：${logResult.status}`)
    if (!JSON.stringify(logResult.payload).includes(marker)) throw new Error('变更日志里没有本次编辑的 diff')
    step(log, '变更日志', 'diff 留痕')
  } finally {
    const restore = await httpJson(fixture, 'PUT', '/api/chapter', { root: fixture.root, file, text: before.payload.text })
    if (restore.status !== 200) step(log, '还原失败', `HTTP ${restore.status}`)
    else step(log, '还原原稿')
  }
}

/** 正文右栏：竖排导航切卡、收起让位、再展开。 */
async function chaptersRailFlow(browser, fixture, log) {
  await openPage(browser, fixture, 'chapters')
  await browser.wait('#view .rail-nav', 12000)
  const items = await browser.evaluate("document.querySelectorAll('#view .rail-nav-item').length")
  if (items < 3) throw new Error(`右栏导航项过少：${items}`)
  step(log, '右栏导航', `${items} 项`)
  for (const [id, label] of [['rail-files', '文件'], ['rail-changelog', '修改']]) {
    const selector = `#view [data-rail-go="${id}"]`
    const exists = await browser.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)
    if (!exists) continue
    await browser.click(`#view [data-rail-go="${id}"]`)
    await browser.wait(`#view .rail-body[data-rail-card="${id}"]`, 8000)
    step(log, '切换右栏', label)
  }
  const beforeW = await browser.evaluate("document.querySelector('#view .chapter-editor-col').getBoundingClientRect().width")
  await browser.click('#view [data-action="rail-collapse"]')
  await new Promise((r) => setTimeout(r, 500))
  const afterW = await browser.evaluate("document.querySelector('#view .chapter-editor-col').getBoundingClientRect().width")
  if (!(afterW > beforeW + 40)) throw new Error(`收起右栏后正文没让位：${Math.round(beforeW)}→${Math.round(afterW)}`)
  step(log, '收起右栏', `${Math.round(beforeW)} → ${Math.round(afterW)} px`)
  await browser.click('#view .rail-nav-expand')
  await new Promise((r) => setTimeout(r, 400))
  const reopened = await browser.evaluate("document.querySelector('#analyze-panel')?.classList.contains('open')")
  if (!reopened) throw new Error('折叠后点展开键没打开右栏')
}

/** 正文窄屏预算：1024 下正文列 ≥420px 且无横向溢出；1440 下 ≥600px。 */
async function chaptersNarrowFlow(browser, fixture, log) {
  const width = async () => browser.evaluate("document.querySelector('#view .chapter-editor-col')?.getBoundingClientRect().width || 0")
  await browser.setViewport(1024, 760)
  try {
    await openPage(browser, fixture, 'chapters')
    await browser.wait('#view .chapter-editor-col', 12000)
    await new Promise((r) => setTimeout(r, 400))
    const narrow = await width()
    if (narrow < 420) throw new Error(`1024 下正文列只有 ${Math.round(narrow)}px（要求 ≥420）`)
    const overflow = await browser.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    if (overflow > 1) throw new Error(`出现横向溢出：${overflow}px`)
    step(log, '1024 正文列', `${Math.round(narrow)} px`)
    await browser.setViewport(1440, 900)
    await new Promise((r) => setTimeout(r, 400))
    const wide = await width()
    if (wide < 600) throw new Error(`1440 下正文列只有 ${Math.round(wide)}px（要求 ≥600）`)
    step(log, '1440 正文列', `${Math.round(wide)} px`)
  } finally {
    await browser.setViewport(1440, 900)
  }
}

/** 智能分析四模块：点评 / OOC（按角色隔离）/ 剧情提案与权限（OS-269 起四 tab 共用 .an-card）。 */
async function analysisModulesFlow(browser, fixture, log) {
  await openPage(browser, fixture, 'chapters')
  await browser.wait('#view .rail-nav', 12000)
  await browser.click('#view [data-rail-go="rail-analysis"]')
  await browser.wait('#view .an-tabs', 9000)
  await browser.click('#view [data-action="an-tab"][data-tab="editor"]')
  await browser.click('#view [data-action="an-editor-run"]')
  await browser.wait('#view .editor-pane .an-card, #view .editor-pane .an-result', 12000)
  const editorCard = await browser.evaluate("(() => { const card = document.querySelector('#view .editor-pane .an-card'); if (card) return { kind: 'annotation', text: card.querySelector('.an-title')?.textContent || '', module: card.dataset.module || '' }; const head = document.querySelector('#view .editor-pane .an-result-head'); return { kind: 'legacy', text: head?.textContent || '', module: '' } })()")
  if (editorCard.kind === 'annotation' && editorCard.module !== 'editor') throw new Error('点评卡应带 module=editor，实际 ' + editorCard.module)
  step(log, '点评', editorCard.text)
  // OS-269：dismiss 必须落库（刷新不复活）——点「忽略」再回读状态
  const fingerprint = await browser.evaluate("(() => document.querySelector('#view .editor-pane [data-action=\"an-dismiss\"]')?.dataset.fingerprint || '')()")
  if (fingerprint) {
    await browser.click('#view .editor-pane [data-action="an-dismiss"]')
    await new Promise((r) => setTimeout(r, 800))
    const saved = await httpJson(fixture, 'GET', `/api/analysis/state?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent('正文/001-第一回 张天师祈禳瘟疫.md')}`)
    if (!saved.payload?.dismissed?.[fingerprint]) throw new Error('dismiss 没有落库：' + JSON.stringify(saved.payload?.dismissed))
    step(log, '忽略落库', fingerprint.slice(0, 24))
  }
  await browser.click('#view [data-action="an-tab"][data-tab="ooc"]')
  await browser.wait('#view .ooc-row', 10000)
  await browser.click('#view .ooc-row')
  await browser.click('#view [data-action="an-ooc-run"]')
  await browser.wait('#view .ooc-check .an-result', 12000)
  const marked = await browser.evaluate("[...document.querySelectorAll('#view .ooc-row')].filter((el) => el.textContent.includes('已检测')).length")
  if (marked !== 1) throw new Error('OOC 只应标记被选中的 1 个角色，实际 ' + marked)
  step(log, 'OOC', '1 个角色被检测')
  await browser.click('#view [data-action="an-tab"][data-tab="plot"]')
  await browser.click('#view [data-action="an-plot-run"]')
  await browser.wait('#view .an-proposal', 12000)
  await browser.click('#view [data-action="an-perm"][data-perm="merge"]')
  await browser.wait('#view .an-merge', 6000)
  // OS-269：剧情状态必须是提案形状（kind:'proposal'），不得存整章正文 base
  const plotState = await httpJson(fixture, 'GET', `/api/analysis/state?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent('正文/001-第一回 张天师祈禳瘟疫.md')}`)
  const plot = plotState.payload?.state?.modules?.plot
  if (plot && plot.kind !== 'proposal') throw new Error('剧情结果不是提案形状：' + JSON.stringify(plot).slice(0, 160))
  if (plot && plot.base) throw new Error('剧情状态仍存整章 base')
  step(log, '剧情', '提案可复制，合入需确认')
}

/** 右栏其余三卡：分析 KPI 2x2 / 文件列表有行 / 修改卡有空态不塌缩。 */
async function railCardsFlow(browser, fixture, log) {
  await openPage(browser, fixture, 'chapters')
  await browser.wait('#view .rail-nav', 12000)
  await browser.click('#view [data-rail-go="rail-analysis"]')
  await browser.wait('#view .analyze-kpis', 8000)
  await new Promise((r) => setTimeout(r, 400))
  const kpi = await browser.evaluate("(() => { const el = document.querySelector('#view .analyze-kpis'); const cs = getComputedStyle(el); return { n: el.children.length, cols: cs.gridTemplateColumns.split(' ').length } })()")
  if (kpi.n !== 4) throw new Error('分析 KPI 应为 4 项，实际 ' + kpi.n)
  if (kpi.cols !== 2) throw new Error('KPI 应为两列，实际 ' + kpi.cols)
  step(log, '分析', '4 个 KPI / 2 列')
  await browser.click('#view [data-rail-go="rail-files"]')
  await browser.wait('#view .ct-row, #view .ch-row', 8000)
  const rows = await browser.evaluate("document.querySelectorAll('#view .ct-row, #view .ch-row').length")
  if (rows < 1) throw new Error('文件卡没有条目')
  step(log, '文件', rows + ' 行')
  await browser.click('#view [data-rail-go="rail-changelog"]')
  await new Promise((r) => setTimeout(r, 600))
  const text = await browser.evaluate("document.querySelector('#analyze-panel .rail-body')?.textContent.trim() || ''")
  if (!text) throw new Error('修改卡是空的——空态没有兜底文案')
  step(log, '修改', text.slice(0, 12))
}

/** 世界书「截止当前」：第1章只出全局知识＋首章人物，深层真相不剧透；切全局后可见。 */
async function worldbookScopeFlow(browser, fixture, log) {
  await openPage(browser, fixture, 'chapters')
  await browser.wait('#view .rail-nav', 12000)
  await browser.click('#view [data-rail-go="rail-worldbook"]')
  await browser.wait('#view .wb-shelf', 10000)
  await new Promise((r) => setTimeout(r, 700))
  const names = () => browser.evaluate("[...document.querySelectorAll('#view .wb-tile-name')].map((el) => el.textContent)")
  const at1 = await names()
  if (!at1.includes('洪信')) throw new Error(`第1章看不到首章人物洪信：${at1.join('/')}`)
  if (at1.includes('宋江')) throw new Error('第1章出现了宋江（首次出现在第18章）——截止当前没生效')
  if (at1.includes('招安之争')) throw new Error('第1章出现了招安之争（第71章）——深层真相提前暴露')
  step(log, '截止当前', `${at1.length} 条：${at1.slice(0, 4).join('、')}`)
  await browser.click('#view [data-action="wb-scope"]')
  await new Promise((r) => setTimeout(r, 1300))
  const all = await names()
  if (!all.includes('宋江')) throw new Error('切到「全局」后仍看不到宋江')
  if (!all.includes('招安之争')) throw new Error('切到「全局」后看不到后段事件')
  step(log, '全局', `${all.length} 条，宋江/招安之争可见`)
}

/** 习惯：表单输入 → 点保存按钮 → 回读落盘 → 还原。 */
async function habitsFlow(browser, fixture, log) {
  const query = `/api/habits?root=${encodeURIComponent(fixture.root)}`
  const before = await httpJson(fixture, 'GET', query)
  const original = before.payload?.habits ?? before.payload
  const marker = `验收标记 ${Date.now()}`
  if (!original || typeof original !== 'object') throw new Error('读习惯表失败')
  try {
    await openPage(browser, fixture, 'habits')
    await browser.wait('#habit-style', 10000)
    step(log, '打开习惯页')
    await browser.type('#habit-style', marker)
    step(log, '填写文风')
    await browser.click('[data-action="habits-save"]')
    step(log, '点保存按钮')
    await poll(async () => {
      const current = await httpJson(fixture, 'GET', query)
      const habits = current.payload?.habits ?? current.payload
      return habits?.style === marker ? habits : null
    }, '习惯表落盘含验收标记')
    step(log, '回读习惯表', 'style 已保存')
  } finally {
    const restore = await httpJson(fixture, 'PUT', '/api/habits', { root: fixture.root, habits: original })
    if (restore.status !== 200) step(log, '还原失败', `HTTP ${restore.status}`)
    else step(log, '还原习惯表')
  }
}

/** 世界书：新建笔记弹层 → 填标题 → 点创建 → 回读索引与笔记正文（临时库，无需还原）。 */
async function worldbookFlow(browser, fixture, log) {
  const title = `验收笔记${Date.now()}`
  const path = `世界书/${title}.md`
  await openPage(browser, fixture, 'worldbook')
  await browser.wait('[data-action="ref-new-note"]', 10000)
  step(log, '打开世界书')
  await browser.click('[data-action="ref-new-note"]')
  await browser.wait('#ref-new-name', 5000)
  step(log, '打开新建笔记弹层')
  await browser.type('#ref-new-name', title)
  step(log, '填写标题', title)
  await browser.click('[data-action="ref-create"][data-kind="note"]')
  step(log, '点「创建」')
  try {
    await poll(async () => {
      const result = await httpJson(fixture, 'GET', `/api/reference?root=${encodeURIComponent(fixture.root)}`)
      return JSON.stringify(result.payload ?? {}).includes(path) ? result.payload : null
    }, '世界书索引出现新条目', { timeout: 4000 })
  } catch {
    const stillOpen = await browser.evaluate(`Boolean(document.querySelector('#ref-new-name'))`)
    const modalError = await browser.evaluate(`document.querySelector('#ref-new-err')?.textContent || ''`)
    throw new Error(`点「创建」后 4s 内索引没有 ${path}（弹层仍开=${stillOpen}${modalError ? `，弹层报错：${modalError}` : ''}）`)
  }
  step(log, '回读索引', '新条目已出现')
  const note = await httpJson(fixture, 'GET', `/api/reference/note?root=${encodeURIComponent(fixture.root)}&path=${encodeURIComponent(path)}`)
  if (note.status !== 200) throw new Error(`回读笔记失败：${note.status}`)
  const body = String(note.payload?.note?.text ?? note.payload?.note?.content ?? note.payload?.text ?? '')
  if (!body.includes(title)) throw new Error('笔记正文不含新建标题')
  step(log, '回读笔记正文', '标题已落盘')
  const stillOpen = await browser.evaluate(`Boolean(document.querySelector('#ref-new-name'))`)
  if (stillOpen) throw new Error('创建成功后弹层没有关闭')
  step(log, '弹层已关闭')

  // 同一模板的「新建标签」必须一起好（OS-256 验收点 4）。
  const tag = `验收标签${Date.now()}`
  await browser.click('[data-action="ref-new-tag"]')
  await browser.wait('#ref-new-name', 5000)
  await browser.type('#ref-new-name', tag)
  await browser.type('#ref-new-desc', '验收用标签描述')
  await browser.click('[data-action="ref-create"][data-kind="tag"]')
  await poll(async () => {
    const result = await httpJson(fixture, 'GET', `/api/reference?root=${encodeURIComponent(fixture.root)}`)
    return JSON.stringify(result.payload ?? {}).includes(`世界书/标签/${tag}.md`) ? result.payload : null
  }, '标签笔记出现', { timeout: 4000 })
  step(log, '新建标签', tag)
}

/** 知识库：全局搜索 → 命中带库身份 → 点开命中读原文（RAG 链路的前端可交互面）。 */
async function knowledgeBaseFlow(browser, fixture, log) {
  await openPage(browser, fixture, 'knowledge-base')
  await browser.wait('#view .kb-workspace', 20000)
  step(log, '打开知识库')
  await browser.click('#knowledge-global-search-trigger')
  await browser.wait('#kb-global-query', 8000)
  step(log, '打开全局搜索')
  await browser.evaluate(`(() => {
    const input = document.querySelector('#kb-global-query')
    input.value = '林冲为什么被逼上梁山？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await browser.click('[data-action="kb-search"]')
  await browser.wait('#view .kb-hit', 20000)
  const hitInfo = await browser.evaluate(`(() => {
    const hits = Array.from(document.querySelectorAll('#view .kb-hit'))
    const libraries = new Set(Array.from(document.querySelectorAll('#view [data-kb-hit-library]')).map((node) => node.dataset.kbHitLibrary || ''))
    if (!libraries.size) for (const node of hits) { const ref = node.querySelector?.('[data-kb-hit-library]'); if (ref) libraries.add(ref.dataset.kbHitLibrary || '') }
    return { count: hits.length, libraries: [...libraries].filter(Boolean).length, text: hits[0]?.innerText?.slice(0, 60) || '' }
  })()`)
  if (!hitInfo.count) throw new Error('搜索没有命中')
  step(log, '检索命中', `${hitInfo.count} 条 / ${hitInfo.libraries} 个库`)
  await browser.click('[data-action="kb-open-hit"], .kb-hit-open')
  await browser.wait('#view .kb-document-reader', 15000)
  const reader = await browser.evaluate(`document.querySelector('#view .kb-document-reader')?.innerText?.trim().length || 0`)
  if (reader < 10) throw new Error('打开命中后原文为空')
  step(log, '打开命中原文', `${reader} 字`)
}

/** 产物与版本：最近修改 → 版本时间线 → diff（先写两次，制造真实版本）。 */
async function artifactsFlow(browser, fixture, log) {
  const file = '正文/001-第一回 张天师祈禳瘟疫.md'
  const query = `/api/chapter?root=${encodeURIComponent(fixture.root)}&file=${encodeURIComponent(file)}`
  const before = await httpJson(fixture, 'GET', query)
  const base = before.payload?.text ?? ''
  try {
    for (const suffix of ['产物流程一', '产物流程二']) {
      await httpJson(fixture, 'PUT', '/api/chapter', { root: fixture.root, file, text: `${base}\n\n${suffix}\n` })
    }
    // 多格式样本先落盘，首屏盘点就能看到（HTML 沙箱 iframe；doc 类只说明不渲染）。
    await writeFile(join(fixture.root, '预览样本.html'), '<h1>HTML 静态预览</h1><p>只读</p>')
    await writeFile(join(fixture.root, '样例.doc'), 'not-a-real-doc')
    step(log, '制造两次修改')
    await openPage(browser, fixture, 'artifacts')
    await browser.wait('#view .artifact-group', 15000)
    step(log, '打开产物与版本')
    await browser.wait('#view [data-action="artifact-preview"]', 8000)
    await browser.click('#view [data-action="artifact-preview"]')
    await browser.wait('#view [data-action="artifact-version-open"]', 15000)
    const versions = await browser.evaluate(`document.querySelectorAll('#view [data-action="artifact-version-open"]').length`)
    if (!versions) throw new Error('版本时间线没有版本行')
    step(log, '选中文件', `${versions} 个版本`)
    const md = await browser.evaluate(`document.querySelectorAll('#view .md-preview h1, #view .md-preview p').length`)
    if (!md) throw new Error('markdown 没有原生渲染')
    await browser.click('#view [data-action="artifact-version-open"]')
    await browser.wait('#view .artifact-pane .diff-view .diff-line', 8000)
    const diff = await browser.evaluate(`document.querySelectorAll('#view .artifact-pane .diff-line.add').length`)
    if (diff < 1) throw new Error('diff 没有新增行（绿加）')
    step(log, '版本详情页签与渲染预览', `${diff} 行新增 · 预览 ${md} 个块`)
    const restores = await browser.evaluate(`document.querySelectorAll('#view .version-row-wrap [data-action="artifact-version-restore"]').length`)
    if (!restores) throw new Error('版本行没有立刻回退入口')
    await browser.click('#view .pane-tab[data-tab="preview"]')

    // 多格式：HTML 走沙箱 iframe；doc 类只说明不渲染（都不实时编辑）。
    await browser.wait('#view [data-file="预览样本.html"]', 15000)
    await browser.click('#view [data-file="预览样本.html"]')
    await browser.wait('#view iframe.artifact-frame', 10000)
    const srcdoc = await browser.evaluate(`document.querySelector('#view iframe.artifact-frame')?.getAttribute('srcdoc') || ''`)
    if (!srcdoc.includes('HTML 静态预览')) throw new Error('HTML 未按 iframe 渲染')
    step(log, 'HTML 预览', 'iframe 沙箱')
    await browser.wait('#view [data-file="样例.doc"]', 8000)
    await browser.click('#view [data-file="样例.doc"]')
    await browser.wait('#view .artifact-doc, #view .artifact-doc-note', 8000)
    const docHint = await browser.evaluate(`document.querySelector('#view .artifact-doc, #view .artifact-doc-note')?.innerText || ''`)
    if (!/只读预览|不在页面里渲染/u.test(docHint)) throw new Error('doc 类没有给出可读预览或说明')
    step(log, 'doc 类预览', '只说明不渲染')
  } finally {
    if (base) await httpJson(fixture, 'PUT', '/api/chapter', { root: fixture.root, file, text: base })
  }
}

/** 模块 → 交互 flow。没登记的模块＝未编列，报告如实标注。 */
export const UI_FLOWS = Object.freeze({
  chapters: [
    { id: 'edit-save-undo', title: '块编辑→失焦保存→回读→日志留痕→还原', page: 'chapters', run: chaptersFlow },
    { id: 'rail-tabs', title: '右栏导航切卡→收起让位→再展开', page: 'chapters', run: chaptersRailFlow },
    { id: 'narrow-layout', title: '1024/1440 正文列宽度预算与横向溢出', page: 'chapters', run: chaptersNarrowFlow },
    { id: 'analysis-modules', title: '智能分析：点评/OOC 隔离/剧情权限', page: 'chapters', run: analysisModulesFlow },
    { id: 'rail-cards', title: '分析/文件/修改三卡：KPI 2x2、列表、空态', page: 'chapters', run: railCardsFlow },
    { id: 'worldbook-scope', title: '世界书截止当前→首章不剧透→切全局可见', page: 'chapters', run: worldbookScopeFlow }
  ],
  habits: [{ id: 'form-save-button', title: '表单输入→保存按钮→回读落盘→还原', page: 'habits', run: habitsFlow }],
  worldbook: [{ id: 'create-note', title: '新建笔记弹层→填标题→点创建→回读索引与正文', page: 'worldbook', run: worldbookFlow }],
  'knowledge-base': [{ id: 'search-open', title: '全局检索→命中带库身份→打开原文', page: 'knowledge-base', run: knowledgeBaseFlow }],
  artifacts: [{ id: 'version-diff', title: '选中文件→版本时间线→查看 diff', page: 'artifacts', run: artifactsFlow }]
})

/** 只做冒烟的页签（有 tab 槽即可打开，不含编辑动作）。 */
export function smokePagesFor(manifest) {
  return (manifest.slots ?? []).filter((slot) => slot.slot === 'tab').map((slot) => slot.page)
}

export async function runUiFor(manifest, { browser, fixture, outDir }) {
  const flows = UI_FLOWS[manifest.id] ?? []
  const pages = smokePagesFor(manifest)
  const report = { level: 'none', flows: [], screenshots: [] }
  if (!pages.length && !flows.length) return report
  await mkdir(outDir, { recursive: true })
  if (!flows.length) {
    const log = []
    try {
      await smokeFlow(browser, fixture, pages[0], log)
      report.level = 'smoke'
      report.flows.push({ id: 'open', title: `打开「${pages[0]}」页签`, ok: true, steps: log })
    } catch (error) {
      report.level = 'smoke'
      report.flows.push({ id: 'open', title: `打开「${pages[0]}」页签`, ok: false, steps: log, error: String(error?.message ?? error) })
    }
    report.screenshots.push(await shoot(browser, outDir, `${manifest.id}-open`))
    report.errors = browser.pageErrors.slice()
    return report
  }
  for (const flow of flows) {
    const log = []
    const item = { id: flow.id, title: flow.title, ok: false, steps: log }
    try {
      await flow.run(browser, fixture, log)
      item.ok = true
    } catch (error) {
      item.error = String(error?.message ?? error)
    }
    if (browser.pageErrors.length) { item.ok = false; item.error = item.error ?? `页面脚本异常：${browser.pageErrors[0]}` }
    item.screenshot = await shoot(browser, outDir, `${manifest.id}-${flow.id}`)
    report.screenshots.push(item.screenshot)
    report.flows.push(item)
  }
  report.level = 'interaction'
  return report
}

async function shoot(browser, outDir, name) {
  try {
    const file = join(outDir, `${name}.png`)
    await writeFile(file, await browser.screenshot())
    return file
  } catch {
    return null
  }
}
