# OS-275 · 故事源页迁出 `app.js`＋导航收敛

| 项 | 值 |
|---|---|
| 批次 | OS-263～277 质量三面＋备课包＋剧情因果图（第一波） |
| 依赖 | 无 |
| 允许改动范围 | `public/app.js`（只减不增）、`public/views/**`、`public/index.html`、`test/helpers/pageMatrix.mjs`；默认附带 `test/**`、`ARCHITECTURE.md`、`docs/number-anchors.json`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、本文件 |
| 风险 | 中（纯搬家，面大） |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 bb9a01b，测试命中 3 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-275」、§一 决策 21、§五、§七 |

## 目标

故事源页的渲染器（`factViewHtml`、约 30 个 `ss*` 函数、`ssChartOption`／`mountStorySourceChart`／`disposeStorySourceChart`、`data-ss-*` 事件分发，现位于 `public/app.js` 约 5573–6360 行与 8057 起的事件处理段）迁到 `public/views/`，`app.js` 只留注入与接线；形态导航收敛为「翻账本（大纲｜表格）／看结构（图表｜因果）」，「因果」只放入口与空态占位。**行为零变化**——这是 OS-266 因果图视图的硬前置。

## 动工前必读

`AGENTS.md`（硬规则 1、6、7、8；前端开发协议 13–20）· [`COMMON-RULES.md`](../COMMON-RULES.md) · [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) · 计划文件 §四「OS-275」与细扣点。

## 任务

见计划文件 §四「OS-275」任务 1–3。

## 不做

不改 DOM 结构、类名、`data-ss-*` 属性；不改 ECharts 图表算法；不做因果视图本体（OS-266）；不动世界书图谱 `public/graph.mjs`；形态 id（`outline`／`board`／`chart`）与显示名不改。

## 验收点

1. 故事源页三形态、换书、选中条目、图表点击开章、条目溯源跳正文全部照旧（页面矩阵 flow 不减）。
2. `app.js` 行数净减（以 `docs/number-anchors.json` 回写值为准）。
3. 导航出现「看结构」组与「因果」入口占位（空态文案指明待 OS-266）。
4. 改动文件全部落在允许范围内；`views/*.mjs` 之间没有互相 import。
5. 全量单测、验收门禁、架构统计、数字锚全绿。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准；本单只补充一句：搬家时**先迁后删**，每迁一组就 `node --check public/app.js` 并跑相关单测，不许大段替换。

## 施工回报

（编排器归档）

**2026-12-02 施工方停线上报（待监督线裁定后归档）**

- **已做完**：任务 1（纯搬家）与任务 2（导航收敛）全部落地；`app.js` 9,996 → 9,139 行（净减 857）；
  新文件 `public/views/storySourceViews.mjs`（纯视图＋图表配置）与 `public/views/storySourceController.mjs`
  （取数／图表生命周期／事件分发），二者零互相 import；`views/*.mjs` 间无 import；零 eval／new Function。
- **行为零变化已验**（临时 daemon，未碰 8807）：真实 Chromium（Edge）下对原始前端（git HEAD）与新前端
  做字节级对拍，三形态 × 页头／左栏其余卡／中栏／右栏 共 12 块 HTML **全部逐字节一致**；
  `state.ssJump` 落点与图表点击开章（chapter 0→4、openChapters 展开）新旧一致；
  真实鼠标点击 18 项交互探针全过（其中 1 项断言系探针自身假设错误，经原始前端对照确认非回归）。
  页面矩阵 `storysource`／`-outline`／`-board`／`-chart` 四页 smoke 各 1/1 过；完整矩阵 36 页 35 过 / 1 挂
  （挂的是 `knowledge-base-empty`，见下）。
- **另一处既有红（非本单引入，需监督线知悉）**：完整页面矩阵里 `knowledge-base-empty` 稳定失败
  （`等待元素超时：#view .empty`，3/3 复现）。已用加载钩子让临时 daemon 改服务 **git HEAD 的原始前端**
  做对照，同样 3/3 失败、报错一字不差——该页在未改动代码上就是红的，与 OS-275 无关。
  本单未修（越界：`knowledgeBase*`／`pageMatrix.mjs` 该页定义均非本单任务），仅如实上报。
  因此 `verify-page-report.mjs` 对完整矩阵报 1 项失败；故事源四页自身在全量报告中零 console/page 错误、零溢出。
- **停线原因（规格冲突，非施工缺陷）**：`node tools/number-anchors.mjs --check` 要求 `README.md` 与
  `AGENTS.md` 的测试数／`app.js` 行数与实测逐字一致（`tools/number-anchors.mjs:153-160`），
  而这两个文件**不在本单允许改动范围**。本单只要完成就必然改动这两个数字（测试 +3、`app.js` 净减），
  因此 `numberAnchors.test.mjs` 与验收门禁 S2.8 必红。这是 COMMON-RULES §1 预警过的
  「allow 未覆盖收尾脚本写入面」失配（OS-191／OS-190a 同类先例）。
  - **未做**：未改 `README.md`／`AGENTS.md`；未删任何断言、未加白名单、未扩大豁免、未动门禁。
  - **请裁定**（二选一）：(a) 把 `README.md`＋`AGENTS.md` 补进本单 allow，由施工方回写；
    (b) 由监督线自行回写这两处。两处内容均为纯数字：`1132 例→1135 例`、`9,996 行→9,139 行`
    （`AGENTS.md` 仅第 350 行注释里的测试数）。
  - 回写后需再跑：`node tools/number-anchors.mjs`（回写 JSON）→ `node tools/acceptance/acceptance.mjs`。
    届时 `docs/PUBLISHING.md` 的测试汇总会自动变为 `0 fail`，无需手改。

**2026-12-02 监督线处置与返工记录**

- 停线项裁定走 (b)：`README.md`／`AGENTS.md` 的数字由监督线回写（`1132→1135 例`、`9,996→9,139 行`）。计划 §三 的默认附带面已补上这两个文件，后续各单不再撞。
- 顺带修掉一个把数字锚回写卡红的既有问题（单独提交 `a5b0771`，不属本单）：`test/runtimes.test.mjs` 端到端清理临时目录与 sidecar 退出有竞态，Windows 上约三成 `EBUSY`；给 `rm` 加重试后连跑四次 1135 例全过。
- 施工方上报的 `knowledge-base-empty` 页面既有红，核实为 OS-255 的尾巴（知识库空态判断多了一个「不在加载中」的条件，页面用例又没有显式进页），与 OS-275 无关；监督线另行单独提交。
- **独立复核**（另一名只读子 agent）：总判「可放行」——`app.js` diff 只有删除与 9 处薄接线；35 个迁出函数名全仓零残留；12 个点击分支、换书、搜索、图表挂载／释放逐行等价；既有两处测试改写为等价并加强；`ssJump` 的非逐行平移在全部生产路径上等价。点了四项低级问题，开了本单唯一一轮返工：
  1. 迁移测试第 3 例补真的换书重载、搜索过滤、图表挂载／释放（假 `loadEcharts`），标题与内容一致；
  2. 控制器补 `!fv.entriesError` 守卫，删掉 `ssJump` 死参透传；
  3. `ssChartTheme` 从纯视图文件挪进控制器（改读 `chartTheme()`），`ssChartOption` 保持纯函数；
  4. 更新 `workbenchViews.mjs` 的过时注释。
- 返工改动由施工方完成；其收尾脚本未跑、未交付（交付前约 40 分钟无动作），**收尾由监督线接手**并逐项核过四处改动。

## 验收记录

监督线 2026-12-02，对五条验收点逐条给结论：

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 故事源页各 flow 照旧 | **通过** | 页面矩阵 `storysource`／`-outline`／`-board`／`-chart` 各 1/1（施工方跑）；施工方另做新旧前端 12 块 HTML 字节级对拍一致 |
| 2 | `app.js` 净减 | **通过** | 9,996 → 9,139 行（`docs/number-anchors.json`） |
| 3 | 「看结构」组与「因果」占位 | **通过** | `test/storySourceViewMigration.test.mjs` 例 1／例 2 |
| 4 | 改动在允许范围内；views 之间无互相 import | **通过** | `git status` 逐文件对表；独立复核第 6 项（S2.2／S3.4 绿） |
| 5 | 全量单测／验收／架构／数字锚全绿 | **通过** | 1135 例 1132 过／3 跳过／0 挂；验收 33／0／0（全量）；数字锚一致；架构一致；CI 结构通过 |
| — | 隔离 E2E（波末加跑） | **通过** | `verify-os172-e2e.mjs` 全绿 |
| — | 完整页面矩阵（波末加跑） | **挂账** | 36 页 35 过 1 挂，挂的是 `knowledge-base-empty`——OS-255 既有红，与本单无关；修复已就绪，随下一提交入库后重跑 |

**限制**：675px／420px 窄屏视觉只由页面矩阵的断言覆盖，未做人工截图走查（按作者「不必额外安排验证」口径）。
