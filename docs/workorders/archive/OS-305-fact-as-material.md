# OS-305 · fact 是素材不是锁：渲染契约默认 `reference`，工具链副作用收口

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 b1cb055；渲染契约默认 reference＋checkRender 改读数）
日期：2026-12-15。分支：`develop`。来源：作者 2026-12-15 诊断——

> 「原则上，**fact 只是一个可量化的高级细纲，并不是约束故事发展和撰写的枷锁**。」
> 「再检查一下这个流程的缺口……基于这个要点，把工具链的补全再盘点一下，避免 fact 相关的工具起到副作用。」
> 「我午睡了，你自己执行，可以给我两组测试用例，对比直出和工作流的文笔。」

对应问题：`src/modules/prose/render.mjs` 的渲染契约把「事实」写成了**锁**——`promptOf()` 写「你只负责语言，不负责情节……不许新增事件，不许改动人物关系，不许解释情节」「【内容锁（唯一允许写的东西）】」，`checkRender` 又把 `minPropCoverage 0.6` 当硬门槛，不达标 `ok:false`。作者定了方向：默认改为「素材可改写」（`mode:'reference'`），`lock` 保留为显式纯滤镜；并要全链盘点「fact 相关工具起到副作用」的缺口。

## 口径（作者裁定）

1. **默认 `mode:'reference'`**：素材是可量化的高级细纲——用不用、怎么改写、详略顺序由写手定；可以补细节、补对白、写人物判断；**只不许新造关键事实**（金额、人物关系、事件结果）。
2. **`lock` 是显式选项**：旧文案逐字保留（「你只负责语言」「【内容锁（唯一允许写的东西）】」），旧判据（覆盖率不足／文风偏离进 `failures`）保留。
3. **`checkRender` 改为读数**：`readings`（覆盖率／素材用到率／未用到拍／照抄率 `copyRatio`／改写保留度 `anchorRetention`／段句读数）、`suspicion`（可疑新造金额＋素材外数字）。`reference` 下**唯一失败判据**＝「可疑新造金额（素材里没有这笔钱）」，覆盖率不足与文风偏离只进 `notes`。
4. **`locked` → `materials`**：契约内容字段改名 `materials`，`locked` 保留为只读兼容别名；旧契约没有 `mode` 按 `lock` 判（同一输入同一结论）。
5. **三处待拍全部按推荐采纳**：reference 下可疑新造金额硬失败；默认 reference 同时保留 `lock` 显式；拍表加人物原话 `lines` 字段。

## 施工清单

| 面 | 改动 | 位置 |
|---|---|---|
| 契约核心 | `RENDER_MODES`／`RENDER_MODE_DEFAULT='reference'`；`modeOf` 非法抛 `TypeError`；`materialOf` 保真（`who/chars/lines/flashback/payoff/firstMention/cost` 不丢）；`promptOf` 两套文案（reference「素材（可改写）」／lock 旧文案逐字）；`checkRender` 返回 `mode/ok/readings/suspicion/failures/notes/content.readings/suspicion`；金额启发式 `AMOUNT_RE`＋`cnToNumber` 口语省略；`copyRatio`／`anchorRetention`（n-gram 覆盖，不看数字命中）；`suspicionOf` 查素材外金额；`metricsOf` 注入 `measure` | `src/modules/prose/render.mjs` |
| 能力句柄 | `prose.render` 追加 `RENDER_MODES`／`RENDER_MODE_DEFAULT`（经 `Object.freeze` 值成员导出） | `src/modules/prose/index.mjs` |
| 契约层 | `proseRender.request.body` 新增 `mode: 'string?'`（取值 `reference`／`lock`，非法不回落） | `src/api/contracts/chapters.mjs` |
| handler | `proseRender`：`mode` 校验（400 `INVALID_ENTRY`）；从故事源兜底认**两种条目形状**（旧 `type==='plot'` 的 `title/summary`；新 planEntries 的 `name` 去「第 N 拍·」前缀、`prop/cost/chars/lines/who/flashback/payoff/readerCognition.firstMention` 读回，`fact` 行截「物证：」兜底）；**多本事实书未给 `bookId` → 400 点名书 id 列表，不静默合并拍表**；给了 `bookId` 过滤不到 → 400「故事源里没有这本书」 | `src/modules/chapters/handlers.mjs` |
| fact 拍表 | `buildPlotPlanEntries`：条目结构化字段新增 `prop/cost/chars/lines`；`fact` 行追加「原话：…」；schema 新增 `validatePlotMaterials`（校验 `prop`/`chars`/`lines` 形状） | `src/modules/fact/fact/planEntries.mjs`／`domain/schema.js` |
| 故事源兜底 | `factFileStore.summaryOf` 认 `entry.fact`（plot 条目摘要不再恒空） | `src/modules/fact/fact/factFileStore.mjs` |
| workflow 定义 | `contract: true`（默认 reference）或 `{mode:'reference'\|'lock'}`；非法 mode 直接报错；`STEP_USE_NOTES['prose.render']` 改新口径 | `src/protocol/workflowSpec.mjs` |
| 编排器 | `contractModeOf(stage)`／`buildContract(mode)` 透传 mode 给 `buildRenderContract`；无拍表／`prose.render` 不可用如实记 `warn` 不假装施加 | `src/host/workflowRunner.mjs` |
| 步骤段 | `prose.render` 步骤读 `args.mode` 透传（缺省不传＝reference） | `src/host/workflowSteps.mjs` |
| S5 打分 | `craftScore('S5')`：`reference` 下 `usedRatio*25 + (1-copyRatio)*15 + styleOk*60`（照抄率越高越扣分）；`lock`/旧 check 保留 `coverage*60 + styleOk*40`；无文风限值时注明文风分 0 | `src/modules/craft/workflow.mjs` |
| MCP | `openstory_prose_render` 描述／`inputSchema` 新增 `mode` enum（`reference`/`lock`），`beats` 说明补 `who/chars/lines/flashback/payoff`，run 透传 `body.mode` | `src/host/mcp.mjs` |
| 文档 | `docs/mcp/novel.md` 工具表行与「渲染契约（素材，不是枷锁）」节改写；`docs/API.md`／`api.json` 重算 | `docs/mcp/novel.md`／生成物 |
| 用例 | 新增/改写见下 | `test/proseRender.test.mjs`（20 例）／`test/proseRenderEndpoint.test.mjs`（9 例）／`test/workflowSpec.test.mjs`（+2）／`test/workflowRunner.test.mjs`（+2）／`test/plotPlanEntries.test.mjs`（+2） |

## 验收记录

### ① 门禁（2026-12-15）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1582 例 / 1579 过 / 0 挂 / 3 skipped**（首轮 1 例 `dshBridge` 并行抖动「write after end」，单独复跑 16/16 过、全量复跑 0 挂） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/arch-stats.mjs --check` | ✓（生成段 53 行数据一致） |
| `node tools/api-doc/build.mjs --check` | ✓（167 端点 / 23 模块） |
| `node tools/arch-map/build.mjs --check` | ✓ |
| `node tools/branch/policy.mjs` | ✓（施工面 5/5、面向用户文档 5/5、23/23 manifest 登记） |
| `node tools/number-anchors.mjs --check` | ✓（1582 例／门禁 35／端点 167／app.js 9,240 行） |

### ② 新增/改写用例要点

- `test/proseRender.test.mjs`（**20 例**）：默认 reference（`locked` 是 `materials` 别名、`rules.contentIsFixed:false`）；lock 保留旧规则；mode 非法抛错；素材保真（`who/chars/lines/flashback/payoff/firstMention` 进 materials 与 prompt）；reference 提示词无「唯一允许写／不许新增事件」，lock 提示词逐字；reference check 的 `ok`＋`readings`；未用到的拍不失败（lock 下失败）；文风偏离只进 `notes`（lock 进 `failures`）；可疑新造金额失败（十万块）＋等价写法（8.6 万元）不报＋「一块」不误报；`copyRatio` 1/0、`anchorRetention<1`；无物证不误判；引号串为准；旧无 mode 契约按 lock；纯度（render.mjs 零 I/O）；G11 代理判定标注。
- `test/proseRenderEndpoint.test.mjs`（**9 例**）：真 daemon＋临时库（旧 shape 与新 planEntries 两种 plot 条目）；默认 reference；给 text 回 readings/suspicion/metrics；`mode:'lock'`；`mode` 非法 400；`styleLimits` 退路；不存在 styleId 400；兜底旧形状；兜底新形状读回 `prop/lines/who`（coverage 1、无嫌疑金额）；代理判定标注。
- `test/workflowSpec.test.mjs`（**14 例**）：`contract:{mode:'lock'}`、`{}` 归一 reference、非法 mode、非法 shape 报错；`STEP_USE_NOTES['prose.render']` 含 mode/reference/lock/素材可改写。
- `test/workflowRunner.test.mjs`（**23 例**）：默认 S5 提示含「【素材（可改写）】」且不含「唯一允许写／不许新增事件」、`check.mode==='reference'` 有 readings；显式 `contract:{mode:'lock'}` 时提示含「【内容锁（唯一允许写的东西）】」「不许新增事件」。
- `test/plotPlanEntries.test.mjs`（**11 例**）：`lines/prop/cost/chars` 结构化落条目、`fact` 行含「原话：…」、坏原话过滤、schema 坏形状拒收（`PLOT_PROP_TYPE`/`PLOT_CHARS_TYPE`/`PLOT_LINES_SHAPE`/`PLOT_LINE_TEXT`/`PLOT_LINE_WHO`）。

### ③ 偏离说明（必须向作者报备）

1. **schema 只校验 `prop/chars/lines`**：`who` 与 `cost` 不校验——OS-135 旧夹具用 `who: ['沈岚']`（数组）且 `cost` 形状不一，加严会把既有导入用例打红；已记录为放宽项。
2. **`factFileStore.summaryOf` 追加认 `entry.fact`**：否则新 plot 条目摘要恒空，proseRender 兜底读不到物证。
3. **多本事实书未给 `bookId` 的兜底从「静默合并」改为 400**：点名书 id 列表；已有测试按单库/带 `bookId` 修正。
4. **S5 打分在 reference 下不再用 coverage 乘分**：改为 `usedRatio*25 + (1-copyRatio)*15 + styleOk*60`——否则覆盖率仍变相是门槛，与「素材不是锁」矛盾。
5. `docs/number-anchors.json` 的「测试文件」锚未变（新增用例并进既有文件）。

### ④ 真跑对照：两组「直出 vs 工作流」（隔离 daemon＋真 provider `deepseek-v4.1-flash`）

脚本：`tmp/os305-ab/run.mjs`（临时 `LOCALAPPDATA`＋临时库，端口随机，不碰 8807 与作者真库）；
结果：`tmp/os305-ab/run-20261215043531/result.json`・全文与读数表 `report.md`。

**口径**：每组同一份 6 拍素材（含 `who/prop/cost/lines/flashback/payoff`）。
- **直出**：把素材原文（同契约的「【素材（可改写）】」块）＋同一文风限值的文字描述直接丢给模型，单发写一节（请求约 1800 字，第一人称）；无契约、无分节。
- **工作流**：隔离 daemon 上 `POST /api/workflow/definitions` 存 `ab-s5` 定义（只含 S5 一段：`sections:2`、`contract:true` 默认 reference、提示词为默认 S5 原文），种 S4 拍表后用 `POST /api/workflow/start`（`resume:true`）真跑；正文从 `正文/001-未命名.md`／`002-未命名.md` 读回。
- 两边用同一 `POST /api/prose/render`（带 text）取 `check` 读数，另跑 `measure`／`runStyleCheck`／`readabilityCheck`。

| 读数 | A 直出 | A 工作流 | B 直出 | B 工作流 |
|---|---|---|---|---|
| 字数 | 2936 | 1332 | 1658 | 1308 |
| 段落数 / 段均字 | 13 / 225.8 | 100 / 13.3 | 8 / 207.3 | 96 / 13.6 |
| 句均字 | 27.7 | 12.3 | 53.5 | 9.7 |
| 对话占比（字符） | 0.2% | 5.3% | 14.1% | 25.1% |
| 短句占比（≤15） | 13.2% | 79.6% | 9.7% | 88.1% |
| 素材用到率 `usedRatio` | 100% | 67%（未用 4、6 拍） | 100% | 100% |
| 照抄率 `copyRatio` | 17% | 0% | 0% | 0% |
| 改写保留度 `anchorRetention` | 0.56 | 0.37 | 0.42 | 0.56 |
| 可疑新造金额 | 无 | 无（首跑误报「四角」，已修，见下） | 无 | 无 |
| `check.ok` | true | true | true | true |
| 文风 F / S / pass | 0.33 / 0 / false | 0.67 / 1 / **true** | 0.80 / 0 / false | 0 / 0 / false |
| 文风未达标项 | 句均、短句、对话、段均 4 项全败 | 句均 12.3（差 0.7）、对话 5.3% | 仅对话 14.1% | 5 项全败 |
| 可读性闸 passed/5 | 5 | 2 | 3 | 2 |

对照文风包：A＝`style-wangbuliao-baiyue`（句均 13–26／短句≥40／对话 22–38／段均≤28／逗号≥45 千字）；
B＝`style-rejinzhi`（句均≥23／长句≥7／对话≥28／段均≥26／逗号≥45 千字）。

**真跑暴露的三件事**

1. **误报已修**：A 工作流稿「封皮磨白，四角翘起」被「可疑新造金额」判 `四角`（角＝角落，不是钱）→ `check.ok:false`。
   修：`AMOUNT_RE` 的角单位加「角钱」写法（`四角钱`照抓），`isAmbiguousAmount` 把「单个数字＋角」按角落放行；
   补断言于 `test/proseRender.test.mjs`。`result.json` 里首跑 check 已保留在 `firstRunCheck`，修复后同一批正文重算为 `check.ok:true`。
2. **S5 固定指令与文风限值相冲**：默认 S5 提示词写死「正文段落要短，一段最多两句；长句拆开」＋分节指令「一段不超过 40 字」，
   遇到要求长段长句的文风（B `style-rejinzhi` 段均≥26／句均≥23）时，工作流稿全按短段短句写，5 项文风限值全败；
   直出没有这条固定指令、按文风描述写，5 项中 4 项达标。**建议另立口径**：`style.limits` 与 S5 写法指令谁优先（或由定义/文风包给写法提示）。
3. **reference 素材契约下工作流不缺素材、不卡覆盖率**：两组 `check.ok` 均 true，无未用拍失败（A 未用 4、6 拍只进 notes）；
   素材用到率 A 67%／B 100%，照抄率 0%，改写保留度 0.37–0.56 —— 素材被真改写而不是照抄。

## 后续（不在本单）

1. 正文工作台「拿契约／复核」手动按钮（G10 剩余项）仍待立单。
2. **S5 固定写法指令与 `style.limits` 冲突**（真跑发现②）：默认 S5 提示词写死「段落要短、长句拆开」，遇长句长段文风时 5 项限值全败——待作者定口径（限值优先／由文风包出写法提示／只在无文风时用默认写法）。
3. 两组对照全文交作者盲评（`tmp/os305-ab/run-20261215043531/report.md`），再定是否调 `reference` 文案或 S5 打分权重。
4. OS-297～305 何时合 `main` 待作者裁定。
