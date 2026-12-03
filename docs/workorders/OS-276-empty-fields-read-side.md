# OS-276 · 数据本体：把设计好却空着的字段接上读侧

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第二波） |
| 依赖 | OS-263（已交付） |
| 允许改动范围 | `src/modules/fact/fact/{factPack.mjs,domain/schema.js,domain/vocabulary.js,domain/validity.js,domain/index.mjs}`、`src/modules/deduce/engine/{sceneContext.mjs,factGraph.mjs}`、`test/fixtures/**`；默认附带面见计划 §三 |
| 风险 | 中（fact 读侧） |
| 状态 | 待派 |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-276」、§一 决策 19 |

## 立项前的事实核对（监督线 2026-12-03，必须读——它推翻了原假设）

计划里写「这些字段从没被校验过，本单补齐校验」。**核对后不成立**：

| 字段 | 校验现状 | 读侧现状 | 数据现状 |
|---|---|---|---|
| `readerCognition` | **已有**：`schema.js:191-200`（`READER_COGNITION_SHAPE`／`READER_COGNITION_FLAG`），形状 `{ firstMention, supplementNeeded }` 布尔 | `factPack.mjs:151-157` 已投影成 `readerCognition` 列表 | 水浒 0 条 |
| `character.knowledge` | **已有**：`schema.js:263-280`（`KNOWLEDGE_SHAPE`／`KNOWLEDGE_FROM_ENTRY`／`KNOWLEDGE_KIND`／`atSpan`），形状 `{ fromEntry, kind, atSpan }` | **已在读**：`sceneContext.mjs:43-58` 的 `knownNamesOf` 用 `record.knowledge[].fromEntry` | 水浒 0 条 |
| `character.relations` | **已有**：`schema.js:119-130`（`RELATION_SHAPE`） | `factPack` **未透传** | 水浒 0/17 |
| `validity` | **已有**：`validity.js` 的 `knownAt`／`intersectValidity`；`schema.js` 有 `validateAtSpan` | `factPack` 已在用（区间相交查询） | 水浒 0 条 |
| `plot.span` / `rhythmSpec` | **已有**：`schema.js` 的 `RHYTHM_SPEC_*` 校验（`windowChars` 严格递增） | `rhythmSpec` 未被任何消费方读 | 水浒 0 条 |

**所以本单不做「补校验」（已存在），做两件真事**：
1. **接读侧**：`relations` 进 factPack（图谱/弧光要用）、`rhythmSpec` 导出给 273、`readerCognition` 进 `factGraph` 的账本节点。
2. **造数据**：给夹具写一份「全字段齐备」的样例（以 TEST-001 前提包的知情矩阵为底），让读侧有东西可读、让 267/277 有写入模板。

## 动工前必读

`AGENTS.md`（硬规则 1：`fact.data/v3` 只加可选键；旧条目缺键零影响）· [`COMMON-RULES.md`](COMMON-RULES.md) · [`DISPATCH-RULES.md`](DISPATCH-RULES.md) · 计划 §四「OS-276」· TEST-001 前提包（`docs/plan/quality-three-faces-blueprint.md` §7.1：四人一物的知情矩阵）。

## 任务

1. **`factPack` 透传 `relations` 与 `rhythmSpec`**：条件展开（有才带，无则键不出现，保证旧输出逐字节不变）。`relations` 放在 `characters[name]` 下；`rhythmSpec` 放在 plot 事件的条目级。
2. **`factGraph` 的账本节点读 `readerCognition`**：现有 `ledger-write`／`knowledge-delta` 记录的投影保留；新增从条目 `readerCognition.firstMention === true` 生成「读者知情」账本节点（`book: 'reader'`），`supplementNeeded` 标成未完成。**不许**把 `readerCognition` 当 POV 知情用（那是 `knowledge` 的事）。
3. **`sceneContext` 的 `known` 增强**：现有逻辑只读 `record.knowledge[].fromEntry`（「从哪条获得」），**没读 `atSpan`**——即知情成立的时间点没参与过滤，等于「一旦知道就永远知道」。补上：只收 `atSpan` 与当前时点相容的记录（用 `validity.js` 现有纯函数，不新造语义）。`extraKnown` 与别名归一保持原样。
4. **`rhythmSpec` 导出**：`factPack` 透传即可，`src/modules/fact/index.mjs` 或域桶不新增函数（273 从 pack 读）。
5. **夹具**：`test/fixtures/` 新增一份「全字段齐备」的事实书（4 人＋1 物、事件账本、知情矩阵三态、`relations`、`validity`、`span`、`rhythmSpec`），并断言它能过 `validateFactEntry`；另保留一份只有既有键的旧夹具做对照。
6. **金样评估记录**：新增读侧只在「存在该键」时生效；对没有这些键的条目，`factPack` 输出与 HEAD 逐字节一致（写一条测试）。

## 不做

不批量重抽样本（OS-277）；不改状态机；不新增字段名；不改 enrich 产物；不做前端；**不发明字段语义**（形状以现有 `schema.js` 为准）。

## 验收点

1. `factPack` 对无新键的旧条目输出与 HEAD 逐字节一致（测试断言）。
2. 带 `relations`／`rhythmSpec` 的条目经 `factPack` 能读到（条件展开，无键不出现）。
3. `factGraph` 为 `readerCognition.firstMention` 的条目生成「读者知情」账本节点，且**不混进 POV 知情**。
4. `sceneContext.known` 按 `atSpan` 过滤：同一角色在「知道之前」的时点不可见、之后可见（两个时点各断言一次）。
5. 全字段夹具过 `validateFactEntry`；旧夹具与水浒 39 条行为不变。
6. 测试经生产处理器（`sceneContext`／`factPack`／`factGraph` 都是模块内纯函数，但**至少一条**要经真实端点或能力句柄取到，不能只直调）。
7. 范围与硬门禁全绿。

## 纪律

以 [`COMMON-RULES.md`](COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](DISPATCH-RULES.md) 为准。本单补充：**「启用字段」不等于「随便填」**——夹具里每个字段的值都要能说清语义来源（知情矩阵、时间轴），不许为了过测试编数据。

## 施工回报

（编排器归档）

## 验收记录

（监督线填）
