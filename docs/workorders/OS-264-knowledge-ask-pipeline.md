# OS-264 · 问答管线 ask（一个管线，三个消费面）

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第一波） |
| 依赖 | 无 |
| 允许改动范围 | `src/modules/knowledge-base/**`（含 manifest 的 `endpoints` 加 `knowledgeAsk`）、`src/api/contracts/knowledgeBase.mjs`、`src/host/hostTools.mjs`（**仅**加一个 `runText` 成员）、`src/host/mcp.mjs`（**仅**加 `openstory_ask` 一个工具）、`public/views/knowledgeBaseViews.mjs`、`public/views/knowledgeBaseController.mjs`、`public/index.html`（仅知识库面板「问」模式的样式，令牌）、`docs/mcp/knowledge.md`、`docs/mcp/OVERVIEW.md`、`docs/DEMO.md`、`tools/acceptance/acceptance.mjs`（仅 S1.1 覆盖面名单）、`tools/verify/knowledge-shuihu-demo.mjs`（仅演示查询清单）；默认附带面见计划 §三 |
| 风险 | 中 |
| 状态 | 施工中（2026-12-02 派发，子 agent 撞使用限额，监督线接手） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-264」、§一 决策 10／12、§五、§七 |

## 目标

让知识库从「检索出片段」变成「回答问题并给出处」：`ask(问题) → 全局检索（已有）→ 组装 → 模型单次 → 答案＋引用`。一条管线，三个消费面：知识库面板的「问」模式、Agent 经 MCP `openstory_ask`、后续推演提议器与备课包知识格（OS-270）。

## 动工前必读

`AGENTS.md`（硬规则 2、3、5；「独立知识库与检索」一节：**不可用时空 hits 是违规**、错误码必须类型化返回）· [`COMMON-RULES.md`](COMMON-RULES.md) · [`DISPATCH-RULES.md`](DISPATCH-RULES.md) · [`../protocol/knowledge-library.md`](../protocol/knowledge-library.md) · 计划 §四「OS-264」与细扣点 · OS-262 的 [`OS-262-analysis-infrastructure.md`](OS-262-analysis-infrastructure.md)（provider 短任务通道的既定做法）。

## 任务

见计划文件 §四「OS-264」任务 1–7。落点与口径（监督线 2026-12-02 定）：

- **服务函数**放 `src/modules/knowledge-base/`（建议新文件 `askService.mjs`）：输入 `{ service, query, scope, libraryIds, categories, llm }`，`llm` 是注入的 `prompt → text` 端口；输出 `{ answer, citations[], diagnostics, noEvidence }`。纯组合，零 I/O（I/O 都经 `service` 与注入的端口）。
- **HTTP 入口是 knowledge-base 模块自有端点** `knowledgeAsk`（`POST /api/knowledge/ask`），与 `knowledgeSearch` 同处、同一个 `KnowledgeSearchService`，沿用全局范围语义（`scope`／`libraryIds`／`categories`）。
- **模型调用走 provider 短任务通道**：`src/host/hostTools.mjs` 的 `HOST_TOOLS` 加一个成员 `runText`（取 `src/host/providerTasks.mjs` 的 `runTextOnce`），模块 handler 用 `host.runText`——模块不许 import `src/host/**`。
- **任务球**：handler 用既有的 `host.submitJob` 起任务（`kind` 用 provider 前缀，标签「知识库问答」），任务结果就是 `{ answer, citations, diagnostics }`。请求体带 `wait: true` 时响应等任务结束再回结果（上限取 `PROVIDER_SHORT_TASK_LIMIT_MS`）；不带时立即回 `{ ok, jobId, async: true }`，前端照任务球轮询。
- **MCP `openstory_ask`**：HTTP 薄适配，固定带 `wait: true`，返回答案本体（**不许只回 jobId**）。MCP 工具数 68 → 69。
- **引用纪律**：要求模型输出引用序号；序号越界或指向未命中的段即丢弃该句引用；**检索空命中时不调模型**，直接回 `noEvidence: true` 与「知识库无相关内容」。引用沿用检索 hit 的 `(libraryId, documentRef, chunkId/locatorHash)`，点击打开原文档走既有 `kb-open-hit` 路径。
- **类型化失败**：`RUNTIME_MISSING`／`INDEX_NOT_READY`／`STALE_INDEX`／`PROVIDER_UNAVAILABLE` 等照既有错误码回，不回空答案、不静默降级。
- **问答结果落盘**：有 `root` 时写 `<库>/.openstory/drafts/knowledge/ask-<hash>.json`（内容：问题、范围、答案、引用、时间、各库 `contentRevision`），走仓里既有的草稿写法（`src/protocol/libState.mjs` 的 `drafts/<模块>/` 约定或与 `draftPut` 同一实现），不自开写入口；无 `root` 的调用不落盘。同一范围＋同一问题＋各库 revision 未变时命中缓存，响应标 `cached: true`。
- **面板**：搜索框旁加「问」模式（切换而非新开面板），答案卡带引用，可点开原文；`public/app.js` 零增长，渲染进 `knowledgeBaseViews.mjs`、行为进 `knowledgeBaseController.mjs`。

## 不做

不做多轮对话；不做推演提议器注入与备课包知识格（OS-270）；不动检索基建、索引链与排序；不改 `KnowledgeSearchService.search` 的既有返回形状；不做知识库正文侧栏 UX。

## 验收点

1. 「三品官员的老婆该叫什么」→ 答案含「淑人」，引用指向官爵速查；用**脚本化的假上游**测（不依赖真实模型、不读真实 `%LOCALAPPDATA%`）。
2. 检索空命中：不调模型（断言假端口未被调用），回 `noEvidence: true`；模型不可用／索引未就绪：类型化错误码，不是空答案。
3. 引用序号越界被丢弃；引用点击打开对应库的原文档（页面矩阵 `knowledge-base` 系列加一条「问」的 flow）。
4. **测试经过生产处理器**：起临时 daemon（`port: 0`）走 `POST /api/knowledge/ask` 的两种模式（`wait` 与任务球），断言任务球里有该任务、结果形状、落盘文件存在且内容正确。
5. MCP：`tools/list` 多出 `openstory_ask`，工具数 69；`docs/mcp/*.md`、`test/mcp.test.mjs`、`DEMO.md`、S1.1 覆盖面同步；MCP 隔离链路测试过。
6. 模块不 import `src/host/**`；`HOST_TOOLS` 只多 `runText` 一个成员。
7. 改动文件全部落在允许范围内；全量单测、验收门禁、架构统计、数字锚全绿。

## 纪律

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充：**凡是「模型说的」都必须能回到命中的文档段**——答案里没有引用支撑的句子不许出现引用标记，宁可少引。

## 施工回报

（编排器归档）

## 验收记录

（监督线填）
