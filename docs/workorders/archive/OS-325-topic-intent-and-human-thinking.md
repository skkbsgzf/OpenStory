# OS-325 · 立意前移、选题工具引导、findings 闭环、study 回流（2026-12-20）

**状态：已验收**（2026-12-20，主 agent 自验；验收面 `agentic`）

> 承接 OS-324：作者看完终稿说"质量不错，文笔细节有提升空间，选题对比超级爆款缺乏立意"，问还有哪些优化项；列了六项后作者批"全部都可以做"。本单一次收口。

## 1. 需求与错别字诊断

作者原话两点，根因不同：
- **文笔细节**：终稿 findings 抓到「我点了一下头」跨节重复，只记成读数没人回头修——不是写得不好，是**抓到了没闭环**。
- **选题立意**：`intent` 在 S4.8 才产出，策划段（S0/S0.5/S1/S2/S3/S4）早跑完了——**立意是拍表定完之后补的，不是先定的**。cuts 写成"理由一笔带过"是事后解释，不是事前取舍。

## 2. 六项改动

### ① 立意前移到 S0.5
- `src/modules/craft/defaultWorkflow.mjs`：S0.5 提示词改为产出 `intent{why,thesis,cuts}`（与 topic 同包），先立意再定切口。
- `src/host/workflowRunner.mjs`：S4.8 合并时优先沿用 S0.5 的 intent（`.topic.intent` 路径，因 `shapeOutputs` 把 parsed 包进 topic），旧定义无 early intent 时保持原行为；立意全程注入后续阶段——llm 分支与 agent 分支都加【立意】块（S1/S2/S3/S4 都读得到，不只紧挨着的一段）。
- `test/workflowRunner.test.mjs`：新增 OS-325 测试锁「S0.5 出 intent → S4.8 沿用、S1 提示词能看到立意」。

### ② 选题阶段工具引导
诊断更正：默认定义里 S0/S0.5/S1/S2 本来就走 agent 会话、共用主编 8 件工具（人格 5＋知识库 2＋读状态/技能），之前说"零工具"是错的（那是针对 llm 路径）。真正缺的是提示词没叫她在选题时用。
- S0 引导读 `reader-needs-ironrules`（读者要被承认不是被爱）＋ `persona_stance`／`recall_persona`；S0.5 引导 `persona_stance`＋`recall_persona`＋`recall_knowledge`；S1 引导 `recall_persona` 取两三个名词；S2 引导 `recall_knowledge`＋`read_knowledge` 查可核对细节。均正向表述，不设硬闸。

### ③ findings 闭环
- `src/host/workflowRunner.mjs`：主编回批 `reviewBrief` 里把自动重复读数从"供参考，不是让你照抄"改为"跨节重复是**必查项**：上面列出的每一句原句，都要在批注里点名"，要求删改。不设硬闸。
- 测试更新两处旧文案断言，并在有跨节重复的测试里补「必查项＋点名原句」断言。

### ④ S2 接检索工具
确认知识库工具（`recall_knowledge`／`read_knowledge`）本就在 `editorTools()` 里、S2 走 agent 会话时可用，配合②的提示词引导已生效——不需要新工具适配，避免越过宿主边界。

### ⑤ study_notes 回流
- `src/modules/craft/defaultWorkflow.mjs`：S4.8 提示词新增"记回书桌"引导——读到有用的书/记忆/写法就用 `write_study_note` 记一条（写清 from 与可用场景）。
- 诊断发现 `persona.json` 的 `shelf.kindWeights` **无任何代码消费**（G16 类数据缺口），加 study 权重是空操作，未做假实现。

### ⑥ 温度校准
见 §3。结论：不改默认温度。

## 3. 温度校准（三案例六轮 A/B）

仓外脚本 `tmp/ab-temp.mjs`（不入库），同案例同种子，热（主编 0.5／写手 1.1）对冷（0.2／0.2），隔离库＋随机端口。家宴两轮 22m37s（12-19），复诊＋年会四轮 58m39s（12-20）。

| 案例 | 温度 | 汉字 | 句长 | 对话段 | 锚定 | 兑现 | findings |
|---|---|---:|---:|---:|---:|---:|---:|
| 家宴 | 热 | 984 | 14.91 | 29.4% | 0.83 | 1 | 0 |
| 家宴 | 冷 | 1334 | 21.17 | 2.9% | 1 | 1 | 0 |
| 复诊 | 热 | 1213 | 15.35 | 23.8% | 1 | 1 | 0 |
| 复诊 | 冷 | 1275 | 15.55 | 21.7% | 0.83 | 1 | 0 |
| 年会 | 热 | 1335 | 19.93 | 7.9% | 0.83 | 1 | 0 |
| 年会 | 冷 | 1275 | 14.01 | 10% | 0.83 | 1 | 0 |

**结论（如实）**：
- 家宴一例热冷差异大（短句多对白 vs 长句少对白），但复诊、年会两例差异小甚至方向反转（年会冷稿句长反而更短）；人称在热冷间翻转（复诊热"我"冷"她"、年会热"她"冷"我"）——**这是采样随机性，不是温度效应**。
- OS-322 那次"高温=更有趣"的单样本结论**未泛化**。温度确实接到了 provider（技术链路通），但"调到某值能稳定改善文风/立意"缺乏证据，题材差异与采样随机性淹没了温度信号。
- 六轮 `process.ok` 全 true、findings 全 0、计划兑现全 1——两种温度都过，没有质量分水岭。
- **保持默认 0.2/0.5/1.1 不变**（作者已认可热稿），不拿单样本当定论调参。

## 4. 验证（CHANGED / VERIFIED / LIMITATIONS）

**CHANGED**：`src/modules/craft/defaultWorkflow.mjs`、`src/host/workflowRunner.mjs`、`test/workflowRunner.test.mjs`、`docs/number-anchors.json`、`ARCHITECTURE.md`、`AGENTS.md`、`README.md`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、本工单。

**VERIFIED**：全量 1718 例／1715 过／0 挂／3 跳过；数字锚 1718/35/169；acceptance 35/0/0；arch:check、arch:map:check、api:doc:check、branch:check 全绿。

**LIMITATIONS**：
- ②④⑤是提示词引导，靠模型真去调工具——是否真调、是否真记回书桌，要真跑透明件里看工具轨迹确认（本单未跑新真跑验工具调用）。
- `shelf.kindWeights` 无消费者的缺口保留，记入 G16 类，不假实现。
- 温度校准样本三案例，不足以定最优值；默认配置维持现状。
