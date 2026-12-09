# OS-282 · 题材知识包货架与动态装载

| 项 | 值 |
|---|---|
| 批次 | OS-282（能力建设，OS-281 摘牌之后） |
| 依赖 | OS-281（产品资产目录先干净，产品包才有位置） |
| 允许改动范围 | `knowledge-packs/`（九个题材包）、`src/modules/knowledge-base/{knowledgeShelf,knowledgeLibraryStore,knowledgeManifest,handlers}.mjs`、`src/modules/knowledge-base/module.manifest.json`、`src/api/contracts/knowledgeBase.mjs`、`src/host/mcp.mjs`、`src/protocol/mcpToolSemantics.mjs`、`skills/knowledge-pack-router/`（新建 craft 技能）、`test/{knowledgeShelf,knowledgePackShelfGuard}.test.mjs`、`tools/verify/verify-dushi-nvpin-acceptance.mjs`（新建手工验收）、相关计数与文档 |
| 风险 | 中（新增一个写端点与一个 MCP 工具；走既有 preview→register 唯一写路径，不新增落盘通道） |
| 状态 | 已验收（全量 1371 例／0 挂；验收 33/0/0；都市女频真模型验收 `ok: true`）；2026-12-09 作者追认 |
| 出处 | 作者：「知识包部分，框架全面铺开，内容全盘注入，不留空。要求是各个类别的常用套路和基础知识，经典桥段各自准备 1k 字，每个模块动态加载，agent 创作通路顺畅。」 |

## 这一单解决什么

OS-281 把夹具摘牌之后，`knowledge-packs/` 只剩 `official-starter` 一个产品包——**位置干净了，但内容是空的**。
作者要的是：按题材分包、每类都有常用套路＋基础知识＋经典桥段、**按需装载**（不是把整包塞进上下文），
并且 Agent 在创作时拿得到。

## 一、货架：九个题材包（产品资产目录内）

| 包 id | 题材 | 篇数 | 字数 | 密度 |
|---|---|---|---|---|
| `dushi-nvpin` | 都市女频 | 6 | 9,952 | **主力包**：导览／套路／桥段／常识／人设／短篇结构 |
| `gudai-nvpin` | 古代言情 | 4 | 5,497 | 三件套（套路／基础知识／桥段）＋导览 |
| `xuanhuan-xiuxian` | 玄幻修仙 | 4 | 5,167 | 三件套＋导览 |
| `xifang-qihuan` | 西方奇幻 | 4 | 5,047 | 三件套＋导览 |
| `xuanyi-tuili` | 悬疑推理 | 4 | 4,913 | 三件套＋导览 |
| `kehuan` | 科幻 | 4 | 4,970 | 三件套＋导览 |
| `lishi-quanmou` | 历史权谋 | 4 | 5,034 | 三件套＋导览 |
| `nanpin-dushi` | 都市男频 | 4 | 5,031 | 三件套＋导览 |
| `dushi-yineng` | 都市异能 | 4 | 4,978 | 三件套＋导览 |

九个题材包合计 **50,589 字**（另有 `official-starter` 5 篇 7,527 字跨题材工具书）。

口径（作者原话的落地）：每包**三件套**——`taolu.md`（常用套路）／`changshi.md`（基础知识与硬伤清单）／
`qiaoduan.md`（经典桥段），**每篇 ≥ 1k 字**（实际 1.2–1.9k），不是标题壳；`index.md` 是导览（三篇怎么用、
检索关键词、使用纪律）。都市女频再加 `renshe.md`（欲望-软肋-能力三件套）、`duanpian-jiegou.md`
（短篇节拍表、钩子分布、反转三来源、收尾四法、自检十问）。

每包 `knowledge.base.json` 都带 `category`、`categories`、`documentEntry`，守卫测试据此拦住「没有题材分类的裸包」。

## 二、动态装载：三段式通路

```
货架扫码          GET  /api/knowledge/libraries   → libraries（已登记）＋ shelf（货架上能装的）
确认装包          POST /api/knowledge/pack/install { id, confirm:true }
                    └→ resolvePackRoot（slug 校验，防穿越）
                    └→ previewKnowledgeLibrary → registerKnowledgeLibrary（OS 既有唯一写路径）
                    └→ 库记录 source: 'seed'（与作者自己指目录的 'local' 区分）
作者侧入口        知识库页「管理知识库」→「产品货架」：未装给「装这个包」，已装报状态
Agent 按需取用     MCP openstory_knowledge_libraries / _pack_install / _search / _read
                    ＋ craft 技能 knowledge-pack-router（genres: ["*"]，短故事体裁下必注入）
```

四条纪律：

1. **装包是写操作**：`confirm: true` 是硬闸（缺了回 400 `CONFIRM_REQUIRED`），装完留 `.history` 备份。
2. **不整包进上下文**：`knowledge-pack-router` 教 Agent「先查常识再动笔」，检索带 `budgetChars`，
   `systemPromptFor` 的参考资料注入上限仍是 1800 字。
3. **包在货架上不等于装了**：`shelf[].installed` 是唯一判据；装了的库才进 `libraries`、才能被检索。
4. **不改落盘格式**：库记录仍是 `openstory.knowledge-library@1`，只在记录上多一个 `source` 字段（缺省 `local`）。

## 三、Agent 创作通路

| 层 | 通路 | 落点 |
|---|---|---|
| 体裁约束 | 项目简报 `openstory-brief@1`（短故事＝一段式张力、开头三句定生死） | `systemPromptFor` 注入 brief 段 |
| craft 技法 | `skills/*`（短故事体裁下 11 条 craft，含 `knowledge-pack-router`） | 注入 craft 指令块 |
| 题材知识 | 九个题材包（按需装、按需读） | MCP 四工具＋`/api/knowledge/*` 14 端点 |
| 落库 | 故事源 `fact.data/v3`（信封由调用方构造 → `validateFactEntry` → 唯一写通道） | `/api/fact/entries/import` |
| 推演 | `deduce.present` → `settle` → 因果图／张力／标准线／负债 | `/api/deduce/*`、`/api/fact/{graph,debt}` |

## 四、验收测试（都市女频短篇 · 真模型）

脚本：`node tools/verify/verify-dushi-nvpin-acceptance.mjs [--rounds 3]`。
**手工单，不进 33 道自动门禁**——它要作者本机的真模型，不可重复跑成门禁。缺凭据即 `BLOCKED` 退出，不降级成假上游。

跑法：临时 daemon（端口 0、临时 `LOCALAPPDATA`、临时库）→ 建库＋短故事简报 → 装 `dushi-nvpin`
→ 读包内 6 篇（9.3k 字进创作输入）→ Agent 出提案 → Agent 出结构化编排 → 事实链落库
→ 推演真跑 3 拍 → 读因果图／标准线／负债 → 交付提案＋大纲＋编排图。

| 断言 | 结果 |
|---|---|
| 货架可见 `dushi-nvpin` | 通过 |
| 装包后 `source === 'seed'` | 通过 |
| 包内文档可读 | 6 篇 / 9,372 字输入 |
| 短故事体裁下 craft 注入含 `knowledge-pack-router` | 通过（11 条 craft） |
| Agent 真模型产出提案 | 通过（1,961 字，`deepseek-v4.1-flash`） |
| 结构化编排可解析 | 通过（9 拍／4 人物／2 伏笔／3 章） |
| 事实链落库且逐条过 `validateFactEntry` | 通过（20 条） |
| 推演真跑 | 通过（3 拍，戏剧候选真调模型：必然／命运／必然） |
| 因果图 | 通过（12 节点／14 边：causes 9＋reveals 4＋advances 1，0 告警） |
| 结构 lint（因果环／死支线／超龄悬空） | 通过（三项全 0） |
| 标准线五区间 | 应收未收 0（绿）／巧合解题 0（绿）／线头 3（绿）／复用率 0（红，见下）／死节点率数据不足 |
| 伏笔负债 | 应收 0，账本 2，收利息立线 1 |

**两处如实保留的口径现象**（不改引擎迁就单篇）：
① **复用率 0（红）**——9 拍单线短篇每拍换新场景、新道具，没有「旧物回流」式复用；
这正是短篇与中长篇的差别，引擎读对了，报告不粉饰。
② **死节点率「数据不足」**——单篇只 3 章、每拍单独 round，`isFrontier`（`round >= maxRound-2`）把三章全划进
frontier 组，两侧样本不足；属引擎 frontier 口径，非缺陷。

交付物落在 `docs/verify/`：`dushi-nvpin-acceptance-<ts>.md`（提案＋大纲＋编排图＋读数）、
`dushi-nvpin-graph-<ts>.svg`（因果图投影，无外网依赖）与 `dushi-nvpin-acceptance-<ts>.html`（同一份的离线可读版）。

## 五、防回归

| 门 | 内容 |
|---|---|
| `test/knowledgeShelf.test.mjs`（7 例） | 列全包／按题材分组／包 id 防穿越／未装→装后 `installed` 翻转且 `source:'seed'`／缺 confirm 400 与 NOT_FOUND 404／装完能读 ≥3 篇／知识库页出货架入口（未装给按钮、已装只报状态） |
| `test/knowledgePackShelfGuard.test.mjs`（8 例） | 产品货架白名单扩到 10 个包；每包至少 3 篇；**题材包三件套不缺件且每篇 ≥ 1k 字**；每包必须有 `category` 与可扫描的 `documentEntry` |
| 计数同步 | 端点 151→152、模块独占 62→63、MCP 73→74、技能 34→35（craft 22）、单测 1362→1371 |

## 不做

- 不把九个包做成「百科」：只放**能直接用在写作上的套路、桥段、常识**，不做设定集。
- 不做自动装包：装包是显式写操作，必须作者或 Agent 带 `confirm` 触发。
- 不新增落盘格式、不改库记录 schema 版本号。
- 不把语义检索（HyperGraphRAG）塞进这一单：装完即可读原文，检索索引照旧走 `/api/knowledge/index/sync`。
