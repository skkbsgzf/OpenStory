# 特性目录（只列主线上的能力）

> 回答一个问题：**这个版本的用户能用到什么，凭什么说它通过了。**
> 三件事不在本文件里：做得怎么样看 [ARCH-MAP.md](ARCH-MAP.md)（完备度按缺口排序）；没做完／不做什么在 `develop` 的 `docs/LEGACY-ITEMS.md`；怎么上手看 [DEMO.md](DEMO.md)。
> 规则与维护方式见 [BRANCHING.md](BRANCHING.md)，本文件受门禁 `S0.3` 校验（每个模块必须登记一行）。

## 读法

- **入口**＝用户在哪看到它：顶栏页签／右栏／设置页／宿主动作（Agent 栏、库操作）／无界面（内核件）。
- **验收强度**三档，全部可查（`docs/acceptance-status.json` 的 `lastCheck` 与 [ARCH-MAP.md](ARCH-MAP.md) 的「最近验收」列）：

  | 档 | 含义 |
  |---|---|
  | **A 端到端** | 静态 ＋ HTTP ＋ 浏览器交互三层都过，且有交互 flow |
  | **B 静态** | 静态检查过；交互只冒烟或没有 flow——**能力在，验收强度待补** |
  | **C 内核/宿主** | 无页面无端点，只做静态与调用方检查 |

- **完备度**是覆盖度（D/B/F/E/U/T 六维均值），不是质量分，由 `npm run arch:map` 从真源算出，别手改。

## 一、写作与内容（12 个工作台）

| 特性 | 用户能看到什么 | 入口 | 端点 | 验收强度 | 完备度 |
|---|---|---|---|---|---|
| 纯正文写作 `chapters` | 章节树、草稿、正文读写与格式化；剧本并入本工作台（同一套章节模型，含文学渲染／剧本↔故事源互转） | 顶栏页签「故事」 | 11 | **A** | 100% |
| 世界书 `worldbook` | 世界书笔记（可随章节解禁）＋故事源词条只读层；双链图谱；**词条模板**（人物/场景/道具/事件/设定：结构化字段＋固定骨架，frontmatter 带 `kind` 与别名/身份/首次出场拍，索引按类型可查） | 顶栏页签「世界书」 | 8 | **A** | 100% |
| 故事源 `storysource` | fact 链三形态（大纲／表格／图表）只读投影，剧情结构一眼看全 | 顶栏页签「故事源」 | 0 | B | 70% |
| 扮演 `roleplay` | 主持人＋多角色同时下场；长期记忆、拍转正、多局管理 | 顶栏页签「扮演」 | 18 | B | 92% |
| 产物与版本 `artifacts` | 草稿／版本／修改日志一处看，可回取历史版本 | 顶栏页签「产物」 | 3 | **A** | 92% |
| 方案交付件 `plan` | 逐节方案＋批次修改＋历史记录（`方案/<bookId>/{index.json,sections/,batches/}`）；由流水线经 `planWrite` 写入，预览/版本复用产物中心 | 顶栏页签「方案」 | 2 | B | 80% |
| 习惯 `habits` | 写作规矩表：把「不许出现什么」写成可执行的检查 | 顶栏页签「习惯」 | 2 | **A** | 100% |
| 知识库 `knowledge-base` | 跨项目知识包：放置→登记→索引→检索→阅读→问答全链路；作品按需引用；作家书桌读人格库篇目、写 study 笔记（经 `knowledgePersonaDeskGet`／`knowledgePersonaNotePut`） | 顶栏页签＋宿主动作 | 16 | **A** | 100% |
| 知识库设置面 `knowledge` | 知识库运行时与凭据的本机配置（真配置在 `kb-config.json`，界面上只指路） | 设置页 | 4 | B | 100% |
| 分析 `analysis` | 右栏四张卡片：本地引擎算的文本指标，不联网 | 右栏 | 0 | B | 67% |
| 生图与识图 `imagegen` | 本机或在线模型出图、读图；配置只存本机 | 设置页 | 2 | B | 100% |
| 导入导出 `exchange` | 整目录／单文件导入、旧库一次性升级；导出成标准结构 | 宿主动作 | 2 | B | 100% |
| 创作流水线 `workflow` | 作者只填「故事想法／人物名／梗」，S0–S6 自动跑；形式死线只计分（10%）不阻塞，进度与产物引用一处看全；主编可查已装知识库（`recall_knowledge`→`read_knowledge`，两段式），查到的出处与要点写进主编单交给写手（写手不自己查） | 顶栏页签「创作流水线」 | 0 | B | 70% |

## 二、底座内核件（10 个，经能力句柄取用）

接口只有一份：模块之间不互相 import，一律 `context.resolve('<能力 id>')`。所以下面这些**不是功能清单，是别人能依赖的契约**。

| 能力 | 内核件 | 一句话 |
|---|---|---|
| `storage.roots`／`library.list`／`storage.scaffold`／`storage.inventory` | `storage` | 库路径解析、库清单、库骨架、磁盘盘点 |
| `fact.store`／`fact.pack`／`fact.enrich`／`fact.engine`／`fact.books`／`fact.write`／`fact.domain`／`fact.increment`／`fact.design` | `fact` | 事实链读写与领域校验（本产品的数据底座） |
| `prose.write`／`prose.compose` | `prose` | 正文落盘与拼装（写操作必带 `.history` 备份） |
| `text.analyze` | `text` | 本地文本分析（不联网） |
| `deduce.engine` | `deduce` | 确定性推演引擎：开场／回合／结算／候选／前线／补丁通道 |
| `agent.runtime` | `agent-runtime` | Agent 运行时（OpenAI 兼容协议，凭据只存本机） |
| `media.generate`／`media.describe` | `media` | 生图与识图适配 |
| `knowledge.retrieval` | `knowledge-runtime` | 语义检索 sidecar 的句柄 |
| `craft.workflow` | `craft` | 创作 workflow 的阶段定义、形式/创作双维打分、自修判据与 stale 判定（纯函数，零 I/O） |
| `persona.runtime`／`persona.domain` | `persona` | 作家人格身份卡（核心／声音／习惯，旧 `persona.json` 只读兼容）的装载与召回；人格域校验（归属 `owner` 与篇目 `kind`）。习惯（开工、想起事情的方式、问立场的时机、改稿）与工具习惯（缺省条数、没想起时的话）由人格包驱动，供创作流水线按需取用 |
| `persona.store`／`persona.shelf` | `persona` | L1 人格自有库：`<库>/.openstory/persona/<id>/` 下按 `kind` 归档 Markdown 篇目，带 `owner` 归属、写前 `.history` 备份、`revision` 递增与「人格」修改日志；书架按 `query({owner,kind,q,limit})` 做常驻召回与按问召回；旧 `memories.json`／`taste`／`stance` 只读双读、缺 id 时补读不合并 |
| `persona.graph` | `persona` | 人格记忆↔立场↔习惯的关联图谱，数据面 `build`／`load` 已有；尚无生产消费方（见缺口台账） |

## 三、宿主组合面（2 个，恒启用）

| 面 | 是什么 | 验收强度 |
|---|---|---|
| Agent 栏 `agentbar` | 右侧栏 Agent 存储与会话桥：引用块带库／章／段来源，写回按备份语义 | C |
| 库管理 `library` | 建库、导入、整目录适配 | C |

## 四、跨模块的产品级能力（不在单个模块里）

| 能力 | 怎么体现 | 判据 |
|---|---|---|
| 三形态同库共存 | 小说／短故事／剧本共用一套工作面，页签按「载体＋体裁」自动裁（如短故事不显示世界书） | `src/protocol/formRouting.mjs` ＋ `/api/plugins.routing`；形态认不出就不裁页（fail-open） |
| 插件治理台 | 能力图、逐卡启停、降级显形（灰显＋说明）、设置按模块自报聚合 | `/api/plugins` 投影 ＋ `modules.enabled.<id>`；停用回 `MODULE_DISABLED`／能力缺失回 `PLUGIN_DEGRADED` |
| 五类货架 | 技能／风格／题材／运行时／套件投影成同一份 `openstory-module@2` 清单，一套启停 | `src/protocol/shelfManifests.mjs` |
| 知识包货架 | 十个题材包随包分发（套路＋基础知识＋经典桥段），作品按需引用 | `knowledge-packs/` ＋ 白名单守卫测试 |
| 本机模块四道门 | 信任／身份／边界／切换四道门把第三方模块挡在边界外 | `AGENTS.md`「本机模块」＋ 门禁 S2 系列 |
| 文件即真相 | 内容全在本机磁盘，`daemon` 只监听 `127.0.0.1`，不写浏览器存储 | 门禁 S2／S3 与写协议 `hostWrite.mjs` |

## 五、维护规则

1. **新模块必须登记**：`src/modules/<id>/module.manifest.json` 里每加一个模块，就在上面表里加一行（门禁 `S0.3` 逐个点 id，漏了即红）。
2. **验收强度跟着台账走**：`docs/acceptance-status.json` 由 `node tools/plugin-test/run.mjs --record` 写入；跑过 `--http`／`--ui` 就从 B 升 A，没跑过不许手改成 A。
3. **只写能力不写过程**：这里不出现工单号、批次、代码路径与「谁在做」；写进来就违反 [BRANCHING.md](BRANCHING.md) §一 的判据。
4. **完备度不手填**：那一列抄自 ARCH-MAP，数字变了先 `npm run arch:map`。
