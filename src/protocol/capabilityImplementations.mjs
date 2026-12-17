import { factCapability } from '../modules/fact/index.mjs'
import { proseCapability } from '../modules/prose/index.mjs'
import { storageCapability, projectMeta } from '../modules/storage/index.mjs'
import { textCapability } from '../modules/text/index.mjs'
import { agentRuntimeCapability } from '../modules/agent-runtime/index.mjs'
import { mediaCapability } from '../modules/media/index.mjs'
import { deduceCapabilities } from '../modules/deduce/deduceCapability.mjs'
import { knowledgeRuntimeCapability } from '../modules/knowledge-runtime/index.mjs'
import { craftCapability } from '../modules/craft/index.mjs'
import { personaCapability } from '../modules/persona/index.mjs'

export const MODULE_IMPLEMENTATIONS = Object.freeze({
  fact: factCapability,
  prose: proseCapability,
  storage: storageCapability,
  text: textCapability,
  'agent-runtime': agentRuntimeCapability,
  media: mediaCapability,
  deduce: deduceCapabilities,
  'knowledge-runtime': knowledgeRuntimeCapability,
  craft: craftCapability,
  persona: personaCapability
})

/**
 * OS-193 K1：src/** 里唯一允许静态持有内核实现的对象。
 * KERNEL_CAPABILITIES 只把上面十个内核模块（fact/prose/storage/text/agent-runtime/
 * media/deduce/knowledge-runtime/craft/persona）的实现登记项摊平成具名能力句柄，
 * 供底座服务与兼容转供件按需取用；新增内核方法先改这里，不许另开静态 import 口子。
 * 注意：句柄存在只表示「可解析」；每个句柄的生产消费者按能力图 requires 决定
 * （例如 proseCompose 经 chapters 工作台的 `context.resolve('prose.compose')` 消费）。
 */
export const KERNEL_CAPABILITIES = Object.freeze({
  factStore: factCapability['fact.store'],
  factPack: factCapability['fact.pack'],
  factEnrich: factCapability['fact.enrich'],
  factEngine: factCapability['fact.engine'],
  factBooks: factCapability['fact.books'],
  factWrite: factCapability['fact.write'],
  factDomain: factCapability['fact.domain'],
  proseWrite: proseCapability['prose.write'],
  proseCompose: proseCapability['prose.compose'],
  proseRender: proseCapability['prose.render'],
  storageRoots: storageCapability['storage.roots'],
  storageScaffold: storageCapability['storage.scaffold'],
  storageInventory: storageCapability['storage.inventory'],
  projectMeta,
  textAnalyze: textCapability['text.analyze'],
  agentRuntime: agentRuntimeCapability['agent.runtime'],
  mediaGenerate: mediaCapability['media.generate'],
  mediaDescribe: mediaCapability['media.describe'],
  deduceEngine: deduceCapabilities['deduce.engine'],
  // ADR 0004：创作 workflow 的阶段/打分/自修判据（纯函数）。
  craftWorkflow: craftCapability['craft.workflow'],
  knowledgeRetrieval: knowledgeRuntimeCapability['knowledge.retrieval'],
  // OS-317：作家人格内核（核心卡/声音卡/记忆召回/判断台）。
  personaRuntime: personaCapability['persona.runtime'],
  // OS-319a：人格自有库 Markdown 篇目读写（persona.store/domain/graph）。
  personaStore: personaCapability['persona.store'],
  personaDomain: personaCapability['persona.domain'],
  personaGraph: personaCapability['persona.graph'],
  // OS-319b：人格书架（统一 owner 过滤的召回抽象）。
  personaShelf: personaCapability['persona.shelf']
})
