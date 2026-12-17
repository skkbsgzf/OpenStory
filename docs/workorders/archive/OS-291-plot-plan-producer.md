# OS-291 · plot 拍表的生产者（G7 的硬骨头）

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 78dcdb2；plot.plan@1 拍表生产者＋POST /api/fact/plan＋openstory_plot_plan）

日期：2026-12-12。分支：`develop`。来源：作者「可以试试」——即 KNOWN-GAPS G7。

## 为什么要开这张单

`plot.rhythmSpec`／`plot.readerCognition`／`plot.structureTemplates` 在 `fact.data/v3` 里有一等位置、
有校验器（`RHYTHM_WINDOW_ORDER`／`READER_COGNITION_FLAG`），却**没有任何生产者**。
于是作者流程 v4 的 S3.5「信息差账本」与 S4「十二拍」只能停在文档与 `tmp/nvpin/pipeline` 里：
进不了库、查不了、对不了账——这正是 G7。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 拍表建造器（纯函数零 I/O） | `src/modules/fact/fact/planEntries.mjs` | `buildPlotPlanEntries`：拍表 → **过 validateFactEntry 的** plot 条目；id＝`sha1(layer|domain|slot|name)[:12]`，同一份拍表两遍逐字节相同 |
| 2 | 端点 | `POST /api/fact/plan`（`factPlan`） | **纯投影零写入**；只做授权、整形、响应契约校验 |
| 3 | MCP 工具 | `openstory_plot_plan`（78→**79**） | 语义表登记 `read`；文档锚五处同步 |
| 4 | 用例 | `test/plotPlanEntries.test.mjs` | 7 例：确定性／逐条过校验／枚举回落／重名去重／缺参拒／真 daemon 全链路／零写入反证 |
| 5 | 台账 | `docs/KNOWN-GAPS.md` G7 | 转「已部分处置」，剩余三项写清 |

## 关键设计判断

1. **不新增写通道**：端点只出条目，落库仍走既有的 `openstory_fact_entries_import`（整份替换＋备份＋日志＋幂等）。R-b 的边界因此没有被推开。
2. **校验器优先**：第一版把拍名写进 `plot.function`，被 `PLOT_EVENT_FUNCTION` 直接拒（只许 推进|转折|揭示|压制|缓冲|铺垫|人物）。于是拆成 `functionType`（枚举）＋ `function`（人类可读拍名），**是 schema 纠正了建造器，不是建造器迁就 schema**。
3. **确定性与重名**：id 由拍名派生，所以同拍同描述会自动补「（2）」而不是静默覆盖；`windowChars` 按拍预算累加，天然严格递增。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | 同一份拍表两遍产出逐字节相同 | 通过 | `plotPlanEntries.test.mjs` 第 1 例 |
| A2 | 每条都过 `validateFactEntry` | 通过 | 第 2 例逐条断言 |
| A3 | `plot.function` 只落枚举值，非法值回落「推进」 | 通过 | 第 3 例 |
| A4 | `windowChars` 严格递增、`noveltyTags` 非空 | 通过 | 第 3 例 |
| A5 | `readerCognition` 只落布尔，未标记不带键 | 通过 | 第 2 例 |
| A6 | 真 daemon 全链路 200＋`builder=plot.plan@1`＋逐条 validation | 通过 | 第 6 例 |
| A7 | **零写入**：跑完故事源目录不出现文件 | 通过 | 第 6 例反证 |
| A8 | 拍表不成形回 `INVALID_ENTRY` 并点名 | 通过 | 第 7 例 |
| A9 | MCP 语义表与文档锚同步（79 工具） | 通过 | `mcp.test.mjs`／`skills.test.mjs` 29/29 |

## 未做（不许当已完成）

- `plot.structureTemplates` 仍无生产者；
- `enrich` 不会自动补这两项（本轮是「作者给拍表才产出」，不是「自动推断」）；
- 分析页仍不展示 `rhythmSpec`／`readerCognition`（感知侧未做，G7 保留）；
- 前端无入口：要跑这条链仍只能走 MCP 或 HTTP。

## 门禁（收尾实跑）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1448 例 / 1445 过 / 3 跳过 / 0 挂** |
| `acceptance` | **35 过 / 0 挂 / 0 警** |
| `number-anchors --check` | ✓ 1448 例 / 35 门禁 / **154 端点** / app.js 9,155≤10,500 |
| `arch-stats --check` | ✓ \| `arch:map:check` ✓ \| `api:doc:check` ✓（154 端点 / 21 模块）\| `branch:check` ✓ |

数字：端点 153→**154**（宿主共享读白名单新增，模块独占仍 64）· MCP 78→**79** · 测试 1441→**1448**（+7）· 测试文件 183→**184**。

## 施工中被门禁纠正的两处（留痕，别重犯）

1. **动态 `import()` 绕不过 R-a/R-b**：第一版在 `src/api/handlers/fact.mjs` 里 `await import('../../modules/fact/fact/planEntries.mjs')`，S2.1／S2.7 直接报「外部→模块」违规。正确做法是经 `fact.domain` 能力句柄取用（`context.resolve`／`factCapabilityOrError`）。
2. **domain 桶的导出面是金样冻结的**：把建造器 `export *` 进 `fact/domain/index.mjs` 撞了「桶 index.mjs 的导出面与常量值冻结」。正确做法是只在模块根 `fact/index.mjs` 的 `domainHandle` 上加键，从句柄转出。

## 真库落地（不是只有测试）

`tmp/nvpin/白月光搬家/故事源/baiyueguang.json`：7 条旧条目 ＋ **13 条 plot 拍条目**（`extractor: plot.plan@1`、`status: proposed`），
累计窗口 660→8058 与正文汉字数逐拍对齐；`readerCognition` 落在首现拍（1／4／10）。revision 4，operationId `os291-plot-plan-baiyueguang` 可幂等重放。

> 注意：8807 上跑着的 daemon 仍是改代码之前启动的进程，`POST /api/fact/plan` 要等重启才可达；上面的真库写入是经既有的 `fact_entries_import` 完成的（那条端点旧进程就有）。
