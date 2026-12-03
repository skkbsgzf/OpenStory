/**
 * 右栏插件注册表（OS-253）——所有工作面面板的唯一去处。
 *
 * 作者口径（2026-11-30）：
 *   · 「所有模块统一放右边」——左栏不再挂任何面板；
 *   · 右栏是**竖排按钮列 + tab 切换**：每个插件一枚按钮，同一时刻只显示一个前端；
 *   · 最下方一枚设置键，可编辑插件启用与顺序。
 *
 * 为什么住 views/：app.js 只许接线（OS-143），插件的 label/order/可见范围都是视图细节。
 *
 * 命名纪律（S2.12）：插件 id **不得与页签 id 同名**，否则门禁会把它当成「前端第二份页签清单」。
 * 所以一律 `rail-*` 前缀，页面范围只通过 `scope` 的语义值（'prose' / 'script'）间接表达。
 *
 * 每项：{ id, label, short?, hint, order, badge?, forms?, scope?, render }
 *   · label：设置面板与内容区标题用的全名；
 *   · short：竖排按钮列里的短名（列宽 56px，全名放不下）；
 *   · forms：绑库形态（novel/short/script）；scope：'prose'（三种写作面）或 'script'（仅剧本）；
 *   · badge：按钮角标（可选，显示条数/节点数这类）。
 */
const ICONS = Object.freeze({
  analysis: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 11.5 6 7.5l2.5 2.5L13.5 4"/><path d="M2.5 13.5h11"/></svg>',
  toc: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3 4.2h10M3 8h10M3 11.8h6.5"/></svg>',
  cast: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="2.2"/><path d="M2.6 13c.4-2.1 1.8-3.2 3.4-3.2s3 1.1 3.4 3.2"/><circle cx="11.4" cy="5.4" r="1.7"/><path d="M9.6 12.6c.3-1.5 1.1-2.3 2.2-2.3 1 0 1.8.8 2.1 2.3"/></svg>',
  graph: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="4" cy="4.5" r="1.7"/><circle cx="12" cy="4.5" r="1.7"/><circle cx="8" cy="12" r="1.7"/><path d="M5.4 5.6 6.9 10.6M10.6 5.6 9.1 10.6M5.7 4.5h4.6"/></svg>',
  summary: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><rect x="3" y="2.5" width="10" height="11" rx="1.6"/><path d="M5.4 6h5.2M5.4 8.6h5.2M5.4 11.2h3.2"/></svg>',
  files: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3.5h10v9H3z"/><path d="M3 6.2h10M6 3.5v9"/></svg>',
  outline: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.5" width="10" height="11" rx="1.6"/><path d="M5.6 10.6l1.5 1.5 3.1-3.4"/></svg>',
  changelog: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5v3h3"/><path d="M3.4 7.4A5 5 0 1 1 4.2 11"/><path d="M8 5.4v3l2 1.2"/></svg>'
})

export function createRailCards({ analyzePanelHtml, analysisHubHtml = () => '', refModuleBodyHtml, outlineHtml = () => '', filesHtml = () => '', worldbookHtml = () => '', factHtml = () => '' }) {
  return Object.freeze([
    { id: 'rail-analysis', label: '分析', short: '分析', icon: ICONS.analysis, hint: '本章统计/节奏/情绪/文风', order: 10, render: () => analysisHubHtml() || analyzePanelHtml() },
    { id: 'rail-files', label: '文件', short: '文件', icon: ICONS.files, hint: '当前体裁的文件：新建/切换', order: 5, noFile: true, render: () => filesHtml() },
    { id: 'rail-outline', label: '大纲', short: '大纲', icon: ICONS.outline, hint: '作者大纲：加/改/看', order: 15, noFile: true, render: () => outlineHtml() },

    { id: 'rail-worldbook', label: '世界书', short: '世界书', icon: ICONS.graph, hint: '条目/关系/检索', order: 30, noFile: true, render: () => worldbookHtml() },
    { id: 'rail-fact', label: '事实', short: '事实', icon: ICONS.summary, hint: '本章增量回写／待采纳卡', order: 25, noFile: true, render: () => factHtml() },
    { id: 'rail-changelog', label: '本模块修改', short: '修改', icon: ICONS.changelog, hint: '每次保存的 diff 与时间', order: 50, render: () => refModuleBodyHtml('changelog') || '<div class="rail-note">还没有修改记录：保存一次正文后，这里会出现 diff 与时间。</div>' }
  ])
}
