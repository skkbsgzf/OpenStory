# OS-290 · 文学转换器与三层可达性

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 78dcdb2；渲染契约 prose.render@1＋POST /api/prose/render＋MCP 3 工具）

日期：2026-12-11 → 2026-12-12。分支：`develop`。执行方式：作者点单后直接施工（未用 workflow，未开子代理）。
未 push、未 tag。版本号未动。

## 为什么要开这张单

作者在会审里指出创作链路缺一层：**套件的三层设计（① fact 产出情节 → ② 文学转换器 → ③ 精修与后验证）在代码里只落了 ① 和半个 ③**。
具体表现为三个「结构不可达」：

1. **第 ② 层没有组件**——`paper`（备课包 `compose`）只拼上下文，`chapterWrite` 只落盘，中间没有「把 fact 变成文学语言」的环节；
   于是内容与文风由同一个模型同时决定，机器指纹（三连、破折号、节奏均一）无人负责。
2. **`agent-picks` 无 MCP 写入口**（G5）——11 个 `style-*` 包默认全剔除，而选风格的通道只有 REST，agent 选不了。
3. **第 ③ 层被分类学挡死**（G6）——注入只取 `category==='craft'`，`review`/`transform` 永不进 run；
   而渲染器 `craftInstructionBlock` 还把 `category==='craft'` 写死在函数体内，即便选择器给了也会被丢弃。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 文学渲染契约能力 | `src/modules/prose/render.mjs`＋`prose.render@1` | 纯函数零 I/O：`buildRenderContract`（内容锁＋文风限值＋「只负责语言」提示词）／`checkRender`（内容兑现率＋文风逐条实测）。style 与 measure **注入**，不 import text |
| 2 | 契约端点 | `POST /api/prose/render`（`proseRender`） | chapters 第 11 个独占端点；端点 152 → 153。beats 缺省从故事源 plot 事件兜底；`styleId` 或直传 `styleLimits`；传 `text` 才回 `check` |
| 3 | 文风限值投影 | `text.analyze.styleLimits(pack)` | 把指纹 `desc`（"句均 13–26"）解析成 `{metric,min,max}` 纯数据；不导写 SPECS，不改判定 |
| 4 | MCP 工具 ×3 | `openstory_prose_render`／`openstory_agent_picks_get`／`openstory_agent_picks_set` | MCP 74 → 77 |
| 5 | 审稿阶段注入 | `systemPromptFor(..., phase:'review')`＋`/api/agent/chat` 的 `phase` 字段 | 审稿阶段注入 review＋transform；写稿阶段不注入（去 AI 规则不该压过文学自由） |
| 6 | 渲染器分类解耦 | `skillInstructionBlock`＋`craftInstructionBlock` 委托 | 修掉「分类过滤写死在渲染器里」这条静默失败 |

## 验收点与结论

| # | 验收点（可执行可判定） | 结论 | 证据 |
|---|---|---|---|
| A1 | `prose.render` 能给出含「内容锁＋文风限值」的契约，且提示词含「只负责语言」 | **通过** | `test/proseRender.test.mjs` 11/11 |
| A2 | 物证判定对**忠实改写**不误杀（契约"A4 横放的哺乳记录表" vs 正文"A4 纸横着印的"） | **通过** | 同上；三路锚（引号串／数字／n-gram） |
| A3 | 渲染器零 I/O、不跨模块 import（边界反证） | **通过** | 同上「纯度」用例：出现 `readFile`/`fetch`/非 `node:`·`protocol` import 即红 |
| A4 | 真 daemon 上 `POST /api/prose/render` 全链路：契约／`check`／`INVALID_ENTRY`／plot 兜底 | **通过** | `test/proseRenderEndpoint.test.mjs` 5/5（临时 `LOCALAPPDATA`＋`port:0`） |
| A5 | 不存在的 `styleId` 返回 `INVALID_ENTRY`，不静默降级成无限值 | **通过** | 同上第 4 条 |
| A6 | `phase:'review'` 的提示词含去 AI 条文与审稿技能段；`phase:'write'` 不含 | **通过** | `test/skillsReviewPhase.test.mjs` 5/5 |
| A7 | 写稿阶段口径不变：`craftSkillsForPrompt` 仍不返回 review/transform | **通过** | 同上 |
| A8 | 全部登记点同步：manifest／capabilityImplementations／MCP 语义表／docs | **通过** | 见「门禁结果」 |
| A9 | 正文工作台**不**因文风指纹内核停用而整体降级 | **通过** | chapters 用软依赖（`try resolve`），停用 `text` 后 chapters 仍健康 |

## 门禁结果

| 门禁 | 结果 |
|---|---|
| `npm test` | **1437 例 / 1434 过 / 3 跳过 / 0 挂** |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/arch-stats.mjs --check` | 通过 |
| `node tools/number-anchors.mjs --check` | 通过（1437 例 / 35 门禁 / **153 端点** / app.js 9154 行） |
| `npm run arch:map:check` | 通过 |
| `node tools/plugin-test/run.mjs --module chapters` | 注册告知 6/6、标准验收 7/12（5 跳）、结论通过 |
| `node tools/plugin-test/run.mjs --module prose` | 同上 |

## 数字变化（逐项可核）

| 项 | 前 | 后 | 说明 |
|---|---|---|---|
| 契约端点 | 152 | **153** | `proseRender` |
| 模块独占端点 | 63 | **64** | chapters 11 个 |
| MCP 工具 | 74 | **77** | 渲染契约 1 ＋ picks 2 |
| 能力数（内置入口） | 21 | **22** | `prose.render` |
| 非底座能力边 | 37 | **38** | chapters → prose.render（`text.analyze` 是软依赖，不建边） |
| 测试例 | 1427 | **1437** | +10（渲染契约 11、端点 5、审稿 5，部分并入既有文件） |
| 测试文件 | 180 | **182** | — |

## 明确边界（不许当成已完成）

- **没有接前端**：第 ② 层只有能力＋端点＋MCP，正文工作台界面没有「拿渲染契约」的按钮。作者要跑这条链，目前只能走 MCP 或 HTTP。
- **`check` 是代理判定**：内容兑现靠引号串／数字／n-gram 三路锚，能抓「物证整条没落地」，抓不到「落地了但位置/上下文不对」。不许把它当文学质量结论。
- **文风限值只覆盖 7/11 个 style 包**：`text/lint.mjs` 只有 7 个包的指纹规格，其余 4 个包 `styleLimits` 会如实报「没有这个包的指纹规格」。
- **`phase` 只接了 HTTP chat 一条路**：`/api/agent/chat` 的 `phase` 已生效；MCP 侧没有对应工具（MCP 不开 agent 对话，见硬规则 5），所以外部 agent 走 MCP 时拿不到审稿注入。
- **未跑浏览器矩阵与隔离 E2E**：本轮改动集中在能力/端点/注入层，未跑 `page-browser-smoke` 与 `verify-os172-e2e`；前端未动。
- **`docs/mcp/novel.md` 已补三个新工具与「渲染契约」用法段**；`DEMO.md` 未同步，`publish-scan` 未跑（要推 GitHub 才需要）。

## 发现但未修的问题（转入 KNOWN-GAPS）

- **V5（新）**：`dshBridge.test.mjs` 的 `cancelOnStall:true` 用例是等待型断言，**全量并行时偶发超时失败**；单跑 16/16 全过。属测试自身抖动，非产品缺陷。
- **G10（新）**：第 ② 层无前端入口（见上「明确边界」）。
- **G11（新）**：`check` 的内容兑现是锚点代理判定，缺「位置/上下文正确性」与「逐拍顺序」校验。

## 施工回报

- 全部验收点通过，五道门禁全绿；未 push、未 tag。
- 中途改过一次方向并留痕：最初让 chapters **硬依赖** `text.analyze`，导致「停用文风指纹内核 → 正文工作台整体降级」，两条既有测试（OS-200 降级载荷、OS-200 纯函数健康态）如实变红。判定为**耦合选错**，改为软依赖（`try resolve` + 调用方直传 `styleLimits`），红线消失、非底座边回落 38。
- 修掉的三个静默失败：① `craftInstructionBlock` 内写死分类过滤；② `craftInstructionBlock` 用英文 category 拼标签（`【craft·x】`）导致既有「技法」段头断言红；③ 端点错误信封字段名（`payload.code` vs `payload.error.code`）——测试起初按错的写，被真实响应纠正。

## 遗留项处置（2026-12-12）

上两节列的「明确边界」与「发现但未修」四项，按作者当日裁定处置（G10 走最小档、D2 一并处置）：

| # | 处置 | 证据 |
|---|---|---|
| G11 | `checkRender` 报告自带代理判定：`content.judgment='anchor-proxy'`＋`judgmentApplied`＋`judgmentNote`，`notes` 里同一句；MCP 工具描述与 `docs/mcp/novel.md` 同步。**判定方法没变**，变的是「不许被当成文学质量结论」这件事现在写在报告里 | `proseRender.test.mjs` 13/13、`proseRenderEndpoint.test.mjs` 6/6 |
| V5 | `dshBridge.test.mjs` 两处等待型断言改结构化：断言 `onStall` 的 `required/poll/willCancel` 而非只等消息正则；巡查窗口/总超时裕度 3×→7.5×，取消档总超时 15s→20s | 单跑 16/16；全量三次未见该挂 |
| G10 | **最小档**：正文页写前一行「未取渲染契约：本页按默认自由写作（内容与文风由同一支笔决定）」，并指路 MCP／HTTP。`.doc-note` 全用令牌、零裸 px；契约入口本身仍未做，故 G10 在台账保留 | `public/app.js`（1 行模板＋1 条样式）、`public/index.html`（`.doc-note`） |
| D2（缺陷） | ①`GET /api/jobs?id=` 单查（id 不存在回 `NOT_FOUND`）；②新增 MCP 工具 `openstory_job_status`（77→78，语义 `read`）；③`openstory_fact_write` 的 preview 回包显式给 `statusTool`/`hint`，描述写明「preview 是异步任务，必须查」；④抽取失败改为带错误码＋**模型原文片段**（≤120 字）。缺陷计数 1→0 | `test/jobStatusMcp.test.mjs`（真 daemon＋真 stdio MCP，1/1） |

数字：MCP **78** 工具（74→77→78）· 单测 **1441** 例（+4：渲染 3、job 状态 1）· 测试文件 **183** · `app.js` **9,155** 行 · 端点仍 **153**（jobs 复用既有端点，只加 query 参数）。

门禁（收尾）：`npm test` 1441 例 / 1438 过 / 3 跳过 / **0 挂**；`acceptance` 35 过 / 0 挂 / 0 警；`arch-stats --check`、`number-anchors --check`、`arch:map:check`、`api:doc:check`、`branch:check` 全绿。

未做（如实记）：浏览器矩阵与隔离 E2E 仍未跑（V1 不变）；`publish-scan` 未跑；本轮**未提交、未合 `main`**；G10 的契约入口本身仍是缺口。另：处置期间全量并行跑里 `os264KnowledgeAsk` 的端到端用例偶发 1 挂（单跑必绿、同提交两次全量全绿），已按「必须被感知」登记为 **V6**。
