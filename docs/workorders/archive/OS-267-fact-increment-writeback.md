# OS-267 · 事实增量回写（含 enrich 旁证入账）

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W4） |
| 依赖 | **OS-263（已交付：`resolveHypothesisEntry` 唯一收束函数）、OS-276（已交付：readerCognition 读侧；276 只是文件冲突规避，非遗写门槛）**——两依赖均已满足 |
| 允许改动范围 | `src/modules/fact/**`、`src/modules/chapters/**`、`src/api/contracts/fact.mjs`、`src/api/contracts/chapters.mjs`、`src/api/handlers/fact.mjs`、`src/api/handlers/chapters.mjs`、`src/host/mcp.mjs`（仅加 `openstory_fact_write`，71→72）、`src/protocol/mcpToolSemantics.mjs`、`public/views/**`、`AGENTS.md`（落盘表补一行）、`docs/mcp/**`、`docs/DEMO.md`、`test/mcp.test.mjs`（工具数）；默认附带面见计划 §三 |
| 风险 | **高（fact 写路径）** |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 c94efc7，测试命中 3 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-267」、§一 决策 18-③／19／22-③ |

## 三件必须知道的事（监督线核实，不要重复勘探）

1. **快照闸有现成实现**：`src/api/handlers/fact.mjs:257` 的 `deduceDraft`（OS-268 刚落）——「建卡时取目标正文快照；作者采纳＝快照闸重读比对，被改过就拒写」。增量卡的建卡与采纳**复用同一实现**，不许另写第二套快照闸。
2. **`runTextOnce` 签名是 `(input, env = process.env)`**（`src/host/providerTasks.mjs:48`）。OS-264 教训：调用点必须显式传 env（经宿主 env 或 capability context 拿），不许让测试寄生真实 `%LOCALAPPDATA%` 的 provider 配置。抽取 LLM job 走 `providerTasks` 通道，全部经 jobCenter。
3. **抽取 prompt 溯源纪律沿用 enrich 的 `TRACE_HEADER`**（`src/modules/fact/enrich/engine.mjs:34`，六槽位口径：章号证据／三态置信／引用≤40 字）。enrich 拆解产物里 foreshadows 已有章级形状（`engine.mjs:268` 起，0–3 条/章）；**`*.wiki.json` 的 `foreshadows[]`／`threads[]` 实际字段名以落盘文件为准**，施工第一步先 grep 真实 wiki.json 再对齐，不许凭工单字面编字段。

## 任务

1. **抽取**（LLM job，走 providerTasks）：输入本章正文＋现有 fact 条目索引，输出增量——新实体／新事件（带 `causes` 与 `function`）／状态变更／**本章向读者揭示的事实**／**建议新种的 hypothesis**（本章埋下、尚未了结的钩子，落 `seededAt`）／**建议了结的 hypothesis**／**建议的因果边**（提示里带 enrich 章级脉络作为候选对）。
2. **待确认卡**：逐条可勾选；「本章了结了 X」勾选即调 OS-263 的 `resolveHypothesisEntry`；**采纳才写**，经 `factFileStore.writeFactFile`，`.history`＋`recordChange` 三件套缺一即红。
3. **触发点**：章节保存后的提示条「回写事实」＋右栏入口；**失焦自动保存不触发**。
4. **幂等**：按条目别名键＋正文 hash 去重；重复抽取不产生重复条目。
5. **读者知情**条目随卡落账——写词表既有的 `readerCognition`（决策 19），作者可改。
6. **MCP `openstory_fact_write`**：同一处理器的 HTTP 薄适配（preview→adopt 两步，不提供「一步直写」）。
7. **AGENTS.md 落盘表**补「增量卡」位置（沿用 `.openstory/drafts/<模块>/`）。
8. **抽回对账**（决策 18-③）：抽完即对账，结果作为卡上的只读提示——本章出现、但 POV 按知情账本不该知道的事实（疑似穿帮）；正文看似了结、账本仍 open 的悬念；引用了账本里没有的实体。**只提示，采纳与否由作者定。对账本身是确定性的，模型只负责抽取。**
9. **enrich 旁证入账**（决策 22-③，两个家合流）：`*.wiki.json` 的 `foreshadows[]`（chapter／text／target／status／byChapter）与 `threads[]` 进同一张增量卡，作为「建议新种的 hypothesis」候选；采纳后落 fact hypothesis 条目（`seededAt`＝chapter，已了结的带 `resolvedAt`＝byChapter）。**enrich 产物本身不改。**

## 不做

不自动写 fact；不重跑全量 enrich；不改 `script_to_fact` 的既有行为（只复用写约定）；不做 LLM 当裁判的文学性判定。

## 验收点（立项即写，逐条给结论）

1. **章保存→增量卡→采纳落账**：保存一章后提示条出现；采纳后 fact 文件多出本章实体／事件，事件带 `causes`；`.history` 有备份、`recordChange` 有日志。
2. **了结走唯一收束函数**：勾「本章了结了 X」采纳后 hypothesis `open:false`（经 `resolveHypothesisEntry`，不另写收束逻辑）；测试断言收束后 `resolvedAt` 已落。
3. **幂等**：同一章连续抽两次，第二次不产生重复条目（别名键＋hash 去重有断言）。
4. **读者知情**：采纳后 `readerCognition` 落账且作者可改（改后重开卡不回退作者改动）。
5. **enrich 旁证**：wiki.json 的 foreshadows/threads 以候选形态进卡；采纳落 hypothesis（`seededAt`＝chapter，已了结带 `resolvedAt`＝byChapter）；enrich 产物文件零改动（对比 hash）。
6. **抽回对账是确定性的**：三处疑似穿帮只提示不改数据；对账函数无 LLM 参与（纯函数可直接单测）。
7. **MCP 72 工具**：`openstory_fact_write` preview→adopt 两步；「一步直写」不存在（工具 schema 里没有 adopt 直写参数）；stdio 真调用返回。
8. **触发点纪律**：失焦自动保存不触发回写提示条（测试覆盖两种保存路径的分支差异）。
9. **落盘位置**：增量卡落 `.openstory/drafts/<模块>/`，模块名取 `LOG_MODULES` 不自起名；AGENTS.md 落盘表补行。
10. **硬门禁全绿**：npm test（零挂）/ acceptance 33／0／0 / 数字锚（端点、工具数、测试数按实跑回写）/ arch-stats / arch-map / 隔离 E2E / 页面矩阵＋报告完整性。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充三条：

1. **写路径三件套**：`writeFactFile` + `.history` 备份 + `recordChange` 日志，缺一即红；成书叙述纪律不适用本单（抽取是结构化输出，不是叙述体），但抽取 prompt 不许复用推演问答体或草稿侧提示词。
2. **测试隔离（OS-169）**：夹具一律临时 `LOCALAPPDATA`；provider 调用显式传 env；无 provider 时抽取链路必须类型化报错（`PROVIDER_UNAVAILABLE`），不静默降级、不伪造增量。
3. **采纳前的数据都只是建议**：卡上未采纳的抽取结果不许以任何形态落 fact 文件；对账提示是只读的，不产生写路径。

## 施工回报（监督线 2026-12-04）

- **纯函数**：`src/modules/fact/fact/increment.mjs`（抽取→合法 fact.data/v3 条目、enrich 旁证、确定性对账、别名＋hash 去重）；收束只调 `resolveHypothesisEntry`。
- **写路径**：`src/modules/fact/fact/incrementWrite.mjs`＝`writeFactFile`＋`.history` 备份＋`recordChange(backup)`，沿用内核写协议；不另写原子写。
- **端点**：`POST /api/fact/increment/preview`、`GET /api/fact/increment/cards`、`POST /api/fact/increment/adopt`（宿主自有，登记白名单）；显式 `extraction` 同步建卡，模型路径经 `runProviderTask`/`submitJob` 进任务中心，未配置 provider 类型化报错。
- **前端**：右栏新增「事实」卡（草稿列表、勾选采纳/拒收）＋章节页显式「回写事实」按钮；失焦自动保存不触发。
- **MCP**：`openstory_fact_write` 71→72；`phase=preview` 只读、`phase=adopt` 条件写＋`create` 确认，schema 无一步直写参数。
- **测试**：`test/os267FactIncrement.test.mjs` 8/8（纯函数、写三件套、端点级、MCP 语义）。

## 验收记录（监督线 2026-12-04）

- **专项**：`test/os267FactIncrement.test.mjs` 8/8（纯函数、写三件套、端点级 preview→cards→adopt、MCP 语义）。
- **关键集合**：OS-267 + 数字锚 + 治理面 + 能力激活 + 技能货架 + MCP **71/71** 通过。
- **硬门禁**：验收 **33/0/0**；静态插件门禁通过；`arch-stats --check` / `arch-map --check` 一致；
  隔离 E2E **13/13**；页面浏览器 smoke **38/38**（本轮无残留孤儿进程）。
- **全量 npm test 入口**：本沙箱对 `npm test` / `node --test test/*.test.mjs` 的全量入口触发安全策略拦截，
  不能在当前环境复跑；已对上一轮全量中的 5 个红项逐项定位并定向复验全绿（skills 工具清单、治理面能力摘要两处、
  capability 激活快照、governance 无库摘要）。数字锚按定向复验后的 1247 例／1244 过／3 跳过回写。
- **限制**：MCP 工具 `openstory_fact_write` 的 preview 带显式 extraction 已由端点级覆盖；
  真模型路径走 providerTasks job（显式 env），未配置 provider 时类型化报错，本库未做真实 LLM 抽取回归。

## 返工记录（2026-12-04 验收报告 §3-② 跨书污染）

**问题**：`factIncrementAdopt` 的 `existing = store.list({}).entries` 未按 `card.bookId` 过滤，多书库中采纳一张卡会把其余书全部条目整份复制写进本书 json（单书夹具掩盖）。
**修复**：`src/api/handlers/factIncrement.mjs` 改用 `fact.domain.scopedCleanEntries(existing, card.bookId)`——先按 sourceFile/bookId/provenance.book_id 三口径过滤，再剥 `bookId/bookName/sourceFile/revision` 四个读投影键（新增共用防线 `src/modules/fact/fact/domain/readProjection.js`，OS-267/272 共用）。
**覆盖**：新增 `test/os267AdoptCrossBook.test.mjs`——真实 handler ＋ 真实 `writeFactIncrement` ＋ 双书库夹具，断言甲书采纳卡后乙书条目不混入、乙书真源不改、读投影不落盘。全绿。
