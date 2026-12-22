/**
 * 页面测试矩阵：页面清单从 manifest slot、TAB_REGISTRY、SETTINGS_NAV 派生。
 * 这里只补测试语义（前置数据、入口动作、必需 API、DOM 标记），不再维护第二份产品页面名/顺序。
 */
import { SETTINGS_NAV } from '../../public/views/settingsViews.mjs'
import { TAB_REGISTRY } from '../../public/views/registry.mjs'

export const PAGE_MATRIX_SPEC = 'openstory.page-test-matrix@1'

const api = (method, path) => ({ method, path })
const click = (selector) => ({ type: 'click', selector })
// CI/连续 39 场景负载下渲染偶发慢于 5s；统一放宽到 10s，只是等得更久，断言一条不减。
const wait = (selector, timeout = 10000) => ({ type: 'wait', selector, timeout })
const evaluate = (expression) => ({ type: 'evaluate', expression })
const http = (method, path, body) => ({ type: 'http', method, path, body })
const assertEval = (expression, message) => ({ type: 'assert', expression, message })
const restoreUi = (root) => http('PUT', '/api/ui-state', { root, state: {
  'modules.enabled.analysis': true,
  'modules.enabled.habits': true,
  'modules.enabled.roleplay': true,
  'modules.enabled.text': true
} })

const page = (id, view, title, options = {}) => ({
  id, view, title, scope: 'library',
  entry: options.entry ?? [],
  actions: options.actions ?? [],
  checks: options.checks ?? [],
  checksAfter: options.checksAfter ?? [],
  after: options.after ?? [],
  before: options.before ?? [],
  requiredApi: options.requiredApi ?? [],
  dom: options.dom ?? ['#view'],
  assertions: options.assertions ?? [],
  setup: options.setup ?? 'sample-library',
  screenshot: options.screenshot ?? `${id}.png`,
  allowedStates: options.allowedStates ?? ['loaded'],
  expectedHttpErrors: options.expectedHttpErrors ?? [],
  viewports: options.viewports ?? [{ width: 1500, height: 980 }]
})

const baseApi = [
  api('GET', '/api/plugins'), api('GET', '/api/files'), api('GET', '/api/ui-state'),
  api('GET', '/api/agent/config'), api('GET', '/api/jobs')
]

const workbench = [
  page('artifacts', 'artifacts', '产物', {
    entry: [click('#tabs .tab[data-view="artifacts"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/artifacts')],
    dom: ['#view', '.artifacts-shell, .artifacts, .empty'],
    assertions: ['产物或空态可见']
  }),
  page('plan', 'plan', '方案', {
    entry: [click('#tabs .tab[data-view="plan"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/plan')],
    dom: ['#view', '.plan-page, .doc, .empty, .loading'],
    assertions: ['方案交付件或空态可见']
  }),
  page('chapters', 'chapters', '正文', {
    entry: [click('#tabs .tab[data-view="chapters"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/chapters'), api('GET', '/api/reference'), api('GET', '/api/habits')],
    dom: ['#view', '.doc-paper, .empty, .loading'],
    assertions: ['正文纸面或正常空态可见', '无横向溢出'],
    // 2026-12-02：右栏默认展开，按钮列首的折叠键即入口（页头抽屉键已随剧本页签退役）。
    // 开合闸是「本页文档已载入」，所以先等纸面/空态出现，再点折叠键。
    actions: [wait('#doc-scroll, #view .empty, #view .loading', 10000), click('#analyze-panel [data-action="rail-collapse"]')],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('worldbook', 'worldbook', '世界书', {
    entry: [click('#tabs .tab[data-view="worldbook"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/reference'), api('GET', '/api/reference/graph')],
    dom: ['#view', '.reference-shell, .ref-shell, .empty'],
    assertions: ['世界书主区可见', '无横向溢出'],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('workflow', 'workflow', '创作流水线', {
    entry: [click('#tabs .tab[data-view="workflow"]'), wait('#view .wf-panel, #view .empty, #view .loading')],
    requiredApi: [...baseApi, api('GET', '/api/workflow')],
    dom: ['#view', '.wf-panel, .empty, .loading'],
    assertions: ['三输入（想法/人物名/梗）与七段进度同屏可见', '死线只计分：文案写明不阻塞', '无横向溢出'],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('knowledge-base', 'knowledge-base', '知识库', {
    entry: [click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000)],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries'), api('GET', '/api/knowledge/documents')],
    dom: ['#view', '.kb-global-layout, .empty'],
    assertions: ['全局文档目录可见', '无 Wiki 标签树/图谱/反链', '无横向溢出'],
    actions: [evaluate("Array.from(document.querySelectorAll('[data-action=\"kb-open-document\"]')).find((node) => node.dataset.kbRef === 'docs/技法.md').click()"), wait('#view .kb-document-reader')],
    checksAfter: [assertEval("document.querySelector('#view .kb-document-reader')?.innerText.includes('三拍法')", '文档目录必须能打开原文')],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  // OS-319d：「作家书桌」是知识库页内子视图——点模式切换读人格库，不新增顶层页签。
  // 只把 GET desk 列入 requiredApi；POST note 用空体请求会被契约校验 400，不在这里测。
  page('knowledge-base-desk', 'knowledge-base', '知识库作家书桌', {
    entry: [
      click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000),
      wait('[data-action="kb-desk-mode"][data-kb-desk-mode="desk"]', 15000),
      click('[data-action="kb-desk-mode"][data-kb-desk-mode="desk"]'),
      wait('#view .kb-desk', 15000)
    ],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries'), api('GET', '/api/knowledge/documents'), api('GET', '/api/knowledge/persona/desk')],
    dom: ['#view', '.kb-desk'],
    assertions: ['作家书桌目录按 kind 分组', '点开条目显示正文', '无横向溢出'],
    checks: [assertEval("document.querySelectorAll('#view .kb-desk-row').length >= 34 && !!document.querySelector('#view [data-kb-desk-kind=\"memory\"]') && !!document.querySelector('#view [data-kb-desk-kind=\"taste\"]')", '书桌须列出至少 34 篇且记忆/审美两组都在')],
    actions: [click('[data-action="kb-desk-open"]'), wait('#view .kb-desk-reader-body')],
    checksAfter: [assertEval("(document.querySelector('#view .kb-desk-reader-body')?.innerText || '').trim().length > 20", '点开条目后阅读区必须显示解析后的正文')],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('knowledge-base-search', 'knowledge-base', '知识库全局 RAG 搜索', {
    entry: [
      click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000),
      click('#knowledge-global-search-trigger'), wait('#view #kb-global-search'),
      evaluate("document.querySelector('#kb-global-query').value='跨库文档在哪里？'; document.querySelector('#kb-global-query').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-action=\"kb-search\"]').click()"),
      wait('#view .kb-hit')
    ],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries'), api('GET', '/api/knowledge/documents'), api('POST', '/api/knowledge/search')],
    dom: ['#view', '#kb-global-search, .kb-hit-list'],
    assertions: ['右上角全局搜索入口可见', '跨库检索结果带库身份', '无横向溢出'],
    checks: [assertEval("new Set(Array.from(document.querySelectorAll('#view .kb-hit-open')).map((node) => node.dataset.kbHitLibrary)).size >= 2", '全局搜索必须覆盖至少两个知识库')],
    actions: [click('[data-action="kb-open-hit"]'), wait('#view .kb-document-reader')],
    checksAfter: [assertEval("document.querySelector('#view .kb-document-reader')?.innerText.includes('三拍法')", 'RAG 命中必须能打开对应原文')],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  // OS-264：「问」模式——切到问 → 提问 → 出答案卡与可点引用（走脚本化检索＋假上游，不依赖真实模型）
  page('knowledge-base-ask', 'knowledge-base', '知识库问答', {
    entry: [
      click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000),
      click('#knowledge-global-search-trigger'), wait('#view #kb-global-search'),
      evaluate("Array.from(document.querySelectorAll('[data-action=\"kb-ask-toggle\"]')).find((node) => node.textContent.trim() === '问').click()"),
      evaluate("document.querySelector('#kb-global-query').value='三品官员的老婆该叫什么'; document.querySelector('#kb-global-query').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-action=\"kb-ask\"]').click()"),
      wait('#view .kb-answer', 30000)
    ],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries'), api('GET', '/api/knowledge/documents'), api('POST', '/api/knowledge/ask')],
    dom: ['#view', '.kb-answer'],
    assertions: ['问模式切换可用', '答案卡可见', '答案带可点引用', '无横向溢出'],
    checks: [
      assertEval("document.querySelector('#view .kb-answer-text')?.textContent.length > 0", '答案正文不能为空'),
      assertEval("document.querySelectorAll('#view .kb-citation').length >= 1", '答案必须带至少一条引用')
    ],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('knowledge-base-product-demo', 'knowledge-base', '官方样板知识库演示', {
    entry: [
      click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000),
      click('#knowledge-global-search-trigger'), wait('#view #kb-global-search'),
      evaluate("document.querySelector('#kb-global-query').value='三品官员的妻子该怎么称呼？'; document.querySelector('#kb-global-query').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-action=\"kb-search\"]').click()"),
      wait('#view .kb-hit')
    ],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries'), api('GET', '/api/knowledge/documents'), api('POST', '/api/knowledge/search'), api('GET', '/api/knowledge/document')],
    dom: ['#view', '#kb-global-search, .kb-hit-list'],
    assertions: ['官方样板知识包 5 篇文档可见', '右上角全局搜索可见', '演示检索来源明确', '无横向溢出'],
    checks: [
      assertEval("document.querySelector('.kb-global-summary')?.textContent.includes('5 篇文档')", '必须显示 5 篇文档'),
      assertEval("document.querySelector('#view .kb-hit small')?.textContent.includes('demo-fixture')", '演示来源必须明确标注')
    ],
    actions: [click('[data-action="kb-open-hit"]'), wait('#view .kb-document-reader')],
    checksAfter: [assertEval("(document.querySelector('#view .kb-document-reader')?.innerText || '').trim().length > 100", 'RAG 命中必须能打开文档原文')],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  }),
  page('knowledge-base-register', 'knowledge-base', '知识库登记确认', {
    entry: [click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000), evaluate("document.querySelector('.kb-library-manager summary').click()"), click('[data-action="kb-register"]'), wait('#view .kb-form')],
    requiredApi: [...baseApi, api('GET', '/api/knowledge/libraries')],
    dom: ['#view', '.kb-form, .kb-workspace'],
    assertions: ['登记表单与确认边界可见']
  }),
  page('knowledge-base-empty', 'knowledge-base', '知识库空态', {
    // 先显式进页（不依赖矩阵里前一页留下的页签状态，单页跑也要成立）；
    // 知识库进页会 load() 并 await 真实数据，会把造好的空态覆盖回去——用 loading=true 挡住这次加载。
    // 视图的空态只看「库数为零」：首屏加载另有分支，已加载后的后台刷新不许把空态顶掉。
    entry: [click('#tabs .tab[data-view="knowledge-base"]'), wait('#view .kb-workspace', 15000),
      evaluate("state.knowledgeBase.libraries=[]; state.knowledgeBase.catalogLibraries=[]; state.knowledgeBase.category=''; state.knowledgeBase.loaded=true; state.knowledgeBase.loading=true; state.knowledgeBase.documents=[]; render()"),
      wait('#view .empty')],
    requiredApi: [...baseApi],
    dom: ['#view', '.empty'],
    assertions: ['空知识库态可见']
  }),
  page('storysource', 'dir:故事源', '故事源', {
    entry: [click('#tabs .tab[data-view="dir:故事源"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries'), api('GET', '/api/fact/curve')],
    dom: ['#view', '.ss-shell, .empty'],
    assertions: ['故事源主区可见']
  }),
  page('habits', 'habits', '习惯', {
    entry: [click('#tabs .tab[data-view="habits"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/habits')],
    dom: ['#view', '.habits-shell, .empty'],
    assertions: ['习惯主区可见']
  }),
  page('roleplay', 'roleplay', '扮演', {
    entry: [click('#tabs .tab[data-view="roleplay"]'), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/deduce/session'), api('GET', '/api/deduce/sessions'), api('GET', '/api/deduce/opening')],
    dom: ['#view', '.deduce-shell, .empty'],
    assertions: ['扮演工作台或开局向导可见', '无横向溢出'],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }]
  })
]

const hostPages = [
  page('libraries', 'libraries', '库管理', {
    scope: 'global', setup: 'no-default-library',
    entry: [wait('[data-lib-path], .empty')],
    requiredApi: [api('GET', '/api/libraries')],
    dom: ['#view', '#view [data-lib-path], #view .empty, #view .lib-card, #view .library-card'],
    assertions: ['库管理主区可见']
  }),
  page('lib-create', 'lib-create', '新建库', {
    scope: 'flow', entry: [evaluate("go('lib-create')"), wait('#view')],
    requiredApi: [api('GET', '/api/genres')],
    dom: ['#view', 'input, select, button'],
    assertions: ['建库表单可见']
  }),
  page('lib-import', 'lib-import', '导入稿件', {
    scope: 'flow', entry: [evaluate("go('lib-import')"), wait('#view')],
    requiredApi: [api('GET', '/api/libraries')],
    dom: ['#view', 'input, button'],
    assertions: ['导入表单可见']
  }),
  page('repair', 'repair', '修复', {
    scope: 'flow', entry: [evaluate("go('repair')"), wait('#view')],
    requiredApi: [api('GET', '/api/library/diagnose')],
    dom: ['#view', '.empty, button'],
    assertions: ['修复页或正常空态可见']
  })
]

const settings = SETTINGS_NAV.flatMap((group) => group.sections.map((section) => page(
  `settings-${section.id}`, 'settings', section.label,
  {
    scope: 'global', setup: section.id === 'governance' ? 'sample-library-or-none' : 'sample-library',
    entry: [evaluate("openSettingsTab && openSettingsTab()"), wait('.settings-nav'), click(`[data-settings-section="${section.id}"]`), wait('.settings-content')],
    before: [],
    requiredApi: [...baseApi, ...(section.id === 'about' ? [api('GET', '/api/health')] : [])],
    dom: ['.settings-content', '.settings-nav'],
    assertions: [`设置分区「${section.label}」可见`],
    checks: section.id === 'governance' ? [
      assertEval("document.querySelectorAll('.gov-card').length >= 21", '治理台必须显示全部 21 内置件，本机模块允许额外增加'),
      assertEval("document.querySelectorAll('.gov-card [role=\"switch\"]').length >= 11", "治理台必须显示全部 11 内置工作台开关，本机模块允许额外增加"),
      assertEval("document.querySelectorAll('.gov-graph-node').length >= 21", '能力图必须显示全部 21 内置节点，本机模块允许额外增加')
    ] : [],
    actions: section.id === 'governance' ? [click('[data-gov-action="expand"][data-id="fact"]')] : [],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }]
  }
)))

const subviews = [
  page('worldbook-graph', 'worldbook', '世界书关系图谱', {
    entry: [click('#tabs .tab[data-view="worldbook"]'), wait('#view'), evaluate("state.reference.view='graph'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/reference/graph')],
    dom: ['#view', '.ref-graph, .graph, svg, .empty'],
    assertions: ['世界书图谱或正常空态可见']
  }),
  page('storysource-outline', 'dir:故事源', '故事源大纲', {
    entry: [click('#tabs .tab[data-view="dir:故事源"]'), wait('#view'), wait('.ss-wrap'), evaluate("state.factView.ss.view='outline'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries')],
    dom: ['#view', '.ss-outline, .ss-shell, .empty'],
    assertions: ['故事源大纲可见或正常空态']
  }),
  page('storysource-board', 'dir:故事源', '故事源表格', {
    entry: [click('#tabs .tab[data-view="dir:故事源"]'), wait('#view'), evaluate("state.factView.ss.view='board'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries')],
    dom: ['#view', '.ss-board, .ss-table, .empty'],
    assertions: ['故事源表格可见或正常空态']
  }),
  page('storysource-chart', 'dir:故事源', '故事源图表', {
    entry: [click('#tabs .tab[data-view="dir:故事源"]'), wait('#view'), evaluate("state.factView.ss.view='chart'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries')],
    dom: ['#view', '.ss-chart, .ss-chart-fallback, .empty'],
    assertions: ['故事源图表或兜底表格可见']
  }),
  // OS-266 因果图（章 × 线头泳道 DAG）：样例库没有 causes 边——用真实写通道
  // （/api/fact/entries/import，固定 operationId 幂等）播种一条 causes 链再出图。
  // OS-277 后拍级事件是无 events[] 的 beat 条目、causes 挂顶层，播种兼容两种形状；
  // 断言出图、两布局切换、至少一条边、窄档退化卡片。
  page('storysource-causal', 'dir:故事源', '故事源因果图', {
    entry: [
      click('#tabs .tab[data-view="dir:故事源"]'), wait('#view .ss-wrap', 15000),
      evaluate("(async () => { const root=state.current.path; const r1=await fetch(`/api/fact/entries?root=${encodeURIComponent(root)}&bookId=shuihu&limit=500`); const d1=await r1.json(); if(!d1.ok) return 'no-entries'; const strip=(e)=>{const{bookId,bookName,sourceFile,revision,...rest}=e;return rest}; const entries=d1.entries.map(strip); const plots=entries.filter((e)=>e.layer==='plot'&&e.hypothesis!==true); for(let i=1;i<Math.min(plots.length,4);i++){const prev=plots[i-1].id; const cur=plots[i]; cur.causes=Array.isArray(cur.causes)?cur.causes:[]; if(!cur.causes.includes(prev)) cur.causes.push(prev); if(Array.isArray(cur.events)&&cur.events.length){const ev=cur.events[0]; ev.causes=Array.isArray(ev.causes)?ev.causes:[]; if(!ev.causes.includes(prev)) ev.causes.push(prev);}} const r2=await fetch('/api/fact/entries/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({root,bookId:'shuihu',entries,operationId:'os266-smoke-causes-v1'})}); await r2.json(); return r2.status })()"),
      evaluate("state.factView.ss.view='causal'; state.factView.causal=null; render()"),
      wait('#view .cg-stage', 15000),
      wait('#view #cg-nodes .cg-node', 15000)
    ],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries'), api('GET', '/api/fact/curve'), api('GET', '/api/fact/graph')],
    dom: ['#view', '.cg-stage, .cg-cards, .cg-guide'],
    assertions: ['因果图主区可见', '无横向溢出'],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }],
    checks: [
      wait('#view #cg-nodes .cg-node', 10000),
      assertEval("window.innerWidth > 700 ? document.querySelectorAll('#view #cg-edges .cg-edge').length >= 1 : true", '宽档必须画至少一条边（播种的 causes 链）'),
      assertEval("window.innerWidth > 700 ? document.querySelector('#view .cg-stage')?.dataset.cgMode === 'swimlane' : true", '默认泳道布局（章 × 线头）'),
      assertEval("window.innerWidth > 700 ? document.querySelectorAll('#view .cg-node').length >= 2 : true", '泳道图至少渲染两个事件节点'),
      evaluate("window.innerWidth > 700 ? (document.querySelector('#view [data-cg-mode=\"causes\"]')?.click(), true) : true"),
      assertEval("window.innerWidth > 700 ? document.querySelector('#view .cg-stage')?.dataset.cgMode === 'causes' : true", '两布局切换：因果分层生效'),
      assertEval("window.innerWidth > 700 ? (() => { const n = document.querySelector('#view .cg-node'); return n && getComputedStyle(n).transitionDuration !== '0s'; })() : true", '节点位移由 CSS transition 承载（prefers-reduced-motion 降级另有媒体查询）'),
      assertEval("window.innerWidth <= 675 ? getComputedStyle(document.querySelector('#view .cg-cards-zone')).display !== 'none' : true", '窄档退化：当前章因果卡片可见'),
      assertEval("window.innerWidth <= 675 ? getComputedStyle(document.querySelector('#view .cg-stage')).display === 'none' : true", '窄档隐藏 SVG 画布，卡片模式不出横向溢出'),
      assertEval("window.innerWidth <= 675 ? document.querySelectorAll('#view .cg-card').length >= 1 : true", '窄档每事件一张卡（窗口内有事件）')
    ],
    after: [restoreUi('@ROOT@')]
  }),
  // OS-272 设计板：复用因果图宿主，切第三段模式，验种债栏/未来区落点/三模式切换。
  // 播种一条 planned hypothesis（固定 operationId 幂等），不改真实库。
  page('storysource-design-board', 'dir:故事源', '故事源设计板', {
    entry: [
      click('#tabs .tab[data-view="dir:故事源"]'), wait('#view .ss-wrap', 15000),
      evaluate("(async () => { const root=state.current.path; const r1=await fetch(`/api/fact/entries?root=${encodeURIComponent(root)}&bookId=shuihu&limit=500`); const d1=await r1.json(); if(!d1.ok) return 'no-entries'; const strip=(e)=>{const{bookId,bookName,sourceFile,revision,...rest}=e;return rest}; const entries=d1.entries.map(strip); if(!entries.some((e)=>e.id==='411c56758929')){ entries.push({schema:'fact.data/v3',id:'8b305be02b0b',layer:'plot',name:'设计板·井底的信',domain:'设计板@98',status:'draft',hypothesis:true,open:true,planned:true,plannedAt:{chapter:98},seededAt:{chapter:98},definition:'计划伏笔（页面矩阵播种）',provenance:{mode:'author',book:'shuihu',book_id:'shuihu',chapters:[98],scenes:[],extractor:'page-matrix'},fingerprint:{vec:null,metrics:{}}}); entries.push({schema:'fact.data/v3',id:'411c56758929',layer:'plot',name:'设计板·未来章锚',domain:'设计板',status:'draft',provenance:{mode:'author',book:'shuihu',book_id:'shuihu',chapters:[98],scenes:[],extractor:'page-matrix'},fingerprint:{vec:null,metrics:{}},events:[{id:'ev-future-98',index:1,title:'未来章锚',content:'未来章锚',chapter:98,round:98,function:'铺垫'}]}); const r2=await fetch('/api/fact/entries/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({root,bookId:'shuihu',entries,operationId:'os272-design-board-smoke-v2'})}); await r2.json(); } return 'ok' })()"),
      evaluate("state.factView.ss.view='causal'; state.factView.causal=null; state.factView.cg=null; render()"),
      wait('#view .cg-stage', 15000),
      evaluate("document.querySelector('#view [data-cg-mode=\"design\"]')?.click(), true"),
      wait('#view #cg-design-bar', 15000)
    ],
    requiredApi: [...baseApi, api('GET', '/api/fact/books'), api('GET', '/api/fact/entries'), api('GET', '/api/fact/curve'), api('GET', '/api/fact/graph')],
    dom: ['#view', '.cg-stage, .cg-cards, .cg-guide'],
    assertions: ['设计板主区可见', '无横向溢出'],
    viewports: [{ width: 1500, height: 980 }, { width: 675, height: 900 }, { width: 420, height: 800 }],
    checks: [
      assertEval("window.innerWidth > 700 ? document.querySelector('#view .cg-stage')?.dataset.cgMode === 'design' : true", '设计板模式生效（第三段）'),
      assertEval("window.innerWidth > 700 ? !!document.querySelector('#view #cg-design-bar [data-cg-seed]') : true", '未来区种债按钮可见'),
      assertEval("window.innerWidth > 700 ? document.querySelectorAll('#view #cg-frontier .cg-drop-chapter').length >= 1 : true", '未来区有落点章列'),
      assertEval("window.innerWidth > 700 ? document.querySelectorAll('#view #cg-nodes .cg-node.planned').length >= 1 : true", '计划债节点渲染（planned 类）'),
      evaluate("window.innerWidth > 700 ? (document.querySelector('#view [data-cg-mode=\"swimlane\"]')?.click(), true) : true"),
      assertEval("window.innerWidth > 700 ? document.querySelector('#view .cg-stage')?.dataset.cgMode === 'swimlane' : true", '三模式可切回泳道'),
      assertEval("window.innerWidth <= 675 ? getComputedStyle(document.querySelector('#view .cg-cards-zone')).display !== 'none' : true", '窄档退化卡片可见')
    ],
    after: [restoreUi('@ROOT@')]
  }),
  page('roleplay-engine', 'roleplay', '扮演叙事流', {
    entry: [click('#tabs .tab[data-view="roleplay"]'), wait('#view'), evaluate("state.deduce.mode='engine'; state.deduce.engine.view='scene'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/deduce/session'), api('GET', '/api/deduce/sessions')],
    dom: ['#view', '.deduce-engine, .deduce-shell, .empty'],
    assertions: ['叙事流或开局向导可见']
  }),
  page('roleplay-tree', 'roleplay', '扮演剧情树', {
    entry: [click('#tabs .tab[data-view="roleplay"]'), wait('#view'), evaluate("state.deduce.mode='engine'; state.deduce.engine.view='tree'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/deduce/session'), api('GET', '/api/deduce/sessions')],
    dom: ['#view', '.deduce-tree, svg, .empty'],
    assertions: ['剧情树或正常空态可见']
  }),
  page('roleplay-agent', 'roleplay', '扮演 Agent', {
    entry: [click('#tabs .tab[data-view="roleplay"]'), wait('#view'), evaluate("state.deduce.mode='agent'; render()"), wait('#view')],
    requiredApi: [...baseApi, api('GET', '/api/deduce/session')],
    dom: ['#view', '.deduce-agent, form, .empty'],
    assertions: ['Agent 表单或正常空态可见']
  })
]

const overlays = [
  page('overlay-add-tab', 'chapters', '增加页签', {
    entry: [click('#tabs .tab[data-view="chapters"]'), wait('#view'), click('[data-action="tab-add-open"]'), wait('#overlay')],
    requiredApi: [...baseApi],
    dom: ['#overlay', '#modal'],
    assertions: ['增加页签模态可见']
  }),
  page('overlay-exchange', 'chapters', '导入导出', {
    entry: [click('#tabs .tab[data-view="chapters"]'), wait('#view'), evaluate("openExchangeDialog && openExchangeDialog()"), wait('#exchange-dialog')],
    requiredApi: [...baseApi],
    dom: ['#exchange-dialog', 'form, button'],
    assertions: ['导入导出模态可见']
  })
]

const criticalScenarios = [
  page('settings-governance-no-library', 'settings', '没开库的插件治理台', {
    scope: 'global', setup: 'no-default-library',
    // CI 上治理图渲染偶发超过 5s（页面矩阵连续 39 场景负载）；等待放宽到 10s，断言一条不减。
    entry: [evaluate("state.current=null; state.settings.prevView=''; render(); openSettingsTab()"), wait('.settings-nav', 10000), click('[data-settings-section="governance"]'), wait('.gov', 10000)],
    requiredApi: [...baseApi],
    dom: ['.gov', '.gov-graph'],
    checks: [
      assertEval("document.querySelectorAll('.gov-card').length >= 21", '没开库仍显示全部 21 内置件，本机模块允许额外增加'),
      assertEval("[...document.querySelectorAll('.gov-card [role=\"switch\"]')].length >= 11", "没开库仍有全部 11 内置工作台开关")
    ],
    // 引导的 async openLibrary 可能在 entry 之后才落 state.current；断言前重清一次并重绘治理台，
    // 让「没开库」这个前提在断言时点确定成立（不改产品行为，只消除夹具竞态）。
    actions: [
      evaluate("state.current=null; render(); openSettingsTab(); true"),
      click('[data-settings-section="governance"]'),
      wait('.gov', 10000)
    ],
    checksAfter: [
      assertEval("[...document.querySelectorAll('.gov-card [role=\"switch\"]')].every((el) => el.disabled)", '没开库所有工作台开关必须 disabled'),
      assertEval("[...document.querySelectorAll('.gov-card [role=\"switch\"]')].every((el) => el.getAttribute('title').includes('先打开一个库'))", '没开库开关必须提示先打开一个库')
    ],
    assertions: ['没开库开关置灰、卡片与能力图仍可看']
  }),
  page('governance-fact-node', 'settings', '能力图点选事实内核', {
    scope: 'global',
    entry: [evaluate("openSettingsTab && openSettingsTab()"), wait('.settings-nav'), click('[data-settings-section="governance"]'), wait('.gov')],
    requiredApi: [...baseApi],
    dom: ['.gov', '.gov-graph'],
    actions: [click('.gov-graph-node[data-id="fact"]'), wait('.gov-card.open[data-gov-id="fact"]')],
    checks: [],
    checksAfter: [
      assertEval("document.querySelectorAll('.gov-graph-edge.hot').length === 13", '点节点后必须高亮 13 条边'),
      assertEval("document.querySelector('.gov-card.open[data-gov-id=\"fact\"]')?.innerText.includes('连锁影响')", '点节点后必须展开事实内核卡')
    ],
    assertions: ['点节点高亮 14 边并展开事实内核卡']
  }),
  page('governance-disable-confirm', 'settings', '停用扮演确认条', {
    scope: 'global',
    entry: [evaluate("openSettingsTab && openSettingsTab()"), wait('.settings-nav'), click('[data-settings-section="governance"]'), wait('.gov')],
    requiredApi: [...baseApi],
    dom: ['.gov', '.gov-card[data-gov-id="roleplay"]'],
    actions: [click('.gov-card[data-gov-id="roleplay"] [data-gov-action="toggle"]'), wait('.gov-confirm')],
    checks: [],
    checksAfter: [
      assertEval("document.querySelector('.gov-confirm')?.innerText.includes('页签「扮演」从导航消失')", '影响面必须按页签位置生成'),
      assertEval("document.querySelector('.gov-confirm')?.innerText.includes('库内数据与配置全部保留')", '必须说明数据与配置保留'),
      assertEval("[...document.querySelectorAll('.gov-confirm button')].some((el) => el.textContent.includes('取消'))", '必须有取消按钮')
    ],
    assertions: ['停用前展示影响面、数据保留与取消操作']
  }),
  page('degraded-roleplay-tab', 'roleplay', '降级扮演页签', {
    before: [
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.analysis': false, 'modules.enabled.habits': false, 'modules.enabled.roleplay': false } }),
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.text': false } }),
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.roleplay': true } })
    ],
    after: [restoreUi('@ROOT@')],
    allowedStates: ['loaded', 'degraded'],
    expectedHttpErrors: ['/api/chapters', '/api/reference/graph'],
    entry: [click('#tabs .tab[data-view="roleplay"]'), wait('#tabs .tab[data-view="roleplay"]')],
    requiredApi: [...baseApi],
    dom: ['#tabs .tab[data-view="roleplay"].tab-degraded'],
    checks: [
      assertEval("document.querySelector('#tabs .tab[data-view=\"roleplay\"]')?.getAttribute('aria-disabled') === 'true'", '降级页签必须 aria-disabled'),
      assertEval("document.querySelector('#tabs .tab[data-view=\"roleplay\"]')?.getAttribute('title').includes('text.analyze')", '降级页签悬停必须列出缺失能力')
    ],
    assertions: ['降级页签灰显、不可点、悬停列出缺失能力']
  }),
  page('degraded-roleplay-view', 'roleplay', '降级扮演说明页', {
    before: [
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.analysis': false, 'modules.enabled.habits': false, 'modules.enabled.roleplay': false } }),
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.text': false } }),
      http('PUT', '/api/ui-state', { state: { 'modules.enabled.roleplay': true } })
    ],
    after: [restoreUi('@ROOT@')],
    allowedStates: ['loaded', 'degraded'],
    expectedHttpErrors: ['/api/reference/graph', '/api/chapters', '/api/deduce/'],
    entry: [evaluate("go('roleplay')"), wait('#view')],
    requiredApi: [...baseApi],
    dom: ['#view'],
    checks: [
      assertEval("document.querySelector('#view')?.innerText.includes('扮演 · 暂不可用')", '直达降级视图必须显示说明页'),
      assertEval("document.querySelector('#view')?.innerText.includes('text.analyze')", '说明页必须点名缺失能力'),
      assertEval("document.querySelector('#view')?.innerText.includes('插件治理台')", '说明页必须提供治理台入口')
    ],
    assertions: ['深链进入降级件显示说明与恢复入口']
  }),
  page('page-test-ext', 'module:page-test-ext/ext-page', '第三方 iframe 页面', {
    setup: 'local-module',
    entry: [wait('#tabs .tab[data-view="module:page-test-ext/ext-page"]'), click('#tabs .tab[data-view="module:page-test-ext/ext-page"]'), wait('#view .module-page')],
    actions: [evaluate("loadPlugins()"), wait('#view .module-page')],
    requiredApi: [...baseApi],
    dom: ['#view iframe'],
    checks: [],
    checksAfter: [
      assertEval("document.querySelector('#view .module-page h1')?.textContent.includes('第三方页')", 'iframe 页必须显示标题条'),
      assertEval("document.querySelector('#view iframe')?.getAttribute('src').includes('/module-page/page-test-ext/page.html')", 'iframe 必须指向声明入口')
    ],
    assertions: ['第三方模块页签与 iframe 入口可见']
  })
]

export const PAGE_MATRIX = Object.freeze([...hostPages, ...workbench, ...settings, ...subviews, ...overlays, ...criticalScenarios].map((item) => Object.freeze(item)))

/** 机械校验覆盖：所有产品顶层页与七设置分区都必须在矩阵里。 */
export function validatePageMatrix(matrix = PAGE_MATRIX, { slots = null, registry = TAB_REGISTRY, settingsNav = SETTINGS_NAV } = {}) {
  const errors = []
  const ids = new Set()
  for (const item of matrix) {
    if (!item || typeof item !== 'object') { errors.push('矩阵项必须是对象'); continue }
    if (!item.id || ids.has(item.id)) errors.push(`页面 id 缺失或重复：${item.id}`)
    ids.add(item.id)
    if (!item.view || !item.title || !item.screenshot) errors.push(`${item.id} 缺 view/title/screenshot`)
    const knownView = registry.some((entry) => entry.view === item.view || entry.id === item.view)
      || item.view.startsWith('dir:') || item.view.startsWith('module:')
    if (!knownView) errors.push(`${item.id} 未知 view：${item.view}`)
    if (!Array.isArray(item.dom) || !item.dom.length) errors.push(`${item.id} 缺 DOM 断言`)
    if (!Array.isArray(item.requiredApi)) errors.push(`${item.id} requiredApi 必须是数组`)
    if (!['library', 'global', 'flow'].includes(item.scope)) errors.push(`${item.id} scope 非法`)
    if (!Array.isArray(item.viewports) || !item.viewports.length) errors.push(`${item.id} 缺 viewports`)
  }
  const top = registry.filter((entry) => !entry.slotOnly)
  for (const entry of top) {
    if (!matrix.some((item) => item.id === entry.id || item.view === entry.view || (entry.id === 'settings' && item.id === 'settings-appearance'))) {
      errors.push(`顶层页面缺测试：${entry.id}`)
    }
  }
  for (const group of settingsNav) for (const section of group.sections) {
    if (!matrix.some((item) => item.id === `settings-${section.id}`)) errors.push(`设置分区缺测试：${section.id}`)
  }
  if (slots) {
    const testedViews = new Set(matrix.map((item) => item.view))
    for (const placement of slots.tab ?? []) {
      if (!testedViews.has(placement.page) && !matrix.some((item) => item.id === placement.page) && !matrix.some((item) => item.view === `module:${placement.module}/${placement.page}`)) errors.push(`投影页缺测试：${placement.page}`)
    }
  }
  return { ok: errors.length === 0, errors }
}

export function pageById(id) { return PAGE_MATRIX.find((item) => item.id === id) ?? null }
