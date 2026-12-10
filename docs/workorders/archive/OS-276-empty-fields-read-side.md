# OS-276 · 数据本体：把设计好却空着的字段接上读侧

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第二波） |
| 依赖 | OS-263（已交付） |
| 允许改动范围 | `src/modules/fact/fact/{factPack.mjs,domain/schema.js,domain/vocabulary.js,domain/validity.js,domain/index.mjs}`、`src/modules/deduce/engine/{sceneContext.mjs,factGraph.mjs}`、`test/fixtures/**`；默认附带面见计划 §三 |
| 风险 | 中（fact 读侧） |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 8d6a02a，测试命中 1 处） |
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

`AGENTS.md`（硬规则 1：`fact.data/v3` 只加可选键；旧条目缺键零影响）· [`COMMON-RULES.md`](../COMMON-RULES.md) · [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) · 计划 §四「OS-276」· TEST-001 前提包（`docs/plan/quality-three-faces-blueprint.md` §7.1：四人一物的知情矩阵）。

## 任务

1. **`factPack` 透传 `relations` 与 `rhythmSpec`**：条件展开（有才带，无则键不出现，保证旧输出逐字节不变）。`relations` 放在 `characters[name]` 下；`rhythmSpec` 放在 plot 事件的条目级。
2. **`factGraph` 的账本节点读 `readerCognition`**：现有 `ledger-write`／`knowledge-delta` 记录的投影保留；新增从条目 `readerCognition.firstMention === true` 生成「读者知情」账本节点（`book: 'reader'`），`supplementNeeded` 标成未完成。**不许**把 `readerCognition` 当 POV 知情用（那是 `knowledge` 的事）。
3. **`sceneContext` 的知情保真度修正**（**前提已在复核中修正，见下**）。原工单写「现有逻辑没读 `atSpan`」——**不准确**：`factPack` 早就按 `span` 过滤了 `knowledge`（`factPack.mjs:155-161`），所以 `buildSceneContext` 走 pack 时 `atSpan` 已经在生效。真正的缺陷是另一处：`knowledgeFidelity` 原本按「过滤后的投影条数」判定，于是「账本有记录、但此刻一条都还没获得」会被判成「没有账本」→ 降级成世界级全知 → **正好把 atSpan 的过滤抵消掉**。修法：按原始条目的 `knowledge` 条数判定，且原始条目筛选必须与 `factPack` 同源（`layer==='character' || castRole!==undefined`，同名取后写那条）。

   **诚实标注**：`atSpan` 过滤在生产链路上目前是**休眠的**——`/api/deduce/present` 的契约没有 `span` 字段，`turn.mjs:25` 读的 `state.atSpan` 全仓无人写入。本单做到的只是「读侧就绪 + 单测直达时正确」，调用方传 span 才能在生产上生效。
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

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充：**「启用字段」不等于「随便填」**——夹具里每个字段的值都要能说清语义来源（知情矩阵、时间轴），不许为了过测试编数据。

## 施工回报

**2026-12-03 子 agent 施工（约 3 小时），交付物**

- `src/modules/fact/fact/factPack.mjs`：新增 `projectRelations`／`projectRhythmSpec`，在 `characters[name].relations`（`:163`）与 plot 事件级 `rhythmSpec`（`:138`）**条件展开**——源条目无该键时输出里键不出现。
- `src/modules/deduce/engine/sceneContext.mjs`：新增 `knowledgeKnownAt`（只读 `validityBounds`／`normalizeSpan` 既有纯函数）；`knownNamesOf` 增 `atSpan` 形参；**知情保真度改按原始条目判定**（`:113-122`）。
- `src/modules/deduce/engine/factGraph.mjs`：新增 3b 段，`readerCognition.firstMention` → `book:'reader'`、`pov:null` 的账本节点（`:296-319`）。
- 夹具三份：`os276-full-fields.json`（18 条全字段，TEST-001 知情矩阵为底）、`os276-legacy-entries.json`（5 条对照）、`os276-legacy-factpack-golden.json`（**开工前 HEAD 的真实输出快照**，6×2 组查询）。
- `test/os276EmptyFields.test.mjs`：11 例。

**独立复核（2026-12-03，只读子 agent）总判「需返工」**，1 个 P1＋3 个 P2/P3。复核的真伪验证做得扎实：用 `git archive HEAD` 解到临时目录跑对拍，确认金样真的是 HEAD 输出（6/6 × 2 套全匹配）。

| 项 | 问题 | 处置 |
|---|---|---|
| **P1** | `sceneContext.mjs:118-121` 的「原始条目」查询用 `list.find` **不限层、不复制 factPack 的同名覆盖顺序**。「皇后」既是 identity/roles 条目又是角色条目时，取到第一条（无 knowledge）→ `ledgerRecords=0` → 误降级 `world` 全知 → **正好抵消 atSpan 过滤** | 改为与 factPack 同源：只认 `layer==='character' \|\| castRole!==undefined`，同名取**后写**那条（`.at(-1)`）；补 2 条同名回归测试（世界观同名 / 同层两条 character） |
| P2 | 工单写「现有逻辑没读 atSpan」**不准确**：`factPack` 早就按 span 过滤了 knowledge，HEAD 也如此。真正的缺陷是保真度误判 | 工单任务 3 已改写并标注「atSpan 过滤在生产链路上是休眠的——present 契约无 span 字段，`state.atSpan` 全仓无人写入」 |
| P3 | `reader-<entryId>` 前缀事实上成了数据约定（夹具 `reveals` 直接引用），未写文档 | 挂账，随 OS-267/272 写入方一并登记 |
| P3 | 测试 ⑤（两时点断言）在 HEAD 上也通过，不构成区分性证据；⑦ 的端到端用例注释称「核对 atSpan 两端」实际只断言 session 存在 | 已在工单如实标注，不冒充覆盖 |

## 验收记录

监督线 2026-12-03，对七条验收点逐条给结论：

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | `factPack` 对无新键旧条目输出与 HEAD 逐字节一致 | **通过** | 金样 6×2 组 `JSON.stringify` 全串比对；复核独立复算 HEAD 侧 6/6×2 匹配；全字段夹具剥掉新键后 9 组查询 0 差异；水浒 39 条 8 组 0 差异 |
| 2 | 带 `relations`／`rhythmSpec` 的条目能读到，无键不出现 | **通过** | 输出里带 `relations` 的 4 个角色源条目全部有该键（4/4）；带 `rhythmSpec` 的 7 个事件同样（7/7）；浅拷贝不共享源对象 |
| 3 | `factGraph` 为 `readerCognition.firstMention` 生成读者账本节点，不混进 POV | **通过** | 14 条 firstMention → 14 个节点，`book` 全 `'reader'`、`pov` 全 `null`；既有非 reader 节点 11/11 与 HEAD 逐条相同；水浒逐字节相同 |
| 4 | `sceneContext.known` 按 `atSpan` 过滤（两个时点各断言） | **通过（单测面）＋ 休眠（生产面）** | 两时点断言通过；但 `present` 契约无 span 字段、`state.atSpan` 无人写入，生产链路暂不生效——已在工单如实标注 |
| 5 | 全字段夹具过校验；旧夹具与水浒 39 条行为不变 | **通过** | 18 条全过 `validateFactEntry`、id 全等于 `stableEntryId`；水浒 39 条运行期复算全过 |
| 6 | 至少一条经生产处理器/能力句柄 | **通过** | `resolveFactCapability`／`resolveDeduceCapability` 句柄取数；另有一条真端点 `/api/deduce/present` 端到端（mkdtemp 隔离） |
| 7 | 范围与硬门禁 | **通过** | 改动全在允许清单内（`fact/domain/{schema,vocabulary,validity,index}` 零改动）；单测 1186 例 1183 过／3 跳过／0 挂；验收 33／0／0；数字锚／架构／架构图／CI 结构一致；隔离 E2E 全绿 |

**限制（如实记录）**

1. **`atSpan` 过滤在生产链路休眠**：读侧已就绪、单测直达正确，但调用方（`/api/deduce/present`）不传 span，`state.atSpan` 全仓无人写入。要真正生效需另开单给 present 契约加 `span` 并在 `turn.mjs` 落 `state.atSpan`。
2. **`reader-<entryId>` 前缀是事实上的数据约定**（夹具 `reveals` 已直接引用），未登记文档。OS-267/272 的写入方需要知道它，否则会生成悬空引用。
3. **`character` 层的 `readerCognition` 校验缺失**：`schema.js` 的 `validateReaderCognition` 只对 worldview/plot 调用，但 `factGraph` 对所有层都读——属既有缺口，本单「不补校验」范围正确，留待后续。
4. **`relations.type` 未对齐世界书关系桶**：夹具用的 `item` 来自 `TYPE_TO_CAT`（条目类型），不是 `LEGACY_RELATION_BUCKETS`（character/location/event）。字段名没新造，但「谓词对齐」只部分成立。
