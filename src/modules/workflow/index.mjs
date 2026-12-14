import { workbenchEntry } from '../../protocol/moduleEntry.mjs'

/**
 * 创作流水线工作面（ADR 0004）。
 *
 * 端点与编排归宿主（workflowStart/Get/Cancel）：S0–S2 要写 brief、S3/S4 要写故事源、
 * S5 要写正文，这三处都是宿主写协议；工作台按边界规则（R-a/R-b）碰不到。
 * 本模块只提供面板与页面注册，能力依赖 craft.workflow@1（阶段/打分/自修判据）。
 */
export const activate = workbenchEntry({
  requires: [{ id: 'craft.workflow', min: 1 }],
  pages: { workflow: { id: 'workflow', label: '创作' } }
})
