# 作家人格 × Fact 对等域 · 批次规划底稿

> 2026-12-17 · 作者定稿口径后的规划底稿（**不是施工单**；施工单落在 develop 的 `docs/workorders/active/`）。
> 作者原话（逐字）：
> 「Agent 人格本身可以挂载一个自己的知识库，等同于把一部分人格信息卸载下来，和知识库融合，设定好记忆归属、人格偏好，以及整体的工具调用，让模块耦合更密切」
> 「Agent 不只是一个浮于表面的 md，而是一个具备独立审美人格、有真实观点的人类艺术家人格」
> 「让 Agent 成为能够和 Fact 平级的超级公民」
> 作者另一条痛点：「Fact 虽是超级公民，但主 Agent 有时直接读工具、绕过 Fact 直接成文；注入人格后应有更强的工具归属、知道自己想干嘛、按需调工具。」
> 作者已拍板：人格记忆迁移采用**「以 Markdown 为源，旧 memories.json／taste／stance 保留只读兼容层（双读），先做加法」**；本批范围＝**workflow ＋ knowledge-base 两面**；agentbar 对话 Agent 挂人格**留到下一批**。
> 数字以 `docs/number-anchors.json` 为准（写此稿时：1670 例测试／167 端点／24 manifest／35 门禁／app.js 9,240 行上限 10,500），不手填进生成段。

---

## 0. 一句话判断

**人格现在只是一个「只读内核件」（`src/modules/persona/index.mjs:2-12`：纯读、零依赖、确定性；无写函数、无 changelog、无投影），而 Fact 是一等数据域（数据域＋唯一写通道＋能力句柄＋投影＋图谱＋审计）。**
这次不做「再写一份更长的 persona.md」，而是把 Persona 抬到与 Fact **同构的一等域**：L0 常驻身份卡 ＋ L1 可卸的自有人格知识库（Markdown 为源、owner 归属、changelog 可追）＋ L2 借阅（本作引用／reference 题材包）；工具归属从「写死的工具名清单」改成「人格声明工具习惯、workflow 只翻译」；同时把 workflow 里绕过 Fact 的直读直写收进 `fact.store`／`fact.pack` 与规范写通道，让「工具归属」与「数据归属」同时成立。
本批只落 workflow 与 knowledge-base 两面，不动 agentbar 对话 Agent 的挂载，不改任何磁盘冻结格式。

---

## 1. 现状盘点（每条注明复核状态）

复核口径：`勘察`＝来自本轮两份代码／文档勘察报告；`独立复核`＝来自第二份逐行打开的复核报告；`本稿实读`＝写本稿时我又打开了文件或跑了命令核对。有冲突以独立复核为准。

### 1.1 Fact 域 vs Persona 域对标（底层能力面）

| 维度 | Fact 域（现状） | Persona 域（现状） | 复核状态 |
|---|---|---|---|
| 能力声明 | `src/modules/fact/index.mjs:31-50` 四组：`fact.store`／`fact.pack`／`fact.write`／`fact.domain`（manifest 另含 `fact.enrich`） | `src/modules/persona/module.manifest.json:10-12` 仅 `persona.runtime@1`；`endpoints: []`、`requires: []`、无 `pages`／`slots` | 本稿实读（manifest／index 节选） |
| 写闭环 | `writeFactEntries`（`src/modules/fact/fact/importWrite.mjs:30-93`）→ `writeFactFile`＋读回前后 `recordChange`（:70-83）；actor 硬编码 `'author'`（:73） | **无**：`src/modules/persona/index.mjs` 全文只 `import { readFileSync, existsSync, readdirSync, statSync }`（:16），无 writeFile／mkdir／copyFile／rename／appendFile | 本稿实读（grep 零命中） |
| 数据位置 | 库内 `<库>/故事源/<bookId>.json`（`fact.data/v3`）＋ `*.wiki.json` | 仓根货架 `personas/<id>/`（`DEFAULT_ROOT` `index.mjs:39`；`personasRoot` 允许 `options.dir`／`OPENSTORY_PERSONAS_DIR`，:75-80）；现只 `personas/xiaoman/{persona.json, memories.json, voice.md}` | 本稿实读（`ls personas/` 仅 xiaoman） |
| 写通道 | `factFileStore.writeFactFile`（协议层 `hostWrite.mjs:56` 的 `atomicWriteFile` 原语）、`hostWrite` 唯一入口 | 无 | 复核（报告一致） |
| 消费面 | 故事源工作台（fact 视图＋图谱）、`factGraph`、`fact.pack` 供 prose／deduce；`factGuard.mjs` 定义为 FACT-FIRST 守卫 | 唯一生产消费者 `src/host/workflowRunner.mjs:480` `resolveCapability(root,'persona.runtime',{min:1})`；全仓 grep `persona.runtime` 生产调用仅此一处 | 复核＋本稿实读 `:480` |
| 投影 | 故事源工作台（页签）、分析、透明包 | **无任何 UI 端点／ui-state 投影／changelog**；`public/views/registry.mjs` `NAMING_TABLE` 里**没有 persona 行**（:50-88 本稿实读） | 本稿实读 |
| 图谱 | `factGraph` 族（关系/双链） | 无 | 勘察 |
| 写审计 | 进 `.openstory/log/<模块>/`、`.history/` | 无 | 复核 |

### 1.2 绕过 Fact 的直读直写清单（workflow 现状）

| # | 位置 | 现象 | 为什么算绕过 | 复核状态 |
|---|---|---|---|---|
| B1 | `src/api/handlers/workflow.mjs:69-81` `writeChapterWithBackup` | 本地 `mkdir`＋`copyFile` 到 `.history`＋`atomicWriteFile`，**不走** `src/modules/prose/chapterWrite.mjs:265` 的规范通道 | 无 `recordChange`、无 `pruneHistoryForFile` 保留策略、无 `assertCarrierWrite`、无 `moduleOfPath`（`chapterWrite.mjs:298`）；与 `prose.write`（`src/modules/prose/index.mjs:38`）第二份并存 | 本稿实读 `:69-81`、`:298`、`:38` |
| B2 | `src/api/handlers/workflow.mjs:193-202` `latestChapterBody` | 直接 `readdir(正文)`＋按 `/^(\d{3,})-/` 取最大章号 `readFile` 全文 | 不经 `fact.store`、不调 `loadFactContext`／`allowProseDirectRead`（`src/modules/prose/factGuard.mjs:159/271`），被 `workflowRunner.mjs:1727/1965/1970` 的续跑闸段与透明包调用（`workflow.mjs:380`） | 本稿实读 `:193`、`:380`、`:1727` |
| B3 | `src/api/handlers/workflow.mjs:407-411` `readStorySource` | `readFile(join(root,'故事源',bookId+'.json'))`＋`JSON.parse` | 绕过 `fact.store` 句柄与 `fact.pack`；被 `read_story_facts` 工具消费（`workflowRunner.mjs:967-969`） | 本稿实读 `:407`、`:967` |
| B4 | `src/api/handlers/workflow.mjs:413-419` `writeTransparency` | `正文/<base>.透明交付.md` 直接 `atomicWriteFile` | 无 `.history`、无 `recordChange`、不过 `assertCarrierWrite`（AGENTS 硬规则 11）；**独立复核额外发现**：文件名 `001-未命名.透明交付.md` 会命中 `latestChapterBody` 的 `/^(\d{3,})-/` 判章号，与同名章文件争 `no`，并被 `nextChapterFile`（`workflow.mjs:174`）计入（本稿实读 `:174`、`:384` 调用） | 复核 |
| B5 | `src/host/workflowRunner.mjs:68-93` `writeRecord` | 直接 `atomicWriteFile` 到 `.openstory/workflow/<bookId>.json` | 无备份、无 changelog；调用点含 `:361/464/476/538` 等（本稿实读三处） | 复核＋本稿实读 |
| B6 | `src/modules/prose/factGuard.mjs` 整件 | `loadFactContext`／`allowProseDirectRead`／`buildFactPackView`／`loadFactDerived`／`PROSE_DIRECT_READS`（:262 内存数组，上限 200） | **无生产调用**：仅 `src/modules/prose/index.mjs:11-16` 转出与 `test/factGuard.test.mjs` 使用；`factHealth` 唯一消费者是 `src/modules/chapters/handlers.mjs:45` | 复核（与一勘一致） |
| B7 | `src/api/handlers/collab.mjs:20` import 自 `./workflow.mjs` 的本地 `writeChapterWithBackup`，`:194` 用它写正文 | 批注改稿复用 B1 | 同样无 changelog／无 prune | 复核（一勘漏列） |
| B8 | `src/api/handlers/collab.mjs:39-43` `saveJson` | 直接 `mkdir`＋`atomicWriteFile` 写 `.openstory/collab/*.json`（asks/annotations/revisions/freezes） | 无 `.history`、无 `recordChange`；调用点 :80/112/155/200/202/235 | 复核（一勘漏列） |
| B9 | `src/host/workflowDefinitions.mjs:156-159` | 写库内工作流定义有 `.history` 备份 | 无 `recordChange`／changelog（`workflowDefinitionSave` 端点，`workflow.mjs:570-586`） | 复核（一勘漏列） |
| B10 | `src/modules/knowledge-base/knowledgeLibraryStore.mjs:46-74/99-110` | 机器级清单写前快照到 `knowledge/history/<opId>/`＋`atomicWriteFile`＋`knowledge/log/<yyyy-mm>.jsonl` | 不进库内 changelog、无 `.history`、`appendKnowledgeLog` 的 `actor` 硬编码 `'author'`（:96）；且 `normalizeKnowledgeLibraries` 按固定字段重建（:60-69），**未知字段一律丢**——无 `owner` 扩展口 | 本稿实读 `:46-115` |
| B11 | `src/modules/fact/fact/importWrite.mjs:73` | 不是绕过（确有 `recordChange`） | actor 失真：workflow S3/S4 代写也记成 `'author'`，追溯分不出手写与流水线 | 复核 |

### 1.3 工具归属现状（谁手里有什么工具）

| 角色 | 工具面 | 必须自己查资料吗 | 复核状态 |
|---|---|---|---|
| 主编（editor，`workflowRunner.mjs:629-675`） | `toolManifest`（:673）＝`read_story_state`、`read_skill`、`EDITOR_PERSONA_TOOL_NAMES`（:472：`read_persona/recall_persona/read_memory/persona_stance`）、`EDITOR_KNOWLEDGE_TOOL_NAMES`（:515：`recall_knowledge/read_knowledge`）；实现在 `editorTools()` :790-820、`personaToolsFor('editor')` :692-788、`knowledgeToolsFor()` :537-611 | 是（OS-318 两段式：先摘要后正文） | 本稿实读 `:472/673/480` |
| 写手（writer，`workflowRunner.mjs:861-895`） | `WRITER_TOOL_NAMES`（:824-829）＋ `personaToolsFor('writer')`（:1047）＝`recall_persona/read_memory`；**无知识库工具**；工作方式第 1 条（:874）明确「资料以主编单 knowledge 为准；没备到的按拍表与常识写、不自己查」 | 否（只读主编单） | 本稿实读 `:824/874/967` |
| writer 的 `read_story_facts` | `workflowRunner.mjs:962-977`：`stageOutputOf('S3'/'S3.5'/'S4')` 内存/record ＋ `writers.readStorySource()` 盘直读（B3） | — | 本稿实读 |
| 知识库适配器 | `src/api/handlers/workflow.mjs:435-439`：`HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet'/'knowledgeDocumentGet')`；`hostTools.mjs:64` 白名单 | — | 本稿实读 `:435-439` |
| 指挥链归属 | 工具清单在 `workflowRunner.mjs` 里**硬编码数组**（:472/515/824/893），人格只在 `persona.json` 里写 `habits`＋`habitTools`（`recallDefault:2`、`recallMiss` 一句，本稿实读 `personas/xiaoman/persona.json`）——**人格目前不声明自己有什么工具、何时伸手**，工具全由宿主塞给所有主编／写手 | — | 本稿实读 |
| 留痕 | `personaCalls`（:471/2146）、`knowledgeCalls`（:514/2152）只进内存 `record.transparency`；**不落 changelog** | — | 复核 |

### 1.4 人格数据现状与复核更正

- `personas/xiaoman/persona.json`：`openstory-persona@1`；顶层键 `spec/id/version/name/realName/born/gender/oneLine/self/thesis/never/limits/stance/taste/habits/habitTools/voice/state`（本稿实读）。`never` 3 条、`limits` 3 条、`stance[]` 每条 `{id, when[], text, from[]}`、`taste[]` 每条 `{work, kind, took}`、`habits[]` 11 条每条 `{id, group, text, from[]}`、`habitTools {recallDefault, recallMiss}`。
- `personas/xiaoman/memories.json`：`openstory-persona-memories@1`，**34 条** `items[]`，每条 `{id, kind, when, title, digest, detail, tags[], tone, use}`；`kind` 7 类（原生家庭／校园／职场／女性／社会／感官／手艺）（本稿实读 node 计数）。
- `personas/xiaoman/voice.md`：15 行（复核）。
- 更正（独立复核纠错，本稿采纳）：
  1. `public/views/registry.mjs` **没有 `NAMING` 导出**；只有 `export const NAMING_TABLE`（:50）与派生函数。后文只写 `NAMING_TABLE`。
  2. MCP 知识库工具不止只读三件：`MCP_TOOL_NAMES` 当前 **87** 个，含 `openstory_knowledge_libraries/search/read`、`openstory_ask`、以及写口 `openstory_knowledge_pack_install`（`confirm:true` 才装包，本稿实读 87 与名字列表）。不得再写「MCP 只开只读三工具」。
  3. 产品货架 `knowledge-packs/` 实为 **10 包**（`official-starter`＋九题材，本稿实读 `ls`）；夹具货架 `test/fixtures/knowledge-packs/` 4 包带 `fixture:true`。
  4. G7 台账旧数 7/7，现 `test/plotPlanEntries.test.mjs` 为 11/11（复核实跑）。
  5. G1 的「页内一句『本作引用尚未实现，当前按全局库检索』」只见于 `docs/KNOWN-GAPS.md:44` 的「还缺的感知」栏，源码中未见（复核 grep）；不能当作已存在文案。
  6. 行号微调：`importWrite.mjs` 的 `writeFactEntries` 范围 30-93；`knowledgeAsk` 止于 275；`docs/protocol/knowledge-library.md` 章节起行按 :61-87／:105-130／:131-147 取。
- 当前 `docs/KNOWN-GAPS.md` 缺陷计数 0；`docs/ARCH-MAP.md:24` 待办 1（OS-318 待验收，本稿实读）。新增一张 OS-319 工单后待办会变 2，必须重跑 `npm run arch:map`。

---

## 2. 目标架构：人格域＝与 Fact 同构的一等域

### 2.1 分层图

```
┌─ L0 常驻身份（每轮进 system，≤容量上限；persona.json 即核心卡）──────────────┐
│  persona.json：core(self/thesis/never/limits) · voice(声音卡) · habits(习惯卡)  │
│                · stance(立场，带 when/from) · taste(审美偏好) · 工具习惯声明    │
│  形态：仓根 personas/<id>/ 只读包（既有）＋ 可选库内覆盖；预算：core≤1500 字、    │
│        voice≤700、habits≤700（PERSONA_LIMITS，src/modules/persona/index.mjs:20-37）│
└──────────────────────────────────────────────────────────────────────────┘
                                   │ 按需展开
┌─ L1 可卸经验（人格自有知识库；owner: persona:<id>）──────────────────────────┐
│  Markdown 为源：<人格库根>/memories/<id>.md  (kind: memory)                    │
│                 <人格库根>/taste/<id>.md     (kind: taste)                     │
│                 <人格库根>/stance/<id>.md    (kind: stance)                    │
│                 <人格库根>/habits/<id>.md    (kind: study/note 亦可)           │
│  能力 persona.store@1（读/写/清单/备份/日志）＋ persona.shelf@1（可召回书架）    │
│  旧 memories.json / persona.json 内 taste/stance 保留只读兼容层（双读），先做加法 │
└──────────────────────────────────────────────────────────────────────────┘
                                   │ 借阅（只读）
┌─ L2 借阅 ─────────────────────────────────────────────────────────────────┐
│  本作引用 knowledgeRefs（G1，未实现，见 docs/KNOWN-GAPS.md:44）                 │
│  reference 题材包 / knowledge-packs/<题材>/（10 包，只读；不挂 owner）           │
└──────────────────────────────────────────────────────────────────────────┘
```

### 2.2 对标表：Fact ↔ Persona

| 面 | Fact（一等域） | Persona（本批之后） | 说明 |
|---|---|---|---|
| 数据读写能力 | `fact.store`（`writeFactFile`／读） | `persona.store@1` | 唯一写通道：Markdown 篇目原子写＋`.history` 备份＋`recordChange`＋revision |
| 写通道实现 | `src/modules/fact/fact/importWrite.mjs` `writeFactEntries` | `src/modules/persona/personaStore.mjs`（新） | 不直调 `atomicWriteFile`，经 `hostWrite`／`changelog` 协议层；`R-a` 只经 `capabilityImplementations.mjs` 登记 |
| 域句柄 | `fact.domain` | `persona.domain` | L0 身份区＋kind 目录＋归属校验 |
| 打包供给 | `fact.pack`（`buildFactPack`；`factGuard.buildFactPackView` :257） | `persona.shelf@1` | 书架：一次取「常驻卡＋按问召回＋按 owner 过滤」 |
| 引擎 | `fact.engine`／`fact.enrich`（`plot.plan@1` 等） | `persona.runtime`（既有保留）／`persona.graph`（新） | 图谱：人物记忆图 `personaGraph`（记忆↔立场↔习惯 from 关联） |
| 数据面 | `<库>/故事源/` | `<库>/.openstory/persona/<id>/`（库内人格库）＋ 仓根 `personas/<id>/`（只读坏 MD 备用） | 位置进命名表（`NAMING_TABLE` 新增 persona 行，见 §5） |
| 投影 | 故事源工作台 | 知识库工作台「作家书桌」 | 独立视图，不新造第二套知识库工作台 |
| 图谱 | `factGraph` | `personaGraph`（`persona.graph` 句柄） | 同构渲染为图/列表 |
| 消费 | workflow／prose／deduce／分析 | workflow／知识库工作台／备课包／对话 Agent（下一批）／分析／透明包 | 见 §2.3 |
| 日志 | `.openstory/log/故事源/` | `.openstory/log/人格/`（模块名经 `LOG_MODULES`） | 每次写一条 `recordChange` |
| 历史 | `.history` | `.history`（同机制，每文件配额 50） | 复用 `pruneHistoryForFile` |

### 2.3 消费者清单（本批＋下批）

| 消费者 | 用哪层 | 本批是否动 | 证据／现状 |
|---|---|---|---|
| 创作 workflow 主编 | L0 身份卡＋L1 `recall_persona/read_memory` 改走 `persona.shelf@1` | 是 | `workflowRunner.mjs:480` 现走 `persona.runtime` |
| 创作 workflow 写手 | L0 声音卡/习惯卡常驻；记忆按需 | 是（工具不变，读数来源改 shelf） | `workflowRunner.mjs:861-895` |
| 知识库工作台「作家书桌」 | L1 浏览/读/写笔记/归属标记 | 是（新增视图） | `public/views/knowledgeBaseViews.mjs:78` `knowledgeBaseHtml` |
| 备课包（knowledge-pack 技能） | L1 只读 | 是（路由不变） | `skills/` 路由 |
| 分析 | L0/L1 只读（人物口径） | 否（读侧只读） | — |
| 透明包 | `persona.calls`＋新增 `study` 记录 | 是 | `workflowRunner.mjs:2146` |
| 对话 Agent（agentbar） | L0/L1 | **下一批** | 本批明确不做 |

---

## 3. 记忆归属与数据契约

### 3.1 篇目契约（Markdown 为源）

- 每篇 `.md` 头部一段 YAML-like front matter（或 JSON sidecar？**选 front matter，单文件自洽**）：

```
---
id: m_family_3
owner: persona:xiaoman
kind: memory        # memory | taste | stance | study | habit
title: 厂子散的那年
when: 四岁／二十岁
tags: [下岗, 菜市场]
from: [persona:xiaoman]   # 或 study 的引用来源
source: persona-xiaoman-migrate
runId: —                 # workflow 产出的 study 必填
at: 2026-12-17T10:00:00Z
revision: 1
---
正文……
```

- 字段清单（**schema `openstory-persona-doc@1`**）：`id`、`owner`（唯一归属，形如 `persona:<id>`／`workflow:<bookId>`）、`kind`、`title`、`when?`、`tags[]`、`from[]`、`source`、`runId?`、`at`、`revision`。缺 `owner` 或 `kind` 越界→拒收（不做猜测归属）。
- **谁可写**：只有「owner 与操作者声明一致」的写请求可写；`persona.store` 的 `put/delete` 必须带 `owner` 且等于目标库 `owner`；`.history` 备份＋`recordChange`（diff 全文，截 20000 字符）＋`revision` 递增。写失败不回滚到半套（原子写）。
- 归属隔离：书架 `persona.shelf@1` 的召回**必带 owner 过滤**；`recall_persona`（人格库）与 `recall_knowledge`（知识库）收成同一个「书架」抽象——同一个 `shelf.query({owner, kind, q, limit})`，只是缺省 owner 不同（人格库＝`persona:<id>`；知识库＝全局已启用库，owner 为 `null` 或 `workflow:<bookId>` 的本作引用）。
- 与知识库只读源规则的**例外边界**：全局参考知识库（`knowledge-libraries.json` 登记的库）仍**只读**；**唯一**可写的库是「人格自有库」（owner 以 `persona:` 开头），且只经 `persona.store`，不经 `knowledgeLibraryStore` 写路径；知识库清单 schema 只加 `owner` 一个字段（缺省 null＝原样），`normalizeKnowledgeLibraries` 保留 `owner`，其余未知字段照旧丢（`knowledgeLibraryStore.mjs:60-69` 实读）。`owner` 非 `persona:` 的库（如本作引用、题材包）一律只读。
- 旧数据双读与迁移：`personas/xiaoman/memories.json` 的 34 条 `items` 与 `persona.json` 的 `taste[]`／`stance[]` 在 L1 库未建前作只读视图；`persona.shelf` 读时先扫 Markdown 源，未命中再回退旧 JSON（**双读**）；写永远只写 Markdown；迁移脚本 `tools/migrate/personaMemories`（或 `src/modules/persona/migrate.mjs`）一次性把旧条目导出为 Markdown，旧文件改名为 `.legacy.json` 留档（不删）。

---

## 4. 人格偏好与工具调用

### 4.1 `persona.json` 从「文案」升级为「策略」

| 新字段 | 语义 | 消费者 | 现状对应 |
|---|---|---|---|
| `shelf.recallOrder` | 书架搜索顺序（先 `kind` 序，再 `tags` 权重） | `persona.shelf` | 现 `habitTools.recallDefault` 仅数字（本稿实读） |
| `shelf.kindWeights` | 各类记忆召回优先级（如 `stance` 遇选择类问题时加权） | `persona.shelf` | 无 |
| `shelf.recallMiss` | 缺省召回话术（沿用现有 `recallMiss`） | 主编提示词模板 | 已有（`habitTools.recallMiss`） |
| `tools[]` | **工具习惯声明**：`{name, defaultArgs, when, wants}`——「我什么时候会伸手用什么工具」 | workflow 工具翻译层 | 现无（工具名清单硬编码在 `workflowRunner.mjs:472/515/824`） |
| `taste[]` 升级 | 每条加 `kind`（影视/动漫/游戏/网文/短剧/书）与 `when`（在什么题上适用） | 主编风格取向、选材 | 现有 `{work,kind,took}`，缺 `when` 与 `kind` 统一枚举（本稿实读） |
| `stance[]` 已有 `from/when` | 立场带「从哪段经历来」「什么时候触发」 | `persona.stance` | 已有（`persona.json` 静态段） |

### 4.2 工具归属＝人格声明工具习惯，workflow 只翻译

- 现状：`workflowRunner.mjs` 三张硬编码工具名数组（主编 `EDITOR_PERSONA_TOOL_NAMES` :472、`EDITOR_KNOWLEDGE_TOOL_NAMES` :515、写手 `WRITER_TOOL_NAMES` :824）由宿主直接塞给所有会话——人格不知道自己有什么工具、何时按需调（作者痛点即此）。
- 目标：
  1. `persona.json` 的 `tools[]` 声明「名字 → 缺省参数／何时用」（例：`recall_persona` 遇具体写作困难时；`read_memory` 摘到一条想细看时；`recall_knowledge` 遇朝代称谓／法律／医疗硬常识时）。
  2. workflow 新增 `toolOwnership` 翻译纯函数（建议 `src/host/workflowToolBelonging.mjs`）：读 `persona.tools[]` → 与宿主可用工具并集**交集** → 生成 `toolManifest`；声明里没有的工具有警告但不加；宿主没有的工具声明忽略（不报错，透明包可记一行）。
  3. `toolManifest` 仍按角色（editor/writer）发，但名单来源从硬编码改为「角色基座 ∪ 人格声明 ∩ 宿主可用」；写手**仍不获得**知识库写工具（作者口径）。
  4. 工具归属收据：每个工具返回 `{source: 'persona:<id>'|'knowledge:<libId>:<docRef>'|'record'|…, access: 'read'|'write', from: <工具名>}` 的 receipt 附在 `calls` 里；透明包据此显示「她翻了什么书／哪条记忆」。
  5. `read_story_facts` 等直读工具改为经 `fact.pack` 的规范投影（`factGuard.buildFactPackView` :257）／`fact.store`，不再调 `writers.readStorySource` 直读盘（B3）。
  6. `factGuard` 纳入 workflow 写读链：读正文经 `loadFactContext`（:159）→ 降级须 `allowProseDirectRead`（:271）并落盘留痕（现在只内存数组，:262）；写正文改调 `writeChapterWithBackup`（`chapterWrite.mjs:265`），删本地 B1。

---

## 5. 兼容与约束（本批必须遵守）

| 约束 | 出处（逐条） | 对本批的具体要求 |
|---|---|---|
| 边界四条 / R-a～R-d | `AGENTS.md` 硬规则 6；门禁 S2.1／S2.4'／S2.7／S2.11（`tools/acceptance/acceptance.mjs:312/486/378/628`） | 内核实现只经 `src/protocol/capabilityImplementations.mjs` 登记（persona.store／persona.shelf／persona.domain／persona.graph 全登此处）；模块不直引内核；`src/protocol/` 零转供叶、新增文件须登记 `src/protocol/README.md`；`src/services/` 不新增业务实现 |
| 命名单一真源 | `AGENTS.md` 硬规则 21；`public/views/registry.mjs:50` `NAMING_TABLE`（**只有 `NAMING_TABLE`，无 `NAMING`**）；门禁 S2.5／S2.9 | 新增「人格」概念先改表：加 `persona` 行（`dir`、`logModule`、`contract`、`mcpPrefix` 列；manifest `name`／`pages[].label` 取权威）；磁盘目录只用正名 世界书／故事源／扮演／导入导出，旧目录名只作迁移输入 |
| 磁盘格式冻结 | `AGENTS.md` 硬规则 1 | 不碰 `openstory-project@4`、`fact.data/v3`、`openstory-wiki-derived@2`、`.openstory-tmp-` 前缀；人格新增格式只增不改（`openstory-persona@1` 原字段不动，新能力用 `openstory-persona-doc@1`／`openstory-persona-store@1` 另名） |
| `app.js` 只减不增 | `AGENTS.md` 硬规则 20；`docs/number-anchors.json` `appJs.maxLines: 10500`（现值 9,240）；门禁 S2.12 | 新视图全部落 `public/views/knowledgeBaseViews.mjs`／`personaDeskViews.mjs`（新）经 `TAB_REGISTRY`／manifest 投影，`app.js` 行数不增；设置页/导航只改 `views/settingsViews.mjs`／`registry.mjs` |
| 零 npm 依赖 | `AGENTS.md` 开头 | 新代码不加 `package.json` 依赖，纯 Node 内置＋现有源码 |
| 前端令牌 | `AGENTS.md` 硬规则 13-19；`docs/UI-KIT.md` | 新视图只用 `--ui-fs-*`／`--ui-gap-*`／`:root` 令牌；675px 与 420px 两档自查；不得 localStorage/sessionStorage 存状态 |
| 工单分层 | `AGENTS.md` 分支模型；`docs/workorders/COMMON-RULES.md` §0.1；`tools/branch/layout.mjs:30-36` | 工单只落 develop 的 `docs/workorders/active/OS-319-*.md`；`docs/workorders/` 5 条 `DEV_ONLY_PATHS` 不动；本文件在 `docs/plan/`（`docs/plan` 不在 `DEV_ONLY_PATHS` 也不在 `USER_FACING_DOCS`，无需登记） |
| 验收门禁 35 项 | `tools/acceptance/acceptance.mjs`；`docs/number-anchors.json` `gateCount: 35` | 只增不减；`S0.1` 仓根零 `.mjs`；`S1.6` 测试不写本机用户目录绝对路径（正则 `LOCAL_ABS_RE` 只抓几种用户目录形态，别当作万能绝对路径检查） |
| 端点数 167 | `docs/number-anchors.json` `endpoints.total: 167` | 新端点走 module manifest `endpoints` 独占登记，不占宿主端点；增数后 `node tools/number-anchors.mjs --write-docs` 回写 |
| 数字锚回写 | `tools/number-anchors.mjs`；`docs/number-anchors.json` | 新增测试/端点/门禁后跑 `npm run arch:stats` 与 `node tools/number-anchors.mjs --write-docs`；本文件与 `docs/workorders/` 不在锚清单（`docs/plan/` 与新文件不受回写影响），但 `ARCHITECTURE.md`／`README.md` 等会被回写 |
| arch-map 待办数 | `tools/arch-map/build.mjs:150-166`；`npm run arch:map:check` | 新增一张 OS-319 工单后待办 1→2，必须重跑 `npm run arch:map` 回写 `docs/ARCH-MAP.md`／`arch-map.html`／`arch-map.json`，否则 `arch:map:check` 红 |
| 清洁门禁 | `tools/acceptance/cleanGates.mjs:13-56` | 文档不写带盘符的本机绝对路径（用户目录形态）、不写谱系旧名与示例密钥；本文件在 `docs/plan/` 属 `PUBLISH_EXCLUDE_PREFIXES` 豁免面，但仍按硬规则写干净 |
| 不写「已验收」 | `docs/workorders/COMMON-RULES.md` §4（:66-72）；DISPATCH-RULES 13/16 | 子单回报只写 `CHANGED / VERIFIED / LIMITATIONS`；「已实现」必须有生产调用点并在真实请求路径生效 |

---

## 6. 分期与子单拆分

每张子单独立开 `docs/workorders/active/OS-319<x>-*.md`；依赖为真时开工，验收面按实际（纯后端＝agentic，带视图＝ux/both）。每期退出判据＝该单验收点全部可执行判定（命令＋用例编号）。

| 单 | 内容 | 依赖 | 允许改动面 | 风险 | 验收判据（可执行） |
|---|---|---|---|---|---|
| **OS-319a** 人格域数据层 | `persona.store@1`（Markdown 篇目读写＋`.history`＋`recordChange`＋revision）＋人格库位置＝`<库>/.openstory/persona/<id>/`；schema `openstory-persona-doc@1`；`persona.domain` 归属校验；旧 `memories.json`／`persona.json` taste/stance 双读＋一次性迁移脚本；`knowledgeLibraryStore` 增 `owner` 字段并在 `normalizeKnowledgeLibraries` 保留 | 无 | `src/modules/persona/*`（新文件＋index）、`src/protocol/capabilityImplementations.mjs`、`src/protocol/README.md`（若新增协议文件）、`src/modules/knowledge-base/knowledgeLibraryStore.mjs`、`public/views/registry.mjs`（NAMING_TABLE persona 行）、`test/personaStore.test.mjs`（新）、`test/knowledgeLibraryStore.test.mjs`（如有） | 双读优先级错 → 旧条目在迁移后被改却读不到；`.history` 保留策略与 `.openstory` 位置混淆；owner 字段让旧清单 normalize 拒收（须缺省 null 兼容） | ① `node --test test/personaStore.test.mjs` 全过：写一篇后 `.openstory/log/人格/<yyyy-mm>.jsonl` 有记录、`.history` 有 `.bak`、`revision` 递增、跨 owner 写拒收；② 旧 `memories.json` 34 条在未迁移时可被 `persona.store.list` 读到；③ 迁移后 Markdown 篇目数＝34＋原 taste/stance 数，旧文件改名留档；④ `knowledgeLibrariesGet` 对旧清单（无 owner）不报错；⑤ `npm test` 不回归 + `npm run arch:map:check`（工程收尾在 e 单统一） |
| **OS-319b** 人格书架与工具归属 | `persona.shelf@1`：`query({owner, kind, q, limit})` 统一书架；`recall_persona` 与 `recall_knowledge` 收同一 owner 过滤抽象；`persona.json` 增 `shelf.*` 与 `tools[]`；`toolOwnership` 翻译纯函数把人格声明译成实际 tools；工具结果带 `{source, access}` 收据进 `personaCalls`／`knowledgeCalls`；`read_story_facts` 改走 `fact.pack` 投影／`fact.store`；`factGuard.loadFactContext`＋`allowProseDirectRead` 接入 workflow 读链并落盘留痕；删 `workflow.mjs:69` 本地 `writeChapterWithBackup` 改调 `prose.write`（`chapterWrite.mjs:265`），`collab.mjs:194` 随之；`writeTransparency` 文件名避开 `/^(\d{3,})-/`（二选一：甲 `正文/.<base>.透明交付.md` 点前缀，乙 `透明交付/<base>.md` 独立目录；施工方择一并在回报写明）并走规范写通道 | 319a | `src/modules/persona/index.mjs`、`src/host/workflowRunner.mjs`、`src/host/workflowToolBelonging.mjs`（新）、`src/api/handlers/workflow.mjs`、`src/api/handlers/collab.mjs`（改调用）、`src/host/workflowAgents.mjs`（透明包收据）、`personas/xiaoman/persona.json`（声明 `tools[]`）、`test/personaRuntime.test.mjs`、`test/workflowRunner.test.mjs`、`test/factGuard.test.mjs` | 工具翻译把写手不该有的工具发了（须维持「写手无知识库工具」）；行为变化导致既有 `workflowRunner` 用例红；透明包改名影响 `latestChapterBody` 与 `nextChapterFile` 既有断言 | ① `toolManifest` 测试：主编含 `recall_knowledge`，写手仍无；② `read_story_facts` 单测走 `fact.pack` 投影且带 `source/access`；③ `allowProseDirectRead` 调用后在 `.openstory/log/正文/` 可查到记录；④ 写正文/透明包经 `writeChapterWithBackup` 后 `.history` 有备份且 `recordChange` 有 diff；⑤ `latestChapterBody` 不再把透明交付当最新章（回归用例；甲：`正文/` 同时含 `001-…md` 与 `.001-….透明交付.md` 时返回正文且 `nextChapterFile` 出 `002`；乙：`正文/` 无透明包文件，同夹具返回正文且 `nextChapterFile` 出 `002`）；⑥ `node --test test/personaRuntime.test.mjs test/workflowRunner.test.mjs test/factGuard.test.mjs` 全过 |
| **OS-319c** 读书笔记／赏析／理论 | `write_study_note` 工具（主编主动写，agentic 用例）：写进 `study` kind 篇目（`owner: persona:<id>`、带 `runId`、`from` 指回所读篇目）；笔记进 `persona.shelf` 可被 `recall_persona`／`recall_knowledge` 召回；透明包记录「她写过什么笔记」；写走 `persona.store`（有 revision 与 changelog） | 319a、319b | `src/modules/persona/index.mjs`（`study` kind 写口）、`src/host/workflowRunner.mjs`（主编工具面＋透明包）、`src/host/workflowAgents.mjs`、`test/workflowStudyNote.test.mjs`（新） | 笔记与既有记忆混淆 kind；写手误获该工具（须只给主编）；工具递归写导致上下文膨胀（须限 `limit`、`tags`） | ① 主编工具面含 `write_study_note`、写手不含；② 写完在 `.openstory/persona/<id>/study/` 有 `.md` 且 front matter 含 `owner/kind: study/runId/from`；③ 下一次 `recall_persona` 能命中该笔记（同 run 内）；④ 透明包含「她写过什么笔记」节；⑤ `node --test test/workflowStudyNote.test.mjs` 全过 |
| **OS-319d** 作家书桌投影 | 知识库工作台新增「作家书桌」视图：列人格库篇目（按 kind 分组）、读篇目、显示归属 `owner` 与「来自」、写笔记入口（经 `persona.store`）；不改 `app.js`（视图在 `public/views/knowledgeBaseViews.mjs` 或新 `personaDeskViews.mjs`，经 `TAB_REGISTRY`／manifest 投影）；`public/views/registry.mjs` 只增行为表登记 | 319a（读侧）＋319c（可选） | `public/views/knowledgeBaseViews.mjs`／新 `personaDeskViews.mjs`、`public/views/registry.mjs`（行为表）、`public/views/knowledgeBaseController.mjs`、`test/knowledgeBase` 视图测试 | 675px／420px 窄栏裁切；误把知识库工作台写成第二套知识库（作者口径：不新造工作台，只加书桌视图）；`app.js` 增量 | ① `git diff public/app.js` 行数增长为零；② 675px 与 420px 两档自查截图（无裁切、可横滚）；③ 视图列出小满 34 条记忆＋8+ 条 taste/stance（按现数据）；④ 门禁 S2.12 前端无第二份页签清单 |
| **OS-319e** 收尾 | `docs/ARCH-MAP.md` 消费者填实（`persona`／`persona.store`／`persona.shelf`／`persona.graph` 行）；`docs/FEATURES.md`、`docs/ARCH-MAP.md`（生成物由脚本重算）、`README.md`、`AGENTS.md`（模块清单／能力句柄）同步；`docs/number-anchors.json` 回写（测试数/端点/门禁/`app.js` 行数）；`docs/workorders/BOARD.md`／`HANDOFF.md` 更新；OS-319 各单归档 | 319a–319d | `docs/ARCH-MAP.md`（重算）、`docs/arch-map.html`／`json`（重算）、`docs/FEATURES.md`、`README.md`、`AGENTS.md`、`docs/number-anchors.json`、`docs/workorders/*` | 数字漂移；`arch:map:check` 未重算红；把本文件误写进生成段 | ① `npm test` 全绿；② `node tools/acceptance/acceptance.mjs` 35/0/0；③ `node tools/arch-stats.mjs --check` ✓；④ `node tools/number-anchors.mjs --check` ✓；⑤ `npm run arch:map:check` ✓ 且待办数回 0；⑥ `npm run branch:check` ✓；⑦ `node tools/verify/verify-os172-e2e.mjs` ✓ |

---

## 7. 明确不做与回滚

**明确不做（本批）**

1. **不新造第二套知识库**：知识库工作台仍是全局参考库唯一入口；作家书桌只是同一工作台内的视图；不另起存储引擎、不另建 `knowledge-libraries` 第二份清单。
2. **不新造第二套召回**：`recall_persona`／`recall_knowledge` 收进同一「书架」抽象（owner 过滤），不并行维护两套排序算法。
3. **不改磁盘冻结格式**：`openstory-project@4`、`fact.data/v3`、`openstory-wiki-derived@2`、临时前缀不动；人格新格式只用新名字。
4. **不给写手知识库工具**（作者口径，保持「主编备资料、写手只读主编单」）；`write_study_note` 若给也只在主编面评估，写手面不开放。
5. **不把人格塞进大 system**：L0 常驻只受既有 `PERSONA_LIMITS` 预算约束（core≤1500、voice≤700、habits≤700），其余按需召回。
6. **agentbar 对话 Agent 挂人格留到下一批**（本批范围只 workflow＋knowledge-base）。
7. **不自动做索引/装库**：人格库立即可用无需 HyperGraphRAG 索引；知识库索引仍只在工作台经预览确认操作。
8. **不引入 npm 依赖、不改 `app.js` 增量、不碰 `docs/plan/` 旧快照**。

**回滚（每期独立可回滚）**

- 319a：`persona.store` 新增能力位可关；人格库不在冻结格式内，删 `.openstory/persona/<id>/` 即回旧只读包（`personas/<id>/` 原样保留未动，双读链路自动退回旧 JSON）；`knowledgeLibraryStore` 的 `owner` 字段缺省 null 向后兼容，回滚只删字段读取不改旧清单。
- 319b：`toolOwnership` 翻译层保留「无声明时回旧硬编码名单」的开关（灰度用）；`writeChapterWithBackup` 旧本地实现先保留别名再删，回滚时改回本地调用即可；透明包文件名改动回滚只需改回 `正文/<base>.透明交付.md`（须同步删 `latestChapterBody` 的 `/^(\d{3,})-/` 匹配对 `.透明交付.md` 的排除）。
- 319c：`write_study_note` 仅主编面可停用；已写 study 篇目是普通 Markdown，目录可整体移出并回退旧 `recall_persona`。
- 319d：视图只在 `views/` 与 `registry.mjs` 行为表；回滚删视图登记即恢复原知识库页，`app.js` 从未改动。
- 319e：文档/锚回写由 `arch:map`／`number-anchors --write-docs` 重跑可复原；工单留 develop 不随 main 发布。

---

## 8. 风险与开放问题（三条）

1. **双读期间旧数据与 Markdown 源不一致（必须先答）**
   若用户/流程在迁移前后改了 `memories.json` 或 `persona.json.stance`，以谁为准？
   **推荐**：Markdown 为源，旧 JSON 只读兼容层**一律不再写**；`persona.store.put` 只在 Markdown 写入；迁移脚本对每条记录写 `source: 'legacy:<file>#<id>'` 以便回溯；冲突以 Markdown 命中为准，旧条目仅「Markdown 无此 id」时补读（不合并）。
2. **工具归属翻译层的失败模式**
   人格声明的 `tools[]` 里写了宿主没有的工具、或写手侧依赖的工具被主编声明走了怎么办？
   **推荐**：翻译层只做「交集＋告警」，不做自动加工具；写手基座名单（`WRITER_TOOL_NAMES`）不可被 `tools[]` 缩掉（只可加，不可删）；每次翻译结果写进 `record.transparency.tools` 供复查。
3. **factGuard 纳入写读链的性能与兼容**
   `loadFactContext` 每次都读事实链（上限默认 400 条，`factGuard.mjs:159`）会不会拖慢续跑闸段与透明包？
   **推荐**：只对「正文读/写」路径接入，闸段/透明包走 `fact.pack` 的已缓存投影；`allowProseDirectRead` 留痕写 `.openstory/log/正文/` 按行动作记录且设采样上限（沿用 `PROSE_DIRECT_READS` 上限 200 但改为持久队列）；先跑 `test/factGuard.test.mjs` 与 workflow 闸段用例确认时延不回归再全量开。

---

## 附：本稿复核记录（如实记）

- 本轮（2026-12-17）实读/实跑：`git branch --show-current`（develop）；`sed` 抽查 `workflow.mjs:69/193/380/407/413/435`、`workflowRunner.mjs:68-93/472/480/673/824/874/967/1727/1967/1970/2146/2152`、`persona/index.mjs:16/82/104/551`、`knowledgeLibraryStore.mjs:46-115`、`factGuard.mjs:159/262/271`、`chapterWrite.mjs:265/298`、`prose/index.mjs:8/38`、`collab.mjs:20/39/194`、`workflowDefinitions.mjs:156`、`importWrite.mjs:34/73`；`node -e` 读 `personas/xiaoman/memories.json`（34 条、7 kind）、`persona.json` 键、`MCP_TOOL_NAMES`（87，含 7 个 knowledge/ask/persona 相关名）；`ls knowledge-packs`（10 包）、`test/fixtures/knowledge-packs`（4 包）、`personas/`（仅 xiaoman）、`docs/workorders/active`（仅 README）、`docs/workorders/awaiting/agentic`（OS-318）；`docs/ARCH-MAP.md:24`（待办 1）；`docs/KNOWN-GAPS.md:44-70`；`docs/FEATURES.md:28-38`；`docs/number-anchors.json`（1670/167/24/35/9240/10500）。
- **未跑**：`npm test`、`node tools/acceptance/acceptance.mjs`、`arch:map:check`、`branch:check` 在本稿阶段未重跑（其结果来自既有台账 `docs/number-anchors.json` 与勘察/复核报告所述实跑）；本稿只写了一个新文件，未改任何其它文件。
- 本稿不写「已验收」；子单施工与验收按 `docs/workorders/COMMON-RULES.md` 与 `OS-318` 的六节格式各自立单。
