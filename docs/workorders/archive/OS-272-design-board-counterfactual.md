# OS-272 · 读者知情视图、反事实游览、设计板

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W6） |
| 依赖 | **OS-266（已交付：因果图泳道视图「浏览」模式）、OS-268（已交付，返工中：筛除留痕三档＋`characterDelta`）**；派工须等 268 提交 |
| 允许改动范围 | `src/modules/fact/**`、`src/modules/deduce/engine/**`、`src/modules/prose/compose.mjs`（大纲格显示计划债）、`src/api/contracts/fact.mjs`、`src/api/handlers/fact.mjs`、`public/views/**`；默认附带面见计划 §三 |
| 风险 | **中高（种债是写路径）** |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 8641f29，测试命中 6 处） |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-272」、§一 决策 19、§三 工单表 |

## 三件必须知道的事（监督线核实，不要重复勘探）

1. **三个数据面都已就绪**：读者知情读侧（OS-276：`readerCognition.firstMention` → book:'reader' 账本节点）；幽灵边数据源（OS-268 返工后：screen-rejected 三档 world/pov/author，唯一落档口 `pushScreenRejected`，factGraph 的 ghost 分支已消费）；角色增量字段（OS-268：候选带 `characterDelta`）。本单**只补视图与设计板写路径**，不新建数据管道。
2. **「设计」模式接在 OS-266 的视图上**：`public/views/causalGraphViews.mjs` 已有泳道/因果两布局与「浏览」语义。本单加第三段模式（设计板），复用同一份 SVG 渲染件与布局函数，**不新建第二个因果图视图**。
3. **`planned` 不改既有状态机**（细扣原话）：先查 `src/modules/fact/schema.js` 的 hypothesis 状态现状，倾向用独立键（如 `planned: true`／`plannedAt`）表示「计划中的债」，**不扩 `status` 枚举**；伏笔负债表（OS-271）的「已种未收」统计排除 planned 条目。

## 任务

1. **读者知情视图**：读 `readerCognition`（决策 19），在叙事布局里叠加「读者知情写入点」，与 POV 写入点错位处高亮（倒叙／误导一眼可见）。
2. **反事实游览**：点幽灵边进入支线视图，显示被筛候选、档位与理由（OS-268 的 screen-rejected 数据）；**只读**，不保留被拒候选的完整推演展开。
3. **设计板模式**（因果形态的「设计」模式，接 OS-266 的「浏览」模式）：在**未来区**（写作前沿线右侧）点「＋种一个伏笔」→ 在对应章的位置生成悬空弧起点；种下的 hypothesis 带 `planned` 标记，**不被伏笔负债表算作「已种未收」**；下一章备课包的大纲格（`compose.mjs`，OS-265 交付）列出挂在 N 的计划债。**唯一有意义的拖拽**：把一个计划中的事件从某章拖到另一章（只改挂载章，**已写事件不可拖**）；种债与拖拽都走 fact 写通道（`writeFactFile`＋`.history`＋`recordChange` 三件套）。
4. **弧光检查**：跨章看角色增量链（读候选 `characterDelta`）；旧数据无该字段时显示「无增量记录」，不报错。

## 不做

不做叙事顺序自动规划；幽灵边不保留被拒候选的完整推演展开；不做 force layout；不改 274 体检卡。

## 验收点（立项即写，逐条给结论）

1. **幽灵边下钻**：点幽灵边看得到被筛候选文本、档位（world/pov/author）、理由；无 screen-rejected 数据时如实空态。
2. **种债闭环**：设计板未来区种一条 hypothesis（挂第 N 章）→ fact 文件多出 `planned` 条目（`.history`＋`recordChange` 齐）→ 下一章备课包大纲格看得到该计划债。
3. **planned 不进负债表**：种下的 planned 条目不被 OS-271 的负债表算「已种未收」（有 271 卡时测试断言；271 未交付时断言 metrics/负债查询口径排除）。
4. **错位高亮**：读者知情写入点与 POV 写入点错位处高亮（构造一份 reader 先于 POV 知情的夹具，断言高亮类挂上）。
5. **拖拽纪律**：计划事件拖到另一章只改挂载章字段；已写事件拖拽被拒（前端不给拖把＋后端拒绝双保险）；写路径三件套齐。
6. **弧光**：有 `characterDelta` 的候选链显示增量；旧数据（无字段）显示「无增量记录」。
7. **硬门禁全绿**：npm test（零挂）/ acceptance 33／0／0 / 数字锚按实跑回写 / arch-stats / arch-map / 隔离 E2E / 页面矩阵＋报告（含设计板新形态页）。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充三条：

1. **唯一的写路径是种债与拖拽**，都走 fact 写通道三件套；反事实游览与知情视图是只读。
2. **`planned` 是独立键不是状态迁移**：不改 `status` 既有枚举与状态机；已 resolved 的条目不可回退成 planned。
3. **已写事件不可拖**：以「写作前沿线」为界，已写区事件节点无拖拽把手；测试断言前端与后端双拒。

## 验收记录（监督线 2026-12-04）

**8 项验收点逐条结论**：

1. **幽灵边下钻** — 通过。`cgGhostDetailHtml` 渲染三档中文名（world/pov/author）＋完整 text/reason/round，空数据走空态；`cgToolbarHtml` 命中 ghost 时用详情面板替换旧的截断串。专项 `test/os272Views.test.mjs` 11/11。
2. **种债闭环** — 通过。`POST /api/fact/design/write`（op=seed）经 `seedPlannedDebt` 构造 planned hypothesis（独立键，不改 status 枚举），落 `/api/fact/entries/import` 三件套（writeFactFile＋.history＋recordChange）；`compose` 大纲格出 `outline.plannedDebts[]`。专项 `test/os272PlannedDebt.test.mjs` ＋ `test/os272DesignBoard.test.mjs` 覆盖。
3. **planned 不进负债表** — 通过。`ledgerRowsFromGraph` 排 `node.planned !== true`；`factGraph` 的 `stats.danglingHypotheses` 与 `lintOverdueDangling` 同口径；`sceneContext.openHypotheses` 亦排 planned。
4. **错位高亮** — 通过。`cgBuildLayout` 计算 reader 节点早于同名 POV 节点的错位（章/拍双向折算），节点加 `.reader-mismatch` 红框类；有/无错位夹具各一例。
5. **拖拽纪律** — 通过。前端 designMode 下仅 planned 节点加 `draggable="true"` 与 ⋮⋮ 把手；后端 `movePlannedDebt` 双拒（非 planned／目标章≤writtenUpTo）；落点走同一写通道三件套。
6. **弧光** — 通过。`deduceArcHtml` 折叠段显示 `characterDelta` 键值；空/null/无字段显示「无增量记录」。
7. **硬门禁** — 通过。全量单测 **1309/1306/0/3**；验收 **33/0/0**；数字锚/arch-stats/arch-map 一致；隔离 E2E **13/13**；页面矩阵 **39/39**（含新增 `storysource-design-board` 形态页）＋报告校验。
8. **纪律** — 通过。`planned` 是独立键（`vocabulary.js` 登记为 plot optional，schema 校验 planned 布尔且已 resolved 不可回退）；写路径唯一经 `fact.write`；幽灵/知情视图只读。

**新增能力/端点**：`fact.design@1`（4 个纯函数：plannedChapterOf/buildPlannedEntry/seedPlannedDebt/movePlannedDebt）、`factDesignWrite`（宿主写白名单；契约端点 149→150，宿主自有 87→88）。MCP 工具数不变（72→72）。
**附带同步**：OS-200 及以前 50 张工单已归档至 `docs/workorders/archive/`，后续不再纳入验收扫描。

## 返工记录（2026-12-04 验收报告 §3-① 投影污染）

**问题**：`factDesignWrite` 的条目过滤写成 `A || B === bookId`（优先级 bug：任何有 bookId 的条目都命中），且 `list()` 附的四个读投影键未剥，浅拷贝写进真源。
**修复**：handler 改用 `fact.domain.scopedCleanEntries(listed.entries, bookId)`；服务层 `seedPlannedDebt`/`movePlannedDebt` 也内嵌同一防线（防绕过 handler 直调）；`next` 构造用 `stripReadProjection`。共用防线落在 `src/modules/fact/fact/domain/readProjection.js`。
**覆盖**：新增 `test/os272CrossBookGuard.test.mjs` 5 例——投影剥离、优先级回归、种债/拖拽双路径、真实落盘双书库端到端、OS-266 后端环闸。全绿。
