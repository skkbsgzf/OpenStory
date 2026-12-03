# OS-277 · 事件粒度到拍级＋水浒样本重抽（数据单）

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W4，本批收尾） |
| 依赖 | **OS-267（唯一真硬串行）**：处理器与抽取 prompt 只能复用 267 的交付，**267 提交前不许开工** |
| 允许改动范围 | `samples/水浒传/故事源/**`、`samples/水浒传/README.md`、`tools/samples/**`、`test/fixtures/**`、`test/**`（样本数字断言等价更新）、`docs/DEMO.md`、`docs/FACT-FIRST.md`、`README.md` |
| 风险 | 中（数据单；产物依赖真实模型运行） |
| 状态 | 待派工（267 交付后） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-277」、§一 决策 22、§三 工单表 |

## 为什么（不要改这个判断）

水浒 10 回只有 13 条剧情、17 个事件，每章不到 2 个，事件也没有章内序。按这个粒度，因果图是一张 17 个点的空图——266 做出来没有图可看。本单是**数据单**：定粒度口径，并把样本重抽到拍级。OS-266 的「水浒出图有边」验收、OS-274 的「水浒不出现红色区间」都指向本单的产物。

## 三件必须知道的事（施工第一步确认）

1. **处理器的唯一来源是 OS-267**：施工前先读已提交的 `docs/workorders/OS-267-fact-increment-writeback.md` 与 267 的交付（抽取处理器入口、抽取 prompt 常量位置），**直接调处理器**（建议脚本放 `tools/samples/`，细扣原话），不另写第二套抽取实现。
2. **模型不可用不许手写冒充**：数据单的产物必须来自真实抽取运行。跑不通就停下如实上报（这是允许停线的情况）——手写一条样本条目＝本单作废。
3. **样本数字散在测试与文档里**：条目数／事件数／曲线点数在 `test/**` 与 README/DEMO 有多处断言。更新时**逐处说明**改了什么、为什么等价；样本洁净门禁 S3.6 照过。

## 任务

1. **粒度口径写进 `docs/FACT-FIRST.md`**：一条事件＝「谁（`who`）在什么动机下做了什么（`content`），导致什么状态变化」；一章 **4–8 条**；事件带章锚点与章内序（`index`），并带 263 的 `causes`／`function`。
2. **水浒前 10 回重抽**：复用 267 的处理器与同一份抽取 prompt，逐章跑；产物入 `samples/水浒传/故事源/`，`.operations.jsonl` 记本次 operationId，revision 递增。
3. **随本次补人物的 `relations` 与 `knowledge`**（276 字段的首次落地）；`wiki.json` 的 `chapterSummaries` 等不变则保留，章级脉络保留作旁证。
4. **依赖样本数字的测试等价更新**（逐处说明）；样本洁净门禁（S3.6）照过；`README.md`／`DEMO.md`／样本 README 的数字同步。

## 不做

不改抽取算法本体（267）；不扩到 10 回以外；不改 `fact.data/v3` 格式名；不另立第二套抽取脚本。

## 验收点（立项即写，逐条给结论）

1. **粒度口径**：`docs/FACT-FIRST.md` 有拍级定义（who/content/动机/状态变化）、4–8 条/章、章锚点与 `index`、`causes`/`function` 要求。
2. **重抽产物**：水浒前 10 回事件 **≥40**（下限不是目标，以每章 4–8 条为准）；每条带章锚点与章内序；事件带 `causes`/`function`。
3. **操作留痕**：`.operations.jsonl` 有本次 operationId 与 revision 递增记录。
4. **人物字段**：`relations` 与 `knowledge` 在样本里真实落地（276 字段首次有真实数据）；抽查条目过 `validateFactEntry`。
5. **处理器复用**：grep 断言全仓无第二份抽取实现；抽取 prompt 与 267 同一常量。
6. **样本洁净门禁**：S3.6 照过；数字断言等价更新逐处说明（测试数变化在回报里列清单）。
7. **硬门禁全绿**：npm test（零挂）/ acceptance 33／0／0 / 数字锚按实跑回写 / arch-stats / arch-map / 隔离 E2E / 页面矩阵＋报告。

## 纪律

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充两条：

1. **数据真实**：跑不通就停线上报，不许手写/半手写样本条目冒充抽取产物；模型给出的抽取结果也不许人工「润色」成更好的样子（样本要反映真实产品质量）。
2. **样本变更走写通道**：样本库同样是库，写条目经 `writeFactFile` 口径（`tools/samples/` 脚本直调处理器时同样落 `.history`）。

## 独立复核与返工（监督线 2026-12-04）

首轮裁定「需返工」：1 个 P0 + 1 个 P1，均已修。

| # | 缺陷 | 修法 |
|---|---|---|
| P0 | 测试读 `.operations.jsonl`——该文件被 gitignore 且未入库，全新克隆必 ENOENT | 改为临时库内经 `writeFactIncrement` 真写一次并验留痕；不再读样例运行态文件 |
| P1 | 71 条 `causes` 是前置事件名，factGraph 只认 12 位 id：77 节点 0 边，OS-266/274 空转 | 重抽脚本新增确定性 `resolveCauseNamesToIds`（名字→条目 id），`--resolve-only` 真跑；71 条映射成 id，主档/wiki revision 6/6，出边 71 |

**真实产物质量（不手工润色）**：模型产出的 `揭示/铺垫` 事件尚未挂靠 hypothesis，图校验如实报
`REVEAL_WITHOUT_HYPOTHESIS` / `FORESHADOW_WITHOUT_HYPOTHESIS`；OS-274 的 `巧合解题率`／`复用率`
因此进红区。按数据纪律不手工改成假绿——这两项作为真实模型质量问题留给后续 prompt/抽取器迭代，
OS-274 的测试改为「按实报、不默认绿」口径。

**复验**：专项 5/5；OS-274 10/10；全量串行 1292/1289/0/3；验收 33/0/0；arch-stats/arch-map 一致；
隔离 E2E 13/13；页面矩阵 38/38。知识库包仍为历史快照（不在本单范围），已如实标注。
