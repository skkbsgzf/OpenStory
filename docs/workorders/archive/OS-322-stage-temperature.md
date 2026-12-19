# OS-322 · 阶段温度：从定义数据透传到 provider（2026-12-20）

**状态：已验收**（2026-12-20，主 agent 自验；验收面 `agentic`）

> 作者口径：「我需要，而且如果有参数或者工具能让 agent 的 human thinking 加强，那我也需要。」
>
> 起因：作者问「你的 temperature 开的是什么」——查证发现调用链里根本没有 temperature 字段（底层 `providerTasks` 支持、上层 `workflowRunner`／`workflowSpec`／API handler 都没接），provider 用默认 0.2；此前对话里说的「温度分层」只是写作纪律的比喻，不是真参数。本单把它落成真参数。

## 1. 改动

### 1.1 定义层：`temperature` 进 stage schema

- `src/protocol/workflowSpec.mjs`：stage 新增 `temperature`（0–2 数字，越界／非数字拒收），与 `thinkingEffort` 同为定义数据，不设硬闸。
- `src/modules/craft/defaultWorkflow.mjs`：分层配置——证据／结构层（S0／S0.5／S1／S2／S3／S3.5／S4／S4.5／S4.6／S6）**0.2**，主编判断（S4.8）**0.5**，写手落笔（S5）**1.1**；闸段（S5.4／S5.6）不配。

### 1.2 执行层：透传到 provider

- `src/host/workflowRunner.mjs`：`agentModel` 接收 `temperature`，调用方可显式传，否则回退到 `stageDef.temperature`；非 agent 的 `llm` 路径同步透传；三个后缀 stage（`.review`／`.fix`／`.check`）从对应 stage 显式取。
- `src/api/handlers/workflow.mjs`：`llm` 与 `agentComplete` 都把 temperature 传给 `runTextOnce`。
- 底层已就位：`src/host/providerTasks.mjs` 的 http 后端与 runtime 后端都透传 `temperature`（默认 0.2），本次不改。

## 2. human thinking 能力盘点（结论）

.provider 层面能调的生成参数只有两项，都已接：
- `thinkingEffort`（已有）→ `reasoning_effort`；
- `temperature`（本单新增）。

`top_p`／`presence_penalty` 等 provider 未实现，不硬造。项目里另有 `suiteToolParams`（套件声明「这支笔多热」），那是 agent-runtime 工具参数，与 workflow 阶段温度是两套，互不干扰。

**能加强 human thinking、但不在本单范围**：把用户级手艺 `xiaoman-reading`（`~/.workbuddy/skills/xiaoman-reading/SKILL.md`，艾德勒证据纪律＋人因铁律＋艺术分析＋小满起火）挂进选题阶段——S0／S0.5／S1／S2 当前是普通 prompt 直调、无工具链，改造需另开工单。如实登记，不冒充已做。

## 3. 验证（CHANGED / VERIFIED / LIMITATIONS）

**CHANGED**：`src/protocol/workflowSpec.mjs`、`src/host/workflowRunner.mjs`、`src/api/handlers/workflow.mjs`、`src/modules/craft/defaultWorkflow.mjs`、`test/workflowSpec.test.mjs`、`test/workflowRunner.test.mjs`、`docs/number-anchors.json`、`AGENTS.md`、`README.md`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`ARCHITECTURE.md`、本工单。

**VERIFIED**：
- 全量单测（带 `CHROMIUM_PATH`）：**1717 例／1714 过／0 挂／3 跳过**（改前 1716）。
- `workflowSpec` 新测：0.2／1.1／2 接受，-0.1／2.1／非数字拒收；默认定义 S0=0.2、S2=0.2、S4.8=0.5、S5=1.1。
- `workflowRunner` 新测：主编 0.5、写手 1.1 确实透传到 `agentComplete`（不是只存在定义里）。
- 数字锚 1717/35/169、acceptance 35/0/0、arch:check、arch:map:check、api:doc:check、branch:check 全绿。

**LIMITATIONS**：
- 未做真模型 A/B 实测（1 小时级 × N）：温度值来自写作纪律的经验映射，不是对比实验选出的最优值；作者若要校准，用 `run-case.mjs` 改定义里的 temperature 跑对照。
- `temperature` 对 reasoning 模型的效果取决于上游是否真的支持该字段；本机 provider 是 `deepseek-v4.1-flash`，未在请求后回显实际生效值。
- 选题阶段挂 `xiaoman-reading` 未做（见 §2）。
