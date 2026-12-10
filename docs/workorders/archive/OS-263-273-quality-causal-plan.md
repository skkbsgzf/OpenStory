# 质量三面＋备课包＋剧情因果图 合并工单计划（OS-263～277）

| 项 | 值 |
|---|---|
| 日期 | 2026-12-02 |
| 基线 | `main@1c2a15c`；数字锚：测试 1132 例、端点 141、MCP 68 工具、`app.js` 9,996 行、模块 21 |
| 来源 | 作者交来两份蓝图（已逐字归档＋校勘）：[质量三面优化蓝图](../../plan/quality-three-faces-blueprint.md) · [剧情因果图蓝图](../../plan/causal-graph-blueprint.md) |
| 授权 | 作者 2026-12-02：「我给诉求，你来决策……原则上就是往上迭代创作能力，工程细节我不 care」；「不必额外安排验证」 |
| 状态 | 已交付（本文件是批次计划，不是可验收的单；对应 OS-263～277 十五张单均已交付／验收，逐单状态见 BOARD「已验收」段与各单状态行） |
| 纪律 | [`COMMON-RULES.md`](../COMMON-RULES.md)＋[`DISPATCH-RULES.md`](../DISPATCH-RULES.md)；本文件只写本批专属内容 |

## 〇、一句话

**fact 账本是端点，因果图是路径。** 作者实测「fact＋剧情 DAG 能有效提高创作质量」——本批把这条经验从「子代理按纪律手跑」变成产品能力：账本自动长出因果图、图上能直接改、推演候选带着功能与代价来、写每一章之前先拿到有界的备课包。两份蓝图在「事实增量回写」处合流，**每条回写的事件就带 causes 边，一次落账**。

## 一、决策记录（监督线裁定，不再回问作者）

| # | 疑点 | 裁定 | 为什么（只看一条：抬不抬创作能力） |
|---|---|---|---|
| 1 | 三层图并存：世界书人物／事件图、enrich 章级因果图、新 factGraph 事件级因果图 | **factGraph 是唯一叫「因果图」的东西**。enrich 那张在界面改称「章级脉络（旁证）」，不删不迁，并作为「模型提议因果边」的提示输入（章级边缩小模型要看的事件对） | 同屏两张「因果图」只会稀释；账本锚定的那张可审计、可编辑。重复物变成提示素材 |
| 2 | 幽灵边今天没有数据源（筛掉即丢） | **做**。每拍落「被筛候选＋档位＋理由」，上限 8 条／拍；只留候选文本与理由，不留推演展开 | 反事实游览与设计板是可玩性的核心；没有「这条路为什么没走」，因果图只是报表 |
| 3 | hypothesis 只有「种」没有「收」（全仓无 `open:false`） | fact 模块新增**唯一收束函数**；调用方只有两处且都要作者采纳：① 推演结算（采纳「揭示」类候选，或了结由 hypothesis 接出的前线）② 正文增量回写的待确认卡（作者勾「本章了结了 X」）。伏笔对照**只读**，只能建议 | 三个写者各写各的账本没法信；单一写路径＋人在环 |
| 4 | 既有库（水浒）的 fact 条目没有 causes，只读投影会是「只有点没有边」 | 因果图视图**同单带手连边**（图上拖一条线即落账，走 fact 写通道＋diff log）；模型提议因果边随增量回写交付 | 否则 DAG 要等写完几章才有东西看，可玩性归零 |
| 5 | 读者知情账本谁写 | 随**事实增量回写**同一遍读正文时产出（标「本章向读者揭示了哪些事实」），作者可改；不另开抽取任务 | 同一遍模型调用顺手拿到，边际成本近零；且它正是双布局「叙事 vs 因果」错位的数据 |
| 6 | fact 加字段动不动冻结格式 | `fact.data/v3` **加可选字段**（`causes`／`seededAt`／`resolvedAt`／`open`），不升版本、不迁移；旧库缺字段＝空图不报错 | 作者真库零迁移风险；金样不动 |
| 7 | 备课包归属与视角 | 登记为 prose 内核件新能力 **`prose.compose@1`**（经能力句柄取用，避免成为转供叶）；带 `view`：`writer`（默认，防剧透「看到第 N 章为止」）／`author`（全知，给剧情优化等结构类模块） | 写章的 agent 不能被剧透；做结构建议的模块要看全局。一个参数两种用法 |
| 8 | 前情格的摘要来源 | 吃 enrich 槽位① 的 `chapterSummaries`；没有则用 fact 剧情事件标题兜底，并在格里提示「跑一次语义增补可得完整前情」 | 摘要已经在 `wiki.json` 里，不新造 job |
| 9 | 事实回写的触发 | 章节保存后出「回写事实」待确认卡，**作者采纳才写**；不自动写 fact | 自动写会绕开作者裁定；卡走既有待确认→采纳机制 |
| 10 | 备课包要不要落盘 | 备课包本体是纯投影，可重算，**不落盘**；知识格的问答结果按「章 hash＋问题」缓存落 `<库>/.openstory/drafts/knowledge/`（沿用既有 drafts 目录约定） | 投影不是状态；花了模型的问答结果才是「已产生」的内容，OS-89 要求落本地 |
| 11 | DAG 渲染复用什么 | 复用挂载／卸载纪律与令牌现读约定；**DAG 双布局新写渲染件**（新视图文件，`app.js` 零增长），不改 `public/graph.mjs` | 力导向排不出拓扑序；`graph.mjs` 被 `app.js` 四处直调，动它必增行 |
| 12 | LLM 通道 | 一律走 `src/host/providerTasks.mjs`（OS-262 已交付）；不新造配置面 | 已落定，蓝图 §九 裁定项作废 |
| 13 | 格子预算 | 大纲节全量／世界书 ≤8 条／前情 ≤2 千字／知识格 ≤2 问；超限裁剪不报错 | 蓝图保守默认，跑起来再调 |
| 14 | 验证 | **不排 TEST 双盲对比批次**（TEST-002、20 题统计不进排期）；每单只写一条「做完判据」 | 作者指示 |
| 15 | 优先级 | 本批排在 OS-247～250 余量与 OS-258 B3/B4 **之前** | 「往上迭代创作能力」是原则 |
| 16 | 文风要不要设标准线（作者 2026-12-02 补充） | **不设。** 文风不打分、不排序、不进任何门禁；本地文风检测只保留「习惯表违规」这类作者自定义禁令与读数，编辑点评是意见不是红线 | 作者口径：「文风理论上没办法打分和量化，让大模型自己发挥实力」 |
| 17 | 剧情要不要标准线（作者同次补充） | **设一条宽线**：`五硬伤＋五区间＋四象限`，全部由因果图本地确定性算出，毫秒级零模型调用；**维度不合总分**；按卷／章窗口算、报最差窗口；**无数据不判绿**（没有边与伏笔时如实报「数据不足」）。其余指标只作下钻读数 | 作者口径：「剧情一定要有一个比较宽泛的标准线，可以是多个维度，但不能没有」；「好剧情是简单的同时暗藏玄机，复杂时不凌乱，每个细节都有作用」——标准线只判「坏」，不判「好」，好的部分留给作者 |
| 18 | 测试怎么进计划 | 不另立验证单，作为工单副产品入单：① TEST-001 五拍 trace 确定性重放（263／268 夹具）② 账本性质测试——多随机种子每局断言不变量（268）③ 「抽回对账」——增量回写抽完事实即对账，穿帮浮出（267）。文笔近邻对照夹具与作者修改历史挖掘**暂不做**（需作者点头读真库） | 作者指示「不必额外安排验证」；三件都是现成管线的副产品 |
| 19 | 读者知情账本落在哪（作者 2026-12-02 追加盘点后修正） | 用 fact 词表**既有**的可选字段：读者知情＝`readerCognition`（三层都有），人物知情＝`character.knowledge`，时点＝`validity`；**不另起名、不新增字段**。这些字段在词表里设计好了但从没被写过（水浒 39 条里 0 条使用） | 数据本体优化的主轴是「启用」不是「发明」；同一概念只留一个键 |
| 20 | DAG 怎么渲染 | **SVG＋CSS 令牌**，零依赖；主布局＝**章 × 线头泳道图**（确定性，同一份数据位置恒定），第二布局＝因果分层；伏笔画成跨章弧线；手连边＝点 A → 点 B 两步，键盘可达。不用力导向、不用 canvas、不用 ECharts | 这是创作工具不是可视化演示：作者要建立空间记忆、在上面动手。力导向每次重排记不住位置；SVG 的 DOM 事件、键盘可达、令牌着色都是现成的 |
| 21 | 故事源页导航与 DAG 的落点 | 形态分两组：**翻账本**（大纲｜表格，只读）／**看结构**（图表｜因果，因果可编辑）。故事源页渲染器先迁出 `app.js`（OS-275），DAG 视图（266）才能进这一页 | 因果是要在上面干活的，不该塞在图表底下当第四个子页；`app.js` 只减不增是硬约束 |
| 22 | 数据本体还差什么 | 三件：① 启用词表空置字段（OS-276）② 事件粒度到拍级并重抽水浒样本（OS-277，数据单）③ enrich 旁证（`wiki.json` 的伏笔与脉络）经同一张待确认卡提升入账（并入 267） | 水浒 10 章只有 13 条剧情、17 个事件，每章不到 2 个——按这个粒度因果图是 17 个点的空图；伏笔只活在 `wiki.json`，账本里 0 条 |

## 二、总依赖图（2026-12-03 收回重排：按真硬依赖重画）

> **为什么重排**：第一波交付后盘点代码，发现原依赖图有 5 处错标（把真硬依赖当软的、把可提前的当硬的），
> 另有三处未写进图的隐藏缺口会直接卡住后续单。下表是修正后的真依赖。

```
第一波（已交付）
  OS-263 因果契约＋hypothesis 收束＋factGraph 投影      47e0596
  OS-264 问答管线 ask                                  26e4f6f + df4aaeb
  OS-265 备课包 compose v1（三格）                       5ca50ea + 1ec3ee6
  OS-275 故事源页迁出 app.js＋导航收敛                  bb9a01b
        │
第二波（收尾＋零依赖插队）
  OS-276 数据本体：接读侧＋全字段夹具          ◀ 263
  OS-269 annotation 归一＋点评/OOC 吃备课包    ◀ 265（零依赖，可随时插）
        │
第三波（可见可玩；268 是全链数据源，必须提前）
  OS-266 因果图视图＋GET /api/fact/graph      ◀ 275、263（用 263 夹具开发）
  OS-268 候选五轴＋筛除留痕＋采纳回写          ◀ 263、276
        │
第四波（喂饱账本）
  OS-267 事实增量回写（含 enrich 旁证入账）     ◀ 263、276
  OS-277 水浒样本重抽（数据单）                 ◀ 267【唯一真硬串行】
        │
第五波（分析面）
  OS-271 结构 lint＋伏笔负债表                 ◀ 266（端点）、263
  OS-273 节奏调节＋张力曲线                    ◀ 268（function 标签）
        │
第六波（设计与标准线）
  OS-270 备课包 v2 知识格＋推演知识注入         ◀ 268、264、265
  OS-272 读者知情＋反事实＋设计板               ◀ 266、268
  OS-274 剧情标准线                            ◀ 268、266（端点）
```

### 五处依赖错标（已修正）

| 原图 | 实际 | 修正 |
|---|---|---|
| 266 ◀ 275、276、**277** | 266 可用 263 夹具开发；只有「水浒出图有边」这条**验收**要等 277 | 依赖改为 275、263；277 降为验收到位条件 |
| 274 ◀ 268、271 | 271 只是「lint 同源」的复用选择，**不是技术阻塞**；真正漏掉的是 **266 的端点** | 依赖改为 268、266；271 降为可选 |
| 273 ◀ 268、271 | 273 只读「近 N 拍功能分布」与 fronts，不读 lint | 依赖改为 268 |
| 267 ◀ 263、276 | 276 只补 `atSpan` 读法与模板，不是 267 的写入门槛；但**同改 fact 域，冲突风险高** | 保持顺序，但注明是「文件冲突规避」而非硬依赖 |
| 268 排第三波末 | 268 是 272／273／274 的**唯一数据源**（`function`／`cost`），且不依赖 267／277 | 提前到第三波，与 266 并行 |

### 三处隐藏缺口（原图未写，会直接卡住）

| # | 缺口 | 卡住谁 | 处置 |
|---|---|---|---|
| 1 | **生产侧没人把 `fronts` 喂给 `buildFactGraph`**：`deduceEngine.mjs:363-372` 的 `summarizeFronts` 只回 `id/name/value/max`，丢了 `trace`／`clocks`／`fromHypothesis`；且 `value/max` 读的是不存在的顶层字段（实际恒 0/6） | 266 的时钟压力条 | 266 范围内扩一个只读能力 `deduce.factGraphState`（`readFronts`／`readSession`），允许范围加 `src/modules/deduce/{deduceEngine.mjs,deduceCapability.mjs}` |
| 2 | **`knowledge.ask` 没有跨模块消费路径**：`askKnowledge` 只在 knowledge-base 的 handler 内被调用，该模块 manifest 无 `capabilities`（workbench 禁止），`index.mjs` 也不暴露句柄 | 270 的知识格（要从 deduce 调） | 走**端点分派**（`handlerFor('knowledgeAsk', root)`），不动边界规则 |
| 3 | **274 要给 `fact_graph` 响应加 `metrics` 字段，但该端点由 266 创建** | 274 本身 | 274 依赖补 266；266 的响应预留 `metrics: null` 占位 |

- 第一波已全部交付；第二波 276 收尾中、269 可立即开工。
- **串行派发是常态**；「可并行」只表示没有依赖，编排器一次仍派一单。
- 267 → 277 是本批唯一必须严格串行的链（277 明令复用 267 的处理器与 prompt）。

## 三、工单表

`允许改动范围`是硬约束（越界＝返工）。每单默认附带：`test/**`、`ARCHITECTURE.md`、`docs/number-anchors.json`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`README.md`（仅当前实测那一行的数字）、`AGENTS.md`（仅 `npm test` 注释里的测试数）、本单工单文件——后两个是数字回写面，OS-275 实录：漏了会让数字锚门禁必红。下表不再重复。

| 工单 | 标题 | 依赖 | 允许改动范围（除默认附带） | 风险 | 做完判据 |
|---|---|---|---|---|---|
| **OS-263** | 因果契约、hypothesis 收束与 factGraph 投影 | 无 | `src/modules/fact/**`、`src/modules/deduce/engine/{factGraph.mjs,settle.mjs,fronts.mjs,turn.mjs,sessionState.mjs,sceneContext.mjs,patchChannel.mjs,index.mjs}`、`src/modules/deduce/{index.mjs,deduceCapability.mjs,deduceEngine.mjs,deduceSession.mjs,module.manifest.json}`、`src/modules/roleplay/handlers.mjs`（采纳落库处与推演回合／结算处理器）、`src/api/contracts/fact.mjs`（仅 `deduceSettle` 加可选 `frontId`）、`src/protocol/capabilityImplementations.mjs`、`test/fixtures/**`、`docs/FACT-FIRST.md`（新增可选键的说明） | 高（fact 写路径） | TEST-001 §8.3 五拍 trace 固化为夹具→投影出图：事件／时钟链／悬空／幽灵／五类边要素齐；收束函数被结算路径调用（贴调用点）；无环与种收对账有单测 |
| **OS-264** | 问答管线 ask（一个管线三个消费面） | 无 | `src/modules/knowledge-base/**`、`src/api/contracts/knowledgeBase.mjs`、`src/host/hostTools.mjs`（仅加 `runText`）、`src/host/mcp.mjs`（仅加 `openstory_ask`）、`public/views/knowledgeBase*.mjs`、`public/index.html`、`docs/mcp/**`、`docs/DEMO.md`、`tools/acceptance/acceptance.mjs`（仅 S1.1 覆盖面）、`tools/verify/knowledge-shuihu-demo.mjs`（仅演示查询清单） | 中 | 「三品官员的老婆该叫什么」→ 含「淑人」＋引用官爵速查；引用可点开原文；空命中明说无据、不凭记忆答；模型不可用回类型化错误；MCP 工具数 69 |
| **OS-265** | 备课包 compose v1（大纲格＋世界书格＋前情格） | 无 | `src/modules/prose/**`、`src/protocol/capabilityImplementations.mjs`、`src/api/contracts/chapters.mjs`、`src/api/handlers/chapters.mjs`、`src/host/mcp.mjs`、`docs/mcp/**`、`docs/DEMO.md` | 中 | 水浒第 5 章 `view=writer` 出三格，每格在预算内；同章 `view=author` 世界书格条目不同；超限裁剪不报错 |
| **OS-266** | 因果图视图：章 × 线头泳道 DAG、手连边、时钟压力条、写作前沿线 | **275、263**（277 仅验收） | `public/views/**`（新渲染件）、`public/index.html`、`public/app.js`（只减不增）、`public/views/registry.mjs`、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`src/host/mcp.mjs`、`public/views/workbenchViews.mjs`、`test/helpers/pageMatrix.mjs`、`docs/mcp/**`、`docs/DEMO.md`、**`src/modules/deduce/{deduceEngine.mjs,deduceCapability.mjs}`（隐藏缺口 1：扩只读能力 `deduce.factGraphState`）** | 中高 | 水浒库进故事源「看结构 · 因果」出图（节点数与 OS-277 样本一致、有边）；叙事／因果两布局切换有位移动画；点 A 点 B 连一条边→fact 多出 `causes` 且 log 有 diff；675px 档退化为因果卡片可读 |
| **OS-267** | 事实增量回写：待确认卡、因果边提议、读者知情、enrich 旁证入账 | 263、276（276 是文件冲突规避，非遗写门槛） | `src/modules/fact/**`、`src/modules/chapters/**`、`src/api/contracts/{fact,chapters}.mjs`、`src/api/handlers/{fact,chapters}.mjs`、`src/host/mcp.mjs`、`public/views/**`、`AGENTS.md`（落盘表） | 高（fact 写路径） | 保存一章后出增量卡→采纳后 fact 多出本章实体／事件，事件带 `causes`；卡里可勾「本章了结了 X」→ hypothesis `open:false`；`wiki.json` 里的伏笔可作为候选入卡；读者知情写进 `readerCognition` |
| **OS-268** | 候选五轴、提议器 v2、筛除留痕、采纳回写带边／生成草稿 | 263、276 | `src/modules/deduce/**`、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`public/views/deduceViews.mjs` | 高（推演核心） | 推演一局每拍候选带功能／代价；被筛候选在 log 里带档位与理由（≤8／拍）；采纳 ▮ 后因果图自动长出本局子图；✦ 生成草稿走待确认→快照闸 |
| **OS-269** | annotation 归一化；文风／OOC／点评吃备课包 | 265 | `src/modules/analysis/**`、`src/api/contracts/system.mjs`、`src/api/handlers/system.mjs`、`public/views/analysisHub.mjs`、`public/analysisModules.mjs`、`public/app.js`（只减不增） | 中 | 四模块结果走同一渲染路径（高亮／gutter／列表）；`dismiss` 刷新不复活；无世界书人物时 OOC 明说先建条目；旧 `modules.{editor,ooc,plot}` 结果打开仍可见 |
| **OS-270** | 备课包 v2 知识格＋推演 ✦ 知识注入 | 264、265、268（**隐藏缺口 2：`knowledgeAsk` 走端点分派，不引模块内部**） | `src/modules/prose/**`、`src/modules/deduce/engine/candidates.mjs`、`src/modules/knowledge-base/**` | 中 | 备课包四格齐（知识格 ≤2 问，结果落 drafts）；推演官礼类场景的 ✦ 候选带考据来源；知识库不可用时推演照常出 ✦ 并标「无考据」 |
| **OS-271** | 结构 lint、伏笔负债表两卡＋伏笔 fact 对照 | 263、266（端点）（267 仅「标记了结」按钮） | `src/modules/deduce/engine/**`（lint 纯函数）、`src/modules/analysis/**`、`public/analysisModules.mjs`、`public/views/**` | 中 | 无 fact 库时伏笔回退文本扫描；有 fact 库时报出「种了没收／收了没种／时点错乱」；lint 报自环／死支线／单点依赖／悬空超龄；负债表点行跳种点 |
| **OS-272** | 读者知情视图、反事实游览、设计板（种债／弧光） | 266、268 | `src/modules/fact/**`、`src/modules/deduce/engine/**`、`src/modules/prose/compose.mjs`（大纲格显示计划债）、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`public/views/**` | 中高 | 点幽灵边看得到被筛候选与理由；图上种一条悬空 hypothesis 并挂到未来章→下一章备课包大纲格看得到；叙事布局里读者知情写入点与 POV 写入点错位可见 |
| **OS-273** | 节奏调节闭环＋张力曲线接 fronts | **268** | `src/modules/deduce/engine/**`、`public/analysisModules.mjs`、`public/views/**` | 中 | 连续铺垫过密时下一拍配方推转折；配方只是建议，候选数不被硬限；没开推演的作品剧情曲线回退文本情绪不报错 |
| **OS-274** | 剧情标准线：五硬伤＋五区间＋四象限（「剧情体检」卡） | **268、266（端点）**（271 仅「lint 同源」可选） | `src/modules/deduce/engine/**`（度量纯函数）、`public/analysisModules.mjs`、`public/views/**`、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`（`fact_graph` 响应加 `metrics` 字段） | 中 | 每个硬伤各有一个「必报」夹具；无边的图如实报「数据不足」不判绿；水浒样本不显示任何红色区间；界面没有总分 |
| **OS-275** | 故事源页迁出 `app.js`＋导航收敛（翻账本／看结构） | 无 | `public/app.js`（只减不增）、`public/views/**`、`public/index.html`、`test/helpers/pageMatrix.mjs` | 中 | 故事源页三形态、换书、选条目、图表点击开章全部照旧（纯搬家，DOM 与 data 属性不变）；`app.js` 净减；导航出现「看结构」组与「因果」入口占位 |
| **OS-276** | 数据本体：启用词表空置字段（`readerCognition`／`knowledge`／`relations`／`validity`／`span`／`rhythmSpec`） | 263 | `src/modules/fact/**`、`src/modules/deduce/engine/{sceneContext,factGraph}.mjs`、`test/fixtures/**` | 中高（fact 校验器） | 带这些字段的夹具过校验并被 `sceneContext`／`factGraph` 读到；没有这些键的旧夹具与水浒现有 39 条行为不变；字段名全部取自词表，无新增键 |
| **OS-277** | 事件粒度到拍级＋水浒样本重抽（数据单） | 267 | `samples/水浒传/故事源/**`、`samples/水浒传/README.md`、`tools/samples/**`、`test/fixtures/**`、`test/**`（样本数字断言等价更新）、`docs/DEMO.md`、`docs/FACT-FIRST.md`、`README.md` | 中 | 水浒 10 回事件 ≥40，每条带章锚点与章内序，事件带 `causes`／`function`；`.operations.jsonl` 有本次操作记录；样本洁净门禁照过 |

**MCP 工具面：68 → 72**（`openstory_compose`／`openstory_ask`／`openstory_fact_write`／`openstory_fact_graph`），分别随 265／264／267／266 落地；每单同步 `docs/mcp/*.md`、`test/mcp.test.mjs`、`DEMO.md` 与 S1.1 覆盖面。

## 四、每单的任务、不做与细扣点

「细扣点」是蓝图没写死、**执行者在门禁内自己定**的实现细节，不需要回问作者；定了就写进施工回报。

### OS-263 · 因果契约、hypothesis 收束与 factGraph 投影

**任务**

1. 字段（`fact.data/v3` 可选键，校验进 `factFileStore`／`factPack`）：事件级 `causes: string[]`（引用条目或事件 id）与 `function`（戏剧功能，OS-268 的枚举：推进／转折／揭示／压制／缓冲／铺垫／人物）；hypothesis 条目的 `seededAt`／`resolvedAt`（拍号或章号，二选一有值即可）与 `open`。
2. **唯一收束函数**（fact 模块内，经 `writeFactFile`，带 `.history` 与 `recordChange`）：入参 hypothesis id＋收束锚点；重复收束幂等。
3. 结算路径接调用点：`settle` 采纳「揭示」类候选、`fronts` 了结 `fromHypothesis` 前线时，调收束函数。`settleHypothesis` 落新 hypothesis 时写 `seededAt`。
4. `factGraph.mjs`（纯函数、零 I/O，照 `sceneContext` 门风）：入参 fact 条目＋推演会话状态，出参节点四类／边五类；`causes` 悬空引用（指向不存在的条目）跳过并计入 `warnings`。
5. 校验规则（纯函数）：无环检测；种收对账（「铺垫」类候选采纳时必须挂 hypothesis，「揭示」类必须挂靠已有 hypothesis）；▮必然节点可回放到根。
6. 把 TEST-001 §8.3 的五拍 trace 固化为 `test/fixtures/` 夹具，作为投影金样输入。
7. 经 `deduce.engine@1` 能力句柄暴露 `factGraph` 与校验规则（消费方：266 视图、271 lint、MCP `fact_graph`）。

**不做**：不做可视化（266）；不改 enrich 槽位②（只改界面称呼，归 266）；不写被筛候选留痕（268）。

**细扣点**：hypothesis 收束锚点用拍号还是章号（推演落的用拍号，正文回写的用章号，投影两者都认）；`causes` 指向的条目被删／合并时的处理（跳过＋warning，不做级联）；对账规则在**采纳时**拒收还是**构图时**报警（建议构图时报警、采纳时只对「揭示」类拒收）。

### OS-264 · 问答管线 ask

**任务**

1. `askKnowledge()`（knowledge-base 模块内，与 `KnowledgeSearchService` 同模块）：`scope:'global'` 检索（沿用既有全局语义与逐库诊断）→ 组装「命中文档段＋问题」→ LLM 单次（注入的 `llmPort`）→ 解析为 `{ answer, citations[], diagnostics }`。
2. 引用纪律：要求模型输出引用序号；序号越界或指向未命中的 chunk 即丢弃该句引用；**检索空命中时不调模型**，直接回「知识库无相关内容」。
3. 端点 `knowledgeAsk`（`POST /api/knowledge/ask`，归 knowledge-base 模块）：入参沿用 `knowledgeSearch` 的范围参数（`scope`／`libraryIds`／`categories`）＋ `query`；错误类型化（`RUNTIME_MISSING`／`INDEX_NOT_READY`／`PROVIDER_UNAVAILABLE`）。
4. MCP `openstory_ask`：HTTP 薄适配。
5. Agent：`openstory_ask` 让 agent 拿到带引用的答案；`systemPrompt` 的参考行口径不变。
6. 知识库面板：搜索框旁「问」模式，答案卡带引用，点击打开对应库的原文档（沿用 `libraryId + documentRef`）。
7. 问答结果按 `(root, queryHash)` 缓存落 `<库>/.openstory/drafts/knowledge/`；无 root 的调用不落盘。

**不做**：不做多轮对话；不做推演提议器注入（270）；不动检索基建与索引链。

**细扣点**：`llmPort` 的来源——沿用 `enrichRun` 的做法（handler 取运行时后包成 `prompt→text` 端口），或经 `context.resolve` 取，**以过 S2.4' 为准**，不许在模块里复制一份端口构造；十秒级调用是否进任务球（能拿到 `submitJob` 就进，拿不到同步返回并在响应里标 `async:false`）；「问」模式默认范围跟随面板当前筛选还是全局（建议全局，面板筛选只影响目录）。

### OS-265 · 备课包 compose v1

**任务**

1. prose 内核件新增能力 `prose.compose@1`：`compose({ root, chapter, view })` → `{ chapter, view, outline, worldbook, recap, knowledge: null, budget, clipped[] }`。
2. 大纲格：splice `正文/大纲/part-NN.md` 的 `## 第N章` 节（OS-260 读通道），全量。
3. 世界书格：图谱邻域＋tag 关联，≤8 条；`view=writer` 时经 `notesVisibleAt()` 做「看到第 N 章为止」过滤，`view=author` 不过滤。
4. 前情格：`chapterSummaries`（`*.wiki.json`）按章拼到 N−1，≤2 千字；缺则用 fact 剧情事件标题兜底并返回 `recap.degraded:'no-enrich'`。
5. 裁剪顺序：前情 → 世界书 → 大纲（大纲不裁）。
6. 端点（chapters 域）＋ MCP `openstory_compose`（入参章号与 `view`）。

**不做**：知识格留空位（270）；备课包不落盘；不改 agent 写章的 prompt（接消费方归 269／270）。

**细扣点**：能力登记处（`capabilityImplementations.mjs`）与 manifest `capabilities[]` 的同步；世界书取数经既有世界书读能力句柄，不直引 `worldbook/` 内部；`part-NN` 分片边界（100 章一片）下的章号换算。

### OS-266 · 因果图视图（章 × 线头泳道 DAG）

**定位**：这是创作工具，不是图可视化演示——作者要靠它建立空间记忆、在上面动手。落点是故事源页「看结构」组下的「因果」形态（OS-275 已留入口），本单只做「浏览」模式与手连边；「设计」模式归 272。

```
 章       1      2      3      4      5      6      7     …     12
 时钟    [毒宴 □□□ ──────────────────────── ■■■ 触发]
 朝局    ●──────╮──────────●──────╮─────────╳            ┊
                ╰ 高俅旧怨 ～～～～～～～～╯             ┊
 林冲                  ●───────╯────●╌╌╌╌╌▶ ？         ┊
                                                       写作前沿
```

**任务**

1. **渲染件**（`public/views/` 下新文件，SVG＋CSS 令牌，零依赖）：不用 canvas、不用 ECharts、不改 `public/graph.mjs`。规模口径 ≤500 节点／≤800 边。
2. **主布局＝章 × 线头泳道图**（确定性：同一份数据每次打开位置相同）：横轴＝章（叙事时间），纵轴＝线头（未收悬念／活跃前线／脉络）；边从左向右画曲线；**伏笔的种与收是一道横跨多章的弧**，未收的伏笔右端是虚线伸向「？」；时钟是泳道顶部的压力条（格子数＝阈值，事件推进画短边指上去）。
3. **第二布局＝因果布局**（按因果层级分列，闪回归位）；两布局切换用位移动画（节点从旧位置滑到新位置）——**动了位置的就是倒叙／闪回**。无章锚点的推演事件排在所属会话当前章之后，标「未入正文」。
4. **节点是卡片**：事件名（截断）＋功能色条＋来源徽章（▮⚙✦）；边三色。幽灵边有数据就画，但**默认隐身**，开「显示被否决的路径」才以虚影出现（完整数据待 268）。
5. **窗口而非全图**：默认当前章 ±2 章；顶部缩略条（照编辑器滚动条缩略图），点击跳转；选中节点→高亮因果上游与下游，其余降到 15% 透明；点空白复位（沿用世界书图谱「点节点看邻域、点空白复位」的语法）。窗口外不渲染；`contentRevision` 作布局缓存键。
6. **手连边＝点 A → 点 B 两步**：点第一个节点进入连线态（它高亮、其余淡出、顶部出提示条），点第二个即成边；Esc 取消；键盘可达（Tab 到节点、Enter 起连、Enter 确认）；拖拽只作增强不作前提。成环时第二个节点抖动＋行内提示，不弹窗。删边同理。经 fact 写通道，`.history`＋`recordChange`。
7. **写作前沿线**：已写区在左、未来区在右（斜线底纹），中间一条竖虚线；这条线就是 OS-274「叙事前沿」的视觉定义。
8. **窄面板**：≤675px 不压扁图，退化为「当前章因果卡片」（每个事件一张卡，列上游三条、下游三条）；画布横向可滚，遵守 OS-114 纸面下限。
9. 端点 `GET /api/fact/graph`；MCP `openstory_fact_graph`（只读）。
10. 故事源页「enrich 旁证：因果图 N 节点 / M 边」改称「章级脉络（旁证）」。

**不做**：不做力导向与自由拖动节点（会破坏「横轴＝叙事时间」）；不做 3D、无限画布；不引 DAGre／d3；不做反事实游览与设计板（272）；不做「出版级」自动美化。

**细扣点**：线头的分泳道规则（先按 enrich `threads`＋open hypotheses，无则每条因果链一泳道）；因果布局的同层稳定次序（按章／拍）；章锚点来源（`provenance.chapters` 与 OS-277 的章内序）；点节点进哪里（故事源条目详情）；两布局切换的动画时长与 `prefers-reduced-motion` 降级。

### OS-267 · 事实增量回写

**任务**

1. 抽取（LLM job，走 providerTasks）：输入本章正文＋现有 fact 条目索引，输出增量——新实体／新事件（带 `causes` 与 `function`）／状态变更／**本章向读者揭示的事实**／**建议新种的 hypothesis**（本章埋下、尚未了结的钩子，落 `seededAt`）／**建议了结的 hypothesis**／**建议的因果边**（提示里带 enrich 章级脉络作为候选对）。
2. 待确认卡：逐条可勾选；「本章了结了 X」勾选即调 OS-263 的收束函数；采纳才写，经 `writeFactFile`，`.history`＋`recordChange`。
3. 触发点：章节保存后的提示条「回写事实」＋右栏入口；失焦自动保存**不**触发。
4. 幂等：按条目别名键＋正文 hash 去重；重复抽取不产生重复条目。
5. 读者知情条目随卡落账——写词表既有的 `readerCognition`（决策 19），作者可改。
6. MCP `openstory_fact_write`：同一处理器的 HTTP 薄适配（preview→adopt 两步，不提供「一步直写」）。
7. AGENTS.md 落盘表补「增量卡」位置（沿用 `.openstory/drafts/<模块>/`）。
8. **抽回对账**（决策 18-③）：抽完即对账，结果作为卡上的只读提示——本章出现、但 POV 按知情账本不该知道的事实（疑似穿帮）；正文看似了结、账本仍 open 的悬念；引用了账本里没有的实体。只提示，采纳与否由作者定。对账本身是确定性的，模型只负责抽取。
9. **enrich 旁证入账**（决策 22-③，两个家合流）：`*.wiki.json` 的 `foreshadows[]`（chapter／text／target／status／byChapter）与 `threads[]` 进同一张增量卡，作为「建议新种的 hypothesis」候选；采纳后落 fact hypothesis 条目（`seededAt`＝chapter，已了结的带 `resolvedAt`＝byChapter）。enrich 产物本身不改。

**不做**：不自动写 fact；不重跑全量 enrich；不改 `script_to_fact` 的既有行为（只复用写约定）；不做 LLM 当裁判的文学性判定。

**细扣点**：抽取 prompt 的出处纪律（沿用 enrich 的 `TRACE_HEADER`：章号依据／三态置信／引用≤40 字）；增量卡落 `.openstory/drafts/` 的哪个模块名（按命名表 `LOG_MODULES` 取，不许自起名）；建议了结 hypothesis 只是建议，采纳才收束。

### OS-268 · 候选五轴、提议器 v2、筛除留痕、采纳回写带边／生成草稿

**任务**

1. 候选对象扩 `{ function, clockEffects[], ledgerWrites[], characterDelta, cost }`；功能枚举：推进／转折／揭示／压制／缓冲／铺垫／人物（单选）。
2. `DEDUCE_DRAMA_SYSTEM_PROMPT` v2：功能配方（本拍请求的功能分布）＋ proposals schema 扩 `function/cost/reveals`；输出不合法（功能不在枚举、`reveals` 指向不存在的 hypothesis）即拒收该条并留痕。
3. **筛除留痕**：确定性两档筛并落 `state.log`——`world`（`refs` 含未知实体）／`pov`（`refs` 含 POV 不知情实体，查 sceneContext 的 `known`）／`author`（作者否决，补记候选文本）；每拍上限 8 条；只留候选文本与理由。
4. 采纳回写带边：▮ 采纳写 fact 事件并带 `causes`；「揭示」类采纳调收束函数。
5. ✦ 采纳可选生成正文草稿：走 `deduceNarrative`（成书叙述体，与问答体互不共用）→ 待确认卡 → 快照闸。
6. 推演面板：候选卡显示功能徽标与代价。
7. 采纳落账时把 `function`／`cost` 写到 fact 事件上（274 的度量与 273 的配方都读它）。
8. **账本性质测试**（决策 18-②）：多随机种子各跑一局，每局结束断言不变量——▮ 必然节点可沿 `causes` 回放到根；时钟只进不退、满格必触发；「铺垫」类采纳必挂 hypothesis、「揭示」类必挂靠已有 hypothesis；无悬空引用；被筛候选留痕 ≤8 条／拍。另把 TEST-001 五拍 trace 用录好的骰点与假 `llmPort` 在真引擎里**确定性重放**一遍（决策 18-①），断言与 §8.3 的拍序、时钟终态、新 fact 条数一致。

**不做**：不做配方自动计算（273）；不做反事实浏览 UI（272，本单只产数据）。

**细扣点**：POV 档筛的「不知情」判定口径（`sceneContext.known` 的时点）；trace 体积上限（超限丢最旧的非本局幽灵边）；`ledgerWrites` 与三本账字段对齐（POV／读者／世界）。

### OS-269 · annotation 归一化；文风／OOC／点评吃备课包

**任务**

1. `src/modules/analysis/` 新增 `normalize.mjs`：统一 annotation schema（`id/module/severity/anchor{para,quote,offset}/title/detail/suggestion/actions/source`）；四模块结果归一；指纹与 `dismiss` 过滤。
2. `dismiss` 落 `.openstory/analysis/dismissed.json`（按 chapter＋anchor 指纹）；缓存沿用 `.openstory/analysis/<file>.json` 与 `textHash` 口径。
3. 旧形状 `modules.{editor,ooc,plot}` 一次性迁移为 annotation 形状（迁移失败保留旧文件只读，不丢结果）。
4. 前端：高亮／gutter／侧栏列表同一渲染路径；剧情优化的提案作 `kind:'proposal'`（同 schema＋`diff`），不进正文批注。
5. 编辑点评、OOC、剧情优化三个模块的输入改为 `prose.compose@1`（点评用 `view=writer`，剧情优化用 `view=author`，OOC 只取世界书格）。
6. OOC 依赖显式化：世界书无人物条目时明说「先建人物条目再跑 OOC」，允许手选角色，不静默降级。
7. OS-261 §八遗留两项在施工回报里补记结论：OOC 粒度＝每角色一句结论（已随 P3 落地）；提案＝建议＋diff 预览、合入需作者确认（已随 P4 落地）。

**不做**：不做文风的 LLM 复核（本地规则已覆盖，等作者点名）；不改三档权限语义。

**细扣点**：`quote` 二次定位的模糊匹配阈值；`dismiss` 与 `analysisStatePut` 的写入次序；`paintDocAnnotations` 的段索引对齐。

### OS-270 · 备课包 v2 知识格＋推演 ✦ 知识注入

**任务**

1. 知识格：从大纲节与世界书条目抽概念（本地，按世界书条目名匹配）→ 最多 2 问 → 调 `askKnowledge`；结果按「章 hash＋问题」缓存落 `drafts/knowledge/`；正文变即失效。
2. 推演 ✦ 提议器加知识通道：`dramaCandidates` 的简报里追加「考据段」（**命中文档段＋引用**，不是转述答案）；预算超限时先砍考据段再砍 factPack。
3. 知识库不可用：推演照常出 ✦，候选标「无考据」。

**不做**：不做知识库正文侧栏 UX；不改检索排序。

**细扣点**：概念抽取的召回（世界书条目名＋别名）；考据段条数上限；缓存键里 `contentRevision` 是否参与（参与则索引更新自动失效）。

### OS-271 · 结构 lint、伏笔负债表两卡＋伏笔 fact 对照

**任务**

1. lint 纯函数（`deduce/engine`，吃 factGraph）：自环；入度出度双零＝死支线；入度爆高＝单点依赖；悬空超龄。
2. `analysisModules` 新增「结构 lint」与「伏笔负债表」两卡（卡级 `analyzeEnabled` 与模块级启停都继承）。
3. 伏笔审计升级：有 fact 库时做「fact 悬念 × 正文文本」双向对照——种了没收／收了没种／时点错乱；「收了没种」的正文侧判定沿用现有 `foreshadow-audit` 的文本扫描；对照发现「正文看似已收、账本仍 open」时给「标记了结」按钮（调收束函数，作者点了才写）。无 fact 库时回退文本扫描。
4. 负债表：所有 `open` hypothesis 按「已悬拍数／关联章节／种的来源」列表，点行跳种点。

**不做**：不做自动收束；不做节奏配方（273）。

**细扣点**：「爆高」的入度阈值（建议 >5 起报、可配置常量）；「超龄」以拍还是章计（有章锚点用章，否则用拍）。

### OS-272 · 读者知情视图、反事实游览、设计板

**任务**

1. 读者知情视图：读 `readerCognition`（决策 19），在叙事布局里叠加「读者知情写入点」，与 POV 写入点错位处高亮（倒叙／误导一眼可见）。
2. 反事实游览：点幽灵边进入支线视图，显示被筛候选、档位与理由；只读。
3. 设计板模式（因果形态的「设计」模式，接 OS-266 的「浏览」模式）：在**未来区**（写作前沿线右侧）点「＋种一个伏笔」，即在对应章的位置生成一个悬空弧的起点；种下的 hypothesis 带状态标记 `planned`，**不**被伏笔负债表算作「已种未收」；下一章备课包的大纲格列出挂在 N 的计划债。**唯一有意义的拖拽**：把一个计划中的事件从某章拖到另一章（只改挂载章，已写事件不可拖）。
4. 弧光检查：跨章看角色增量链（读候选 `characterDelta`）；旧数据无该字段时显示「无增量记录」。

**不做**：不做叙事顺序自动规划；幽灵边不保留被拒候选的完整推演展开。

**细扣点**：`planned` 状态在 fact 条目上的表示（`status` 取值扩展还是独立键，以不改既有状态机为准）；种债的落盘走 fact 写通道。

### OS-273 · 节奏调节闭环＋张力曲线接 fronts

**任务**

1. 配方计算（纯函数）：近 N 拍功能分布 → 下一拍功能配方（建议权重）；连续铺垫过密推转折，压制过久推缓冲。
2. 配方进 `DEDUCE_DRAMA_SYSTEM_PROMPT` v2 的「功能配方」段；**只是建议**，不硬限候选数、不替作者选。
3. 作品级剧情曲线的张力读数：开了推演的作品吃 fronts 时钟数据；没开的回退文本情绪；混合数据按章拼接并在图例标明来源。
4. 推演面板显示当前配方与「近 N 拍功能分布」小条。

**不做**：不承诺自动节拍表；不做配方的持久化设置页（常量起步）。

**细扣点**：N 与「过密」阈值（建议 N=5、同类功能 ≥3 即推对冲功能）；混合数据的接缝处理。

### OS-274 · 剧情标准线：五硬伤＋五区间＋四象限

**定位**：作者口径——文风不设线，剧情设一条**宽线**：「好的剧情是简单的同时暗藏玄机，复杂的时候不凌乱，每一个细节都有对应的作用」。标准线只回答「这个剧情有没有结构性的坏」，**不回答「好不好」**——好由作者判。全部指标由因果图（OS-263 投影）本地确定性算出，毫秒级、零模型调用，所以既不会被裁判模型的偏好带偏，也没有调用成本。

**任务**

1. 度量纯函数（`deduce/engine`，吃 factGraph，照 `sceneContext` 门风），分三层：

   **五硬伤（二元，命中即红，与 OS-271 的 lint 同源）**

   | 硬伤 | 判定 | 对应作者的话 |
   |---|---|---|
   | 收了没种 | `reveals` 指向的 hypothesis 没有种点 | 伏笔收得好不好 |
   | 必然无因 | ▮ 节点无法沿 `causes` 回放到根 | 每个细节都有来路 |
   | 因果成环 | `causes` 子图有环 | 逻辑自洽 |
   | 孤岛事件 | 事件节点所在连通分量不含任何根 | 每个细节都有作用 |
   | 时钟违例 | 时钟倒退，或满格未触发 | 张力守时 |

   **五区间（起始带宽，待回测校准；报最差窗口，不报全书均分）**

   | 区间 | 公式 | 起始带宽 | 对应作者的话 |
   |---|---|---|---|
   | 死节点率 | 入度＝0 且出度＝0 的事件／事件总数（排除叙事前沿：最后一章或最后 3 拍） | ≤5% 绿 · ≤15% 黄 · 红 | 每一个细节都有对应的作用 |
   | 应收未收率 | 悬龄超窗的 open hypothesis／曾种下的 hypothesis 总数 | ≤15% 绿 · ≤30% 黄 · 红 | 伏笔收得好不好 |
   | 巧合解题率 | 收束前线的事件里，入边全是 ✦ 或没有入边的占比 | ≤20% 绿 · ≤35% 黄 · 红 | 冲突制造得妙不妙（巧合可以开局，不能解题） |
   | 同时在线线头数 | 某章窗口内：未收悬念＋活跃前线＋未闭合脉络 的数量（取全书画像里的峰值） | ≤6 绿 · ≤9 黄 · 红 | 复杂的时候不凌乱 |
   | 复用率 | 承担 ≥2 种边角色的事件占比（既导致又揭示、既推进时钟又铺垫……） | ≥25% 绿 · ≥10% 黄 · 红 | 简单的同时又暗藏玄机（一石多鸟） |

   **四象限（读数，不判定）**：横轴＝同时在线线头数（繁简），纵轴＝组织度（复用率与交汇率的均值）。

   | | 组织度低 | 组织度高 |
   |---|---|---|
   | **线头少** | 简而浅（温吞） | **简而深（暗藏玄机）** |
   | **线头多** | 繁而乱（凌乱） | **繁而清（鸿篇）** |

   **下钻读数（只显示，不判定）**：种收距离（＜2 章像预告、超窗像烂尾）· 种收之间的推进次数（0＝突然收）· 无冲突段（没有活跃前线的最长连续章数）· 时钟结局分布（触发／纾解／弃置）· 汇流度（由 ≥2 条线头共同推进的前线占比）· 有代价的收束占比（读 OS-268 的 `cost`）· 线头交汇率 · 单点依赖（最大入度）· ▮⚙✦ 来源配比 · 同功能最长连续段。

2. 「剧情体检」卡（`analysisModules`，作品级）：五硬伤逐条状态＋五区间条（卷／章窗口，最差窗口置顶）＋四象限落点；**没有总分、没有排名、没有「评分」字样**。点区间行跳到 OS-271 的负债表或 OS-266 的因果图对应位置。
3. `openstory_fact_graph` 响应新增 `metrics` 字段（只加字段，不改既有形状）；MCP 工具数不变。
4. **无数据不判绿**：图里没有 `causes` 边或没有任何 hypothesis 时，相关区间显示「数据不足（先回写事实或手连因果边）」，不算绿、不算红、不进硬伤统计。
5. 夹具（近邻对照）：一份结构完好的图（TEST-001 重放产物）＋五份「只改一处」的坏图，每份恰好触发一个硬伤；水浒样本跑一遍，不许出现红色区间（水浒要先经 OS-267 回写才有边与伏笔——没有就按「数据不足」如实显示）。

**不做**：不做总分与等级（S/A/B）；不做文风维度；不做 LLM 判定「妙不妙」；不按题材自动换带宽（带宽先做成常量表，题材差异留给后续）；不做跨作品排名。

**细扣点**：「叙事前沿」的界定（最后一章 vs 最后 N 拍，有推演会话时取会话当前拍）；悬龄窗口的起始值（建议 10 章或 30 拍，取有锚点的那个）；线头的「未闭合脉络」是否吃 enrich `threads.closed`（建议只作旁证、不计入峰值）；窗口大小（建议按章，长章合并）；带宽常量放哪（纯常量表，不进设置页）。

### OS-275 · 故事源页迁出 `app.js`＋导航收敛

**为什么排在最前**：故事源页的渲染器（`factViewHtml`、约 30 个 `ss*` 函数、`ssChartOption`／`mountStorySourceChart` 及 `data-ss-*` 事件分发）还留在 `public/app.js` 里（约 5573–6360 行，共约 700 行，是 OS-146 之前的遗留）。DAG 视图要进这一页，而 `app.js` 只减不增——不先迁出去，OS-266 从第一行就违约。

**任务**

1. 纯搬家：上述渲染与挂载函数迁到 `public/views/` 下的新文件（渲染件与控制器分开，照 `knowledgeBaseController` 的做法），`app.js` 只留注入与接线。**行为零变化**：DOM 结构、类名、`data-ss-*` 属性、ECharts 装载方式（`loadEcharts` 注入）、`state.ssJump`（正文页「在故事源中查看」的落点）全部照旧。
2. 导航收敛（决策 21）：形态分两组——**翻账本**（大纲｜表格）／**看结构**（图表｜因果）；「因果」本单只放入口与空态占位（「待 OS-266」），本体不做。形态 id（`outline`／`board`／`chart`）不改，显示名不改。
3. 页面矩阵里故事源页的全部 flow 不减：三形态、换书、选中条目、图表点击开章、条目溯源跳正文。

**不做**：不改 DOM 与样式；不改 ECharts 图表算法；不做因果视图本体（266）；不动世界书图谱（`graph.mjs`）。

**做完判据**：故事源页三形态、换书、选条目、图表点击开章全部照旧；`app.js` 净减（以迁出行数为准）；导航出现「看结构」组与「因果」入口占位。

**细扣点**：`views/*.mjs` 之间不许互相 import（派发规则 3）——渲染件、控制器、图表挂载三者的依赖由 `app.js` 注入；`state.factView` 归谁持有（建议仍由 `app.js` 的 state 持有、控制器只读写）；ECharts 实例的 dispose 时机与 resize 监听的清理。

### OS-276 · 数据本体：启用词表空置字段

**为什么**：fact 词表里早就设计了一批可选字段，但从没被写过——`readerCognition`（三层都有）、`character.knowledge`（知情矩阵）、`character.relations`、`validity`（双时间轴）、`plot.span`、`plot.rhythmSpec`；水浒 39 条里使用数全是 0，人物 `relations` 是 0/17。本单**不发明字段**，只做启用：形状校验、读侧归一、投影接线。

**任务**

1. 形状校验（`src/modules/fact/fact/domain/schema.js`）：为上述字段补齐校验。字段名与语义**以词表为准，不另起名**；词表里没定义形状的，由本单定并写回词表注释。
2. 读侧投影：`sceneContext` 的 `known` 接上 `character.knowledge`（有则按矩阵，无则回退现有「实体存在即已知」口径）；`factGraph` 的账本写入节点读 `readerCognition`；`factPack` 透传 `relations`／`span`。`validity` 的读取算法（`validity.js`）不动，只补校验与夹具。
3. 写侧留口：这些字段的写入方只有两处——待确认卡采纳（267）与图上操作（272）；本单不提供自动填充。
4. 金样评估记录（硬规则 1）：新增校验只对「存在该键」的条目生效；没有这些键的旧库零影响。
5. 夹具：一组带全部字段的条目（以 TEST-001 前提包的知情矩阵为底）＋一组只有既有键的条目。

**不做**：不批量重抽（277）；不改状态机（`status.js`）；不新增字段名；不改 enrich 产物。

**做完判据**：带这些字段的夹具过校验并被 `sceneContext`／`factGraph` 读到；没有这些键的旧夹具与水浒现有 39 条行为不变。

**细扣点**：`knowledge` 的形状（建议对齐 TEST-001 知情矩阵的三态：知／不知／起疑无实证）；`readerCognition` 的粒度（条目级「读者在第几章得知」）；`relations` 的谓词枚举（对齐世界书关系类型，不新造第二套）；`span` 与 `rhythmSpec` 的最小可用形状（273 会读 `rhythmSpec`）。

### OS-277 · 事件粒度到拍级＋水浒样本重抽（数据单）

**为什么**：水浒 10 回只有 13 条剧情、17 个事件，每章不到 2 个，事件也没有章内序。按这个粒度，因果图是一张 17 个点的空图——266 做出来没有图可看。本单是**数据单**：定粒度口径，并把样本重抽到拍级。

**任务**

1. 粒度口径（写进 `docs/FACT-FIRST.md`）：一条事件＝「谁（`who`）在什么动机下做了什么（`content`），导致什么状态变化」；一章 4–8 条；事件带章锚点与章内序（`index`），并带 263 的 `causes`／`function`。
2. 水浒前 10 回重抽：**复用 OS-267 的处理器与同一份抽取 prompt**（不另写第二套），逐章跑；产物入 `samples/水浒传/故事源/`，`.operations.jsonl` 记本次 operationId，revision 递增。模型不可用时停下来如实上报，不许手写冒充。
3. 随本次一并补人物的 `relations` 与 `knowledge`（276 字段的首次落地）；`wiki.json` 的 `chapterSummaries` 等不变则保留，章级脉络保留作旁证。
4. 依赖样本数字的测试等价更新（逐处说明：条目数／事件数／曲线点数）；样本洁净门禁（S3.6）照过；`README.md`／`DEMO.md`／样本 README 的数字同步。

**不做**：不改抽取算法本体（267）；不扩到 10 回以外；不改 `fact.data/v3` 格式名。

**做完判据**：水浒 10 回事件 ≥40，每条带章锚点与章内序，事件带 `causes`／`function`；`.operations.jsonl` 有本次操作记录；样本洁净门禁照过。

**细扣点**：抽取是走 267 的 HTTP 还是直接调处理器（建议直接调处理器，脚本放 `tools/samples/`）；「≥40」是下限不是目标，以每章 4–8 条为准；旧版样本是否留档（建议在 `.operations.jsonl` 留记录即可，不另存副本）。

## 五、贯穿全程的约束（施工时逐单自查）

- **边界四条**：`factGraph`／`compose`／`askKnowledge` 被两个以上模块消费时必须是能力句柄；`src/protocol/` 新增文件必须登记 README；不许出现转供叶。
- **冻结格式**：`fact.data/v3` 只加可选键；新增键须有校验与金样评估记录。
- **写通道**：fact 只经 `factFileStore.writeFactFile`；宿主只经 `hostWrite.mjs`；MCP 写操作留 `.history`；一切采纳类写入都有 `recordChange`。
- **落盘**：增量卡、问答缓存、幽灵边、`dismiss` 都是「已产生未采纳」内容，按 OS-89 落 `<库>/.openstory/`，新增位置补进 AGENTS.md 落盘表。
- **人在环**：fact 的每一次变化（增量、因果边、收束、种债）都由作者采纳或亲手操作触发。
- **文风不设线**：任何地方不许出现文风总分、文风排名或以文风为条件的门禁；编辑点评与文风检测都是提示。
- **剧情标准线只判坏**：OS-274 的输出里不许出现总分与等级；无数据时如实报「数据不足」，不许默认绿。
- **前端**：视图一律进 `public/views/`；`app.js` 只减不增；字号／间距走令牌；675px／420px 两档自查。
- **双叙述纪律**：成书叙述体（`deduceNarrative`）与推演问答体（`DEDUCE_DRAMA_SYSTEM_PROMPT`）的测试断言互不共用。
- **MCP**：工具增删同步 `docs/mcp/*.md`、`test/mcp.test.mjs`、`DEMO.md`、S1.1；`docs/number-anchors.json` 按工具报错回写。
- **OS-256 口径**：立项先写验收点；验收只给结论，当轮不修。

## 六、本批不做（两份蓝图合并）

- 不动 fact 链数据模型主体（只加可选字段）；
- 不动检索基建与索引链（ask 只在其上加组装）；
- 不新造 LLM provider 配置面；
- 不做知识库正文侧栏 UX；
- 不新造图数据库／图查询引擎；
- 不做叙事顺序自动规划、不承诺自动节拍表；
- 幽灵边不保留被拒候选的完整推演展开；
- **不排 TEST 双盲对比批次**。

## 七、监督执行协议（2026-12-02 作者授权开工）

> 作者口径：「子 agent 用 opencode go 的 DeepSeek v4.1 flash 施工，派一个 workflow 监督执行」。
> 本机没有 `.zcode/`（`run-gate.mjs`／`os-batch-runner.mjs` 不在此检出），会话也未暴露原生工作流工具，
> 因此按下面的等价流程跑：**后台子 agent 一单一个，监督线按固定门禁放行**。

**派发顺序（串行，一次只有一名施工方在树上）**：
275 → 263 → 264 → 265 → 276 → 267 → 277 → 266 → 268 → 269 → 270 → 271 → 272 → 273 → 274。
串行的原因：每单收尾都要回写 `ARCHITECTURE.md` 与 `docs/number-anchors.json`，并行必撞。

**每单流程**

1. **立项**：监督线落一单文件 `docs/workorders/OS-<编号>-<短名>.md`（头部元数据表＋验收点，任务指向本文件 §四 对应小节）。
2. **施工**：后台子 agent（`general-purpose`）只拿本单；交付格式 `CHANGED／VERIFIED／LIMITATIONS`；不碰 git。
3. **范围门**（确定性）：`git status --porcelain` 逐文件对本单允许改动范围＋默认附带面；越界即返工。
4. **独立复核**（换人）：另一个子 agent 只读 diff 与本单「不做」，回答「哪里会坏、缺什么、有没有越过不做」；发现的问题回给施工方修，最多两轮。
5. **硬门禁**（确定性，全绿才放行）：`npm test` → `node tools/acceptance/acceptance.mjs`（全量，不传 `--skip-full-tests`）→ `node tools/arch-stats.mjs --check` → `node tools/number-anchors.mjs --check` → `node tools/verify/verify-ci-workflow.mjs`。
6. **波末加跑**：`node tools/verify/verify-os172-e2e.mjs`；改了页面的波再跑 `page-browser-smoke.mjs` ＋ `verify-page-report.mjs`。
7. **提交与记账**：监督线提交（只含范围内的文件，不 push）；看板状态改为「已交付，待作者验收」，施工回报归档进单文件。

**停线条件**：两轮返工后范围仍越界或门禁仍红；施工方上报规格矛盾；需要作者裁定。停线时把失败输出原样记进单文件，不带病提交。

**测试纪律**：一律临时夹具库与临时 `LOCALAPPDATA`；不连接、不重启 8807；不读作者真库。
