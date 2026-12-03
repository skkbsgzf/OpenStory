import { deduceCapabilities } from './deduceCapability.mjs'
import { setFactHandles } from './engine/factPort.mjs'
import { setKnowledgeAskHandle } from './engine/candidates.mjs'
import { setTurnProseAgentRuntime } from './turnProse.mjs'

export { deduceCapabilities }

export async function activate(context) {
  context.resolve('base.naming', { min: 1 })
  // OS-193 K2：内核之间只经能力句柄——装载期取 fact 句柄存进引擎的闭包，不再静态 import 实现。
  const store = context.resolve('fact.store', { min: 3 })
  const pack = context.resolve('fact.pack', { min: 1 })
  const domain = context.resolve('fact.domain', { min: 1 })
  setFactHandles({ store, pack, domain })
  // OS-195b：对话通道经句柄取用后显式注入 turnProse，内核→内核不走 protocol 转供。
  const agentRuntime = context.resolve('agent.runtime', { min: 1 })
  setTurnProseAgentRuntime(agentRuntime)
  // OS-270（隐藏缺口 2）：推演考据段经宿主端点分派 knowledgeAsk，不 import knowledge-base 内部。
  // 这是「接入最小必要」改动：只加这一行注入，不碰 267/271/273/274 的新文件与核心实现。
  const invoke = typeof context.host?.invokeEndpoint === 'function' ? context.host.invokeEndpoint : null
  setKnowledgeAskHandle(invoke
    ? (root, request) => invoke('knowledgeAsk', root, { ...request, wait: true }, context.host.env)
    : null)
  return { capabilities: deduceCapabilities }
}
