# OpenStory 接口文档与模块使用手册（`openstory.api-doc/v1`）

> 本文件由 `tools/api-doc/build.mjs` 从契约、模块 manifest 与测试**生成**，请勿手改。
> 重算 `npm run api:doc`；比对 `npm run api:doc -- --check`（验收门禁 S2.13 盯漂移）。

> 配套：[`ARCH-MAP.md`](ARCH-MAP.md)（分层全景与各模块完备度）、[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（未做/未验的缺口）、[`ARCHITECTURE.md`](../ARCHITECTURE.md)（分层职责）。

- 生成时间：2026-12-23T09:35:08.783Z
- 规模：25 个模块（13 工作台 / 10 内核件 / 2 宿主组合面）· 171 个契约端点（模块独占 68 ＋ 宿主 103）
- 测试覆盖：156/171 个端点的路径在 `test/**` 里被真实调用（15 个未见调用，见文末「未覆盖端点」）
- 运行时实测：152/152 个端点接通且错误信封合规（最近探测 2026-12-10T08:42:02.899Z，见文末「运行时实测」）

## 怎么用这份文档

| 你是 | 从这里读 |
|---|---|
| 外部 agent | 直接解析 [`api.json`](api.json)：`modules[].endpoints` 给出归属，`endpoints[]` 给出方法/路径/请求/响应/错误码 |
| 人（使用者） | 读每节的「怎么用」：页面入口、设置项、端点示例 |
| 人（维护者） | 看每节的「完成度」与文末「未覆盖端点」；缺口一律记在 [`KNOWN-GAPS.md`](KNOWN-GAPS.md) |

**调用约定**：所有端点都在 `127.0.0.1:8807`，带库的请求必须带 `root`（库根绝对路径）；失败统一 `{ ok:false, error:{ code, message, details? } }`。

```bash
curl "http://127.0.0.1:8807/api/health"
curl "http://127.0.0.1:8807/api/chapters?root=/path/to/library"
```

## 工作台：分析（`analysis`）

分析工作台：章节统计/节奏/情绪/文风/AI 味界面，消费 text.analyze@1 内核能力（真源在 src/modules/text/，public/analysis.mjs 仅为浏览器转供叶）。停用＝右栏分析入口消失、扮演的 AI 味闸跳过、MCP 分析工具回 MODULE_DISABLED；稿件与卡片级勾选全部保留。两层插拔各存各键：卡片级 ui-state analyzeEnabled（右栏里勾哪几张卡）与本模块级 modules.enabled.analysis（整个工作面开关）并存，互不覆盖。

- 角色：workbench
- 页面：分析（`analysis`）
- 放置位：right/analysis（order 10）
- 依赖：`text.analyze@1`
- 设置：分析没有独立的可调参数：右栏勾哪几张卡片在右栏里直接勾（ui-state analyzeEnabled），去 AI 味阈值随扮演的改写闸走。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_本模块没有独占端点。_

## 工作台：产物（`artifacts`）

产物与版本中心（OS-257）：全库文本产物＋版本链（changelog diff 与 .history 档合并）＋最近修改。独占 artifactsGet/artifactsFile/artifactsRecent；停用后页签消失、端点回 MODULE_DISABLED。只读盘点，无写盘副作用。

- 角色：workbench
- 页面：产物（`artifacts`）
- 放置位：tab/artifacts（order 10）
- 依赖：`storage.roots@1`、`storage.inventory@1`
- 设置：产物与版本是只读的版本中心：字数按小说软件口径（标点算、空白不算），恢复版本会先自动备份当前内容。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `artifactsFile` | GET | `/api/artifacts/file` | — | HTTP 400 `INVALID_ENTRY` |
| `artifactsGet` | GET | `/api/artifacts` | ✓ | HTTP 200 |
| `artifactsRecent` | GET | `/api/artifacts/recent` | — | HTTP 200 |

## 工作台：故事（`chapters`）

故事工作台（原「正文」）：独占 chapterGet / chapterPut / chaptersGet / chaptersCreate / chaptersRename / chapterDelete / composeGet / draftGet。changeLog* 属宿主的跨模块修改痕迹（OS-89 立宪），不归本模块。剧本↔fact 互转（scriptToFact/scriptFromFact）也已并入——剧本不再独立成模块，写进 正文/ 由内容识别。composeGet（OS-265 备课包）只是 prose.compose@1 的 HTTP 适配，不直引内核内部。写入必经 writeChapterWithBackup（原子写＋.history＋修改痕迹），编辑/研究可改，不另设批准动作。

- 角色：workbench
- 页面：故事（`chapters`）
- 放置位：tab/chapters（order 20）
- 依赖：`prose.write@1`、`prose.compose@1`、`prose.render@1`、`fact.store@3`
- 设置：章节在「正文」页签里写，落盘与版本历史走同一条写协议；停用只收起工作面，不改动已有稿件。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `chapterDelete` | DELETE | `/api/chapter` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `chapterGet` | GET | `/api/chapter` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `chapterPut` | PUT | `/api/chapter` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `chaptersCreate` | POST | `/api/chapters` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `chaptersGet` | GET | `/api/chapters` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `chaptersRename` | POST | `/api/chapters/rename` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `composeGet` | GET | `/api/compose` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `draftGet` | GET | `/api/draft` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `proseRender` | POST | `/api/prose/render` | ✓ | 未探测 |
| `scriptFromFact` | POST | `/api/script/from-fact` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `scriptToFact` | POST | `/api/script/to-fact` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：导入导出（`exchange`）

导入导出工作面（G7 NovelPedia 薄适配器）：pedia/v1 ↔ fact.data/v3 只做字段映射，写一律走 factEntriesImport 抽出的同一写入函数（不新开写口）。独占 exchangeImport / exchangeExport；停用时两端点回 MODULE_DISABLED、宿主顶栏的「导入 / 导出」动作消失。导出可选存到库内「导入导出/」，走宿主写协议。

- 角色：workbench
- 页面：导入导出（`exchange`）
- 放置位：host-actions/exchange（order 10）
- 依赖：`fact.store@3`、`fact.domain@1`、`storage.roots@1`、`prose.write@1`
- 设置：导入导出没有可调参数：入口在顶栏库面板的「导入 / 导出」，格式固定 pedia/v1 与 JSONL；字段映射按 ADR 0001 附录 A，不在此处另配。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `exchangeExport` | POST | `/api/exchange/export` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `exchangeImport` | POST | `/api/exchange/import` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：习惯（`habits`）

写作习惯工作面（习惯/habits.json 专页）：正向惯用词/公式＋负向禁用词/句式/修辞。独占 habitsGet/habitsPut；停用后习惯页签消失、两端点回 MODULE_DISABLED，且写入前的习惯 lint 与 Agent 系统提示词注入都经宿主模块钩子跳过——习惯表本身不删，重新启用即恢复。

- 角色：workbench
- 页面：习惯（`habits`）
- 放置位：tab/habits（order 70）
- 依赖：`text.analyze@1`
- 设置：习惯在库的「习惯」页签里直接编辑（真源是库内 习惯/habits.json）；Agent 成文与右栏分析都读同一份，这里不放第二份输入框。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `habitsGet` | GET | `/api/habits` | ✓ | HTTP 200 |
| `habitsPut` | PUT | `/api/habits` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：生图与识图（`imagegen`）

生图/识图工作面：ComfyUI 与 OpenAI 兼容生图、DSH 识图。独占端点随停用失效；设置里的生图/识图配置区与生成入口一并隐去，已存的配置值不删。生图/识图的真配置在本机 agent-config.json（settings.image / settings.vision），本模块只报「配置在哪」，不再放第二份输入框（OS-146：界面上的每个设置项必须有真实消费者）。写世界书条目的参考图端点归世界书模块（OS-195a：端点分派，不跨模块 import）。

- 角色：workbench
- 页面：生图与识图（`imagegen`）
- 放置位：settings/imagegen（order 10）
- 依赖：`deduce.engine@1`、`media.generate@1`、`media.describe@1`
- 设置：端点、模型、key 与开关都在「设置 · 引擎与存储 · 对话模型与运行时」的生图区里配（真源是本机 agent-config.json）；配好并测试可达后，推演里就能直接生成场景图。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `deduceImage` | POST | `/api/deduce/image` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `visionDescribe` | POST | `/api/vision/describe` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：知识库（`knowledge`）

知识库连接（WeKnora/embedding）：路由、适配与健康三件套。独占端点随停用失效；设置「引擎与存储」里的知识库连接配置区隐去，本机 kb-config 不删。连接参数的真源是本机 kb-config.json（经 /api/kb/config 读写，密钥只回掩码），本模块只报「配置在哪」，不再放第二份输入框（OS-146）。Agent 输入条上的「知识链」灯泡不属于本模块。

- 角色：workbench
- 页面：知识库（`knowledge`）
- 放置位：settings/knowledge（order 20）
- 依赖：`agent.runtime@1`
- 设置：服务地址、API Key、Space ID 与分库映射都在「设置 · 引擎与存储 · 知识库」里配（真源是本机 kb-config.json，密钥只回掩码）。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `kbConfigGet` | GET | `/api/kb/config` | ✓ | HTTP 200 |
| `kbConfigPut` | PUT | `/api/kb/config` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `kbStatusGet` | GET | `/api/kb/status` | ✓ | HTTP 200 |
| `kbTest` | POST | `/api/kb/test` | ✓ | HTTP 200 |

## 工作台：知识库（`knowledge-base`）

全局参考文档库的登记、分类目录、Markdown 阅读、RAG 搜索与索引状态工作台。不是 Wiki；源文档只读。

- 角色：workbench
- 页面：知识库（`knowledge-base`）
- 放置位：tab/knowledge-base（order 25）、host-actions/knowledge-base（order 10）
- 依赖：`base.write@1`
- 可选依赖：`knowledge.retrieval@1`、`persona.store@1`
- 设置：服务地址与凭据仍在「设置 · 引擎与存储 · 知识库连接」；这里管理跨项目知识库资产。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `knowledgeAsk` | POST | `/api/knowledge/ask` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeDocumentGet` | GET | `/api/knowledge/document` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeDocumentsGet` | GET | `/api/knowledge/documents` | ✓ | HTTP 200 |
| `knowledgeGraphGet` | GET | `/api/knowledge/graph` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeIndexStatusGet` | GET | `/api/knowledge/index/status` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeIndexSync` | POST | `/api/knowledge/index/sync` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeLibrariesGet` | GET | `/api/knowledge/libraries` | ✓ | HTTP 200 |
| `knowledgeLibraryCreate` | POST | `/api/knowledge/library/create` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeLibraryCustomizationPut` | PUT | `/api/knowledge/library/customization` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeLibraryPreview` | POST | `/api/knowledge/library/preview` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeLibraryRegister` | POST | `/api/knowledge/library/register` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgeLibraryStatePut` | PUT | `/api/knowledge/library/state` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgePackInstall` | POST | `/api/knowledge/pack/install` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `knowledgePersonaDeskGet` | GET | `/api/knowledge/persona/desk` | ✓ | 未探测 |
| `knowledgePersonaNotePut` | POST | `/api/knowledge/persona/note` | ✓ | 未探测 |
| `knowledgeSearch` | POST | `/api/knowledge/search` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：方案（`plan`）

方案交付件：逐节方案＋批次修改＋历史记录（openstory.plan-deliverable@1）。独立插件：创作流水线把每次 run 产生的逐节方案经 planWrite 写入 方案/<bookId>/（sections/、batches/、index.json），同一节内容未变不重写、只记变更批次；预览/版本链/恢复复用产物中心。停用只收起写入与端点，文件保留。

- 角色：workbench
- 页面：方案（`plan`）
- 放置位：tab/plan（order 25）
- 依赖：`prose.write@1`
- 设置：方案交付件是生成物：内容由创作流水线按节写入，不在这里手改；预览与历史版本看产物中心。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `planList` | GET | `/api/plan` | — | 未探测 |
| `planWrite` | POST | `/api/plan/write` | — | 未探测 |

## 工作台：扮演（`roleplay`）

扮演工作面：独占 deduce*/roleplay* 会话与推演端点（含 session/turn/settle/branch/assets/promote/export 等）；deduceImage 归生图模块，不在此列。扮演/ 目录只存会话、素材与导出，页签「扮演」由视图驱动。

- 角色：workbench
- 页面：扮演（`roleplay`）
- 放置位：tab/roleplay（order 80）
- 依赖：`deduce.engine@1`、`fact.store@3`、`prose.write@1`、`text.analyze@1`
- 设置：会话状态落库内「扮演/」，模型与运行时在「设置 · 引擎与存储」里配；停用保留全部会话与素材。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `deduceArchive` | POST | `/api/deduce/archive` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceAssetFile` | GET | `/api/deduce/asset` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceAssetPut` | PUT | `/api/deduce/asset` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceAssets` | GET | `/api/deduce/assets` | ✓ | HTTP 200 |
| `deduceBranch` | POST | `/api/deduce/branch` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceExport` | POST | `/api/deduce/export` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceOpeningGet` | GET | `/api/deduce/opening` | ✓ | HTTP 200 |
| `deducePendingSettle` | POST | `/api/deduce/pending` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deducePresent` | POST | `/api/deduce/present` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deducePromote` | POST | `/api/deduce/promote` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceSessionGet` | GET | `/api/deduce/session` | ✓ | HTTP 200 |
| `deduceSessionManage` | POST | `/api/deduce/session/manage` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceSessionPut` | PUT | `/api/deduce/session` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceSessionsGet` | GET | `/api/deduce/sessions` | ✓ | HTTP 200 |
| `deduceSettle` | POST | `/api/deduce/settle` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `deduceTurn` | POST | `/api/deduce/turn` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `roleplayOpeningGet` | POST | `/api/roleplay/opening` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `roleplayTurn` | POST | `/api/roleplay/turn` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 工作台：故事源（`storysource`）

故事源工作面（故事源目录承载的 Fact 链可视化：章→段→条目、表格、溯源、图表）。没有独占端点——它读的都是宿主共享的 fact 读端点（factCurveGet／factEntriesGet／factBooksGet 等），停用后这些端点照常 200（世界书侧仍在用）；停用时故事源页签消失、右栏分析入口里的故事源形态不再露出，数据与条目不删。

- 角色：workbench
- 页面：故事源（`storysource`）
- 放置位：tab/storysource（order 60）
- 依赖：`fact.store@3`、`fact.enrich@1`
- 设置：故事源没有可调参数：它是故事源条目与 fact 链的可视化读面；条目从扮演与导入产生，分析卡片在正文右栏里勾。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_本模块没有独占端点。_

## 工作台：创作流水线（`workflow`）

创作流水线工作面：作者只填「想法／人物名／梗」，agent 在受控 loop 里自产 S0–S6；不设创作阈值，闸只做遵循度复核，产出非空即通过。端点与编排归宿主（workflowStart/Get/Cancel，要写 brief/故事源/正文），本模块只提供面板与进度投影。

- 角色：workbench
- 页面：创作流水线（`workflow`）
- 放置位：tab/workflow（order 75）
- 依赖：`craft.workflow@1`
- 设置：创作面板只收「故事想法／人物名／梗」；流程不看字数、不设阈值，只计产出与遵循度。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_本模块没有独占端点。_

## 工作台：世界书（`worldbook`）

世界书工作面：独占 referenceGet / referenceGraphGet / referenceNoteGet / referenceNotePut / referenceAssetGet / referenceAbsorb / referenceImageGenerate（条目写入与设定图端点，OS-195a 从生图模块收回，走端点分派；referenceNotePut 是 OS-211 起的专用写端点，复用 prose.writeChapterWithBackup）。fact 读端点为共享通道，如实登记但不随本模块启停。显示名、页签名、磁盘目录与日志模块名统一为世界书。OS-346：词条模板（人物/场景/道具/事件/设定）——结构化 frontmatter（别名/身份/地点/首次出场拍）＋固定正文骨架，索引按 kind 可查；流水线与工具按同一模板写词条，不各写各的。

- 角色：workbench
- 页面：世界书（`worldbook`）
- 放置位：tab/worldbook（order 30）
- 依赖：`fact.store@3`、`media.generate@1`、`agent.runtime@1`
- 设置：条目写在「世界书/」，旧库目录已在开库时一次性升级；停用只收起工作面，不删除条目。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |
|---|---|---|---|---|
| `referenceAbsorb` | POST | `/api/reference/absorb` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `referenceAssetGet` | GET | `/api/reference/asset` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `referenceFromFact` | POST | `/api/reference/from-fact` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `referenceGet` | GET | `/api/reference` | ✓ | HTTP 200 |
| `referenceGraphGet` | GET | `/api/reference/graph` | ✓ | HTTP 200 |
| `referenceImageGenerate` | POST | `/api/reference/image` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `referenceNoteGet` | GET | `/api/reference/note` | ✓ | HTTP 400 `INVALID_ENTRY` |
| `referenceNotePut` | PUT | `/api/reference/note` | ✓ | HTTP 400 `INVALID_ENTRY` |

## 内核件：Agent 运行时（`agent-runtime`）

内置内核件：模型配置、凭据掩码、对话探测与 DSH stdio 调用；不拥有界面或端点。

- 角色：kernel
- 提供能力：`agent.runtime@1`
- 依赖：`base.write@1`、`base.contract@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：创作流水线内核（`craft`）

内置内核件：创作 workflow 的阶段定义、形式/创作双维打分、自修判据与 stale 判定（纯函数零 I/O）。不占端点或页签；死线只计分不拦路（ADR 0004），由 workflow 工作台经 craft.workflow@1 消费。

- 角色：kernel
- 提供能力：`craft.workflow@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：推演引擎（`deduce`）

内置内核件：确定性 2d6、局面卡与候选生成通过 deduce.engine@1 供扮演工作台消费；不占端点或页签，启停由能力图与活跃消费者推导。

- 角色：kernel
- 提供能力：`deduce.engine@1`
- 依赖：`base.naming@1`、`fact.store@3`、`fact.pack@1`、`agent.runtime@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：事实内核（`fact`）

故事源事实仓储、事实包投影与只读富化的唯一能力供给者；fact.data/v3 与 wiki 派生格式不随插件装卸改变。

- 角色：kernel
- 提供能力：`fact.store@3`、`fact.pack@1`、`fact.enrich@1`、`fact.engine@1`、`fact.books@1`、`fact.write@1`、`fact.domain@1`、`fact.increment@1`、`fact.design@1`
- 依赖：`base.write@1`、`base.naming@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：知识检索运行时内核（`knowledge-runtime`）

HyperGraphRAG 固定提交运行时、JSONL sidecar 与知识库索引原子发布。

- 角色：kernel
- 提供能力：`knowledge.retrieval@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：媒体引擎（`media`）

内置内核件：OpenAI/ComfyUI 生图与 DSH 识图执行；识图调用端口由宿主显式注入，不反向依赖 agent.runtime。

- 角色：kernel
- 提供能力：`media.generate@1`、`media.describe@1`
- 依赖：`base.contract@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：作家人格内核（`persona`）

作家人格包（personas/<id>/）的装载与读取：核心卡、声音卡、记忆召回、判断台与分节展开（纯读、零依赖、确定性）。不占端点或页签；由创作 workflow 经 persona.runtime@1 消费。

- 角色：kernel
- 提供能力：`persona.runtime@1`、`persona.store@1`、`persona.domain@1`、`persona.graph@1`、`persona.shelf@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：正文内核（`prose`）

正文与剧本共用的章节命名、列举、保号改名、非破坏删除及带备份与修改痕迹的写协议。

- 角色：kernel
- 提供能力：`prose.write@1`、`prose.compose@1`、`prose.render@1`
- 依赖：`base.write@1`、`base.naming@1`、`fact.store@3`、`fact.pack@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：存储内核（`storage`）

库根、本机院子、库清单与建库骨架的唯一能力供给者；路径防逃逸与物理写管道仍归底座。

- 角色：kernel
- 提供能力：`storage.roots@1`、`library.list@1`、`storage.scaffold@1`、`storage.inventory@1`
- 依赖：`base.write@1`、`base.naming@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 内核件：文本内核（`text`）

确定性文本分析唯一内核件：章节统计、节奏、情绪、文风、AI 味与可定位问题清单；不依赖工作台、DOM、存储或第三方包。

- 角色：kernel
- 提供能力：`text.analyze@1`
- 依赖：`base.naming@1`
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_

## 宿主组合面：Agent 栏（`agentbar`）

宿主组合面登记：Agent 栏消费 Agent 存储与上游通道；端点由 system/agent 域提供，不随工作台启停。后续拆为 agent.runtime 内核件与栏宿主面，零独占端点、零页签。

- 角色：host-composition
- 依赖：`agent.runtime@1`、`storage.roots@1`、`fact.store@3`
- 设置：宿主域实现：Agent 栏是宿主自带对话面，模型与运行时在「设置 · 引擎与存储」里配；这里只作为 src/modules/ 清单登记。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_本模块没有独占端点。_

## 宿主组合面：库管理（`library`）

宿主组合面登记：库管理消费建库骨架、原稿导入与 OpenStory 自持 libraries.json，不随工作台启停。后续拆为 storage 内核件与库管理宿主面，零页签。

- 角色：host-composition
- 依赖：`storage.roots@1`、`library.list@1`、`storage.scaffold@1`、`fact.store@3`
- 设置：宿主域实现：库清单在 %LOCALAPPDATA%/OpenStory/libraries.json；旧版桌面端清单不再导入，也不会被写回。
- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）

_本模块没有独占端点。_

## 端点详情

按 endpointId 字典序。请求/响应字段来自契约的扁平形状表；`?` 结尾表示可选。

### `agentCardAdopt`

`POST /api/agent/cards/adopt` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.card` | 对象 |
| `response.chars` | 整数 |
| `response.ok` | 任意值 |
| `response.savedAt` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`REVISION_MISMATCH`、`WRITE_PROTOCOL_IO_FAILED`

### `agentCardCreate`

`POST /api/agent/cards` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.file` | 字符串 |
| `request.body.note` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串 |
| `request.body.text` | 字符串 |
| `response.card` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`

### `agentCardReject`

`POST /api/agent/cards/reject` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串 |
| `response.card` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`

### `agentChat`

`POST /api/agent/chat` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.content` | 字符串 |
| `request.body.ephemeral` | 布尔（可选） |
| `request.body.model` | 字符串（可选） |
| `request.body.newSession` | 布尔（可选） |
| `request.body.phase` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.stream` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`AGENT_NOT_CONFIGURED`、`AGENT_UPSTREAM_ERROR`

### `agentConfigGet`

`GET /api/agent/config` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.apiKeyMasked` | 字符串（可选） |
| `response.configPath` | 字符串 |
| `response.configured` | 布尔 |
| `response.endpoint` | 字符串（可选） |
| `response.model` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.runtime` | 字符串（可选） |

### `agentConfigPut`

`PUT /api/agent/config` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.apiKey` | 字符串（可选） |
| `request.body.chineseReasoning` | 布尔（可选） |
| `request.body.endpoint` | 字符串（可选） |
| `request.body.model` | 字符串（可选） |
| `request.body.reasoningEffort` | 字符串（可选） |
| `request.body.runtime` | 字符串（可选） |
| `response.apiKeyMasked` | 字符串（可选） |
| `response.chineseReasoning` | 布尔 |
| `response.configPath` | 字符串 |
| `response.configured` | 布尔 |
| `response.endpoint` | 字符串（可选） |
| `response.model` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.reasoningEffort` | 字符串（可选） |
| `response.runtime` | 字符串（可选） |

错误码：`INVALID_ENTRY`

### `agentDshModelsGet`

`GET /api/agent/dsh/models` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.profile` | 字符串（可选） |
| `response.models` | 数组 |
| `response.ok` | 任意值 |

### `agentPicksGet`

`GET /api/agent-picks` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.explicit` | 布尔 |
| `response.ok` | 任意值 |
| `response.picks` | 对象（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `agentPicksPut`

`PUT /api/agent-picks` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.methods` | 数组 |
| `request.body.root` | 字符串 |
| `request.body.style` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.picks` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `agentRuntimePut`

`PUT /api/agent/runtime` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串（可选） |
| `response.active` | 字符串（可选） |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`、`AGENT_RUNTIME_FIXTURE`

### `agentRuntimeSetup`

`POST /api/agent/runtime/setup` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.runtimeTarball` | 字符串（可选） |
| `response.message` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.state` | 字符串 |
| `response.steps` | 数组 |

错误码：`INVALID_ENTRY`

### `agentRuntimesGet`

`GET /api/agent/runtimes` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.active` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.runtimes` | 数组 |
| `response.userDir` | 字符串（可选） |

### `agentSessionCreate`

`POST /api/agent/sessions` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`

### `agentSessionDelete`

`DELETE /api/agent/session` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串 |
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`NOT_FOUND`

### `agentSessionGet`

`GET /api/agent/session` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串 |
| `request.query.root` | 字符串 |
| `response.items` | 数组 |
| `response.ok` | 任意值 |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`NOT_FOUND`

### `agentSessionRename`

`POST /api/agent/session/rename` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串 |
| `response.ok` | 任意值 |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`

### `agentSessions`

`GET /api/agent/sessions` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.sessions` | 数组 |

错误码：`NO_LIBRARY`

### `analysisRun`

`POST /api/analysis/run` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapter` | 整数（可选） |
| `request.body.file` | 字符串（可选） |
| `request.body.label` | 字符串（可选） |
| `request.body.maxTokens` | 数字（可选） |
| `request.body.module` | 字符串 |
| `request.body.prompt` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.view` | 字符串（可选） |
| `response.async` | 布尔 |
| `response.compose` | 对象（可选） |
| `response.jobId` | 字符串 |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`、`PROVIDER_UNAVAILABLE`

### `analysisStateGet`

`GET /api/analysis/state` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.file` | 字符串 |
| `request.query.root` | 字符串 |
| `response.dismissed` | 对象（可选） |
| `response.legacy` | 布尔（可选） |
| `response.ok` | 任意值 |
| `response.state` | 对象（可选） |

错误码：`NOT_FOUND`

### `analysisStatePut`

`PUT /api/analysis/state` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.dismissed` | 对象（可选） |
| `request.body.file` | 字符串 |
| `request.body.modules` | 对象（可选） |
| `request.body.root` | 字符串 |
| `request.body.textHash` | 字符串（可选） |
| `response.dismissed` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.state` | 对象（可选） |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `artifactsFile`

`GET /api/artifacts/file` · 归属：产物（`artifacts`） · 测试覆盖：— 未见调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.file` | 字符串 |
| `request.query.root` | 字符串 |
| `response.file` | 对象 |
| `response.ok` | 任意值 |
| `response.versions` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `artifactsGet`

`GET /api/artifacts` · 归属：产物（`artifacts`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.groups` | 数组 |
| `response.ok` | 任意值 |
| `response.totals` | 对象 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `artifactsRecent`

`GET /api/artifacts/recent` · 归属：产物（`artifacts`） · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.limit` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.items` | 数组 |
| `response.ok` | 任意值 |
| `response.truncated` | 布尔 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `briefGet`

`GET /api/brief` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.brief` | 对象（可选） |
| `response.genre` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `briefPut`

`PUT /api/brief` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.deliverables` | 数组（可选） |
| `request.body.genre` | 字符串 |
| `request.body.length` | 对象（可选） |
| `request.body.root` | 字符串 |
| `response.brief` | 对象 |
| `response.genre` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `changeLogEntry`

`GET /api/log/entry` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.afterHash` | 字符串 |
| `request.query.at` | 字符串 |
| `request.query.module` | 字符串 |
| `request.query.root` | 字符串 |
| `response.entry` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`NOT_FOUND`

### `changeLogGet`

`GET /api/log` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.file` | 字符串（可选） |
| `request.query.limit` | 字符串（可选） |
| `request.query.module` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.entries` | 数组 |
| `response.ok` | 任意值 |
| `response.truncated` | 布尔 |

错误码：`NO_LIBRARY`

### `changeLogRestore`

`POST /api/log/restore` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.afterHash` | 字符串 |
| `request.body.at` | 字符串 |
| `request.body.module` | 字符串 |
| `request.body.root` | 字符串 |
| `response.file` | 字符串 |
| `response.ok` | 任意值 |
| `response.restoredFrom` | 字符串 |
| `response.safetyBackup` | 字符串（可选） |

错误码：`NO_LIBRARY`、`NOT_FOUND`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `changeLogSummary`

`GET /api/log/summary` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.modules` | 数组 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`

### `chapterDelete`

`DELETE /api/chapter` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.file` | 字符串 |
| `request.query.root` | 字符串 |
| `response.backup` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `chapterGet`

`GET /api/chapter` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.file` | 字符串 |
| `request.query.root` | 字符串 |
| `response.chars` | 整数 |
| `response.name` | 字符串 |
| `response.ok` | 任意值 |
| `response.text` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `chapterPut`

`PUT /api/chapter` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.file` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.text` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.chars` | 整数 |
| `response.factEntries` | 整数（可选） |
| `response.factStale` | 布尔（可选） |
| `response.ok` | 任意值 |
| `response.savedAt` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `chaptersCreate`

`POST /api/chapters` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.dir` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串（可选） |
| `response.chapter` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `chaptersGet`

`GET /api/chapters` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.dir` | 字符串 |
| `request.query.root` | 字符串 |
| `response.chapters` | 数组 |
| `response.ok` | 任意值 |
| `response.warnings` | 数组（可选） |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `chaptersRename`

`POST /api/chapters/rename` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.file` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串 |
| `response.chapter` | 对象 |
| `response.ok` | 任意值 |
| `response.previousFile` | 字符串（可选） |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `collabAnnotate`

`POST /api/collab/annotations` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.chapterFile` | 字符串 |
| `request.body.keep` | 数组（可选） |
| `request.body.kind` | 字符串（可选） |
| `request.body.note` | 字符串 |
| `request.body.para` | 数字（可选） |
| `request.body.quote` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.scope` | 字符串（可选） |
| `request.body.section` | 数字（可选） |
| `response.annotation` | 对象 |
| `response.ok` | 任意值 |
| `response.quoteFound` | 布尔（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PLUGIN_DEGRADED`

### `collabAnnotationsGet`

`GET /api/collab/annotations` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.chapterFile` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `request.query.status` | 字符串（可选） |
| `response.annotations` | 数组 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `collabAnswer`

`POST /api/collab/asks/answer` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.answers` | 对象 |
| `request.body.askId` | 字符串 |
| `request.body.root` | 字符串 |
| `response.ask` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PLUGIN_DEGRADED`

### `collabAskCreate`

`POST /api/collab/asks` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.questions` | 数组 |
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串（可选） |
| `response.ask` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`

### `collabAsksGet`

`GET /api/collab/asks` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `request.query.status` | 字符串（可选） |
| `response.asks` | 数组 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `collabFreeze`

`POST /api/collab/freeze` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.note` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.scope` | 字符串 |
| `request.body.target` | 字符串 |
| `response.freeze` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`

### `collabRevise`

`POST /api/collab/revise` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.chapterFile` | 字符串 |
| `request.body.constraints` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.after` | 数字 |
| `response.before` | 数字 |
| `response.chapterFile` | 字符串 |
| `response.ok` | 任意值 |
| `response.resolved` | 数字 |
| `response.revisionId` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PLUGIN_DEGRADED`、`PROVIDER_UNAVAILABLE`

### `composeGet`

`GET /api/compose` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.chapter` | 整数 |
| `request.query.root` | 字符串 |
| `request.query.view` | 字符串（可选） |
| `response.bookId` | 字符串（可选） |
| `response.budget` | 对象 |
| `response.chapter` | 整数 |
| `response.clipped` | 数组 |
| `response.knowledge` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.outline` | 对象（可选） |
| `response.recap` | 对象 |
| `response.view` | 字符串 |
| `response.worldbook` | 对象 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `configGet`

`GET /api/config` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串（可选） |
| `response.agent` | 对象 |
| `response.configPath` | 字符串 |
| `response.image` | 对象 |
| `response.ok` | 任意值 |
| `response.text` | 对象 |
| `response.toolCatalog` | 数组 |
| `response.toolParams` | 对象 |
| `response.toolSuite` | 对象 |
| `response.vision` | 对象 |

### `configProbe`

`POST /api/config/probe` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.kind` | 字符串 |
| `request.body.overrides` | 对象（可选） |
| `response.detail` | 字符串（可选） |
| `response.error` | 字符串（可选） |
| `response.kind` | 字符串 |
| `response.latencyMs` | 数字 |
| `response.model` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.reachable` | 布尔 |

错误码：`INVALID_ENTRY`

### `configPut`

`PUT /api/config` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.agent` | 对象（可选） |
| `request.body.image` | 对象（可选） |
| `request.body.text` | 对象（可选） |
| `request.body.toolParams` | 对象（可选） |
| `request.body.vision` | 对象（可选） |
| `response.agent` | 对象 |
| `response.configPath` | 字符串 |
| `response.image` | 对象 |
| `response.ok` | 任意值 |
| `response.text` | 对象 |
| `response.toolCatalog` | 数组 |
| `response.toolParams` | 对象 |
| `response.toolSuite` | 对象 |
| `response.vision` | 对象 |

错误码：`INVALID_ENTRY`

### `deduceArchive`

`POST /api/deduce/archive` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.words` | 整数 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceAssetFile`

`GET /api/deduce/asset` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.path` | 字符串 |
| `request.query.root` | 字符串 |
| `response.stream` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceAssetPut`

`PUT /api/deduce/asset` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.dataBase64` | 字符串 |
| `request.body.overwrite` | 布尔（可选） |
| `request.body.path` | 字符串 |
| `request.body.root` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.bytes` | 整数 |
| `response.changeId` | 字符串（可选） |
| `response.logError` | 字符串（可选） |
| `response.mediaType` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.sha256` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceAssets`

`GET /api/deduce/assets` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.bgm` | 数组 |
| `response.bookId` | 字符串 |
| `response.characters` | 数组 |
| `response.ok` | 任意值 |
| `response.scenes` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceBranch`

`POST /api/deduce/branch` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.fromNodeId` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceDraft`

`POST /api/deduce/draft` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.agentSessionId` | 字符串（可选） |
| `request.body.bookId` | 字符串（可选） |
| `request.body.candidateId` | 字符串（可选） |
| `request.body.file` | 字符串（可选） |
| `request.body.params` | 对象（可选） |
| `request.body.pov` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.agentSessionId` | 字符串 |
| `response.applied` | 对象（可选） |
| `response.card` | 对象 |
| `response.ok` | 任意值 |
| `response.prose` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PATH_ESCAPE`、`WRITE_PROTOCOL_IO_FAILED`、`AGENT_UPSTREAM_ERROR`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceExport`

`POST /api/deduce/export` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.words` | 整数 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceImage`

`POST /api/deduce/image` · 归属：生图与识图（`imagegen`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.name` | 字符串 |
| `request.body.negative` | 字符串（可选） |
| `request.body.prompt` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.size` | 字符串（可选） |
| `request.body.stylePrompt` | 字符串（可选） |
| `response.name` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.size` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`AGENT_UPSTREAM_ERROR`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceOpeningGet`

`GET /api/deduce/opening` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.books` | 数组 |
| `response.characters` | 数组 |
| `response.ok` | 任意值 |
| `response.openings` | 数组 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deducePendingSettle`

`POST /api/deduce/pending` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.action` | 字符串（可选） |
| `request.body.bookId` | 字符串（可选） |
| `request.body.pendingId` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.action` | 字符串 |
| `response.ok` | 任意值 |
| `response.revision` | 整数（可选） |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deducePresent`

`POST /api/deduce/present` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapterLimit` | 整数（可选） |
| `request.body.pov` | 字符串（可选） |
| `request.body.reset` | 布尔（可选） |
| `request.body.root` | 字符串 |
| `request.body.rules` | 对象（可选） |
| `request.body.seed` | 整数（可选） |
| `request.body.seedPrompt` | 字符串（可选） |
| `request.body.sessionId` | 字符串（可选） |
| `response.budget` | 对象（可选） |
| `response.candidates` | 数组 |
| `response.fronts` | 数组（可选） |
| `response.ok` | 任意值 |
| `response.root` | 字符串（可选） |
| `response.round` | 整数 |
| `response.sceneCard` | 对象 |
| `response.screenRejected` | 数组（可选） |
| `response.tension` | 对象（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deducePromote`

`POST /api/deduce/promote` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.nodeId` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.chapter` | 对象 |
| `response.chars` | 整数 |
| `response.file` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceSessionGet`

`GET /api/deduce/session` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `request.query.sessionId` | 字符串（可选） |
| `response.activeId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.session` | 对象（可选） |

错误码：`NO_LIBRARY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceSessionManage`

`POST /api/deduce/session/manage` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.action` | 字符串 |
| `request.body.bookId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.action` | 字符串 |
| `response.activeId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.session` | 对象（可选） |
| `response.sessionId` | 字符串（可选） |
| `response.sessions` | 数组（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceSessionPut`

`PUT /api/deduce/session` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.session` | 对象 |
| `response.backup` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceSessionsGet`

`GET /api/deduce/sessions` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.activeId` | 字符串 |
| `response.bookId` | 字符串 |
| `response.ok` | 任意值 |
| `response.sessions` | 数组 |

错误码：`NO_LIBRARY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceSettle`

`POST /api/deduce/settle` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.action` | 字符串（可选） |
| `request.body.bookId` | 字符串（可选） |
| `request.body.candidateId` | 字符串（可选） |
| `request.body.frontId` | 字符串（可选） |
| `request.body.note` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.action` | 字符串 |
| `response.ok` | 任意值 |
| `response.round` | 整数 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `deduceTurn`

`POST /api/deduce/turn` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.choiceId` | 字符串（可选） |
| `request.body.customText` | 字符串（可选） |
| `request.body.params` | 对象（可选） |
| `request.body.regenerate` | 布尔（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.applied` | 对象（可选） |
| `response.node` | 对象 |
| `response.ok` | 任意值 |
| `response.prose` | 字符串（可选） |
| `response.proseError` | 字符串（可选） |
| `response.session` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `dirCreate`

`POST /api/dir` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.name` | 字符串 |
| `request.body.root` | 字符串 |
| `response.created` | 布尔 |
| `response.name` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `draftGet`

`GET /api/draft` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串（可选） |
| `request.query.module` | 字符串 |
| `request.query.root` | 字符串 |
| `response.draft` | 对象（可选） |
| `response.drafts` | 数组（可选） |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `draftPut`

`PUT /api/draft` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.delete` | 布尔（可选） |
| `request.body.id` | 字符串 |
| `request.body.meta` | 对象（可选） |
| `request.body.module` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.text` | 字符串（可选） |
| `response.draft` | 对象（可选） |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `enrichGraph`

`GET /api/enrich/graph` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串 |
| `request.query.root` | 字符串 |
| `response.bookId` | 字符串 |
| `response.causalGraph` | 对象（可选） |
| `response.failures` | 数组 |
| `response.ledger` | 对象（可选） |
| `response.metrics` | 对象（可选） |
| `response.needs` | 数组 |
| `response.ok` | 任意值 |
| `response.slots` | 对象（可选） |

错误码：`NO_LIBRARY`、`NOT_FOUND`、`ENRICH_GRAPH_FAILED`

### `enrichRun`

`POST /api/enrich/run` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.root` | 字符串 |
| `response.jobId` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`LLM_UPSTREAM_UNSUPPORTED`、`ENRICH_FAILED`

### `enrichStatus`

`GET /api/enrich/status` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.jobId` | 字符串 |
| `response.error` | 字符串（可选） |
| `response.jobId` | 字符串 |
| `response.ok` | 任意值 |
| `response.progress` | 数组 |
| `response.state` | 字符串 |
| `response.summary` | 对象（可选） |

错误码：`NOT_FOUND`

### `exchangeExport`

`POST /api/exchange/export` · 归属：导入导出（`exchange`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.format` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.save` | 布尔（可选） |
| `response.bookId` | 字符串 |
| `response.entries` | 数组 |
| `response.file` | 字符串（可选） |
| `response.lost` | 数组 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`NOT_FOUND`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `exchangeImport`

`POST /api/exchange/import` · 归属：导入导出（`exchange`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.dryRun` | 布尔（可选） |
| `request.body.format` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.text` | 字符串 |
| `response.dryRun` | 布尔 |
| `response.entries` | 整数 |
| `response.errors` | 数组 |
| `response.ok` | 任意值 |
| `response.skipped` | 数组 |
| `response.warnings` | 数组 |
| `response.written` | 对象（可选） |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `factBooksGet`

`GET /api/fact/books` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.books` | 数组 |
| `response.ok` | 任意值 |

### `factCurveGet`

`GET /api/fact/curve` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.bookId` | 字符串（可选） |
| `response.books` | 数组 |
| `response.chapters` | 数组 |
| `response.foreshadows` | 数组 |
| `response.ok` | 任意值 |
| `response.title` | 字符串（可选） |
| `response.words` | 数字 |

错误码：`INVALID_ENTRY`

### `factDebtGet`

`GET /api/fact/debt` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.bookId` | 字符串 |
| `response.chapter` | 数字（可选） |
| `response.due` | 数组 |
| `response.dueCount` | 数字 |
| `response.fronts` | 数组 |
| `response.ledger` | 对象 |
| `response.official` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.round` | 数字 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PLUGIN_DEGRADED`

### `factDesignWrite`

`POST /api/fact/design/write` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.chapter` | 整数 |
| `request.body.definition` | 字符串（可选） |
| `request.body.entryId` | 字符串（可选） |
| `request.body.name` | 字符串（可选） |
| `request.body.op` | 字符串 |
| `request.body.operationId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.writtenUpTo` | 整数（可选） |
| `response.backup` | 字符串（可选） |
| `response.changeId` | 字符串（可选） |
| `response.duplicate` | 布尔（可选） |
| `response.entryId` | 字符串（可选） |
| `response.logError` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.revision` | 数字（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_VALIDATION_FAILED`、`WRITE_PROTOCOL_IO_FAILED`、`PLUGIN_DEGRADED`

### `factEntriesGet`

`GET /api/fact/entries` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.layer` | 字符串（可选） |
| `request.query.limit` | 字符串（可选） |
| `request.query.offset` | 字符串（可选） |
| `request.query.q` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.book` | 对象（可选） |
| `response.bookId` | 字符串 |
| `response.entries` | 数组 |
| `response.layers` | 对象 |
| `response.ok` | 任意值 |
| `response.revision` | 数字 |
| `response.total` | 数字 |
| `response.warnings` | 数组（可选） |

错误码：`INVALID_ENTRY`、`NOT_FOUND`、`FACT_EMPTY`、`FACT_UNREADABLE`

### `factEntriesImport`

`POST /api/fact/entries/import` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.entries` | 数组 |
| `request.body.operationId` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.title` | 字符串（可选） |
| `request.body.wiki` | 对象（可选） |
| `response.backup` | 字符串（可选） |
| `response.bookId` | 字符串 |
| `response.entries` | 数字 |
| `response.ok` | 任意值 |
| `response.revision` | 数字（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_VALIDATION_FAILED`、`WRITE_PROTOCOL_IO_FAILED`

### `factGraphGet`

`GET /api/fact/graph` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.bookId` | 字符串 |
| `response.graph` | 对象 |
| `response.metrics` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.validation` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PLUGIN_DEGRADED`

### `factHypothesisResolve`

`POST /api/fact/hypothesis/resolve` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapter` | 整数（可选） |
| `request.body.entryId` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.round` | 整数（可选） |
| `response.backup` | 字符串（可选） |
| `response.changeId` | 字符串（可选） |
| `response.entryId` | 字符串 |
| `response.logError` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.revision` | 数字（可选） |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`、`PLUGIN_DEGRADED`

### `factIncrementAdopt`

`POST /api/fact/increment/adopt` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.action` | 字符串（可选） |
| `request.body.cardId` | 字符串 |
| `request.body.entryIds` | 数组（可选） |
| `request.body.root` | 字符串 |
| `response.action` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.cardId` | 字符串 |
| `response.entryIds` | 数组（可选） |
| `response.ok` | 任意值 |
| `response.revision` | 数字（可选） |

错误码：`INVALID_ENTRY`、`NOT_FOUND`、`REVISION_MISMATCH`、`WRITE_PROTOCOL_IO_FAILED`、`PLUGIN_DEGRADED`

### `factIncrementCards`

`GET /api/fact/increment/cards` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.cards` | 数组 |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`

### `factIncrementPreview`

`POST /api/fact/increment/preview` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapter` | 数字（可选） |
| `request.body.extraction` | 对象（可选） |
| `request.body.file` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.async` | 布尔 |
| `response.card` | 对象（可选） |
| `response.jobId` | 字符串（可选） |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PROVIDER_UNAVAILABLE`、`AGENT_UPSTREAM_ERROR`

### `factPlan`

`POST /api/fact/plan` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.beats` | 数组 |
| `request.body.book` | 字符串（可选） |
| `request.body.bookId` | 字符串 |
| `request.body.chapter` | 数字（可选） |
| `request.body.domain` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.builder` | 字符串 |
| `response.entries` | 数组 |
| `response.ok` | 任意值 |
| `response.validation` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `filesGet`

`GET /api/files` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.dir` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.dirs` | 数组（可选） |
| `response.files` | 数组 |
| `response.ok` | 任意值 |
| `response.warnings` | 数组（可选） |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`

### `fsBrowse`

`POST /api/fs/browse` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.path` | 字符串（可选） |
| `request.body.remember` | 布尔（可选） |
| `response.defaultRoot` | 字符串（可选） |
| `response.entries` | 数组 |
| `response.isDefaultRoot` | 布尔（可选） |
| `response.lastPicked` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.parent` | 字符串（可选） |
| `response.path` | 字符串 |

错误码：`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`

### `genresGet`

`GET /api/genres` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.genres` | 数组 |
| `response.ok` | 任意值 |
| `response.warnings` | 数组（可选） |

### `habitsGet`

`GET /api/habits` · 归属：习惯（`habits`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.habits` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `habitsPut`

`PUT /api/habits` · 归属：习惯（`habits`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.habits` | 对象 |
| `request.body.root` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.habits` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `healthGet`

`GET /api/health` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.appVersion` | 字符串 |
| `response.generation` | 整数 |
| `response.ok` | 任意值 |
| `response.pid` | 整数 |
| `response.port` | 整数 |
| `response.startedAt` | 字符串 |
| `response.uptimeMs` | 整数 |

### `jobCancel`

`POST /api/jobs/cancel` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`ALREADY_SETTLED`

### `jobsClear`

`POST /api/jobs/clear` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.removed` | 数字 |

### `jobsGet`

`GET /api/jobs` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串（可选） |
| `request.query.kind` | 字符串（可选） |
| `request.query.limit` | 字符串（可选） |
| `request.query.root` | 字符串（可选） |
| `request.query.state` | 字符串（可选） |
| `response.active` | 数字 |
| `response.jobs` | 数组 |
| `response.ok` | 任意值 |

### `kbConfigGet`

`GET /api/kb/config` · 归属：知识库（`knowledge`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串（可选） |
| `response.config` | 对象 |
| `response.configPath` | 字符串 |
| `response.masked` | 布尔 |
| `response.ok` | 任意值 |

错误码：`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `kbConfigPut`

`PUT /api/kb/config` · 归属：知识库（`knowledge`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.apiKey` | 字符串（可选） |
| `request.body.backend` | 字符串（可选） |
| `request.body.baseUrl` | 字符串（可选） |
| `request.body.collections` | 对象（可选） |
| `request.body.root` | 字符串（可选） |
| `request.body.spaceId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.status` | 对象 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `kbStatusGet`

`GET /api/kb/status` · 归属：知识库（`knowledge`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串（可选） |
| `response.backend` | 字符串（可选） |
| `response.collections` | 数组 |
| `response.configError` | 字符串（可选） |
| `response.configPath` | 字符串 |
| `response.configured` | 布尔 |
| `response.lastCheck` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.services` | 对象 |

错误码：`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `kbTest`

`POST /api/kb/test` · 归属：知识库（`knowledge`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.apiKey` | 字符串（可选） |
| `request.body.baseUrl` | 字符串（可选） |
| `request.body.root` | 字符串（可选） |
| `response.collections` | 数组 |
| `response.embedding` | 对象 |
| `response.ok` | 任意值 |
| `response.weknora` | 对象 |

错误码：`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeAsk`

`POST /api/knowledge/ask` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.categories` | 数组（可选） |
| `request.body.libraryId` | 字符串（可选） |
| `request.body.libraryIds` | 数组（可选） |
| `request.body.query` | 字符串 |
| `request.body.root` | 字符串（可选） |
| `request.body.scope` | 字符串（可选） |
| `request.body.wait` | 布尔（可选） |
| `response.answer` | 字符串（可选） |
| `response.async` | 布尔（可选） |
| `response.cached` | 布尔（可选） |
| `response.citations` | 数组（可选） |
| `response.diagnostics` | 数组（可选） |
| `response.evidence` | 数组（可选） |
| `response.jobId` | 字符串（可选） |
| `response.libraries` | 数组（可选） |
| `response.noEvidence` | 布尔（可选） |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`、`RUNTIME_MISSING`、`RUNTIME_VERSION_MISMATCH`、`INDEX_NOT_READY`、`STALE_INDEX`、`QUERY_TIMEOUT`、`REQUEST_CANCELLED`、`RUNTIME_CRASHED`、`PROVIDER_UNAVAILABLE`、`MODULE_DISABLED`

### `knowledgeDocumentGet`

`GET /api/knowledge/document` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.documentRef` | 字符串 |
| `request.query.libraryId` | 字符串 |
| `response.backlinks` | 对象 |
| `response.document` | 对象 |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeDocumentsGet`

`GET /api/knowledge/documents` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.categories` | 字符串（可选） |
| `request.query.libraryId` | 字符串（可选） |
| `response.contentRevision` | 字符串（可选） |
| `response.documents` | 数组（可选） |
| `response.graph` | 对象（可选） |
| `response.indexStatus` | 字符串（可选） |
| `response.items` | 数组（可选） |
| `response.libraries` | 数组（可选） |
| `response.libraryId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.scope` | 字符串（可选） |
| `response.tags` | 数组（可选） |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeGraphGet`

`GET /api/knowledge/graph` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.libraryId` | 字符串 |
| `response.graph` | 对象 |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeIndexStatusGet`

`GET /api/knowledge/index/status` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.libraryId` | 字符串 |
| `response.contentRevision` | 字符串 |
| `response.index` | 对象 |
| `response.libraryId` | 字符串 |
| `response.ok` | 任意值 |
| `response.runtime` | 对象 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeIndexSync`

`POST /api/knowledge/index/sync` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.confirm` | 布尔 |
| `request.body.libraryId` | 字符串 |
| `response.async` | 布尔 |
| `response.job` | 对象 |
| `response.jobId` | 字符串 |
| `response.ok` | 任意值 |

错误码：`CONFIRM_REQUIRED`、`NOT_FOUND`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`、`RUNTIME_MISSING`、`PROVIDER_UNAVAILABLE`、`MODULE_DISABLED`

### `knowledgeLibrariesGet`

`GET /api/knowledge/libraries` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.activeLibraryId` | 字符串（可选） |
| `response.libraries` | 数组 |
| `response.ok` | 任意值 |
| `response.shelf` | 数组（可选） |

错误码：`KNOWLEDGE_LIBRARY_CORRUPT`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeLibraryCreate`

`POST /api/knowledge/library/create` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.name` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.library` | 对象 |
| `response.ok` | 任意值 |
| `response.operationId` | 字符串 |

错误码：`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`KNOWLEDGE_LIBRARY_CORRUPT`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeLibraryCustomizationPut`

`PUT /api/knowledge/library/customization` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.customization` | 对象 |
| `request.body.libraryId` | 字符串 |
| `response.library` | 对象 |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`KNOWLEDGE_LIBRARY_CORRUPT`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeLibraryPreview`

`POST /api/knowledge/library/preview` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.customization` | 对象（可选） |
| `request.body.description` | 字符串（可选） |
| `request.body.id` | 字符串（可选） |
| `request.body.manifest` | 字符串（可选） |
| `request.body.name` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.fingerprint` | 字符串 |
| `response.ok` | 任意值 |
| `response.preview` | 对象 |
| `response.previewId` | 字符串 |

错误码：`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`KNOWLEDGE_LIBRARY_CORRUPT`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeLibraryRegister`

`POST /api/knowledge/library/register` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.confirm` | 布尔 |
| `request.body.previewId` | 字符串 |
| `response.library` | 对象 |
| `response.ok` | 任意值 |
| `response.operationId` | 字符串 |

错误码：`CONFIRM_REQUIRED`、`PLAN_NOT_FOUND`、`PLAN_STALE`、`INVALID_ENTRY`、`KNOWLEDGE_LIBRARY_CORRUPT`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgeLibraryStatePut`

`PUT /api/knowledge/library/state` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.activate` | 布尔（可选） |
| `request.body.enabled` | 布尔（可选） |
| `request.body.libraryId` | 字符串 |
| `response.activeLibraryId` | 字符串（可选） |
| `response.library` | 对象 |
| `response.ok` | 任意值 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`KNOWLEDGE_LIBRARY_CORRUPT`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgePackInstall`

`POST /api/knowledge/pack/install` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.confirm` | 布尔（可选） |
| `request.body.id` | 字符串 |
| `response.library` | 对象 |
| `response.ok` | 任意值 |
| `response.operationId` | 字符串 |

错误码：`CONFIRM_REQUIRED`、`NOT_FOUND`、`INVALID_ENTRY`、`PATH_ESCAPE`、`PLAN_STALE`、`KNOWLEDGE_LIBRARY_CORRUPT`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `knowledgePersonaDeskGet`

`GET /api/knowledge/persona/desk` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.counts` | 对象 |
| `response.id` | 字符串 |
| `response.items` | 数组 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`、`MODULE_DISABLED`

### `knowledgePersonaNotePut`

`POST /api/knowledge/persona/note` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.body` | 字符串 |
| `request.body.from` | 数组（可选） |
| `request.body.id` | 字符串（可选） |
| `request.body.kind` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.tags` | 数组（可选） |
| `request.body.title` | 字符串 |
| `response.doc` | 对象 |
| `response.file` | 字符串 |
| `response.ok` | 任意值 |
| `response.revision` | 整数 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`、`MODULE_DISABLED`、`PERSONA_DOC_ID_INVALID`、`PERSONA_KIND_INVALID`、`PERSONA_OWNER_MISMATCH`、`PERSONA_WRITE_FAILED`

### `knowledgeRuntimeConfigPut`

`PUT /api/knowledge-runtime/config` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.embedding` | 对象（可选） |
| `request.body.llm` | 对象（可选） |
| `response.config` | 对象 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`NO_COURTYARD`

### `knowledgeRuntimeInstallPlanGet`

`GET /api/knowledge-runtime/install-plan` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.blockers` | 数组 |
| `response.canInstall` | 布尔 |
| `response.estimatedBytes` | 整数 |
| `response.note` | 字符串 |
| `response.ok` | 任意值 |
| `response.packageCount` | 整数 |
| `response.python` | 字符串 |
| `response.target` | 字符串 |

### `knowledgeRuntimeStatusGet`

`GET /api/knowledge-runtime/status` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.config` | 对象 |
| `response.configError` | 字符串（可选） |
| `response.configPath` | 字符串 |
| `response.missing` | 数组 |
| `response.ok` | 任意值 |
| `response.python` | 字符串 |
| `response.state` | 字符串 |
| `response.venvBytes` | 整数 |
| `response.venvDir` | 字符串 |
| `response.worker` | 字符串 |

### `knowledgeSearch`

`POST /api/knowledge/search` · 归属：知识库（`knowledge-base`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.budgetChars` | 整数（可选） |
| `request.body.categories` | 数组（可选） |
| `request.body.libraryId` | 字符串（可选） |
| `request.body.libraryIds` | 数组（可选） |
| `request.body.minScore` | 数字（可选） |
| `request.body.query` | 字符串 |
| `request.body.scope` | 字符串（可选） |
| `request.body.topK` | 整数（可选） |
| `response.hits` | 数组 |
| `response.libraries` | 数组 |
| `response.ok` | 任意值 |
| `response.provenance` | 对象（可选） |
| `response.provider` | 字符串 |
| `response.scope` | 字符串 |

错误码：`NOT_FOUND`、`INVALID_ENTRY`、`PLUGIN_DEGRADED`、`RUNTIME_MISSING`、`RUNTIME_VERSION_MISMATCH`、`INDEX_NOT_READY`、`STALE_INDEX`、`QUERY_TIMEOUT`、`REQUEST_CANCELLED`、`RUNTIME_CRASHED`、`MODULE_DISABLED`

### `libraries`

`GET /api/libraries` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.defaultRoot` | 字符串（可选） |
| `response.libraries` | 数组 |
| `response.ok` | 任意值 |
| `response.preferencesPath` | 字符串（可选） |
| `response.warnings` | 数组 |

### `libraryCreate`

`POST /api/library/create` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.name` | 字符串 |
| `request.body.path` | 字符串 |
| `request.body.primaryCarrier` | 字符串（可选） |
| `response.document` | 对象 |
| `response.enabled` | 数组（可选） |
| `response.needsPrimary` | 布尔 |
| `response.ok` | 任意值 |
| `response.registered` | 对象 |
| `response.root` | 字符串 |

错误码：`INVALID_ENTRY`、`PATH_ESCAPE`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`

### `libraryDiagnose`

`GET /api/library/diagnose` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.shape` | 对象 |
| `response.verdict` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `libraryImport`

`POST /api/library/import` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `request.body.sourcePath` | 字符串 |
| `response.ok` | 任意值 |
| `response.report` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PATH_ESCAPE`、`WRITE_PROTOCOL_IO_FAILED`

### `libraryMigrationBackupsGet`

`GET /api/library/migration-backups` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.backup` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.backups` | 数组 |
| `response.checkedAt` | 字符串 |
| `response.healthy` | 布尔 |
| `response.historyDir` | 字符串 |
| `response.issues` | 数组 |
| `response.ok` | 任意值 |
| `response.root` | 字符串 |
| `response.spec` | 字符串 |
| `response.writes` | 布尔 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`MIGRATION_BACKUP_PATH_INVALID`

### `libraryMigrationStatusGet`

`GET /api/library/migration-status` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.backupPaths` | 数组 |
| `response.checkedAt` | 字符串 |
| `response.dataAhead` | 数组 |
| `response.dataVersions` | 数组 |
| `response.failures` | 数组 |
| `response.healthy` | 布尔 |
| `response.issues` | 数组 |
| `response.journals` | 数组 |
| `response.legacyPresent` | 布尔 |
| `response.ok` | 任意值 |
| `response.pending` | 数组 |
| `response.rollbackErrors` | 数组 |
| `response.rolledBack` | 数组 |
| `response.root` | 字符串 |
| `response.running` | 数组 |
| `response.spec` | 字符串 |
| `response.status` | 字符串 |
| `response.upgrade` | 对象 |
| `response.writes` | 布尔 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `libraryPrimary`

`POST /api/library/primary` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.expectedRevision` | 整数（可选） |
| `request.body.primaryCarrier` | 字符串 |
| `request.body.root` | 字符串 |
| `response.document` | 对象 |
| `response.enabled` | 数组（可选） |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`REVISION_MISMATCH`、`WRITE_PROTOCOL_IO_FAILED`

### `libraryScan`

`POST /api/library/scan` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `request.body.sourcePath` | 字符串 |
| `response.ok` | 任意值 |
| `response.plan` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`、`PATH_ESCAPE`

### `libraryUpgradeApply`

`POST /api/library/upgrade-apply` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.confirm` | 布尔 |
| `request.body.operationId` | 字符串（可选） |
| `request.body.planId` | 字符串 |
| `request.body.root` | 字符串 |
| `response.backups` | 数组 |
| `response.capabilityMigrations` | 数组（可选） |
| `response.journals` | 数组 |
| `response.libraryUpgrade` | 对象（可选） |
| `response.message` | 字符串 |
| `response.ok` | 任意值 |
| `response.outcome` | 字符串 |
| `response.planId` | 字符串 |
| `response.rollbackErrors` | 数组 |
| `response.rolledBack` | 布尔 |
| `response.root` | 字符串 |
| `response.spec` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`CONFIRM_REQUIRED`、`PLAN_REQUIRED`、`PLAN_NOT_FOUND`、`PLAN_ROOT_MISMATCH`、`PLAN_STALE`、`DATA_VERSION_AHEAD`、`MIGRATION_FAILED`、`LIBRARY_UPGRADE_FAILED`

### `libraryUpgradeDiagnose`

`GET /api/library/upgrade-diagnose` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.root` | 字符串 |
| `response.section` | 对象 |
| `response.spec` | 字符串 |
| `response.writes` | 布尔 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `libraryUpgradePlan`

`POST /api/library/upgrade-plan` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.plan` | 对象 |
| `response.planId` | 字符串 |
| `response.writes` | 布尔 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `moduleRootsAdd`

`POST /api/module-roots/add` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.confirm` | 任意值 |
| `request.body.path` | 字符串 |
| `response.localModules` | 数组 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.roots` | 数组 |
| `response.warnings` | 数组 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `moduleRootsGet`

`GET /api/module-roots` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.blocked` | 对象（可选） |
| `response.localModules` | 数组 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.roots` | 数组 |
| `response.slotPlacements` | 对象 |
| `response.warnings` | 数组 |

### `moduleRootsPreview`

`POST /api/module-roots/preview` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.path` | 字符串 |
| `response.modules` | 数组 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.risk` | 字符串 |
| `response.warnings` | 数组 |

错误码：`INVALID_ENTRY`

### `moduleRootsRefresh`

`POST /api/module-roots/refresh` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.blocked` | 对象（可选） |
| `response.id` | 字符串 |
| `response.localModules` | 数组 |
| `response.ok` | 任意值 |
| `response.roots` | 数组 |
| `response.warnings` | 数组 |

### `moduleRootsRemove`

`POST /api/module-roots/remove` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.path` | 字符串 |
| `response.localModules` | 数组 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.roots` | 数组 |
| `response.warnings` | 数组 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `nativePick`

`POST /api/native/pick` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 400 `NO_DESKTOP`

| 字段 | 类型 |
|---|---|
| `request.body.filter` | 字符串（可选） |
| `request.body.initialDir` | 字符串（可选） |
| `request.body.kind` | 字符串（可选） |
| `request.body.title` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `nativeReveal`

`POST /api/native/reveal` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.path` | 字符串 |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`、`NOT_FOUND`、`WRITE_PROTOCOL_IO_FAILED`

### `planList`

`GET /api/plan` · 归属：方案（`plan`） · 测试覆盖：— 未见调用

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串（可选） |
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.plans` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `planWrite`

`POST /api/plan/write` · 归属：方案（`plan`） · 测试覆盖：— 未见调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.params` | 对象（可选） |
| `request.body.root` | 字符串 |
| `request.body.runAppendix` | 对象（可选） |
| `request.body.runId` | 字符串（可选） |
| `request.body.sections` | 数组 |
| `request.body.title` | 字符串（可选） |
| `response.added` | 数组 |
| `response.batchId` | 字符串 |
| `response.changed` | 数组 |
| `response.deliverable` | 字符串（可选） |
| `response.file` | 字符串 |
| `response.noChange` | 布尔 |
| `response.ok` | 任意值 |
| `response.revised` | 数组 |
| `response.runFile` | 字符串（可选） |
| `response.unchanged` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `pluginsGet`

`GET /api/plugins` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串（可选） |
| `response.byGroup` | 对象（可选） |
| `response.byKind` | 对象 |
| `response.capabilityReport` | 对象（可选） |
| `response.moduleGraph` | 对象（可选） |
| `response.moduleManifestNotices` | 数组（可选） |
| `response.moduleManifestWarnings` | 数组（可选） |
| `response.moduleSourceGroups` | 对象（可选） |
| `response.modules` | 数组（可选） |
| `response.ok` | 任意值 |
| `response.overrides` | 数组（可选） |
| `response.plugins` | 数组 |
| `response.routing` | 对象（可选） |
| `response.stats` | 对象 |
| `response.suiteOverrides` | 数组（可选） |
| `response.suiteUserDir` | 字符串（可选） |
| `response.suiteWarnings` | 数组（可选） |
| `response.suites` | 数组（可选） |
| `response.warnings` | 数组（可选） |

### `proseRender`

`POST /api/prose/render` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.beats` | 数组（可选） |
| `request.body.bookId` | 字符串（可选） |
| `request.body.literary` | 文字或对象（可选） |
| `request.body.minPropCoverage` | 数字（可选） |
| `request.body.mode` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.styleId` | 字符串（可选） |
| `request.body.styleLimits` | 数组（可选） |
| `request.body.text` | 字符串（可选） |
| `response.check` | 对象（可选） |
| `response.contract` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `providerConfigGet`

`GET /api/provider/config` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.config` | 对象 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.ready` | 对象 |
| `response.shortTaskLimitMs` | 整数 |

错误码：`PROVIDER_CONFIG_CORRUPT`

### `providerConfigPut`

`PUT /api/provider/config` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.embedding` | 对象（可选） |
| `request.body.text` | 对象（可选） |
| `response.config` | 对象 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`NO_COURTYARD`

### `providerProbe`

`POST /api/provider/probe` · 归属：宿主 · 测试覆盖：— 未见调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.purpose` | 字符串 |
| `response.async` | 布尔 |
| `response.jobId` | 字符串 |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`、`PROVIDER_UNAVAILABLE`

### `referenceAbsorb`

`POST /api/reference/absorb` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.dirs` | 数组 |
| `request.body.root` | 字符串 |
| `response.moved` | 数组 |
| `response.ok` | 任意值 |
| `response.skipped` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceAssetGet`

`GET /api/reference/asset` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.path` | 字符串 |
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`NOT_FOUND`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceFromFact`

`POST /api/reference/from-fact` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.conflict` | 字符串（可选） |
| `request.body.dryRun` | 布尔（可选） |
| `request.body.layers` | 数组（可选） |
| `request.body.root` | 字符串 |
| `response.dryRun` | 布尔 |
| `response.ok` | 任意值 |
| `response.planned` | 数组 |
| `response.skipped` | 数组 |
| `response.written` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceGet`

`GET /api/reference` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.currentChapter` | 整数（可选） |
| `request.query.root` | 字符串 |
| `response.filtered` | 布尔（可选） |
| `response.notes` | 数组 |
| `response.ok` | 任意值 |
| `response.stats` | 对象 |
| `response.tagNotes` | 对象 |
| `response.tags` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceGraphGet`

`GET /api/reference/graph` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.edges` | 数组 |
| `response.nodes` | 数组 |
| `response.ok` | 任意值 |
| `response.stats` | 对象 |
| `response.tags` | 数组 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceImageGenerate`

`POST /api/reference/image` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.kind` | 字符串（可选） |
| `request.body.path` | 字符串 |
| `request.body.prompt` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.size` | 字符串（可选） |
| `request.body.stylePrompt` | 字符串（可选） |
| `response.chars` | 数字 |
| `response.frontmatter` | 对象 |
| `response.imagePath` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`AGENT_UPSTREAM_ERROR`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceNoteGet`

`GET /api/reference/note` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.path` | 字符串 |
| `request.query.root` | 字符串 |
| `response.backlinks` | 对象 |
| `response.note` | 对象 |
| `response.ok` | 任意值 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`NOT_FOUND`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `referenceNotePut`

`PUT /api/reference/note` · 归属：世界书（`worldbook`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.actor` | 字符串（可选） |
| `request.body.meta` | 对象（可选） |
| `request.body.path` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.text` | 字符串 |
| `response.backup` | 字符串（可选） |
| `response.chars` | 整数 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.savedAt` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `roleplayOpeningGet`

`POST /api/roleplay/opening` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapterLimit` | 整数（可选） |
| `request.body.openingDetail` | 字符串（可选） |
| `request.body.params` | 对象（可选） |
| `request.body.pov` | 字符串 |
| `request.body.premise` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `response.feedback` | 字符串 |
| `response.ok` | 任意值 |
| `response.options` | 数组 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `roleplayTurn`

`POST /api/roleplay/turn` · 归属：扮演（`roleplay`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.activation` | 字符串（可选） |
| `request.body.bookId` | 字符串（可选） |
| `request.body.chapterLimit` | 整数（可选） |
| `request.body.params` | 对象（可选） |
| `request.body.playerAction` | 字符串 |
| `request.body.pov` | 字符串 |
| `request.body.premise` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.sessionId` | 字符串（可选） |
| `response.beats` | 数组 |
| `response.feedback` | 字符串 |
| `response.node` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.options` | 数组 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `scriptFromFact`

`POST /api/script/from-fact` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.entries` | 数组（可选） |
| `request.body.root` | 字符串 |
| `request.body.wiki` | 对象（可选） |
| `response.ok` | 任意值 |
| `response.stats` | 对象 |
| `response.text` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`FACT_EMPTY`、`FACT_UNREADABLE`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `scriptToFact`

`POST /api/script/to-fact` · 归属：故事（`chapters`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串（可选） |
| `request.body.domain` | 字符串（可选） |
| `request.body.root` | 字符串 |
| `request.body.text` | 字符串 |
| `response.entries` | 数组 |
| `response.ok` | 任意值 |
| `response.stats` | 对象 |
| `response.wiki` | 对象 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `skillGet`

`GET /api/skill` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.query.name` | 字符串 |
| `response.ok` | 任意值 |
| `response.skill` | 对象 |

错误码：`NOT_FOUND`

### `skillsGet`

`GET /api/skills` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.genre` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.skills` | 数组 |
| `response.warnings` | 数组 |

### `stylesGet`

`GET /api/styles` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.dirs` | 数组（可选） |
| `response.ok` | 任意值 |
| `response.styles` | 数组 |
| `response.warnings` | 数组 |

### `suiteSettingsPut`

`PUT /api/suite/settings` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串（可选） |
| `request.body.values` | 对象 |
| `response.ok` | 任意值 |
| `response.values` | 对象 |

错误码：`INVALID_ENTRY`、`NO_LIBRARY`

### `suiteStatePut`

`PUT /api/suite/state` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.enabled` | 布尔 |
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串（可选） |
| `response.enabled` | 布尔 |
| `response.ok` | 任意值 |

错误码：`INVALID_ENTRY`、`NO_LIBRARY`

### `suitesGet`

`GET /api/suites` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.overrides` | 数组（可选） |
| `response.suites` | 数组 |
| `response.userDir` | 字符串（可选） |
| `response.warnings` | 数组（可选） |

### `syncCheck`

`POST /api/sync/check` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `response.external` | 对象 |
| `response.factRevision` | 整数 |
| `response.ok` | 任意值 |
| `response.sameSource` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `uiPreferencesGet`

`GET /api/ui-preferences` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.preferences` | 对象 |

### `uiPreferencesPut`

`PUT /api/ui-preferences` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.body.skin` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.preferences` | 对象 |

错误码：`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`

### `uiStateGet`

`GET /api/ui-state` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 200（成功）

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.state` | 对象 |

错误码：`NO_LIBRARY`

### `uiStatePut`

`PUT /api/ui-state` · 归属：宿主 · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.root` | 字符串 |
| `request.body.state` | 对象 |
| `response.backup` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.state` | 对象 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WRITE_PROTOCOL_IO_FAILED`、`CAPABILITY_MISSING`、`CAPABILITY_CONFLICT`、`CAPABILITY_IN_USE`、`OVERRIDE_REJECTED`

### `visionDescribe`

`POST /api/vision/describe` · 归属：生图与识图（`imagegen`） · 测试覆盖：✓ 有调用 · 实测：HTTP 400 `INVALID_ENTRY`

| 字段 | 类型 |
|---|---|
| `request.body.focus` | 字符串（可选） |
| `request.body.habitContext` | 字符串（可选） |
| `request.body.image` | 字符串 |
| `request.body.root` | 字符串 |
| `request.body.target` | 字符串（可选） |
| `response.chars` | 数字 |
| `response.model` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.text` | 字符串 |

错误码：`NO_LIBRARY`、`PATH_ESCAPE`、`INVALID_ENTRY`、`AGENT_UPSTREAM_ERROR`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

### `workflowCancel`

`POST /api/workflow/cancel` · 归属：宿主 · 测试覆盖：— 未见调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.root` | 字符串 |
| `response.ok` | 任意值 |
| `response.status` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`

### `workflowDefinition`

`GET /api/workflow/definition` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.id` | 字符串 |
| `request.query.root` | 字符串 |
| `response.definition` | 对象 |
| `response.id` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串（可选） |
| `response.source` | builtin|library |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`NOT_FOUND`

### `workflowDefinitionSave`

`POST /api/workflow/definitions` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.body.definition` | 对象 |
| `request.body.id` | 字符串 |
| `request.body.root` | 字符串 |
| `response.id` | 字符串 |
| `response.ok` | 任意值 |
| `response.path` | 字符串 |
| `response.replaced` | 布尔 |
| `response.source` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`OVERRIDE_REJECTED`

### `workflowDefinitions`

`GET /api/workflow/definitions` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.root` | 字符串 |
| `response.definitions` | 数组 |
| `response.ok` | 任意值 |
| `response.storage.base` | 字符串 |
| `response.storage.definitions` | 字符串 |
| `response.storage.runs` | 字符串 |
| `response.storage.source` | library|env |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `workflowGet`

`GET /api/workflow` · 归属：宿主 · 测试覆盖：✓ 有调用

| 字段 | 类型 |
|---|---|
| `request.query.bookId` | 字符串 |
| `request.query.root` | 字符串 |
| `response.interrupted` | 布尔（可选） |
| `response.ok` | 任意值 |
| `response.record` | 对象（可选） |
| `response.recordPath` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`

### `workflowStart`

`POST /api/workflow/start` · 归属：宿主 · 测试覆盖：— 未见调用

| 字段 | 类型 |
|---|---|
| `request.body.bookId` | 字符串 |
| `request.body.characters` | 数组（可选） |
| `request.body.deadlineMs` | 数字（可选） |
| `request.body.genre` | 字符串（可选） |
| `request.body.idea` | 字符串 |
| `request.body.ideation` | 对象（可选） |
| `request.body.literary` | 文字或对象（可选） |
| `request.body.maxAttempts` | 数字（可选） |
| `request.body.maxRounds` | 数字（可选） |
| `request.body.params` | 对象（可选） |
| `request.body.resume` | 布尔（可选） |
| `request.body.root` | 字符串 |
| `request.body.tokenBudget` | 数字（可选） |
| `request.body.tropes` | 数组（可选） |
| `response.jobId` | 字符串（可选） |
| `response.ok` | 任意值 |
| `response.recordPath` | 字符串 |
| `response.runId` | 字符串 |
| `response.status` | 字符串 |

错误码：`NO_LIBRARY`、`INVALID_ENTRY`、`WORKFLOW_RUNNING`、`MODULE_DISABLED`、`PLUGIN_DEGRADED`

## 运行时实测

最近一次探测：2026-12-10T08:42:02.899Z　样本：临时库（test/helpers/tempDaemon.mjs 的 sample 副本），非作者真库

口径：只断言路由与错误信封：状态码 <500，4xx 必须有 {ok:false,error:{code}}；不判业务语义。缺参回 4xx 属预期。

- 探测端点：152　接通：152　异常：0

| 实测结果 | 端点数 |
|---|---|
| `400 INVALID_ENTRY` | 94 |
| `200` | 57 |
| `400 NO_DESKTOP` | 1 |

全部端点接通且错误信封合规：4xx 一律返回 `{ ok:false, error:{ code } }`，无 5xx。

## 未覆盖端点（测试里没有真实调用）

共 15 个——这是**验证缺口**而不是功能缺口：端点已实现，但测试没有真实调用它。

| 端点 | 方法 | 路径 | 归属 |
|---|---|---|---|
| `artifactsFile` | GET | `/api/artifacts/file` | 产物 |
| `artifactsRecent` | GET | `/api/artifacts/recent` | 产物 |
| `factDesignWrite` | POST | `/api/fact/design/write` | 宿主 |
| `knowledgeRuntimeConfigPut` | PUT | `/api/knowledge-runtime/config` | 宿主 |
| `knowledgeRuntimeInstallPlanGet` | GET | `/api/knowledge-runtime/install-plan` | 宿主 |
| `knowledgeRuntimeStatusGet` | GET | `/api/knowledge-runtime/status` | 宿主 |
| `nativePick` | POST | `/api/native/pick` | 宿主 |
| `nativeReveal` | POST | `/api/native/reveal` | 宿主 |
| `planList` | GET | `/api/plan` | 方案 |
| `planWrite` | POST | `/api/plan/write` | 方案 |
| `providerConfigGet` | GET | `/api/provider/config` | 宿主 |
| `providerConfigPut` | PUT | `/api/provider/config` | 宿主 |
| `providerProbe` | POST | `/api/provider/probe` | 宿主 |
| `workflowCancel` | POST | `/api/workflow/cancel` | 宿主 |
| `workflowStart` | POST | `/api/workflow/start` | 宿主 |

---

维护约定：本文件由脚本生成，改契约或 manifest 后跑 `npm run api:doc`；门禁 S2.13 会在文档与真源不一致时报红。
