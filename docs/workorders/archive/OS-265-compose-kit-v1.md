# OS-265 · 备课包 compose v1（大纲格＋世界书格＋前情格）

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第一波） |
| 依赖 | 无（建议在 OS-263／264 之后派，二者已交付） |
| 允许改动范围 | `src/modules/prose/**`（新能力 `prose.compose@1`）、`src/modules/prose/module.manifest.json`、`src/protocol/capabilityImplementations.mjs`、`src/modules/chapters/{handlers.mjs,index.mjs,module.manifest.json}`（端点与 handler 归属）、`src/api/contracts/chapters.mjs`、`src/host/mcp.mjs`（仅加 `openstory_compose`）、`src/protocol/mcpToolSemantics.mjs`、`skills/build-project/SKILL.md`、`docs/mcp/*.md`（novel.md／OVERVIEW.md）、`docs/DEMO.md`、`docs/FACT-FIRST.md`；默认附带面见计划 §三 |
| 风险 | 中 |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 5ca50ea，测试命中 7 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-265」、§一 决策 7／8／13、§五、§七 |

## 目标

给「写第 N 章之前该看什么」一个确定答案：**有界上下文**（大纲节＋世界书投影＋前情摘要），不是一个塞满整库的 prompt。写作域用它喂 Agent 写章与分析模块；推演域已有 `sceneContext` 五清单，本单不碰推演侧。

## 动工前必读

`AGENTS.md`（硬规则 1、3、6；边界四条：能力句柄／宿主组合面／钩子／端点分派）· [`COMMON-RULES.md`](../COMMON-RULES.md) · [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) · 计划 §四「OS-265」与细扣点 · OS-260 大纲插件工单（[`OS-260-outline-plugin.md`](OS-260-outline-plugin.md)：`正文/大纲/part-NN.md` 按章一节）· 世界书可见性口径 `notesVisibleAt()`（`src/modules/worldbook/`）· `src/modules/fact/fact/wikiDerive.mjs:177`（`chapterSummaries` 来源）。

## 任务

见计划文件 §四「OS-265」任务 1–6。落点与口径（监督线 2026-12-03 定）：

- **能力**：`src/modules/prose/` 新增 `compose.mjs`，纯组装（读盘经注入的读句柄，或由能力实现自己用 `node:fs` 读库内文件——prose 是内核件，允许读本模块能力范围内的库内文件；**不许**直引 `worldbook/`、`chapters/` 的实现）。导出 `compose({ root, chapter, view })`。
- **能力登记**：`capabilityImplementations.mjs` 加 `prose.compose`；`prose/module.manifest.json` 的 `capabilities[]` 加 `{ id: 'prose.compose', version: 1 }`；（不设 golden——本单不锁形状金样，等 270 定稿再考虑）。
- **大纲格**：`正文/大纲/part-NN.md` 的 `## 第N章` 节。分片规则：100 章一片，`NN = ceil(N/100)` 零填充两位（`part-01`）。取不到该章 → `outline: null` + `clipped` 记 `'outline'`。
- **世界书格**：投影 ≤8 条。取数顺序：先图谱邻域（与本章大纲里出现的条目名相邻的），再按 tag 关联补足。`view='writer'`（默认）经 `notesVisibleAt()` 过滤到第 N 章；`view='author'` 不过滤。**不许**把世界书目录全量塞进来。
- **前情格**：`*.wiki.json` 的 `chapterSummaries` 按章拼到 N−1，≤2000 字。缺 enrich 产物时用 fact 剧情事件标题兜底，返回 `recap.degraded: 'no-enrich'`。
- **预算与裁剪**：三格各有**独立预算**（大纲全量／世界书 ≤8 条／前情 ≤2000 字），没有共享总预算；`clipped[]` 只是记账，**不表示谁先被裁**。（原工单写的「裁剪顺序」在实现里没有对应语义，已按实现改正。）
- **端点**：chapters 域新增 `composeGet`（`GET /api/compose`，query：`root`、`chapter`、`view?`）。挂在 chapters 模块（它已是正文工作台，占端点合理）；handler 经能力句柄取 `prose.compose`，**不直引 prose 内部**。
- **MCP `openstory_compose`**：HTTP 薄适配，工具数 69 → 70。
- **不落盘**：备课包是纯投影，可重算；不写 drafts、不写缓存文件。

## 不做

不做知识格（OS-270）；不落盘；不改 agent 写章 prompt（消费方归 269／270）；不动推演 `sceneContext`；不引 `worldbook/`／`chapters/` 的内部实现。

## 验收点

1. 水浒第 5 章（或任一有 `part-01.md` 的章）`view=writer` 出三格，每格在预算内；`clipped[]` 与实际相符。
2. 同章 `view=author` 的世界书格条目数 ≥ `view=writer`（或至少不同），证明可见性过滤生效。
3. 没有 enrich 产物的库：`recap.degraded === 'no-enrich'`，用事件标题兜底，不抛错。
4. 第 N 章没有大纲节：`outline: null`，其余两格照常。
5. **测试经过生产处理器**：临时 daemon（`port: 0`）走 `GET /api/compose`；断言三格形状、预算、裁剪、`degraded`。
6. 能力经 `context.resolve('prose.compose')` 取到；独立进程 activate 与能力图门禁照过。
7. MCP：`tools/list` 70 个工具；语义表与 `build-project` 工具声明同步；文档同步。
8. 范围与硬门禁：全量单测、验收、架构、数字锚全绿。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充：**这是「备课」不是「倒库」**——每格预算写死，超限裁剪不报错，但必须在 `clipped[]` 里如实记账。

## 施工回报

**第一轮独立复核（2026-12-03）总判「需返工」**，两个 P0 可用真实请求复现：

| 项 | 问题 | 处置 |
|---|---|---|
| P0 | `author` 视角反而少于 `writer`（实测 1 vs 8）：writer 会 recent 补足到 8，author 的种子一旦只命中未来条目就只剩 1 条 | 候选并集统一排序，或在 writer 结果集上补未来条目；不变量改为 author ⊇ writer |
| P0 | 前情混书：`store.list({ layer: 'plot' })` 不带 bookId，多书库会把别的书事件拼进来；`degraded` 按「任意书有 wiki」判定 | compose 加可选 `bookId`，全部按书过滤；`degraded` 按目标书判定，新增 `no-summary` |
| P1 | 世界书投影缺行内标签、代码块内链接被当真链接、tag 边不参与 | 导出 referenceStore 的纯函数复用，或补齐三处语义并加反例 |
| P1 | fact 兜底不过滤状态、带入 N 之后内容 | 只取 `adopted`；按章裁剪；用事件标题 |
| P2 | 速查表仍写 60 工具；裁剪顺序口径不实；路径安全注释过强 | 同步、如实说明、改措辞 |

## 验收记录

监督线 2026-12-03，对八条验收点逐条给结论：

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 水浒第 5 章 `view=writer` 三格在预算内；`clipped[]` 与实际相符 | **通过** | `test/os265Compose.test.mjs` 端到端；三格独立预算 |
| 2 | `view=author` 世界书条目 ≥ `view=writer` | **通过** | 两轮返工后不变量改为 **author ⊇ writer（按 path）**；原反例 writer 8/author 1 → 修复后 writer 4 / author 8；500 组随机夹具属性测试 0 失败 |
| 3 | 无 enrich 产物时 `degraded='no-enrich'` 并用事件兜底 | **通过** | 端到端用例；另新增 `no-summary`（有 wiki 但 N 前无摘要） |
| 4 | 第 N 章无大纲节时 `outline:null`，其余两格照常 | **通过** | 端到端用例 |
| 5 | 测试经过生产处理器 | **通过** | 20 例中 8 例走真实 `GET /api/compose`（临时 daemon＋临时 `LOCALAPPDATA`） |
| 6 | 能力经 `context.resolve('prose.compose')` 取到 | **通过** | `chapters/index.mjs:11`；能力图与独立激活门禁照过 |
| 7 | MCP 70 工具；语义表与技能声明同步；文档同步 | **通过** | 70 工具；`mcpToolSemantics`、`build-project`、`docs/mcp/*`、速查表已同步 |
| 8 | 范围与硬门禁 | **通过** | 单测 1173 例 1170 过／3 跳过／0 挂；验收 33／0／0；数字锚／架构／架构图／CI 结构一致；隔离 E2E 全绿 |

**监督线补修的四处（复核第二轮点名，均配反例测试）**

| 项 | 问题 | 修法 |
|---|---|---|
| P1 | `listBookIds` 把旧库旁路档（`拆解汇总.json`／`拆解索引.json`）、同名目录、点开头隐藏档当成书 → 只有一本真书的老库直接报「多书」 | 改 `readdir({withFileTypes})` 只收真实文件；排除旁路档与点开头档；规则与 `fact/books.mjs` 的 `isFactBookFileName` 等价（跨模块不可 import，靠反例测试钉死） |
| P1 | 多章条目（`provenance.chapters:[2,4]`）按最小章归位后把第 4 章事件拼进「第 3 章之前」的前情（剧透） | 事件带章号按 `< N` 裁；不带章号且条目跨章时丢弃（宁少不剧透） |
| P2 | `author` 的 `candidates` 报 author 池、`count` 却含 writer 结果 → 出现 `count 8 / candidates 1` 自相矛盾 | `candidates` 改报 writer ∪ author 的并集 |
| P3 | 文档缺口：速查表声称 70 行实际 61 行、MCP 描述未提 `no-summary` 与 `bookId`、工单仍写「裁剪顺序」 | 速查表改口径为「常用子集，完整以 tools/list 为准」；MCP 描述补齐；工单改为「三格独立预算」 |

**限制（如实记录）**

1. **世界书语义是等价副本**：worldbook 无能力句柄且 S2.1 禁跨模块 import，compose 内做了等价实现（`maskCode`／行内标签／双链），靠「逐字对照反例测试」防漂移，不是编译期共享。彻底解决需把纯函数下沉 `src/protocol/` 并让两边共用——另开单。
2. **路径式双链比世界书图谱更宽**：`[[世界书/人物/乙.md]]` 在 compose 能解析、`referenceStore` 图谱不建边。不会漏条目，但「与图谱同口径」的说法不成立。
3. **大纲节右边界沿用 OS-260**：`## 第1章外传` 会被当成第 1 章（既有缺陷，与 `outlineController.mjs` 同款）。
4. **每次全量扫描**：compose 无缓存，269／270 的高频调用会放大成本，挂账。
5. **路径安全不解析符号链接/junction**：与既有读侧共同缺口。
6. `recap.degraded` 新增 `no-summary` 是契约面可见变化；消费方（269／270）须按「非空字符串」判，不能只匹配 `no-enrich`。
