# OS-263 · 因果契约、hypothesis 收束与 factGraph 投影

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第一波；本批的地基） |
| 依赖 | 无（建议在 OS-275 之后派） |
| 允许改动范围 | `src/modules/fact/**`、`src/modules/deduce/engine/{factGraph.mjs,settle.mjs,fronts.mjs,turn.mjs,sessionState.mjs,sceneContext.mjs,patchChannel.mjs,index.mjs}`、`src/modules/deduce/{index.mjs,deduceCapability.mjs,deduceEngine.mjs,deduceSession.mjs,module.manifest.json}`、`src/modules/roleplay/handlers.mjs`（仅采纳落库处与推演回合／结算两处处理器）、`src/api/contracts/fact.mjs`（**仅** `deduceSettle` 请求体加可选 `frontId`）、`src/protocol/capabilityImplementations.mjs`、`test/fixtures/**`、`docs/FACT-FIRST.md`；默认附带面见计划 §三 |
| 风险 | 高（fact 写路径、推演结算路径） |
| 状态 | 已验收（2026-12-02 两轮返工后；2026-12-09 作者追认） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-263」、§一 决策 3／6／19／22、§五、§七 |

## 目标

给 fact 账本补上「因果」与「收束」两件它缺的东西，并把账本投影成因果图。今天的事实：hypothesis 已经是 fact 条目（`settle.mjs:74` 落 `layer:'plot'`＋`hypothesis:true, open:true`），但**全仓没有一处写 `open:false`**——伏笔只有种没有收；事件之间没有因果边。本单之后：事件可带 `causes`／`function`，hypothesis 有种收时间锚，有一个**唯一**的收束函数，有纯函数投影 `factGraph` 与两条校验规则。

## 动工前必读

`AGENTS.md`（硬规则 1：`fact.data/v3` 是冻结格式名，只加可选键；边界四条）· [`COMMON-RULES.md`](../COMMON-RULES.md) · [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) · 计划 §四「OS-263」与细扣点 · [`../../plan/causal-graph-blueprint.md`](../../plan/causal-graph-blueprint.md) §二（节点四类／边五类／三条纪律）与校勘记 · TEST-001 五拍 trace 在 [`../../plan/quality-three-faces-blueprint.md`](../../plan/quality-three-faces-blueprint.md) §8.3。

## 任务

见计划文件 §四「OS-263」任务 1–7。代码落点提示：

- 词表与校验：`src/modules/fact/fact/domain/vocabulary.js`（三层可选字段表）、`schema.js`；写协议 `src/modules/fact/fact/factFileStore.mjs`（`writeFactFile`）；包装 `factPack.mjs`（`entry.events[]` 的 `track: 'fact'|'hypothesis'` 双轨）。
- 结算：`src/modules/deduce/engine/settle.mjs`（`settleHypothesis`、`settleEvent`）、`fronts.mjs`（`resolveFront:176`、`fromHypothesis`、`braidFronts:252`、`resolvedAtRound`）、`turn.mjs`（`applyDirectorAction` 的 `resolve` 分支）、`sceneContext.mjs:144-146`（`openHypotheses` 的过滤口径）。
- **落盘不在结算函数里**：`writeFactFile` 的调用方是 `src/modules/roleplay/handlers.mjs`（作者采纳待确认卡后逐条 upsert，约 606–645 行）与 `engine/patchChannel.mjs`。所以「收束」最省事也最安全的做法是：结算把**更新后的 hypothesis 条目**（`open:false`＋`resolvedAt`）放进本拍的写入集，走**同一条既有 upsert 路径**——不新开写入口，天然幂等，`.history`／`recordChange` 都是现成的。收束函数本体是纯函数（旧条目＋锚点 → 新条目），落在 fact 模块；先核实采纳落库的循环是否会把「被修改的既有条目」也 upsert，若只写新条目，再在 handlers.mjs 那一处补上。
- 能力出口：`src/modules/deduce/engine/index.mjs`、`src/modules/deduce/deduceCapability.mjs`、`src/modules/deduce/index.mjs`；登记表 `src/protocol/capabilityImplementations.mjs`。`deduce.engine` 有金样形状断言（`test/capabilityResolver.test.mjs`、`test/moduleActivation.test.mjs`），加成员要等价更新并逐处说明。
- 「揭示」类候选在 OS-268 才有 `function` 字段：本单只落**调用点与守卫**（`candidate.function === '揭示'` 时调收束函数），不造数据。

## 不做

不做可视化（OS-266）；不改 enrich 槽位②（章级脉络原样保留）；不写被筛候选留痕（OS-268）；不启用 `readerCognition`／`knowledge` 等其它空置字段（OS-276）；不改状态机 `status.js`；不改既有金样夹具的既有键。

## 验收点

1. `fact.data/v3` 只多可选键；没有这些键的旧条目、既有金样夹具与水浒样本照常通过校验，既有 fact／deduce 测试不删不弱。
2. 唯一收束函数：重复调用幂等；收束**只在作者采纳时落盘**——走既有的 `writeFactFile` 单条 upsert（原子替换＋`.operations.jsonl` 操作日志，这是事实文件既有的备份语义，不是 `.history`），采纳处有 `recordChange`；落盘前剥离读侧投影字段（`bookId`／`bookName`／`sourceFile`／`revision`），按伏笔条目自己的 `bookId` 路由到所属故事源文件；结算路径有调用点（施工回报贴 `文件:行`）。
3. `factGraph` 是纯函数：零 I/O、零 `node:fs`；`causes` 指向不存在的条目时跳过并计入 `warnings`；旧库没有新键时返回空边图且不报错。
4. TEST-001 §8.3 的五拍 trace 固化为夹具且**夹具全量过 `validateFactEntry`**；投影结果要素齐：事件节点、时钟链（毒宴 0/3→3/3）、悬空悬念 H3、导致／揭示／推进／缓解四类边各至少一条；幽灵边本单只验证投影分支（给一条含被筛记录的输入能出 ghost 边），完整数据归 OS-268。
5. 无环检测与种收对账有单测（正例通过、反例各报一条）；「铺垫必须真的连着一个 hypothesis」才算合规，同拍碰巧有别的 hypothesis 不算。
6. **收束在生产链路上真的落盘**：单测必须经过生产处理器——推演回合 → 作者采纳待确认卡 → 从临时库读回，断言 `open:false`、`resolvedAt`、`.operations.jsonl` 与 `recordChange` 日志；了结前线这条（`deduceSettle` 带 `frontId`）同样进待确认卡，有处理器级单测。
7. 经 `deduce.engine@1` 句柄暴露，独立进程 activate 校验与能力图门禁照过。
8. 改动文件全部落在允许范围内；全量单测、验收门禁、架构统计、数字锚全绿。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充一句：**新键只在校验器「认识」它、写协议「允许」它的意义上线**——不许在任何读路径上把缺键当成错误。

## 施工回报

**交付物**（施工方，2026-12-02）

- 可选键：`src/modules/fact/fact/domain/vocabulary.js`（`DRAMATIC_FUNCTIONS` 枚举；`FACT_LAYERS.plot.optional` 增补 `open`／`seededAt`／`resolvedAt`／`causes`／`function`）、`schema.js`（事件级与无 `events[]` 条目的顶层 `causes`／`function` 同一套规则；缺键不报错）、`factPack.mjs`（透传 `causes`／`function`／`id`）。
- 唯一收束函数：`src/modules/fact/fact/domain/hypothesis.js` 的 `resolveHypothesisEntry`（纯函数、幂等，首次 `resolvedAt` 不被覆盖）。
- 调用点：`engine/settle.mjs`（`settleHypothesis` 落 `seededAt`；`settleChoice` 遇 `function === '揭示'` 调收束）、`engine/fronts.mjs`（`resolveFront` 了结 `fromHypothesis` 前线时调收束）、`engine/turn.mjs`（透传）。
- 落盘：`src/modules/roleplay/handlers.mjs`——`deduceTurn` 把 `resolvedHypotheses` 放进待确认卡；`deduceSettle`（请求体新增可选 `frontId`）把了结前线产出的收束放进待确认卡；`deducePendingSettle` 采纳时按条目**实际所在文件**（`targetFileIdForEntry`，先取 `sourceFile`）路由、剥离四个读侧投影字段、逐书维护 revision，写失败时卡不出队并回报已落盘条目。**结算不自动写库，收束只在采纳时落盘。**
- 投影与校验：`src/modules/deduce/engine/factGraph.mjs`（零 import 纯函数）——`buildFactGraph`（节点四类／边五类；悬空 `causes` 与重复节点 id 记 warnings）、`detectCausalCycles`、`auditHypothesisBalance`（铺垫必须有指向 hypothesis 的真实边）、`auditInevitableRoots`、`validateFactGraph`；经 `deduce.engine@1` 暴露（`deduceCapability.mjs`、`engine/index.mjs`）。
- 夹具：`test/fixtures/test001-five-beats.json`（赐宴五拍 trace，12 条条目全量过 `validateFactEntry`）。
- 文档：`docs/FACT-FIRST.md` 补可选键说明。

**三轮经过**

| 轮次 | 独立复核结论 | 要点 |
|---|---|---|
| 初次交付 | 需返工 | 门禁数字是真的，但收束在生产链路上没接通：推演回合处理器没把「已收伏笔」放进待确认卡；了结前线的返回值全仓无人消费、契约里没有 `frontId`；读侧投影字段会被写进真源。新测试只调纯函数，所以看不见 |
| 第一轮返工 | 需返工 | 八项里六项修好；两条写路径各带出一个可复现的 bug：部分失败后重试永久 409（没判写入协议的 `duplicate`）；文件名与 `book.id` 不一致时按 `bookId` 路由写进幽灵文件 |
| 第二轮返工 | 可放行 | 两处 bug 修好，复现实验原样重跑通过；新增端到端用例「先能复现、修后变绿」 |

**范围扩展（监督线批准）**：`src/modules/deduce/deduceEngine.mjs`（处理器与引擎之间的门面，透传 `entries`／`frontId`，共 4 行）；`src/api/contracts/fact.mjs`（仅 `deduceSettle` 请求体加可选 `frontId`）。两处都是立单时漏列的必要落点。

**既有测试的等价更新**：`test/decoupleStep3.test.mjs`（推演端子形状锁 4 → 9 个导出）、`test/kernelFactDomain.test.mjs`（导出面加 2 项；常量摘要更新——复核员独立核实：剔除新增的枚举与可选字段名后能精确还原原哈希，18 组语料金样一字未动）。

## 验收记录

监督线 2026-12-02，对八条验收点逐条给结论：

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 只多可选键；旧条目、金样、水浒样本照常 | **通过** | 水浒 39 条全过校验；`factPack` 对旧条目输出与 HEAD 逐字节一致；既有 fact／deduce 测试全绿 |
| 2 | 唯一收束函数幂等；只在采纳时落盘；剥离投影字段、按所属文件路由 | **通过** | `resolveHypothesisEntry` 重复调用结果不变；`handlers.mjs:666-673`（`targetFileIdForEntry`）、`:724-768`（落盘）；复现实验：`my-book.json` 对 `book.id=abcdef12` 写回原文件、无幽灵文件 |
| 3 | `factGraph` 纯函数；悬空跳过并告警；旧库空边不报错 | **通过** | 全文零 import；水浒 39 条 → 17 节点 0 边 0 告警 |
| 4 | 夹具全量过校验；投影要素齐；ghost 分支有测试 | **通过** | `test/os263CausalFactGraph.test.mjs` 例 4、例 5 |
| 5 | 无环与种收对账；铺垫必须有真实边 | **通过** | 同文件例 5（含「同拍有无关 hypothesis 仍报警」反例） |
| 6 | 生产链路端到端 | **通过** | 同文件例 7、例 8：真实临时 daemon，`/api/deduce/turn` → `/api/deduce/pending`、`/api/deduce/settle`（带 `frontId`）→ `/api/deduce/pending`、部分失败后并发推进再重试成功；从磁盘读回断言 |
| 7 | 经 `deduce.engine@1` 暴露；激活与能力图门禁照过 | **通过** | `capabilityResolver`／`moduleActivation` 测试全绿；验收 S2.7 绿 |
| 8 | 范围与硬门禁 | **通过** | 改动全在允许范围（含两处已批准扩展）；单测 1143 例 1140 过／3 跳过／0 挂；验收 33／0／0（全量）；数字锚、架构、CI 结构一致；隔离 E2E 全绿 |

**限制**：前端今天没有「了结前线」的入口，这条链路目前只到后端与 MCP 可调（契约加了可选 `frontId`）；界面入口归后续做视图的单。
