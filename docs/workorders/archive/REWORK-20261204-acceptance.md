# 2026-12-04 深度验收报告 · 返工落地记录

> 对应《OpenStory 快照 (5) 深度验收报告：代码抽样 × Agent 实测 × 返工清单》。
> 原则：文档与代码矛盾以代码为真源。本轮按返工清单 §3 逐条执行，①②红线优先。

## 逐条结论

| # | 返工件 | 判定 | 落地内容 |
|---|---|---|---|
| ① | OS-272 投影污染 | ✅ 已修 | `fact.mjs:387` 优先级 bug（`A || B===bookId`）→ 改用 `fact.domain.scopedCleanEntries`；服务层也内嵌防线；4 投影键不落真源 |
| ② | OS-267 adopt 跨书污染 | ✅ 已修 | `factIncrement.mjs:178` 的 `existing` 按 `card.bookId` 过滤＋剥投影；真 handler 双书库端到端测试 |
| ③ | OS-270 测试 bug | ✅ 当前 HEAD 不复现 | `os270KnowledgeSlot.test.mjs` 实测 10/10 全绿（报告基于快照(5)静态包，本地 HEAD 已无此挂项） |
| ④ | OS-266 口径 | ✅ 已修 | 真补后端成环闸（`guardCausalCycles`＋写前调用）；`.history` 口径改实述（changelog 兜底） |
| ⑤ | MCP deduce_draft | ✅ 已补 | `openstory_deduce_draft` 工具（create 语义、只产待确认卡不写正文）；工具数 72→73；语义注册表＋docs＋skill 清单同步 |
| ⑥ | 文档扫尾 | ✅ 已修 | DEMO.md 问模式＋工具数；compose 工具描述补第四格（知识格）＋plannedDebts；MCP OVERVIEW/deduce.md 补新工具 |
| ⑦ | readerCognition 编辑面／保存提示条 | ⏸ 留待作者裁定 | 报告标「作者裁定：降级口径还是补实现」，本轮不擅自补 |
| ⑧ | 留痕配额拆分 | ⏸ 留待作者裁定 | 报告标「建议／OS-272 开工条件」，本轮不动（不阻塞已交付功能） |

## 共用防线（三个写通道统一）

新增 `src/modules/fact/fact/domain/readProjection.js`（纯函数、零 I/O）：
- `stripReadProjection(entry)` — 剥 `bookId/bookName/sourceFile/revision` 四个读投影键
- `entryBelongsToBook(entry, bookId)` — 三口径判定（sourceFile / 投影 bookId / provenance.book_id），显式避免优先级 bug
- `scopedCleanEntries(entries, bookId)` — 先过滤再剥，整书替换写回前的标准整形

接入点：`factIncrementAdopt`（OS-267）、`factDesignWrite`（OS-272）、`seedPlannedDebt`/`movePlannedDebt`（服务层兜底）。

## 新增测试

- `test/os267AdoptCrossBook.test.mjs` — 真 handler＋双书库端到端：采纳不污染他书
- `test/os272CrossBookGuard.test.mjs` — 5 例：投影剥离、优先级回归、种债/拖拽双路径、真实落盘双书库、后端环闸

## 门禁（全绿）

| 项 | 结果 |
|---|---|
| 全量单测 | **1315 / 1312 过 / 3 跳过 / 0 挂** |
| 验收门禁 | **33 / 0 / 0** |
| 数字锚 / arch-stats / arch-map | 一致（端点 150、MCP 73 工具、1315 例） |
| 隔离 E2E | 13/13 |
| 页面矩阵 | 39/39 |

## 红线解除

报告 §3 返工红线「①②修完前，多书库禁用回写卡与设计板写功能」——**已解除**。①②均有真源断言测试钉死，多书库可正常使用。
