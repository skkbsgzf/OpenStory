# OS-309 · 艺术质量环（AQL）：选择→生成→评判→迭代 + 收敛守卫 + 离线评测基座

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 3c24ff2；AQL：feel/rubric/motifs＋改稿轮＋质感读数＋收敛守卫）
来源：作者三轮口径（2026-12-15）——

> ①「其他人文优化指标呢……我主要还是起到一个抛砖引玉的作用。」
>
> ②「动工之前先想清楚，本次变更是短期方案还是长期方案，对框架是否有收益，对套件能力配套是否有收益。框架和工具链以及配套的 agent 上下游如何配合修改，对于 sota 资源是仅简单参考，还是能做到深度理解并复用……目前我们做的比较好的是遵循度，缺乏的是艺术气息，**如何用小模型跑出有艺术气息的高级文章，是唯一指标**。」
>
> ③「**默认**，token 和时间预算本身我不设限，但是如果陷入**雷霆思考**和**阈值反复打回重做**需要当做 bug 修复，允许，你可以试试 MinimaxM4，就用工作台里的 M4 安排就行。」

规划底稿：[`docs/plan/artistic-quality-system.md`](../plan/artistic-quality-system.md)（三层资产、四问回答、SOTA 拆解→翻译→操作化→校准、指标四层、Phase 0–3）。本单落地 **Phase 0＋Phase 1**（按裁定「默认」不再做默认关闭的灰度开关）。

## 一句话

不是补几个形容词指标，而是让「审美判断」在流程里**有位置**：
主编在决策位产出**逐拍情绪落点 + 本文专属好看标准 + 要回响的物象** → 写手草稿 → 运行时给出**质感读数与 rubric 粗覆盖**（只观察不设闸）→ 写手**同一会话内改稿一轮** → 透明包留痕 → 离线强模型裁判（MiniMax M4）做新旧对比。
同时把两类稳定性问题当 bug 修掉：**雷霆思考**（空转/重复调用不止）与**阈值反复打回重做**。

## 架构与改动面

| 层 | 改动 | 落点 |
|---|---|---|
| 决策层（主编单） | S4.8 提示词升级为五字段：`treatment/purpose/note/context/**feel**`（逐拍情绪落点，必填）＋全篇 `rubric[3]`（WritingBench 式本文专属好看标准）＋`motifs[]`（要回响的物象 item/turn）；明写「**克制≠无温**」：不许用「不写情绪/形容词删光」把感受删干，情绪靠动作、物象、潜台词、态度矛盾 | `src/modules/craft/defaultWorkflow.mjs`（S4.8）、`src/host/workflowRunner.mjs`（主编系统提示）、`skills/editor-in-chief`（v0.2.0） |
| 生成 + 迭代层（写手） | 新定义字段 `revise:{rounds:1–2, effort}`（**仅允许 `role:'writer'`**）；默认 S5 为 `revise:{rounds:1, effort:'high'}`。写手草稿跑完后，**同一写手会话**注入「改稿回执」（本节 feel、本文 rubric、草稿质感读数、lint、rubric 粗覆盖；明写「只作观察，不是必须凑的指标」），只改质感不动事实；失败/空回复则 warn 并退回草稿 | `src/protocol/workflowSpec.mjs`、`src/host/workflowRunner.mjs`（`callStage` writer 分支）、`src/modules/craft/defaultWorkflow.mjs`（S5 `skills:['story-master-writer','artistic-revision']`） |
| 评判层（工具读数） | `textureProbes(text)` 确定性读数：字数/段数/段均、引号对话占比、感官通道覆盖与每千字密度（视觉/听觉/触觉/嗅觉/味觉词表）、句长均值与 σ、短句比、`SLOP_PHRASES` 套词命中、`TELL_PHRASES` 直陈心理命中；`rubricCheck(text, rubric)` 逐条关键词粗覆盖；并入既有 `readabilityLint`。`check_draft`/`measure_text` 返回 `texture`，透明包每节打印「草稿质感读数」与「rubric 粗覆盖」 | `src/host/workflowAgents.mjs`、`src/host/workflowRunner.mjs` |
| 套件配套 | 新增 craft 技能 `artistic-revision`（改稿方法论：把「交代」改成「发生」、加法五动作、减法四禁区、边界与四条自检）；`story-master-writer` v0.2.0 加改稿轮/温度纪律/不凑读数/工具表；`style-wangbuliao-baiyue` 新增 `## 声音样例`（4 段仿写范式＋好在哪）；写手新工具 **`read_exemplars`**（按文风包取声音样例，共 9 工具）；`read_craft_notes` 白名单扩到 6 份（`artistic-revision`、`humanizer`、`de-ai-writing`、`storyboard-craft`、`fanqie-pattern-playbook`、`reader-needs-ironrules`） | `skills/*`、`src/host/workflowRunner.mjs` |
| 收敛守卫（防雷霆思考） | `runAgentSession`：同名同参数工具调用走缓存并提示「已执行过，不再重复执行」；**连续两轮只有重复调用**→中止并返回 `ok:false` 与原因；**连续两轮空回复**→中止；`ensureTools` nudge 最多 3 次；返回 `nudges`/`repeatedToolCalls` 统计，轨迹记 `stalled` | `src/host/workflowAgents.mjs` |
| 收敛（防阈值打回重做） | `runOneStage` 产出成功即 `break`（不再因 `form < formTarget` 重试）；外层轮次跳过条件不再看 `craft >= craftTarget`；`summary.done` 即停；`qualified=false` 只作诊断。默认工作流补极端兜底 `tokenBudget:480000`、`deadlineMs:7200000`（作者口径：预算本身不设限，只兜底） | `src/host/workflowRunner.mjs`、`src/modules/craft/defaultWorkflow.mjs` |
| 审计与诊断 | `auditProcess` 增 `feelOk`/`rubricItems`/`motifItems`；`directorComplete` 需 feel≥1 且 rubric≥1；新 findings：`DIRECTOR_FEEL_MISSING`（fail）、`DIRECTOR_RUBRIC_MISSING`（fail）、`DIRECTOR_RUBRIC_THIN`（warn，<3 条）、`DIRECTOR_MOTIFS_MISSING`（warn）；`director.fields.feel`、`director.rubric{count,items}`、`director.motifs{count,items}` | `src/modules/craft/workflow.mjs` |
| 透明包 v2 | `record.transparency.version=2` 顶层 `art`（`feelCoverage`/`feels`/`rubric` 覆盖/`motifs` 落地/终稿 `texture`/`revision` 统计）；md 增 feel 列、rubric/motifs 段、每节「改稿轮（OS-309）：启用 N 轮·是否改稿·草稿→终稿字数」「草稿质感读数（只作观察，不是硬门槛）」「本文 rubric 粗覆盖（关键词读数）」「可读性 lint（终稿）」；`record.process.art` 明确 `judgment:'diagnostic'`（只读不拦）；`policy.writer.revise`；`process.agents.blueprint` 新增 `writerReviseRounds`、`writerSectionsRevisedInRevise`、`writerExemplarCalls`；audit 事件带 feel 覆盖与改稿计数 | `src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs` |
| 离线评测基座 | `tools/quality-lab/`：`judge.mjs`（裁判 MiniMax M4，五维 1–10＋六负向旗标＋双序 pairwise 对消位置偏置；空回复/被截断时翻倍预算重试并允许从 `reasoning_content` 抠 JSON）、`run.mjs`（`list-cases`/`score`/`compare`）、`run-case.mjs`（用默认工作流 S4.8＋S5 跑固定案例，隔离临时库/端口）、3 个固定案例（jia-yan / nian-hui / ding-hun，带 S3/S3.5/S4 种子）、README。**只在研发/验收用，不进运行时、不跑进 `npm test`** | `tools/quality-lab/*` |
| 顺手修的运行时 bug | `dsh-cli.mjs`：进程启动慢于巡查窗口时，`cancelRun` 已把 stdin `end()`，迟到的 `ready` 帧再 `sendExecute` 会触发未监听的 `ERR_STREAM_WRITE_AFTER_END` 掀翻进程（全量门禁在负载下复现）。现在取消/结束后的迟到 `ready` 一律丢弃、写前检查 `writableEnded/destroyed`、stdin 挂 error 监听；新增回归用例 | `src/modules/agent-runtime/dsh-cli.mjs`、`test/dshBridge.test.mjs` |

## 契约变化（对下游可见的）

- 工作流定义：`revise: true | { rounds: 1–2, effort: 'low'|'medium'|'high' }`，仅 `role:'writer'`；非法报「revise 只适用于 role:'writer' 的段」。
- 主编单（`S4.8.rhythm.beats[]`）：新增必填 `feel`；顶层新增 `rubric[]`、`motifs[]`。旧定义无这些字段不报错（审计只对含 `role:'editor'` 的定义查）。
- 写手工具面：`read_exemplars` 新增（写手允许工具 8→9）。
- 结果记录：`transparency.version=2`、`process.art`、`process.policy.writer.revise`、`process.agents.blueprint` 三个新计数；`record.process.art.judgment='diagnostic'`。
- 技能：内置 38→**39**（craft 25→26）。

## 验收记录

### ① 门禁

| 项 | 结果 |
|---|---|
| `npm test` | **1606 例 / 1603 过 / 0 挂 / 3 skipped**（OS-309 新增 6 例：质感探针与 rubric 覆盖、收敛守卫缓存/空转/空回复、AQL 默认链同会话改稿与透明包、阈值虚高不打回、默认链每段只跑一遍；`workflowSpec` revise 校验 1 例；`dshBridge` 迟到 ready 回归 1 例） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/number-anchors.mjs --check` | ✓（1606 例／门禁 35／端点 167／app.js 9,240 行） |
| `node tools/arch-stats.mjs --check` | ✓（重新生成：kernel 82 文件 19,239 行、套件资源 69 文件 3,737 行） |
| `node tools/api-doc/build.mjs --check` / `arch-map` / `branch/policy` | ✓ / ✓ / ✓ |
| 技能数 | 39 内置＋套件捆绑 2；`skills.test` 门禁、短剧体裁 26、daemon 端到端 41 全绿 |

### ② AQL 真跑（默认工作流 S4.8＋S5，隔离临时库/端口，模型 `deepseek-v4.1-flash`）

命令：`node tools/quality-lab/run-case.mjs jia-yan --tag aql`；案例《家宴对账》6 拍、`style-wangbuliao-baiyue`、种子 S3/S3.5/S4；S4.8 主编 4 发 high＋4 文艺技能；S5 写手 `story-master-writer`＋`artistic-revision`、`revise:{rounds:1,effort:'high'}`、2 节。
产物：`tmp/quality-lab/runs/20261215121245-jia-yan-aql/`（`result.json`、`lib/正文/001-未命名.md`、`001-未命名.透明交付.md` 55KB）；耗时 11 分 59 秒。

| 检查点 | 实测 |
|---|---|
| 运行结局 | `status=done`、`passed 2/2`、`summary {form:100, craft:80, score:82, qualified:true}`、`degradedStages:[]` |
| 流程遵循度审计 | `ok:true`、`findings:[]`、`director.complete:true`、五字段覆盖 100%（treatment/purpose/note/context/**feel** 各 1）、`writer.orderAnchored=1`、`planLanded=1`、`suspiciousAmounts=0`、改稿 2/2 |
| 主编决策层 | `feelCoverage=1`（6 拍 6 条 feel，全是「情绪落在什么动作/物象上」而非情绪标签）；`rubric` 3 条（逐条针对本文：钱出场必带日期/用途/凭证、劝和必配桌上动作、主角应答比对方短且手与嘴反向）；`motifs` 3 个（红壳账本/清蒸鱼/两箱牛奶）全部落地（ratio 1） |
| 写手 | 2 节独立 subagent：`writerContextToolCalls=14`、`writerSelfChecks=13`、`writerExemplarCalls=2`（两节都调了 `read_exemplars` 读声音样例）、写手会话共 25 轮模型调用/27 次工具调用；**改稿轮 2/2**（`writerReviseRounds=2`、`writerSectionsRevisedInRevise=2`），草稿 1781 字 → 终稿 1967 字（第 1 节 844→869、第 2 节 865→1026），两节终稿都与草稿不同 |
| 终稿质感读数 | 对话占比 5.1%；感官通道 视觉＋听觉＋触觉（114 处，60.1/千字）；套词 **0**；直陈心理 **0**；句长 σ 13.7；段均 54.2；`observations:[]`；`readabilityLint` 两节通过（人物先交代再代词/无碎段/引号统一） |
| 透明交付包 v2 | 逐拍表带 **feel（情绪落点）** 列；「本文专属好看标准（rubric）」3 条；「要回响的物象（motifs）」3 个；每节「改稿轮（OS-309）：启用 1 轮·已交稿；草稿 X 字/N 段 → 终稿 Y 字/N 段；改稿后正文有变化」＋「草稿质感读数（只作观察，不是硬门槛）视觉/听觉/触觉 51 处、套词 0、直陈心理 0、句长σ 15.2」＋「rubric 粗覆盖 17%/17%/15%」；工具日志含 `read_exemplars` 返回的声音样例与 `read_craft_notes` 里的 `artistic-revision` |
| 成品 | `lib/正文/001-未命名.md` 1969 字（正文 71 行）；与上一轮相比新增/坐实：挪账本压住、挑鱼刺码碗沿、鱼眼白蒙灰、收据缴费人不是「我」、账本合上推回、牛奶拎到门口摆正、水声关而复开 |

**审计里 rubric 粗覆盖 0 hit 是读数不是缺陷**：3 条 rubric 是「每笔钱带三样凭证」这类语义标准，关键词粗覆盖只作提示（coverage 0.15–0.23），不设闸、不触发重写——正是「读数只作观察」的口径。

### ③ 离线裁判（MiniMax M4，作者指定的工作台网关 `minimax-m4`，`reasoning_effort=low`）

- **双序 pairwise**（`tmp/quality-lab/20261215123553-compare.json`）：基线＝OS-308 10:47 版（1721 字） vs AQL 版（1969 字）。**胜者 `aql`（正序/逆序同胜）**；分维 **5/5 全胜**（voice/emotion/imagery/prose/craft）。裁判理由（正序）：AQL 版把疼爱与胁迫写进同一个动作（夹鱼腹＋催兜底），表弟媳先顶话再偷瞄账本，「昨晚腾出来的位置/收据缴费人不是我的名字/牛奶摆到门口/水声关而复开」形成预置与回收；基线更干净克制，但由长辈直接追问把潜台词说透。
- **单稿分维**（`tmp/quality-lab/20261215123627-score.json`）：AQL 稿均分 **8.5 / overall 85**（voice 8.6、emotion 8.5、imagery 9、prose 8.7、craft 7.7）；同裁判给基线的此前一跑为 **7.8 / 78**（voice 8、emotion 8、imagery 9、prose 8、craft 6）。
- **同一处未闭环（如实记）**：两稿都被判 `confusion`——「三万/五万/择校费借条/学校收据/重写借条」之间的事实链不够清楚（AQL 稿还多了「笔尖朝借条」与「递餐巾纸」的动作干扰）。这是**内容层的事实交代**问题，不是文笔问题，留下轮在 S3/S4 事实种子或主编单里解决，不拿艺术指标掩盖。
- **裁判本身也有「雷霆思考」**：pairwise 首次调用 `finish_reason=length`、只回 `reasoning_content` 不出 JSON（1800 tokens 被推理吃光）。已修：pairwise 默认预算 6000、单稿 3000、空回复时预算翻倍重试（上限 12000）并允许从 `reasoning_content` 抠 JSON，系统提示加「推理从简：先定结论，不逐段复述」。修后双序两次均正常出 JSON。

### ④ 偏离报备

1. 作者裁定「默认」——AQL 直接进默认定义（S4.8 五字段＋rubric/motifs、S5 `revise` 一轮 high、写手技能加 `artistic-revision`），**没有保留默认关闭的开关**；老的自定义定义无这些字段不受影响。
2. 改稿轮用「同一写手会话追加用户消息」而不是另起 agent；失败/空回复按「退回草稿」降级，不让整节失败。
3. `record.process.art` 只诊断不拦；审计对 `feel/rubric` 的缺项在新定义上判 fail（属「主编单完整性」遵循度，不是文学质量分）。
4. `read_craft_notes` 白名单从 4 份扩到 6 份（新增 `artistic-revision`、`humanizer`；`de-ai-writing`/`storyboard-craft`/`fanqie-pattern-playbook`/`reader-needs-ironrules` 并入），只读仍按长度截断。
5. quality-lab 不进 `npm test`（避免测试时打网络与花钱）；`tmp/quality-lab/` 结果不入库。
6. 顺手修的 `dsh-cli` 迟到 ready 竞态不属 AQL 范围，但它是门禁在并行负载下的真 bug（未捕获异常 `ERR_STREAM_WRITE_AFTER_END`），已加回归用例；不改行为口径。
7. 规划里的 Phase 2/3（技能路由器按体裁/阶段装配、主编读稿回批 S5.8、评测集扩到 8–10 例与回归门、rubric 库按体裁沉淀）**不在本单**，等本单验收后另排。
