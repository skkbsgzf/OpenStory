# OS-301 · v4 十段进阶段表（S3.5／S4.5／S5.5）与两道确定性闸

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 4ad95b6；v4 十段＋两道确定性闸 v4gates）

日期：2026-12-14。分支：`develop`。来源：作者原话——「全部做，做完后给我一些截屏」，
对应 OS-297 末尾的**待裁定 1**（v4 的 11 段要不要进阶段表）。

## 为什么要开这张单

OS-297 把阶段表从代码搬成数据，但**内容仍是 7 段**（S0/S1/S2/S3/S4/S5/S6），
而 v4 文档（`tmp/nvpin/创作流程v4-选题体验与可读性.md`）的口径是**10 段**：
S0 → S1 → S2 → S3 → **S3.5 视角与信息差** → S4 → **S4.5 首现校验** → S5 → **S5.5 可读性闸** → S6。

少这三段不是「少写点字」，是两类硬伤没闸：
- **信息差没账本**：上帝知道的事没翻译成读者能知道的事，读到中段就散；
- **首现靠猜**：第 1 拍就「他站在门口」，名字到第 9 拍才给——读者认不出这是谁；
- **可读性全靠暗示**：整节没有一句直陈句，人物不说话，比喻密度爆表。

## 关键判断：闸是确定性规则，不问模型

v4 文档原话是「五道闸，全部可复跑」。**让模型自检＝没有闸**——它永远说自己写得动情。
所以这两段在定义里不是提示词段，而是**闸段**（`gate: 'firstMention' | 'readability'`），
由 `src/modules/craft/v4gates.mjs` 的纯函数跑，零 I/O、零模型调用、同样的输入永远同样的判定。

判定性质必须随报告带回去：`judgment: 'heuristic'` +
`V4_JUDGMENT_NOTE = '启发式判定：抓结构性缺失（整节没直陈句／首现就是代词），不校正误与写法优劣'`。
它抓不到「直陈了但写错了人」——报告里不许把这层近似说成精确判定。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 两道闸（纯函数） | `src/modules/craft/v4gates.mjs`（新建，约 250 行） | `readabilityCheck`（R1 直陈／R2 因果／R3 比喻密度／R4 段首主语／R5 台词）＋`firstMentionReport`（名字拍号 ≤ 代词拍号才过） |
| 2 | 阶段表 7 → 10 段 | `src/modules/craft/workflow.mjs` | `STAGES` 补 S3.5／S4.5／S5.5；`formScore`／`craftScore` 各补三段口径 |
| 3 | 内置定义 7 → 10 段 | `src/modules/craft/defaultWorkflow.mjs` | S3.5 提示词（称呼映射＋信息差账本＋诡计埋/兑）＋两个 `gate` 段；S5 提示词追加 S5.5 五条写时约束 |
| 4 | 闸段进定义格式 | `src/protocol/workflowSpec.mjs` | `GATES`／`GATE_NOTES`／`isGateStage`；三形态（prompt／steps／gate）**互斥**，给两种以上直接拒 |
| 5 | 编排器支持闸段 | `src/host/workflowRunner.mjs` | `runGateStage`；`rawOutputs` 内存留全量产物（record 只留 200 字预览，闸要全文）；闸未跑 ≠ 段失败 |
| 6 | 句柄扩面 | `src/modules/craft/index.mjs` | `readabilityCheck`／`firstMentionReport`／`v4Judgment` |
| 7 | 用例 | `test/v4gates.test.mjs`（7 例）＋三份既有用例改段数＋闸白名单对表 1 例 | R1–R5 正反例、先代词后名字要报、`GATES` ↔ `v4gates` 导出逐条对表 |

## 三段各自怎么打分（不造 0 分假读数）

| 段 | 形式分（form） | craft 分 | 点名文案（举例） |
|---|---|---|---|
| S3.5 | pov／称呼映射／infoGap／tricks 四项各 25 | `mapDepth/2×40 ＋ landed/gap×40 ＋ paid/tricks×20` | 「称呼平均不到 2 个」／「3 条信息差没落到具体拍」 |
| S4.5 | `covered/total×100`，没报告就写「没有首现报告（闸没跑）」 | `covered/total×70 ＋ early×30`（`early = 最早首现 ≤ 3 拍`） | 「主角首现在第 N 拍：开头三拍内认不出是谁」 |
| S5.5 | `passed/total×100`（total 5） | `r1×25 ＋ r2×25 ＋ r5×20 ＋ r3×15 ＋ r4a×8 ＋ r4b×7` 加权 | 「全靠暗示：第 4、7 节没有直陈句」／「没人说话：第 7、8 节没有台词」 |

**五条不是六条**：R4 拆成 r4a／r4b 两面（段首为人物 ≥60%、段首为代词 ≤25%），
但「这一条过」要求两面同时成立——否则全过时 `passed` 会变成 6 > `total` 5，分数溢出成 120%。
这是本单施工中抓到的真缺陷，已修（`v4gates.mjs` 的 `passedGroups`）。

## 闸段的正文从哪来（这条最容易做假）

record 按 ADR ⑤ 只留 `textPreview`（前 200 字）＋`textChars`，而可读性闸要**全文**。
所以引入**本次运行内存里的 `rawOutputs`**：

- 同一次运行里跑 → 拿得到 S5 全文 → 闸真跑；
- 续跑（正文不在本次内存）→ **如实说「S5 正文不在本次运行里：可读性闸未跑」**，记一条 `warn` 事件、
  不写 `passed` 行、也不判段失败。

**绝不拿 200 字预览去判可读性**——那是「跑完了但读数是假的」，比没跑更危险。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | 阶段表十段，id 与 v4 文档逐节对齐 | 通过 | `craftWorkflow.test.mjs` 第 1 例 |
| A2 | 内置定义过校验且是十段，两道闸是 `gate` 段不是提示词段 | 通过 | `workflowSpec.test.mjs` 内置定义例 |
| A3 | 三形态互斥：`prompt＋gate`／`prompt＋steps`／`gate` 不在白名单 都拒 | 通过 | `workflowSpec.test.mjs` 坏定义例（新增 2 条夹具） |
| A4 | `GATES` ↔ `v4gates` 导出逐条对表（登记了没实现＝能存不能跑） | 通过 | `workflowSpec.test.mjs` 闸对表例 |
| A5 | 可读性闸：五条全过给 ok；全靠暗示的正文 R1／R2／R5／R3 全红并点节号；段首全代词 R4b 红 | 通过 | `v4gates.test.mjs` 1–3 例 |
| A6 | 空正文不许假装通过 | 通过 | `v4gates.test.mjs` 第 4 例 |
| A7 | 首现闸：先代词后名字要报；名字先到算过；整份拍表没提这个人也要点出来；零人物不回「通过」 | 通过 | `v4gates.test.mjs` 5–7 例 |
| A8 | 十段全跑一遍 `status=done`、`passed=10` | 通过 | `workflowRunner.test.mjs` 第 1 例 |
| A9 | 闸未跑时只记 warn、不写成 failed | 通过 | `workflowRunner.mjs` 的 `result.skipped` 分支（续跑路径，靠读码复核） |

## 未做（不许当已完成）

- **闸只做两道**：v4 文档里的 `s0-experience`／`cot-check --gate`／`shape-check`／`rubric` 四道没进定义
  （前两道要对选题体验做判据、后两道要 rubric 词表，属产品口径，等作者定）；
- 首现闸只看**拍表**（S4 的 `function`／`prop`／`event`／`scene`／`summary`），不看正文首现——
  正文首现要等分块写的产物结构稳定后再接；
- 可读性闸的 R1／R2／R5 是「每节都要有」，节切分靠 `1、`／`2.` 标记；没有标记就整篇当一节（宁可粗）；
- 闸不重试：`runOneStage` 的 `maxAttempts` 循环对闸段是幂等的重复计算，不做也不影响结果。

## 门禁（收尾实跑）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1520 例 / 1517 过 / 3 跳过 / 0 挂** |
| `acceptance` | **35 过 / 0 挂 / 0 警** |
| `number-anchors --check` | ✓ 1520 例 / 35 门禁 / **160 端点** / `app.js` 9,240≤10,500 |
| `arch:check` ✓ · `api:doc:check` ✓（160 端点 / 23 模块，测试覆盖 147/160）· `arch:map:check` ✓ · `branch:check` ✓ |

数字（与本批 OS-302 合并计）：测试 1502→**1520**（+18）· 测试文件 191→**192** ·
端点 158→**160** · `app.js` 9,234→**9,236**。
