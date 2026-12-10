# OS-271 · 结构 lint、伏笔负债表两卡＋伏笔 fact 对照

| 项 | 值 |
|---|---|
| 批次 | OS-263～277（W5） |
| 依赖 | OS-263（已交付）、OS-266 端点（已交付：`GET /api/fact/graph`）；267 仅「标记了结」按钮的动机，不等它 |
| 允许改动范围 | `src/modules/deduce/engine/**`（lint 纯函数）、`src/modules/analysis/**`、`public/analysisModules.mjs`、`public/views/**`、**`src/api/contracts/fact.mjs`＋`src/api/handlers/fact.mjs`（监督线补批：总计划漏列——「标记了结」按钮需要写端点，实测两个文件里都没有任何 hypothesis 收束端点，`resolveHypothesisEntry` 目前只被推演 settle 内部调用）**、`tools/acceptance/moduleCoverage.mjs`（新端点登记）；默认附带面见计划 §三 |
| 风险 | 中 |
| 状态 | 已验收（8 项验收点全落地；详见文末「验收结论」）；2026-12-09 作者追认 |
| 计划出处 | [`OS-263-273-quality-causal-plan.md`](OS-263-273-quality-causal-plan.md) §四「OS-271」、§三 工单表 |

## 三件必须知道的事（监督线核实，不要重复勘探）

1. **263 已交付四个图审计函数，lint 别重写**：`src/modules/deduce/engine/factGraph.mjs:389` `detectCausalCycles`（自环/环检测）、`:436` `auditHypothesisBalance`（种收对账）、`:478` `auditInevitableRoots`（必然回放）、`:527` `validateFactGraph`。本单 lint 的「自环」直接复用 `detectCausalCycles`；真正要新写的是三个缺口函数：死支线（入度出度双零）、单点依赖（入度爆高）、悬空超龄。
2. **`foreshadow-audit` 卡已存在**（`public/analysisModules.mjs:578`，正文侧文本扫描吃 `layout.stats.charts.foreshadows`）。「收了没种」的正文侧判定**沿用它的扫描**，不另写第二套扫描器；本单做的是给它接上 fact 对照（有 fact 库时升级为双向对照，无 fact 库时维持现状回退）。
3. **「标记了结」是写路径**：按钮点击 → 新端点（fact 域）→ `resolveHypothesisEntry`（OS-263 唯一收束函数，不许另写收束逻辑）→ `writeFactFile`＋`.history`＋`recordChange` 三件套。作者没点就不写。

## 任务

1. **lint 纯函数**（`deduce/engine`，吃 `buildFactGraph` 产物）：自环（复用）；入度出度双零＝死支线；入度爆高＝单点依赖；悬空超龄。细扣：「爆高」入度阈值建议 >5 起报、可配置常量；「超龄」有章锚点用章计、否则用拍计。
2. **analysisModules 新增两卡**：「结构 lint」与「伏笔负债表」（卡级 `analyzeEnabled` 与模块级启停都继承，照既有卡模式 `id/run/render`）。
3. **伏笔审计升级（fact × 正文双向对照）**：有 fact 库时报三态——种了没收（fact open 但正文无回收迹象）／收了没种（正文有回收迹象但 fact 无此 hypothesis）／时点错乱（种的章 > 收的章）；「收了没种」沿用 `foreshadow-audit` 文本扫描；对照发现「正文看似已收、账本仍 open」时给「标记了结」按钮（作者点了才写）。**无 fact 库时回退文本扫描，不报错。**
4. **负债表**：所有 `open` hypothesis 按「已悬拍数／关联章节／种的来源（seededAt／来源徽章）」列表；**点行跳种点**（跳到故事源条目详情或正文锚点，复用既有跳转）。

## 不做

不做自动收束（按钮是作者手点的唯一写入口）；不做节奏配方（OS-273）；不改动 266 因果图视图本身。

## 验收点（立项即写，逐条给结论）

1. **lint 四项各有一个「必报」夹具**：自环图／死支线图／单点依赖图／悬空超龄图各一份，逐一命中；另有一份全净图零误报。
2. **lint 复用而非重写**：自环检测调 `detectCausalCycles`（测试断言同一图两者结论一致），无第二份环检测实现。
3. **负债表**：open hypothesis 全列（含已悬拍数与来源）；点行真跳（跳转目标存在）；无 open 时显示空态而非报错。
4. **三态对照**：三个夹具各命中一态；「时点错乱」的判定基于 `seededAt`/`resolvedAt` 与章锚点，不靠文本猜。
5. **「标记了结」写路径**：点击 → fact hypothesis `open:false`＋`resolvedAt` 落（经 `resolveHypothesisEntry`）；`.history` 备份＋`recordChange` 日志都在；不点不写。
6. **回退**：无 fact 库（或 `GET /api/fact/graph` 报错）时两卡回退文本扫描并如实标注「无 fact 库，仅文本扫描」，不报红。
7. **卡级开关**：两卡受卡级 `analyzeEnabled` 与模块级启停双闸控制（照既有卡测试模式）。
8. **硬门禁全绿**：npm test（零挂）/ acceptance 33／0／0 / 数字锚按实跑回写 / arch-stats / arch-map / 隔离 E2E / 页面矩阵＋报告。

## 纪律

以 [`COMMON-RULES.md`](../COMMON-RULES.md) 与 [`DISPATCH-RULES.md`](../DISPATCH-RULES.md) 为准。本单补充两条：

1. **写路径只在「标记了结」一个点**：lint 与负债表都是只读投影，不许有其他写路径；新端点必须在 `moduleCoverage.mjs` 登记归属（fact 共享读组之外单独评估，写操作归 fact 工作面）。
2. **测试隔离（OS-169）**：夹具一律临时库＋临时 LOCALAPPDATA；lint 纯函数测试直接喂图对象，不经 daemon。

## 验收结论（实跑回写）

| 点 | 结论 |
|---|---|
| ① lint 四夹具＋全净图 | 通过：`test/os271StructureLintForeshadow.test.mjs` 四份必报夹具逐一命中、全净图零误报（专项 12/12） |
| ② 复用而非重写 | 通过：`lintFactGraph` 直接调 `detectCausalCycles`，同图 cycles 结论一致；源码仅一份环检测 |
| ③ 负债表 | 通过：全部 open hypothesis 带悬拍/章/来源；点行复用 `analyze-to-source`＋`data-ss-entry`；无 open 出空态 |
| ④ 三态对照 | 通过：种了没收/收了没种/时点错乱三夹具各命中；时点只认 `seededAt`/`resolvedAt` 章/拍锚点 |
| ⑤ 写路径 | 通过：`factHypothesisResolve` → `resolveHypothesisEntry` → `writeFactFile`＋`.history`＋`recordChange`；不点不写、重复点击幂等 |
| ⑥ 回退 | 通过：无 provider 或 graph 报错回退文本扫描，两卡标注「无 fact 库，仅文本扫描」 |
| ⑦ 卡级开关 | 通过：两卡进 `ANALYSIS_MODULES` work 组，沿用 `analyzeEnabled` 与 `hiddenModules` 双闸（既有视图测试通过） |
| ⑧ 硬门禁 | 通过：npm test 1259/1256/0/3；acceptance 33/0/0；arch-stats/arch-map 一致；verify-os172-e2e 13/13；page-browser-smoke 38/38；数字锚按实跑回写 |

**说明**：`structure-lint` 与 `foreshadow-ledger` 只读消费 `GET /api/fact/graph` 的 `validation.lint`（服务端同一份纯函数），未在浏览器侧另写 lint；图端点不可达即回退文本扫描。前端模块互不 import（S2.2）通过全局只读钩子注入，不新增前端跨模块依赖边。

## 独立复核与返工（监督线 2026-12-04）

首轮复核裁定「需返工」，两条 P1，均已修：

| # | 缺陷 | 修法 |
|---|---|---|
| P1-1 | 「标记了结」按钮把种点章当收束锚点写进 `resolvedAt`（种第 4 章、正文第 5 章收却写 4） | `crossWithFact.suspicious` 改用 `payoffChapter/payoffRound` 优先，`seedChapter` 只作展示；补按钮 DOM→`data-chapter` 断言 |
| P1-2 | 双闸测试假断言：`hiddenModules` 对 work 卡无效 | 改成两条真实断言：卡级 `analyzeEnabled` 只开结构 lint；模块级 `moduleCard('analysis')` 降级时整块不渲染 |

**复验**：专项 12/12；关键集合 60/60；验收 33/0/0；arch-stats/arch-map 一致；隔离 E2E 13/13；
页面矩阵首轮 37/38（`page-test-ext` 超时），单页复跑绿、全量复跑 38/38——同 OS-268 的顺序/环境敏感，非本单红项。
