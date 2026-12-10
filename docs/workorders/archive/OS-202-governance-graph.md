# OS-202 · 治理台·能力图

| 项 | 值 |
|---|---|
| 批次 | 第四批第 3 张；规划见 [`plugin-frontend-batch-20261126.md`](../../plan/plugin-frontend-batch-20261126.md) §5 |
| 对应 | 规划书 §四-4.5「能力图总览」、§五 第 2 步；规划 §2 原型（三行布局、图例、底座说明条、点选高亮） |
| 依赖 | OS-201（治理台卡片流）、OS-200（`/api/plugins.moduleGraph`） |
| 允许改动 | `public/**`、`test/**`、`tools/**`、`docs/**`、`ARCHITECTURE.md`、`AGENTS.md`、`README.md`、`design-system/tokens.css` |
| 风险 | 中——纯前端；布局由数据算，不写死坐标 |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：验收记录 OS-202-acceptance.md） |

通用规则见 [`COMMON-RULES.md`](../COMMON-RULES.md)。

## 目标

治理台主区顶部加一张**能力图**（内联 SVG）：节点是投影里的全部模块（内置 21 件＋本机模块），三类着色；有向边是能力依赖（依赖方 → 供给方）；全员依赖的底座能力折叠成一条说明。点任一节点，图中只亮它的正反向依赖、其余压暗，并展开、滚动定位到对应卡片。可收起。这是「谁依赖谁」第一次画给用户看。

## 现状（监督线 2026-11-26 实测）

- `/api/plugins` 已下发 `moduleGraph: { spec, snapshot, edges, base }`（OS-200），但前端没有任何地方消费它。
- OS-201 的治理台只有卡片流；卡片之间的依赖关系要点开逐张看才知。

## 原型参考（只读，不许改）

`D:\Pinax-e2e\.zcode\tmp\wkbd-proto\index.html`——只看信息架构与交互；读不到就按本工单的文字口径做。原型里**不照搬**的：21 个节点的坐标是写死的；说明写「箭头＝依赖」但边没画箭头；未选中时边几乎看不见；收起按钮的处理函数在拷贝里被截断。

## 任务

### 1. 纯函数 `capabilityGraphSvg(graph, modules, { selected })`

放 `public/views/governanceViews.mjs`（零 import，具名导出供 Node 测试），输入 `moduleGraph` 与 `modules[]`，输出内联 SVG 字符串。

- **节点**＝投影里的全部模块，不是写死的 21 个；三类着色走 `--cat-kernel`／`--cat-workbench`／`--cat-host`；本机模块加「本机」小标；已停用画虚线框；降级描边用 `--warn`。每个节点带 `data-id`、`data-status` 与 `<title>`（名称 · `id@v版本` · 状态）。
- **布局由数据算**，不写死坐标：自上而下三段——工作台（每行至多 6 个，多了换行）、宿主组合面（靠右竖排）、内核件（最下一行，多了换行）；同类内按 id 稳定排序；同一输入两次输出逐字相同；任意两个节点的矩形不相交。
- **边**＝`graph.edges`（`from` 依赖方 → `to` 供给方），箭头画在供给方一端（`<marker>`＋`marker-end`），画在节点下层；指向底座（`to === 'base'`）的边不画，折进底部说明条；默认描边用 `var(--line)`（要看得见）。每条边带 `data-from`／`data-to`／`data-capability` 与 `<title>`（「A 依赖 <能力> ← B」）。
- 颜色只用 `var(--*)`；字号走 class 的 `--ui-fs-*`，不在属性里写像素；名称一律转义。

### 2. 选中

点节点＝选中该件：与它相连的边用强调色加粗、相邻节点保持、其余节点与边压暗；同时展开并滚动到对应卡片（闪一下强调）。再点一次取消选中。图与卡片共用同一个选中态——点卡片行，图里也亮。已停用模块的依赖边画虚线（它当前不活跃），不参与高亮。

### 3. 图例与底座说明条

图例三类＋一句「箭头＝能力依赖（依赖方 → 供给方）」。底部说明条由 `graph.base` 生成：「底座 · base.write / base.naming / base.contract ＋ 装载协议 · 能力图 · 契约壳 · 物理写管道（全员依赖，图中略）」——能力 id 与依赖方数取自数据，后半句是固定说明。`graph` 缺失时整块不出，不留空框。

### 4. 收起

「收起／展开能力图」按钮，收起后只留标题行；开合状态记在视图内存里即可（不是内容性数据）。

## 测试（`test/governanceViews.test.mjs` 加例）

- **布局**：内置 21 件 → 21 个节点；坐标全为有限数；任意两节点矩形不相交；同输入两次输出逐字相同；每条非底座边都带 `marker-end`，且 `from`／`to` 都是存在的节点。
- **选中**：选 `fact` → 高亮边 14 条、相邻节点 10 个、压暗节点 10 个；选 `roleplay` → 高亮边 4 条；再取消 → 无高亮无压暗。
- **状态**：本机模块进图并带「本机」；已停用节点 `data-status="disabled"`，它的依赖边是虚线；降级节点 `data-status="degraded"`。
- **说明条**：列出三个底座能力 id 与依赖方数（4／2／5）；`graph` 缺失 → 不出能力图块。
- **转义**：名称含 `<`、`"` 时被转义。
- **源码**：视图仍零 import；`app.js` 行数不增。

## 不做

- 不做力导向、缩放、拖拽；不改后端与投影字段。
- 降级件在各出现位置的灰显（OS-203）；导航收敛（OS-204）。

## 验收

- 机器门禁全绿；`app.js` 行数不增；`git diff --check` 干净。
- 生产调用点贴出来（`文件:行`）：`capabilityGraphSvg`、`governanceHtml` 里的装配、选中态与卡片的联动。
- 反证一则：把 `marker-end` 临时去掉，对应测试必须红；贴输出后还原。
## 施工回报（编排器自动归档）

> 模型 hy4flash · 第 1 轮 · 测试 绿（tests 874 · pass 872 · fail 0 · skip 2） · 门禁 绿 · e2e 水浒＋新建（隔离 daemon）绿 · 8807 未动

```text
CHANGED:
- public/views/governanceViews.mjs — 新增 `capabilityGraphSvg` 纯函数、图例/收起装配、图与卡片共用选中态
- public/index.html — 新增 `.gov-map` / `.gov-graph` 及其节点、边、压暗、flash 样式（全部令牌）
- test/governanceViews.test.mjs — 新增 6 例 OS-202 测试，buildPayload 带上 moduleGraph
- AGENTS.md — 测试数 868→874（数字锚要求）
- README.md — 测试数 868/866→874/872（数字锚要求）
- ARCHITECTURE.md — arch:stats 回写前端行数
- docs/number-anchors.json — number-anchors 回写 874/872

VERIFIED:
- `node --test test/governanceViews.test.mjs`：21/21 通过（含 6 例新增）。
- `node .zcode/run-gate.mjs`：874 tests / 872 pass / 0 fail / 2 skip。
- `node tools/acceptance/acceptance.mjs`：29 过 / 0 挂 / 0 警。
- `npm run arch:stats`、`node tools/number-anchors.mjs` 已按序回写；`npm run arch:check` ✓（51 行一致）。
- `git diff --check`：干净。
- 生产调用点：`capabilityGraphSvg` 定义 `public/views/governanceViews.mjs:100`；`governanceHtml` 装配 `:601`；选中态 `selectPlugin` `:685`、卡片 flash `:696`、节点点击 `:730`、开合 `:733`。
- 反证：临时删去 `marker-end` 后 `node --test test/governanceViews.test.mjs` 报 `✖ OS-202·布局 … 每条非底座边都要有箭头`（fail 1），已还原并复跑 21/21 通过。

LIMITATIONS: 无
```
