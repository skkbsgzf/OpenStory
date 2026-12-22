# OS-339：复测前流程自查——旧透明件核心回归（运行附卷＋总方案依据）＋一致性校对污染修复

- 日期：2026-12-23
- 状态：已交付（develop；未重跑工作流）
- 验收面：agentic
- 作者口径：「复测前先自我捋流程，之前的透明件是宝藏，形式可以换，核心不能丢」。

## 1. 清点：旧透明件（42.7KB）核心 → 现在在哪
| 旧透明件核心 | OS-338 时状态 | OS-339 处置 |
|---|---|---|
| 题目/切口/承诺、新概念首现、rubric、motifs、逐拍细单、分节编排 | 方案 sections 有 | 保留 |
| 背景设定 setting（地点/年头/世道） | **缺**（总方案未写） | 总方案新增「## 背景设定」 |
| 作者参与分岔、种子、先摆开再选、为什么选它 | **缺**（旧版只在透明件） | 总方案新增「## 选题前的分岔」；附卷亦有 |
| 这一篇真正想说的 intent.why | 仅有 thesis/cuts | 总方案新增「为什么写这一篇」 |
| 人格怎么改的写法（personaNote） | **缺** | 总方案新增「## 人格怎样改了这张单」 |
| 查书依据（knowledge 出处要点） | **缺** | 总方案新增「## 查书依据」 |
| 人格召回过程、查书过程、工具归属 | 只存在 record.transparency | **运行附卷** 一、灵感/人格/依据 |
| 主编阶段轨迹（段/轮次/工具/摘要） | record 有，不可读 | 附卷 二、主编阶段轨迹 |
| 写手每节（委派、轮次/自检、改稿、读数、lint、重复、rubric、主编回批、工具表） | record 有，不可读 | 附卷 三、写手每节执行轨迹 |
| 流程遵循度审计（blueprint）、艺术读数 | record 有，不可读 | 附卷 四、流程审计 |
| 成品正文 | 正文文件 | 不动（附卷只引路径，不重印） |

## 2. 改动
### 2.1 运行附卷（新交付面，不混入方案交付件）
- 新增 `src/host/workflowAppendix.mjs`：`buildRunAppendixMarkdown`（纯函数）把 `record.transparency`（explore/user/persona/knowledge/toolBelonging/editor.stageTraces/writer.sections（delegation、stats、revise、review、repeat、editorReview、toolCalls）/agents.blueprint/art）渲染成可读 markdown。
- `planStore.writePlanBatch` 支持 payload.runAppendix → 写 `方案/<bookId>/runs/<runId>.md`（prose.write 通道带 .history），入 `index.runs`；**节未变（noChange）也写本次附卷，但不立批次**。
- 批次文件加「运行附卷：`…`」；`planWrite` 契约/处理器回 `runFile`；`planPage` 列「运行动态附卷」；编排器收尾生成并传入，`record.plan.runFile` 留痕。

### 2.2 总方案（`sections/00.md`）补回核心依据
- `workflowPlan.renderOverview`：背景设定（topic.setting）、intent.why、选题前的分岔（种子/作者参与/摆开的走向/为什么选它）、人格怎样改了这张单（rhythm.personaNote）、查书依据（rhythm.knowledge）；`buildPlanSections` 接收 `explore`。

### 2.3 真跑记录暴露的主编单污染 bug（一致性校对）
- 核对 OS-337 记录发现 `S4.8.check` 一致性校对把修改说明当 `to` 写进 plan：拍3 note＝「只改两处（其余原文不动）：「把那间屋子的吊灯」改为…」、拍5 stage＝「只改一处（其余原文不动）：…」。这类文本随后进了方案交付件与写手指令。
- 修复：`editorConsistencyPass` 拒收含「只改/其余原文不动/改为「/替换为」的 fix（warn 留痕）；prompt 明确 **to 必须是改好的完整文本**；新增第⑧类校对「note 成句化 → 改写成意图」；`setting` 取值改从 s05Pack().topic（原取 rhythm.topic 恒空，背景锚类矛盾此前没查）。

## 3. 验证
- 全量单测 **1746 例 / 1743 过 / 3 跳过 / 0 挂**（补：附卷渲染/写入/noChange+runs/outline 依据断言）；验收 **35 过 / 0 挂 / 0 警**；数字锚/接口文档/架构图一致。
- 交付预览已用真实 OS-337 记录重生成：`tmp/os337-deliver/方案/creative-k3-sword/sections/00.md`（4.4KB，含分岔/背景/人格/查书）、`runs/run-mxyyeayy.md`（11.4KB 附卷）、`batches/b001.md`（17.7KB）。
- 未重跑（作者：先不用复测）。

## 4. 复测前仍挂的风险
- 写手 system 精简后（去掉 story-craft）仍约 15k 字符，比 OS-331 的 11.4k 多；若复测文笔仍弱，再裁 OS-337 加进写手提示的规则条数。
- note 成句化改由一致性校对（快模型）动手，实际效果待真跑观察。
- 方案页/附卷页未人工点验。
