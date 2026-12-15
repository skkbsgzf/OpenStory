import * as workflow from './workflow.mjs'
import * as defaults from './defaultWorkflow.mjs'
import * as v4gates from './v4gates.mjs'
import * as plotGates from './plotGates.mjs'
import * as collab from './collab.mjs'

/** craft.workflow@1：纯函数能力面（阶段/打分/自修判据/stale）。零 I/O、零模块依赖。 */
export const craftCapability = Object.freeze({
  'craft.workflow': Object.freeze({
    // 词表常量必须经取值函数转出：能力解析只会把 function 成员搬进句柄，裸常量会被静默丢掉。
    workflowVersion: () => workflow.WORKFLOW_VERSION,
    stages: () => workflow.STAGES,
    stageIds: () => workflow.STAGE_IDS,
    defaultThresholds: () => workflow.DEFAULT_THRESHOLDS,
    normalizeThresholds: workflow.normalizeThresholds,
    textMetrics: workflow.textMetrics,
    formScore: workflow.formScore,
    craftScore: workflow.craftScore,
    totalScore: workflow.totalScore,
    scoreStage: workflow.scoreStage,
    isStale: workflow.isStale,
    nextStage: workflow.nextStage,
    summarizeRun: workflow.summarizeRun,
    budgetExceeded: workflow.budgetExceeded,
    // OS-308：流程遵循度审计（主编单完整性＋写手兑现＋问题归主编维度）。
    auditProcess: workflow.auditProcess,
    // 内置工作流定义（数据）：编排器只认定义，不认写死的阶段表（OS-297）。
    defaultWorkflow: () => defaults.DEFAULT_WORKFLOW,
    builtinWorkflows: () => defaults.BUILTIN_WORKFLOWS,
    defaultWorkflowId: () => defaults.DEFAULT_WORKFLOW_ID,
    // v4 的两道确定性闸（OS-300）：不交给模型自检，规则可复跑。
    readabilityCheck: v4gates.readabilityCheck,
    firstMentionReport: v4gates.firstMentionReport,
    // OS-303：三道内容闸（插叙配对／计划兑现／爽点兑现）。同样取函数值——裸常量会被解析层丢掉。
    flashbackPairs: plotGates.flashbackPairs,
    planLanding: plotGates.planLanding,
    payoffLanded: plotGates.payoffLanded,
    v4Judgment: () => v4gates.V4_JUDGMENT,
    // OS-304：人机协同原语（提问卡／批注／冻结／改稿指令）——纯函数零 I/O，同样经取值函数转出。
    normalizeAskQuestions: collab.normalizeAskQuestions,
    applyAnswers: collab.applyAnswers,
    normalizeAnnotation: collab.normalizeAnnotation,
    openAnnotations: collab.openAnnotations,
    isFrozen: collab.isFrozen,
    buildRevisePrompt: collab.buildRevisePrompt,
    checkReviseOutput: collab.checkReviseOutput,
    annotationKinds: () => collab.ANNOTATION_KINDS,
    collabSchema: () => collab.COLLAB_SCHEMA
  })
})

export async function activate() {
  return { capabilities: craftCapability }
}
