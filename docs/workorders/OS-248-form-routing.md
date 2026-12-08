# OS-248 · 形态路由：投影按 carrier＋genre 决定显示哪些 page

| 项 | 值 |
|---|---|
| 批次 | OS-245～250 三形态合一（余量；245/246/247 已验收） |
| 依赖 | OS-247（已验收：剧本并入 `chapters/`，剧本按内容识别） |
| 允许改动范围 | `src/protocol/formRouting.mjs`（新）、`src/protocol/README.md`（登记新文件）、`src/api/handlers/plugins.mjs`、`src/api/contracts/plugins.mjs`、`src/services/genres.mjs`（只加载体核验警告）、`public/views/registry.mjs`、`public/views/workbenchRail.mjs`、`public/app.js`（只减不增）、`test/formRouting.test.mjs`（新）、`test/tabRegistry.test.mjs`、`test/genres.test.mjs`；默认附带面见计划 §三（`docs/workorders/OS-263-273-quality-causal-plan.md`） |
| 风险 | 中（页签可见性 + 库内目录事实；错裁＝作者看不到工作面） |
| 状态 | 已交付（2026-12-08），待作者验收 |
| 出处 | 计划 §「OS-247～250」第 4 条：「投影按 carrier+genre 决定显示哪些 page」；同一段现状核实：「真正的缺口是形态无数据承载……`genres.requiredCarriers` 无人消费」 |

## 动工前的事实核对（监督线 2026-12-08，已核对代码）

计划只写了一行「投影按 carrier+genre 决定显示哪些 page」。核对代码后，真实缺口与原文不完全一样，
按下面三条施工（**不要**按字面另造一套页签系统）：

| 现状 | 代码位置 | 判定 |
|---|---|---|
| 体裁裁页签**已经存在**，但是前端两处复制、且直接改写磁盘事实 | `public/app.js:2173`（`pickGenre`）与 `public/app.js:7002`（`openLibrary`）各有一份 `excludedPages → 目录名 → state.libDirs.filter(...)` | **真缺陷**：`state.libDirs` 语义是「库内实际目录」（`AGENTS.md` 布局宪法口径），被体裁永久滤过之后，「＋增加页签」与目录扫描就再也看不到那个目录。两处复制也必然漂移 |
| `requiredCarriers` 无任何消费方 | `src/services/genres.mjs:84` 只做 `map/trim`；全仓无读取点 | **真缺口**：体裁声明等于注释 |
| 载体表只有两个：`openstory.carrier.novel` / `.short`；而六个体裁里有三个声明 `openstory.carrier.script` | `src/modules/storage/projectDoc.mjs:82` vs `genres/{feature-film,short-drama,tv-series}.json` | **真不一致**：剧本自 OS-247 起不是载体（写进 `正文/`，按内容识别），体裁文件仍按旧世界声明。本单不改体裁文件（冻结货架），改为**在路由层把载体 id 映射成路由语义**并对未知 id 报警 |
| form 判定在前端有一份四级回退，且认的是已退役目录名 `短篇` | `public/views/workbenchRail.mjs:97-112`（`currentForm`），第 109 行 `dirs.includes('短篇')` | **真缺陷**：`state.current` 是库清单条目 `{path,name,kind,count,at}`，**没有** `carriers`／`structure` 字段，前两级恒空；`短篇` 自 OS-246 起已正名 `短故事` → 短故事库被判成 `novel` |

## 一句话

**把「哪个形态、哪个体裁该看见哪些页」从两处前端复制搬进协议层一个纯函数，随 `/api/plugins` 下发；
`state.libDirs` 退回它本来的语义（磁盘事实），页签可见性只由路由结果说话。**

## 任务

1. **`src/protocol/formRouting.mjs`（新，纯函数、零 I/O）**
   - `ROUTING_SPEC = 'openstory-form-routing@1'`；
   - `CARRIER_ROUTES`：载体 id → `{ form, dir, page }`。`novel`→`{novel, 正文, chapters}`、
     `short`→`{short, 短故事, chapters}`、`script`→`{script, 正文, chapters}`（声明层兼容：
     剧本不进载体表，但体裁声明里出现它时按 `script` 形态路由，**不报警**）、
     `outline`→`{null, null, null}`（大纲是 `正文/大纲/` 子目录，不是页签）、
     `worldbook`→`{null, 世界书, worldbook}`、`notes`／`dossier`／`material`→`{null, null, null}`（资料位，不是页签）；
   - `formOfProject({ kind, carriers, structure })`：**三源同判**，顺序＝`structure.form` → `carriers.primary` → `kind`；
     全不认返回 `null`（不猜，调用方兜底）；`generic` 等非小说类 kind 返回 `null`；
   - `routePages({ form, genre })` → `{ spec, form, hide: [{ page, reason }], nonPageExclusions: [], warnings: [] }`：
     · `genre.excludedPages` 里**是已知页签 id** 的进 `hide`（`reason: 'genre'`）；
     · 不是页签的（`wiki`、`大纲` 这类数据层概念）进 `nonPageExclusions`，**不出 warning**
       （它们是别的子系统的事，路由不越权也不静默吞掉）；
     · 完全不认识的串进 `warnings` 一条（fail-open：只报，不因此裁页）；
     · 无 `genre`（未声明体裁）＝`hide` 为空，与今天「未声明＝不裁剪」一致。
   - 导出 `routingPageIds()`（已知页签 id 集合）供后端与测试共用，不另留第二份名单。

2. **`src/api/handlers/plugins.mjs`**：带 `root` 时读 `.openstory/project.json` 与 brief（沿用
   `storageCapability(root,'storage.scaffold').readProjectDocument` 与 `readBrief`，**不新写读盘**），
   算 `routing` 放进响应；读不到 project＝`form: null` 但 `hide` 仍按体裁算；全程不因路由失败挡响应
   （失败＝`routing: null` ＋`warnings` 一条）。

3. **`src/api/contracts/plugins.mjs`**：`pluginsGet.response` 加 `routing: 'object?'`，注释写明
   「页签可见性的唯一后端口径；拿不到＝前端退回旧行为」。

4. **`src/services/genres.mjs`**：`normalizeGenre` 里对 `requiredCarriers` 逐个核验——
   认得（`CARRIER_ROUTES` 有）就留，不认得进 `warnings`（`GENRE_UNKNOWN_CARRIER`），**不拒收**
   （社区体裁可能先于产品声明新载体，拒收＝把货架弄死）。

5. **`public/views/registry.mjs`**：`projectedTabDefs` 的 ctx 增加 `routing`；`routing.hide` 里的 page
   跳过（同时比对 `placement.page` 与 `moduleView(module,page)` 的页 id 两种写法）。
   **`routing` 缺失时走今天的 `excluded` 逻辑**（`briefGenre.excludedPages`），保证旧客户端／拿不到投影时行为不退化。

6. **`public/app.js`（只减不增）**：
   - `state.plugins.routing` 存下并在两处页签投影处传入 ctx；
   - **删掉两处** `excludedPages → state.libDirs.filter(...)`（`pickGenre` 与 `openLibrary`），
     `state.libDirs` 恢复为磁盘事实；删掉随之无用的 `PAGE_TO_DIR_LOCAL` 引用（若 registry 侧仍要用则保留）；
   - `pickGenre` 写完 brief 后重取 `/api/plugins`（拿新 routing），不再自己算排除集；
   - 「＋增加页签」面板的候选目录仍按路由裁（用 routing 的 hide 映射到目录，映射表留在 registry 纯函数里）。

7. **`public/views/workbenchRail.mjs`**：`currentForm()` 改为读 `state.routing?.form`（由 app.js 注入），
   保留目录兜底但把 `短篇` 改成 `短故事`；删掉读不到的三级空分支（`carriers`／`structure`／`kind` 在库清单条目上恒空）。

8. **测试**
   - `test/formRouting.test.mjs`（新）：form 三源判定（`structure.form` 优先、`carriers.primary` 次之、`kind` 兜底、
     全不认＝null）；`short-story` 体裁 → `hide` 含 `worldbook`（`reason:'genre'`）、`wiki`／`大纲` 进
     `nonPageExclusions` 且 `warnings` 为空；`feature-film`（声明 `carrier.script`）→ 无「未知载体」warn、
     form 按 script 路由且 `chapters` 不被裁；未知页名 → `warnings` 一条且不裁页；无 genre → `hide` 为空。
   - `test/tabRegistry.test.mjs`：补两例——带 `routing.hide` 时页签被跳过；不带 `routing` 时与今天逐条一致。
   - `test/genres.test.mjs`：补一例——未知 `requiredCarriers` 出 `GENRE_UNKNOWN_CARRIER` 警告且体裁仍装载。

## 不做

- 不动体裁货架文件（`genres/*.json` 冻结；`script` 载体在路由层兼容，不改声明）；
- 不新建端点（`routing` 搭 `/api/plugins` 的车）；
- 不改 `slots` 投影本身（**不**把被裁页签从 `slots.tab` 里删掉——那会让「＋增加页签」永久丢页，
  也让 OS-203 三态判定把「体裁裁掉」误读成「模块停用/降级」）；
- 不做 OS-249 的三向转换；
- 不改 `chapters` 页内部的形态分支（那是页面内的事，不是页签级路由）；
- 不做「按体裁自动建目录」——建库骨架仍由 `PROJECT_KINDS` 决定。

## 做完判据

1. 短故事库（`kind:"short"`）打开：`state.libDirs` 仍含盘上真实目录（含 `世界书`）——磁盘事实不再被体裁改写；
   世界书页签**不出现**（`routing.hide`），换体裁回来后页签立即回位（不靠重扫目录）。
2. `short-story` 体裁的库：`routing.hide` 含 `{page:'worldbook', reason:'genre'}`；
   `wiki`／`大纲` 落在 `nonPageExclusions`，不产生任何 warning。
3. `feature-film`／`tv-series`／`short-drama` 体裁：`routing.warnings` 为空，故事页仍在。
4. 无 brief 的库：`routing.hide` 为空，页签与今天逐条一致。
5. `state.routing.form` 在短故事库＝`short`（今天恒 `novel`——`workbenchRail` 的 `短篇` 死分支已修）。
6. `npm test` 全绿；`app.js` 净减；页面矩阵页签 flow 不减；验收门禁 33 项照旧。

## 施工回报（2026-12-08）

**改了什么**

| 文件 | 改动 |
|---|---|
| `src/protocol/formRouting.mjs`（新） | `ROUTING_SPEC`／`CARRIER_ROUTES`（novel·short·script＋outline·worldbook·notes·dossier·material）／`NON_PAGE_CONCEPTS`／`carrierRoute`／`formOfProject`（structure.form → carriers.primary → kind，全不认＝null）／`routePages({form,genre,pages})`→`{spec,form,hide[],nonPageExclusions[],warnings[]}`／`isHiddenPage`。零 I/O、零 import。 |
| `src/api/handlers/plugins.mjs` | 新增 `routingFor(root, context, manifests)`：经 `resolveStorageCapability` 读库档、`readBrief` 读体裁，页 id 全集＝`BUILTIN_PAGE_IDS`∪manifest pages；响应加 `routing`（未开库＝null），读不到简报＝`routing` 照算＋一条 warning。 |
| `src/api/contracts/plugins.mjs` | `routing: 'object?'`。 |
| `src/services/genres.mjs` | `normalizeGenre` 对 `requiredCarriers`／`optionalCarriers` 逐个核验，未知 id 出 `GENRE_UNKNOWN_CARRIER`（不拒收）；`loadGenres` 收集这份 warning。 |
| `public/views/registry.mjs` | `tabContext` 增 `routedOut` 集合＋导出 `routedOutView`；`projectedTabDefs` 按 `routing.hide` 跳页签（「＋」面板同源自动跟随）。 |
| `public/app.js` | 两处 `excludedPages → state.libDirs.filter(...)` 删除（`pickGenre`／`openLibrary`）；`pickGenre` 改写后 `loadPlugins()` 取新 routing；页签 ctx 传 `routing`；删掉不再使用的 `PAGE_TO_DIR_LOCAL` 引用壳。**净减 11 行**。 |
| `public/views/workbenchRail.mjs` | `currentForm()` 由四级回退（读不到恒空的 `state.current.carriers/structure`、认退役目录名 `短篇`）改为读 `state.plugins.routing.form`＋`短故事` 目录兜底。 |

**读数**

| 项 | 读数 |
|---|---|
| 全量单测 | 1414 例／1411 过／**0 挂**／3 跳过（`docs/number-anchors.json`） |
| 新增用例 | `test/formRouting.test.mjs` 12 例（9 纯函数＋3 daemon 端到端）；`test/tabRegistry.test.mjs` ＋2；`test/genres.test.mjs` ＋1 = 15 |
| 端点冒烟 | `/api/plugins?root=` 短故事库→`form:'short'`、`hide:[{page:'worldbook',reason:'genre'}]`；不带 root→`routing:null` |
| 验收门禁 | 33 过／0 挂／0 警 |
| 页面冒烟 | `page-browser-smoke` 39/39；`verify-page-report` 报告完整无脚本错误 |
| `app.js` | 9,165 → **9,154** 行（净减 11） |

**诚实标注（留给后续单）**

1. 形态**目前不裁任何页**——`routePages` 里没有任何「按形态隐藏」的规则，这条通道留着但空着。理由见上文事实核对：
   小说/短故事/剧本三种形态共用同一套工作面，差异在页面内部（篇/章/幕的写法），不在页签级。
   若后续确需形态级裁页，加在 `routePages` 里一处即可，不用改调用方。
2. `wiki`／`大纲` 两个非页签概念只是被登记进 `nonPageExclusions`，**没有任何消费方**——它们真正该管的是
   enrich 与大纲分区，本单不越权。这一条是「如实登记，不假装已经处理」。
3. 体裁切换后 `pickGenre` 会多打一次 `/api/plugins`（含一次库档与简报读盘）。属于可接受的开销（切体裁是低频操作），
   没有为省这一次而另开轻量端点。
4. 旧库（`project.json` 仍是 @4、无 `structure`）不迁移：`formOfProject` 用 `carriers.primary` 兜底，
   实测水浒样本判出 `novel`。
