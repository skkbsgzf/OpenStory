# OS-269 · annotation 归一化＋四模块吃备课包

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W2，零依赖插队单） |
| 依赖 | OS-265（已交付） |
| 允许改动范围 | **新增** `src/protocol/analysisAnnotation.mjs`；`src/protocol/README.md`（登记）、`src/api/handlers/system.mjs`（三个分析 handler）、`src/api/contracts/system.mjs`、`public/views/analysisHub.mjs`、`public/app.js`（只减不增）、`public/analysisModules.mjs`、`public/views/analysisViews.mjs`（如需）；默认附带面见计划 §三 |
| 风险 | 中（改前端主路径＋宿主 handler） |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 61468b7，测试命中 3 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-269」；设计原文 [`OS-261-analysis-modules-design.md`](OS-261-analysis-modules-design.md) §四／§九／§十 |

## 立项前的关键决策（监督线 2026-12-03 定，不要再改）

**normalize 放 `src/protocol/analysisAnnotation.mjs`，端点不搬。**

理由链（三条事实，必须按这个走）：
1. `src/modules/analysis/index.mjs` 只有 6 行，只贡献 pages——**没有任何 handler**。三个分析端点全在宿主 `src/api/handlers/system.mjs`。
2. S2.1 不许宿主 import 模块内部（`src/protocol/capabilityImplementations.mjs` 是唯一允许静态 import 内核实现的位置）。所以 normalize 若放 `src/modules/analysis/`，宿主 handler 用不了，会逼出第二份实现。
3. 端点留在宿主是**既有设计意图**：`tools/acceptance/moduleCoverage.mjs:42` 明确注释「OS-261：智能分析任务中心端点（宿主全局任务球，不属于单一工作面）」。

而 `src/protocol/README.md:3-6` 的定义正是「与任何工作台无关的**格式/路径纯函数**」——annotation 归一是纯形状转换、零 I/O、零状态，放这里宿主与工作台都能 import，不复制、不搬端点。**必须登记进 `src/protocol/README.md`**（门禁硬要求：多一个没登记的文件就红）。

## 四个必须一并修的真缺陷（都可复现）

| 缺陷 | 位置 | 后果 |
|---|---|---|
| **跨章串结果** | `analysisHub.mjs:108` 的 `s.stateLoaded` 一旦 true 永不重载 | 换章仍显示上一章的点评/OOC/剧情，`saveState` 还会把上一章结果写进新章文件 |
| **单模块重跑清空其它模块** | `saveState`（`:124-136`）全量写 `{editor,ooc,plot}` | 只跑 OOC 就把点评和剧情清空 |
| **dismiss 全在内存** | `app.js:1726` 只写 `state.analyze.dismissed` | 刷新即复活（违反 OS-89）；且 id 含数组序号，重跑后忽略失效 |
| **剧情把整章正文存进状态** | `plotResult.base = paras().join('\n\n')` | 状态文件塞进稿件全文副本 |

## 任务

### 一、`src/protocol/analysisAnnotation.mjs`（新增）

- **唯一 annotation 形状**：`{ id, module, severity, anchor:{para,quote,offset}, title, detail, suggestion, actions[], source }`；剧情额外 `kind:'proposal'`＋`diff`。
- **四个适配器**：`fromChapterIssues`（文风 issue）/ `fromEditorNotes` / `fromOocNotes` / `fromPlotProposal`。
- **稳定指纹**：`module + 归一化 title + quote + para + 同段第 n 次`，**禁止用数组序号**（现在 `editor:agent:0` 的 0 重跑必变）。
- **quote 二次定位**：精确匹配 → 去空白匹配 → 前 6 字前缀（最少 4 字）→ 失败保留原 `para` 并标 `anchor.stale`。
- **`severity`** 补齐 `info`；**`actions`** 按模块给默认集（style: locate/dismiss；ooc/editor: locate/dismiss/discuss；plot: discuss/propose/dismiss）；**`source`** 词表 `habits|text.analyze|llm|agent|local`（现在来源被塞进 `detail` 文本）。
- **`migrateLegacyModules({editor,ooc,plot})`**：旧形状 → annotations；失败返回 `{ok:false, legacy}`，调用方保留旧档**只读**展示，不覆盖。

### 二、`analysisStateGet/Put` 加 dismissed（不新增端点）

- 落 `<库>/.openstory/analysis/dismissed.json`，按 `file + fingerprint` 存。
- `modules` 与 `dismissed` **分开写**：模块结果 PUT 不重写 dismissed 文件；dismiss PUT 不改模块结果。
- 日志加 `op:'dismiss'`（同一 `.openstory/log/分析/`）。
- 契约 `analysisStateGet.response.state` 从 `'object'` 改 `'object?'`（实现会返回 `null`，契约写错了）。
- 落盘改 `atomicWriteFile`（现在 `system.mjs:438` 是普通 `writeFile`）。

### 三、宿主 handler 接 compose＋按模块合并

- `analysisRun` 用**已有的 `resolveCapability(ctx.context.root, 'prose.compose', {min:1}, env)`**（`src/host/capabilityBindings.mjs:36`）取备课包——宿主取能力走这条是合规的。
- 请求体加 `chapter`／`file`／`view`／`bookId`；按模块选视角（editor=`writer`、plot=`author`、ooc 只取世界书格）。
- **OOC 角色卡仍走 `/api/reference/note` 读全文**：compose 的世界书格只有 120 字 excerpt，做不了 OOC 判定。世界书格只用来确定「本章有哪些角色在场」。
- `analysisStatePut` 改**按模块合并**（只更新传入的模块键）。
- compose 不可用时**明确降级**（响应/进度里说明「备课包不可用，已退回正文直读」），不许静默假装用了。

### 四、前端统一渲染

- `analysisHub.mjs`：`loadState` 按 `root + chapterFile` 分键，换章先清四块状态再重载；新增 `s.annotations`；四 tab 共用同一张卡片（`module` 色点／`severity`／`title`／`detail`／`anchor.para`／`suggestion`／`actions`）；`saveState` 只提交变更的模块；`dismiss(fingerprint)`；修 `parseJson`（`:88` 正则丢了 `\s` 反斜杠）。
- `app.js` 的 `paintDocAnnotations`（`:1686-1711`）改薄封装：优先调 hub 的 `paintAnnotations()`，读 `anchor.para` + `quote` 二次确认；`dismissIssue` 改调 `hub.dismiss()`。**目标 app.js 净减**（现 9,136 行）。
- `analysisModules.mjs` 第五张卡消费统一 annotations（优先 `result.annotations`，fallback 旧 `result.issues`），KPI 五卡保持不变。
- 剧情提案改 `kind:'proposal'`＋`diff`，不再存整章 `base`。

## 不做

不搬端点；不做 OOC 判定质量优化；不改作品级四模块（`plot-curve`／`foreshadow-audit`／`timeline`／`plot-density`）结构；不新增端点；不动世界书模块。

## 验收点

1. **normalize 单测**：四模块各一条 → 目标形状；多段命中；quote 二次定位（精确/去空白/前缀/失败）；id 稳定性（同文本重跑 id 不变、换段号变）；迁移成功/失败保留旧档。
2. **dismiss 单测**：PUT dismiss → 刷新 GET 仍过滤；换章不串；重跑后同指纹不复活；`analysisStatePut` 不清空 dismissed。
3. **四条回归反例**（对应四个已复现缺陷）：① 换章后旧结果必须消失；② 只跑 OOC 不清空点评/剧情；③ 刷新后 dismiss 仍生效；④ 剧情状态文件里不含整章正文。
4. **端点测试**：无 provider 回 `PROVIDER_UNAVAILABLE`；compose 多书未指定 `bookId` 回 `INVALID_ENTRY`；旧 `modules.{editor,ooc,plot}` 打开仍可见（只读迁移）。
5. **页面矩阵**：`tools/plugin-test` 的 `analysis-modules` flow 同步 DOM 断言（`.an-result`／`.ooc-row`／`.an-proposal`／`.an-merge` 会变）；跑 `page-browser-smoke.mjs` 全量。
6. **app.js 行数净减**（以 `docs/number-anchors.json` 回写值为准）。
7. 硬门禁全绿。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充两条：

1. **修「跨章串结果」时必须先造出能复现的反例**（同一 fixture 里两章、先跑 A 章再切 B 章），不许只在代码里加个 reset 就说修好了。
2. **`analysisAnnotation.mjs` 是纯函数**：零 I/O、零 `node:fs`、零状态；有 I/O 就说明放错了地方。

## 施工回报

**2026-12-03 子 agent 施工，交付物**

- **新增 `src/protocol/analysisAnnotation.mjs`**（纯函数零 I/O）：唯一 annotation 形状、四适配器（`fromChapterIssues`／`fromEditorNotes`／`fromOocNotes`／`fromPlotProposal`）、稳定指纹（`module+归一化title+quote+para+同段第n次`，禁止数组序号）、`relocateAnchor` 四级二次定位、`severity` 含 `info`、`source` 五词表、按模块默认 `actions`、`migrateLegacyModules`、`filterDismissed`。已登记进 `src/protocol/README.md`。
- `src/api/handlers/system.mjs`：`analysisStateGet` 回 `dismissed` 并只读迁移旧档；`analysisStatePut` **按模块合并**＋`dismissed.json` 独立文件＋`atomicWriteFile`＋`op:'dismiss'` 日志；`analysisRun` 经 `resolveCapability(root,'prose.compose')` 接备课包（按模块选视角，compose 不可用时明确降级）。
- `public/views/analysisHub.mjs`：状态按 `root+chapterFile` 分键、换章清四块（修跨章串）、`saveState(modules)` 只提交变更模块、`dismiss(fingerprint)` 落库、统一 `.an-card` 卡片、修 `parseJson` 丢失的 `\s`、剧情改 `kind:'proposal'`＋`diff`。
- `public/app.js`：`paintDocAnnotations`／`dismissIssue` 改薄封装委托 hub；**9,136 → 9,118 行（净减 18）**。
- 三份新测试（`analysisAnnotation` 10 例、`analysisHubState` 3 例、`analysisState` 10 例），`tools/plugin-test/ui.mjs` 的 flow 同步。

**四条缺陷都先跑红再修**（施工方按工单要求做的）：

| # | 缺陷 | 复现证据（修前红） | 修法 |
|---|---|---|---|
| 1 | 跨章串结果 | `test/analysisHubState.test.mjs:93` 同一 fixture 两章先 A 后 B，修前断言失败 | 按 `root+chapterFile` 分键，换键清 `saved/stale/editorNotes/oocResults/plotResult/annotations/dismissed` 再重载 |
| 2 | 单模块重跑清空其它模块 | `:101` 修前 `Object.keys(modules)` 为三块 | 前端只提交变更模块；后端读旧档按模块键合并 |
| 3 | dismiss 刷新复活 | `test/analysisState.test.mjs:30` | 落 `.openstory/analysis/dismissed.json`；模块结果 PUT 不清 dismissed |
| 4 | 剧情存整章正文 | `test/analysisHubState.test.mjs:106` 修前 `plot.kind === undefined` | 只留 `kind:'proposal'`＋`diff`，无 `base` |

**监督线在交付后做的改动（必须记）**

施工方的 LIMITATIONS 里承认 `analysisHub.mjs` 留了一份与协议层**同口径的指纹实现**，理由是「前端静态根不托管 `src/protocol/`」。核实后该理由**当时就不成立**：`src/host/daemon.mjs` 的 `SHARED_PURE_MODULES` 已在精确托管 3 个 `src/` 纯函数模块。已加第 4 条精确只读路由（`/src/protocol/analysisAnnotation.mjs`），前端改为动态 import 同一份，测试经 `__setAnnotationPrimitives` 注入 Node 侧同一模块——两端一套算法，不是两份实现。

**这次改动我犯了一个错并已修**：删重复块时按行号一刀切，把 `styleAnnotationsFrom`（前端专属适配器，不是重复品）一起删了，导致整站 34 页报 `ReferenceError`。已改用协议层的 `fromChapterIssues(issues, {text})`。教训：删「重复实现」前必须列出被删块的每个 export、逐个在协议层找对应签名，形状不同的要留或改调用点。

## 验收记录

监督线 2026-12-03，对七条验收点逐条给结论：

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | normalize 单测 | **通过** | `test/analysisAnnotation.test.mjs` 10 例：四模块形状、多段命中、quote 四级定位、id 稳定性、迁移成功/失败保留旧档 |
| 2 | dismiss 单测 | **通过** | `test/analysisState.test.mjs` 10 例：PUT→GET 仍过滤、换章不串、同指纹不复活、模块 PUT 不清 dismissed |
| 3 | 四条回归反例 | **通过** | 三条在 `analysisHubState`（先红后绿），一条在 `analysisState`；证据见上表 |
| 4 | 端点测试 | **通过** | 无 provider 回 `PROVIDER_UNAVAILABLE`；compose 多书未指定 `bookId` 回 `INVALID_ENTRY`；旧 `modules.{editor,ooc,plot}` 只读迁移可见 |
| 5 | 页面矩阵 | **通过** | 37/37，报告完整、无脚本错误（含 `.an-card` 新 DOM 的 flow 断言） |
| 6 | `app.js` 净减 | **通过** | 9,136 → 9,118（净减 18） |
| 7 | 硬门禁 | **通过** | 单测 1209 例 1206 过／3 跳过／0 挂；验收 33／0／0；数字锚／架构／架构图／CI 结构一致；隔离 E2E 全绿 |

**限制（如实记录）**

1. **服务端迁移旧档时正文按 `text:''` 传入**（GET 不读稿件），旧档派生出的 `anchor.quote` 只来自旧结果自带 excerpt，旧条目的 `para` 可能为 null。要完整回填需迁移时额外读章节正文（本单为不让 GET 引入读盘而未做）。
2. **`analysisHub.mjs` 依赖 daemon 的共享路由**：将来若改这个纯模块的路径，前端会加载失败。已在 `daemon.mjs` 的 `SHARED_PURE_MODULES` 加注释说明。
3. **未验证真实模型的语义质量**（工单明确不做 OOC 判定质量优化）。
4. **多段命中展开成多条 annotation**（未引入 `groupId`），如需按 issue 聚合展示要另做。
