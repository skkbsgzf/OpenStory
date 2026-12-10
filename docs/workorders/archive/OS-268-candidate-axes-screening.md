# OS-268 · 候选五轴、提议器 v2、筛除留痕、采纳回写带边／生成草稿

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W3；**272／273／274 的唯一数据源，必须在本波交付**） |
| 依赖 | OS-263（已交付）、OS-276（已交付）；**不依赖 267／277** |
| 允许改动范围 | `src/modules/deduce/**`（engine＋deduceEngine＋deduceCapability＋module.manifest.json）、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`public/views/deduceViews.mjs`、`test/fixtures/**`；默认附带面见计划 §三 |
| 风险 | 高（推演核心） |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 8b376d5，测试命中 4 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-268」、§一 决策 2／18、§五 |

## 立项前的事实核对（监督线 2026-12-03）

- **筛除留痕确实不存在**：`candidates.mjs:73-79` 的 `screen()` 是纯过滤（`refs` ⊆ 已知世界），筛掉即丢；`state.log` 只记 `settle`／`hypothesis`／`fronts-*`，`director-veto` 只记 `candidateId`。**幽灵边的生产数据源归本单。**
- `candidates.mjs` 现有三层：必然▮（`necessityCandidates`，读 worldview 的 rules/events 槽位）、命运⚙（`fateCandidates`，2d6 trace）、戏剧✦（`dramaCandidates`，LLM 经 `DEDUCE_DRAMA_SYSTEM_PROMPT`）。
- 事件级 `causes`／`function` 的校验与 `factPack` 透传已由 OS-263 交付（`schema.js:326-333,371-387`）。
- `plotFallbackRows`／`wikiDerive` 用的「剧情事件」是 plot 条目的 `events[]`——本单采纳落账沿用同一形状。

## 任务

见计划文件 §四「OS-268」任务 1–8。落点与口径（监督线 2026-12-03 定）：

1. **候选五轴**：`{ function, clockEffects[], ledgerWrites[], characterDelta, cost }`。`function` 单选枚举：推进／转折／揭示／压制／缓冲／铺垫／人物（`DRAMATIC_FUNCTIONS` 已在 OS-263 落进词表，直接用）。
2. **提议器 v2**：`DEDUCE_DRAMA_SYSTEM_PROMPT` 加功能配方段（本拍请求的功能分布，配方本单只是占位字段，273 才自动计算）＋ proposals schema 扩 `function/cost/reveals`。拒收规则：`function` 不在枚举、`reveals` 指向不存在的 hypothesis、`refs` 含未知实体——拒收该条并留痕。
3. **筛除留痕（幽灵边数据源）**：确定性筛并落 `state.log`，档位 `world`（refs 含未知实体）／`pov`（refs 含 POV 不知情实体，查 `sceneContext.known`）／`author`（作者否决）。每拍上限 8 条，只留候选文本与理由。**log 记录的 kind 必须是 `screen-rejected`**——`factGraph.mjs` 的幽灵边投影只认这个 kind（读 `factGraph.mjs` 的 ghost 分支确认字段名后再写，别造第二套）。
4. **采纳回写带边**：▮ 采纳写 fact 事件带 `causes`（沿用 OS-263 的 `settle.mjs` 路径）；「揭示」类采纳调 `resolveHypothesisEntry`（OS-263 已接）。
5. **✦ 草稿**：`deduceNarrative`（成书叙述体）→ 待确认卡 → 快照闸。**双叙述纪律**：草稿提示词与 `DEDUCE_DRAMA_SYSTEM_PROMPT` 绝不共用，测试断言互不共用。
6. **面板**：候选卡显示功能徽标与代价（`public/views/deduceViews.mjs`）。
7. **采纳落账把 `function`／`cost` 写到 fact 事件上**（273／274 的输入）。
8. **账本性质测试**：多随机种子各跑一局，断言不变量（▮ 可回溯到根、时钟只进不退满格必触发、铺垫必挂 hypothesis、揭示必挂靠、无悬空引用、留痕 ≤8／拍）；TEST-001 五拍确定性重放（录好的骰点＋假 `llmPort`），断言与蓝图 §8.3 的拍序、时钟终态、新 fact 条数一致。

## 不做

不做配方自动计算（273）；不做反事实浏览 UI（272，本单只产数据）；不做读者知情视图。

## 验收点

1. 推演一局每拍候选带功能／代价；功能不在枚举的候选被拒收且留痕。
2. 被筛候选在 `state.log` 带 `screen-rejected` 档位（`world`／`pov`／`author`）与理由，≤8 条／拍；`buildFactGraph` 能把 `screen-rejected` 投影成 ghost 边。
3. 采纳 ▮ 后 `buildFactGraph` 自动长出本局子图（事件节点带 `function`／`causes`）。
4. ✦ 生成草稿走待确认→快照闸；草稿文本与提议文本不同源（双叙述纪律断言）。
5. **性质测试**：≥5 个随机种子各一局，全部不变量通过；TEST-001 重放与蓝图 §8.3 一致。
6. 测试经生产处理器（真实 daemon 走推演端点，不是直调 engine 函数）。
7. 范围与硬门禁全绿。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充：**筛除留痕是幽灵边的唯一生产者**——`factGraph.mjs` 的 ghost 分支已经在等这个数据，字段名以它为准，不要发明第二套。

## 施工回报

（编排器归档）

交付：候选五轴（withAxes/dramaticFunctions/recipeText）、提议器 v2 schema＋拒收三规则、dice.script 录点、筛除留痕三档（`pushScreenRejected` 唯一落档口，≤8/拍）、采纳回写带边（function/cost/causes/isRoot＋揭示调 `resolveHypothesisEntry`）、✦ 草稿链路（`deduceDraft` 端点→快照闸）、面板徽标/代价/被筛折叠、10 例测试＋五拍重放夹具。

## 验收记录

监督线 2026-12-04，两轮独立复核＋返工后提交。

**第一轮复核（独立子 agent）：判定「需返工」**，两条 P1 均以探针复现：

| # | 缺陷 | 根因 | 修法 |
|---|---|---|---|
| P1-1 | 名字挂靠落账不归一 id：模型按名字回 `reveals` 时原始名字写进 fact 条目 → factGraph 投影悬空、`validateFactGraph` 红（REVEAL_WITHOUT_HYPOTHESIS），274 的「收了没种」将误报 | `settle.mjs:131` 用 `targets.targetIds` 而非 `targets.matched` 的 id | 落账统一 `matched.map(item => item.id)`＋同拍种下的 hypothesis id；补「名字挂靠→落账为 id→校验绿」端到端断言 |
| P1-2 | 空文本 proposal 让整层候选归零：循环体内 `return` 掉已收候选与拒收留痕（正是缺陷①要消灭的形态且为本单新引入回归） | `candidates.mjs:227` `if (!text.trim()) return` | 改 `rejected.push({tier:'world',...}); continue`；补含空文本提案的断言 |

P2 一并处理：proposed 透传补端到端断言（戏剧候选采纳后 `provenance.decidedBy==='author'`）；性质测至少一个种子配桩上游真跑揭示/铺垫采纳（不变量不再空真）；`SCREEN_REJECT_LIMIT_PER_ROUND` 单源化（sessionState 定义、candidates 导入）。

**监督线裁定**：① 范围越界两处追认——`public/index.html`（deduceViews 新类唯一令牌样式落点）与 `tools/acceptance/moduleCoverage.mjs`（新宿主端点不登记即红，门禁机械必需）；② `deduceViews.mjs` 内联 onclick 接受不修（app.js 只减不增约束下的权宜，行为经端点测试覆盖）。

**复验（监督线）**：五项返工全部落盘且各有专项断言；`node --test test/os268CandidateAxesScreening.test.mjs` **13/13 绿**（10 原有＋3 新增）。

**硬门禁**：单测 **1239 例／1236 过／3 跳过／0 挂**；验收 **33／0／0**；数字锚（145 端点／1239 例／app.js 9,118）一致；arch-stats／arch-map／CI 结构一致；隔离 E2E 全绿。

**页面矩阵（如实记录限制）**：全量矩阵存在与代码无关的顺序/环境敏感不稳——HEAD 基线（stash 工作树）全量 **34/4**，工作树全量 35/3→清掉一个残留测试进程后 **36/2**；挂项集合随环境漂移（治理台计数/知识库等待超时类）。三个同类页**单页跑全绿**（HEAD 与工作树），挂项在 HEAD 同样存在（非本单引入），本单相对 HEAD 净改善（4 挂→2 挂）。遗留根因初判：页面矩阵前序页写临时库 ui-state 后 `after restoreUi` 未完全恢复＋本机残留进程干扰；归入测试基础设施待办，不在本单修。
