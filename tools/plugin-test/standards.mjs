/**
 * 插件验收标准（唯一真源）——两段式协议：
 *
 *   ① 注册告知 declare：manifest 自报「我是谁、提供什么、依赖谁」，验收脚本核对
 *      声明面 ↔ 实现面 ↔ 注册表 ↔ 能力图**四处一致**。缺声明＝红，多声明＝红。
 *   ② 标准验收 accept：后端（激活/贡献/端点/隔离）与前端（视图/令牌/设置）分组验收。
 *
 * 本文件只放**标准**（id/阶段/侧/严重度/判定口径/为什么），不放实现；
 * 判定实现在 checks.mjs，调度在 run.mjs。新增一条标准＝这里加一行＋checks 里加函数。
 *
 * 严重度：blocker＝不通过即拒收（exit 1）；warn＝默认只报告，--strict 升级为拒收。
 */

export const PROTOCOL_SPEC = 'openstory-plugin-acceptance@1'

export const PHASES = Object.freeze([
  { id: 'declare', title: '注册告知', summary: '声明面与实现面四处一致（manifest / 注册表 / 能力图 / 依赖闭包）' },
  { id: 'accept', title: '标准验收', summary: '后端（激活·贡献·端点·隔离）＋前端（视图·令牌·设置）＋测试归属' }
])

/** 适用范围：all＝每份 manifest；plugin＝workbench；core＝kernel＋宿主组合面。 */
export const CRITERIA = Object.freeze([
  // ---------- ① 注册告知 ----------
  {
    id: 'D1', phase: 'declare', side: 'contract', severity: 'blocker', applies: 'all',
    title: 'manifest 形状合法',
    rule: 'spec 必须是 openstory-module@2，且通过 validateModuleManifest(stage:C)；bundle 里不得回潮 core 字段'
  },
  {
    id: 'D2', phase: 'declare', side: 'contract', severity: 'blocker', applies: 'all',
    title: '身份字段齐备',
    rule: 'id 与目录名一致、name 非空、version 为 semver；workbench/kernel 必须有 class 与存在的 entry 文件'
  },
  {
    id: 'D3', phase: 'declare', side: 'contract', severity: 'blocker', applies: 'all',
    title: '摘要与内容一致',
    rule: 'MODULE_SOURCES.manifestSha256 必须等于 manifest 文件字节的 sha256（内容改了没重新登记＝红）'
  },
  {
    id: 'D4', phase: 'declare', side: 'backend', severity: 'blocker', applies: 'all',
    title: '后端声明面可解析',
    rule: '独占端点必须在 ENDPOINTS 里且归属唯一；声明的能力必须在能力图里；kernel 能力必须有 MODULE_IMPLEMENTATIONS 实现'
  },
  {
    id: 'D5', phase: 'declare', side: 'frontend', severity: 'blocker', applies: 'all',
    title: '前端声明面自洽',
    rule: 'slots 引用的 page 必须在本模块 pages 里；tab 槽页面必须有内置视图（TAB_REGISTRY render）或 iframe entry 文件存在'
  },
  {
    id: 'D6', phase: 'declare', side: 'contract', severity: 'blocker', applies: 'all',
    title: '依赖闭包可解析',
    rule: 'requires[].id 必须在能力图里，且提供者版本 ≥ min（硬依赖缺失＝红）'
  },

  // ---------- ② 标准验收 · 后端 ----------
  {
    id: 'B1', phase: 'accept', side: 'backend', severity: 'blocker', applies: 'all',
    title: '激活成功',
    rule: '单模块真实执行 entry.activate(context)，必须进入 activated 且 hard requires 全部 resolved'
  },
  {
    id: 'B2', phase: 'accept', side: 'backend', severity: 'blocker', applies: 'all',
    title: '贡献不越声明',
    rule: 'activate 返回的 capabilities/handlers/pages/settingsConsumers 每一项都必须在 manifest 里声明过（未声明＝红）'
  },
  {
    id: 'B3', phase: 'accept', side: 'backend', severity: 'blocker', applies: 'plugin',
    title: '端点 handler 齐备',
    rule: 'manifest 声明的每个独占端点都要有函数 handler；共用端点不登记、也不许认领别人的端点'
  },
  {
    id: 'B4', phase: 'accept', side: 'backend', severity: 'blocker', applies: 'plugin', http: true,
    title: '停用隔离',
    rule: '--http：停用该工作台后，其独占端点必须回 409 MODULE_DISABLED；恢复后必须回落到正常状态'
  },
  {
    id: 'B5', phase: 'accept', side: 'backend', severity: 'blocker', applies: 'plugin', http: true,
    title: '端点 HTTP 存活',
    rule: '--http：独占端点不得 5xx、不得「端点未实现」、不得 404；200 必须过 validateResponse'
  },

  // ---------- ② 标准验收 · 前端 ----------
  {
    id: 'F1', phase: 'accept', side: 'frontend', severity: 'blocker', applies: 'plugin',
    title: '视图实现可解析',
    rule: 'tab 页面声明的 render 名必须在 app.js 或 public/views/*.mjs 里真的定义（注册名悬空＝红）'
  },
  {
    id: 'F2', phase: 'accept', side: 'frontend', severity: 'blocker', applies: 'plugin',
    title: '视图不在装配壳里',
    rule: 'render 定义只许在 public/views/；留在 app.js 的必须出现在 HOST_KEPT_RENDERERS 白名单里（OS-143/146）'
  },
  {
    id: 'F3', phase: 'accept', side: 'frontend', severity: 'blocker', applies: 'plugin',
    title: '令牌纪律',
    rule: '视图文件零裸色值（#hex/rgb/hsl）、零裸 font-size px；字号/颜色/间距只走全局令牌'
  },
  {
    id: 'F4', phase: 'accept', side: 'frontend', severity: 'warn', applies: 'plugin',
    title: '设置项有归属',
    rule: 'settings 非空的键必须登记消费者；声明了 settingsJump 时目标区块必须在 SETTINGS_NAV 里（hint 说「就在本页」时不需要跳转）'
  },

  // ---------- ② 标准验收 · 前端交互 ----------
  {
    id: 'U1', phase: 'accept', side: 'ui', severity: 'warn', applies: 'plugin',
    title: '交互脚本编列',
    rule: '至少一条前端交互 flow（编辑/读写/按钮）声明在 tools/plugin-test/ui.mjs；没编列的只能算冒烟'
  },
  {
    id: 'U2', phase: 'accept', side: 'ui', severity: 'blocker', applies: 'plugin', http: true,
    title: '交互脚本通过',
    rule: '--ui：编列的 flow 在真 Chromium 里跑通（打开→操作→断言落盘→还原）；未编列＝跳过并如实标注'
  },

  // ---------- ② 标准验收 · 测试归属 ----------
  {
    id: 'T1', phase: 'accept', side: 'meta', severity: 'warn', applies: 'all',
    title: '专属测试存在',
    rule: '至少一个非通用测试文件引用该模块 id / 独占端点 id / 端点路径；只被通用治理测试提到＝未覆盖'
  }
])

export function criteriaFor({ phase = 'all', side = 'all', kind = 'all' } = {}) {
  return CRITERIA.filter((item) => (phase === 'all' || item.phase === phase)
    && (side === 'all' || item.side === side)
    && (kind === 'all' || item.applies === 'all' || item.applies === kind))
}
