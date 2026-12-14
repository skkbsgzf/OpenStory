/**
 * system 域 handler（OS-141 daemon 拆分）——22 端点，与 contracts/system.mjs 一一对应：
 * configGet/configPut/configProbe（全局模型配置）、jobsGet/jobCancel/jobsClear（全局任务中心）、
 * fsBrowse/nativePick/nativeReveal（本机文件面）、filesGet/artifactsGet/dirCreate（库内文件面）、
 * habitsGet/habitsPut（写作习惯）、briefGet/briefPut（项目简报）、uiStateGet/uiStatePut（界面状态）、
 * kbConfigGet/kbConfigPut/kbTest/kbStatusGet（知识库）、visionDescribe（DSH 识图）、healthGet（进程事实）。
 *
 * 统一签名 `async handler(ctx)`，ctx = { req, res, url, request, context, allowlist, loaded }：
 *   · 契约校验（validateRequest）已由 daemon 路由层完成，handler 从 ctx.request 拿规整后的值；
 *   · 需要库的端点第一件事做 root 授权（authorizeRoot）；config、kb、jobs、fsBrowse 一类
 *     本机端点不碰库文件，不做 root 校验（与拆分前一致）。
 * handler 文件之间不许互相 import；共用逻辑走 src/host/*、src/services/*、src/protocol/*。
 */
import { existsSync, statSync } from 'node:fs'
import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_ERROR_CODES, isPlainObject, validateResponse } from '../contracts.mjs'
import { sendError, sendJson, text } from '../../host/http.mjs'
import { runtimeStatus, runtimeInstallPlan, readRuntimeConfig, writeRuntimeConfig } from '../../host/knowledgeRuntimeManager.mjs'
import { PROVIDER_PURPOSES, PROVIDER_SHORT_TASK_LIMIT_MS, publicProviderConfig, purposeReady, readProviderConfig, writeProviderConfig } from '../../host/providerConfig.mjs'
import { runProviderTask, runTextOnce } from '../../host/providerTasks.mjs'
import { authorizeRoot, RESERVED_LIB_DIRS } from '../../host/authorize.mjs'
import { loadGenres, readBrief, writeBrief } from '../../services/genres.mjs'
import { listJobs, submitJob, cancelJob, clearSettled, activeCount, getJob } from '../../host/jobCenter.mjs'
import { readBrowseMemory, writeBrowseMemory, defaultBrowseRoot } from '../../host/nativePicker.mjs'
import {
  resolveAgentRuntimeCapability, resolveCapability, resolveMediaCapability, resolveStorageCapability
} from '../../host/capabilityBindings.mjs'

/** OS-195a：配置真源在 agent.runtime 内核件，契约层经句柄取，不 import 兼容叶。 */
async function agentRuntimeOrError(res) {
  const resolved = await resolveAgentRuntimeCapability('')
  if (!resolved.ok) {
    sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
    return null
  }
  return resolved.capability
}
import { readUiState, writeUiState } from '../../protocol/libState.mjs'
import { deriveModuleStateChange } from '../../protocol/modules.mjs'
import { atomicWriteFile } from '../../protocol/hostWrite.mjs'
import { migrateLegacyModules } from '../../protocol/analysisAnnotation.mjs'
import { graphInputsFor } from '../../host/moduleRuntime.mjs'
import { defaultUiPreferencesPath, readUiPreferences, writeUiSkin } from '../../host/uiPreferences.mjs'

/* OS-127 健康端点：免 root 授权（不碰库清单、不落任何库信息，只报进程事实），
 * 放在最前面——探活要轻，而且这是「还没授权 root」时唯一有用的 API。
 * daemon 在输入解析之前就把 healthGet 接走（ctx 无 request）。 */
export async function healthGet(ctx) {
  const { res, context } = ctx
  const runtime = context.runtime
  const payload = {
    ok: true,
    pid: process.pid,
    port: context.port ?? context.currentPort(),
    generation: runtime.generation,
    startedAt: runtime.startedAt,
    uptimeMs: Math.round(process.uptime() * 1000),
    appVersion: text(context.appVersion)
  }
  const healthChecked = validateResponse('healthGet', payload)
  if (!healthChecked.ok) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '健康响应形状不符合契约', { errors: healthChecked.errors })
  }
  return sendJson(res, 200, payload)
}

/* Agent 配置与风格包清单不碰库文件，不做 root 校验。 */
export async function configGet(ctx) {
  const { res, request, context, allowlist } = ctx
  const runtime = await agentRuntimeOrError(res)
  if (!runtime) return null
  // OS-283：root 可选——设置页开着库时带上它，套件声明层就能按「这个库」的启停算；
  // 不带（没开库的全局入口）回落机器级套件状态，与套件治理的既有读法一致。
  const auth = text(request?.root).trim() ? authorizeRoot(allowlist, request.root) : { ok: true, root: '' }
  if (!auth.ok) return sendError(res, auth.code, auth.message, auth.details)
  const { config } = await runtime.loadConfigV2(context.agentConfigPath)
  const payload = await withToolParams(runtime, runtime.configPublicV2(config, context.agentConfigPath), {
    suitesDirs: context.suitesDirs,
    suiteStatePath: context.suiteStatePath,
    root: auth.root
  })
  const checked = validateResponse('configGet', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '配置响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/**
 * OS-283：设置页「创作工具参数」的数据底——目录、套件声明层与作者覆盖三样一起给，
 * 不让前端拼两处、也不让界面拿产品默认冒充「当前生效值」。
 */
async function withToolParams(runtime, payload, suiteOpts) {
  try {
    const layer = await runtime.resolveSuiteToolLayer(suiteOpts)
    return {
      ...payload,
      toolCatalog: runtime.toolCatalogPublic(),
      toolSuite: { tools: layer.tools, sources: layer.sources, warnings: layer.warnings }
    }
  } catch {
    return { ...payload, toolCatalog: [], toolSuite: { tools: {}, sources: {}, warnings: [] } }
  }
}

export async function configPut(ctx) {
  const { res, request, context } = ctx
  const runtime = await agentRuntimeOrError(res)
  if (!runtime) return null
  const errors = runtime.validateConfigPatch(request)
  if (errors.length) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '配置不符合契约', { errors })
  const config = await runtime.saveConfigV2(context.agentConfigPath, request)
  const payload = await withToolParams(runtime, runtime.configPublicV2(config, context.agentConfigPath), {
    suitesDirs: context.suitesDirs,
    suiteStatePath: context.suiteStatePath,
    root: ''
  })
  const checked = validateResponse('configPut', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '配置响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

// OS-80：全局后台任务中心（跨插件共用）
export async function jobsGet(ctx) {
  const { res, request } = ctx
  const root = text(request.root).trim()
  // D2：单任务直查。此前只有列表口，MCP 拿了 jobId 也无处可查，异步失败只能靠猜。
  const id = text(request.id).trim()
  if (id) {
    const job = getJob(id)
    if (!job) return sendError(res, API_ERROR_CODES.NOT_FOUND, `没有这个任务：${id}（daemon 重启即清空，任务不跨重启存活）`)
    return sendJson(res, 200, { ok: true, jobs: [job], active: activeCount({ root }) })
  }
  const jobs = listJobs({
    root,
    kind: text(request.kind).trim(),
    state: text(request.state).trim(),
    limit: request.limit
  })
  return sendJson(res, 200, { ok: true, jobs, active: activeCount({ root }) })
}

export async function jobCancel(ctx) {
  const { res, request } = ctx
  const id = text(request.id).trim()
  if (!id) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'id 必填')
  const result = cancelJob(id)
  if (!result.ok) return sendError(res, result.code ?? API_ERROR_CODES.NOT_FOUND, result.message)
  return sendJson(res, 200, { ok: true })
}

export async function jobsClear(ctx) {
  const { res, request } = ctx
  const result = clearSettled({ root: text(request.root).trim() })
  return sendJson(res, 200, result)
}

export async function configProbe(ctx) {
  const { res, request, context } = ctx
  const kind = text(request.kind).trim()
  if (kind !== 'text' && kind !== 'image' && kind !== 'vision') {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `kind 只能是 text / image / vision：${text(request.kind)}`)
  }
  const runtime = await agentRuntimeOrError(res)
  if (!runtime) return null
  const { config } = await runtime.loadConfigV2(context.agentConfigPath)
  // overrides：用未保存的块值试连（只认同块字段，其余丢弃）
  const block = runtime.normalizeConfigBlock(kind, isPlainObject(request.overrides) ? { ...config[kind], ...request.overrides } : config[kind])
  let probed
  if (kind === 'text') {
    probed = await runtime.probeTextConfig(block)
  } else {
    const capabilityId = kind === 'image' ? 'media.generate' : 'media.describe'
    const resolved = await resolveMediaCapability('', capabilityId)
    if (!resolved.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, resolved.message, resolved.details)
    probed = await resolved.capability.probeConfig(block)
  }
  const payload = {
    ok: true,
    kind,
    reachable: probed.reachable,
    latencyMs: probed.latencyMs,
    ...(probed.model ? { model: probed.model } : {}),
    ...(probed.detail ? { detail: probed.detail } : {}),
    ...(probed.error ? { error: probed.error } : {})
  }
  const checked = validateResponse('configProbe', payload)
  if (!checked.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '探测响应形状不符合契约', { errors: checked.errors })
  return sendJson(res, 200, payload)
}

/* ---------- OS-97：知识库配置（可读可写可测，不再只是只读状态牌） ---------- */

export async function briefGet(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const loaded = await readBrief(authorized.root, context.genresDirs)
  if (!loaded.ok) return sendError(res, loaded.code ?? API_ERROR_CODES.INVALID_ENTRY, loaded.message)
  const genre = loaded.brief ? loadGenres(context.genresDirs).genres.find((item) => item.id === loaded.brief.genre) ?? null : null
  return sendJson(res, 200, { ok: true, brief: loaded.brief ?? null, genre: genre ?? null, path: loaded.path })
}

export async function briefPut(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const written = await writeBrief(authorized.root, context.genresDirs, request)
  if (!written.ok) return sendError(res, written.code ?? API_ERROR_CODES.INVALID_ENTRY, written.message)
  const genre = loadGenres(context.genresDirs).genres.find((item) => item.id === written.brief.genre) ?? null
  return sendJson(res, 200, { ok: true, brief: written.brief, genre, path: written.path })
}

export async function uiStateGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const result = await readUiState(authorized.root)
  return sendJson(res, 200, { ok: true, state: result.state ?? {} })
}

export async function uiStatePut(ctx) {
  const { res, request, context, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  // OS-200：闸与 /api/plugins 的推导、停用预检同源——有效清单＋该库 ui-state＋套件状态一次取齐。
  const inputs = await graphInputsFor(authorized.root, context.env)
  const graphChange = deriveModuleStateChange({
    manifests: inputs.manifests,
    base: inputs.base,
    state: inputs.state,
    suiteState: inputs.suiteState,
    patch: request.state
  })
  if (!graphChange.ok) return sendError(res, graphChange.code, graphChange.message, graphChange.details)
  const result = await writeUiState(authorized.root, request.state)
  if (!result.ok) return sendError(res, result.code ?? API_ERROR_CODES.INVALID_ENTRY, result.message)
  return sendJson(res, 200, { ok: true, state: result.state, ...(result.backup ? { backup: result.backup } : {}) })
}

/* OS-158：机器级界面偏好（皮肤）——不碰库、不做 root 校验（与 config/jobs 同属本机端点）。
 * 路径只从 services/uiPreferences 解析一次，env 注入保证测试隔离。 */
export async function uiPreferencesGet(ctx) {
  const { res, context } = ctx
  const target = defaultUiPreferencesPath(context.env ?? process.env)
  const { preferences } = readUiPreferences(target)
  return sendJson(res, 200, { ok: true, preferences, path: target })
}

export async function uiPreferencesPut(ctx) {
  const { res, request, context } = ctx
  const target = defaultUiPreferencesPath(context.env ?? process.env)
  const result = await writeUiSkin(target, request.skin)
  if (!result.ok) return sendError(res, result.code === 'INVALID_SKIN' ? API_ERROR_CODES.INVALID_ENTRY : API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, result.message)
  return sendJson(res, 200, { ok: true, preferences: result.preferences, path: target })
}

export async function dirCreate(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const name = String(request.name ?? '').trim()
  // 单段目录名：禁分隔符、禁 . / .. / 隐藏名、禁库内保留目录，字符集收紧到常见可写名字
  if (!name) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '目录名不能为空')
  if (/[\\/:*?"<>|]/u.test(name) || name.startsWith('.') || name.length > 64) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '目录名不能含路径分隔符或特殊字符，也不能以 . 开头')
  }
  if (RESERVED_LIB_DIRS.has(name)) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `${name}/ 是库内保留目录，请换一个名字`)
  }
  const abs = join(authorized.root, name)
  try {
    if (!existsSync(abs)) {
      await mkdir(abs, { recursive: false })
      return sendJson(res, 200, { ok: true, name, created: true })
    }
    const stat = statSync(abs)
    if (!stat.isDirectory()) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `${name} 已存在且不是目录`)
    return sendJson(res, 200, { ok: true, name, created: false })
  } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, `建目录失败：${error?.message ?? error}`)
  }
}

export async function filesGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  // OS-195a：库内盘点经 storage.inventory 句柄取，宿主/契约层不 import 模块内部实现。
  const inventory = await resolveStorageCapability(authorized.root, 'storage.inventory')
  if (!inventory.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, inventory.message, inventory.details)
  const listed = await inventory.capability.listLibraryFiles(authorized.root, request.dir)
  if (!listed.ok) return sendError(res, listed.code ?? API_ERROR_CODES.INVALID_ENTRY, listed.message, listed.details)
  const payload = { ok: true, files: listed.files, ...(listed.dirs ? { dirs: listed.dirs } : {}), ...(listed.warnings?.length ? { warnings: listed.warnings } : {}) }
  return sendJson(res, 200, payload)
}

export async function fsBrowse(ctx) {
  const { res, request, context } = ctx
  // OS-110 兜底：无桌面环境（后台启动的 daemon 弹不出模态对话框）时，
  // 前端用这个端点自建目录浏览器——列盘符/子目录，不影响任何写操作。
  const wanted = text(request.path).trim()
  // 空路径＝「默认根」：%USERPROFILE%\OpenStory（OS-119 作者口径「默认目录始终选择
  // 用户 C 盘的 openstory project」）。不存在就建出来——建库大多落这里，省得每次从头选。
  if (!wanted) {
    const env = context.env || process.env
    const home = text(env.USERPROFILE || env.HOME).trim()
    const defaultRoot = defaultBrowseRoot(env)
    // 上次选过的目录：只作「一键回到」的快捷入口，不改变默认起点（作者要「始终」）
    const memory = readBrowseMemory(env)
    const lastPicked = memory.lastPicked && existsSync(memory.lastPicked) ? memory.lastPicked.replace(/\\/gu, '/') : ''
    if (defaultRoot) {
      try { if (!existsSync(defaultRoot)) await mkdir(defaultRoot, { recursive: true }) } catch { /* 建不出就退盘符 */ }
      if (existsSync(defaultRoot)) {
        let items = []
        try { items = await readdir(defaultRoot, { withFileTypes: true }) } catch { items = [] }
        const entries = items
          .filter((item) => item.isDirectory() && !item.name.startsWith('.'))
          .map((item) => ({ name: item.name, path: `${defaultRoot.replace(/\\/gu, '/')}/${item.name}`, kind: 'dir' }))
          .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
        // defaultRoot 让前端知道「这是默认起始位置」，上一级回到用户目录
        return sendJson(res, 200, {
          ok: true,
          path: defaultRoot.replace(/\\/gu, '/'),
          parent: home.replace(/\\/gu, '/'),
          entries,
          isDefaultRoot: true,
          defaultRoot: defaultRoot.replace(/\\/gu, '/'),
          lastPicked
        })
      }
    }
    // 退路：列盘符
    const drives = []
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      const root = `${letter}:\\`
      try { if (existsSync(root)) drives.push({ name: `${letter}:`, path: `${letter}:/`, kind: 'drive' }) } catch { /* 跳过 */ }
    }
    return sendJson(res, 200, { ok: true, path: '', parent: null, entries: drives })
  }
  // 规范化：允许 D:\foo / D:/foo
  const target = wanted.replaceAll('\\', '/')
  if (!existsSync(target)) return sendError(res, API_ERROR_CODES.NOT_FOUND, `目录不存在：${wanted}`)
  let items = []
  try {
    items = await readdir(target, { withFileTypes: true })
  } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, `读目录失败：${text(error?.message || error)}`)
  }
  const entries = items
    .filter((item) => item.isDirectory() && !item.name.startsWith('.'))
    .map((item) => ({ name: item.name, path: `${target.replace(/\/+$/u, '')}/${item.name}`, kind: 'dir' }))
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
  // 父目录（盘符根没有父级可回）
  const parent = /^[A-Za-z]:\/?$/u.test(target) ? '' : target.replace(/\/[^/]+\/?$/u, '') || ''
  // OS-119：用户「选了这个文件夹」时才记——单纯浏览不留痕，免得记忆被瞎逛带跑
  if (request.remember === true) writeBrowseMemory({ lastPicked: target }, context.env || process.env)
  const defaultRootNow = defaultBrowseRoot(context.env || process.env)
  return sendJson(res, 200, {
    ok: true, path: target, parent: parent || '', entries,
    lastPicked: readBrowseMemory(context.env || process.env).lastPicked,
    defaultRoot: defaultRootNow ? defaultRootNow.replace(/\\/gu, '/') : '',
    isDefaultRoot: false
  })
}

/* ---------- OS-233：本地 RAG 运行时（机器级，宿主所有）---------- */

/** 运行时状态：装没装、缺什么、配置在哪。只读。 */
export async function knowledgeRuntimeStatusGet(ctx) {
  const { res, context } = ctx
  const status = await runtimeStatus({ repoRoot: runtimeRepoRoot(), env: context?.env ?? process.env })
  return sendJson(res, 200, status)
}

/** 安装前置检查：能不能装、要多少空间。只读，不下载。 */
export async function knowledgeRuntimeInstallPlanGet(ctx) {
  const { res, context } = ctx
  const plan = await runtimeInstallPlan({ repoRoot: runtimeRepoRoot(), env: context?.env ?? process.env })
  return sendJson(res, 200, plan)
}

/** 配置写：embedding 默认 local；llm 可空。只落机器级院子。 */
export async function knowledgeRuntimeConfigPut(ctx) {
  const { res, request, context } = ctx
  const current = await readRuntimeConfig(context?.env ?? process.env)
  const next = { ...current.config }
  if (isPlainObject(request.embedding)) next.embedding = { ...next.embedding, ...request.embedding }
  if (isPlainObject(request.llm)) next.llm = { ...next.llm, ...request.llm }
  const written = await writeRuntimeConfig(next, context?.env ?? process.env)
  if (!written.ok) return sendError(res, written.code ?? API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, written.message)
  return sendJson(res, 200, { ok: true, config: written.config, path: written.path })
}

/** system handler 里的仓根：本文件在 src/api/handlers/ 下，上溯三层。 */
function runtimeRepoRoot() {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
}

/* ---------- OS-234：能力 provider（短任务上游；与 agent runtime 并列）---------- */

/** provider 配置读：apiKey 掩码 + 两条用途各自能不能用。 */
export async function providerConfigGet(ctx) {
  const { res, context } = ctx
  const env = context?.env ?? process.env
  const loaded = await readProviderConfig(env)
  if (!loaded.ok && loaded.code === 'PROVIDER_CONFIG_CORRUPT') {
    return sendError(res, loaded.code, loaded.message)
  }
  const config = loaded.config
  const ready = {}
  for (const purpose of PROVIDER_PURPOSES) ready[purpose] = purposeReady(config, purpose)
  return sendJson(res, 200, {
    ok: true,
    config: publicProviderConfig(config),
    path: loaded.path || '',
    ready,
    shortTaskLimitMs: PROVIDER_SHORT_TASK_LIMIT_MS
  })
}

/** provider 配置写：只覆盖传入字段；apiKey 空串＝清除。 */
export async function providerConfigPut(ctx) {
  const { res, request, context } = ctx
  const env = context?.env ?? process.env
  const current = await readProviderConfig(env)
  const next = { ...current.config }
  for (const purpose of PROVIDER_PURPOSES) {
    if (!isPlainObject(request[purpose])) continue
    const patch = { ...request[purpose] }
    // 掩码值回传时保持原 key 不变（前端拿到的是 ***）
    if (patch.apiKey === '***') delete patch.apiKey
    if (patch.apiKey === '') patch.apiKey = ''
    next[purpose] = { ...next[purpose], ...patch }
  }
  const written = await writeProviderConfig(next, env)
  if (!written.ok) return sendError(res, written.code ?? API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, written.message)
  return sendJson(res, 200, { ok: true, config: publicProviderConfig(written.config), path: written.path })
}

/**
 * provider 探活：发一次最小请求。
 * 作者前提 2：探活同样是 provider 任务，必须进任务中心——所以这里只提交 job，不等结果。
 */
/** 智能分析短任务：提交到任务中心（kind=analysis），立即返回 jobId。 */
const ANALYSIS_DIR = '.openstory/analysis'
const ANALYSIS_LOG_DIR = '.openstory/log/分析'
const analysisKey = (file) => String(file || '').replace(/[\\/]/gu, '__').replace(/\.md$/iu, '') || 'chapter'
const DISMISSED_FILE = 'dismissed.json'
/** 状态文件只收这四个模块键：旧客户端或将来新增的键不许混进来。 */
const ANALYSIS_MODULES = Object.freeze(['style', 'ooc', 'editor', 'plot'])

/** 读 dismissed 表：`{ "<file>": { "<fingerprint>": true } }`；读不到＝空表。 */
async function readDismissedTable(root) {
  try {
    const parsed = JSON.parse(await readFile(join(root, ANALYSIS_DIR, DISMISSED_FILE), 'utf-8'))
    return isPlainObject(parsed?.dismissed) ? parsed.dismissed : {}
  } catch {
    return {}
  }
}

/** 只保留合法模块键。 */
function pickModules(value) {
  const out = {}
  if (!isPlainObject(value)) return out
  for (const key of ANALYSIS_MODULES) {
    if (Object.prototype.hasOwnProperty.call(value, key)) out[key] = value[key]
  }
  return out
}

/**
 * 分析结果：落 .openstory/analysis/<file>.json（与 diff log 同一 .openstory 树）。
 *
 * OS-269：旧档（只有 modules、没有 annotations）在这里**只读**迁移出统一 annotations；
 * 迁移失败就原样回旧档（`legacy:true`），调用方按旧形状只读展示——绝不覆盖旧档。
 */
export async function analysisStateGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const file = text(request.file).trim()
  if (!file) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'file 必填')
  let state = null
  try {
    const raw = await readFile(join(authorized.root, ANALYSIS_DIR, analysisKey(file) + '.json'), 'utf-8')
    state = JSON.parse(raw)
  } catch {
    state = null
  }
  let legacy = false
  if (state && !Array.isArray(state.annotations)) {
    // 正文只在迁移里当「段/引文」参考，不写回任何文件。
    const migrated = migrateLegacyModules(state.modules ?? {}, { text: '' })
    if (migrated.ok) state = { ...state, annotations: migrated.annotations, migratedAt: new Date().toISOString() }
    else legacy = true
  }
  // OS-269：dismissed 与模块结果分开存（各写各的文件），同一次 GET 一起回。
  const table = await readDismissedTable(authorized.root)
  return sendJson(res, 200, { ok: true, state, dismissed: table[file] ?? {}, ...(legacy ? { legacy: true } : {}) })
}

export async function analysisStatePut(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const file = text(request.file).trim()
  if (!file) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'file 必填')
  const textHash = text(request.textHash).trim()
  const incoming = pickModules(request.modules)
  const dismissedPatch = isPlainObject(request.dismissed) ? request.dismissed : null
  if (!dismissedPatch && (!textHash || !Object.keys(incoming).length)) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, '要么给 dismissed，要么给 textHash 与至少一个模块键')
  }
  const dir = join(authorized.root, ANALYSIS_DIR)
  try {
    await mkdir(dir, { recursive: true })
    let state = null
    // ① 模块结果：按模块合并——只更新传入的模块键，不重写 dismissed 文件。
    if (textHash && Object.keys(incoming).length) {
      const target = join(dir, analysisKey(file) + '.json')
      let previous = null
      try { previous = JSON.parse(await readFile(target, 'utf-8')) } catch { previous = null }
      state = {
        file,
        textHash,
        modules: { ...(isPlainObject(previous?.modules) ? previous.modules : {}), ...incoming },
        updatedAt: new Date().toISOString()
      }
      await atomicWriteFile(target, JSON.stringify(state, null, 2) + '\n')
      const month = state.updatedAt.slice(0, 7)
      const logDir = join(authorized.root, ANALYSIS_LOG_DIR)
      await mkdir(logDir, { recursive: true })
      // 与 diff log 同树：追加一条分析留痕（不含正文 diff，只记模块与摘要）
      await appendFile(join(logDir, month + '.jsonl'), JSON.stringify({
        at: state.updatedAt, file, textHash, modules: Object.keys(incoming), op: 'analysis'
      }) + '\n', 'utf-8')
    }
    // ② dismissed：单独写 dismissed.json，不动模块结果文件；日志 op:'dismiss'。
    let dismissed = null
    if (dismissedPatch) {
      const target = join(dir, DISMISSED_FILE)
      const table = await readDismissedTable(authorized.root)
      const current = isPlainObject(table[file]) ? { ...table[file] } : {}
      for (const [key, value] of Object.entries(dismissedPatch)) {
        const fingerprint = String(key ?? '').trim()
        if (!fingerprint) continue
        if (value === true) current[fingerprint] = true
        else if (value === false) delete current[fingerprint]
      }
      table[file] = current
      const at = new Date().toISOString()
      await atomicWriteFile(target, JSON.stringify({ schema: 'openstory.analysis-dismissed@1', dismissed: table, updatedAt: at }, null, 2) + '\n')
      const logDir = join(authorized.root, ANALYSIS_LOG_DIR)
      await mkdir(logDir, { recursive: true })
      await appendFile(join(logDir, at.slice(0, 7) + '.jsonl'), JSON.stringify({
        at, file, op: 'dismiss', fingerprints: Object.keys(dismissedPatch)
      }) + '\n', 'utf-8')
      dismissed = current
    }
    if (!dismissed) {
      dismissed = (await readDismissedTable(authorized.root))[file] ?? {}
    }
    return sendJson(res, 200, { ok: true, state, dismissed })
  } catch (error) {
    return sendError(res, API_ERROR_CODES.WRITE_PROTOCOL_IO_FAILED, text(error?.message || error))
  }
}

/** 按模块选备课包视角（OS-269）：editor 写手视角、plot 全知视角、ooc 只要世界书格。 */
const COMPOSE_VIEW_OF_MODULE = Object.freeze({ editor: 'writer', plot: 'author', ooc: 'writer', style: 'writer' })

/** 文件名 → 章号（NNN- 前缀）；认不出返回 0（不猜）。 */
function chapterNumberOfFile(file) {
  const match = String(file ?? '').match(/(\d+)/u)
  return match ? Number(match[1]) : 0
}

/** 备课包 → 提示词片段。ooc 只取世界书格（角色卡全文仍走 reference/note，前端读）。 */
function composePromptBlock(pack, module) {
  const lines = []
  const entries = Array.isArray(pack?.worldbook?.entries) ? pack.worldbook.entries : []
  if (module === 'ooc') {
    lines.push('【本章在场候选角色（世界书格）】')
    lines.push(entries.length ? entries.map((entry) => `- ${entry.title}`).join('\n') : '（世界书没有本章相关条目）')
    return lines.join('\n')
  }
  lines.push(`【备课包 · 第${pack.chapter}章 · ${pack.view}】`)
  if (pack?.outline?.text) lines.push('大纲：\n' + pack.outline.text)
  if (entries.length) {
    lines.push('世界书（本章相关条目）：')
    for (const entry of entries) {
      lines.push(`- ${entry.title}${entry.reason ? `（${entry.reason}）` : ''}${entry.excerpt ? `：${entry.excerpt}` : ''}`)
    }
  }
  if (pack?.recap?.text) lines.push('前情：\n' + pack.recap.text)
  return lines.join('\n')
}

export async function analysisRun(ctx) {
  const { res, request, context } = ctx
  const authorized = authorizeRoot(ctx.allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const module = text(request.module).trim()
  const prompt = String(request.prompt || '').trim()
  if (!module || !prompt) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'module 与 prompt 必填')
  const env = context?.env ?? process.env
  const loaded = await readProviderConfig(env)
  const ready = purposeReady(loaded.config, 'text')
  if (!ready.ok) return sendError(res, API_ERROR_CODES.PROVIDER_UNAVAILABLE, '文本 provider 不可用：' + ready.reason)

  // OS-269：宿主经能力句柄取备课包（S2.1 合规，不 import 模块内部）。取不到就明确降级。
  const chapterNo = Number(request.chapter) > 0 ? Number(request.chapter) : chapterNumberOfFile(request.file)
  const wantedView = text(request.view).trim()
  const view = (wantedView === 'writer' || wantedView === 'author')
    ? wantedView
    : (COMPOSE_VIEW_OF_MODULE[module] ?? 'writer')
  let composePayload = { ok: false, degraded: true, message: '备课包不可用，已退回正文直读' }
  let promptBlock = ''
  if (!chapterNo) {
    composePayload = { ok: false, degraded: true, message: '备课包不可用（缺章节号），已退回正文直读' }
  } else {
    try {
      const resolved = await resolveCapability(authorized.root, 'prose.compose', { min: 1 }, env)
      if (!resolved.ok) {
        composePayload = { ok: false, degraded: true, message: `备课包不可用（${resolved.message ?? '能力未解析'}），已退回正文直读` }
      } else {
        const pack = await resolved.capability.compose({
          root: authorized.root, chapter: chapterNo, view, bookId: text(request.bookId).trim() || undefined
        })
        if (!pack?.ok) {
          // 多本事实书未指定 bookId 等数据条件是调用方错误，如实回错而不是当作「能力不可用」。
          const code = pack?.code === 'INVALID_ENTRY' ? API_ERROR_CODES.INVALID_ENTRY : (pack?.code ?? API_ERROR_CODES.INVALID_ENTRY)
          return sendError(res, code, pack?.message ?? '备课包生成失败', pack?.details)
        }
        promptBlock = composePromptBlock(pack, module)
        composePayload = {
          ok: true,
          chapter: pack.chapter,
          view: pack.view,
          ...(pack.bookId ? { bookId: pack.bookId } : {}),
          worldbook: Array.isArray(pack.worldbook?.entries) ? pack.worldbook.entries.map((entry) => entry.title) : [],
          clipped: Array.isArray(pack.clipped) ? pack.clipped : []
        }
      }
    } catch (error) {
      composePayload = { ok: false, degraded: true, message: `备课包不可用（${text(error?.message || error)}），已退回正文直读` }
    }
  }

  const job = submitJob({
    kind: 'analysis',
    label: text(request.label).trim() || `分析：${module}`,
    root: authorized.root,
    run: async ({ update }) => {
      update('分析任务开始')
      if (composePayload.ok) update(`已装入备课包（第${composePayload.chapter}章 · ${composePayload.view}）`)
      else update(composePayload.message)
      const finalPrompt = promptBlock ? `${promptBlock}\n\n${prompt}` : prompt
      const result = await runTextOnce({ prompt: finalPrompt, maxTokens: Number(request.maxTokens) > 0 ? Number(request.maxTokens) : 700 }, env)
      update('分析任务完成')
      return result
    }
  })
  return sendJson(res, 200, { ok: true, jobId: job.id, async: true, compose: composePayload })
}

export async function providerProbe(ctx) {
  const { res, request, context } = ctx
  const env = context?.env ?? process.env
  const purpose = text(request.purpose).trim()
  if (!PROVIDER_PURPOSES.includes(purpose)) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, `purpose 必须是 ${PROVIDER_PURPOSES.join('/')}`)
  }
  const loaded = await readProviderConfig(env)
  const ready = purposeReady(loaded.config, purpose)
  if (!ready.ok) return sendError(res, API_ERROR_CODES.PROVIDER_UNAVAILABLE, `provider 不可用：${ready.reason}`)
  // 注意 maxTokens 要留够：带 reasoning 的模型会先花 token 思考，8 个 token 会
  // 全被 reasoning 吃掉、content 变成空串（实测踩过）。
  const job = purpose === 'text'
    ? runProviderTask({ purpose: 'text', label: 'provider 探活（文本）', input: { prompt: '只回一个词：ok', maxTokens: 256 } })
    : runProviderTask({ purpose: 'embedding', label: 'provider 探活（向量）', input: { input: '探活' } })
  return sendJson(res, 200, { ok: true, jobId: job.id, async: true })
}

/** system 域端点 → handler 注册表片段（registry.mjs 聚合）。 */
export const handlers = {

  healthGet,
  knowledgeRuntimeStatusGet,
  knowledgeRuntimeInstallPlanGet,
  knowledgeRuntimeConfigPut,
  providerConfigGet,
  providerConfigPut,
  analysisStateGet,
  analysisStatePut,
  analysisRun,
  providerProbe,
  configGet,
  configPut,
  configProbe,
  jobsGet,
  jobCancel,
  jobsClear,
  briefGet,
  briefPut,
  uiStateGet,
  uiStatePut,
  uiPreferencesGet,
  uiPreferencesPut,
  dirCreate,
  filesGet,
  fsBrowse,
}
