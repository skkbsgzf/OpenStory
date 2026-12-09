# OS-280 · 伏笔负债跨页同源（分析页吃推演的账）

| 项 | 值 |
|---|---|
| 批次 | OS-280（OS-279 后续小单） |
| 依赖 | OS-279（已交付：账本／催收节拍／收利息／收债结线）、OS-271（分析页两卡）、OS-266（fact 共享读通道先例） |
| 允许改动范围 | `src/modules/deduce/deduceEngine.mjs`（只读函数）、`src/modules/deduce/deduceCapability.mjs`、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`tools/acceptance/moduleCoverage.mjs`（宿主白名单）、`public/analysisModules.mjs`、`public/views/analysisViews.mjs`、`public/index.html`（样式）、对应测试 |
| 风险 | 低（纯读，无写路径、不动账本口径） |
| 状态 | 已验收（7 例专项全绿；提交 `f8b33fa`）；2026-12-09 作者追认 |
| 出处 | OS-279 交付后遗留问题：分析页那两张卡还没读推演的账——同一笔伏笔，分析页说「悬了 11 拍」，推演里可能正被一条线催着，两处各算一套 |

## 为什么要立这一单

OS-279 之后，「账」只有一份（`foreshadowDebtLedger`），但**读它的地方有两处，算它的地方只有推演一处**。
分析页的负债卡此时还是自己从条目图里数 open 数、自己判阈值。只要两边有一处改了口径
（比如哪天把拍阈值从 10 调成 8），作者就会在分析页看到「未超期」、在推演里被催收——
**同一个事实两个说法**，是这一层最贵的 bug 类型。

所以这一单只做一件事：**让分析页读推演那一份账，不自己算。**（不改口径、不加写路径、不新增推演逻辑。）

## 做法：一个只读函数 → 一个共享读端点 → 卡侧优先用它

1. **只读函数** `readForeshadowDebt({ root, bookId, entries })`（`deduceEngine.mjs`）
   - 解析书（单书自动选、多书要求指定、指定不存在 → `NOT_FOUND`，不回静默空账）；
   - 按 `sourceFile`／`bookId` 过滤条目，读 session 拿 `round`／`chapter`／`fronts`；
   - 返回 `{ ok, bookId, round, chapter, dueCount, ledger, due, fronts[{ id, name, hypothesisId, danger, value, max, filled, chasing, debt }] }`；
   - **纯读不写盘**（不开 .history、不动 session）。
2. **能力面** `deduceCapability` 暴露 `foreshadowDebtLedger`／`debtDueNow`／`readForeshadowDebt` 三字段
   （导出形状锁 `test/decoupleStep3.test.mjs` 已同步）。
3. **契约 + handler**：`factDebtGet`（`GET /api/fact/debt`，`request {root, bookId?}`），
   handler 归 **fact 共享读**宿主白名单（`tools/acceptance/moduleCoverage.mjs`，理由一行写清：
   停用任一工作台都不该让负债账本消失）。端点总数 150 → **151**。
   - 分派优先级：能力面有 `readForeshadowDebt` → `official:'deduce'`（真同源）；
     只有 `foreshadowDebtLedger` → `official:'analysis'`（降级但口径同族）；
     都没有 → `PLUGIN_DEGRADED`。
4. **卡侧**（`public/analysisModules.mjs`）
   - `__setFactDebtProvider(fn)` ＋ `resolveFactDebt()`（要求 `ok === true` 且 `ledger.items` 是数组）；
   - `ledgerRowsFromDebt()` 把账本条目转成卡片行（`age/metric/limit/overdue/interest/chasing/front`）；
   - `foreshadowLedgerRun`：有账 → `mode:'debt'`（`unify:'deduce'|'stub'`）；
     否则退回 `mode:'fact'`（图自算）／`mode:'text'`，**并如实标存根**；
   - `foreshadowLedgerRender`：悬龄按 metric 说「已悬 N 章／拍」；`fs-ledger-flag` 标「超期／超期·债主催了／推演已催 · 5/6」；
     `fs-ledger-src` 标「推演同源 · 第 N 拍 · X 条线在要账」或「自算（口径可能与推演不一致）」。
5. **装配层**（`public/views/analysisViews.mjs`）挂 `globalThis.__osFactDebtProvider`：
   先 `/api/fact/entries?root=..&limit=1` 取 `bookId`（与 `resolveLibraryBookId` 同口径），再打 `/api/fact/debt`；
   失败／非 200／`!ok` → `null`，卡自动回退。前端模块互不 import（S2.2 门禁照旧）。

## 不做

- 不新增「跨页同步」机制、不加轮询：卡每次渲染取一次，取不到就明说自己在自算。
- 不改 `foreshadowDebtLedger` 的任何口径（拍 10／章 3 与 OS-271 `lintOverdueDangling` 同义）。
- 不让分析页去写账：收债仍只经唯一收束函数（推演 settle／分析页「标记了结」）。

## 验收点

1. **端点口径**：账本按推演口径算（悬龄／阈值／催收），契约形状过 `validateResponse`；线随账上行
   （`hypothesisId`／时钟读数／`chasing` 对齐 `due`）；多书未指定＝要求选书、指定不存在＝`NOT_FOUND`。
   → 专项 ①② 三条（例 1–3）
2. **负债卡同源**：拿到账本就用它（`mode:'debt'`），超期／催收标记与账本逐项对应；渲染出「推演同源」「已悬 11 拍」「推演已催」，
   点行仍跳故事源条目。→ 专项例 4
3. **降级如实**：`official:'analysis'` 时标 `unify:'stub'`、文案「口径可能与推演不一致」，**不假装同源**。→ 专项例 5
4. **装配层钩子**：注册 `/api/fact/debt`，失败返回 `null` 交给卡回退。→ 专项例 6
5. **悬龄口径单一**：`debtAgeOf`／账本／端点用同一实现（章阈值 3、拍阈值 10）。→ 专项例 7
6. **无回归**：全量单测、验收 33 项、数字锚、架构统计、隔离 E2E、页面矩阵 39、MCP 洁净构建全绿。

## 验收结论（实跑回写）

```
门禁汇总（HEAD 12e5d98 · 实跑）
✓ 全量单测         {"total":1362,"pass":1359,"fail":0,"skipped":3}
✓ 验收门禁         {"total":33,"fail":0,"warn":0}
✓ 数字锚          {"tests":1362,"gates":33,"endpoints":151}
✓ 架构统计         {"rows":51}
✓ 隔离全栈 E2E     {"ok":true}
✓ 页面浏览器矩阵      {"total":39,"pass":39,"fail":0}
✓ MCP 洁净构建     {"tools":73,"ok":true}
本层门禁全绿。
```

| 点 | 结论 |
|---|---|
| ① 端点口径 | 通过：`test/os280DebtUnify.test.mjs` 例 1–3 |
| ② 负债卡同源 | 通过：例 4（`mode:'debt'`、逐项标记、渲染三处文案、行跳转保留） |
| ③ 降级如实 | 通过：例 5（`unify:'stub'`、不出现「推演同源」） |
| ④ 装配层钩子 | 通过：例 6 |
| ⑤ 悬龄口径单一 | 通过：例 7 |
| ⑥ 无回归 | 通过：见上方门禁汇总 |

**实现注记（两个坑）**：

1. `runModule` 的签名是 `runModule(id, context)`（第一个参数是 **字符串 id**，不是模块对象）。
   测试里误写成 `runModule(mod, ANALYSIS_MODULES, ctx)` 会报「未知分析模块：[object Object]」——
   报错信息看起来像模块没注册，实际是参数顺序错。
2. 新增宿主白名单端点后，有三处会连着红，且顺序有讲究：
   `tools/acceptance/moduleCoverage.mjs` 白名单 → `test/numberAnchors.test.mjs` 的端点断言
   （150→151／宿主 88→89）→ `docs/number-anchors.json` 与四份文档锚
   （ACCEPTANCE／PUBLISHING／README／AGENTS 的测试数与端点数）。**文档锚要在最后一轮单测跑完之后再回写**，
   否则 `tests.total/pass` 又漂一次。
