/**
 * 模块覆盖面口径（OS-165 / G5d）——测试与验收门禁共用的一份真源。
 *
 * 「内核收缩到协议＋宿主＋fact 链，其余皆插件」不是口号：
 *   · src/modules/ 下每个目录必须有合法 manifest，@2 不得残留 core 字段；
 *   · 每个 handler 端点要么被某模块独占，要么在下面的宿主白名单里（逐组写明理由）；
 *   · 每个未退场页签要么归属某模块，要么是宿主保留页。
 *
 * 白名单只增不减是有意的：新增端点若既无模块归属、又没在这里写下理由，门禁与测试同时红。
 */
import { readdirSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS } from '../../src/api/contracts.mjs'
import {
  MODULE_MANIFESTS, MODULE_SOURCES, MODULE_SOURCE_GROUPS, MODULE_SPEC,
  CAPABILITY_SNAPSHOT, validateModuleManifest
} from '../../src/protocol/modules.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MODULES_DIR = join(REPO, 'src', 'modules')

/** 宿主自己拥有的端点：分组列出，每组一行理由（逐条可追溯到理由）。 */
export const HOST_OWNED_ENDPOINTS = Object.freeze({
  '库管理与通用文件通道（库目录是数据而非工作面；文件/目录浏览是宿主能力）': [
    'libraries', 'libraryDiagnose', 'libraryCreate', 'libraryScan', 'libraryImport', 'libraryPrimary',
    'dirCreate', 'filesGet', 'fsBrowse'
  ],
  '修改痕迹（OS-89 立宪：跨模块统一 diff/.history，不属于任何单一工作面）': [
    'changeLogGet', 'changeLogEntry', 'changeLogRestore', 'changeLogSummary', 'draftPut'
  ],
  'fact 共享读与拆解链（多方共用，停用任一模块都不该让事实链消失）': [
    // OS-266：factGraphGet 是共享 fact 读通道（因果图投影），归宿主白名单而不是某个工作台。
    // OS-268：deduceDraft 是推演事实域宿主端点（候选→成书草稿→Agent 待确认卡，跨 deduce 与 Agent 两域）。
    'factCurveGet', 'factEntriesGet', 'factBooksGet', 'factGraphGet', 'factEntriesImport',
    // ADR 0004：创作 workflow 的编排端点（S0–S6 自产，产物写 brief/故事源/正文，故归宿主）。
    // OS-297：workflowDefinitions 是定义装载读通道（内置＋库内/指定目录两路），
    // 定义落点由宿主裁决（不许落代码根目录），不归任何工作台独占。
    'workflowStart', 'workflowGet', 'workflowCancel', 'workflowDefinitions',
    // OS-301：读全文＋存定义（编辑器入口）。定义落在库内/指定目录，写通道归宿主，不归任何工作台。
    'workflowDefinition', 'workflowDefinitionSave',
    // OS-291/G7：factPlan 是拍表→plot 条目的纯投影读通道（不写盘，落库仍走 factEntriesImport）。
    'factPlan',
    // OS-280：factDebtGet 是伏笔负债账本的共享只读通道（分析页与推演同源读，停用任一工作台都不该断）。
    'factDebtGet',
    'enrichRun', 'enrichStatus', 'enrichGraph', 'syncCheck', 'deduceDraft'
  ],
  // OS-271：伏笔负债表「标记了结」是唯一写路径，作者显式点击才调用；
  // 它在 fact 共享读组之外单独评估——写操作归 fact 工作面，不混进只读白名单。
  '伏笔收束写路径（OS-271 标记了结／OS-272 设计板种债与拖拽，均落 fact 三件套）': [
    'factHypothesisResolve', 'factDesignWrite'
  ],
  // OS-304：人机协同三原语（口头确认／笔下批注／停手冻结）。协同过程数据落库内 .openstory/collab/，
  // 不进故事源（fact 层枚举只有 worldview/character/plot），且跨 write/扮演/Agent 多处共用，故归宿主。
  '人机协同原语（提问卡/批注/改稿/冻结；过程数据落 .openstory/collab/，非故事源、非单一工作面）': [
    'collabAskCreate', 'collabAsksGet', 'collabAnswer',
    'collabAnnotationsGet', 'collabAnnotate', 'collabRevise', 'collabFreeze'
  ],
  '本机原生选择器（弹系统对话框/资源管理器，无库上下文）': ['nativePick', 'nativeReveal'],
  'Agent 栏与会话（宿主自带对话面，Agent 模块未插件化）': [
    'agentConfigGet', 'agentConfigPut', 'agentRuntimesGet', 'agentRuntimePut', 'agentRuntimeSetup',
    'agentDshModelsGet', 'agentPicksGet', 'agentPicksPut', 'agentSessions', 'agentSessionCreate',
    'agentSessionGet', 'agentSessionRename', 'agentSessionDelete', 'agentChat',
    'agentCardCreate', 'agentCardAdopt', 'agentCardReject',
    // OS-261：智能分析任务中心端点（宿主全局任务球，不属于单一工作面）
    'analysisRun', 'analysisStateGet', 'analysisStatePut',
    'factIncrementPreview', 'factIncrementCards', 'factIncrementAdopt'
  ],
  '写作规则资源（风格包/技能/体裁是宿主静态资产，不是工作面）': [
    'stylesGet', 'skillsGet', 'skillGet', 'genresGet'
  ],
  '插件系统自身（插件货架/套件状态不能被插件自己管）': [
    'pluginsGet', 'suitesGet', 'suiteSettingsPut', 'suiteStatePut'
  ],
  '库升级与能力迁移（跨模块数据版本治理，宿主 journal/备份/回滚真源直管，不属于单一工作面）': [
    'libraryMigrationStatusGet', 'libraryMigrationBackupsGet',
    // OS-222：预览零写入、apply 显式确认后复用宿主 journal/备份/回滚，不归任何工作面。
    'libraryUpgradeDiagnose', 'libraryUpgradePlan', 'libraryUpgradeApply'
  ],
  '本机模块根信任表（OS-196：机器级授权，未登记不扫描；只能由宿主治理）': [
    'moduleRootsGet', 'moduleRootsPreview', 'moduleRootsAdd', 'moduleRootsRemove', 'moduleRootsRefresh'
  ],
  '进程、配置与后台任务（daemon 本机设施，与库/插件无关）': [
    'healthGet', 'configGet', 'configPut', 'configProbe', 'jobsGet', 'jobCancel', 'jobsClear',
    // OS-233：本地 RAG 运行时是机器级设施（装一次所有库共用），不属任何工作面。
    'knowledgeRuntimeStatusGet', 'knowledgeRuntimeInstallPlanGet', 'knowledgeRuntimeConfigPut',
    // OS-234：能力 provider 是短任务上游（与 agent runtime 并列），机器级、不属任何工作面。
    'providerConfigGet', 'providerConfigPut', 'providerProbe'
  ],
  '项目简报与界面状态（跨页签的库内设置，不属于单个模块）': [
    'briefGet', 'briefPut', 'uiStateGet', 'uiStatePut', 'uiPreferencesGet', 'uiPreferencesPut'
  ]
})

/** 宿主保留页签：理由逐条写明。 */
export const HOST_OWNED_TABS = Object.freeze({
  // OS-257：日志页签退役，日志/版本能力归「产物与版本」。
  settings: '宿主本体设置（主题字号/引擎与存储/插件中心），设置页自己不插件化'
})

/**
 * 「仍在 app.js 的渲染函数」宿主保留清单：只收真正的装配壳/通用路由，
 * 模块本体必须已迁 public/views/（由 test/moduleCoverage.test.mjs 的薄壳断言保证）。
 */
export const HOST_KEPT_RENDERERS = Object.freeze({
  writeHtml: '正文页装配壳：章节加载状态机＋逐块编辑提交留在宿主，纯视图已拆 views/chapterLoad.mjs',
  dirViewHtml: '通用目录页路由：write/script/storySource/log 四类共用同一入口，按 state.view 分派',
  deduceHtml: '三行路由壳：引擎/Agent 两分支的状态机留在宿主，纯 HTML 构造在 views/deduceViews.mjs',
  settingsHtml: '宿主设置页本体（内核设置只读区＋插件中心聚合），不插件化'
})

export function hostOwnedEndpointIds() {
  return new Set(Object.values(HOST_OWNED_ENDPOINTS).flat())
}

/** 生成覆盖面报告（纯数据；门禁与测试共用）。 */
export function coverageReport() {
  const manifestIssues = []
  const dirs = readdirSync(MODULES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
  const noManifest = []
  const rawManifests = []
  for (const dir of dirs) {
    const file = join(MODULES_DIR, dir, 'module.manifest.json')
    if (!existsSync(file)) { noManifest.push(dir); continue }
    let raw
    try { raw = JSON.parse(readFileSync(file, 'utf-8')) } catch (error) {
      manifestIssues.push(`${dir}: manifest 读不了（${error?.message || error}）`); continue
    }
    rawManifests.push(raw)
    // C6 运行态只认 C 阶段完整形状；B 的缺 class/core 兼容不再作为当前事实。
    const checked = validateModuleManifest(raw, { dirName: dir, stage: 'C' })
    if (!checked.ok) manifestIssues.push(`${dir}: ${checked.errors.join('；')}`)
    else if (checked.manifest.spec !== MODULE_SPEC) manifestIssues.push(`${dir}: spec 非 ${MODULE_SPEC}`)
  }
  const hostEndpoints = hostOwnedEndpointIds()
  const endpointOwners = new Map()
  const endpointOwnerIssues = []
  for (const manifest of rawManifests) {
    for (const endpoint of manifest.endpoints ?? []) {
      const owner = endpointOwners.get(endpoint)
      if (owner && owner !== manifest.id) endpointOwnerIssues.push(`${endpoint}: ${owner}/${manifest.id} 重复独占`)
      endpointOwners.set(endpoint, manifest.id)
    }
  }
  const kernelUiIssues = rawManifests.filter((manifest) => manifest.class === 'kernel')
    .filter((manifest) => ['endpoints', 'pages', 'slots', 'settings', 'settingsHint', 'settingsJump']
      .some((key) => Object.prototype.hasOwnProperty.call(manifest, key) && (Array.isArray(manifest[key]) ? manifest[key].length > 0 : manifest[key] !== undefined)))
    .map((manifest) => manifest.id)
  const workbenchContractIssues = rawManifests.filter((manifest) => manifest.class === 'workbench')
    .filter((manifest) => !manifest.entry || !(manifest.requires?.length > 0) || !(manifest.slots?.length > 0))
    .map((manifest) => manifest.id)
  const claimed = new Set(MODULE_MANIFESTS.flatMap((manifest) => manifest.endpoints))
  const uncoveredEndpoints = Object.keys(ENDPOINTS)
    .filter((id) => !claimed.has(id) && !hostEndpoints.has(id))
  // OS-198：页签归属只看 manifest 的 slots——每个 tab 位置必须落到本模块声明的 page 上。
  const uncoveredTabs = MODULE_MANIFESTS
    .filter((manifest) => manifest.class === 'workbench')
    .flatMap((manifest) => (manifest.slots ?? [])
      .filter((placement) => placement.slot === 'tab')
      .map((placement) => ({ module: manifest.id, page: placement.page })))
    .filter(({ module, page }) => {
      const manifest = MODULE_MANIFESTS.find((item) => item.id === module)
      return !(manifest?.pages ?? []).some((item) => item.id === page)
    })
    .map(({ module, page }) => `${module}:${page}`)
  return {
    moduleDirs: dirs,
    manifestIds: MODULE_MANIFESTS.map((manifest) => manifest.id),
    coreFieldOwners: MODULE_MANIFESTS.filter((manifest) => Object.prototype.hasOwnProperty.call(manifest, 'core')).map((manifest) => manifest.id),
    sourceGroups: MODULE_SOURCE_GROUPS,
    sourceIssues: MODULE_SOURCES.filter((source) => source.source !== 'builtin'
      || source.sourceDir !== `src/modules/${source.id}`
      || !/^[a-f0-9]{64}$/u.test(source.manifestSha256)).map((source) => source.id),
    noManifest,
    manifestIssues,
    kernelUiIssues,
    workbenchContractIssues,
    endpointOwnerIssues,
    capabilityGraphIssues: CAPABILITY_SNAPSHOT.issues.map((issue) => `${issue.code}:${issue.module ?? issue.details?.capability ?? ''}`),
    endpointCount: Object.keys(ENDPOINTS).length,
    claimedEndpointCount: claimed.size,
    hostEndpointCount: hostEndpoints.size,
    uncoveredEndpoints,
    uncoveredTabs
  }
}
