# OS-263 · 因果契约、hypothesis 收束与 factGraph 投影

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第一波；本批的地基） |
| 依赖 | 无（建议在 OS-275 之后派） |
| 允许改动范围 | `src/modules/fact/**`、`src/modules/deduce/engine/{factGraph.mjs,settle.mjs,fronts.mjs,sceneContext.mjs,index.mjs}`、`src/modules/deduce/{index.mjs,deduceCapability.mjs,module.manifest.json}`、`src/protocol/capabilityImplementations.mjs`、`test/fixtures/**`、`docs/FACT-FIRST.md`；默认附带面见计划 §三 |
| 风险 | 高（fact 写路径、推演结算路径） |
| 状态 | 施工中（2026-12-02 派发） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-263」、§一 决策 3／6／19／22、§五、§七 |

## 目标

给 fact 账本补上「因果」与「收束」两件它缺的东西，并把账本投影成因果图。今天的事实：hypothesis 已经是 fact 条目（`settle.mjs:74` 落 `layer:'plot'`＋`hypothesis:true, open:true`），但**全仓没有一处写 `open:false`**——伏笔只有种没有收；事件之间没有因果边。本单之后：事件可带 `causes`／`function`，hypothesis 有种收时间锚，有一个**唯一**的收束函数，有纯函数投影 `factGraph` 与两条校验规则。

## 动工前必读

`AGENTS.md`（硬规则 1：`fact.data/v3` 是冻结格式名，只加可选键；边界四条）· [`COMMON-RULES.md`](COMMON-RULES.md) · [`DISPATCH-RULES.md`](DISPATCH-RULES.md) · 计划 §四「OS-263」与细扣点 · [`../../plan/causal-graph-blueprint.md`](../plan/causal-graph-blueprint.md) §二（节点四类／边五类／三条纪律）与校勘记 · TEST-001 五拍 trace 在 [`../../plan/quality-three-faces-blueprint.md`](../plan/quality-three-faces-blueprint.md) §8.3。

## 任务

见计划文件 §四「OS-263」任务 1–7。代码落点提示：

- 词表与校验：`src/modules/fact/fact/domain/vocabulary.js`（三层可选字段表）、`schema.js`；写协议 `src/modules/fact/fact/factFileStore.mjs`（`writeFactFile`）；包装 `factPack.mjs`（`entry.events[]` 的 `track: 'fact'|'hypothesis'` 双轨）。
- 结算：`src/modules/deduce/engine/settle.mjs`（`settleHypothesis`、`settleEvent`）、`fronts.mjs`（`fromHypothesis`、`braidFronts`、`resolvedAtRound`）、`sceneContext.mjs:144-146`（`openHypotheses` 的过滤口径）。
- 能力出口：`src/modules/deduce/engine/index.mjs`、`src/modules/deduce/deduceCapability.mjs`、`src/modules/deduce/index.mjs`；登记表 `src/protocol/capabilityImplementations.mjs`。
- 「揭示」类候选在 OS-268 才有 `function` 字段：本单只落**调用点与守卫**（`candidate.function === '揭示'` 时调收束函数），不造数据。

## 不做

不做可视化（OS-266）；不改 enrich 槽位②（章级脉络原样保留）；不写被筛候选留痕（OS-268）；不启用 `readerCognition`／`knowledge` 等其它空置字段（OS-276）；不改状态机 `status.js`；不改既有金样夹具的既有键。

## 验收点

1. `fact.data/v3` 只多可选键；没有这些键的旧条目、既有金样夹具与水浒样本照常通过校验，既有 fact／deduce 测试不删不弱。
2. 唯一收束函数：重复调用幂等；经 `writeFactFile` 落盘（`.history` 有备份、`recordChange` 有日志）；结算路径有调用点（施工回报贴 `文件:行`）。
3. `factGraph` 是纯函数：零 I/O、零 `node:fs`；`causes` 指向不存在的条目时跳过并计入 `warnings`；旧库没有新键时返回空边图且不报错。
4. TEST-001 §8.3 的五拍 trace 固化为夹具，投影结果要素齐：事件节点、时钟链（毒宴 0/3→3/3）、悬空悬念 H3、幽灵边留空位、五类边各至少一条。
5. 无环检测与种收对账有单测（正例通过、反例各报一条）。
6. 经 `deduce.engine@1` 句柄暴露，独立进程 activate 校验与能力图门禁照过。
7. 改动文件全部落在允许范围内；全量单测、验收门禁、架构统计、数字锚全绿。

## 纪律

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充一句：**新键只在校验器「认识」它、写协议「允许」它的意义上线**——不许在任何读路径上把缺键当成错误。

## 施工回报

（编排器归档）

## 验收记录

（监督线填）
