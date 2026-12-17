# OS-297 · 工作流定义驱动与任意能力组合

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 78dcdb2；workflowSpec 定义即数据＋步骤白名单＋编排器按定义跑）

日期：2026-12-14。分支：`develop`。来源：作者原话——「workflow 可以封装内部的任意能力组合」，
以及「整个框架的缺口你批量盘点，盘点后提单执行」。

## 为什么要开这张单

编排器（`src/host/workflowRunner.mjs`）把 S0–S6 七段与七份提示词**写死在代码里**。
代价已经付过一次：OS-290 查实的「第 ② 层被绕过」——`prose.render` 有能力、有端点、有 MCP，
编排器却绕过它去裸调模型，于是 S5 的 craft 分**恒为 0**。写死阶段表就是写死绕过方式：
作者想加一段、想换顺序、想让某段直接调能力而不是问模型，都得改宿主代码。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 定义形状与能力白名单（纯函数零 I/O） | `src/protocol/workflowSpec.mjs` | `WORKFLOW_DEF_SPEC='openstory.workflow-def@1'`；`STEP_USES` 八项；`validateWorkflowDefinition`／`stageIdsOf`／`isStepStage`／`resolveRef` |
| 2 | 内置定义（内容从代码搬成数据） | `src/modules/craft/defaultWorkflow.mjs` | `craft-default` 十段（OS-301 由 7 段扩到 10 段）；提示词从旧 `STAGE_PROMPTS` **逐字**搬来（不改文案）；`S5.contract:true`、`S5.sections:10`、`S4.split:2` |
| 3 | 步骤执行器（能力组合的落地层） | `src/host/workflowSteps.mjs` | 八个适配器：`llm`／`text.analyze`／`prose.render`／`prose.check`／`fact.read`／`fact.plan`／`fact.write`／`chapter.write`；`runSteps` 回 `{outputs, notes, failed}` |
| 4 | 编排器改为「按定义跑」 | `src/host/workflowRunner.mjs`（整文件重写，297→约 480 行） | 删掉 `STAGES`／`STAGE_PROMPTS`；两种段：提示词段（prompt／sections／split／contract）与步骤段（steps）；`record.definitionId` 落盘 |
| 5 | 句柄扩面 | `src/modules/craft/index.mjs` | `defaultWorkflow()`／`builtinWorkflows()`／`defaultWorkflowId()` 三个取值函数（裸常量会被能力解析层静默丢掉） |
| 6 | 面板跟着定义走 | `public/views/workflowViews.mjs`＋`public/app.js` | 阶段表与下拉由定义投影；下拉列出内置＋库内两路；启动带 `workflowId`；落点如实显示 |
| 7 | 用例 | `test/workflowSpec.test.mjs`（7 例）／`test/workflowViews.test.mjs`（5 例）／`test/workflowRunner.test.mjs` 追加 1 例 | 白名单↔适配器**逐条对表**、坏定义逐条点名、两步组合真跑通 |

## 关键设计判断

1. **白名单与执行器必须同源**：`STEP_USES`（协议层）与 `ADAPTERS`（宿主层）是两张表，
   登记了没实现＝「能存不能跑」。判据是 `test/workflowSpec.test.mjs` 第一例，两个方向都断言；
   改一边不改另一边直接红。
2. **`prompt` 与 `steps` 互斥，同时给直接拒**。第一版是「steps 优先、prompt 忽略」——
   那是静默降级：作者以为提示词也在起作用。宁可直接报错。
3. **只有 S0–S6 有打分口径**：自定义阶段（`P1`／`P2`…）的 `score:'craft'` 会退化为
   `{scored:false}`，只算「跑过」不进均值——否则造出 0 分假读数（`summarizeRun` 的 `scored===false` 分支）。
4. **跨段引用用阶段 id**（`S4.beats`／`P1.beats`），`outputs.x` 只在同一段内指本段产物。
   这个区分写进 `resolveRef` 的注释与用例，不靠记忆。
5. **UI 不许写死七段**：`workflowViews.mjs` 的阶段表来自 `definitions[].stageIds`，
   只有拿不到定义时才退回 `S0–S6`。写死界面等于把「任意组合」在展示层又焊回去一次。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | 白名单与适配器一一对应（两方向） | 通过 | `workflowSpec.test.mjs` 第 1 例 |
| A2 | 内置定义过校验，阶段 id 就是 v4 十段（OS-301 后） | 通过 | 第 2 例；`S5.contract===true`、`sections===10`、`S4.split===2`、两道 `gate` 段 |
| A3 | 十类坏定义逐条点名（spec／id／name／空段／重复段／两不像／双给／越白名单／score／onError） | 通过 | 第 4 例，10 个夹具逐个断言错误文案 |
| A4 | 步骤段能装四步组合，`from`／`required`／`into` 原样保留 | 通过 | 第 5 例 |
| A5 | `sections`／`split` 上限夹紧（999→24、99→6） | 通过 | 第 6 例 |
| A6 | 引用取值三种写法（`input.x`／`outputs.x`／`阶段id.x`）与解析失败回 `undefined` | 通过 | 第 7 例 |
| A7 | 编排器按定义跑：`definitionId` 落盘、阶段顺序照定义、自定义段不打 0 分 | 通过 | `workflowRunner.test.mjs`「OS-297 步骤段」 |
| A8 | 两步真跑：`llm(format:json)` → `prose.render(from:'P1.beats')`，契约锁住 12 拍 | 通过 | 同上 |
| A9 | 面板按定义画阶段、下拉选中当前定义、坏定义带 ⚠ | 通过 | `workflowViews.test.mjs` 5 例 |

## 未做（不许当已完成）

- ~~**编辑器没有**~~ → **已由 [OS-302](OS-302-workflow-definition-editor.md) 补上**（读全文＋存定义，
  面板里直接改 JSON；内置只能拷一份改）；
- ~~`v4` 的 11 段（S3.5 信息差账本／S4.5／S5.5）仍未进阶段表~~ → **已由
  [OS-301](OS-301-v4-ten-stages.md) 补上**（十段，其中 S4.5／S5.5 是确定性闸段）；
- 步骤段目前只有「串行」：没有条件、没有循环、没有并行；
- 前端未做 `workflowId` 之外的定义详情页（点开看每段提示词）。

## 门禁（收尾实跑）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1502 例 / 1499 过 / 3 跳过 / 0 挂** |
| `acceptance` | **35 过 / 0 挂 / 0 警** |
| `number-anchors --check` | ✓ 1502 例 / 35 门禁 / **158 端点** / `app.js` 9,234≤10,500 |
| `arch:check` ✓ · `api:doc:check` ✓（158 端点 / 23 模块，测试覆盖 145/158）· `arch:map:check` ✓ · `branch:check` ✓ |

数字：端点 157→**158**（`workflowDefinitions` 归宿主白名单，模块独占仍 64，宿主 93→**94**）·
测试 1467→**1502**（+35）· 测试文件 187→**191**（+4）。

## 施工中被门禁纠正的两处（留痕，别重犯）

1. **新端点必须三处同时登记**，少一处就红三张：
   `src/api/contracts/workflow.mjs`（契约）→ `tools/acceptance/moduleCoverage.mjs` 的
   `HOST_OWNED_ENDPOINTS`（归属）→ `test/numberAnchors.test.mjs` 里写死的端点数（157→158／93→94）。
   前两处不登记：`apiRegistry`／`moduleCoverage` 两张用例直接红。
2. **新协议文件必须登记进 `src/protocol/README.md`**，否则 `capabilityBoundaries` 门禁红
   （「本目录多一个没登记的文件就红」）。

## 待作者裁定（**已裁定 2026-12-14**）

1. **v4 的 11 段要不要进阶段表**？→ **要**。作者回「全部做」，落地为
   [OS-301](OS-301-v4-ten-stages.md)：十段（S0/S1/S2/S3/S3.5/S4/S4.5/S5/S5.5/S6），
   其中 S4.5／S5.5 是确定性闸段（不问模型），S3.5 是提示词段（称呼映射＋信息差账本）。
   打分口径随之从 7 段进均值变成 10 段，新增三段各有自己的 form／craft 算法（见 OS-301 表）。
2. 定义要不要给界面编辑（JSON 编辑器 / 表单）？→ **要 JSON 编辑器**。落地为
   [OS-302](OS-302-workflow-definition-editor.md)：`GET /api/workflow/definition` 读全文、
   `POST /api/workflow/definitions` 存定义；表单化编辑仍未做（OS-302「未做」第一条）。
