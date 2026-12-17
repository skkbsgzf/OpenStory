# OS-298 · 工作流数据的落点：可指定，且不许落进代码根目录

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 78dcdb2；workflow 落点裁决＋定义装载＋GET /api/workflow/definitions）

日期：2026-12-14。分支：`develop`。来源：作者原话——「储存在指定的位置（默认别放到代码根目录下）」。

## 为什么要开这张单

工作流定义与运行态原来是**硬拼路径**：定义没人管（内置写死在代码里），运行态固定落
`<库>/.openstory/workflow/<bookId>.json`。作者要往里放自己的定义，落点就必须成为一条明确的选择题：

- 默认落在**库里**（跟着作品走，换机器带走），不能落在代码仓里；
- 想集中放一处也行，但要显式指定；
- **指到代码仓里必须拒**——否则作者一份实验定义就进了版本库，`git status` 从此不干净。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 落点唯一裁决点（纯路径零 I/O） | `src/host/workflowStorage.mjs` | `workflowStorage({root, codeRoot, env})` → `{ok, source, base, definitions, runs}`；`isInside`／`definitionPath` |
| 2 | 定义装载（唯一 I/O 点） | `src/host/workflowDefinitions.mjs` | `listWorkflowDefinitions`／`readWorkflowDefinition`；内置优先、坏文件不吞、id 与文件名必须一致 |
| 3 | 端点 | `GET /api/workflow/definitions`（`workflowDefinitions`） | 回定义列表＋落点裁决结果；落点非法直接 4xx |
| 4 | 起跑闸 | `workflowStart` 前置 `workflowStorage` 检查 | 落点被配坏时**不跑**，不静默落到默认位置 |
| 5 | 用例 | `test/workflowStorage.test.mjs`（7 例）／`test/workflowDefinitions.test.mjs`（12 例，含端点级 2 例） | 默认库内／env 绝对路径／env 相对路径拒／env 指进仓内拒／库根在仓内不拒 |
| 6 | 面板告知 | `public/views/workflowViews.mjs` | 一行「定义落点：<base>（默认库内 / 由 OPENSTORY_WORKFLOW_DIR 指定）」 |

## 落点口径（一张表）

| 情形 | 判定 | 定义目录 | 运行态目录 |
|---|---|---|---|
| 没设 `OPENSTORY_WORKFLOW_DIR` | `source:'library'` | `<库>/.openstory/workflows/` | `<库>/.openstory/workflow/` |
| 设了，绝对路径，不在代码仓内 | `source:'env'` | `<指定>/definitions/` | `<指定>/runs/` |
| 设了，相对路径 | **拒** `INVALID_ENTRY` | — | — |
| 设了，落在代码仓里（含等于仓根） | **拒** `INVALID_ENTRY` | — | — |
| 没设，但库根恰好在仓内（作者的 `tmp/` 实验库） | 放行（`source:'library'`） | 库内 | 库内 |

最后一行是**故意**的：库根在仓内是「临时实验库」，被 `.gitignore` 收着；
把它一起拒了，作者的 `tmp/` 实验就再也跑不起来。判定的是**落点**，不是库的位置——两条不许混成一条。

## 关键设计判断

1. **读失败一律如实报，不静默回退到内置**。作者以为自己跑的是自己的定义、实际跑的是默认，
   这类静默降级比直接报错危险得多（OS-290 的教训）。所以 `readWorkflowDefinition` 找不到就
   `NOT_FOUND`，坏了就 `INVALID_ENTRY` 带原文，绝不 `return DEFAULT_WORKFLOW`。
2. **内置优先，库内同 id 不许覆盖内置**。否则「默认」会被悄悄换掉；但列举时**两路都列出**，
   作者才看得见自己被盖了。
3. **文件名与 id 不一致直接拒**，不猜作者想要哪个。id 会当文件名用，两者分叉＝迟早读到别人。
4. **拒收时不给半截路径**：`definitions`／`runs` 回空串，否则调用方会照着建目录。
5. **`WORKFLOW_DIR_ENV` 只有一个真源**：常量住在协议层 `workflowSpec.mjs`，宿主
   `workflowStorage.mjs` 转出复用，不各写一份字符串。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | 默认落库内，运行态沿用既有 `workflow/`（历史 record 照读） | 通过 | `workflowStorage.test.mjs` 第 1 例 |
| A2 | env 指独立目录时定义与运行态一起搬 | 通过 | 第 2 例 |
| A3 | 相对路径拒收并明说「必须是绝对路径」 | 通过 | 第 3 例 |
| A4 | 指进代码仓（含等于仓根）拒收，文案点明「不许落在代码根目录下」 | 通过 | 第 4 例，两个夹具 |
| A5 | 库根在仓内不判违规；但显式把落点指进仓内仍拒 | 通过 | 第 5 例（两条判定分开） |
| A6 | `isInside` 含相等、拒父级、拒前缀同名、拒相对 | 通过 | 第 6 例 |
| A7 | 列举：空库只出内置、库内自定义能列出、坏文件单条带 `error` 不整体失败 | 通过 | `workflowDefinitions.test.mjs` 1–3 例 |
| A8 | 读取：内置走句柄、库内给出文件路径、同 id 不覆盖内置 | 通过 | 4–5 例 |
| A9 | 文件名≠id 拒／不存在报 `NOT_FOUND`／id 非法先拒（不拿它拼路径） | 通过 | 6–8 例 |
| A10 | 端点级：200 回定义＋落点；落点进仓内 → 4xx＋`INVALID_ENTRY` | 通过 | 9–12 例（真 handler，mock res） |
| A11 | 面板把这行落点如实显示 | 通过 | `workflowViews.test.mjs` 第 4 例 |

## 未做（不许当已完成）

- 落点**切换后不迁移**：老定义留在库内、新定义写到指定目录，两者不会互搬（本单只定「往哪读/写」，不做搬家）；
- 没有「定义目录不存在就自动建」的入口：读侧把 `ENOENT` 当「没放过自定义定义」（不是错误），
  写侧本轮**没有写定义的端点**——作者要手放文件；
- 真机未跑：8807 上仍是旧 daemon（见 OS-297 §待裁定），`GET /api/workflow/definitions` 要重启才可达。

## 门禁（收尾实跑）

同 OS-297：`npm test` 1502／1499 过／3 跳过／0 挂 · `acceptance` 35/0/0 ·
`number-anchors --check` ✓ 158 端点 · `arch:check`／`api:doc:check`／`arch:map:check`／`branch:check` 全 ✓。

## 待作者裁定

1. 要不要一个「写定义 / 拷一份内置当模板」的端点？现在只能手放 JSON。
2. 落点切换时要不要顺手把老定义迁过去（一次性搬家）？
