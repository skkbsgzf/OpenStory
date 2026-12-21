# OS-326 · 作者参数面板：人称起点定死＋四个指数，temperature 收进运行时（2026-12-21）

**状态：已验收**（2026-12-21，主 agent 自验；验收面 `agentic`）

> 作者口径：人称不该被 temperature 影响，一开始就定死；项目缺一个用户可以定死的参数面板——
> 严肃指数（越高越接近论文、公告，越低越口语、吐槽）、发散指数（越高越天马行空，越低越严谨、细节闭环）……
> 包括人称和 temperature 之外还需要几个参数来约束；temperature 不是用户能直接理解的参数，
> 把它封装进这些指数里，在明确用户需求后按当前写的那一小段动态调整。

## 1. 参数面板（面向作者）

`workflowSpec.mjs` 新增 `normalizeWorkflowParams`，入参 `input.params`（随编排态落盘，续跑只给部分字段时按旧值补齐）：

| 参数 | 取值 | 默认 | 含义 |
|---|---|---|---|
| `person` 人称 | `first` 第一人称／`third-limited` 第三人称限知／`third-omniscient` 第三人称全知 | `first` | **起点定死，全篇不换**；只由这一项决定，不随温度或段落变化 |
| `seriousness` 严肃指数 | 0–100 | 50 | 低＝口语化、带吐槽；高＝庄重正式（论文、公告感） |
| `divergence` 发散指数 | 0–100 | 50 | 低＝严谨、细节闭环；高＝天马行空、出乎意料 |
| `restraint` 克制指数 | 0–100 | 50 | 低＝直给、浓烈；高＝白描、留白 |
| `pace` 推进指数 | 0–100 | 50 | 低＝慢镜铺陈；高＝快刀推进 |

- 只认白名单键：未知键、坏枚举、越界、非对象一律 `TypeError`；端点头转 400 `INVALID_ENTRY`，编排器内兜底默认值并记 warn。
- `temperature` 明确不在白名单里（作者只看指数，不看裸温度）。
- 面板注入文案 `renderWorkflowParamsBrief`：同一份进主编 system、写手 system 与无角色定义的提示词上下文；
  透明件顶部也有「〇、作者参数（起点定死）」一节。

## 2. temperature 封装与逐节动态

- **阶段温度 = 定义基准 ＋ 指数偏移**（`resolveStageTemperature`）：
  偏移 = Σ `weight × (value−50)/50`，权重：严肃 `-0.16`、发散 `+0.16`、克制 `-0.08`、推进 `+0.05`；
  默认全 50 时偏移 0（OS-322 的 0.2／0.5／1.1 分层原样）。结果夹在 0–2，保留两位。
- 定义没写 `temperature` 时按角色回退基准：主编 0.5／写手 1.1／其余 0.2（与 OS-322 默认分层一致）。
- **写手逐节动态**（`resolveSectionTemperature`）：按本节覆盖的拍 `treatment` 给信号——
  深入 `+1`、转场 `+0.5`、留白 `-1`、陈述 0，取平均后乘 `0.12 × (0.5 + divergence/100)`：
  同一写手段，深入/转场节略热、留白节略冷；发散指数越高摆幅越大。只读主编单，不看模型输出，确定性可复算。
- 写手草稿、改稿轮、主编读稿回批与定点修改都带本节温度；S4.8 一致性校对走「主编基准＋指数偏移」。
- 透明件每节打印「本节温度」，`record.transparency.params` 与 `writer.sections[].temperature` 可核对。

## 3. 顺带修掉的旧缺陷

`runAgentSession`（`workflowAgents.mjs`）此前不接收也不转发 `temperature`：
OS-322 里调用方显式传的温度全部被丢弃，只能靠 `agentModel` 按 `stageId` 回退到定义里的 `stage.temperature`
（`.review`／`.fix`／`.check` 后缀 stageId 查不到定义，实际落到 provider 默认 0.2）。
本单给 session 加 `temperature` 并透传给 `complete`，逐节温度与后缀调用才真正到达 provider。

## 4. 界面

`public/views/workflowViews.mjs` 写什么面板下新增「参数面板（人称起点定死＋四个指数）」：
人称下拉＋四个 0–100 滑块（步长 5，旁边即时回显数值，带低/高含义说明），起跑时随 `params` 提交；
`record.input.params` 有值时按原值回显；运行中禁用。样式走 `public/index.html` 令牌，无硬编码色值。

## 5. 改动文件

- `src/protocol/workflowSpec.mjs`：参数白名单／归一／可读描述／提示词块／温度换算与逐节动态纯函数。
- `src/host/workflowRunner.mjs`：参数归一与续跑合并、主编/写手/非 agent 上下文注入、逐节温度透传、透明件与编排态落盘。
- `src/host/workflowAgents.mjs`：`runAgentSession` 透传 temperature；透明件「作者参数」节与「本节温度」。
- `src/api/handlers/workflow.mjs`、`src/api/contracts/workflow.mjs`：`params` 入参校验与契约。
- `public/views/workflowViews.mjs`、`public/index.html`：参数面板与样式。
- `test/workflowSpec.test.mjs`（+4）、`test/workflowRunner.test.mjs`（+2）、`test/workflowViews.test.mjs`（+1）。
- 文档锚与生成物：`docs/number-anchors.json`、`docs/api.json`、`docs/API.md`、`ARCHITECTURE.md`、`docs/ARCH-MAP.md`、`docs/arch-map.*`、README／AGENTS／ACCEPTANCE／PUBLISHING 的测试总数、本工单、`BOARD.md`、`HANDOFF.md`。

## 6. 验证（CHANGED / VERIFIED / LIMITATIONS）

**VERIFIED**：
- 全量单测：**1725 例／1722 过／3 跳过／0 挂**（改前 1718 例）。
- `workflowSpec`：参数归一（默认／部分／取整／未知键／坏人称／越界／拒收 `temperature`）；温度换算
  （默认不动分层、严肃/克制越高越冷、发散/推进越高越热、0–2 夹取、角色回退）；逐节动态（深入>陈述>留白、
  发散放大摆幅、无拍回基准）；提示词块含起点定死人称与四个指数。
- `workflowRunner`：主编/写手 system 均收到参数块（第三人称定死）；主编温度 0.44、写手第 1 节 1.19（深入）、
  第 2 节 0.90（留白）；透明件打印作者参数与本节温度；坏参数回默认并留 warn。
- `workflowViews`：面板渲染默认值与回显值。
- 验收门禁 **35 过／0 挂／0 警**；`arch:check`、`arch:map:check`、`api:doc:check`、`branch:check` 全绿。

**LIMITATIONS**：
- 四个指数与权重是经验映射，未做真模型 A/B 校准；公式与权重集中在 `INDEX_PARAMS`，后续可直接调。
- 人称靠「参数块注入主编/写手」＋既有 S3.5 主视角约束落地，没有对模型输出做确定性人称检测（避免新增硬闸）。
- 参数面板只做了视图单测，未起浏览器实拍。
