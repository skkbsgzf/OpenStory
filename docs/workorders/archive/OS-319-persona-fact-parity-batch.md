# OS-319 · 人格域升格为与事实域平级的超级公民（批次总单）

**状态：已验收**（批次总单；子单 OS-319a～e 全部验收通过，验收面按各子单标 agentic/ux/both；2026-12-18 主 agent 复核）
> 本行只用于待办统计，施工与验收结论由各子单按 [COMMON-RULES.md](../COMMON-RULES.md) 落，不在本单写验收结论。

来源：作者 2026-12-17 口径（规划底稿 [docs/plan/persona-fact-parity-batch.md](../../plan/persona-fact-parity-batch.md) §0 逐字引用）——
> 「Agent 人格本身可以挂载一个自己的知识库，等同于把一部分人格信息卸载下来，和知识库融合，设定好记忆归属、人格偏好，以及整体的工具调用，让模块耦合更密切」
> 「Agent 不只是一个浮于表面的 md，而是一个具备独立审美人格、有真实观点的人类艺术家人格」
> 「让 Agent 成为能够和 Fact 平级的超级公民」
> 痛点：「Fact 虽是超级公民，但主 Agent 有时直接读工具、绕过 Fact 直接成文；注入人格后应有更强的工具归属、知道自己想干嘛、按需调工具。」
> 作者已拍板：人格记忆迁移采用「以 Markdown 为源，旧 memories.json／taste／stance 保留只读兼容层（双读），先做加法」；本批范围＝**workflow ＋ knowledge-base 两面**；agentbar 对话 Agent 挂人格**留到下一批**。

一句话：把 Persona 从纯读注入卡升格为有数据域／写闭环／投影／图谱的一等域，并把工具归属从写死名单改为按人格声明翻译，收口主 Agent 绕过 Fact 直读直写的点。

---

## 0. 范围与边界

- 本单是批次总单，OS-319a～e 五张子单的施工内容、允许改动面、依赖、验收点与「不做」全部写在本文件；实际施工按子单依次在 `docs/workorders/active/` 各自回报，不另开平行总单。
- 数字锚一律以 `docs/number-anchors.json` 为准（本稿核对时：测试 1670 例／端点 167／manifest 24／门禁 35／app.js 现 9,240 行、上限 10,500），不在生成段手填。
- 所有行号为本单撰写前对 `develop` 工作树的实读结果（`grep -n`／`sed` 抽查），施工时如因前序子单位移，以符号名为准、行号只作定位参考。

---

## 1. 改造盘点表（绕过点 → 子单 → 改法）

来源：规划底稿 §1.2 的 B1～B11；本次撰写逐条 `grep -n` 复核了 `workflow.mjs`、`collab.mjs`、`workflowRunner.mjs`、`factGuard.mjs`、`chapterWrite.mjs` 的定位行。

| # | 位置（文件:行） | 现状 | 归属子单 | 改法（收口到哪里） |
|---|---|---|---|---|
| B1 | `src/api/handlers/workflow.mjs:69-81` `writeChapterWithBackup` | 本地 `mkdir`＋`.history` `copyFile`＋`atomicWriteFile`，不走规范通道 | OS-319b | 删本地实现，改调 `src/modules/prose/chapterWrite.mjs:265` 的 `writeChapterWithBackup`（带 `assertCarrierWrite`／`moduleOfPath:256`／`recordChange:298`／`pruneHistoryForFile`）；调用点 `workflow.mjs:385` 随之改 |
| B7 | `src/api/handlers/collab.mjs:20` import、`:194` 调用 | 批注改稿复用 B1 | OS-319b | 改调 `prose.write`／`chapterWrite.mjs:265` 的规范通道，与 B1 同一收口，不保留双份 |
| B2 | `src/api/handlers/workflow.mjs:193-202` `latestChapterBody` | `readdir(正文)` 按 `/^(\d{3,})-/` 取最大章号直读全文，不调 `loadFactContext`／`allowProseDirectRead` | OS-319b | `workflowRunner.mjs:380` 的 `readChapter` 改经 `factGuard.loadFactContext` 读侧闸；降级须 `allowProseDirectRead`（`factGuard.mjs:271`）并落盘留痕；读完后不再把 `*.透明交付.md` 当章文件 |
| B3 | `src/api/handlers/workflow.mjs:407-411` `readStorySource` | 直接 `readFile(join(root,'故事源',bookId+'.json'))`＋`JSON.parse` | OS-319b | 改为经 `fact.pack` 投影（`factGuard.buildFactPackView`，`factGuard.mjs:257`）／`fact.store` 句柄取，不再盘直读；写手 `read_story_facts`（`workflowRunner.mjs:962-977`）返回值带 `{source, access}` 收据 |
| B4 | `src/api/handlers/workflow.mjs:413-419` `writeTransparency` | `正文/<base>.透明交付.md` 直接 `atomicWriteFile`，无 `.history`／无 `recordChange`／不过 `assertCarrierWrite`；且文件名命中 `/^(\d{3,})-/` 被 `latestChapterBody:193` 与 `nextChapterFile:174` 计入 | OS-319b | 透明包二选一落盘（施工方择一并在回报写明）：甲＝`正文/.<base>.透明交付.md`（点前缀避开章号正则），乙＝`透明交付/<base>.md`（移出 `正文/`）；两种形态判据见 §3 验收点 4 B4；写入均走规范写通道，有 `.history` 与 `recordChange`；同步给 `latestChapterBody`／`nextChapterFile` 加排除与回归用例（断言落 `test/workflowRunner.test.mjs`，已在 allow） |
| B5 | `src/host/workflowRunner.mjs:68-93` `writeRecord` | 直接 `atomicWriteFile` 写 `.openstory/workflow/<bookId>.json`，无备份、无 changelog；调用点含 `:361/464/476/538/1844/1863/1870/1874/1893/1896/1954/2230` | OS-319b | 纳入规范写通道：写前快照／`.history` 备份＋`recordChange`（模块名按命名表），`atomicWriteFile` 只经协议层；不改变 `openstory.craft-workflow@1` 形状 |
| B6 | `src/modules/prose/factGuard.mjs` 整件 | 生产调用方为零（仅 `src/modules/prose/index.mjs:4` 转出与 `test/factGuard.test.mjs` 使用）；`PROSE_DIRECT_READS` 为内存数组（`:262`，上限 200） | OS-319b | 接入 workflow 读／写链：读侧 `loadFactContext`、降级 `allowProseDirectRead`；`PROSE_DIRECT_READS` 改持久队列落 `.openstory/log/正文/`（保留上限语义）；「已实现」判据以真实请求路径调用点为准（`grep` 可查） |
| B8 | `src/api/handlers/collab.mjs:39-43` `saveJson` | 直接 `mkdir`＋`atomicWriteFile` 写 `.openstory/collab/*.json`（asks/annotations/revisions/freezes），无 `.history`、无 `recordChange`；调用点 `:80/112/155/200/202/235` | OS-319b | 同 B5 收口：走规范写通道，`.history` 备份＋`recordChange`，保持原有文件形状 |
| B9 | `src/host/workflowDefinitions.mjs:156-159` | 写库内工作流定义有 `.history` 备份，但无 `recordChange`／changelog（`workflowDefinitionSave`，`workflow.mjs:570-586`） | OS-319b | 补 `recordChange`，与 B5／B8 同一写通道；`openstory-craft-workflow` 定义形状不动 |
| B10 | `src/modules/knowledge-base/knowledgeLibraryStore.mjs:46-74/99-110` | 机器级清单写前快照到 `knowledge/history/<opId>/`＋`atomicWriteFile`＋`knowledge/log/<yyyy-mm>.jsonl`；`normalizeKnowledgeLibraries` 按固定字段重建、未知字段一律丢（`:60-69`），无 `owner` 扩展口；`appendKnowledgeLog` 的 `actor` 硬编码 `'author'`（`:96`） | OS-319a（`owner` 字段）＋ OS-319b（`actor` 失真） | `knowledgeLibraries` 条目增可选 `owner`（缺省 `null`，`persona:<id>` 或 `workflow:<bookId>`），`normalizeKnowledgeLibraries` 保留 `owner`、其余未知字段照旧丢；`owner` 非 `persona:` 的库一律只读；`appendKnowledgeLog` 的 `actor` 允许由调用方传入（缺省仍 `'author'`）。全局参考库仍只读，不经此写路径写正文 |
| B11 | `src/modules/fact/fact/importWrite.mjs:73` | 不是绕过（有 `recordChange`），但 `actor` 硬编码 `'author'`，workflow 代写也记成 `'author'` | OS-319b | 允许调用方传入 `actor`（workflow 代写记 `workflow:<bookId>`／`workflow:<bookId>-S4` 等），缺省保持 `'author'`；不改 `fact.data/v3` 形状 |
| P1 | `src/host/workflowRunner.mjs:472/515/824` | 工具清单硬编码三数组（主编人格四把、主编知识库两把、写手工具面），人格不声明自己能调什么工具 | OS-319b | 新增 `persona.json` `tools[]`（`{name, defaultArgs, when, wants}`）＋纯函数 `src/host/workflowToolBelonging.mjs`：`角色基座 ∪ (人格声明 ∩ 宿主可用)`，交集外忽略并写透明包一行告警；写手基座不可被声明缩掉、写手仍无知识库工具 |
| P2 | `src/host/workflowRunner.mjs:480/537/692/962/2146/2152` | `persona.runtime` 为唯一读口，`personaCalls`／`knowledgeCalls` 只进内存 `record.transparency`，不落 changelog；`read_story_facts` 直读 `writers.readStorySource()`（B3） | OS-319a（读口）＋ OS-319b（收据＋落日志） | 读改经 `persona.shelf@1`（`query({owner, kind, q, limit})`），`recall_persona`／`recall_knowledge` 收同一 owner 过滤抽象；工具结果带 `{source, access, from}` 收据进 `calls` 并写 `recordChange`；`read_story_facts` 走 `fact.pack` 投影 |
| P3 | `personas/xiaoman/`（`persona.json`／`memories.json` 34 条／`voice.md`） | 仓根只读包，无写闭环、无库内位置、无 UI 投影、`NAMING_TABLE` 无 persona 行 | OS-319a（数据层）／OS-319d（投影） | L1 人格库落 `<库>/.openstory/persona/<id>/`（`memories/`、`taste/`、`stance/`、`study/`、`habits/` 下的 `.md`，front matter 为 `openstory-persona-doc@1`）；写只经 `persona.store@1`；旧 JSON 双读＋一次性迁移脚本；`NAMING_TABLE` 新增 `persona` 行；知识库工作台加「作家书桌」视图 |
| P4 | `src/host/workflowRunner.mjs:868-895`、`src/modules/craft/defaultWorkflow.mjs` | 写手与主编读完资料没有「她写过什么笔记」的落盘与透明包节 | OS-319c | `write_study_note` 工具只给主编面；写 `kind: study` 篇目（`owner: persona:<id>`、`runId`、`from` 指回所读篇目）；同 run 内可被 `recall_persona` 命中；透明包加「她写过什么笔记」节 |

### 1.1 人格域 vs 事实域对标表（目标态）

| 面 | Fact 域（现状） | Persona 域（本批之后） | 落地子单 |
|---|---|---|---|
| 能力声明 | `fact.store`／`fact.pack`／`fact.write`／`fact.domain`（`src/modules/fact/index.mjs:31-50`） | `persona.runtime@1`（保留）＋ `persona.store@1`／`persona.shelf@1`／`persona.domain`／`persona.graph` | 319a／319b |
| 写闭环 | `writeFactEntries`（`importWrite.mjs:30-93`）→ `writeFactFile`＋读回前后 `recordChange` | `src/modules/persona/personaStore.mjs`（新）：Markdown 篇目原子写＋`.history` 备份＋`recordChange`＋`revision` 递增 | 319a |
| 数据位置 | `<库>/故事源/<bookId>.json`（`fact.data/v3`）＋ `*.wiki.json` | `<库>/.openstory/persona/<id>/`（库内人格库）＋ 仓根 `personas/<id>/`（只读兜底） | 319a |
| 写通道 / 协议归属 | `factFileStore.writeFactFile`；`hostWrite.mjs` 唯一入口 | `persona.store` 经 `hostWrite`／`changelog` 协议层；`R-a` 只经 `src/protocol/capabilityImplementations.mjs` 登记 | 319a |
| 域句柄 | `fact.domain` | `persona.domain`：L0 身份区＋kind 目录＋归属（`owner`）校验 | 319a |
| 打包供给 | `fact.pack`（`buildFactPack`；`factGuard.buildFactPackView:257`） | `persona.shelf@1`：常驻卡＋按问召回＋按 owner 过滤 | 319b |
| 引擎 / 图谱 | `fact.engine`／`fact.enrich`；`factGraph` | `persona.runtime`（保留）／`persona.graph`：记忆↔立场↔习惯（`from`／`tags`）关联图 | 319a（graph 数据面）／319b（图谱读取） |
| 投影 | 故事源工作台 | 知识库工作台「作家书桌」视图（不新造第二套工作台） | 319d |
| 日志 | `.openstory/log/故事源/<yyyy-mm>.jsonl` | `.openstory/log/人格/<yyyy-mm>.jsonl`（模块名经 `LOG_MODULES`／`NAMING_TABLE`） | 319a |
| 历史 | `.history/<file>.bak-<stamp>`（每文件配额 50，`pruneHistoryForFile`） | 同机制复用 `pruneHistoryForFile` | 319a |
| 消费者 | workflow／prose／deduce／分析 | workflow 主编／写手（shelf）、知识库工作台（作家书桌）、备课包（只读）、透明包；对话 Agent 下一批 | 319b／319c／319d／319e |

---

## 2. 子单 OS-319a · 人格域数据层（验收面：agentic）

依赖：无。

允许改动面（allow）：
- `src/modules/persona/*`（新增 `personaStore.mjs`、迁移脚本、`index.mjs` 导出，只增不改 `openstory-persona@1` 原字段）
- `src/protocol/capabilityImplementations.mjs`（登记 `persona.store`／`persona.domain`／`persona.graph`；若新增协议层文件须登记 `src/protocol/README.md`）
- `src/modules/knowledge-base/knowledgeLibraryStore.mjs`（`owner` 字段，缺省 `null`）
- `public/views/registry.mjs`（`NAMING_TABLE` 新增 `persona` 行：`dir`／`logModule`／`contract`／`mcpPrefix`；manifest 显示名为权威）
- `test/personaStore.test.mjs`（新）、`test/knowledgeLibraryStore.test.mjs`（如有）
- `docs/ARCHITECTURE.md`、`docs/number-anchors.json`（收尾脚本回写面）

验收点（逐条可执行）：
1. 运行 `node --test test/personaStore.test.mjs` 全过，用例覆盖：写入一篇 `.md` 后 `.openstory/log/人格/<yyyy-mm>.jsonl` 出现一条 `recordChange` 记录；同文件 `.history` 有 `.bak-*` 备份；`revision` 递增；`owner` 与操作者声明不一致的写被拒收（返回错误码，不落盘）；缺 `owner` 或 `kind` 越界的篇目拒收。判据：该命令退出码 0 且 ≥ 上述 5 类断言各 1 例。
2. 旧数据双读：人格库未建／未迁移时，`persona.store.list` 能读到 `personas/xiaoman/memories.json` 的 34 条，且 `persona.json` 的 `taste[]`／`stance[]` 在书架读取时可见。判据：单测断言条目数 ＝ 34（＋ taste／stance 条数）。
3. 迁移一次性：跑迁移脚本后，Markdown 篇目数 ＝ 34 ＋ 原 `taste` 条数 ＋ 原 `stance` 条数；每条 front matter 含 `owner`／`kind`／`source`；旧文件改名为 `.legacy.json` 留档（原文件不删）；重复运行脚本幂等（第二次不新增篇目）。判据：单测跑两次脚本对目录计数。
4. 兼容：`normalizeKnowledgeLibraries` 对无 `owner` 字段的旧清单不报错且 `owner` 缺省为 `null`；带 `owner: 'persona:<id>'` 的条目保留；`owner` 非 `persona:` 前缀的库写路径仍拒收。判据：`test/knowledgeLibraryStore.test.mjs` 对应用例全过。
5. 门禁不回归：`npm test` 全绿（0 挂；跳过数与基线一致），`node tools/acceptance/acceptance.mjs` 35/0/0；协议归属门禁 S2.1／S2.4'／S2.7／S2.11 不红（新能力只经 `capabilityImplementations.mjs` 登记，无模块直引内核，`src/protocol/` 零转供叶）。判据：命令退出码与输出计数。
6. 迁移双读优先级：Markdown 已命中同 id 时以 Markdown 为准、旧 JSON 不再合并；仅「Markdown 无此 id」时补读旧条目。判据：单测构造同 id 两源返回 Markdown 版本。

不做：
- 不做 `shelf.query` 与工具归属翻译（归 319b）；不做 `write_study_note`（319c）；不做 UI 视图（319d）。
- 不改 `openstory-project@4`／`fact.data/v3`／`openstory-wiki-derived@2`／`.openstory-tmp-` 前缀；原 `openstory-persona@1` 字段不动，新格式只用新名 `openstory-persona-doc@1`／`openstory-persona-store@1`。
- 不删旧 `memories.json`／`persona.json`；不把全局参考知识库改成可写。

---

## 3. 子单 OS-319b · 人格书架、工具归属与 Fact 绕过收口（验收面：agentic）

依赖：319a。

允许改动面（allow）：
- `src/modules/persona/index.mjs`（shelf 读口、graph 读口）
- `src/host/workflowRunner.mjs`、`src/host/workflowToolBelonging.mjs`（新，纯函数翻译层）
- `src/api/handlers/workflow.mjs`、`src/api/handlers/collab.mjs`（改调用，收 B1／B7／B2／B3／B4 调用点）
- `src/host/workflowAgents.mjs`（透明包收据节；不新建「她翻过什么书」节——该节已存在，见 `:470`）
- `src/host/workflowDefinitions.mjs`（B9 补 `recordChange`）
- `src/modules/fact/fact/importWrite.mjs`（B11 可选 `actor`）
- `src/modules/knowledge-base/knowledgeLibraryStore.mjs`（B10 `actor` 可传）
- `personas/xiaoman/persona.json`（增 `shelf.*`、`tools[]`；`taste[i].when` 可选）
- `test/personaRuntime.test.mjs`、`test/workflowRunner.test.mjs`、`test/factGuard.test.mjs`、`test/workflowToolBelonging.test.mjs`（新）

验收点（逐条可执行）：
1. 工具归属翻译：`node --test test/workflowToolBelonging.test.mjs` 全过，覆盖：人格 `tools[]` 与宿主可用工具取交集生成 `toolManifest`；声明了宿主没有的工具被忽略并写透明包告警一行；宿主可用但声明里没有的工具加入告警不加进清单（除角色基座）；`WRITER_TOOL_NAMES` 不被 `tools[]` 缩掉。判据：命令退出码 0 且 ≥ 4 例。
2. 角色边界：`runWorkflow`（既有 `test/workflowRunner.test.mjs` 夹具下）主编 `toolManifest` 含 `recall_knowledge`、`read_knowledge`、`recall_persona`、`read_memory`；写手 `toolManifest` 不含任何知识库工具（`recall_knowledge`／`read_knowledge` 均不在）。判据：单测断言。
3. `read_story_facts` 改走 `fact.pack` 投影：单测断言返回结构来自 `buildFactPackView`（`src/modules/prose/factGuard.mjs:257`），且每条带 `{source, access}` 收据；代码中不再经 `writers.readStorySource()` 盘直读（`grep` 该符号在 `workflowRunner.mjs` 的生产调用为 0，或该函数本身改为经 `fact.store` 句柄）。判据：单测＋`grep -n` 输出贴回报。
4. Fact 绕过收口：
   - B1／B7：`src/api/handlers/workflow.mjs:69` 本地 `writeChapterWithBackup` 已删或改为直接调 `src/modules/prose/chapterWrite.mjs:265`；`collab.mjs:194` 走同一通道。`grep -n "function writeChapterWithBackup" src/api/handlers/workflow.mjs` 无本地实现（或只剩转调一行）。
   - B4：透明包写入后 `.history` 有 `.bak-*` 且 `.openstory/log/` 有 `recordChange`（diff 非空）。落盘形态由施工方在下列两种中择一，判据各写死：
     - 甲 `正文/.<base>.透明交付.md`（点前缀）：`test/workflowRunner.test.mjs` 夹具同时含 `正文/001-甲.md` 与 `正文/.001-甲.透明交付.md` 时，`latestChapterBody` 返回 `001-甲.md` 正文而非透明包，`nextChapterFile` 返回 `002-…`（透明包不计入章号）；`.history`／`recordChange` 落在 `正文/.001-甲.透明交付.md` 上。
     - 乙 `透明交付/<base>.md`（独立目录）：`正文/` 下无透明包文件；同夹具下 `latestChapterBody` 返回 `001-甲.md` 正文，`nextChapterFile` 返回 `002-…`；且 `.history`／`recordChange` 落在透明包对应文件上。
     两种形态都须在 `node --test test/workflowRunner.test.mjs` 有上述回归断言（断言文件已在 allow），并在回报 `CHANGED` 写明所选形态（甲或乙）。
   - B5／B8／B9：`writeRecord`、`collab.saveJson`、`workflowDefinitionSave` 后均可在对应日志目录查到 `recordChange` 记录，且写前有备份。
   - B10／B11：`appendKnowledgeLog` 与 `writeFactEntries` 的 `actor` 可由调用方传入；workflow 代写记录里 `actor` 不再写死 `'author'`。
   判据：`node --test test/workflowRunner.test.mjs test/factGuard.test.mjs` 全过＋贴出每条 `grep`／日志断言证据。
5. `factGuard` 接入读链：`src/modules/prose/factGuard.mjs` 的 `loadFactContext`／`allowProseDirectRead` 在 `src/host/workflowRunner.mjs` 或 `src/api/handlers/workflow.mjs` 有生产调用点（贴 `文件:行`）；调用 `allowProseDirectRead` 后 `.openstory/log/正文/` 可查到持久记录（非仅内存 `PROSE_DIRECT_READS`）。判据：单测＋贴调用点。
6. 书架统一：`recall_persona` 与 `recall_knowledge` 经同一 `persona.shelf@1` 的 `query({owner, kind, q, limit})` 抽象，缺省 owner 分别为 `persona:<id>` 与已启用全局库（`owner` 为 `null` 或 `workflow:<bookId>`）；`recall_persona` 结果按 owner 过滤，跨 owner 不泄漏。判据：`test/personaRuntime.test.mjs` 新用例全过。
7. 门禁：`npm test` 全绿、`node tools/acceptance/acceptance.mjs` 35/0/0；无 `public/app.js` 改动（本单不改前端）。判据：命令输出。

不做：
- 不给写手知识库工具；不做 `write_study_note`（319c）；不做 UI（319d）。
- 不自动给主编的 `recall_knowledge` 收窄题材库（G1 本作引用仍待立单，沿用 OS-318 遗留口径）。
- 不改 `.openstory/workflow/<bookId>.json` 的 `openstory.craft-workflow@1` 形状、不改 `collab` 文件形状、不改 `.openstory/persona/<id>/` 的 `openstory-persona-doc@1` 字段集。
- 不删既有 `workflowRunner`／`factGuard` 断言；行为变化以等价加强或显式说明处理（COMMON-RULES §2.1）。

---

## 4. 子单 OS-319c · 读书笔记／赏析／理论（`write_study_note`）（验收面：agentic）

依赖：319a、319b。

允许改动面（allow）：
- `src/modules/persona/index.mjs`（`study` kind 写口经 `persona.store`）
- `src/host/workflowRunner.mjs`（主编工具面加入 `write_study_note`、透明包笔记节）
- `src/host/workflowAgents.mjs`（透明包「她写过什么笔记」）
- `test/workflowStudyNote.test.mjs`（新）

验收点（逐条可执行）：
1. 工具边界：主编 `toolManifest` 含 `write_study_note`，写手 `toolManifest` 不含。判据：`test/workflowStudyNote.test.mjs` 断言。
2. 落盘：一次 run 内调用 `write_study_note` 后，`.openstory/persona/<id>/study/` 出现 `.md`，front matter 含 `owner: persona:<id>`、`kind: study`、`runId`、`from`（指向所读篇目/记忆 id）、`revision`；`.openstory/log/人格/` 有 `recordChange`。判据：单测断言。
3. 回流召回：同 run 内下一次 `recall_persona` 能命中该笔记（按 `kind: study` 或 `tags`）。判据：单测断言命中 id。
4. 透明包：`buildTransparencyMarkdown`（`src/host/workflowAgents.mjs:375`）产出含「她写过什么笔记」节（列标题＋`from`／要点）；排在「她翻过什么书」之后。判据：单测断言节标题与顺序。节的存在性分两种情况写死：
   - 「她翻过什么书」节在 `src/host/workflowAgents.mjs:470` 已存在（标题为 `### 她翻过什么书（知识库：主编查好书交给写手）`，紧跟「她怎么想的」之后），本单以该既有节为准定位插入点，不新造同名节；
   - 若 319b 施工后该节被改名或移位，则以 319b 落盘标题为准（319b 回报 `CHANGED` 写明）；若到本单开工时 `workflowAgents.mjs` 中该节不在（例如 319b 未合并），本单允许在 `workflowAgents.mjs`（已在 allow）自带该节的占位/降级渲染，并在回报里说明。不以前序子单是否建成该节作为验收阻塞条件。
5. 限幅：`write_study_note` 单次写有长度上限（正文截断并返回 `truncated: true` 或等价），`recall_persona` 返回摘要不超过既有 `PERSONA_LIMITS` 上限（不引入新阈值常量游离于 `PERSONA_LIMITS` 外）。判据：单测断言。
6. 门禁：`node --test test/workflowStudyNote.test.mjs` 全过；`npm test` 全绿。

不做：
- 不给写手 `write_study_note`；不做 `ask_knowledge` 类问答工具。
- 不自动建索引／装库；笔记只落 Markdown，不做向量化。
- 不做 UI 写笔记入口（319d 的「写笔记入口」只做既有 `persona.store` 调用壳）。

---

## 5. 子单 OS-319d · 作家书桌投影（验收面：both）

依赖：319a（读侧）＋ 319c（可选，视写笔记入口是否同批上）。

允许改动面（allow）：
- `public/views/knowledgeBaseViews.mjs` 或新 `public/views/personaDeskViews.mjs`
- `public/views/registry.mjs`（行为表登记 `TAB_REGISTRY`；`NAMING_TABLE` 若需补列）
- `public/views/knowledgeBaseController.mjs`
- `test/knowledgeBase*.test.mjs`／视图测试（`test/**` 内对应文件）
- `docs/ARCHITECTURE.md`、`docs/number-anchors.json`（若回写）

验收点（逐条可执行）：
1. `app.js` 零增长：`git diff public/app.js` 为空（行数增长为 0）；视图经 `TAB_REGISTRY`／manifest 投影进入。判据：命令输出。
2. 目录呈现：视图列出小满人格库篇目（迁移后 34 条 memory ＋ taste／stance 条数），按 `kind` 分组，每条显示 `owner` 与 `from` 来源。判据：视图单测或页面测试断言条数与分组。
3. 读一篇：点开篇目能读到 Markdown 正文（前 front matter 解析后的 body）。
4. 写笔记入口：调 `persona.store` 经端点写入 `study` kind（不直调 `store` 模块内部），写入后回到列表可见。
5. 窄栏自查：675px 与 420px 两档宽度无裁切、页签可横滚、正文不压成一字一行；截图留档（按 AGENTS 硬规则 19，用 `docs/UI-KIT.md` 与既有 `design-system` 令牌，只用 `--ui-fs-*`／`--ui-gap-*`，无裸 px、无 `--doc-*` 混用）。判据：截图＋自述档位。
6. 门禁：`node tools/acceptance/acceptance.mjs` 35/0/0（含 S2.12 前端无第二份页签清单）；`node --test` 相关视图测试全过。

不做：
- 不新造第二套知识库工作台、不另起清单文件；不把全局参考库做成可写。
- 不往 `localStorage`／`sessionStorage`／IndexedDB 存任何状态（AGENTS 硬规则 9）。
- 不做 agentbar 对话 Agent 的人格面板（下一批）。

---

## 6. 子单 OS-319e · 收尾与文档同步（验收面：agentic）

依赖：319a–319d。

允许改动面（allow）：
- 生成物：`docs/ARCH-MAP.md`、`docs/arch-map.html`、`docs/arch-map.json`（由 `npm run arch:map` 重算）
- 文档：`docs/FEATURES.md`、`README.md`、`AGENTS.md`（模块清单／能力句柄／日志模块名）、`docs/ARCHITECTURE.md`（由 `npm run arch:stats` 回写）
- `docs/number-anchors.json`、`docs/number-anchors` 相关回写命令产出
- `docs/workorders/BOARD.md`、`docs/workorders/HANDOFF.md` 及 `docs/workorders/active/` 下子单归档位（按验收面移 `awaiting/`／`archive/`）

验收点（逐条可执行）：
1. `npm test` 全绿（0 挂）。
2. `node tools/acceptance/acceptance.mjs` 35/0/0。
3. `node tools/arch-stats.mjs --check` 通过。
4. `node tools/number-anchors.mjs --check` 通过（若数字变动，先 `npm run arch:stats` 再 `node tools/number-anchors.mjs --write-docs`）。
5. `npm run arch:map:check` 通过；`docs/ARCH-MAP.md` 中 `persona` 消费者行不再显示「—」，待办计数与各子单归档状态一致。
6. `npm run branch:check` 通过。
7. `node tools/verify/verify-os172-e2e.mjs` 通过（隔离临时 daemon／库）。
8. `AGENTS.md` 模块清单与 `docs/ARCHITECTURE.md` 分层数字均由脚本回写、未手填；`docs/KNOWN-GAPS.md` 若仍有缺口如实列入。

不做：
- 不手填生成段数字；不删 `docs/plan/persona-fact-parity-batch.md`（规划快照不动）。
- 不把 `docs/workorders/` 带入 `main`（合并配方照 `AGENTS.md` 分支模型）。

---

## 7. 统一纪律（沿用 COMMON-RULES，全子单适用）

1. 测试一律用临时夹具库与临时 `LOCALAPPDATA` 注入；绝不碰作者真库（禁止任何本机盘符绝对路径进代码与测试）、不读真实用户目录、不连接／重启／杀掉 8807 上的常驻 daemon。
2. 不执行 git 写操作（提交由编排器做）；不动 `.zcode/`；临时探针用完必删。
3. 零 npm 依赖、零构建；不改 `package.json`（除非工单明确允许 `scripts`，本批不涉及）。
4. `public/app.js` 只减不增（行数上限锚 `docs/number-anchors.json` `appJs.maxLines`）；渲染函数一律进 `public/views/`。
5. 磁盘冻结格式不动：`openstory-project@4`、`fact.data/v3`、`openstory-wiki-derived@2`、`.openstory-tmp-` 前缀；人格新格式只用新名（`openstory-persona-doc@1`／`openstory-persona-store@1`）。
6. 边界四条与 `R-a`～`R-d`：内核实现只经 `src/protocol/capabilityImplementations.mjs` 登记；模块不直引内核；`src/protocol/` 零转供叶（新增文件须登记 `src/protocol/README.md`）；`src/services/` 不新增业务实现。
7. 命名与显示名单一真源：新增「人格」概念先改 `public/views/registry.mjs` 的 `NAMING_TABLE`；工单、日志模块名、库内目录名、显示名一致；清洁门禁（`tools/acceptance/cleanGates.mjs`）所查的带盘符绝对路径与谱系旧名不得写入文档。
8. 不在任何子单正文自行下验收结论；回报只用 `CHANGED / VERIFIED / LIMITATIONS`，「已实现」必须贴生产调用点 `文件:行`。
9. 收尾按序跑：`npm run arch:stats` → `node tools/number-anchors.mjs --write-docs`（或 `--check`）→ `node tools/acceptance/acceptance.mjs` → `npm run arch:map`；再跑 `git diff` 核对生成物。
10. 既有断言只许新增或等价加强；确需改断言须在回报中逐处说明理由。

---

## 8. 遗留（如实记）

1. **真跑未做**：本批次规划与工单撰写阶段未执行 `npm test`、`node tools/acceptance/acceptance.mjs`、`arch:stats --check`、`number-anchors --check`、`arch:map:check`、`branch:check`、隔离 E2E 与浏览器冒烟；数字来自既有 `docs/number-anchors.json` 台账。真模型下人格是否真按 `tools[]` 声明「想用才用」、笔记是否具体有用，待子单施工后真跑读稿（与 V12 人格真跑一并看）。
2. **agentbar 对话 Agent 挂人格**留到下一批（作者已拍板）；本批不动 `src/modules/agentbar/` 与对话 Agent 提示词。
3. **迁移双读的长期收敛待定**：旧 `memories.json`／`persona.json` 的 `taste`／`stance` 保留只读兼容层（双读），什么时候停读、旧文件何时可弃、双读冲突规则是否需要进一步收紧，本批不做结论；本批只确定「Markdown 为源、旧 JSON 只读不写、缺 id 时补读不合并」。
4. `docs/plan/persona-fact-parity-batch.md` 曾记载的 `docs/KNOWN-GAPS.md:44` 中「本作引用尚未实现」文案在源码中未见（规划稿复核更正 5），G1 本作引用仍待立单，不并入本批。
5. 规划稿提到的 `persona.graph`／`knowledge-packs` 题材包借阅等周边：本批只落 319a 的数据面与 319b 的读口，UI 图谱渲染与题材包挂接不在本单验收点内，如有需要另立后续单（不重复提单，一个根因只挂一张单）。

---

## 9. 验收记录 · OS-319a（主 agent，2026-12-17）

**结论：通过。** 施工方＝CodeBuddy CLI `hy4flash`（`tmp/dispatch-OS-319a.out.log`）。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. `node --test test/personaStore.test.mjs` 全过＋5 类断言 | 通过 | 6/6（`node --test` 输出）；`personaStore.mjs:179` atomicWriteFile、`:180` recordChange、`:135-142` backupBefore；`put` 写后日志 `.openstory/log/人格/<yyyy-mm>.jsonl` 有 create/update diff、`.history/*.bak-*`、revision 1→2；跨 owner／缺 owner／kind 越界分别回 `PERSONA_OWNER_MISMATCH`／`PERSONA_OWNER_MISSING`／`PERSONA_KIND_INVALID` 且零落盘 |
| 2. 双读 34＋taste＋stance | 通过 | `test/personaStore.test.mjs:124` 断言 memory 34、taste 23、stance 6（63 条）；`list` 未迁移时 `counts.legacy=63` |
| 3. 迁移一次性＋幂等 | 通过 | `test/personaStore.test.mjs:141`：written=63、`memories.json→memories.legacy.json`、`persona.json` 原样保留（不删）；二次运行 written=0/skipped=63；front matter 含 `owner/kind/source` |
| 4. `knowledgeLibraryStore` owner 兼容 | 通过 | `test/knowledgeLibraryStore.test.mjs` 4/4：旧清单 owner=null、`persona:xiaoman` 保留、未知字段丢弃、非 persona: 一律归一 null 且 `personaWriteAllowed=false` |
| 5. 门禁不回归 | 通过 | `npm test` **1680 / 1677 过 / 0 挂 / 3 跳过**；`acceptance` **35 过 / 0 挂 / 0 警**；`arch-stats --check` ✓、`number-anchors --check` ✓、`arch:map:check` ✓（主 agent 重算后）、`branch:check` ✓、`verify-ci-workflow` ✓、`verify-os172-e2e` 13/13 ✓、`api:doc --check` ✓ |
| 6. 双读优先级 | 通过 | `test/personaStore.test.mjs:178`：同 id 仅留 Markdown 版本、旧条目不合并 |

**能力登记**：`src/protocol/capabilityImplementations.mjs:57-61` 新增 `personaStore`／`personaDomain`／`personaGraph`；`src/modules/persona/index.mjs:551-567` 经 `personaCapability` 暴露；`module.manifest.json` 声明 `persona.store@1`／`persona.domain@1`／`persona.graph@1`；`NAMING_TABLE` 新增 `persona` 行（`dir:人格`、`logModule:人格`、`contract:null`、`mcpPrefix:null`）。`public/app.js` 零改动。

**复核备注（如实）**：
- 必要测试等价更新 3 处（已逐条看过）：`test/hostApi.test.mjs` 句柄快照＋3 键、`test/moduleActivation.test.mjs` 内核能力清单＋3 项、`test/naming.test.mjs` `LOG_MODULES_IN_USE` 加「人格」——均为新增登记，未放宽旧断言。
- 生成物回写超出 §2 字面 allow（`docs/API.md`／`docs/api.json`／`docs/ACCEPTANCE.md`／`docs/PUBLISHING.md`／`README.md`／`AGENTS.md` 由 `arch:stats`／`number-anchors --write-docs`／`api:doc` 产生，跟随能力声明与测试数变化）；已核 `api:doc --check` 通过、数字锚一致，予以接收。
- `persona.store.list`／`persona.graph` 已实现＋单测覆盖，尚无生产调用方（按分工 319b／319d 接线）；`put` 的生产调用方＝迁移脚本（`migrateLegacy.mjs:65`）与单测。319a 验收点不要求读口接线。
- `normalizeOwner` 只认 `persona:<id>`，其余（如 `work:<bookId>`）归一为 null——319b 若需 `work:<bookId>` 归属需按需放宽并补测。
- 施工方 LIMITATIONS 称 `arch:map:check` 曾红：主 agent 已跑 `npm run arch:map` 重算并核对 `arch:map:check` ✓。

---

## 10. 验收记录 · OS-319b（主 agent，2026-12-17）

**结论：通过。** 施工方＝CodeBuddy CLI `hy4flash`（`tmp/dispatch-OS-319b.out.log`）。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. 工具归属翻译 | 通过 | `node --test test/workflowToolBelonging.test.mjs` 5/5；纯函数 `src/host/workflowToolBelonging.mjs:36 translateToolBelonging`（交集＋告警两类码 `DECLARED_NOT_AVAILABLE`/`AVAILABLE_NOT_DECLARED`，基座先行永不被缩）；生产调用 `workflowRunner.mjs:725`（主编）、`:960`（写手）；告警进透明包 `workflowAgents.mjs`「工具归属」节＋`record.transparency.toolBelonging` |
| 2. 角色边界 | 通过 | `test/workflowRunner.test.mjs` 新例：主编清单含 `read_persona/recall_persona/read_memory/persona_stance/recall_knowledge/read_knowledge`；写手清单不含 `recall_knowledge`/`read_knowledge`、`read_story_facts` 在 |
| 3. `read_story_facts` 走 `fact.pack` | 通过 | `workflowRunner.mjs:1040-1070`：`fact.store` 句柄取 entries → `prose.write.buildFactPackView`（`workflowRunner.mjs:1051`）→ 返回 `{source:'fact.pack', access:'read', from:'read_story_facts', factPack, facts[]}`，每条 `facts` 带 `source/access`；`grep -n readStorySource src/host/workflowRunner.mjs` = 0 行（仅 `workflow.mjs:444` 保留经 `fact.store` 句柄的兼容读口，不再盘直读） |
| 4. Fact 绕过收口 | 通过 | B1/B7：`workflow.mjs:72-83` 本地实现已删→转调 `prose.write` 能力面 `writeChapterWithBackup`；`collab.mjs:65-69 writeProse` 同通道，`:220` 调用；B4：选**形态甲** `正文/.<base>.透明交付.md`（`workflow.mjs:462`）走 `prose.write`（:466），`test/workflowRunner.test.mjs` 回归断言 `latestChapterBody` 读 `001-甲.md` 正文、`nextChapterFile` 出 `002-`、`.history`＋`recordChange` 在透明包文件上；B5 `workflowRunner.mjs:103/113` writeRecord 备份＋recordChange；B8 `collab.mjs:42/58` saveJson 备份＋recordChange；B9 `workflowDefinitions.mjs:171`；B10 `knowledgeLibraryStore.mjs:107/115` actor 可传；B11 `importWrite.mjs:73` actor 可传（workflow.mjs:188/260 传 `workflow:<bookId>-S3/-S4`） |
| 5. `factGuard` 接入读链 | 通过（附注） | 生产调用：`workflow.mjs:223` `loadFactContext`、`workflow.mjs:93` `allowProseDirectRead`（经 `prose.write` 句柄）；降级后 `workflow.mjs:85-102 auditProseDirectRead` 追加 `.openstory/log/正文/` 持久记录（`prose-direct-read`＋caller），新例断言命中；`PROSE_DIRECT_READS` 本身仍为内存数组（见复核备注 1） |
| 6. 书架统一 | 通过 | `src/modules/persona/shelf.mjs` `query({owner,kind,q,limit})` 登记 `persona.shelf@1`（manifest＋`capabilityImplementations.mjs:62`）；`recall_knowledge` 调 `shelfHandle.query({owner:null, items:pool})`（`workflowRunner.mjs:600`），`recall_persona` 调 `shelfHandle.query({root,id,owner:'persona:<id>',...})`（`:777`）后过滤 own 命中；`test/personaRuntime.test.mjs` 新增 2 例（跨 owner 不泄漏／真实库 Markdown 篇目可召回） |
| 7. 门禁 | 通过 | `npm test` **1692 / 1689 过 / 0 挂 / 3 跳过**；验收 **35/0/0**；arch-stats ✓；number-anchors ✓；arch-map:check ✓；branch:check ✓；`git diff public/app.js` 为空；`api:doc --check` ✓（24 模块/167 端点） |

**复核备注（如实）**：
1. **规格冲突的处置**：派单 allow 面未列 `src/modules/prose/factGuard.mjs`，而验收点 5 原意是把 `PROSE_DIRECT_READS` 扩成持久队列。施工方选择未动 `factGuard.mjs`，在允许面内的 `workflow.mjs` 生产调用方把放行记录追加到 `.openstory/log/正文/`（append-only，新例断言）。**主 agent 裁定：接受**——「调用后可查到持久记录」的判据已满足，且事实记录在日志里可审计；`factGuard` 自身持久队列作为后续改进（不阻塞本单）。
2. **命名表 logModule 缺口**：`collab`（「协同」）与 `workflow`/`workflowDefinitions`（「创作流水线」）在 `NAMING_TABLE` 无 logModule 行，施工方用了模块级字面量常量（`COLLAB_LOG_MODULE`／`WORKFLOW_RECORD_LOG_MODULE`／`WORKFLOW_LOG_MODULE`）。`test/naming.test.mjs` 的 `module: '中文名'` 扫描未命中（字面量不在 `module:` 键位）且门禁绿；属既有命名表未覆盖的模块，**记为已知小账**，319d/319e 或后续补 `NAMING_TABLE` 行并改引 `LOG_MODULES`。
3. 生成物回写（`ARCHITECTURE.md`、`docs/number-anchors.json`（1692/202 文件）、`docs/API.md`、`docs/api.json`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`README.md`、`AGENTS.md`、`docs/ARCH-MAP.md`/`html`/`json`）由收尾脚本产生，已核一致，予以接收。
4. `persona.graph`／`persona.domain` 仍无生产调用方（graph 归 319d 投影、domain 由 `personaStore.put` 内部消费 `:150`）；`persona.shelf.query` 的 `owner:null` 匹配 `null/undefined/workflow:*` 的语义已由单测钉住。

---

## 11. 验收记录 · OS-319c（主 agent，2026-12-17）

**结论：通过。** 施工方＝CodeBuddy CLI `hy4flash`（`tmp/dispatch-OS-319c.out.log`）。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. 工具边界 | 通过 | `test/workflowStudyNote.test.mjs` 断言主编 `tools` 与 `toolManifest` 均含 `write_study_note`、写手两者都不含；`EDITOR_PERSONA_TOOL_NAMES` 加 `write_study_note`（`workflowRunner.mjs:508`）、writeStudyNoteTool 在 `personaToolsFor('editor')` 返回（`:871`，写手分支 `if (role !== 'editor') return [recallTool, memoryTool]` 不受影响）；工具描述按人格口吻、无硬阈值 |
| 2. 落盘 | 通过 | `workflowRunner.mjs:904` 经 `resolveCapability(root,'persona.store')` 句柄调 `put`（resolve 在 `:543`），不自写文件；测试读回 `.openstory/persona/xiaoman/study/study_<runTag>_001.md`，front matter 含 `owner: persona:xiaoman`/`kind: study`/`runId`/`from: [...]`/`revision: 1`；`.openstory/log/人格/` 有 `recordChange`（`"module":"人格"`） |
| 3. 回流召回 | 通过 | `workflowRunner.mjs:803` 用 `shelfHandle.query({owner:'persona:<id>', kind:'study', q, limit:50})` 取 study 命中，`:822-834` 合并去重、摘要裁到 `PERSONA_LIMITS.recallHit`（经 `handle.limits()` 句柄下发 `persona/index.mjs:570`）、去 `score`；同 run 第二次 `recall_persona` 命中刚写的 study id；`kind:'study'` 硬过滤生效；跨 owner 不泄漏（shelf 已保证）；原 `handle.recall` 命中照旧保留、`persona/index.mjs` 的 `recall` 签名未动 |
| 4. 透明包 | 通过 | `workflowAgents.mjs:494-501` 新增「### 她写过什么笔记」节（标题｜kind｜id｜rev｜file｜来自）；测试断言三节顺序：`她翻过什么书 < 她写过什么笔记 < 全篇定调`；`record.transparency.studyNotes` 汇总 `{id,title,kind,tags,from,revision,file}`（`workflowRunner.mjs:2404`） |
| 5. 限幅 | 通过 | 阈值全部复用 `PERSONA_LIMITS`（无宿主游离常量）：正文超 `PERSONA_LIMITS.section` 截断并返回 `truncated: true`、落盘正文 ≤ section 且带 `…` 尾注；摘要 ≤ `recallHit`；tags ≤ `tags`；条数 `recallMin/recallMax/recallDefault`；docId `study_<runId片段>_<序号>` 合法且同 run 两次写各自落盘未覆盖 |
| 6. 门禁 | 通过 | `node --test test/workflowStudyNote.test.mjs` 1/1；相关联测 73/73；`npm test` **1693 / 1690 过 / 0 挂 / 3 跳过**；验收 **35/0/0**；arch-stats ✓；number-anchors ✓（1693/35/167/203 文件）；arch-map:check ✓；branch:check ✓；`git diff public/app.js` 为空 |

**复核备注（如实）**：
1. 写手侧 `toolBelonging` 告警：`persona.json` 的 `tools[]` 加 `write_study_note` 后，写手（无此工具）的透明包「工具归属」节会多一条 `DECLARED_NOT_AVAILABLE: write_study_note` 告警（与 319b 中写手对 `read_persona`/`persona_stance`/`recall_knowledge`/`read_knowledge` 的既有告警同一机制、同一措辞「宿主没有」）。不阻塞、如实呈现；属 319b 翻译层对「角色可用集不同」与「宿主有无」共用同一条告警文案的粗糙处——后续可细分，不在本单改。
2. `resume` 复用同一 `record.runId` 时 `studyNoteSeq` 从 001 重新计数，会覆盖同名 docId 旧笔记（revision 递增、写前 `.history` 备份，不丢数据）——本单验收点只要求「同 run 多次写不互相覆盖」，已满足；跨 resume 的续写序号留后续优化。
3. 生成物回写（ARCHITECTURE/数字锚 1693·203/API.md·api.json/ACCEPTANCE/PUBLISHING/README/AGENTS/ARCH-MAP.*）由收尾脚本产生，已核一致，予以接收。

---

## 12. 验收记录 · OS-319d（主 agent，2026-12-18）

**结论：通过。** 施工方＝CodeBuddy CLI `hy4flash`（`tmp/dispatch-OS-319d.out.log`）。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. app.js 零增长 | 通过 | `git diff --numstat public/app.js` 为空；实测 9,240 行（上限 10,500，`number-anchors --check ✓`）。书桌视图走 `knowledgeBaseHtml` 内子视图（`public/views/knowledgeBaseViews.mjs:113-146`），未加 TAB_REGISTRY 顶层页签 |
| 2. 目录呈现 | 通过 | `test/knowledgeDesk.test.mjs` 4/4：纯视图断言分组顺序 `memory→taste→stance→study`、`data-kb-desk-kind`、`kb-desk-row` 行数、`owner: persona:xiaoman · 来自 m_family_3, m_work_2`；真 daemon HTTP `GET /api/knowledge/persona/desk` 回 `counts.memory=34 / taste=23 / stance=6`（双读旧 JSON）。视图→控制器→端点生产链：`knowledgeBaseViews.mjs:84,99` → `knowledgeBaseController.mjs:68` → `handlers.mjs:354` → `personaStore.list`（`:364`，`index.mjs:37` 经 `context.resolve('persona.store')` 注入） |
| 3. 读一篇 | 通过 | 视图断言点开后正文直显且无 `---` front matter（`knowledgeBaseViews.mjs:135`）；页面矩阵 `checksAfter` 正文长度>20；`GET desk` 条目自带已剥 front matter 的 body（`personaStore.list` 产出） |
| 4. 写笔记入口 | 通过 | 真 daemon `POST /api/knowledge/persona/note` 200、`revision=1`、落 `.openstory/persona/xiaoman/study/study_desk_*.md`，front matter 含 `owner: persona:xiaoman`/`kind: study`/`when: appreciation`，`.openstory/log/人格/*.jsonl` 有 `"module":"人格"` recordChange；回读 `counts.study=1` 且新 id 可见。写口＝`personaStore.put` 句柄（`handlers.mjs:398`，resolve 在 `index.mjs:37`），handler 不拼路径不写文件；前端保存 `knowledgeBaseController.mjs:90-115` 经 `/api/knowledge/persona/note` |
| 5. 窄栏自查 | 通过（附注） | 真实 Chromium：页面矩阵新增 `knowledge-base-desk`（1500/675/420，无横向溢出、无 console/pageerror、无失败请求），`page-browser-smoke --page knowledge-base-desk` 1/0/1 过，截图 `tmp/os319d-smoke/screenshots/knowledge-base-desk.png`（manifest 三视口 `scrollWidth===clientWidth`）。另核**嵌入态**（DSH 右栏场景，`?embed=1` 收掉宿主 Agent 列）：675px 阅读区 505px、420px 单栏 250px、正文 216px 可读、无溢出（截图 `tmp/os319d-desk-embed-675.png`／`-420.png`）。样式只加 `.kb-desk-*` 令牌规则（`public/index.html:3239-3250`，无裸 hex／裸 px 字号／`--doc-*`），S3.1/S3.4 绿 |
| 6. 门禁 | 通过 | `npm test` **1697 例 / 1694 过 / 0 挂 / 3 跳过**；`node tools/acceptance/acceptance.mjs` **35 过 / 0 挂 / 0 警**（含 S2.12）；`arch-stats --check ✓`、`number-anchors --check ✓`（1697/35/169/204 文件）、`arch:map:check ✓`、`api:doc --check ✓`（169/24） |

**复核备注（如实）**：
1. **新增 2 端点归 knowledge-base 模块独占**（模块独占 64→66；宿主 103 不变）：`knowledgePersonaDeskGet`（GET `/api/knowledge/persona/desk`）与 `knowledgePersonaNotePut`（POST `/api/knowledge/persona/note`），契约在 `src/api/contracts/knowledgeBase.mjs:93-104`；`module.manifest.json` 增 `optionalRequires: persona.store`（agent 内核停用后知识库工作台仍可用，缺句柄时两端点回 `PLUGIN_DEGRADED`，反证测试已覆盖）。因 optional 边计入 moduleGraph，`pluginGovernanceProjection`／`governanceViews` 的非底座边 39→40；`numberAnchors` 端点 167→169；`knowledgeConsumers` 14→16——均为等价计数同步，断言未放宽。
2. **窄栏实测口径**：AGENTS 硬规则 19 的窄面板指 DSH 右栏嵌入态（675/420）。嵌入态 675/420 两档布局干净；**独立浏览器**（非嵌入）在 675/420 时左侧 Agent 栏 228px 不自动收起（既有产品设计、全站所有页一致，非 319d 引入），文档元素无横向溢出、`#view` 宽度 447/192px，但桌面独立窗口窄于 ~700px 不是本产品承诺的窄面板场景——如实记录，不在本单改全局 Agent 栏行为。
3. **persona 专属错误码 HTTP 状态**：`PERSONA_DOC_ID_INVALID`／`PERSONA_KIND_INVALID`／`PERSONA_OWNER_MISMATCH`／`PERSONA_WRITE_FAILED` 未登记在 `src/host/http.mjs` 的 `STATUS_BY_CODE`（本单 allow 面外），落到 daemon 时 HTTP 500、错误信封与 code 正确；属既有码表缺口，记为已知小账（与 319b 的 `协同`／`创作流水线` 命名表小账同列，不阻塞）。
4. 生成物回写（ARCHITECTURE/数字锚 1697·204·169/API.md·api.json/ACCEPTANCE/PUBLISHING/README/AGENTS/ARCH-MAP.*/LEGACY-ITEMS）由收尾脚本产生，已核一致，予以接收。

---

## 13. 验收记录 · OS-319e（主 agent，2026-12-18）

**结论：通过。** 施工方＝CodeBuddy CLI `hy4flash`（`tmp/dispatch-OS-319e.out.log`）。

| 验收点 | 结论 | 证据 |
|---|---|---|
| 1. `npm test` 全绿 | 通过 | `npm test` → tests 1697 / pass 1694 / fail 0 / skipped 3（exit 0，主 agent 独立复跑） |
| 2. 验收门禁 35/0/0 | 通过 | `node tools/acceptance/acceptance.mjs` → 35 过 / 0 挂 / 0 警（S0 布局 · S1 Agentic · S2 可插拔 · S3 前端一致性 · S4 UX 层级 · S5 分发清洁） |
| 3. `arch-stats --check` | 通过 | `✓ ARCHITECTURE.md 生成段与实测一致（54 行数据）`；生成段未手填 |
| 4. `number-anchors --check` | 通过 | `✓ 数字锚一致：1697 例／门禁 35／端点 169／宿主域 0／app.js 9240≤10500 行` |
| 5. `arch:map:check` ＋ 消费者列 | 通过 | `✓ ARCH-MAP 与真源一致`；`docs/ARCH-MAP.md` 消费者列：`persona.runtime`=宿主；`persona.store`=knowledge-base、宿主；`persona.shelf`=宿主；`knowledge.retrieval`=knowledge-base；`persona.domain`=—、`persona.graph`=—（如实，未伪造）；另 `fact.store`/`prose.write`/`text.analyze` 等宿主实际 resolve 的能力均增「宿主」。两次重算逐字一致（消费者列稳定性由 `tools/arch-map/build.mjs:39-63` 的 `hostResolvedCapabilities` 静态扫描＋`:157-171` 的 `addConsumer` 去重保证） |
| 6. `branch:check` | 通过 | `✓ 特性目录覆盖模块清单（24/24 个 manifest id 登记）`／`✓ develop ⊃ main：工单与遗留台账只在这一侧` |
| 7. 隔离 E2E | 通过 | `node tools/verify/verify-os172-e2e.mjs` → 水浒 10/10＋新建/半成品 13/13，临时目录已清理（主 agent 独立复跑 exit 0） |
| 8. 文档同步＋缺口如实 | 通过 | `AGENTS.md` 169 端点／1697 例、十一分片＋workflow、`src/services/` 行与 R-d 一致；`README.md` 24 份 manifest（12/10/2）＋persona/、workflow/、十一分片；`docs/FEATURES.md` chapters 11、knowledge-base 16（补作家书桌）、persona 三行；`ARCHITECTURE.md` 手写段十一分片＋workflow；`docs/KNOWN-GAPS.md` 新增 G16（`persona.graph` 无生产消费者）、V13（真跑读稿未做），判定依据数字回写 1697；`docs/plan/persona-fact-parity-batch.md` 未动 |

**复核备注（如实）**：
1. **`tools/arch-map/build.mjs` 是本单唯一代码改动**（allow 面内）：消费者列从「只收 `requires`」改为「`requires` ∪ `optionalRequires` ∪ 宿主对 kernel 能力的静态 `resolve*Capability` 扫描」；`layerModel()` 的陈旧文案 `13 个工作台／8 个内核件／10 分片` 校正为 `12／10／11`。不执行模块代码、不写具体文件名（只写「宿主」），避免行号/改名噪声。
2. `persona.domain` 与 `persona.graph` 仍显示「—」是事实：`persona.domain` 由同内核 `personaStore.put` 内部消费（不跨模块）；`persona.graph` 尚无生产消费方——已登记 G16，不伪造消费者。
3. `tools/plugin-test/README.md:8` 仍写「13 个工作台」、`README.md` 顶部「内置技能 41＋套件 2」与货架行「31＋套件 2」不一致——两处为既有文案，不在本单 allow 面，未动，记已知小账。
4. 生成物回写（`docs/ARCH-MAP.md`/`arch-map.html`/`arch-map.json`）由 `npm run arch:map` 产生，已核一致，予以接收。
