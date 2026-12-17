# OS-310 · AQL Phase 2/3：技能路由器＋主编读稿回批＋8 例评测集与回归门

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 b4fd959；AQL Phase2/3：技能路由＋主编回批＋8 例与回归门）
来源：作者口径（2026-12-15，承 OS-309）——「继续」；既定口径「**默认**，token 和时间预算本身我不设限，但是如果陷入**雷霆思考**和**阈值反复打回重做**需要当做 bug 修复，允许，你可以试试 MinimaxM4，就用工作台里的 M4 安排就行」。规划底稿：[`docs/plan/artistic-quality-system.md`](../plan/artistic-quality-system.md) Phase 2/3。

## 一句话

让艺术质量环从「一轮注入＋一轮改稿」变成**可装配、可回批、可回归**的闭环：
写手不再永远拿固定 6 份摘录，而是按**体裁/阶段/题材**路由技法；写手交稿后**主编读整节出至多 3 条定点批注**，写手同会话只照批注改一次（无批注不动）；评测集从 3 例扩到 **8 例**，加 `eval.mjs` 批量评测与 `gate.mjs` **回归门**（改技能/提示词先过门）；顺手修真跑暴露的三处 bug（批注 JSON 夹裸换行被静默丢弃、写手节内自加「2、」「3、」小节号、AbortError 告警只打印「20」）。

## 架构与改动面

| 层 | 改动 | 落点 |
|---|---|---|
| 技能路由器 | 新 `routeSkills({catalog, stageKinds, genreTags, formatGenres, pinned, max})`：先按 `route-genres` 题材标签专精匹配（恐怖/惊悚/悬疑/无限流/密室解谜/规则怪谈、长篇/连载、爽文/打脸/升级流…），再看 `stage`（outline/draft/revise/writing）与格式体裁 `genres`（short-story/long-serial…）；**无 `stage` 的通用技能不进路由**（除非 `route-genres` 命中，避免和基础摘录重复）；`style-*` 与 `pinned` 不路由；只接受 `craft`/`review` 类。工作流 API 下发 `skillCatalog` 携带元数据 | `src/services/skills.mjs`、`src/api/handlers/workflow.mjs` |
| 路由落点 | 主编（`['outline']`）、写手（`['draft','revise']`）各自按上下文装配技能；透明包/`process.policy.{editor,writer}.routedSkills`/`process.agents.blueprint`/透明 md 写明「按体裁/阶段路由的可读技法」 | `src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs` |
| 主编读稿回批 | 定义新字段 `review: true | { annotations: 1–3, effort }`（**仅 `role:'writer'`**）；默认 S5 为 `review:{annotations:3, effort:'high'}`。草稿＋revise 之后主编（同一持久会话，`stageId:'S5.review'`，`maxTurns:4`）读整节终稿，输出 `{"notes":[{where,issue,fix}]}`（至多 N 条）；有批注才调 `S5.fix`（写手同会话，`maxTurns:8`）只按批注定点改，无批注**不调用**；失败保留原稿并 warn；`finalContent` 取定点修改后的文本并重算 review | `src/protocol/workflowSpec.mjs`、`src/modules/craft/defaultWorkflow.mjs`、`src/host/workflowRunner.mjs` |
| 批注容错解析 | `parseReviewNotes(raw, limit)`：严格 JSON → 去控制字符重试 → 逐条正则抠 `where/issue/fix`（截断也能救回完整条目）；`{"notes":[]}` 明确空批注；`limit=0` 不解析 | `src/host/workflowRunner.mjs` |
| 写手提示词修订 | 工作方式第 4 条（改稿轮后主编回批至多 3 条定点意见，只按批注改）；第 5 条明写「一节之内不要再分小标题或二级编号（不要出现「2、」「3、」独立成行）」；S4.8 提示词加「对账/算钱/旧账翻案，note 必须交代清账目关系：谁欠谁、每笔多少、凭证是什么、今天要办的新事」（回应 OS-309 裁判 confusion 旗标） | `src/host/workflowRunner.mjs`、`src/modules/craft/defaultWorkflow.mjs` |
| 透明包 v3 | `record.transparency.version=3`；每节 `editorReview{enabled,annotations,notes,applied,turns,fixTurns,error}`；`process.art.editorReview{enabled,sections,notes,sectionsFixed,turns,fixTurns}`；`process.agents.blueprint` 新增 `writerEditorReviewSections/Notes/Fixes`；md 新增「主编读稿回批（OS-310）：至多 N 条 · 实际 M 条 · **已按批注定点修改**/无批注」及逐条「位置｜问题｜改法」；audit 事件加「主编回批 N 条/改 M 节」 | `src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs` |
| 技能元数据 | 三个专精技能补 `route-genres`：`rule-horror-cold-prose`（恐怖/惊悚/悬疑/无限流/密室解谜/规则怪谈）、`prose-continuity-rules`（长篇/连载/网文连载/长篇小说）、`shuangwen-chapter-check`（爽文/打脸/升级流/长篇连载） | `skills/*/SKILL.md` |
| 评测集扩例 | 新建 5 个固定案例：`fu-zhen` 复诊（现言阴湿）· `tuan-gou` 团购接龙（末世弹幕）· `fen-jia` 分家账（年代换亲暴富）· `jing-pin` 岗位竞聘（上岸官场）· `lao-wu` 老屋夹墙（异兽迷城）；各带 S3/S3.5/S4 种子→共 **8 例**、覆盖 6 个文风包与现言/末世/年代/体制/惊悚题材 | `tools/quality-lab/cases/*.json` |
| 批量评测与回归门 | `eval.mjs`：逐案 `run-case` 真跑＋`scoreText` 裁判打分，汇总 `tmp/quality-lab/eval-<tag>.json`；`gate.mjs` 纯函数 `evaluateGate({baseline,candidate,rules})`：绝对底线 `minAverage 7.5 / minOverall 75`、相对基线跌幅 `maxAverageDrop 0.5 / maxOverallDrop 5`、`forbidNewFlags ['slop','purple','overwrought']`；未登记基线案例只查绝对底线；`baseline.json` 只登记已实测的 `jia-yan`（8.5/85，flags confusion）；README 写「改技能/提示词先过回归门」 | `tools/quality-lab/gate.mjs`、`eval.mjs`、`baseline.json`、`README.md` |
| 真跑暴露的 3 个 bug | ① 主编批注 JSON 字符串值夹原始换行 → 严格 JSON 失败、notes 被当空；② 写手节内自加「2、」「3、」小标题导致小节数 4（form 70）；③ S5 节失败告警把 DOMException AbortError 的数字码直接打印成「失败：20」，改为「模型调用超时/被中止（AbortError）」（**注意是单发 120s 上限中止后按 ADR 0004 缩目标重试，不是无限重写**） | `src/host/workflowRunner.mjs` |

## 契约变化（对下游可见的）

- 工作流定义：`review: true | { annotations: 1–3, effort: 'low'|'medium'|'high' }`，仅 `role:'writer'`；非 writer 报「review 只适用于 role:'writer' 的段（主编读稿回批针对写手交稿）」；缺省不启用回批。
- 主编回批是**额外模型阶段**（`S5.review` / `S5.fix` 仅作审计标签，不是定义里的独立段）。
- 写手系统提示新增 2 条硬规则（回批只改批注处、节内不许二级编号）。
- 透明包 `version=3`；新增 `editorReview` 字段与 md 段。
- 技能 frontmatter 新可选键 `route-genres`（数组或逗号分隔）；内置技能仍 39 个（只加元数据，不新增技能）。
- quality-lab 新增 `eval.mjs`/`gate.mjs`/`baseline.json` 与 5 个案例；仍不进运行时、不跑进 `npm test`。

## 验收记录

### ① 门禁

| 项 | 结果 |
|---|---|
| `npm test` | **1612 例 / 1609 过 / 0 挂 / 3 skipped**（OS-310 新增 6 例：`workflowSpec` review 字段校验 1、`skills` 技能路由器 1、`workflowRunner` 主编回批定向改/无批注不触发/容错解析/AbortError 告警 4；`workflowRunner` 单文件 39 例全绿） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/number-anchors.mjs --check` | ✓（1612 例／门禁 35／端点 167／`app.js` 9,240 行） |
| `node tools/arch-stats.mjs --check` | ✓（重新生成：协议 8,630 行、服务 2,109 行、内核件 19,243 行等） |
| `api-doc/build --check` / `arch-map --check` / `branch/policy --check` | ✓ / ✓ / ✓ |
| 回归门冒烟 | 通过态 exit 0；失败态正确报「均分较基线跌 0.7」「overall 跌 7」「新增负向旗标：slop」exit 1 |

### ② 真跑对比（家宴对账·默认链 S4.8＋S5·`deepseek-v4.1-flash`）

| 轮次 | 主编回批读数 | 结果 |
|---|---|---|
| `aql`（OS-309） | 无回批 | score 82（form 100/craft 80）；裁判 **8.5 / 85**，flags `confusion` |
| `aql2`（OS-310 首跑） | **notes=0**（`process.art.editorReview {notes:0,sectionsFixed:0,turns:2,fixTurns:0}`），实际主编已写 2 条批注在 reasoning 输出里但 JSON 含裸换行解析失败被静默丢弃；正文小节号 1、2、3、2 → 小节数 4/目标 1–2，form **70** | 耗时 16 分 51 秒；`status=done` passed 2/2、score 72.7；裁判 **8.32 / 83**，flags `confusion` |
| `aql3`（修复后） | `process.art.editorReview {enabled:true,sections:2,notes:3,sectionsFixed:1,turns:2,fixTurns:2}`；`blueprint.writerEditorReviewSections=2 / Notes=3 / Fixes=1`；第 1 节 **3 条批注**全解析（转场「鱼唇一开一合」像鱼真的在动且未点明哪个词、拍 2 挑刺筷子/手混用、抽油烟机与母亲知情矛盾），写手同会话定点修改 2 轮；第 2 节 **0 条批注**不触发修改 | 耗时 26 分 05 秒（含 1 次 S5 第 2 节第 1 次单发 120s 中止→缩目标重试成功）；`status=done` passed 2/2、summary `{form:92, craft:70, score:72.2}`（craft 70 注「字数 1552（目标 1600–2000）」）；audit `ok:true findings:[]`；feel 100%、改稿 2/2；路由：写手 `['craft-tool-tuning']`、主编 `['knowledge-pack-router','pattern-design-method']`；透明 md 有回批行与逐条批注行 |

**aql3 正文**：1883 字（CJK 1552）、35 段、段均 44.3 字、对话占比 11.6%、句均 19.9 字；小节号恢复为「1、」「2、」（透明包逐节 944 字 / 863 字）。

### ③ 离线裁判（MiniMax M4，`reasoning_effort=low`）

- **aql3 单稿**（`tmp/quality-lab/20261215143941-score.json`）：均分 **8.48 / overall 84**；分维 voice 8.6、emotion 8.5、imagery 8.7、prose 8.5、**craft 8.1**；**负向旗标：无**。
- 与 aql2（8.32 / 83，flags `confusion`）比：均分 +0.16、craft 7.4→8.1、**confusion 旗标清除**；与 OS-309 aql（8.5 / 85，flags `confusion`）比：均分基本持平（-0.02），但 craft 7.7→8.1、旗标从 `confusion` 变无——事实链交代问题被 S4.8 note 规则＋主编回批一起消掉。
- 裁判总评：叙述者「挪半寸、添平不添满、把鱼刺码齐」同时写出克制、照料与不肯失序的强硬；母亲先施压、后替女儿立规矩转折由鱼腹肉/搁筷/压低声音垫出；鱼、账本、借条、收据、牛奶形成物证回收链。主要损耗是**证据信息重复**、个别动作略显设计、母亲立场转变稍快（留下轮）。
- 回归门基线仍只登记 `jia-yan`（8.5/85，flags `confusion`）；aql3 相对基线均分 8.48（跌 0.02，在 `maxAverageDrop 0.5` 内）、overall 84（跌 1，在 5 内）、无新增负向旗标 → **应过门**。新基线待下一轮评测全例跑过后再人工回写，不在本次提交里给自己发通行证。

### ④ 偏离报备

1. `review` 用「主编同一持久会话追加读稿回执」而不是新起主编；第 1 节读稿 1 轮＋定点修改 2 轮（工具循环内多步），不是多次重开。
2. 回批只改语言质感与局部事实连贯（批注明确指出哪里矛盾/缺什么），不新增情节；第 2 节无批注不调用 fix（不为了改而改）。
3. `parseReviewNotes` 的兜底是**容错解析**不是放宽契约：严格 JSON 为主，失败才去控制字符/正则抠条目；空 `notes` 仍返回空。
4. 写手「禁节内二级编号」写进系统提示第 5 条，同时在分节落盘处仍剥掉模型自带的小节号再统一补「k、」（双保险，不改结构）。
5. 技能路由收紧为「无 `stage` 声明的通用技能不进路由（除非 `route-genres` 命中）」，避免 `continuity-check`、`de-ai-writing` 等被重复塞进上下文；路由上限默认 3。
6. AbortError 告警文案修复不改变重试/预算口径：单发中止仍按 ADR 0004 缩目标重试一次，第二次拿不到才跳过本节。
7. 规划 Phase 3 里的 **rubric 库按体裁沉淀**、**probes/rubric 复用到 chapter-rewrite 与编辑点评面板**、**8 例全量批量回归**未在本单（只对 `jia-yan` 做了 aql1/aql2/aql3 纵向对比，`eval.mjs` 已可用），留下轮。

## 未闭环（如实记）

- aql3 正文 CJK 1552 字，低于目标 1600–2000（craft 70 的 notes 明示）；虽裁判 craft 8.1 不低，字数仍是可量化缺口——下轮在 S5 起草/改稿回执里把目标字数余量说清或让续节时补足。
- 裁判点出「证据信息重复」——两张凭证（借条与收据）在前后被复述，留下轮在主编单或写手改稿回执里提示「同一凭证第二次出场只给反应不重抄内容」。
- `writer.systemPrompt` 在透明包只截前 1600 字（`workflowAgents` 既有口径），新增的工作方式第 4/5 条在截断之后，透明 md 看不到全文；是否放宽截断或单独列「本单新规则」待定。
