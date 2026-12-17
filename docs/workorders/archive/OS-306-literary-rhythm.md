# OS-306 · 文学需求与编排节奏单：前置递交 `literary` → S4.8 逐拍排详略 → S5 逐节注入

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 876b48b；literary 入参＋S4.8 节奏单＋S5 逐节注入）
日期：2026-12-15。分支：`develop`。来源：作者 2026-12-15 对 OS-305 两组对照的盲评反馈——

> 「认可两个版本都不错……工作流版本的优点明显，易读性整体高出一截，层次感更分明，遵循度更高，没有注意力涣散的问题。
> 但是缺点在于，一部分需要额外的描写来补充的细节，缺了一点味道……」
> 「转场时，写主角看到鱼上的热气想到过去的事，这里的镜头感可以更强，可以突出一下鱼嘴的张合以及鱼的眼白等意象，让转场更丝滑。」
> 「在一些地方，适度留白，或者略写，反而起得到更好的效果，例如，面对别人的催劝。……只需要写他一边嗯的答应，一边逗弄宠物，就可以展现出她的独立和对抗。」
> 「在前置环节递交需求的时候，缺乏对特定文学需求的描述。整体的文风缺乏变奏和详略变化，整体的风格可以 80% 保持目前的陈述风，外加 10% 的留白和 10% 的深入描写，感觉会好些。**以上的比例不作为阈值，需要由编排 Agent 整体把控节奏。**」

对应缺口：工作流只把「拍表事实＋文风限值」交给写手，**没有承载作者文学意图的入口**；
「详略与镜头」也没有任何一段负责编排（S5 每个分节只拿到拍区间与拍表），
全篇只能同一个详略密度写下来——于是「易读、稳，但缺味道、缺变奏」。

## 口径（作者裁定）

1. **前置能递交文学需求**：工作流起跑请求新增 `literary`——文字，或 `{brief?, pacing?, devices?}`；
   归一为 `{brief, pacing, devices[]}` 存进编排态 `input.literary`，每段提示词的【作者输入】都带得上；
   渲染契约提示词也带一块 `【文学需求（作者给的意图，不是硬性阈值）】`。
2. **比例不是阈值**：`80% 陈述＋10% 留白＋10% 深入` 原样保留为意图，不解析、不设闸、不校验比例。
3. **由编排 Agent 把控节奏**：默认定义新增 **S4.8「节奏单（详略·留白·镜头）」**（`score:'none'`，只编排不打分）：
   读 `input.literary` 与拍表，逐拍给出 `treatment ∈ 陈述|留白|深入|转场` ＋一条具体到物象/动作的 `note`
   （留白拍必须写清「不写什么、只写什么」）；产物 `S4.8.rhythm = {arc, voice, beats:[{i, treatment, note}]}`。
4. **S5 逐节拿到属于自己那几拍的节奏单**：`S5.inject` 追加 `from:'S4.8.rhythm.beats', at:'each', by:'beat', guide:true`，
   按本节覆盖的拍区间筛条目（不是 18 节都灌同一份）。
5. **S5 写法松绑**：默认为短段（一段最多两句、长句拆开），但「节奏单标『深入』的拍可以放长写密，标『留白』的拍只留动作与短句；全篇详略与镜头按节奏单来」。

## 施工清单

| 面 | 改动 | 位置 |
|---|---|---|
| 文学需求归一 | 新增 `normalizeLiterary(raw)`：文字 → `{brief, pacing:'', devices:[]}`；对象 `{brief?, pacing?, devices?}` 归一；全空回 `null`；坏类型抛 `TypeError` | `src/protocol/workflowSpec.mjs` |
| 注入扩展 | `inject` 支持 `at:'each'`（每节都摊）、`by:'beat'`（按传入 `range` 拍区间筛条目）、`guide:true`（渲染成写法指导 `【标题（第 k/N 节，覆盖拍 a–b）】` ＋ `- 拍 i｜字段 值；字段 值`，不再写「必须全部摊进正文」）；对象字段值 `JSON.stringify` 可读 | `src/protocol/workflowSpec.mjs` |
| 工作流起跑 | `workflowStart` 收 `literary`（类型不对 400 `INVALID_ENTRY`），归一后进 `input.literary` | `src/api/handlers/workflow.mjs` |
| 端点契约 | `workflowStart.request.body.literary: 'string\|object?'`；`proseRender.request.body.literary: 'string\|object?'`；`contracts.mjs` 的 `checkOne` 新增联合类型 `string\|object` 校验；`api-doc` 类型标签映射「文字或对象」 | `src/api/contracts/workflow.mjs`／`chapters.mjs`／`src/api/contracts.mjs`／`tools/api-doc/build.mjs` |
| 默认定义 S4.8 | 新增节奏单段（`score:'none'`；`inject` 以 `guide:true` 把 `S4.beats` 摊进提示词；提示词限定 treatment 取 `陈述|留白|深入|转场`，要求 note 具体到物象/动作，明说比例是意图不是阈值） | `src/modules/craft/defaultWorkflow.mjs` |
| 默认定义 S5 | `inject` 追加节奏单条目（`S4.8.rhythm.beats`，`at:'each'`，`by:'beat'`，`guide:true`）；提示词改写为「默认短段；深入可放长写密、留白只留动作与短句；全篇详略与镜头按节奏单来」 | `src/modules/craft/defaultWorkflow.mjs` |
| 编排器 | `literary` 归一存回 `record.input`（坏形状记 `warn` 忽略不拦）；`callStage` 的【作者输入】追加文学需求行；`buildContract` 把 `literary` 透传进渲染契约；`shapeOutputs('S4.8') → { rhythm: parsed }`；`injectionsFor(stage, part, sections, beats)` 传本节拍区间 `range` | `src/host/workflowRunner.mjs` |
| 步骤段 | `prose.render` 步骤接受 `args.literary`（缺省取 `input.literary`）并进契约 | `src/host/workflowSteps.mjs` |
| 渲染契约 | `buildRenderContract` 新增 `literary`：契约多 `literary:{brief,pacing,devices[]}`（给了才有），提示词末尾追加 `【文学需求（作者给的意图，不是硬性阈值）】` | `src/modules/prose/render.mjs` |
| 业务端点 | `proseRender` 接受 `literary`（类型不对 400），进契约 | `src/modules/chapters/handlers.mjs` |
| MCP | `openstory_prose_render` 描述／`inputSchema` 新增 `literary`（文字），run 透传 | `src/host/mcp.mjs` |
| 视图兜底 | 阶段标签与 `FALLBACK_STAGE_IDS` 加 `S4.8: 节奏单（详略·留白·镜头）` | `public/views/workflowViews.mjs` |
| 文档 | `docs/mcp/novel.md` 工具行与「渲染契约」节补 `literary`；`docs/API.md`／`api.json` 重算 | `docs/mcp/novel.md`／生成物 |
| 用例 | 见下 | `test/workflowSpec.test.mjs`／`test/workflowRunner.test.mjs`／`test/proseRender.test.mjs`／`test/proseRenderEndpoint.test.mjs`及默认定义 13→14 段断言更新 |

## 验收记录

### ① 门禁（2026-12-15）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1588 例 / 1585 过 / 0 挂 / 3 skipped** |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/arch-stats.mjs --check` | ✓（ARCHITECTURE.md 生成段 53 行数据一致） |
| `node tools/api-doc/build.mjs --check` | ✓（167 端点 / 23 模块） |
| `node tools/arch-map/build.mjs --check` | ✓ |
| `node tools/branch/policy.mjs` | ✓（施工面 5/5、面向用户文档 5/5、23/23 manifest 登记） |
| `node tools/number-anchors.mjs --check` | ✓（1588 例／门禁 35／端点 167／app.js 9,240 行） |

### ② 新增/改写用例要点

- `test/workflowSpec.test.mjs`（+2）：`normalizeLiterary`（文字／对象／全空 null／坏类型抛错）；`inject` 的 `at:'each'`／`by:'beat'`／`guide:true`——按拍区间筛条目（第 1 节只出拍 1、第 3 节出拍 3、空区间不出文本）、guide 不出现「必须把下面…摊进正文」、非法 `by` 被拒；默认定义 S5 挂两条注入且 S4.8 `score:'none'`、`inject[0].guide:true`。
- `test/workflowRunner.test.mjs`（+2，并把 13 段断言改 14 段）：`input.literary` 进 S4.8 提示词（文学需求／节奏意图／手法举例）与 S4.8 拿得到拍表；`S4.8.rhythm.beats.length === 12`、`score.scored === false`；18 节 S5 提示词第 1 节含 `【本节节奏单（第 1/18 节，覆盖拍 1–1）】` 与 `- 拍 1｜…`、不含 `- 拍 2｜`，第 18 节含 `覆盖拍 12–12`；文学需求随契约进 S5（`【文学需求（作者给的意图，不是硬性阈值）】`）；坏 `literary` 形状只记 `warn`、不拦流水线、不留在 `input`。
- `test/proseRender.test.mjs`（+1）：`literary` 进契约（`contract.literary`）与提示词；字符串也被收；没给不占字段、不出现文学需求块。
- `test/proseRenderEndpoint.test.mjs`（+1）：POST `/api/prose/render` 传对象／文字 `literary` 回契约与提示词；`literary: 42` → 400 `INVALID_ENTRY`。
- 默认定义相关：`test/workflowDefinitions.test.mjs`（stageIds 加 `S4.8`、段数 14）、`test/workflowViews.test.mjs`（兜底 14 段）、`test/workflowSpec.test.mjs` 默认定义 14 段、`test/workflowRunner.test.mjs` 默认 14 段；`craft.stageIds()`（craft 打分词表）**仍 13**——S4.8 不参与打分。

### ③ 真跑对照（隔离 daemon＋真 provider `deepseek-v4.1-flash`）

脚本：`tmp/os306-ab/run.mjs`（临时 `LOCALAPPDATA`＋临时库，随机端口，不碰 8807 与作者真库）；结果与全文：
`tmp/os306-ab/run-20261215071246/report.md`（原始读数 `result.json`）。

同一份素材（《家宴对账》6 拍，`style-wangbuliao-baiyue`）、同一份种子编排态（S4 拍表）、同一把尺子：

| 读数 | 旧工作流（无文学需求） | OS-306（文学需求＋节奏单） |
|---|---|---|
| 字数（`totalChars` 汉字口径）／正文字符 | 1517 ／ 1615 | 1281 ／ 1447 |
| 段落数 | 88 | 84 |
| 段均 / 句均 | 17.2 / 13.4 | 15.3 / 15.4 |
| 对话占比（字符） | 21.5% | 10.8% |
| 短句占比（≤15 字） | 74.3% | 55.4% |
| 素材用到率 / 照抄率 | 83% / 33% | 83% / 17% |
| 改写保留度 `anchorRetention` | 0.65 | 0.46 |
| 可疑新造金额 | 无 | 无 |
| `check.ok` | true | true |
| 工作流 S5 stageScore（form / craft / total） | 49 / 81 / 77.8 | 65 / 83 / 81.2 |
| 可读性闸 | 3/5 | 3/5 |

作者递交的 `literary`：八成陈述、约 10% 留白＋10% 深入（注明是意图不是阈值）；手法举例：转场用「鱼嘴张合／鱼眼白」接旧事；对抗用留白（只写应「嗯」＋手上小动作，不写反驳与心理波动）。

**S4.8 节奏单（模型产物，节选）**：拍 2（母亲端鱼上桌）→ `深入`「特写清蒸鱼：葱丝还立着、热气扑脸、鱼眼白朝上、鱼嘴张着……」；拍 3 → `转场`「用鱼嘴的张合与热气散去的方向接住三年前……」；拍 4（表弟媳抢话）→ `留白`「不写她的反驳、不写心理波动……她应了一声『嗯』，用筷尖把鱼腹那根刺挑出来搁在碟边，再按平借条折角」；拍 6 → 停在厨房水声上。模型如实照单落笔：正文里出现「鱼眼白朝上，鱼嘴半张着」「热气扑在脸上，散开，又聚拢」「我应了一声：『嗯。』筷尖探进鱼腹……刺搁在碟边」等。

**真跑暴露、留给作者裁定的一条**：文学需求（多陈述、留白）与文风包 `style-wangbuliao-baiyue` 的 `dialogueRatio 22–38%` 限值有张力——带文学需求那组对话占比降到 10.8%，限值不达标（reference 下只进 `notes`，不判失败）；旧组 21.5% 也略低于下界。是调整文风包限值、还是在有 `literary` 时给文风限值降权，待作者定。
另一条：带文学需求那组第 1 节末句断在半句「三折的纸」（模型自己收尾，events 无失败/重试记录），字数 1447 略低于目标 1600–2000；不是编排器截断（编排器不截正文）。

### ④ 偏离说明

1. **S4.8 不进 craft 打分词表**：`craft.stageIds()` 仍 13 段（`STAGES` 是打分口径）；默认定义 14 段。`scoreOf` 对 `score:'none'` 的段返回 `scored:false`，不进总分、不触发自修。
2. **`inject.by` 目前只支持 `'beat'`**：其它值直接报错，不静默忽略；`at` 支持正整数／`'last'`／`'each'`。
3. **联合类型进契约校验**：`contracts.mjs` 的 `checkOne` 新增 `string|object`（既有契约没有这种写法）；API 文档类型映射同步加「文字或对象」。
4. **S5 默认提示词改写**：原「正文段落要短，一段最多两句；长句拆开」改为「默认段落要短……节奏单标『深入』的拍可以放长写密，标『留白』的拍只留动作与短句；全篇详略与镜头按节奏单来」——回应作者「变奏和详略变化」的口径。
5. 既有默认定义断言（13 段）统一改 14 段；`public/views/workflowViews.mjs` 兜底段表同步加 `S4.8`。

## 后续（不在本单）

1. 真跑里作者点名的「缺味道」是否还要在 S5 提示词加一条「物象优先、少形容词」的总要求，待作者盲评本单两组正文后定。
2. 文学需求与文风包限值的优先级口径（见③）。
3. OS-297～306 何时合 `main` 待作者裁定。
