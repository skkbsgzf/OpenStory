# OS-270 · 备课包 v2 知识格＋推演 ✦ 知识注入

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W6） |
| 依赖 | OS-264（已交付：`askKnowledge` 问答管线）、OS-265（已交付：备课包三格）、OS-268（**仅推演 ✦ 知识注入小节碰 `candidates.mjs`——268 已交付待提交，本单派工必须在 268 提交之后**；知识格小节不受此限） |
| 允许改动范围 | `src/modules/prose/**`（compose 知识格）、`src/modules/deduce/engine/candidates.mjs`（考据段）、`src/modules/knowledge-base/**`（只动 ask 服务的输入适配，不动检索核心）、`public/views/**`（如有展示面）、`test/**`；默认附带面见计划 §三 |
| 风险 | 中 |
| 状态 | 已交付（2026-12-04 复核返工后复验全绿——专项 10/10、验收 33/0/0，待作者验收） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-270」、§一 隐藏缺口 2、§三 工单表 |

## 三件必须知道的事（监督线核实，不要重复勘探）

1. **知识格已留位**：`src/modules/prose/compose.mjs:54` 的格子表里 `knowledge: Object.freeze({ enabled: false, note: '知识格留位给 OS-270' })`。本单是**点亮这个格子**（改成真实预算与取数），不是新开第二套格子机制；三格的独立预算口径（大纲全量／世界书 ≤8／前情 ≤2000）不动，知识格新加自己的预算。
2. **`knowledgeAsk` 端点已存在**：`POST /api/knowledge/ask`（`src/api/contracts/knowledgeBase.mjs:76`，OS-264 交付，wait/jobId 两模式）。**隐藏缺口 2 的正确姿势**：推演侧与备课包侧都要经底座端点分派 `handlerFor('knowledgeAsk', root)` 调 handler，**不 import knowledge-base 模块内部**（边界四条④）。知识库不可用／未索引时：推演照常出 ✦ 并标「无考据」，备课包知识格回空格并如实标注——**不许静默降级成没有这格**。
3. **考据段是引用不是转述**：`askKnowledge` 返回的 citations/evidence 进简报时保留「命中文档段＋引用」形态，不把模型转述答案塞进提议器——提议器要的是可溯源的原文证据。

## 任务

1. **知识格**：从大纲节与世界书条目抽概念（**本地匹配**，按世界书条目名对大纲文本做词面匹配，不调模型）→ 最多 2 问 → 调 `askKnowledge`；结果按「章 hash＋问题」缓存落 `.openstory/drafts/knowledge/`；**正文变即失效**（hash 不匹配就重问，不读旧缓存）。
2. **推演 ✦ 知识通道**：`dramaCandidates` 的简报里追加「考据段」（命中文档段＋引用，不是转述答案）；**预算超限时先砍考据段再砍 factPack**——fact 素材优先级高于外部考据。
3. 官礼／考据类场景（世界书条目里带考据标记或大纲点名引用外部知识的场景）✦ 候选带考据来源徽章。

## 不做

不做知识库检索核心的改动（HyperGraphRAG sidecar 零触碰）；不做知识库的写入路径；不改 264 问答的引用纪律口径。

## 验收点（立项即写，逐条给结论）

1. **四格齐**：compose 输出含大纲格＋世界书格＋前情格＋知识格；知识格 ≤2 问、有独立预算；超限裁剪记账（照既有 `trimNote` 口径）。
2. **缓存失效**：同一章抽两次概念命中同一缓存（不重调 askKnowledge）；改正文后 hash 变、缓存失效重问（测试里用假 handler 计数断言调用次数）。
3. **端点分派**：candidates.mjs 与 compose 的代码里 grep 不到 `knowledge-base` 模块内部的静态 import；经 `handlerFor` 取用（S2 系列门禁会扫，先自证）。
4. **考据段形态**：简报考据段含文档引用（可溯源）；提议器输出 schema 不变（考据只进输入简报，不进候选对象字段）。
5. **降级**：知识库不可用（未登记库／索引未就绪／RUNTIME_MISSING）时推演照常出 ✦ 且带「无考据」标注；备课包照常出三格＋知识格空态标注；类型化错误不静默。
6. **预算次序**：构造超限场景断言先砍考据段、factPack 完整保留。
7. **硬门禁全绿**：npm test（零挂）/ acceptance 33／0／0 / 数字锚按实跑回写 / arch-stats / arch-map / 隔离 E2E / 页面矩阵＋报告。

## 纪律

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充两条：

1. **概念抽取是本地词面匹配**，不调模型、不加 LLM 调用点；问什么（2 问的生成规则）写死确定性规则并在测试里钉住。
2. **测试隔离（OS-169）**：假 `askKnowledge` handler 注入（经 handlerFor 的测试替身或契约层 stub），不依赖真实知识库/venv；无知识库环境的降级路径必须有测试。

## 独立复核与返工（监督线 2026-12-04）

首轮裁定「需返工」：1 个 P0 + 4 个 P1，均已修。

| # | 缺陷 | 修法 |
|---|---|---|
| P0 | 推演侧 `root` 没贯通：deduceEngine→presentTurn→generateCandidates 断链，生产环境恒走「无考据」，知识句柄零调用 | 三处透传 root；deducePresent 响应带 `research` 状态供前端标注；补生产链测试（假句柄计数 + 单测路径断言） |
| P1-1 | 知识格预算截断只算 answer，不计 question，实测超 1200 字 | budgetKnowledge 截断时扣 question 长度＋分隔符 |
| P1-2 | 响应/UI 无「无考据」标注，仅 system prompt 有 | 响应新增 research 状态字段，前端可据此标注 |
| P1-3 | invokeEndpoint 对全部模块开放、无白名单 | 限端点 `knowledgeAsk`，其他端点类型化拒收 |
| P1-4 | RESEARCH_HINTS 含单字「礼/官/典/制」，会误触发 | 改成「朝仪/礼制/官制/考据」等多字组合 |

**复验**：专项 10/10；关键集合 56/56；全量串行 1287/1284/0/3；验收 33/0/0；arch-stats/arch-map 一致；E2E 13/13；页面矩阵 38/38。
**范围外最小接入**：`src/host/hostTools.mjs` 的 `invokeEndpoint`（已有白名单）、`src/modules/deduce/index.mjs` 的一行注入，均为端点分派所需，未引入 knowledge-base 静态 import。
