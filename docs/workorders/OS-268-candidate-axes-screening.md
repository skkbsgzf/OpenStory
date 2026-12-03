# OS-268 · 候选五轴、提议器 v2、筛除留痕、采纳回写带边／生成草稿

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W3；**272／273／274 的唯一数据源，必须在本波交付**） |
| 依赖 | OS-263（已交付）、OS-276（已交付）；**不依赖 267／277** |
| 允许改动范围 | `src/modules/deduce/**`（engine＋deduceEngine＋deduceCapability＋module.manifest.json）、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`public/views/deduceViews.mjs`、`test/fixtures/**`；默认附带面见计划 §三 |
| 风险 | 高（推演核心） |
| 状态 | 待派 |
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

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充：**筛除留痕是幽灵边的唯一生产者**——`factGraph.mjs` 的 ghost 分支已经在等这个数据，字段名以它为准，不要发明第二套。

## 施工回报

（编排器归档）

## 验收记录

（监督线填）
