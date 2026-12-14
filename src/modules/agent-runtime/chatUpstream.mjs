/**
 * 聊天上游解析（OS-9/OS-82，OS-141 daemon 拆分落位）——「文本模型在哪、怎么调」的唯一解析层。
 *
 * 三种上游收敛到同一次「单发单收」（chatCompleteViaUpstream）：
 *   · endpoint  → HTTP chat/completions（保留：本机 sidecar 一类也算 endpoint，但不是主路径）
 *   · cli       → 一次性子进程（cli-bridge.runCliChat），stdout 即回包
 *   · dsh-cli   → 一 run 一进程（dsh-cli.runDshStdio），收 delta 拼成回包
 * 活动 kit 优先（sidecar 拉起/endpoint 直连），不可达且 Pi 有配置＝兜底＋notice；
 * 无 kit 或选了 Pi＝走 daemon 本机端点配置。凭据只在本机，不回显。
 * 全仓只此一份定义；handler 一律从这里 import，不许复制。
 */
import { API_ERROR_CODES } from '../../protocol/apiErrors.mjs'
import { configTextBlock, configAgentBlock, loadConfigV2, text } from './config.mjs'
import { loadRuntimeKitFacts } from '../../protocol/shelfManifests.mjs'
import { probeRuntimeKit, ensureSidecar } from './runtimeSidecar.mjs'
import { resolveDshRun } from './dsh-bridge.mjs'
import { runCliChat } from './cli-bridge.mjs'
import { runDshStdio } from './dsh-cli.mjs'
import { resolveToolParams, channelDirective, mergeSuiteToolParams } from './toolParams.mjs'
import { loadSuiteToolParams } from '../../protocol/suiteToolParams.mjs'

/**
 * 上游解析（OS-9）：活动 kit 优先（sidecar 拉起/endpoint 直连），不可达且 Pi 有配置＝兜底＋notice；
 * 无 kit 或选了 Pi＝走 daemon 本机端点配置。凭据只在本机，不回显。
 */
function piUpstream(config) {
  const textBlock = configTextBlock(config)
  const endpoint = text(textBlock.endpoint).trim()
  if (!endpoint) {
    return { ok: false, code: API_ERROR_CODES.AGENT_NOT_CONFIGURED, message: '还没配置模型端点：点 Agent 列右上角的齿轮，填 OpenAI 兼容端点，或选一个运行时套件' }
  }
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, code: API_ERROR_CODES.INVALID_ENTRY, message: '模型端点只支持 http/https' }
    }
  } catch {
    return { ok: false, code: API_ERROR_CODES.INVALID_ENTRY, message: `配置的模型端点不是有效 URL：${endpoint}` }
  }
  return {
    ok: true,
    url: endpoint,
    headers: {
      // opencode /zen/go 要求每次请求带唯一 session 头，否则 400 MissingSessionID；普通端点会忽略。
      'x-opencode-session': globalThis.crypto?.randomUUID?.() ?? `os-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      ...(textBlock.apiKey ? { authorization: `Bearer ${textBlock.apiKey}` } : {})
    },
    // 模型：对话模型优先，留空回落到 Agent 默认档（「OpenStory 默认模型」）
    model: text(textBlock.model || configAgentBlock(config).defaultModel).trim(),
    runtimeName: 'Pi 兜底'
  }
}

function fallbackToPi(config, reason) {
  const pi = piUpstream(config)
  if (pi.ok) return { ...pi, notice: `${reason}——本次用 Pi 兜底` }
  return { ok: false, code: API_ERROR_CODES.AGENT_UPSTREAM_ERROR, message: `${reason}，且 Pi 兜底也没有可用端点（${pi.message}）` }
}

export async function resolveChatUpstream(config, context = {}) {
  const upstream = await resolveUpstreamRaw(config, context)
  if (!upstream?.ok) return upstream
  const tools = config?.toolParams?.tools
  // OS-283 P1：套件声明层挂在 upstream 上（catalog < suite < user < callSite）。
  // 只读装载，读崩了当没有声明——参数面缺失不该让整条创作链起不来。
  const suite = await resolveSuiteToolLayer(context)
  return {
    ...upstream,
    // OS-283：把创作工具参数的用户层覆盖表挂在 upstream 上——调用点因此不必知道
    // 配置在哪、怎么读；chatCompleteViaUpstream 拿它做四层覆盖链的第三层。
    toolParams: tools && typeof tools === 'object' && !Array.isArray(tools) ? tools : {},
    suiteToolParams: { tools: suite.tools, sources: suite.sources },
    // 套件声明本身有问题时如实带出去（装载期就能看见，不等到跑一次创作才发现）。
    ...(suite.warnings.length ? { suiteToolParamWarnings: suite.warnings } : {})
  }
}

/**
 * 套件声明层：只认「这个库」的启停状态；拿不到库根时回落机器级（与套件治理的既有读法一致）。
 * 设置页也要这一层——它得知道「这支笔现在的基线是产品默认还是某个套件声明的」，
 * 否则滑杆摆的是产品默认、实际发出去的是套件值，界面就在骗人。
 */
export async function resolveSuiteToolLayer({ suitesDirs = [], suiteStatePath = '', root = '' } = {}) {
  try {
    const loaded = await loadSuiteToolParams({ suitesDirs, suiteStatePath, root })
    const merged = mergeSuiteToolParams(loaded.declarations)
    return { tools: merged.tools, sources: merged.sources, warnings: [...(loaded.warnings ?? []), ...merged.warnings] }
  } catch (error) {
    return {
      tools: {},
      sources: {},
      warnings: [{ code: 'SUITE_TOOL_PARAMS_UNREADABLE', message: `套件创作工具参数装载失败（按没有声明处理）：${text(error?.message ?? error)}` }]
    }
  }
}

async function resolveUpstreamRaw(config, context) {
  const textBlock = configTextBlock(config)
  const activeKitId = text(textBlock.runtime).trim()
  if (!activeKitId) return piUpstream(config)
  const { kits } = loadRuntimeKitFacts(context.runtimesDirs)
  const kit = kits.find((item) => item.id === activeKitId)
  if (!kit) return fallbackToPi(config, `运行时套件 ${activeKitId} 不在货架上了`)
  const headers = { 'x-opencode-session': globalThis.crypto?.randomUUID?.() ?? `os-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, ...(kit.apiKey ? { authorization: `Bearer ${kit.apiKey}` } : {}) }
  if (kit.kind === 'endpoint') {
    return { ok: true, url: `${kit.url}${kit.chatPath}`, headers, model: kit.model, runtimeName: kit.name }
  }
  if (kit.kind === 'cli') {
    // CLI 嫁接：不走 HTTP——上游是一次性子进程（handleAgentChat 里 execute）
    const probed = await probeRuntimeKit(kit)
    if (probed.installed !== true) {
      return fallbackToPi(config, `CLI 不可用：${kit.name}（${probed.message ?? '未安装'}）`)
    }
    return { ok: true, execute: 'cli', kit, model: kit.model, runtimeName: kit.name }
  }
  if (kit.kind === 'dsh') {
    const run = await resolveDshRun(kit, { env: context.env })
    if (!run.ok) return fallbackToPi(config, `DSH 不可用：${run.message}`)
    // 推理深度（OS-39）：kit manifest / 本机配置里给了才发；不给＝用 DSH 自己的默认档
    const reasoningEffort = text(kit.reasoningEffort || textBlock.reasoningEffort).trim()
    // 模型（S4）：设置页选的 DSH 模型（provider/id）优先；没选＝用 kit manifest 的缺省档
    const model = text(textBlock.model || configAgentBlock(config).defaultModel).trim() || kit.model
    if (run.mode === 'cli') {
      // CLI stdio（od 协议）：一 run 一进程
      return { ok: true, execute: 'dsh-cli', dshRun: run, kit, model, reasoningEffort, runtimeName: kit.name }
    }
    return { ok: true, url: run.url, headers, model, runtimeName: kit.name }
  }
  const up = await ensureSidecar(kit, { env: context.env })
  if (!up.ok) return fallbackToPi(config, `运行时 ${kit.name} 起不来（${up.message}）`)
  return { ok: true, url: `http://127.0.0.1:${up.port}${kit.chatPath}`, headers, model: kit.model, runtimeName: kit.name }
}

/** 三通道对话补全（cli / dsh-cli / http）——返回 { text, applied } 或 { error, applied }，不抛。
 *  OS-82：从 generateTurnProse 抽出来共用——推演「戏剧」候选（llmPort.complete）与
 *  成文走同一份上游解析与通道，不引入第二套模型配置。剥代码围栏对 prose 与 JSON 提议都无害。
 *  OS-283：温度/字数不再由调用点写死——toolId 指向创作工具目录（toolParams.mjs），
 *  再叠用户全局覆盖（upstream.toolParams）与本次调用传参（params / 显式 maxTokens·temperature）；
 *  没有采样旋钮的通道把温度意图翻成 system 前缀＋推理档位，并在 applied.emulated
 *  里如实标注「这次是近似，不是真采样」——不假装参数生效。 */
export async function chatCompleteViaUpstream({ upstream, toolId = '', params = {}, system, user = '', maxTokens, temperature, cwd = '' } = {}) {
  if (!upstream?.ok) return { error: '模型不可用' }
  const channel = upstream.execute === 'cli' ? 'cli' : upstream.execute === 'dsh-cli' ? 'dsh-cli' : 'http'
  const callSite = { ...(params && typeof params === 'object' && !Array.isArray(params) ? params : {}) }
  if (maxTokens !== undefined && maxTokens !== null) callSite.maxTokens = maxTokens
  if (temperature !== undefined && temperature !== null) callSite.temperature = temperature
  const tuned = resolveToolParams({ toolId, upstream, callSite })
  const directive = channelDirective({ channel, temperature: tuned.values.temperature })
  const applied = {
    toolId: tuned.toolId,
    channel,
    temperature: tuned.values.temperature,
    maxTokens: tuned.values.maxTokens,
    sources: tuned.sources,
    ...(tuned.values.topP !== undefined ? { topP: tuned.values.topP } : {}),
    ...(tuned.values.presencePenalty !== undefined ? { presencePenalty: tuned.values.presencePenalty } : {}),
    ...(tuned.values.frequencyPenalty !== undefined ? { frequencyPenalty: tuned.values.frequencyPenalty } : {}),
    emulated: directive.emulated,
    band: directive.band,
    ...(directive.note ? { note: directive.note } : {})
  }
  const prompt = user ? `${system}\n\n${user}` : system
  // 只有无采样旋钮的通道才挂语义前缀——HTTP 真发 temperature，不必在提示词里绕一圈。
  const emulatedPrompt = directive.systemPrefix ? `${prompt}\n\n${directive.systemPrefix}` : prompt
  try {
    let raw = ''
    if (upstream.execute === 'cli') {
      const run = await runCliChat(upstream.kit, [{ role: 'user', content: emulatedPrompt }], { model: upstream.model })
      if (!run.ok) throw new Error(run.message)
      raw = text(run.text)
    } else if (upstream.execute === 'dsh-cli') {
      let collected = ''
      // 显式设置的推理档位（设置页/kit manifest）永远盖过按温度推断的档位。
      const reasoningEffort = upstream.reasoningEffort || directive.reasoningEffort
      const result = await runDshStdio({
        dshCmd: upstream.dshRun.dshCmd,
        profile: upstream.dshRun.profile,
        ...(cwd ? { cwd } : {}),
        prompt: emulatedPrompt,
        ...(reasoningEffort ? { reasoningEffort } : {}),
        inactivityMs: 180_000,
        // 内部非流式短任务：单轮静默即判，不做多轮确认（保持原有手感）。
        stuckPolls: 1,
        timeoutMs: 600_000,
        onText: (piece) => { collected += piece }
      })
      if (!result.ok) throw new Error(result.message || result.code || 'unknown')
      raw = text(collected || result.text || '')
    } else {
      const response = await fetch(upstream.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...upstream.headers },
        body: JSON.stringify({
          model: upstream.model,
          messages: [{ role: 'system', content: system }, ...(user ? [{ role: 'user', content: user }] : [])],
          max_tokens: applied.maxTokens,
          temperature: applied.temperature,
          ...(applied.topP !== undefined ? { top_p: applied.topP } : {}),
          ...(applied.presencePenalty !== undefined ? { presence_penalty: applied.presencePenalty } : {}),
          ...(applied.frequencyPenalty !== undefined ? { frequency_penalty: applied.frequencyPenalty } : {}),
          stream: false
        }),
        signal: AbortSignal.timeout(180_000)
      })
      if (!response.ok) throw new Error(`LLM HTTP ${response.status}`)
      const data = await response.json()
      raw = text(data.choices?.[0]?.message?.content ?? '')
    }
    const out = raw.replace(/^```[^\n]*\n/u, '').replace(/\n```$/u, '').trim()
    if (!out) return { error: '模型返回为空', applied }
    return { text: out, applied }
  } catch (error) {
    return { error: text(error?.message || error) || '模型不可用', applied }
  }
}

/** 解析全局文本模型上游（读不到/没配返回 null）。root ＝ 当前库（套件声明层按库判启停）。 */
export async function resolveUpstreamSafe({ context, root = '' }) {
  try {
    const { config } = await loadConfigV2(context.agentConfigPath)
    const upstream = await resolveChatUpstream(config, root ? { ...context, root } : context)
    return upstream?.ok ? upstream : null
  } catch { return null }
}
