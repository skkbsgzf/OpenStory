# OS-336：OS-333 遗留项收口（工具面融合、人格声明按角色、S3 姓名结构化）＋真跑断剑端到端验证

- 日期：2026-12-22
- 状态：已交付（develop）
- 验收面：both（后端/测试可代验；真跑已产出成稿、方案交付件与世界书归档，方案页签可开工作台亲验）
- 前情：OS-333 交付时明确留下四项遗留——写手 4 把上下文工具未合并 `read_context`、主编 `read_skill` 与 `read_story_state` 未收口、人格声明写手侧每轮报「宿主没有」、S3 `name` 仍被写成「姓名（说明）」；另 OS-333 后从未真跑整条工作流。

## 1. 改动

### 1.1 工具面收口
- 写手：`read_editor_order`／`read_beats`／`read_story_facts`／`read_previous_sections` 合为 **`read_context({ scope, from, to })`**，`scope` 四选一：`order`（默认，主编单本节切片）／`beats`（拍表，可带区间）／`facts`（上游事实与故事源投影，带 `source/access` 收据，`from:'read_context', scope:'facts'`）／`previous`（前文正文）。返回形状与旧工具逐字一致；写手 system 第 1 条、注释与 `skills/prose-craft` 工具清单同步。
- 主编：`read_story_state` 并入 **`read_context({ id? })`**（回输入/全部产出，或单段）；**`read_skill` 退役**（三技能已常驻系统提示）。
- `WRITER_TOOL_NAMES` 改为 `['read_context','read_style_reference','check_draft', 人格两把]`。

### 1.2 人格声明按角色过滤
- 写手侧翻译人格 `tools[]` 前，先按 `WRITER_TOOL_NAMES` 过滤，只翻译写手这侧真有的声明；主编专属工具（`read_persona`／`persona_stance`／`write_study_note`／知识库两把）静默略过，不再产生 `DECLARED_NOT_AVAILABLE` 告警。真跑 `toolBelonging: {editor:[], writer:[]}`。
- `translateToolBelonging` 纯函数语义不变（测试保持）。

### 1.3 S3 `name` 结构化
- `shapeOutputs('S3')`：`name` 只留分隔符（`（`/`(`）前的姓名；括号里的说明若 `alias` 为空则并入 `alias`；cast 与 antagonist 同处理。

### 1.4 真跑暴露并修掉的一处形状 bug
- `workflowWorldbook` 的 S0.5 归档读 `outputs.topic.setting`，而真实产物是 `{ topic: 整包 }`（`title/setting` 在内层 `topic.topic`），导致背景未落世界书。已兼容内层/旧形状并补测试；对本次真跑库补写了 `设定/背景.md`。

## 2. 验证

- 新增 `test/workflowToolConsolidation.test.mjs`（2 例）：S3 姓名拆分；`read_context` 四 scope 实测、主编/写手清单无旧工具、写手无「宿主没有」告警。
- 旧测试（`workflowRunner`／`workflowKnowledge`／`workflowRequirement`／`workflowStudyNote`／`workflowToolBelonging`）同步到 `read_context`；全量 `npm test`：**1746 例 / 1743 过 / 3 跳过 / 0 挂**。
- 验收门禁：**35 过 / 0 挂 / 0 警**；数字锚／架构统计／接口文档／架构图一致（1746 例、171 端点、25 模块、208 测试文件、`app.js` 9,247 行）。
- **真跑断剑整条工作流**（`k3-sword`，`segment=40`，参数与 OS-331 一致，隔离临时库，2026-12-22 15:54–16:09）：**done 14/14 段，14.6 分钟，4113 字，2 节**（S4.8 261s、S5 466s）。
  - 方案交付件：`方案/creative-k3-sword/{index.json,sections/{00,01,02}.md,batches/b001.md}` 已落盘（总方案＋2 节，b001 新增 3 节、参数快照进批次、无工具轨迹）。
  - 世界书归档：`世界书/方案/creative-k3-sword/人物/{阮细,裴照,关系}.md`、`设定/{视角与信息差.md,计划表.md,新概念.md,背景.md}`；人物档含声口/动作习惯/身份地位/此刻状态小节。
  - 工具：写手实际调用 `read_context`（order/beats/facts/previous 全用）、`read_worldbook`、`recall_persona`、`check_draft`、`read_memory`；主编实际调用 `read_worldbook`、人格与知识库工具；无旧工具名、无「已忽略」告警。
  - 成稿：主角「阮细」在第 8 字符首现；开场即给体貌与承剑规矩（一句叙述＋角色台词）；112 段、段均 35 字/1.75 句、超 2 句段 20、台词独立成段 20 段（夹叙 16、最长段 131 字）；「没有/没人/无人/并不」仅 3 处。
  - 未写 `.透明交付.md`（符合退役口径）。

## 3. 局限/后续

- 分段参数 `segment=40` 与 OS-331（同为 2 节）相比段落数 112 vs 115、段均 1.75 vs 1.76 句、长段 20 vs 19——量级差异不显著，「一句一段」档（<34）尚未真跑验证。
- 真跑仍为 2 节；多节（如 4 节以上）的跨节承接、改稿轮与方案批次 b002（同书二次 run 的 diff/未改不立批）尚待另一次真跑观察。
- 知识库 recall 8 次仍仅 1 条要点（命中率问题按作者口径另立）；rubric 粗覆盖仍显示。
- 方案页签与分段滑块仍未人工点验（需开工作台）。
