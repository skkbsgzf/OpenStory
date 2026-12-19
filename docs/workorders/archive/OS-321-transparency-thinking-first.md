# OS-321 · 透明交付：编排层与思考优先（批次，2026-12-19）

**状态：已验收**（2026-12-19，主 agent 自验；验收面 `agentic`）

> 作者口径：「透明工作件里面，一些深度思考、规划和编排还不足够，形式的内容有点太多了。」
>
> 定位：这不是加新能力，是**把已经想过的东西按重要顺序交出来**——主编的谋意/编排/逐拍先行，正文与执行证据在后；同时修 V15 里两条确定性误报。

## 1. 诊断（改前实测）

拿 `tmp/os320-run/run-20261218075548/lib/正文/.001-她.透明交付.md`（54,518 字节）按节量化：

| 节 | 字节 | 性质 |
|---|---:|---|
| 成品正文 | 3,344 | 交付物 |
| 主编怎么想（含人格/知识/谋篇/逐拍/rubric/motifs） | 19,006 | 思考 |
| 写手系统人设＋委派指令＋逐条工具表 | 22,910 | 形式证据 |
| 流程遵循度审计（完整 JSON） | 8,358 | 形式证据 |

（按字符计；同一段按 UTF-8 字节计约 51,492。）

三个缺口：
1. **没有编排层**：拍怎么装成节是运行时 `beatRangeOf` 均分，主编没决策，透明件也没有这一层；只看得到逐拍单与谋篇单，看不到"为什么这三拍是一节"。
2. **顺序倒置**：正文在最前，思考夹在中间，形式证据（9000 字技能全文、工具表、审计 JSON）占了一半篇幅。
3. **V15 两条确定性误报**：`planLanding` 的 3-gram 单路锚在正文改写后漏检（`tmp/os320-run/...` 真跑 5 件全报"一次没露面"）；高潮节硬取正文末节，与 planSteps 声明的落点拍号尺度错位。

## 2. 改动

### 2.1 编排层 `plan.parts`（主编单 → 写手切片 → 透明件）

- `src/modules/craft/defaultWorkflow.mjs`：S4.8 输出契约加 `plan.parts[{from,to,function,turn,handoff}]`；提示词要求"按功能与情绪分段，各节功能各有分工"，正向表述（过 OS-320b 正向化测试）。
- `src/host/workflowRunner.mjs`：四发合并时按 `from-to` 去重、按起拍排序，与 `plan.beats` 同口径；`read_editor_order` 工具描述同步。
- `src/protocol/workflowRequirement.mjs`：`sectionSliceOf` 把 `plan.parts` 整段下发（分节编排是全局决策，不按拍过滤）；`sliceVersion` 不动。
- `src/host/workflowAgents.mjs`：谋篇单里新增「分节编排（拍怎么装成节）」表，位置在逐拍主编单之前。

### 2.2 透明件重排（思考在前、证据附后）

新顺序：`一、谋意` → `二、编排与逐拍` → `三、成品正文` → `附录 A · 写手指令与工具` → `附录 B · 流程遵循度审计`。

- 写手系统提示**不再重印 9000 字技能全文**：只印人设本体与「工作方式（必须照做）」实际约束，技能按标题列清单；全文落 `record.transparency.writer.systemPrompt`（`workflowRunner.mjs` 新增该字段），不丢信息。
- 原有测试断言（谋篇单在逐拍单之前、节奏骨架、退场与收束、逐拍表格、OS-310 回批说明）逐条保留。

### 2.3 V15 两条误报

`src/modules/craft/plotGates.mjs`：

- `anchorsOf` 补 2 字物证词兜底（停用虚词格栅）；`hitOf` 给引号/数字/3-gram/2 字词分 4/3/2/1 级，`landingSectionOf` 遍历所有节取**最高分节**为真落点——泛词在第一节抢走落点的问题随之解决。
- `planLanding` 的"高潮节"从硬取正文末节改为**实际落点最集中的节**；末节号另在 `measured.landing` 出读数，`measured` 既有形状不变（下游与测试按原键读）。
- 真跑复现：`os320` 的 5 条"一次没露面"＋1 条"高潮节摊开 0 件"→ 全部清零（`issues: []`）。

## 3. 验证（CHANGED / VERIFIED / LIMITATIONS）

**CHANGED**：`src/modules/craft/defaultWorkflow.mjs`、`src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs`、`src/protocol/workflowRequirement.mjs`、`src/modules/craft/plotGates.mjs`、`test/workflowRunner.test.mjs`、`test/workflowRequirement.test.mjs`、`test/plotGates.test.mjs`、`docs/number-anchors.json`、`AGENTS.md`、`README.md`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`ARCHITECTURE.md`、本工单。

**VERIFIED**：
- 全量单测 `CHROMIUM_PATH=… node --test test/*.test.mjs`：**1716 例／1713 过／0 挂／3 跳过**（改前 1714）。
- 数字锚（带 `CHROMIUM_PATH`）：✓ 1716 例／门禁 35／端点 169／app.js 9240≤10500。
- `node tools/acceptance/acceptance.mjs`：**35 过／0 挂／0 警**。
- `npm run arch:check`／`arch:map:check`／`api:doc:check`／`branch:check`：全绿。
- 真跑反证：`planLanding(os320.planSteps, os320.text)` → `issues: []`，`landing={climaxSection:1,lastSection:3,bySection:{1:5}}`。

**LIMITATIONS**：
- V15 的 S5.6 `payoff.loss` 空（真跑第 10 拍）与 S4.6 三条"旧账后无回击"未改：前者是启发式读数对家庭伦理题材的适配问题（该篇代价落在主角自己身上，不是"对手失去什么"），后者是模型真没排——都不是确定性误报，不擅自放宽判定口径。
- 编排层 `plan.parts` 是主编建议；写手实际分节仍由工作流 `sections` 决定，两者可能不同一——透明件按主编建议展示，写手按实际节数取值，这是设计（作者 12-18 口径：不设硬阈）。
- 本轮未做真模型重跑（1 小时级）；验证走桩测＋既有真跑数据反证。
