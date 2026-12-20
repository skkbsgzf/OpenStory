# OS-324 · 逐拍主编单按节叙述（2026-12-21）

**状态：已验收**（2026-12-21，主 agent 自验；验收面 `agentic`）

> 承接 OS-323：作者说"继续，全部调节完，再给我一个稿件和透明件"。本单收掉 OS-323 留下的第 4 项——逐拍主编单 6 拍 × 5 列大表横向读太重。

## 1. 改动

`src/host/workflowAgents.mjs`（`buildTransparencyMarkdown`）：

- 有 `plan.parts`（OS-321 的分节编排）时，逐拍主编单按节分组、每拍一小段：`**第 N 节（拍 from–to）**：功能` → 一行情绪与交接 → 每拍列「塑造意义／写法指令／上下文配合／情绪落点」四条。与「分节编排」表对齐，读起来是"先看这一节干什么，再看这一拍怎么落"。
- 没归进任何节的拍，单列「未归节的拍」，不丢信息。
- 没有 `plan.parts`（旧定义／旧 record／测试桩）时保留原表格，兼容口径不变。

`test/workflowRunner.test.mjs`：OS-321 那条补四条 OS-324 断言（按节标题、两条字段行、大表头不出现）。

## 2. 验证（CHANGED / VERIFIED / LIMITATIONS）

**CHANGED**：`src/host/workflowAgents.mjs`、`test/workflowRunner.test.mjs`、`ARCHITECTURE.md`（生成段回写）、本工单。

**VERIFIED**：全量 1717 例／1714 过／0 挂／3 跳过；workflowRunner 65/65；数字锚 1717/35/169；acceptance 35/0/0；arch:check、arch:map:check、api:doc:check、branch:check 全绿。

**LIMITATIONS**：
- 只改呈现，不改主编单数据形状；旧 record 里的逐拍表仍按原表格渲染。
- 真跑交付见 `tmp/quality-lab/runs/*-jia-yan-final/`（仓外，不入库）。
