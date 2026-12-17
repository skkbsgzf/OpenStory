# OS-318 · 创作流水线的知识库桥：主编备资料，写手只读

**状态：已验收**（验收面：agentic；2026-12-18 主 agent 复核通过；记录见 §⑦）
来源：作者 2026-12-17 讨论定稿——
> 「了解一下 agent 创作人格这个新的模块，它的好处很明显，而且可以很好解决之前我们设计的知识库接入不丝滑的问题，你看下怎么让这两个模块完美配合」
> 「主编把知识准备好发给写手，不必写手去查资料，写手无需查资料」

## ① 问题

知识库在「聊天 Agent」里有位置（`systemPromptFor` 按体裁注入 1800 字参考），在「创作 workflow」里**没有位置**：
主编 system 是自己拼的，不走 `systemPromptFor`；`editorTools()`／`writerTools()` 里没有知识库工具；
而技能路由到主编的 `knowledge-pack-router` 写的却是 MCP 工具名（`openstory_knowledge_*`）——主编读了说明书手里没工具。
同时 S4.8 的 note 要写具体朝代称谓、职场法律、医疗硬常识，却无书可查；写手更不该自己去查。

## ② 落点（定稿口径）

**资料是主编的事，写手不查。**

| 层 | 改什么 |
|---|---|
| 纯函数 `src/host/workflowKnowledge.mjs`（新） | 两段式召回纯函数：`knowledgeTerms`／`rankKnowledgeItems`（标签×3＋篇名二元组×2＋摘要×1，确定性，同分按 libraryId:documentRef 升序，limit 缺省 4）／`knowledgeSummaryOf`（只给摘要，无正文）／`sliceKnowledgeText`（offset+maxChars 分段，回 total/offset/hasMore/nextOffset）／`normalizeKnowledgeNotes`（缺 libraryId 或 documentRef 的丢弃：没出处的「知识」不入单）／`mergeKnowledgeNotes`（同库同篇去重、points 合并、上限 12）／`pickGenreLibraries`（按 genre/tropes 匹配已装库，轻量版；G1 本作引用仍待立单） |
| `src/host/workflowRunner.mjs` | ① 新增 `knowledge` 注入参数（宿主适配 `{libraries,documents,read}`）；启动时 `libraries()` 判有无已启用库，没有 → 不列工具、记一条 info、照常跑；② `knowledgeToolsFor()` **只给主编**两把：`recall_knowledge`（query/libraryId/limit → 摘要 hits＋空命中提示）、`read_knowledge`（libraryId/documentRef/offset/maxChars → 元信息在前、正文在后，hasMore/nextOffset 不被 L2 截断切掉）；③ `editor.toolManifest` 含两把（仅在 `knowledgeReady` 时）；④ 主编单 `knowledge` 四发合并：`mergeKnowledgeNotes` 写进 `rhythm.knowledge`；⑤ 写手工具清单**不加**任何知识库工具；⑥ 写手工作方式第 1 条与 `read_editor_order` 描述：资料以主编单 `knowledge` 为准、没备到的不自己查；⑦ 透明包传 `knowledge:{available,calls,notes}`，`record.transparency.knowledge` 落库 |
| `src/host/workflowAgents.mjs` | `buildTransparencyMarkdown` 新增「### 她翻过什么书（知识库：主编查好书交给写手）」：查的过程（翻书架/读篇目）＋写进主编单的出处与要点；排在「全篇定调」之前（紧接着「她怎么想的」） |
| `src/api/handlers/workflow.mjs` | `workflowStart` 的 job run 里构造 `knowledgeAdapter`：`libraries`/`documents` → `HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', root, …)`，`read` → `invokeEndpoint('knowledgeDocumentGet', …)`；经现有端点分派，不静态 import knowledge-base 内部 |
| `src/host/hostTools.mjs` | `invokeEndpoint` 白名单扩 `knowledgeDocumentsGet`／`knowledgeDocumentGet`（只读；装库/索引/问答不在此列） |
| `src/modules/craft/defaultWorkflow.mjs` | S4.8 prompt 增「查资料（OS-318）：资料是主编的事，写手不查」＋ `knowledge` 字段说明与 JSON schema；S5 prompt 增「资料主编已备好（主编单 knowledge 里是要照着用的硬常识与要点）——你不必也无需自己查资料，没备到的按拍表与常识写、拿不准写得含糊些不编」 |
| `personas/xiaoman/persona.json` | 习惯卡新增第 11 条（组：想起事情的方式）：`查资料翻到两三条就停；查不到就写不确定，别编。`（from `m_craft_4`）——「人怎么用书」归人格，不是硬阈值 |
| 测试 | 新建 `test/workflowKnowledge.test.mjs`（6 例：纯函数；runWorkflow 主编有/写手无＋knowledge 合并＋透明包；没装库降级；生产调用点 `invokeEndpoint` 分派；默认定义提示词）；`test/personaRuntime.test.mjs` 习惯计数 10→11 |

## ③ 验收点

1. **主编有书架工具、写手没有**：`runWorkflow` 带知识库适配时，S4.8 的 `tools` 含 `recall_knowledge`／`read_knowledge`；S5 的 `tools` 不含任何知识库工具；`record.process.agents.editor.toolManifest` 含两把，`writer.toolManifest` 不含。判据：`test/workflowKnowledge.test.mjs` 第 3 例。
2. **两段式召回**：`recall_knowledge` 命中只含摘要字段（`libraryId/name/documentRef/title/tags/excerpt`，无 `text`）；`read_knowledge` 才给正文并带 `hasMore`／`nextOffset`，长文第一次读不完可续读（`sliceKnowledgeText` 分段回拼等于原文）。判据：同文件第 1、2、3 例。
3. **知识要点进主编单、写手只读**：四发 `knowledge` 合并去重（同库同篇 points 合并、上限 12），缺 `libraryId/documentRef` 的条目丢弃；写手从 `read_editor_order` 读到 `knowledge`（含 documentRef 与要点）；S5 提示词写明写手不自己查。判据：同文件第 2、3、6 例。
4. **透明包**：md 有「她翻过什么书（知识库：主编查好书交给写手）」节，含「翻书架("…") → 库:篇」「读《…》」过程与出处要点，排在「全篇定调」之前；`record.transparency.knowledge` 有 `available/calls/notes`。判据：第 3 例。
5. **没装库不假查**：`libraries: []` 时不列知识库工具、不写「她翻过什么书」、`transparency.knowledge.available===false`、流水线照常 done。判据：第 4 例。
6. **生产调用点**：临时 daemon 下 `HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', …)` 拿到已登记库的目录（含 `libraryId/documentRef`），`knowledgeDocumentGet` 读到原文；白名单外端点仍 `INVALID_ENTRY`。判据：第 5 例。
7. **门禁**：`npm test` 1670 例 / 1667 过 / 0 挂 / 3 跳过；`node tools/acceptance/acceptance.mjs` 35/0/0；`node tools/number-anchors.mjs --check` ✓；`node tools/arch-stats.mjs --check` ✓；`npm run arch:map:check` ✓；`npm run branch:check` ✓。

## ④ 不做（本单）

- **不给写手知识库工具**（作者口径）；不给 `ask_knowledge`（会多一次模型调用、另造一套答案——主编自己检索＋读原文＋写要点）。
- **不做装库/索引**（写操作，仍归作者/显式确认）；不做 G1「本作引用」配置（轻量版按 genre/tropes 匹配已装库；G1 仍待立单）。
- 不给知识库设硬闸/阈值：没查到就是没查到，主编自己写不确定。

## ⑤ 验证记录

- `node --test test/workflowKnowledge.test.mjs`：6/6
- `node --test test/personaRuntime.test.mjs test/workflowSpec.test.mjs test/workflowRunner.test.mjs test/skills.test.mjs`：97/97
- `npm test`：1670 例 / 1667 过 / 0 挂 / 3 跳过
- `node tools/acceptance/acceptance.mjs`：35 过 / 0 挂 / 0 警
- `node tools/number-anchors.mjs --check`：一致（1670 例／门禁 35／端点 167／app.js 9,240）
- `node tools/arch-stats.mjs --check` ✓ / `npm run arch:map:check` ✓ / `npm run branch:check` ✓

## ⑥ 遗留（如实记）

- 真跑未做：`workflowKnowledge.test.mjs` 用桩 `agentComplete` 与假知识库适配验证；真模型下主编是否真的去翻书、要点写得是否具体，待真跑读稿（与 V12 人格真跑一并看）。
- `knowledge-pack-router` 技能仍写 MCP 工具名（`openstory_knowledge_*`）：它是聊天 Agent 通用技能，本单未改措辞；workflow 主编靠工具描述与 S4.8 prompt 里的口径（`recall_knowledge`／`read_knowledge`），技能正文里的 MCP 名会指到主编手里没有的工具——留待下一轮统一（要么按「两套工具面」分节写，要么路由时不给主编挂）。
- 知识库「按题材挑库」的 `pickGenreLibraries` 纯函数已写、单测覆盖，但本单未在主编工具里自动收窄库（`recall_knowledge` 缺省翻全部已启用库）——等 G1 本作引用一起接线。

---

## ⑦ 验收记录 · OS-318（主 agent，2026-12-18）

**结论：通过。** 施工/交付＝OS-318 实现已随本批提交（`8d4d0dc`）；主 agent 逐条复核验收点 1–7。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. 主编有书架工具、写手没有 | 通过 | `test/workflowKnowledge.test.mjs` 6/6：`seen.editorTools` 含 `recall_knowledge`/`read_knowledge`，`seen.writerTools` 两者皆无；`record.process.agents.editor.toolManifest` 含两把；生产调用 `workflowRunner.mjs:565`（`EDITOR_KNOWLEDGE_TOOL_NAMES`）、`:587`（`knowledgeToolsFor`）、`:737`（`knowledgeReady` 时进主编清单）、`:1005`（`...knowledgeToolsFor()`）；写手工具面 `WRITER_TOOL_NAMES` 未加知识库工具 |
| 2. 两段式召回 | 通过 | 同文件第 1、2、3 例：`recall_knowledge` 命中无 `text` 有 `excerpt`；`read_knowledge` 返回原文并带 `hasMore`/`nextOffset`，`sliceKnowledgeText` 分段回拼等于原文（`workflowKnowledge.mjs:115`，`:11` 限幅）。生产工具定义 `workflowRunner.mjs:592` / `:627` |
| 3. 知识要点进主编单、写手只读 | 通过 | `mergeKnowledgeNotes`（`workflowKnowledge.mjs:153`）四发合并去重、points 合并、上限 12；`workflowRunner.mjs:1825/1863/1884` 收集合并进 `rhythm.knowledge`；写手 `read_editor_order` 拿到 knowledge（测试断言 `changshi.md` 与要点文本）；S5 prompt 明写「你不必也无需自己查资料」（`defaultWorkflow.mjs:215`） |
| 4. 透明包 | 通过 | `workflowAgents.mjs:470-472` 新增「### 她翻过什么书（知识库：主编查好书交给写手）」，排在「### 全篇定调」之前；`record.transparency.knowledge = {available, calls, notes}`（`workflowRunner.mjs:2398-2401`，`knowledgeSummary` 在 `:2362`） |
| 5. 没装库不假查 | 通过 | `workflowKnowledge.test.mjs` 第 4 例：`libraries: []` 时 `knowledgeReady=false`（`workflowRunner.mjs:574-575`），不列知识库工具、不写「她翻过什么书」、`transparency.knowledge.available===false`、流水线照常 done；`knowledgeToolsFor` 返回 `[]`（`:588`） |
| 6. 生产调用点 | 通过 | 第 5 例（临时 daemon）：`HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', …)` 拿到已登记库目录（含 `libraryId`/`documentRef`），`knowledgeDocumentGet` 读到原文；白名单外端点回 `INVALID_ENTRY`。生产接线 `src/api/handlers/workflow.mjs:482-485`（`knowledgeAdapter` 经 `invokeEndpoint` 分派），`hostTools.mjs:61` 白名单 `knowledgeAsk`/`knowledgeDocumentsGet`/`knowledgeDocumentGet` |
| 7. 门禁 | 通过 | 本次全量 `npm test` 1697/1694/0/3；`acceptance` 35/0/0；`number-anchors --check ✓`；`arch-stats --check ✓`；`arch:map:check ✓`；`branch:check ✓`；`node --test test/workflowKnowledge.test.mjs` 6/6（主 agent 复跑） |

**复核备注（如实）**：
1. 本单交付时全量数字为 1670/1667/0/3；经 OS-319a–e 累计后现为 1697/1694/0/3（新增人格域/作家书桌/收尾测试）。验收点 7 按现状复跑，均绿。
2. §⑥ 三条遗留如实保留：真模型读稿未做（已在 `docs/KNOWN-GAPS.md` 记 V13）；`knowledge-pack-router` 技能仍写 MCP 工具名（本轮未改）；`pickGenreLibraries` 已写纯函数＋单测但未在主编工具里自动收窄库（等 G1 本作引用）。
3. 施工方未写验收结论，本记录为验收轮补充。
