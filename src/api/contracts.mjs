/**
 * OpenStory API 契约（OS-2）——纯数据＋纯函数，零依赖。
 *
 * 这份文件是 daemon 与工作台的**唯一契约源**（OS-130 契约分域）：端点形状按域切片在
 * contracts/<域>.mjs——library/chapters/fact/reference/agent/plugins/system/exchange 八域，逐字迁入、
 * 纯数据零依赖；本文件 import 各域→组装 ENDPOINTS→原 export 形状一个不变，
 * daemon.mjs 与全部测试无感。改形状＝改对应域分片，两端一起跟。
 * 校验函数不 import node:path / node:fs，任何环境（浏览器、Node、测试）都能直接载入。
 *
 * 形状描述用「字段 → 类型串」的扁平对象，看懂即可，不引 schema 库：
 *   string / integer / number / boolean / object / array / messages / true
 *   末尾 `?` 表示可选（undefined、null、空串都算没给）。
 *
 * 错误码词表分两层：
 *   · 壳层：NO_LIBRARY / PATH_ESCAPE / NOT_FOUND / INVALID_ENTRY / REVISION_MISMATCH；
 *   · 写协议：WRITE_PROTOCOL_* 由 S2（writeFactFile）的端口码透传改名，不另造语义。
 * 失败响应统一 `{ ok:false, error:{ code, message, details? } }`。
 */

import { libraryEndpoints } from './contracts/library.mjs'
import { chaptersEndpoints } from './contracts/chapters.mjs'
import { factEndpoints } from './contracts/fact.mjs'
import { referenceEndpoints } from './contracts/reference.mjs'
import { agentEndpoints } from './contracts/agent.mjs'
import { pluginsEndpoints } from './contracts/plugins.mjs'
import { systemEndpoints } from './contracts/system.mjs'
import { workflowEndpoints } from './contracts/workflow.mjs'
import { exchangeEndpoints } from './contracts/exchange.mjs'
import { scriptEndpoints } from './contracts/script.mjs'
import { knowledgeBaseEndpoints } from './contracts/knowledgeBase.mjs'
import { planEndpoints } from './contracts/plan.mjs'

/** 错误码词表（daemon 只从这里取码；测试按这里校验）。 */
export const API_ERROR_CODES = Object.freeze({
  NO_LIBRARY: 'NO_LIBRARY',
  PATH_ESCAPE: 'PATH_ESCAPE',
  NOT_FOUND: 'NOT_FOUND',
  INVALID_ENTRY: 'INVALID_ENTRY',
  REVISION_MISMATCH: 'REVISION_MISMATCH',
  WRITE_PROTOCOL_OPERATION_ID_REQUIRED: 'WRITE_PROTOCOL_OPERATION_ID_REQUIRED',
  WRITE_PROTOCOL_VALIDATION_FAILED: 'WRITE_PROTOCOL_VALIDATION_FAILED',
  WRITE_PROTOCOL_INVALID_INPUT: 'WRITE_PROTOCOL_INVALID_INPUT',
  WRITE_PROTOCOL_NOT_FOUND: 'WRITE_PROTOCOL_NOT_FOUND',
  WRITE_PROTOCOL_IO_FAILED: 'WRITE_PROTOCOL_IO_FAILED',
  // Agent 通道（OS-4）：没配端点/模型就发对话；上游不可达/非 2xx 不冒充模型回答。
  AGENT_NOT_CONFIGURED: 'AGENT_NOT_CONFIGURED',
  AGENT_UPSTREAM_ERROR: 'AGENT_UPSTREAM_ERROR',
  // 来源防护（OS-136）：Host/Origin/Sec-Fetch-Site 三道闸——非本机回环来源一律 403
  FORBIDDEN_ORIGIN: 'FORBIDDEN_ORIGIN',
  // 来源防护（OS-136）：带 body 的请求必须 content-type: application/json（允许 charset 后缀），否则 400
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  // 模块插件（OS-144）：独占端点所属模块被作者停用——数据与值保留，重新启用即恢复
  MODULE_DISABLED: 'MODULE_DISABLED',
  CAPABILITY_MISSING: 'CAPABILITY_MISSING',
  CAPABILITY_CONFLICT: 'CAPABILITY_CONFLICT',
  CAPABILITY_IN_USE: 'CAPABILITY_IN_USE',
  OVERRIDE_REJECTED: 'OVERRIDE_REJECTED',
  PLUGIN_DEGRADED: 'PLUGIN_DEGRADED',
  // 能力迁移（OS-186 / D2）：迁移器失败＝数据面故障，原格式保留、覆盖者禁用
  MIGRATION_FAILED: 'MIGRATION_FAILED',
  // 回退保护（OS-197）：数据已是新格式、路由却回落到旧供给者——拒绝静默误读
  DATA_VERSION_AHEAD: 'DATA_VERSION_AHEAD',
  // OS-234：能力 provider 未启用/缺 endpoint 或 model；配置坏档单独报 PROVIDER_CONFIG_CORRUPT
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  PROVIDER_CONFIG_CORRUPT: 'PROVIDER_CONFIG_CORRUPT',
  RUNTIME_CONFIG_CORRUPT: 'RUNTIME_CONFIG_CORRUPT',
  LIBRARY_UPGRADE_FAILED: 'LIBRARY_UPGRADE_FAILED',
  // 迁移观测（OS-221）：坏 journal／缺备份／备份哈希不符／备份路径非法／回滚未完成
  // 必须类型化点名，不许静默当健康。只读状态与备份校验共用这五个码。
  MIGRATION_JOURNAL_CORRUPT: 'MIGRATION_JOURNAL_CORRUPT',
  MIGRATION_BACKUP_MISSING: 'MIGRATION_BACKUP_MISSING',
  MIGRATION_BACKUP_HASH_MISMATCH: 'MIGRATION_BACKUP_HASH_MISMATCH',
  MIGRATION_BACKUP_PATH_INVALID: 'MIGRATION_BACKUP_PATH_INVALID',
  MIGRATION_ROLLBACK_INCOMPLETE: 'MIGRATION_ROLLBACK_INCOMPLETE',
  // OS-222：确认执行闸——确认缺失/计划缺失/root 漂移/预览后内容漂移。
  CONFIRM_REQUIRED: 'CONFIRM_REQUIRED',
  PLAN_REQUIRED: 'PLAN_REQUIRED',
  PLAN_NOT_FOUND: 'PLAN_NOT_FOUND',
  PLAN_ROOT_MISMATCH: 'PLAN_ROOT_MISMATCH',
  PLAN_STALE: 'PLAN_STALE',
  // 故事源（OS-150a）：库里还没有任何故事源条目——合法空态，不是坏档
  FACT_EMPTY: 'FACT_EMPTY',
  // 故事源（OS-150b）：故事源/ 下有档，但一本都读不出来——坏档不是空态，别让页面摆「还没有」
  FACT_UNREADABLE: 'FACT_UNREADABLE',
  // 运行时套件（OS-150b）：fixture 套件是测试夹具/骨架模板，不许被设为激活运行时
  AGENT_RUNTIME_FIXTURE: 'AGENT_RUNTIME_FIXTURE',
  // 独立知识库（OS-226～229）：坏档/预览确认/runtime 与索引状态必须类型化。
  KNOWLEDGE_LIBRARY_CORRUPT: 'KNOWLEDGE_LIBRARY_CORRUPT',
  KB_CONFIG_CORRUPT: 'KB_CONFIG_CORRUPT',
  RUNTIME_MISSING: 'RUNTIME_MISSING',
  RUNTIME_VERSION_MISMATCH: 'RUNTIME_VERSION_MISMATCH',
  INDEX_NOT_READY: 'INDEX_NOT_READY',
  STALE_INDEX: 'STALE_INDEX',
  QUERY_TIMEOUT: 'QUERY_TIMEOUT',
  INDEX_BUILD_TIMEOUT: 'INDEX_BUILD_TIMEOUT',
  REQUEST_CANCELLED: 'REQUEST_CANCELLED',
  RUNTIME_CRASHED: 'RUNTIME_CRASHED'
})

/** 当前端点的形状合同（OS-130 起按域分片，这里聚合；`path` 不含 query，query 字段在 request.query 里单列）。 */
export const ENDPOINTS = Object.freeze({
  ...libraryEndpoints,
  ...chaptersEndpoints,
  ...factEndpoints,
  ...referenceEndpoints,
  ...agentEndpoints,
  ...pluginsEndpoints,
  ...systemEndpoints,
  ...workflowEndpoints,
  ...exchangeEndpoints,
  ...scriptEndpoints,
  ...knowledgeBaseEndpoints,
  ...planEndpoints
})

export const ENDPOINT_LIST = Object.freeze(Object.values(ENDPOINTS))

/** 方法＋路径 → 端点 id；容忍结尾斜杠。找不到给 null（daemon 回 404）。 */
export function endpointFor(method, pathname) {
  const wantedMethod = String(method ?? '').toUpperCase()
  const wantedPath = String(pathname ?? '').replace(/\/+$/u, '') || '/'
  for (const [id, endpoint] of Object.entries(ENDPOINTS)) {
    if (endpoint.method === wantedMethod && endpoint.path === wantedPath) return id
  }
  return null
}

export function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]'
}

function text(value) {
  return String(value ?? '')
}

function isMissing(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
}

/** 将 query 里的数字串规整成数字；非法就保持原值交给类型校验报错。 */
function coerceType(type, value) {
  if (type === 'integer' || type === 'number') {
    if (typeof value !== 'string' || value.trim() === '') return value
    const number = Number(value)
    return Number.isFinite(number) ? number : value
  }
  return value
}

function checkOne(type, value, field, errors) {
  let kind = type
  let optional = false
  if (kind.endsWith('?')) {
    optional = true
    kind = kind.slice(0, -1)
  }
  if (isMissing(value)) {
    if (!optional) errors.push({ field, message: `${field} 必填（${type}）` })
    return
  }
  switch (kind) {
    case 'true':
      if (value !== true) errors.push({ field, message: `${field} 必须是 true` })
      return
    case 'string':
      if (typeof value !== 'string') errors.push({ field, message: `${field} 必须是字符串` })
      return
    case 'integer':
      if (!Number.isSafeInteger(value)) errors.push({ field, message: `${field} 必须是整数` })
      return
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) errors.push({ field, message: `${field} 必须是数字` })
      return
    case 'boolean':
      if (typeof value !== 'boolean') errors.push({ field, message: `${field} 必须是布尔值` })
      return
    case 'object':
      if (!isPlainObject(value)) errors.push({ field, message: `${field} 必须是对象` })
      return
    case 'string|object':
      // 联合类型（OS-306：literary 可传文字或对象）：两种都收，别的类型报清楚。
      if (typeof value !== 'string' && !isPlainObject(value)) errors.push({ field, message: `${field} 必须是文字或对象` })
      return
    case 'array':
      if (!Array.isArray(value)) errors.push({ field, message: `${field} 必须是数组` })
      return
    case 'messages':
      if (!Array.isArray(value) || value.length === 0) {
        errors.push({ field, message: `${field} 必须是非空消息数组` })
        return
      }
      value.forEach((item, index) => {
        if (!isPlainObject(item) || typeof item.role !== 'string' || typeof item.content !== 'string') {
          errors.push({ field: `${field}[${index}]`, message: '每条消息必须是 { role:string, content:string }' })
        }
      })
      return
    default:
      errors.push({ field, message: `${field} 的契约类型 ${type} 未定义` })
  }
}

function validateShape(shape, input, errors, options = {}) {
  const value = isPlainObject(input) ? input : {}
  for (const [field, type] of Object.entries(shape)) {
    const given = options.coerce ? coerceType(type.replace(/\?$/u, ''), value[field]) : value[field]
    checkOne(type, given, field, errors)
    if (options.coerce) value[field] = given
  }
  return value
}

/**
 * 请求校验：query 端点允许全是字符串（HTTP query 本来就是字符串），会把 integer 规整成数字；
 * body 端点按 JSON 原类型校验。返回 `{ ok, errors, value }`，value 是规整后的副本。
 *
 * `validateRequestShape` 是形状层的唯一校验口——静态契约与本机模块运行期自带契约
 * 都走它，保证分派/校验/错误信封与内置端点是同一套。
 */
export function validateRequestShape(endpoint, input = {}) {
  const errors = []
  if (endpoint?.request?.query) {
    const value = validateShape(endpoint.request.query, input, errors, { coerce: true })
    return { ok: errors.length === 0, errors, value }
  }
  const value = validateShape(endpoint?.request?.body ?? {}, input, errors)
  return { ok: errors.length === 0, errors, value }
}

export function validateRequest(endpointId, input = {}) {
  const endpoint = ENDPOINTS[endpointId]
  if (!endpoint) return { ok: false, errors: [{ field: 'endpoint', message: `未知端点 ${endpointId}` }], value: {} }
  return validateRequestShape(endpoint, input)
}

/** 响应校验：daemon 发出去之前、测试断言形状时共用。 */
export function validateResponse(endpointId, payload = {}) {
  const endpoint = ENDPOINTS[endpointId]
  if (!endpoint) return { ok: false, errors: [{ field: 'endpoint', message: `未知端点 ${endpointId}` }] }
  const errors = []
  validateShape(endpoint.response, payload, errors)
  return { ok: errors.length === 0, errors }
}

/** 按任意契约形状校验响应（静态端点与本机运行期契约共用）。 */
export function validateResponseShape(shape, payload = {}) {
  const errors = []
  validateShape(shape, payload, errors)
  return { ok: errors.length === 0, errors }
}

/** 失败载荷（daemon 与测试共用一套形状）。 */
export function errorEnvelope(code, message, details) {
  const error = { code: String(code), message: text(message) }
  if (details && Object.keys(details).length) error.details = details
  return { ok: false, error }
}

/** 库记录规整：只保底 path，其余字段缺了就补人话默认值。 */
export function normalizeLibraryRecord(value) {
  if (!isPlainObject(value)) return null
  const path = text(value.path).trim()
  if (!path) return null
  const fallbackName = path.replace(/[\\/]+$/u, '').split(/[\\/]/u).pop() || path
  return {
    path,
    name: text(value.name).trim() || fallbackName,
    kind: text(value.kind).trim() || '未分类',
    count: Number.isSafeInteger(Number(value.count)) && Number(value.count) >= 0 ? Number(value.count) : 0,
    // 清单里的时间字段叫 addedAt（见 libraryManifest 的读侧）；契约对外叫 at，这里做唯一一次映射。
    at: text(value.at).trim() || text(value.addedAt).trim()
  }
}

/** 清单规整：坏条跳过、按路径去重（Windows 大小写不敏感），保留先出现的（即较新的）。 */
export function normalizeLibraries(raw) {
  const libraries = []
  const warnings = []
  if (!Array.isArray(raw)) return { libraries, warnings }
  const seen = new Set()
  raw.forEach((item, index) => {
    const record = normalizeLibraryRecord(item)
    if (!record) {
      warnings.push({ code: 'LIBRARY_ENTRY_SKIPPED', index, message: '库里有一条记录没有 path，已跳过' })
      return
    }
    const key = record.path.replaceAll('\\', '/').replace(/\/+$/u, '').toLowerCase()
    if (seen.has(key)) {
      warnings.push({ code: 'LIBRARY_ENTRY_DUPLICATE', path: record.path, message: '同一路径重复登记，保留先出现的一条' })
      return
    }
    seen.add(key)
    libraries.push(record)
  })
  return { libraries, warnings }
}
