# OS-308 · 主编/写手分工：审美归主编（high 思考档＋文艺技能），写手只按单点写

**状态：待验收**（施工完成，门禁全绿；附真跑验收；日期：2026-12-15，分支 `develop`）
来源：作者 2026-12-15 蓝图口径——

> 「所有的文艺审美质量，艺术家气质都需要体现在主编 Agent 里，这个步骤他的 thinking effort 是 high，
> 各种编排文艺的 skill 也加在这里。而与之相对的，写手 Agent 只是一个拿数据干活的外包，目标就是精准表达出
> 主编所需要的效果，至于体裁本身不重要，他不背锅，出了问题也是从主编维度找问题。写手 Agent 只需要保证
> 主谓宾、句式逻辑、人称、信息、AI 味、一致性等全部符合要求即可，本质上这些需求可以被封装成一个 skill
> 进行单点书写。其他工程细节不需要问，我关注蓝图验收。」

## 蓝图 → 工程

| 面 | 落地 | 文件 |
|---|---|---|
| 阶段定义字段 | `openstory.workflow-def@1` 新增 `role`（`editor`/`writer`）、`thinkingEffort`（`low/medium/high`）、`context`（仅 `full`）、`skills[]`、`order`（主编单引用，writer 必填）；校验：writer 必须给 `order`，editor 必须声明 `thinkingEffort:'high'` | `src/protocol/workflowSpec.mjs` |
| 默认定义 | 14 → **13 段**：去掉 S5.5 可读性闸（闸实现与白名单保留供自定义定义用）；S4.8 改「主编单」＝`role:'editor'`＋`thinkingEffort:'high'`＋`context:'full'`＋`skills:['editor-in-chief','storyboard-craft','fanqie-pattern-playbook','reader-needs-ironrules']`；S5 改「成稿（按主编单单点书写）」＝`role:'writer'`＋`order:'S4.8.rhythm'`＋`skills:['outsourced-writer']`，去掉 `inject` | `src/modules/craft/defaultWorkflow.mjs` |
| 主编段调用 | 注入【作者输入】＋文学需求＋【前序全部产物】（`fullStageOutputs` JSON 截 24000 字）＋【主编可用的文艺技能（全文）】＋【文风参考（风格名，不给数值）】；推理档位 `high` 透传上游（`providerTasks` http `reasoning_effort`／runtime `reasoningEffort`），主编单预算 `EDITOR_STAGE_TOKENS=12000`；分 4 发合并保留 `arc/voice`，输出 `{rhythm:{arc,voice,beats:[{i,treatment,purpose,note,context}]}}` | `src/host/workflowRunner.mjs`、`src/host/providerTasks.mjs`、`src/api/handlers/workflow.mjs` |
| 写手单 | `renderWriterSection` 是唯一输入：全篇主编单（arc/voice/拍目）＋本节覆盖拍的 `purpose/note/context`＋事实素材＋人物与视角＋最后一节【计划兑现】＋【前文已写】；不再给写手渲染契约提示词、文风限值、文学需求原文、零散 `inject`（writer 忽略并记 warn） | `src/protocol/workflowSpec.mjs`、`src/host/workflowRunner.mjs` |
| 技能 | 新增 `skills/editor-in-chief/SKILL.md`（主编单规范：逐拍四字段、节奏原则、JSON 形状）、`skills/outsourced-writer/SKILL.md`（8 条必过项：主谓宾/句式逻辑/人称视角/信息事实/上下文一致/执行主编单/去 AI 味/只交正文）；`de-ai-writing` 删除「一句四字接三十字」自设句长模板；handler 按既有装载链取 craft 技能正文 | `skills/*`、`src/api/handlers/workflow.mjs` |
| 计分 | `craftScore('S5')` reference 分支不再把「素材用到 N%」写入 `score.notes`（避免回灌写手当指标） | `src/modules/craft/workflow.mjs` |
| 流程遵循度审计 | 纯函数 `craft.auditProcess({rhythm, beats, text, planSteps, expectedSections, check})`：查主编单四字段/arc/voice 完整性、拍覆盖、写手小节标记、物证落地、计划兑现、可疑金额；所有问题归主编维度（`owner:'editor', retryTarget:'S4.8'`）；跑完写 `record.process`＋`audit` 事件；角色段通过后记 `stage` 事件留痕 | `src/modules/craft/workflow.mjs`、`src/modules/craft/index.mjs`、`src/host/workflowRunner.mjs` |
| 视图 | `STAGE_LABEL`/`FALLBACK_STAGE_IDS` 更新十三段（S5.5 标「可读性闸（自定义可选）」） | `public/views/workflowViews.mjs` |
| 依赖修复 | `handlers/workflow.mjs` 不引 `systemPrompt.mjs`（其经 `moduleHooks → handlerTable → api/registry` 反引 registry，造成 `workflowHandlers` TDZ 循环依赖）；套件技能目录直接从 `services/skills.mjs` 的 `suiteSkillDirs` 取 | `src/api/handlers/workflow.mjs` |

## 验收记录

### ① 门禁

| 项 | 结果 |
|---|---|
| `npm test` | **1597 例 / 1594 过 / 0 挂 / 3 skipped** |
| `node tools/number-anchors.mjs --check`（带测试摘要） | ✓（1597 例／门禁 35／端点 167／app.js 9240≤10500 行） |
| 技能数 | 38 内置（新增 2）＋套件捆绑 2；`/api/skills` 40；短剧体裁 25 |

### ② 真跑蓝图验收（`tmp/os308-blueprint/run.mjs`，隔离 daemon＋真实 provider）

用生产定义里的 S4.8（editor/high/full/4 技能）与 S5（writer/order:S4.8.rhythm/outsourced-writer），S5 节数 18→2 对齐 6 拍素材；种子 S3/S3.5/S4 产物；《家宴对账》6 拍、`style-wangbuliao-baiyue`、真 provider 跑完 `status=done`。

| 检查点 | 实测 |
|---|---|
| 主编单 `rhythm` | arc/voice 齐全；6 拍每拍 `treatment/purpose/note/context` 四字段齐全（字段覆盖各 1.0） |
| 写手单执行 | 2 节按拍 1–3／4–6 覆盖，小节标记正确；全文 982 汉字（cjk），`check.ok:true`，`coverage:1`，`usedRatio:1`，`copyRatio:0.17`，`anchorRetention:0.58`，无新造金额 |
| 过程审计 `record.process` | `ok:true`，`findings:[]`，`director.complete:true`，`writer.orderAnchored:1`，`planLanded:1`，`markerOk:true`，`policy` 记录 editor/high/4 技能＋writer/outsourced-writer |
| 事件 | `S4.8 主编单：thinking=high · 技能 4 个 · 拍 6`、`S5 写手完成：单点技能 outsourced-writer · 按主编单 S4.8.rhythm 书写`、`audit 遵循蓝图…问题 0 条（归主编维度复核）` |
| S5 分数 | form 30 / craft 93 / total 86.7（form 30 是试验阈值 wordsMin=1600 对 982 字的小节数得分，属试验参数；craft 93 满分扣在照抄率） |

**自评**：主编把「谁在桌上说哪句话、哪拍留白、哪拍深入、信息差何时放」全部写进四字段，写手正文只按单落句（含「我说：行」「嗯」等对白与鱼、账本、收据的物证），审计 0 问题；蓝图对应的三角色/单点书写/归责主编三条均落地。

## 偏离报备

1. 默认可读性闸 S5.5 已从默认定义移除（13 段），但 `GATES` 白名单与 `v4gates.readabilityCheck` 实现保留，自定义定义仍可挂；`STAGE_LABEL` 保留该标签标注「自定义可选」。
2. 写手段的 `inject` 被忽略（旧定义兼容不报错，仅 warn）；若旧自定义定义依赖向写手注入清单，应迁到主编单字段。
3. `thinkingEffort` 只作用于 editor 段的 LLM 调用透传；其他角色不传，由上游默认。
