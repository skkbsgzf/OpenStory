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
  generateCandidateDraft,
  generateTurnProse,
  readLegacyDeduceState,
  turnNodeWords
} from './turnProse.mjs'
import { DEDUCE_DRAFT_SYSTEM_PROMPT, buildDraftPrompt } from './deduceNarrative.mjs'
import { DEDUCE_DRAMA_SYSTEM_PROMPT } from './engine/candidates.mjs'
import { SCREEN_REJECT_LIMIT_PER_ROUND } from './engine/sessionState.mjs'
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
  // OS-268：✦ 采纳候选 → 成书叙述体草稿（进待确认卡前不落任何文件）。
  generateCandidateDraft,
  // 双叙述纪律的两份常量与拒收上限：经取值函数转出（能力面只暴露函数，形状金样不变）。
  draftSystemPrompt: () => DEDUCE_DRAFT_SYSTEM_PROMPT,
  dramaSystemPrompt: () => DEDUCE_DRAMA_SYSTEM_PROMPT,
  buildDraftPrompt,
  screenRejectLimit: () => SCREEN_REJECT_LIMIT_PER_ROUND,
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
