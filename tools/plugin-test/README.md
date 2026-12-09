# 插件验收（plugin-test）

**测试范围解耦**：核心模块（kernel ＋宿主组合面）与插件（workbench）各走各的验收范围；
插件走两段式协议——**先注册告知，再标准验收**，最后批量下发。

```bash
npm run plugin:test            # 21 个模块 × 18 条标准（静态，秒级）
npm run plugin:test:plugin     # 只验插件层（13 个工作台）
npm run plugin:test:core       # 只验核心层（8 kernel + 2 宿主组合面）
npm run plugin:test:http       # 追加真 daemon：端点存活 / 停用隔离
npm run plugin:test:ui         # 追加真 Chromium：编辑 / 保存 / 按钮
npm run plugin:test:changed    # 只验本次改动影响到的模块

node tools/plugin-test/run.mjs --module habits --http --ui   # 单插件全量诊断
node tools/plugin-test/scenarios.mjs                          # 两类知识场景（世界书 vs 知识库）
node tools/plugin-test/run.mjs --side frontend               # 只跑前端标准
node tools/plugin-test/run.mjs --list                        # 打印验收标准
node tools/plugin-test/run.mjs --attest report.md            # 落「变更自证」结论
node tools/plugin-test/run.mjs --json report.json            # 机器可读报告
node tools/plugin-test/run.mjs --strict                      # warn 升级为拒收
```

退出码：`0` blocker 全过；`1` 有 blocker 失败（`--strict` 下 warn 也算）；`2` 参数/环境错误。

## 协议：先注册，再验收

| 阶段 | 入口 | 要回答的问题 |
|---|---|---|
| ① 注册告知 `declare` | `src/modules/<id>/module.manifest.json` | 你是谁、提供什么、依赖谁——**说的和做的必须一致** |
| ② 标准验收 `accept` | `tools/plugin-test/run.mjs` | 后端能激活吗？贡献越权吗？端点活着吗？前端视图/交互立得住吗？ |
| ③ 批量下发 | `npm run plugin:test` | 全部 manifest 一张表：谁拒收、谁告警、谁只有冒烟 |

manifest 是**声明面**，脚本拿它去核**实现面**：`ENDPOINTS`、`MODULE_IMPLEMENTATIONS`、
`CAPABILITY_SNAPSHOT`、`TAB_REGISTRY`、`MODULE_SOURCES`（内容摘要）。四处对不上就红。

## 验收标准（18 条，`standards.mjs` 是唯一真源）

### ① 注册告知（全 blocker）

| id | 标准 | 判定 |
|---|---|---|
| D1 | manifest 形状合法 | `openstory-module@2` ＋ `validateModuleManifest(stage:C)`，不得回潮 `core` |
| D2 | 身份字段齐备 | id＝目录名、name 非空、semver、class∈{workbench,kernel}、entry 存在 |
| D3 | 摘要与内容一致 | `MODULE_SOURCES.manifestSha256` ＝ manifest 文件字节 sha256 |
| D4 | 后端声明面可解析 | 端点存在且归属唯一；能力在能力图里；kernel 能力有实现句柄 |
| D5 | 前端声明面自洽 | slot→page 已声明；tab 页有内置视图或 iframe entry 文件 |
| D6 | 依赖闭包可解析 | `requires[].id` 在能力图里且版本 ≥ min |

### ② 标准验收 · 后端

| id | 标准 | 判定 | 备注 |
|---|---|---|---|
| B1 | 激活成功 | 单模块真跑 `entry.activate()`，进入 activated 且 hard requires 全部 resolved | 与全量激活隔离 |
| B2 | 贡献不越声明 | capabilities/handlers/pages/settingsConsumers ⊆ manifest | |
| B3 | 端点 handler 齐备 | 每个独占端点都有函数 handler | |
| B4 | 停用隔离 | 停用后独占端点回 `409 MODULE_DISABLED`，恢复后正常 | `--http` |
| B5 | 端点 HTTP 存活 | 不得路由缺失/未实现/500；200 必须过 `validateResponse` | `--http`；502/503 记「依赖上游」不算缺陷 |

### ③ 标准验收 · 前端（静态）

| id | 标准 | 判定 |
|---|---|---|
| F1 | 视图实现可解析 | tab 页 render 名在 `app.js` 或 `public/views/*.mjs` 里真有定义 |
| F2 | 视图不在装配壳里 | 定义在 `public/views/`；留在 app.js 的必须在 `HOST_KEPT_RENDERERS` |
| F3 | 令牌纪律 | 视图文件零裸色值（#hex/rgb/hsl）、零裸 `font-size: Npx` |
| F4 | 设置项有归属 | `settings` 键已登记消费者；`settingsJump` 目标在 `SETTINGS_NAV`（warn） |

### ④ 标准验收 · 前端交互（真 Chromium）

| id | 标准 | 判定 | 备注 |
|---|---|---|---|
| U1 | 交互脚本编列 | 至少一条 flow（编辑/读写/按钮），声明在 `ui.mjs` | warn；只有冒烟也算未编列 |
| U2 | 交互脚本通过 | flow 真跑通：打开 → 操作 → 断言落盘 → 还原 | `--ui`；未编列＝跳过并如实标注 |

交互 flow 是**可执行脚本**，不是选择器清单：每个 flow 必须断言到产品行为（正文真的写进磁盘、
习惯表真的存了、变更日志真的留了 diff），跑完必须还原现场。示例见 `ui.mjs` 的
`chaptersFlow`（块编辑→失焦保存→回读→日志 diff→还原）、`habitsFlow`（填表→点保存→回读→还原）、`worldbookFlow`（新建笔记弹层→点创建→回读索引与正文）。

### ⑤ 测试归属

| id | 标准 | 判定 |
|---|---|---|
| T1 | 专属测试存在 | 至少一个**非通用**测试引用模块 id／`src/modules/<id>`／端点 id／端点路径（warn） |

「通用测试」自动判定：一份测试里提到 ≥6 个模块 id（`finalAudit`、`moduleCoverage` 这类全仓口径）
不计入任何模块的专属覆盖——**只被通用治理测试提到，等于没有专属覆盖**。

## 输出物

| 产物 | 命令 | 内容 |
|---|---|---|
| 终端表 | 默认 | 模块 × 注册告知/标准验收/结论 |
| 机器报告 | `--json <path>` | 每条标准的结果、detail、跳过原因；`--ui` 时带每个 flow 的步骤与截图路径 |
| 改动自证 | `--attest <path.md>` | 人读结论：通过/告警/拒收、「未通过」清单、「跳过项与原因」、「交互证据」目录 |
| 截图 | `--ui-out <dir>` | 每个 flow 一张真实页面截图 |

`--attest` 是「改了就要有初步结论」的凭据：**未跑≠通过，告警≠没事，跳过≠覆盖**。

## 扩展

**加一条标准**：`standards.mjs` 的 `CRITERIA` 加一行 → `checks.mjs` 的 `checks` 加同名函数
`(manifest, ctx) => ({ ok, detail })`（`ok:null`＝本环境跳过）→ `--list` 自动带上。

**加一条交互 flow**：`ui.mjs` 的 `UI_FLOWS[<模块 id>]` 加 `{ id, title, page, run }`，
`run(browser, fixture, log)` 里做「打开 → 操作 → 断言 → 还原」，断言优先用回读落盘（`httpJson`）。

`ctx` 由 `inspect.mjs:loadContext()` 提供：manifests／sources／endpoints／implementations／
capabilities／tests／renders／consumers／settingsSections／tabs／hostKept；`--http` 时多 `ctx.http`
（`call`／`validate`／`withDisabled`），`--ui` 时多 `ctx.uiReports`。

## 当前实测（2026-11-30）

- 静态 23/23 全绿；`--http` 抓到 1 条真缺陷：**`knowledge.kbTest` 未配置时回 500**（应 4xx）。
- `--ui`：**chapters**（块编辑→保存→日志→还原）、**habits**（表单→保存→回读→还原）通过；
  **worldbook**（新建笔记→点创建→回读索引）拒收——抓到真缺陷 OS-256（创建按钮被 `data-kind` 截胡）；
  **knowledge-base**（全局检索→命中带库身份→打开原文）通过；
  其余 10 个工作台只有打开页签冒烟或没有可交互页面，报告如实标 U1 告警。
- T1 告警：**`analysis` 工作台没有专属测试**（`test/analysis.test.mjs` 测的是 `text` 内核的分析引擎）。

## 边界（明确不做）

- 不是沙箱：只判「声明与实现是否一致、端点是否活着、页面交互是否真的生效」，不判恶意代码。
- 不替代全量单测与验收门禁：`npm test`／`tools/acceptance/acceptance.mjs` 仍按原口径跑。
- 不写库、不改文件：除 `--json`／`--attest`／`--ui-out` 指定的路径外零落盘；`--http`／`--ui` 用
  `test/helpers/tempDaemon.mjs` 的临时库、临时 `LOCALAPPDATA`、port 0，不碰真实库与 8807。
