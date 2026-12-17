# OS-299 · 全链独立运行：作者只给灵感，剩下交给 workflow

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 78dcdb2；S5 写前取契约／写后复核＋编排态瘦身＋S6 form 修正）

日期：2026-12-14。分支：`develop`。来源：作者原话——「用户作者除了一开始提供一些选题故事灵感之外，
后续的全部交由 agent workflow 独立运行」。

## 为什么要开这张单

这条要求听起来已经满足了（面板一直只有「想法／人物名／梗」三个输入框），但**读数在骗人**：

| 现象 | 实况 | 后果 |
|---|---|---|
| S5 的 `craft` 分恒为 0 | 编排器从不取 `prose.render` 契约、也不跑 `checkRender` | 「独立跑完」的稿子没有任何内容/文风读数，作者只能通读一遍才发现跑偏 |
| S6 的 `form` 分恒为 0 | `formScore('S6')` 只认 `archive.ref`，而模型给的是 `{archive:"一句话"}` | 归档段永远 `degraded`，degraded 名单里有假阳性 |
| 编排态里存正文全文 | `record.stages[].output.text` 复制了整篇（实测一条记录 56,891 字节） | 违反 ADR ⑤「编排态只存分数＋引用＋hash」；记录随稿子线性膨胀，`/api/workflow` 每次轮询都在搬全文 |

三条都不是「功能没做」，是**做完了但读数是假的**。一个假读数的自动化流程，比没有自动化更危险：
作者会以为它跑对了。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | S5 写前取契约、写后复核 | `workflowRunner.mjs` 的 `buildContract`／`checkBody` | `contract:true` 的段：`findBeats(record)` → `buildRenderContract({beats, style})`，提示词里追加契约 `.prompt`；正文写完跑 `checkRender`，结果进 `outputs.check` |
| 2 | 契约读数进打分 | `src/modules/craft/workflow.mjs` | `craftScore('S5')` 吃 `outputs.check.content.coverage`（60%）＋文风逐条（40%）；拿不到读数时 notes 点名「没有内容兑现读数（代理判定）」 |
| 3 | 编排态瘦身 | `workflowRunner.mjs` 的 `slimOutput` | 正文只留 `textPreview`（前 200 字）＋`textChars`；全文只在 `正文/` |
| 4 | S6 形式分修假 0 | `workflow.mjs` 的 `formScore('S6')` | 字符串 `archive` 与 `{ref}` 两种都算「有交代」 |
| 5 | `summarizeRun` 认阶段表与 `scored` | `workflow.mjs` | 阶段总数由定义传入；`score.scored===false` 的段只算跑过、不进均值；新增 `qualified` 区分「跑完」与「达标」 |
| 6 | 落盘失败留痕 | `workflowRunner.mjs` | S3/S4 写故事源失败 → `warn` 事件（「下游读不到这一层」），不许当没发生 |
| 7 | 用例 | `test/workflowRunner.test.mjs` 追加 3 例 | S5 有 check 读数且 craft>0／record 不含正文后半截／S6 form=100 且不 degraded |

## 关键设计判断

1. **契约取不到就如实记一句，不假装有**：没有拍表 → 「本次不施加内容锁」；`prose.render` 不可用 →
   「本次不施加契约」；文风限值取不到 → 「只施加内容锁」。三种都进 `warn` 事件，作者在面板上看得到。
2. **`checkRender` 的性质要原样带回**：它是**锚点代理判定**（`judgment:'anchor-proxy'`），
   只核物证有没有落到正文，不校验位置与顺序。这与 KNOWN-GAPS **G11** 是同一件事，
   本单不消除该限制，只保证「报告不会把这层判定说成别的」。
3. **预览固定 200 字**：够人认出是哪一稿，又不构成第二真源。判据写成「正文第 200 字之后
   一个字都不许进编排态」（换行转义先拉平再比），比「记录不许变大」更结实。
4. **`record.attempt` 区分「同一次起跑」与「重新起跑」**：同一轮里自修可以重跑未达标段；
   换一次起跑就不该反复重写已有正文。
5. **`scored===false` 不进均值**：自定义阶段没有打分口径，强行算 0 分会让总分被拉低——
   那是拿「没量」当「量出来是 0」。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | S5 有 `check` 读数、`judgment==='anchor-proxy'`、craft>0 | 通过 | `workflowRunner.test.mjs`「OS-299 S5」 |
| A2 | 契约真的喂进提示词（ts 事件里有 `S5` form/craft 读数，不再出现「没有内容兑现读数」原话） | 通过 | 同上 |
| A3 | 编排态不含正文后半截，预览正好 200 字 | 通过 | 「OS-300 record」例（拉平换行转义后全盘扫描） |
| A4 | S6 `form===100`、不进 `degradedStages` | 通过 | 「OS-300 S6」例 |
| A5 | 七段全过时 `summary.passed===7`、`done===true` | 通过 | 原有第 1 例仍绿（回归） |
| A6 | 死线不可达照旧只标 degraded、不拦路（ADR 0004 未被本轮改动破坏） | 通过 | 原有第 2 例仍绿 |
| A7 | tokenBudget 用尽仍 `partial` 不失败 | 通过 | 原有第 5 例仍绿 |

## 未做（不许当已完成）

- **没有真模型全链跑通**：本轮全部是 stub llm 的编排验证。真跑受 **V10（`runTextOnce` 不读系统代理）**
  阻塞——本机必须手动带 `HTTPS_PROXY` 起 daemon 才出网，本轮未改 agent-runtime（不属本单范围）；
- **章名仍取 `characters[0]`**：会生成 `002-我.md` 这类文件名，未改（待裁定）；
- **`dialogueRatio` 只认全角双引号**（G12）：`「」` 写法的稿子会被系统性判失败，未改；
- 面板没有「跑完自动打开正文」的跳转；`S5` 归档后不生成阅读入口。

## 门禁（收尾实跑）

同 OS-297：`npm test` 1502／1499 过／3 跳过／0 挂 · `acceptance` 35/0/0 ·
`number-anchors --check` ✓ · `arch:check`／`api:doc:check`／`arch:map:check`／`branch:check` 全 ✓。

## 待作者裁定

1. **章名取 `characters[0]`** 生成 `002-我.md`——要不要改成取想法里的名词／让 S0 产一个标题？
2. **V10（代理）** 要不要单独开单修 `runTextOnce`？不修的话「独立运行」在本机仍然要人先设环境变量。
3. **V11（本单新增）**：`slimOutput` 改变了 `record.stages[].output` 的形状——老记录里若有代码
   直接读 `output.text` 全文（面板不读，已核；MCP 不读），会拿到 `undefined`。历史记录不兼容，
   需不需要一次性兼容读（`output.text ?? output.textPreview`）还是就这样往前看？
