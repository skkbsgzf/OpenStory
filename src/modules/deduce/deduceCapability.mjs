import {
  buildFactGraph,
  detectCausalCycles,
  auditHypothesisBalance,
  auditInevitableRoots,
  validateFactGraph
} from './engine/index.mjs'
import {
  deduceOpening,
  deducePresent,
  deduceSettle,
  loadEntries,
  readFactGraphState,
  readLastTurn
} from './deduceEngine.mjs'
import {
  bridgeDeduceCandidates,
  buildDeduceLlmPort,
  generateTurnProse,
  readLegacyDeduceState,
  turnNodeWords
} from './turnProse.mjs'
import {
  appendNode,
  archiveChapter,
  createDeduceSession,
  DEDUCE_SESSION_SCHEMA,
  deduceSessionFile,
  deduceSessionPath,
  deleteDeduceSession,
  importLegacyDeduce,
  listDeduceSessions,
  loadDeduceSession,
  normalizeDeduceSession,
  readActiveSessionId,
  safeDeduceBookId,
  saveDeduceSession,
  writeActiveSessionId
} from './deduceSession.mjs'

export const deduceCapability = Object.freeze({
  deduceOpening,
  deducePresent,
  deduceSettle,
  loadEntries,
  readLastTurn,
  readLegacyDeduceState,
  bridgeDeduceCandidates,
  buildDeduceLlmPort,
  generateTurnProse,
  turnNodeWords,
  // OS-195a：会话容器读写收进 deduce 能力面，roleplay/imagegen 经 context.resolve 取句柄。
  deduceSessionSchema: () => DEDUCE_SESSION_SCHEMA,
  deduceSessionPath,
  deduceSessionFile,
  safeDeduceBookId,
  normalizeDeduceSession,
  loadDeduceSession,
  readActiveSessionId,
  writeActiveSessionId,
  listDeduceSessions,
  createDeduceSession,
  deleteDeduceSession,
  saveDeduceSession,
  appendNode,
  importLegacyDeduce,
  archiveChapter,
  // OS-263：factGraph 因果图投影与三条结构校验（纯函数）
  buildFactGraph,
  detectCausalCycles,
  auditHypothesisBalance,
  auditInevitableRoots,
  validateFactGraph,
  // OS-266：因果图只读状态（entries／fronts 原样账本／session）——端点与 MCP 经本能力面取。
  readFactGraphState
})

export const deduceCapabilities = Object.freeze({ 'deduce.engine': deduceCapability })
