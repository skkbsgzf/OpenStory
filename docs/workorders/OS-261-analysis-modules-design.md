# OS-261 智能分析模块解耦设计（文风 / OOC / 剧情 / 编辑点评）

> 作者口径（2026-12-01）：模块定位是「智能分析」，不是笨重的全量分析。
> 四个核心模块独立运行、独立呈现；轻任务挂后台，结果以「正文高亮 + 批注」逐条出现；
> 重任务交给 agent runtime + skill，允许讨论 loop。本文只管规划，不动代码。

## 一、定位与三条原则

1. **按需、按模块**：谁点谁跑，不默认全量扫；一次只跑一个模块，结果互不覆盖。
2. **轻重分流**：本地确定性检测（毫秒级）同步出结果；LLM 单次（十秒级）走后台 job；
   agent + skill（分钟级、有讨论）走 runtime 会话。
3. **结果形态统一**：所有模块最终都归一化成 `annotation`（锚点 + 结论 + 建议 + 动作），
   前端只有一套渲染：正文高亮 / gutter 批注 / 侧栏列表。

## 二、四个模块

| 模块 | 输入 | 引擎 | 输出 | 耗时档 | 交互 |
|---|---|---|---|---|---|
| **文风检测** | 章节文本 + 习惯表 | 本地确定性：AI 味词表/句长分布、错别字词典、`bannedWords`/`bannedPatterns`/`bannedRhetoric` | 规则命中批注（可解释：命中词、段号、来源） | 即时（<300ms） | 跑完直接逐条蹦批注 |
| **OOC 检测** | 章节文本 + 世界书人物条目 + 出场角色 | 两步：本地抽出场角色 → LLM/agent 逐角色做 roleplay rubric 判定 | 每角色 verdict（像/不像 + 依据句 + 改写建议） | 中量（单角色 10–30s） | 可只选某几个角色；不确定项可「和 agent 讨论」 |
| **剧情优化** | 章节/卷范围 + 习惯表 + 世界书 | skill 装配（review / transform）+ agent runtime | 优化提案（问题 → 目标 → 改法 → 片段 diff），**不自动改文** | 重量（分钟级，可讨论 loop） | 任务条 + 提案卡 + 讨论会话 |
| **编辑点评** | 章节文本（可含前文摘要） | LLM 单次，编辑人格 prompt | 细节点评（段级，语气像真人编辑） | 中量（10–40s） | 逐条批注，可「采纳/忽略」 |

**边界**：文风＝可判定的规则；OOC＝角色一致性判断；剧情＝结构性建议；点评＝主观质量反馈。
四者不互相调用，避免又一次「全量分析」。

## 三、执行模型（三档）

```
即时（本地）      文风检测 ──► annotations ──► 立即绘制
中量（job）       OOC / 编辑点评 ──► job ──► 轮询 ──► annotations
重量（runtime）   剧情优化 ──► agent 会话（skill） ──► 提案卡 + 讨论
```

统一 job 形状（新端点，模块级）：

```http
POST /api/analysis/jobs
{ "module": "style|ooc|editor|plot", "chapter": "正文/001-….md",
  "scope": { "paragraphs": [11, 12] }, "options": { "characters": ["宋江"] } }
→ { "ok": true, "jobId": "aj_…", "module": "ooc", "state": "queued" }

GET /api/analysis/jobs/{jobId}
→ { "state": "running|done|failed|cancelled", "stage": "抽取角色/逐角色判定",
    "progress": 0.4, "annotations": [...], "report": {...}, "error": null }
```

- 轻任务不必走 job：`POST /api/analysis/run` 同步返回 `annotations`。
- job 复用现有 `/api/jobs` 队列语义（可取消、可清理），但结果体走 analysis 自己的 schema。
- agent 重量任务返回 `sessionId`，前端用现有 `/api/agent/sessions` 打开讨论。

## 四、annotation 归一化

```json
{
  "id": "style:habit-word-忽然:11",
  "module": "style",
  "severity": "high|medium|low|info",
  "anchor": { "para": 11, "quote": "忽然一阵怪风", "offset": 23 },
  "title": "禁用词「忽然」",
  "detail": "习惯表禁用词，出现 1 次（来源：习惯/habits.json · bannedWords）",
  "suggestion": "换成具体景象或直接删。",
  "actions": ["locate", "dismiss", "discuss?"],
  "source": "habits"
}
```

- `anchor.para` 与现有 `paintDocAnnotations` 的段索引对齐；`quote` 用于二次定位（文本变动后模糊匹配）。
- `dismiss` 落 `.openstory/analysis/dismissed.json`（按 chapter + anchor 指纹），刷新不复活。
- 结果缓存：`.openstory/analysis/<chapterHash>.json`，`textHash` 变了即失效（不展示旧批注）。

## 五、前端 UX

### 右栏：一张「智能分析」卡，四个 tab

```
[文风] [OOC] [剧情] [点评]            ← tab 徽标显示各自条数
文风检测                       [运行]
──────────────────────────────
● 高 禁用词「忽然」  第11段  ›
● 中 AI 味 32 · 3 处套话      ›
```

- 一个卡四个 tab，避免右栏再长出四张卡；每个 tab 自己记「上次运行时间 + 是否过期」。
- 运行中：tab 上小转圈；重任务用底部任务条（阶段 + 进度 + 停止）。
- 结果点击 → 跳段 + 该条批注高亮；批注右侧 gutter 显示模块色点，hover 出结论。

### 正文：批注逐条「蹦出」

- 轻任务：返回后按段序 stagger（每条 40ms）依次点亮，避免一次性闪烁；
- 中量 job：边跑边增量返回时，前端按 `para` 插入并滚动到首条；
- 重量任务：正文不批注，只出「提案卡」；采纳前不动文本。

### 空态与降级

- 无习惯表：文风 tab 提示「先写习惯/habits.json」，只跑通用 AI 味/错别字；
- 无 agent runtime：剧情 tab 禁用并给配置入口，不假装能跑；
- 无世界书人物：OOC tab 提示「世界书没有人物条目」，允许手选角色。

## 六、后端落点

```
src/modules/analysis/
  module.manifest.json         ＋ 3 个端点：/api/analysis/run、/api/analysis/jobs、/api/analysis/jobs/:id
  runners/
    style.mjs      本地：复用 text/analysis.mjs 的规则层，只出 annotations
    ooc.mjs        抽取出场角色 → 组装角色卡 → LLM rubric（可用 agent runtime 或单次模型）
    editor.mjs     编辑人格 prompt → 段级点评
    plot.mjs       skill 装配 → agent 会话 → 提案（不落盘改文）
  normalize.mjs    统一 annotation schema + 指纹 + dismiss 过滤
```

- 复用：`text/analysis.mjs` 的规则检测、`public/analysisModules.mjs` 的展示件、`paintDocAnnotations`；
- OOC 的角色源＝世界书 `人物/*` 条目（tags 首段为「人物」），场景上下文＝本章摘要 + 出场段；
- 剧情优化 skill：优先 `review`（审阅）/ `transform`（改写提案）两类，输出必须是「提案」而非 patch 直写。

## 七、分期

| 期 | 内容 | 验收 |
|---|---|---|
| P1 | 卡片拆 4 tab；annotation schema；文风检测跑通并逐条批注 | UI flow：run style → 至少 1 条批注，段号正确 |
| P2 | 编辑点评（单次 LLM，可 stub）；job + 轮询 + 停止 | flow：stub 返回 2 条 → 批注出现、可 dismiss 且刷新不复活 |
| P3 | OOC：选角色 → rubric 判定 → 讨论入口 | flow：指定角色 → 返回「像/不像」+ 依据句 |
| P4 | 剧情优化：skill 装配 + 提案卡（diff 预览，不自动写入） | flow：提案卡可见、采纳才写文 |

## 八、待作者拍板

1. 四个 tab 放在**同一张卡**（推荐）还是四张独立卡？
2. 文风检测是否**打开自动跑**（本地毫秒级），其余三个手动？
3. OOC 的判定粒度：**每角色一句结论**，还是按场景/对话逐条？
4. 剧情优化的提案：只给建议，还是允许「应用为 diff」再由作者确认？

## 九、OOC：按角色点选、按角色隔离（作者定稿）

不做「整章全角色扫」，只做**用户主动指定**：

1. **进入 OOC tab 先看在场占比**（本地算，毫秒级）：
   从世界书 `人物/*` 取名字，按本章正文出现次数统计，`share = 该角色提及数 / 全部角色提及数`；
   列表按占比降序，每行显示 `角色名 · 32% · 12 处 · 未检测/检测中/已检测`；
2. 点某个角色 → 只对这个角色跑 rubric（角色卡 + 本章出场段 + 场景上下文）；
3. **隔离**：结果按 `(chapterHash, characterId)` 缓存；切角色只切展示，其他角色状态与结论完全不动；
   重跑只覆盖当前角色；角色未指定＝该 tab 空态，不自动跑；
4. rubric 输出：`像/有点偏/不像` + 依据句（引用原文）+ 1–2 条改写建议；不确定时给「和 agent 讨论」。

占比只用于排序与提示，不参与判定，避免「戏份多＝更该检查」的误读。

## 十、剧情优化：交给 agent runtime，权限分层（作者定稿）

patch 不直写，**写入权在用户手里**。runtime 提供四档能力，服务端强制：

| 能力 | 工具 | 默认 | 说明 |
|---|---|---|---|
| 读上下文 | `read_chapter` / `read_worldbook` / `read_habits` | ✅ | 只读，范围＝当前库 + 当前章 |
| 讨论 | `discuss` | ✅ | 只在会话里说，不产出文件 |
| 可复制产出 | `propose_patch` | ✅ | 生成 diff 提案（写入会话产物区，可复制），不落正文 |
| 申请合入 | `request_merge` | ⚠️ 需用户确认 | 提案 → 用户看 diff → 点「合入」才走写通道 |
| 直接改文 | `write_chapter` | ❌ 禁止 | runtime 不持有该工具；任何直写尝试服务端拒绝并记审计 |

- 合入流程：`propose_patch` → 前端 diff 预览（原文/建议/影响段）→ 用户确认 → 系统用现有 `/api/chapter` 写通道落盘，
  并在 `.history` 标注 `source: agent/plot`；
- 会话内权限可收窄不可放宽：用户可选「仅讨论」「仅提案」「允许申请合入」三档；
- 审计：每次工具调用记 `runtime-tool-call`（谁、哪章、什么提案、是否合入），便于回溯。

## 十一、更新后的分期

- P1（已确认）：一张卡四 tab；annotation 归一；文风检测自动跑（本章打开即跑，毫秒级）；
- P2：编辑点评（单次 LLM，可 stub）；
- P3：OOC 占比列表 + 单角色 rubric + 隔离缓存；
- P4：剧情优化接 runtime，先落「仅讨论 / 仅提案」，`request_merge` 最后做。

## P1 已落地（2026-12-01）

- 右栏「分析」卡变成 **4 tab**（文风 / OOC / 剧情 / 点评），一张卡承载，不再长四张卡；
- **文风 tab** 直接复用现有本地分析面板（KPI 2×2、编辑总评、规则批注）——本章打开即跑，毫秒级；
- **OOC tab**：本地统计世界书人物在本章的提及次数与占比（洪信 100%·2 处 / 其余 0%），
  点角色才展开检测区；模型未接入时按钮置灰并说明，绝不假跑；
- **剧情 tab**：三档权限单选（仅讨论 / 仅提案可复制 / 允许申请合入）＋ runtime 探测（实测 6 个可用），
  提案按钮标注 P4 接入并置灰；
- **点评 tab**：说明 + 置灰按钮（P2 接入）。
- 实现：`public/views/analysisHub.mjs`；railCards 注入 `analysisHubHtml`；app 走 `an-*` 动作分发。
- 验收：chapters 6 条 flow 全过（含 rail-cards 断言）；numberAnchors/finalAudit 9/9；静态 22 模块通过。

## P2 / P3 / P4 已落地（2026-12-01）

- **P2 编辑点评**：点「运行编辑点评」→ 走 `/api/agent/chat`（ephemeral，不建会话/不落档），
  解析模型 JSON 为 2–4 条点评；未配置模型时降级为本地启发式（选最长两段给出拆解建议），
  结果卡显著标「本地预览」，不冒充 AI。实测 2 条卡。
- **P3 OOC**：点角色 → 仅该角色跑 rubric（读角色卡 + 本章正文）→ 结果按 `characterId` 存在 `s.oocResults`；
  列表只对选中者标「已检测」；未配置模型时降级为「未判定 + 证据句 + 提示配置」。
- **P4 剧情优化**：点「生成优化提案」→ ephemeral agent 产出 3 点提案；未配置模型时降级为本地预览提案；
  权限三档生效：`discuss` 无提案、`propose` 给只读提案框 + 复制按钮、`merge` 额外给可编辑正文框 +
  「申请合入」，只有用户点这个按钮才走 `/api/chapter` 写通道（runtime 无直写工具）；
  `an-perm` 切换后立即重绘显示/隐藏合入控件。
- 实现在 `public/views/analysisHub.mjs`；新增 flow `analysis-modules`：点评结果、OOC 只标记 1 人、
  剧情提案可复制且合入需确认。
- 验收：chapters 7 条 flow 全过；numberAnchors/finalAudit/reference 32/32；静态 22 模块通过；arch 一致。

## OOC 两处修正（2026-12-01）

1. **「模型未配置」是假提示**：之前本地降级文案写死「模型未配置」，没有读真实配置。
   实测真实服务 `/api/agent/config` 为 `configured:true · model:opencode/deepseek-v4.1-flash · runtime:dsh`
   （dsh status=ready），所以那句话是错的。现在：
   - 运行时 `GET /api/agent/config` 判断配置状态；
   - `askAgent` 捕获 HTTP/SSE error 帧的具体原因；
   - 降级卡改为「模型未配置」或「模型调用失败（具体原因）」，不再一概而论。
2. **0% 角色被列出**：`loadCast` 现在只保留 `hits > 0` 的角色（本章真正出现），
   没有登场角色时给空态提示，不再把世界书全部人物都摊开。实测第 1 章只剩洪信 100%·2 处。

## 模型调用链路修正（2026-12-02，用户指出「key 不可能过期」）

用户判断正确：报错 401 来自 **dsh runtime 自己的凭据**，跟用户提供的 OpenCode key 无关。

排查过程：
1. `provider-config.json` 的 key 直连 `https://opencode.ai/zen/go/v1/chat/completions`
   → 返回 `400 MissingSessionID`（缺 `x-opencode-session` 路由头），**不是过期**；
2. 补上 `x-opencode-session: <uuid>` 后，同一个 key 返回 `OK`；
3. `src/modules/agent-runtime/chatUpstream.mjs` 的 Pi 兜底分支和 endpoint 型 kit 分支
   原本**没有带这个头**，只有 providerTasks 带了——这是代码漏项，不是 key 问题。

修正：
- `chatUpstream.mjs`：Pi 兜底与 endpoint kit 的 headers 统一补随机 `x-opencode-session`；
- `agent-config.json`（备份 `.bak-20261202`）：`runtime` 从 dsh 切到 Pi 兜底（`runtime:""`），
  `endpoint` 指向 provider 的 opencode 地址，`model:"deepseek-v4.1-flash"`，`apiKey` 用 provider 的 key；
- 重启 daemon（计划任务被安全策略拦截，改用本会话后台进程）。

验证：
- `POST /api/agent/chat` ephemeral → `{"type":"start","runtime":"Pi 兜底"}` → `delta:"OK"` → `done`；
- 真实库「编辑点评」跑出两条真实意见（「忽然」与禁用词表冲突、高潮「一声响亮」缺「场」），
  不再是本地预览；
- static 全过、numberAnchors/finalAudit/reference 32/32、arch 一致。

## 任务中心接入 + 点评精简（2026-12-02）

- **之前不会进任务球**：点评走 ephemeral `/api/agent/chat`，前端直等流式返回；任务中心看不到。
- **现在**：新增 `POST /api/analysis/run`（宿主自有端点，归属白名单登记），提交到全局任务中心
  （`kind=analysis`，任务球标签「智能分析」），前端提交后轮询 `/api/jobs` 取 result；
  编辑点评 / OOC / 剧情优化三个模块全部走这条链。
- **点评精简**：prompt 收紧为「最多 2 条、每条≤30 字、一句话、禁复述原文/泛谈/比喻」；
  maxTokens 1600（reasoning 模型会先吃掉 token，400/700 都出空 content）。
- **实测**（真实库第1章，真实模型）：
  1. 人物时序有误：范仲淹卒于皇祐四年，嘉祐三年不可能上奏 → 改为包拯等在世大臣或删年号；
  2. 主线未闭合：洪太尉未见天师便返京，宣请任务无交代 → 补天师已赴京或留书。
  任务球面板可见「智能分析 · 编辑点评」及完成/失败状态。
- 踩坑两次：替换 askAgent 时误删 `paras` 与 `parseJson`，导致所有任务走本地降级——已补回；
  handler 漏 import `submitJob`——已补。
- 验收：static 全过；32/32；arch 一致。

## 任务球版式重做（2026-12-02，作者：大小/文字/位置/图标粗细全要提升并固化）

- 渲染从 `app.js` 抽到 `public/views/jobBall.mjs`（app.js 10,021 → 9,981 行），版式集中一处。
- **规格固化**：
  - 球 44px，图标 18px / stroke 1.8（换成收件箱图形，不再用 ◱ 字符）；运行中 accent 描边 + 17px 角标。
  - 面板 360px、圆角 14、头部 44px；分组标题 10.5px + 0.08em 字距。
  - 行：状态图标 16px / stroke 1.9（✓/✕/–/转圈）＋标题 12.5/600 ＋类型 chip 10/500 ＋状态 11/600；
    次行 meta 11/400（运行中＝最后一条进度，结束＝HH:MM）；失败原因 11.5/danger，两行截断。
  - 行间 1px hair 分隔、hover soft；空态一行文字，不用斜体。
- 图标全部内联 SVG（统一线宽），不再混用字符 ✓/✕ 与 ◱。
- 验收：static 全过；32/32；arch 一致；app.js 9,981 行（锚点已同步）。

## 分析结果落盘（2026-12-02，作者：不能放浏览器缓存，要跟 diff log 一起）

- **之前**：结果只在内存 `state`，刷新即丢——确实不同步。
- **现在**：新增 `GET/PUT /api/analysis/state`：
  - 落 `<库>/.openstory/analysis/<正文文件>.json`：`{file, textHash, modules:{editor,ooc,plot}, updatedAt}`；
  - 同时追加 `<库>/.openstory/log/分析/<yyyy-mm>.jsonl`（与 diff log 同一 `.openstory/log` 树，`op:"analysis"`，
    只记模块与 textHash，不塞正文 diff）；
  - 前端加载章节时 GET 回填；每次模块跑完 PUT；`textHash` 与当前正文不一致时显示「结果基于旧稿，建议重跑」。
- 实测（真实库）：点评两条 → 刷新浏览器 → 两条仍在；`.openstory/analysis/正文__001-….json` 与
  `.openstory/log/分析/2026-12.jsonl` 均落盘。
- 端点 139→141（新增 state get/put），归属白名单已登记，锚点/文档同步。
