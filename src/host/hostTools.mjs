/**
 * OS-194：模块 handler 的宿主工具注入口。
 *
 * handler 归位到 src/modules/<id>/ 后受 S2.1 约束（模块只许 node:/protocol/本模块），
 * 不能再静态 import src/api/** 与 src/host/**。这里把契约词汇与 HTTP/授权管线收成一只
 * 只读工具袋，由 src/host/moduleLoader.mjs 在 activate(context) 时注入 `context.host`，
 * 模块 handler 从闭包取用——实现仍只有一份（真实源文件），不复制、不另造口径。
 *
 * 内核能力不在这里：fact/deduce/prose/media/agent-runtime 一律经 context.resolve(id)
 * 取句柄（OS-193 K2），宿主工具袋只放非内核的宿主面与契约纯函数。
 */
import { API_ERROR_CODES, isPlainObject, validateRequest, validateResponse } from '../api/contracts.mjs'
import { sendError, sendJson, text, DEFAULT_PORT } from './http.mjs'
import { authorizeRoot, createRootAllowlist, resolveInsideRoot } from './authorize.mjs'
import { suiteValue } from '../services/suites.mjs'
import { submitJob } from './jobCenter.mjs'
import { readProviderConfig, providerConfigForModules } from './providerConfig.mjs'
import { runTextOnce } from './providerTasks.mjs'
import { runtimeStatus, knowledgeRuntimeOptions } from './knowledgeRuntimeManager.mjs'

export const HOST_TOOLS = Object.freeze({
  apiErrors: API_ERROR_CODES,
  isPlainObject,
  validateRequest,
  validateResponse,
  sendError,
  sendJson,
  text,
  defaultPort: DEFAULT_PORT,
  authorizeRoot,
  resolveInsideRoot,
  suiteValue,
  submitJob,
  // OS-234：能力 provider 配置（短任务上游）与运行时状态——工作台要把它们注入检索句柄，
  // 但按边界规则不能直接 import src/host/**，所以经宿主工具袋只读取用。
  readProviderConfig,
  runtimeStatus,
  providerConfigForModules,
  knowledgeRuntimeOptions,
  // OS-264：模块要「单次问模型」（知识库问答），但不能 import src/host/**。
  // runTextOnce 是 provider 短任务通道的既有单发入口，经工具袋转供，不另造一套。
  // 注意：调用方必须把宿主环境传进来（runText({..., env: host.env})）——daemon 的
  // context.env 是本次进程的真实环境（测试里是临时 LOCALAPPDATA），不能退回 process.env。
  runText: runTextOnce,
  // OS-270：模块要「经端点分派消费别的模块」（备课包知识格／推演考据段调 knowledgeAsk），
  // 同样不能 import src/host/** 或 knowledge-base 内部。invokeEndpoint 经 handlerFor 取
  // 当前库的 handler，再以最小 ctx 调用并回契约响应——daemon 的授权/停用闸由 handlerFor
  // 与 allowlist 同一口径负责，不另造端点分派。动态 import 只断 hostTools↔handlerTable 的静态环。
  invokeEndpoint
})

/**
 * OS-270：按库快照分派一次模块端点，返回契约响应本体（含 ok/code 信封）。
 * 只给「内核件经端点取用别的模块」用；写响应仍是 handler 自己的 sendJson/sendError。
 *
 * @param {string} endpointId 契约端点 id（如 'knowledgeAsk'）
 * @param {string} root 库根（进 handlerFor 的快照键，也进 allowlist 授权）
 * @param {object} request 契约 request body
 * @param {object} env 宿主环境（测试注入临时 LOCALAPPDATA，绝不回落 process.env）
 */
async function invokeEndpoint(endpointId, root, request, env = process.env) {
  // 白名单：只放 OS-270 所需的只读问答端点与 OS-318 主编查资料需要的只读目录/读文档端点，
  // 不给全部模块开放任意 handler 分派。
  if (!['knowledgeAsk', 'knowledgeDocumentsGet', 'knowledgeDocumentGet', 'planWrite', 'referenceGet', 'referenceNoteGet', 'referenceNotePut'].includes(endpointId)) {
    return { ok: false, code: 'INVALID_ENTRY', message: `invokeEndpoint 不接受端点：${endpointId}` }
  }
  let handler
  try {
    const table = await import('./handlerTable.mjs')
    handler = await table.handlerFor(endpointId, root, env)
  } catch (error) {
    // 激活失败等宿主故障照实回类型化错误，不冒充「无考据」——调用方据此标降级原因。
    return { ok: false, code: error?.code || 'PLUGIN_DEGRADED', message: String(error?.message || error) }
  }
  if (!handler) return { ok: false, code: 'MODULE_DISABLED', message: `端点不可用：${endpointId}` }
  let status = 200
  let payload = null
  const res = {
    writeHead(code) { status = Number(code) || 200; return res },
    end(chunk) { payload = chunk ? JSON.parse(String(chunk)) : null; return res }
  }
  try {
    await handler({
      req: null,
      res,
      url: '',
      request,
      context: { env },
      allowlist: createRootAllowlist([{ path: root }], [root]),
      loaded: null
    })
  } catch (error) {
    return { ok: false, code: error?.code || 'PLUGIN_DEGRADED', message: String(error?.message || error) }
  }
  return payload && typeof payload === 'object' ? payload : { ok: false, code: 'PLUGIN_DEGRADED', message: `端点响应非法：${endpointId}（HTTP ${status}）` }
}
