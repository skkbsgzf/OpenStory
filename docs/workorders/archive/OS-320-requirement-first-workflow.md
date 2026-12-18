# OS-320 · 创作需求体系重整：不设阈值、正向传递、占位符需求模板、逐节交付（批次）

**状态：已验收**（批次总单；子单 OS-320a～e 全部验收通过，验收面均为 agentic；2026-12-18 主 agent 复核＋终局真跑）
来源：作者 2026-12-18 口径原文——
> 「原则上，写的时候，不卡阈值，不设限制，所有需求尽可能用正向描述传递。很多你自以为有意义的检测项，对我来说，一眼可以分辨，你只需要保证创作效率和流程尽可能好，需求不丢，遵循度达标即可。
> 特别是字数约束，我从未要求，没有任何意义。
> 另外，你现在需求前后打架的情况太多，原则上，需求本身的格式你有没有设计过，这个地方得是占位符，而且书写本来也是一小段一小段的，不存在一个提示词写完全文。一定是agent一小节一小节交付下去的。」

> 上一轮（2026-12-18 短篇真跑复诊）已定性：`toolResultLimit=1600` 全局截断把主编单/拍表/知识库要点/`check_draft` 的 lint、repeat、rubric 全切掉（写手实际只看得到 intent 开头）；S4.5 首现闸拿「带描述的 cast.name」精确比名误报、S5.4 闸拿不到被截掉的 `planSteps`；`seeded.input = input` 覆盖原输入、续跑时透明包/轨迹全空；`voice.md:3`「句子短」与 quality-lab brief「短句为主」、style 包的「复刻纪律」数字把写手逼成短句；13 段里没有真正的选题与人格分析；S0–S3.5 的形式分/craft 分只是在数「字段有没有」「长度够不够」。**这一批只做一件事：需求以模板＋占位符的形式逐节下发、不丢；去掉阈值与自造检测；补齐选题与人格分析。**

---

## 0. 总口径（四条，所有子单都认）

1. **不卡阈值、不设限制**：写作链里没有字数、小节数、句长、段均、对话占比的「目标／下限／上限」式打分；`wordsMin/wordsMax/sectionsMin/sectionsMax/formTarget/craftTarget/formWeight` 及 `form/craft/degraded/qualified` 这套门面分一律退场。运行时预算（`tokenBudget`／`deadlineMs`／`maxAttempts`／`maxRounds`）是成本保护，不是创作阈值，保留。
2. **所有需求用正向描述传递**：写「要什么、怎么做」（要动词、要物象、要落在哪个手势上），不写「不许／不得／不要／禁止／绝不」的禁令清单；prompt、技能正文、人格声音卡同一口径。
3. **需求不丢**：作者输入 → 主编单（`intent/arc/voice/plan/beats/rubric/motifs/knowledge`）→ 写手每节 → 正文，每一层都是同一条需求的切片；**工具结果不再全局截断**、不折叠；续跑不覆盖输入、不丢透明包与轨迹。
4. **书写一小节一小节交付**：需求本身有格式（模板＋占位符，`{{part}}`／`{{from}}`／`{{order}}`／…）；只有「第 k/N 节」这一小块需求进本节的会话，一节一个 subagent 交付；永远不存在「一条提示词写完全文」。
5. **除上述外只保四样**：创作效率、流程顺畅、需求不丢、遵循度达标。其余自造检测项（字数、句长、段均、对话占比、碎段率…）删除或降级为不带成败的读数；遵循度＝主编定下的需求在逐节交付里被照做。

---

## 1. 问题盘点（2026-12-18 实读，行号以符号名为准）

| # | 位置 | 现状 | 子单 |
|---|---|---|---|
| A1 | `src/host/workflowAgents.mjs:74,145,272` `truncateToolResult`／`runAgentSession` `toolResultLimit=1600`；`:83` `foldOldToolResults`；`workflowRunner` 各处 `runAgentSession` 调用不传限值 | 单条工具结果从尾部切 1600 字：`read_editor_order` 14,225 字只留前面 intent 开头；`check_draft` 4.4–5.3KB 的 lint/repeat/rubric 被切；`read_story_facts` 9,774–10,002 字的 planSteps 被切；`read_style_reference` 2,424 字被切。会话结束还把最近 6 条以外的 tool 消息折成一行 | OS-320a |
| A2 | `src/host/workflowRunner.mjs:1108-1133` `read_editor_order` 返回整份 `order` | 写手一节要吞整份 12 拍主编单，没有任何「本节切片」投影 | OS-320a |
| A3 | `src/host/workflowRunner.mjs:239-246,1307-1310,1659` `sectionBrief`／delegation／`perSection` | 委派字符串临时拼；`参考约 X 个汉字（全篇目标 X–Y）` 硬写；`targetChars` 计算用 `wordsMin/wordsMax` | OS-320a／b |
| A4 | `src/modules/craft/workflow.mjs:47-65,136-246,249-366,368-389,421-444` | `formScore`/`craftScore`/`totalScore`/`scoreStage`/`summarizeRun` 用字数、小节数、字段长度算 0–100；`degraded`/`qualified` 当门面分；`formWeight 0.1`。作者口径「从未要求字数，无数值意义」 | OS-320b |
| A5 | `src/modules/craft/defaultWorkflow.mjs:27-39,40-238` `thresholds`＋13 段 prompt | prompt 全是「≥60 字」「≥10 字」「150–300 字」「2–4 句」「3 条」「至少…」「不许…」「不得…」「禁止…」；`S0–S3.5` 要模型吐 JSON 字段、打字段分 | OS-320b |
| A6 | `personas/xiaoman/voice.md:3`「句子短，形容词少；靠动词和名词立住」；`tools/quality-lab/cases/fu-zhen.json:19-20`、`lao-wu.json:19-20`、`tuan-gou.json:19`「短句为主」；`skills/style-*/SKILL.md`「复刻纪律」数字目标（如 `style-wangbuliao-baiyue/SKILL.md:20-21,69`） | 作者从未要求写短句；这些是 agent 自造的约束（OS-317 声音卡 / OS-314 评测样例 / OS-22d 文风包），与 `story-master-writer`「主谓宾清楚、段落是节奏单位」打架 | OS-320b |
| A7 | `src/api/handlers/workflow.mjs:521` `seeded.input = input`；`workflowRunner.mjs:2370-2440` 透明包只在正常走完时组装 | 续跑时 handler 先 `seeded.input = input` 覆盖原输入（真跑 resume 后 `record.input.idea` 变成 `'resume'`、`characters:[]`、`style:''`）；deadline 停在 partial 时 transparent 根本没写；续跑后 `transparency.writer.sections` 为空、`persona.calls=[]`、`editor` 全 0 —— 前一次运行的产物轨迹全丢 | OS-320d |
| A8 | `src/modules/craft/v4gates.mjs:175-223` `firstMentionReport` 用 `cast` 精确包含人名（S3 `cast[].name` 被写成「方慧（主角／她，34 岁…）」）＋首拍代词启发式；`workflowRunner.mjs:1936-1980` 闸段 | S4.5 真跑误报 6 条；闸 `ok:false` 只写 `gate.ok`，不计 `passed` 也不回流，流程照 `done`（"假 gates"）；内容闸按 issue 数扣 craft 分 | OS-320b |
| A9 | `src/modules/craft/workflow.mjs:460+` `auditProcess`；`defaultWorkflow` 中 S0–S3.5 | S0 读者体验→S4 拍表全是「按 JSON 字段存在打分」；没有真正的选题阶段（读者、角度、为什么讲这件事）；主编写 intent 之前从不调用人格工具（`persona.calls=[]`，「人格分析」缺位） | OS-320c |
| A10 | `public/views/workflowViews.mjs:53,61,105,111`；`workflowRunner.mjs:2159`；`docs/API.md:233` | 面板到处显示 `form X · craft Y`、「死线未达标」「degraded」「字数与标点是软指标（占 10%）」——已是作者否定的口径 | OS-320b |
| A11 | `src/host/workflowRunner.mjs:1060-1066` writer 系统「工作方式」硬规矩 1–8 条、`defaultWorkflow.mjs` S5 prompt 等 | 条目化禁令与命令式重复叠加，加上 `read_editor_order` 截断，prompt 于模型而言是「禁令打架」而非「需求」 | OS-320b |

---

## 2. 子单 OS-320a · 需求模板（占位符）＋逐节交付＋工具结果按合同投影（验收面：agentic）

依赖：无。**必须最先做**（后面的正向化改到这批的模板上）。

允许改动面（allow）：
- `src/protocol/workflowRequirement.mjs`（新，纯函数零 I/O）＋`src/protocol/README.md`（登记）
- `src/host/workflowAgents.mjs`（默认截断/折叠退场）
- `src/host/workflowRunner.mjs`（`read_editor_order` 切片、写手委派走模板、`read_story_facts` 切片）
- `test/workflowRequirement.test.mjs`（新）、`test/workflowRunner.test.mjs`、`test/workflowKnowledge.test.mjs`、`test/workflowStudyNote.test.mjs`
- 收尾生成物（脚本回写）：`docs/number-anchors.json`、`docs/ARCH-MAP.md`、`docs/arch-map.html`、`docs/arch-map.json`、`docs/API.md`、`docs/api.json`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`README.md`、`AGENTS.md`、`ARCHITECTURE.md`

设计（主 agent 已定，照做）：
1. **`src/protocol/workflowRequirement.mjs`**（纯函数；不 import 任何 `node:`／模块实现）：
   - `REQUIREMENT_SLOT_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/gu`
   - `renderRequirementTemplate(template, slots)`：把 `{{name}}` 换成 `String(slots[name])`（数组/对象 `JSON.stringify`）；**引用到的每个占位符都必须出现在 `slots` 的键里**（值为 `''` 合法；缺失＝抛 `TypeError('需求模板缺占位符：{{name}}')`，不许静默留空/吞掉）。重复占位符重复替换。
   - `WRITER_SECTION_TEMPLATE`：写手每节委派模板，占位符至少含 `part`、`total`、`from`、`to`、`targetNote`（320a 先放在这儿，320b 删这个词）、`hint`。首行必须仍是 `【写手任务 第 {{part}}/{{total}} 节】覆盖拍 {{from}}–{{to}}`（既有测试靠这个正则）。
   - `sectionSliceOf(order, range)`：纯函数。输入整份主编单 `order`（`rhythm`）与 `{from,to}`，返回**本节切片**：
     `{ section: {from,to}, intent, arc, voice, plan: { shape, exit, beats: <只留 range 内的 plan.beats> }, beats: <只留 range 内的 order.beats>, rubric, motifs, knowledge }`；不夹带区间外的拍；缺省字段给 `null`/`''`/`[]`（不补假内容）。
   - `READ_ORDER_SLICE_VERSION = 1`（可加，用于区分返回形状）。
2. **`read_editor_order`**：返回 `sectionSliceOf(orderState(), { from: range.from, to: range.to })`（经 `run` 返回对象；结果里带 `section`），**不再返回全量 `order`**。写手调用 read_editor_order 一次只拿本节切片（本节的 plan.beats/beats + 全篇 intent/arc/voice/rubric/motifs/knowledge）。
3. **写手每节委派**：`callStage` 里 writer 分支的 `delegation` 改由 `renderRequirementTemplate(WRITER_SECTION_TEMPLATE, { part, total, from, to, targetNote, hint })` 生成（`targetNote` 值 320a 暂维持现文案，`hint` 空串时也传 key）；正文里的「请自行调用工具取上下文…」「只交正文…」保持既有可测文本。
4. **`read_story_facts`**：改成**按需返回**，不再整包倾倒到被截断：
   - 参数加可选 `section?: { from,to }`（或 `from`,`to` 数字）；无参返回 `characters`、`perspective`、`literary`、`factPack` 收据；带范围时再加本范围的 `beats`（来自 S4 拍表）。
   - **`planSteps` 必须永远在本工具结果里可见**（`perspective.planSteps` 直接放顶层 `planSteps`，不要深埋 JSON 里被截）；`addressMap`、`infoGap`、`tricks` 同样在 `perspective` 里原样。
   - 结果保持 `{source, access, from}` 收据（OS-319b 已钉）。
5. **`workflowAgents.mjs` 去掉全局截断与折叠的默认值**：
   - `truncateToolResult(value, limit = 0)`：`limit<=0` 或非有限数＝**不截断**（`{text, truncated:false}`）；只有显式传正数（测试／调用方）才切。
   - `runAgentSession({ toolResultLimit = 0, foldOldTools = false, ... })`：默认不截断、不折叠；显式 `toolResultLimit>0`／`foldOldTools:true` 仍按旧行为工作（保留能力，供将来显式调用）。
   - trace 里 `truncated` 只在显式截断时出现。
6. 不改 `truncateToolResult`／`foldOldToolResults` 的导出与显式参数 API（既有单测可继续传 1600／100 断言旧行为；默认值相关断言按下列合法改写）。

验收点（逐条可执行）：
1. `node --test test/workflowRequirement.test.mjs` 全过，覆盖：模板全占位符替换、重复占位符、缺占位符抛错；`sectionSliceOf` 只含 range 内 `beats`/`plan.beats` 且保留 intent/arc/voice/rubric/motifs/knowledge；`read_editor_order` 真 run 结果只含本节拍、不夹带区间外拍。
2. 真 run（`test/workflowRunner.test.mjs` 新例）写手通过 `read_editor_order` 收到**完整**本节主编单：一条超过 3000 字的 `note`／`knowledge` 要点在工具结果里**逐字完整**（无「工具结果过长已截断」），且 trace 无 `truncated:true`；切换回 `toolResultLimit:100` 的 `runAgentSession` 仍能截断。判据：断言工具结果包含长文本的尾部字符串。
3. `read_story_facts` 结果顶层含 `planSteps`（5 条全部可读）与 `perspective.addressMap/infoGap/tricks`；带 `{from,to}` 时 `beats` 只含区间内拍。
4. 写手委派 = `renderRequirementTemplate(WRITER_SECTION_TEMPLATE, slots)`（同一入参下逐字相等，含 `{{part}}` 等已被替换完、无残留 `{{`）；同一次 run 18 节各发一次、每节只拿本节切片。
5. 默认不折叠：`runAgentSession` 默认 `foldOldTools:false`（多次工具调用后 history 里旧 `role:'tool'` 消息仍是完整结果，不以 `（前面翻过的` 开头）；显式 `foldOldTools:true` 仍折叠最近 6 条以外。
6. 门禁：`npm test` 全绿（0 挂；跳过数与基线一致）；`node tools/acceptance/acceptance.mjs` 35/0/0；`node tools/arch-stats.mjs --check`、`node tools/number-anchors.mjs --check`、`npm run arch:map:check`、`node tools/api-doc/build.mjs --check` 全绿。
7. 合法改写（逐条说明理由、新断言不弱于旧断言）：`test/workflowRunner.test.mjs` 的「OS-317 L2」用例——把「超 1600 默认截断＋默认折叠」改写为「默认不截断不折叠；显式 limit 100／foldOldTools:true 仍截断与折叠」，并新增验收点 2 的完整长文本用例；`truncateToolResult('短结果',1600)` 与显式 1600 断言保留。其它单测不许删断言。

不做：不动阈值/打分（320b）、不改 prompt 文案（320b）、不加新阶段（320c）、不动续跑/透明包（320d）。

---

## 3. 子单 OS-320b · 去阈值、去字数、正向描述、删自造检测（验收面：agentic）

依赖：OS-320a。

允许改动面（allow）：
- `src/modules/craft/workflow.mjs`、`src/modules/craft/defaultWorkflow.mjs`、`src/modules/craft/v4gates.mjs`、`src/modules/craft/index.mjs`
- `src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs`
- `src/api/contracts/workflow.mjs`、`src/api/handlers/workflow.mjs`（阈值为可选入参；可保留字段但不再当阈值用）
- `public/views/workflowViews.mjs`、`public/index.html`（仅必要令牌样式）
- `skills/editor-in-chief/SKILL.md`、`skills/story-master-writer/SKILL.md`、`skills/artistic-revision/SKILL.md`、`skills/de-ai-writing/SKILL.md`、`skills/plain-painting/SKILL.md`、`skills/rhythm-design/SKILL.md`、`skills/storyboard-craft/SKILL.md`、`skills/fanqie-pattern-playbook/SKILL.md`、`skills/reader-needs-ironrules/SKILL.md`（只改文字口径，不改 frontmatter name/category 等）
- `skills/style-*/SKILL.md`（只改「复刻纪律」等数字目标句；不删 L1 统计表数据本身，可把表头改成「原文指纹·观察」）
- `personas/xiaoman/voice.md`
- `tools/quality-lab/cases/fu-zhen.json`、`lao-wu.json`、`tuan-gou.json`（brief/pacing 去短句指令）
- `test/craftWorkflow.test.mjs`、`test/workflowRunner.test.mjs`、`test/workflowViews.test.mjs`、`test/workflowSpec.test.mjs`、`test/workflowDefinitions.test.mjs`、`test/workflowKnowledge.test.mjs`、`test/workflowStudyNote.test.mjs`、`test/gateReport.test.mjs`（如断言受影响，逐条说明）、`test/personaRuntime.test.mjs`、`test/proseRender.test.mjs`、`test/proseRenderEndpoint.test.mjs`、`test/skills.test.mjs`
- 收尾生成物同上

设计与验收点（逐条可执行）：
1. **去字数／去阈值打分**：`craft.workflow` 的 `DEFAULT_THRESHOLDS` 只保留运行时控制键（`maxAttempts`/`maxRounds`/`tokenBudget`/`deadlineMs`）；`normalizeThresholds` 不再有 `wordsMin/wordsMax/sectionsMin/sectionsMax/formTarget/craftTarget/formWeight/detailMin/worksMin/beatsMin/beatsMax`。`formScore`／`craftScore`／`totalScore`／`scoreStage` 从 `craft.workflow` 能力面移除（`src/modules/craft/index.mjs` 同步）；`summarizeRun` 只回 `{ done, passed, total, failedStages }`（无 `form/craft/score/qualified/degraded`）。`test/craftWorkflow.test.mjs` 按此改写（保留「死线不阻塞/预算硬停/stale/nextStage/auditProcess」等旧断言等价加强）。
2. **阶段状态不再由分数界定**：`record.stages[]` 行不再写 `score:{form,craft,total,degraded}`；`status` 只用 `passed`（产出了非空产物）、`failed`（空产物/解析失败且尝试用尽）。`workflowRunner` 不再调用 `scoreStage`；`record.summary` 只有 `{done,passed,total,failedStages}`；`pushEvent` 的 `stage` 事件不再打印 `form=… craft=…`。
3. **闸＝遵循度复核，不打分不拦路**：S4.5/S4.6/S5.4/S5.6 仍跑确定性规则，但结果记为行的 `review: { id, notes: [...] }`（不叫 `gate.ok`/不产 `score.craft`），`runOneStage` 不因此把段计 `degraded`、不重跑；`auditProcess` 继续作为唯一的「遵循度」收口。`v4gates.firstMentionReport` 的 cast 名用 `addressMap` 的键（纯人名）或 `S3.cast[].name` 去掉括号描述后的正名；不得再把「方慧（主角／她，34 岁…）」整串当人名精确匹配。用真跑那 3 节样本断言 S4.5 不再误报（构造 `cast.name` 带描述时仍按纯名判定）。
4. **prompt／技能／人格正向化**：
   - `defaultWorkflow.mjs`：S0–S6 prompt 重写为正向需求句（要具体动作/物象/读者感受），删除数值门槛（`≥60 字` `≥10 字` `≥12 字` `150–300 字` `2–4 句` `2–4 个` `3 条` 等）与「不许/不得/禁止/绝不」清单（保留结构性约束如「小节号一行」「一拍一行 JSON 键」）；`targetChars`/`目标字数`/`参考约 … 个汉字`/`全篇目标` 全链删除（`sectionBrief`、writer delegation、S4.8 主编 system 的「目标字数」行、`perSection` 计算、transparency 里对应文案）；`S5_sections` 等结构数保留。
   - `skills/` 重点：`editor-in-chief`「不许…」改正向（不偏袒句式、按拍的需求决定详略）；`story-master-writer` 保持「主谓宾清楚、人物先交代、段落是节奏单位」的正向说法，删掉「短段不超过三成」等数字；`de-ai-writing`/`artistic-revision`/`plain-painting` 保持正向技法；`style-*/SKILL.md` 的「复刻纪律」数字目标改成正向「写的时候，句子跟着情绪走…」不写数字；`tools/quality-lab/cases/{fu-zhen,lao-wu,tuan-gou}.json` 的「短句为主/约七成短句」改成正向（如「克制、句子跟着气息走、留白给对峙」）。
   - `personas/xiaoman/voice.md`:3 改成正向（如「句子跟着气息走；用动词和名词把事情说准。」），不再出现「句子短」。
   - 验收：`grep -rn "≥\|≤\|不许\|不得\|禁止" src/modules/craft/defaultWorkflow.mjs skills/editor-in-chief/SKILL.md skills/story-master-writer/SKILL.md personas/xiaoman/voice.md` 的那些命中逐条判读并在回报列出（允许保留结构性/正面语义用法如「不得改 intent」改成「保持 intent 不变」——即全改正向）。`grep -rn "句子短\|短句为主" personas skills tools/quality-lab/cases` 为空。
5. **面板与文档**：`public/views/workflowViews.mjs` 不再显示 `form X · craft Y`、`degraded`、`字数与标点是软指标（占 10%）`；阶段行显示「已产出／未产出（原因）／遵循度复核 N 条提示」；`record.summary` 显示「已交付 passed/total」；有 `review.notes` 就列摘要。`docs/API.md` 对应段（生成物）随脚本回写；不手改生成段。
6. **合法改写逐条说明**：`craftWorkflow.test.mjs`（删/改基于 form/craft/degraded 的用例，保留并加强为：不卡阈值、不重写、预算硬停、auditProcess、gates 复核）＋`workflowRunner.test.mjs` 中 `score.total`/`score.form`/`score.craft`/`degraded`/`qualified`/字数提示相关断言（全仓 grep 列出）全部逐条说明。既有行为断言（阶段数、闸报告、工具、透明包、人格、知识库）不得削弱。
7. 门禁：`npm test` 全绿；acceptance 35/0/0；arch-stats/number-anchors/arch-map/api-doc --check 全绿；`git diff public/app.js` 为空。

---

## 4. 子单 OS-320c · 选题＋人格分析前置（验收面：agentic）

依赖：OS-320a／b。

允许改动面（allow）：
- `src/modules/craft/defaultWorkflow.mjs`、（如需）`src/modules/craft/workflow.mjs`、`src/host/workflowRunner.mjs`
- `src/protocol/workflowSpec.mjs`、`src/protocol/workflowRequirement.mjs`（如需新阶段/占位符）
- `docs/KNOWN-GAPS.md`（只改对应缺口行，如 V13）
- 测试：`test/workflowRunner.test.mjs`、`test/workflowSpec.test.mjs`、`test/workflowRequirement.test.mjs`、`test/personaRuntime.test.mjs`、`test/skills.test.mjs`、`test/helpers/pageMatrix.mjs`（如阶段数变）
- 收尾生成物同上

设计（主 agent 定方向，细节自行定并回报）：
1. **选题阶段**：在 S0「读者体验」之前/之内有真正的选题产出：作者只给一个念头/人物/梗时，agent 先定「讲哪一件事、给谁看、为什么讲、用什么角度/名字/title」，产出可核对 `topic`（至少含 `title`、`angle`、`whyNow`、`reader`、`promise`；沿用原 `brief` 字段兼容：`brief` 保留旧字段不删）——不再是直接跳到「读者体验 JSON 字段」。
2. **人格分析阶段/步骤**：在主编写 intent 之前，真正看作家人格：主编**必须调**至少一次人格工具（`read_persona('taste'|'stance')`／`recall_persona`／`persona_stance` 任一，优先 `persona_stance`），产出一段「人格分析」写进主编单/透明包：这篇里她的立场（`stance`）、品味（`taste`）、她会拒绝的写法（`never`）、这篇为什么是「她想讲的」。`record.transparency.persona.calls` 至少 1 条（真 run 桩强制验证）；缺人格包时如实降级（不调用、不写假节）。
3. **需求不丢验证**：选题/人格分析的产出通过需求模板进入每节写手切片（`read_editor_order` 里能读到 `intent`/`topic`/`personaAnalysis`）。
4. 验收点：新/改单测覆盖：选题产出结构进 `record`；主编在 S4.8 调用人格工具后 `transparency.persona.calls` 非空且含分析字段；`personaStance`/`read_persona` 结果进主编单；缺人格包降级照 done；全量门禁绿。

不做：不改 persona 模块存储（319 已做）、不做人格对话 Agent。

---

## 5. 子单 OS-320d · 续跑不丢：输入合并＋partial 也落透明包＋跨次合并（验收面：agentic）

依赖：OS-320a／b（可与 320c 并行）。

允许改动面（allow）：
- `src/api/handlers/workflow.mjs`、`src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs`（如透明包合并函数）
- 测试：`test/workflowRunner.test.mjs`、`test/workflowStorage.test.mjs`（如涉及）

设计与验收点（逐条可执行）：
1. **输入不覆盖**：`src/api/handlers/workflow.mjs:521` `seeded.input = input` 改为合并：只在入参实际给了非空字段（`idea`／`characters`／`tropes`／`genre`／`literary`／`style`／`title`／`persona`）时更新该字段，其余保留 `existing.record.input` 原值；`resume:true` 的 `idea:'resume'` 等占位不入库。单测：先跑半程→resume→`record.input.idea` 与原输入一致、`style`/`characters` 保留。
2. **partial 也落透明包与 process**：deadline/token 停在 partial 时，把当次已产出的 `transparency`（含当时的 writer sections、editor traces、persona calls、knowledge）与 `process` 写进 `record`（并写透明包 md，若已有 S5 产物）；不只正常 done 才组装。
3. **续跑合并**：再次 resume 后，`record.transparency.writer.sections` 为「旧 + 新」按 part 去重合并（旧 1–2 节在续跑后仍在）；`editor.stageTraces`、`turns/toolCalls`、`persona.calls`、`knowledge.calls`、`studyNotes` 同法合并；生成的透明包 md 含旧节。`record.summary` 仅统计本条定义段的最终状态。
4. 验收：`node --test test/workflowRunner.test.mjs` 含新例——首次 deadline 截断→resume→最终 done，断言 `input.idea` 未变、`transparency.writer.sections.length` 含首次与续跑全部节、透明包 md 同时含首次与续跑节的正文/指令；全量 `npm test`、35/0/0、arch-stats/number-anchors/arch-map/api-doc --check 全绿。

---

## 6. 批次统一纪律

- 不执行 git 写操作（commit 由主 agent 做）；不动 `.zcode/`；不碰 8807；临时探针用完删。
- 不改冻结格式 `openstory-project@4`／`fact.data/v3`／`openstory-wiki-derived@2`／`.openstory-tmp-`；不删既有测试断言除非各子单明列「合法改写」并逐条说明新断言不弱于旧断言。
- 不改外部端点路径／MCP 工具名／87 工具数；`public/app.js` 只减不增；前端零浏览器存储；颜色/字号/间距只用令牌。
- 施工回报只写实际跑过的命令与结果；不写「已验收」。

---

## 7. OS-320a 验收记录（2026-12-18，主 agent 复核）

**结论：验收通过（agentic 面）。**

- **验收点 1（模板与切片纯函数）**：主 agent 独立重跑 `node --test test/workflowRequirement.test.mjs` → 5/5；另 `node -e` 直调 `sectionSliceOf({beats:[1,2,3],plan.beats:[1,2,3]},{from:2,to:2})` 得 `beats:[2] plan.beats:[2] intent/arc/knowledge/rubric 保留，sliceVersion:1`。`renderRequirementTemplate` 缺键抛 `TypeError`（`src/protocol/workflowRequirement.mjs:35-48`），`sectionSliceOf:57-87` 只筛 `Number(row.i)∈[from,to]` 不夹带区间外拍。
- **验收点 2（长文本完整到达）**：`test/workflowRunner.test.mjs:2242` 新例把 3200+ 字 `note`/`knowledge.points` 放 S4.8；写手 `read_editor_order` 工具结果逐字含尾部片段、无「工具结果过长已截断」；默认 `runAgentSession` trace 无 `truncated:true`；显式 `toolResultLimit:100` + `foldOldTools:true` 分支仍截断/折叠（同用例后半，`test/workflowRunner.test.mjs:2029` 合法改写）。生产调用点：`src/host/workflowAgents.mjs:77`（`truncateToolResult` 默认 0）、`:148-149`（`toolResultLimit=0, foldOldTools=false`）；`src/host/workflowRunner.mjs:1132`（`read_editor_order` → `sectionSliceOf`）；`src/host/workflowRunner.mjs:1331`（写手委派 → `renderRequirementTemplate`）。
- **验收点 3（事实顶层）**：`src/host/workflowRunner.mjs:1205-1208` 顶层 `planSteps/addressMap/infoGap/tricks`（来自 `perspective = stageOutputOf('S3.5')`）；`from/to` 参数（`:1157-1174`）按拍区间筛 S4 拍；`test/workflowRunner.test.mjs:2314` 断言 `planSteps.length===5`、`addressMap/infoGap/tricks` 与桩一致、无参 12 拍、`{from:2,to:3}` 仅 [2,3]。
- **验收点 4（18 节模板逐字）**：`test/workflowRunner.test.mjs:2398` 断言 18 节委派逐字等于 `renderRequirementTemplate(WRITER_SECTION_TEMPLATE, …)`、无 `{{` 残留、首行正则匹配；`test/workflowRequirement.test.mjs` 真 run 断言第 1 节切片 only 拍 1、第 18 节 only 拍 12；`test/workflowKnowledge.test.mjs` `writerOrderRead` 仍含 `changshi.md` 与要点（切片保留 `knowledge`）。
- **验收点 5（默认不折叠）**：同 `:2029` 用例断言默认路径 7 条旧 `role:'tool'` 消息不以「（前面翻过来的」开头；显式 `foldOldTools:true` 仍折叠最近 6 条以外。
- **验收点 6（门禁）**：`npm test` → **1705 例 / 1702 过 / 0 挂 / 3 跳过**（跳过数与基线一致）；`node tools/acceptance/acceptance.mjs` → **35 过 / 0 挂 / 0 警**；`node tools/arch-stats.mjs --check ✓`；`node tools/number-anchors.mjs --check ✓`（1705 例／门禁 35／端点 169／app.js 9,240）；`npm run arch:map:check ✓`；`node tools/api-doc/build.mjs --check ✓`；`git diff public/app.js` 0 行。
- **验收点 7（合法改写逐条）**：`test/workflowRunner.test.mjs` 的 OS-317 L2 用例由「默认截断+默认折叠」改为「默认不截不折（更强：逐字完整）+显式 `toolResultLimit:100`/`foldOldTools:true` 保留原截断/折叠断言」；`truncateToolResult('短结果',1600)` 与显式 1600 断言未动。其它测试只新增（`workflowRequirement.test.mjs` 5 例、`workflowRunner.test.mjs` +3 例），无删除/skip/放宽。
- **范围**：改动文件 = `src/protocol/workflowRequirement.mjs`（新）、`src/protocol/README.md`（登记一行）、`src/host/workflowAgents.mjs`、`src/host/workflowRunner.mjs`、`test/workflowRequirement.test.mjs`（新）、`test/workflowRunner.test.mjs` + 生成物回写（`docs/number-anchors.json`、`docs/ARCH-MAP.md`/`.html`/`.json`、`docs/API.md`/`api.json`、`docs/ACCEPTANCE.md`、`docs/PUBLISHING.md`、`README.md`、`AGENTS.md`、`ARCHITECTURE.md`）；未越界、未改 `public/app.js`、`src/modules/craft/**`、`src/protocol/workflowSpec.mjs`。
- **备注**：后续子单 320b 会把 `WRITER_SECTION_TEMPLATE` 的 `targetNote` 字数句改成正向（本记录只记 320a 时点状态）。

---

## 8. OS-320b 验收记录（2026-12-18，主 agent 复核）

**结论：验收通过（agentic 面）。**

- **验收点 1（去阈值/去打分）**：主 agent 独立 `grep -rn "formScore\|craftScore\|scoreStage\|totalScore\|formTarget\|craftTarget\|formWeight\|wordsMin\|wordsMax\|sectionsMin\|sectionsMax\|qualified" src/ public/` → **0 命中**；`craft.workflow` 能力面只剩运行时四键（`src/modules/craft/workflow.mjs:50` `DEFAULT_THRESHOLDS` = `{maxAttempts,maxRounds,tokenBudget,deadlineMs}`；`src/modules/craft/index.mjs` 已删 4 个打分函数导出）；`summarizeRun` 只回 `{done,passed,total,failedStages}`（`workflow.mjs:124-142`）。独立复核 `node --test test/craftWorkflow.test.mjs` → 10/10（含主 agent 补回的 `isStale`/`nextStage` 旧断言 + 纯名复核 + 无打分能力面）。
- **验收点 2（阶段状态不再由分数界定）**：`src/host/workflowRunner.mjs` 无 `scoreStage` 调用（`grep` 0）；阶段行 `row` 不再有 `score` 字段（`:2160-2170`：`status/attempt/attempts/artifacts/output/notes/review?/at`）；`onStage` 传 `{status,review}`（`:2082,2113,2183`）；事件文案 `stageId + ' 已产出' + (review ? ' · 遵循度复核 N 条提示' : '')`（`:2175`）；`done` 事件「已交付 passed/total · 未产出：…」（`:2467`）。
- **验收点 3（闸＝遵循度复核；不误报）**：闸段产 `review:{id,ok,notes}`（`workflowRunner.mjs:2144-2159`，notes 取 issues∪failures∪headline 按文本去重）；不扣分/不降级/不重跑；`firstMentionReport` 增 `pureName()`（`src/modules/craft/v4gates.mjs:37-40,188-189`，取「（」/「(」前纯名、对象取 `.name`）；单测 `test/craftWorkflow.test.mjs:57-71` 断言 `cast:['方慧（主角／她，34 岁…）']` → `total 1/covered 1/failures []`，且对象元素 `{name:'方慧（…）'}` 也 covered。
- **验收点 4（正向化）**：`grep -n "≥\|≤\|不许\|不得\|禁止\|绝不" src/modules/craft/defaultWorkflow.mjs skills/editor-in-chief/SKILL.md skills/story-master-writer/SKILL.md personas/xiaoman/voice.md` → **0 命中**；`grep -rn "句子短\|短句为主\|参考约\|全篇目标\|目标字数\|软指标" src/ public/views/workflowViews.mjs personas/ skills/ tools/quality-lab/cases/` 经主 agent 清理后 → 仅剩 `test/*` 与 `mockLlmServer.mjs` 测试桩（非写作指令）。主 agent 补清两处 worker 越界限制的遗留：`src/modules/workflow/module.manifest.json`（description/settingsHint 去「字数软指标/degraded」）与 `skills/rule-horror-cold-prose/SKILL.md:18`（「短句为主」→「句子跟着紧张感走」）；`personas/xiaoman/voice.md:3` → 「句子跟着气息走；靠动词和名词把事情说准」；`tools/quality-lab/cases/{fu-zhen,lao-wu,tuan-gou}.json` brief/pacing 去短句指令；style 包「复刻纪律」数字目标改正向、L1 表标「原文统计·非写作目标」；`WRITER_SECTION_TEMPLATE.targetNote` 改正向（「把这一节写成一小段能读下去的正文；分量交给这一拍的塑造意义决定」）。
- **验收点 5（面板）**：`public/views/workflowViews.mjs:46-66` 阶段行改「已产出／未产出：原因／遵循度复核：N 条提示（首条摘要）」；汇总「已交付 passed/total · 未产出：…」；提示语「流程只计产出与遵循度：不看字数、不设阈值」。`node --test test/workflowViews.test.mjs` 绿且断言不含 `form `／`degraded`／`软指标`（`:120-128`）。
- **验收点 6（门禁）**：`npm test` → **1701 例 / 1698 过 / 0 挂 / 3 跳过**；`node tools/acceptance/acceptance.mjs` → **35 过 / 0 挂 / 0 警**；`arch-stats --check ✓`；`number-anchors --check ✓`（1701 例／35／169／app.js 9,240）；`arch:map:check ✓`；`api-doc --check ✓`；`git diff --stat public/app.js` 空。
- **验收点 7（合法改写逐条）**：`test/craftWorkflow.test.mjs` 原 7 例依赖 `formScore/craftScore/scoreStage` → 替换为「能力面无打分函数（更强）／阈值只四键（旧字数键被忽略）／summarizeRun 四字段／预算硬停／textMetrics／纯名复核／auditProcess 字段」＋主 agent 补回 `isStale`／`nextStage` 两例原断言；`test/workflowRunner.test.mjs` 的 `score.*`/`degraded`/`qualified` 断言改 `status==='passed'`+`summary.passed/done`+`review`，字数提示断言改「委派不含字数」；`test/workflowViews.test.mjs`、`test/workflowSpec.test.mjs`（prompt 正向正则＋无数字门槛断言）、`test/personaRuntime.test.mjs`（声音卡正面句）、`test/workflowRequirement.test.mjs`（合成 targetNote 槽值）逐条说明在回报；所有新断言不弱于旧断言。
- **范围**：worker 改动 46 文件 + 主 agent 清理 3 文件（`src/modules/workflow/module.manifest.json`、`skills/rule-horror-cold-prose/SKILL.md`、`test/craftWorkflow.test.mjs` 补 2 例）；未越界、未改 `public/app.js`、冻结格式、端点/工具面。生成物已按脚本回写（`number-anchors --write-docs`、`arch:stats`、`api-doc/build`、`arch:map`）。
- **挂账（留给后续子单/说明）**：`src/modules/text/lint.mjs` 的指纹限值表（只读字符统计、不进写作提示）与 `tools/quality-lab/run-case.mjs` 的 `wordsMin/wordsMax` 夹具字段保留（观测面，不参与 `normalizeThresholds`；若后续要清口径另开单，不属本批范围）。

---

## 9. OS-320d 验收记录（2026-12-18，主 agent 复核）

**结论：验收通过（agentic 面）。**

- **验收点 1（输入不覆盖）**：`src/api/handlers/workflow.mjs:521-523` `seeded.input = mergeWorkflowInput(seeded.input, input, { existing: Boolean(existing.record) && request.resume === true })`；`src/host/workflowRunner.mjs:426-428` 顶部同函数合并且挡空值/控制键/`resume` 占位；纯函数 `mergeWorkflowInput:65-78`（控制键集合 `:53`、空值判 `:56-62`）。主 agent 独立 `node -e` 直调：`{idea:'原想法',characters:['甲'],style:'s',literary:{brief:'原'}}` + `{idea:'resume',characters:[],style:'',literary:'',workflowId:'x',resume:true}`（existing）→ 原值全保留；首次起跑 `{idea:'resume'}` → 保留 `'resume'`（不吞作者真实想法）；`{idea:'新想法'}` → 覆盖。新例 `test/workflowRunner.test.mjs:2504` 真跑两段断言同结果 + S5 fresh 跳过时旧节仍在。
- **验收点 2（partial 也落透明包与 process）**：`src/host/workflowRunner.mjs:2149-2157` `result.stopped` 分支调 `assembleRunArtifacts()` 后再 `writeRecord`；`assembleRunArtifacts` 函数声明在 `:2257` 起（提升，正常结尾 `:2550` 同一入口）；`writeTransparency` 条件加 `&& (finalS5Row || finalText)`（`:2534`），没 S5 产物不编。新例 `:2522` 断言 partial 时 `transparency.version===3`、`writer.sections` parts `[1,2]`、`process.judgment`/`findings` 形状、`agents.blueprint.writerSubagentSections===2`、`transparent.length===1` 且 md 含两节正文标记。
- **验收点 3（跨次续跑合并）**：`mergeByKey:81-96`（按 part/stageId/id 保序，新覆盖旧同键）、`mergeCallFacts:99-108`（按引用去重保序）；`assembleRunArtifacts` 里 `writerSections:2276-2278`、`reportTraces:2279-2281`、`reportPersonaCalls/reportKnowledgeCalls:2282-2283`、`reportStudyNotes:2285-2287`、轮次累计 `:2289-2292`；`agents/编辑摘要/透明包 record` 均用合并后值（`:2351-2430`、`:2502-2525`）；`process` 的 `auditProcess` 按最终正文＋rhythm 重跑（旧 findings 不带）。新例 `:2543` 断言旧 part 99 + 新 1/2 共存、旧轨迹/人格/知识调用不丢、`editorTurns` 累计、最终 md 同时含旧节指令标记与两节正文。
- **验收点 4（门禁）**：`node --test test/workflowRunner.test.mjs` → 59/59；`npm test` → **1704 例 / 1701 过 / 0 挂 / 3 跳过**（跳过数与基线一致）；`node tools/acceptance/acceptance.mjs` → **35 过 / 0 挂 / 0 警**；`arch-stats --check ✓`；`number-anchors --check ✓`（1704／35／169／app.js 9,240）；`arch:map:check ✓`；`api-doc --check ✓`；`git diff --stat public/app.js` 空。
- **范围**：改 `src/api/handlers/workflow.mjs`、`src/host/workflowRunner.mjs`、`test/workflowRunner.test.mjs`（+3 例）＋生成物回写；未越界、未改端点形状/MCP/冻结格式；无旧断言被删（`workflow：resume 跳过已通过段` 与 OS-303 续跑闸用例原样绿）。

---

## 10. OS-320c 验收记录（2026-12-18，主 agent 复核）

**结论：验收通过（agentic 面）。**

- **验收点 1（选题阶段）**：`src/modules/craft/defaultWorkflow.mjs:46-57` 新增独立阶段 `S0.5`「选题（讲哪一件事）」（`score:'none'`，位于 S0 之后／S1 之前），正向前提「先把讲哪一件事定下来」，产出 `topic` 五字段 `{title, angle, whyNow, reader, promise}`；`workflowRunner.mjs:357-359` `shapeOutputs('S0.5') → {topic}`；`:1991-1993` 注入 `rhythm.topic`；`sectionSliceOf` 加 `topic`（`workflowRequirement.mjs:76-78`）；`workflowViews.mjs:19,35` 标签与回退序列加 `S0.5`。`test/workflowRunner.test.mjs:2608` 真 run 断言 `record.stages[].output.topic` 五键非空 = 桩值、`rhythm.topic` 同、透明包「全篇定调」有「选题（讲哪一件事）」。默认定义段数 13→14（`test/workflowDefinitions.test.mjs:54,323`、`test/workflowSpec.test.mjs:75`、`test/workflowRunner.test.mjs:160,239` 合法同步）；`STAGES` 词表保持 13（`S0.5` score:'none' 不入打分词表，`test/craftWorkflow.test.mjs` 原样绿）。
- **验收点 2（人格分析前置＋真强制调用）**：`defaultWorkflow.mjs:153-154,195` S4.8 prompt 前置「谋意之前先看她怎么看这篇」＋输出形状加 `personaAnalysis{stance,taste,refuse,why}`（正向措辞）；`workflowAgents.mjs:215-228` `ensureTools` 增 `anyOf` 分支（旧 `tool`/`any` 语义逐字保留，`:278-280` 同）；`workflowRunner.mjs:1904-1913` 只在 `stage.role==='editor' && persona.available && typeof agentComplete==='function'` 造 `personaGate`（`anyOf:['persona_stance','read_persona','recall_persona']`，nudge 正向）；`:1930-1932` 只给 S4.8 第 1 发；`:1364-1365` 主编 `callStage` 透传 `ensureTools`；`:1948-1958` `personaAnalysis` 只取第 1 发，`:1974-1975` 合并进 `rhythm`；`:2495-2497` → `transparency.persona.analysis`（record），`workflowAgents.mjs:461-475` 透明包 md「她怎么看这篇（人格分析）」节；`test/workflowRunner.test.mjs:2631` 断言：第 1 发未调人格工具 → 被 nudge（`seen.sawNudge===true`）→ 调 `persona_stance` → 交卷；`persona.calls` 含 `by:'editor', tool:'persona_stance'` 且 ≥1；`analysis` 四键齐全；md 含人格分析节与原句。`:2717` 缺包（`persona:'nobody'`）断言不 nudge、`rhythm.personaAnalysis===undefined`、`tp.available===false`、`tp.analysis===null`、md 不写假节、流程 done。
- **验收点 3（需求不丢）**：`sectionSliceOf` 每节切片含 `topic/personaAnalysis/intent`（全篇字段不进 beats 过滤）；`test/workflowRunner.test.mjs:2631` 两节写手 `read_editor_order` 工具结果断言 `slice.topic/personaAnalysis/intent` 全等于主编单值。
- **验收点 4（门禁）**：主 agent 独立重跑 `npm test` → **1708 例 / 1705 过 / 0 挂 / 3 跳过**（跳过数同基线）；`node tools/acceptance/acceptance.mjs` → **35 过 / 0 挂 / 0 警**；`arch-stats --check ✓`；`number-anchors --check ✓`（1708／35／169／app.js 9,240）；`arch:map:check ✓`；`api-doc --check ✓`；`git diff --stat public/app.js` 空。
- **合法改写逐条（worker 回报，逐条核对）**：① `workflowRunner.test.mjs:160,239` 段数 13→14 且 passed 数同改；② `test/workflowSpec.test.mjs:75` `stageIds` 加 S0.5（顺序断言更强）；③ `test/workflowDefinitions.test.mjs:54,323` 同步；④ `test/workflowViews.test.mjs` `ALL_IDS`/`BUILTIN.stageIds` 加 S0.5；⑤ `test/workflowRequirement.test.mjs` 空切片形状加两字段（旧字段保留）；⑥ `OS-309`/`OS-315` 两例桩输入加 `persona:'nobody'`（不验人格工具的用例，避免强制 nudge 改调用计数，原断言一条未删/未放宽）；⑦ 其余 `OS-317` 人格用例、`OS-306/308`、`craftWorkflow` 原样绿。`test/workflowRunner.test.mjs` 净增 4 例（2608/2631/2717/2768）。
- **范围**：改 `src/modules/craft/defaultWorkflow.mjs`、`src/host/workflowRunner.mjs`、`src/host/workflowAgents.mjs`、`src/protocol/workflowRequirement.mjs`、`public/views/workflowViews.mjs`（仅 STAGE_LABEL/FALLBACK_STAGE_IDS，`app.js` 未动）、测试 5 文件、`docs/KNOWN-GAPS.md`（V13 处置列补 320c 结论）＋生成物回写；未越界、未改冻结格式/端点/MCP。
- **挂账**：人格工具强制只在 `agentComplete` 真工具链路径生效（纯 `llm` 桩无工具可调，不 nudge、不写假分析——与既有 OS-317「无工具调用」口径一致）；真模型下「她是否真按人格判断写、选题质量」仍留 V13，待批次末真跑验证。

---

## 11. OS-320 批次真跑记录（2026-12-18，主 agent 亲跑；跑完发现的新问题转 OS-320e）

样本：隔离临时库＋临时 LOCALAPPDATA＋port 0，默认定义 14 段（S0→S6，S5 sections=3 短篇档位，无字数阈值），模型 deepseek-v4.1-flash；运行目录 `tmp/os320-run/run-20261218060623`（gitignored）。

| 项 | 实况 |
|---|---|
| 结果 | **status=partial**（40 分钟 deadline 在 S5 写完、进 S5.4 前触发）；通过段 S0,S0.5,S1,S2,S3,S3.5,S4,S4.5,S4.6,S4.8,S5（11/14） |
| 耗时 | 全程 46.0 分：S0 64.6s · S0.5 6.6s · S1 24.1s · S2 69.9s · S3 24.6s · S3.5 33.4s · S4 138.2s · S4.5/S4.6 0s · **S4.8 451s（7.5 分）** · **S5 1945.6s（32.4 分，3 节）**；产出 `正文/001-她.md` 10,334 字节（汉字 2,888）＋透明包 `.001-她.透明交付.md` 70,996 字 |
| 需求不丢 | S0.5 `topic` 5 字段 ✓；S4.8 `personaAnalysis` 四键（stance/taste/refuse/why）✓，`persona.calls=10`（recall_persona×4、persona_stance×1、read_persona 等；主编写 intent 前真调了人格工具）；`knowledge.calls=6`、主编单 `knowledge` 2 篇 6 要点 ✓；写手 3 节 `read_editor_order` 切片含 topic/personaAnalysis/intent ✓；委派无字数句 ✓ |
| 透明包/process | partial 也落了 `transparency`（editor 17 条 stageTraces / 26 turns / 12 tool calls；writer 3 节 72 turns / 70 tool calls）与 `process`（audit 遵循蓝图 0 findings）；但 `record.summary` 缺失 |
| 文风 | 句均 16.4 字、≤15 字句占 56.3%（模型自选，非短句指令所致，voice 卡已改）；S5 check `reference` 读数：usedRatio 0.75/copyRatio 0、suspicion 0 |

**真跑暴露的新问题（→ OS-320e，本批追加子单）**：
1. **写手 check_draft 自检死循环**：3 节分别调 `check_draft` **7 / 14 / 22 次（共 43 次，占 70 次工具调用 61%、72 轮 65%）**，把 S5 拖到 32.4 分钟——`check_draft` 描述 + 写手工作方式第 2 条 + 改稿回执「交稿前用 check_draft 复检：repeat.crossSection 为空、lint 通过再把正文交回来」+ `ensureTools` nudge 四处都在逼它「改到过为止」；实际终稿 lint.ok=true、repeat 全空。这是作者点名的「自造检测项」仍在线。
2. **S4.5 首现复核仍误报 2 条**：`firstMentionReport` 的代词启发式把任何 `他/她` 记到「尚未具名的每个实体」——第 1 拍「她」指陈穗，却被记成朱桂英「第 1 拍就用他/她」、方琴「第 1 拍就用」。修法：该拍已出现别家实体名/称呼时不把代词归给未具名实体（模拟验证 4 实体全 ok）。
3. **S4.6 插叙配对复核误报 9 条**：模型按「无（此拍不插叙…）」/「无（此拍不设回击）」填写占位，`flashbackPairs` 当作真旧账/真回击去查金额物证与配对（8 条缺金额/物证 + 1 条无回击）。修法：占位句（无/不插叙/不设回击/没有…）不算旧账/回击（模拟：8 条真旧账 6 条真回击、0 缺项）。
4. **partial 没写 `record.summary`**：OS-320d 的 `result.stopped` 分支只 assemble+writeRecord，没 `record.summary = summarizeRun(...)` → 面板「已交付 passed/total」在 partial 时缺失。
5. **数值阈值从 check_draft 漏回写手上下文**：`check` 结果带 `style` 行（「句均 13–26」「短句占比 ≥40%」「对话占比 22–38%」「段均 ≤28」等），写手每调一次 `check_draft` 就看一遍——与「不卡阈值」冲突（OS-305/307 只做到不进 prompt，没挡住进工具结果）。

---

## 12. 追加子单 OS-320e · 真跑复盘修正：去掉 check_draft 强制自检循环、复核误报与阈值漏回（验收面：agentic）

依赖：OS-320a–d 已验收（c707b6d2f 等）。允许改动面：

- `src/host/workflowRunner.mjs`（写手系统工作方式 2、`check_draft` 描述与其返回体、S5 draft 的 `ensureTools`、revise/fix 回执里「check_draft 复检/必须为空」句、改稿回执 `repeat（必须处理）`句、`buildContract` 不向 workflow 传 `style.limits`、partial 分支补 `record.summary`）
- `src/host/workflowAgents.mjs`（如需：texture/readability 文案）
- `src/modules/craft/v4gates.mjs`（`firstMentionReport` 代词归属：该拍已出现另一实体名/称呼则不算；`pureName` 保持）
- `src/modules/craft/plotGates.mjs`（`flashbackPairs` / `payoffLanded`：占位句「无…／不插叙／不设回击／没有…」不算实质旧账/回击；`planLanding` 不变；`ok` 判定按实质条目）
- `src/modules/prose/render.mjs`（如需：`checkRender` 不加新字段也可不改；本单优先在 workflow 侧不传 limits）
- 测试：`test/workflowRunner.test.mjs`、`test/v4gates.test.mjs`、`test/plotGates.test.mjs`、`test/craftWorkflow.test.mjs`、`test/workflowRequirement.test.mjs`、`test/workflowKnowledge.test.mjs`、`test/workflowStudyNote.test.mjs`、`test/proseRender*.test.mjs`（如受影响逐条合法改写并说明）
- 收尾生成物同上

设计与验收点（逐条可执行）：

1. **check_draft 降为纯读数、不逼改稿**：
   - `check_draft` description 改为「对当前草稿看读数：…；读数只作观察，不设通过门槛，没有非改不可的项；看一遍、决定改哪里，然后交正文」；删「必须改稿」「通过后才交」字样。
   - 写手系统工作方式第 2 条改「写完草稿后可以调 check_draft 看一眼读数（只作观察）；按主编单与自己的判断改，不必反复调同一工具；改定后交正文」。
   - S5 draft 的 `ensureTools` 去掉 `check` 强制项（保留 `context` 的 any 项或同样去掉？→ 保留「至少用过一次工具取上下文」，删「必须 check_draft」那条）；revise 回执删「交稿前用 check_draft 复检：repeat.crossSection 为空、lint 通过再把正文交回来」，改「若想复看可用 check_draft 观察；读数之外仍以主编单与 feel 为准」；fix 回执删「repeat.crossSection 必须为空」句；改稿回执「重复（必须处理，OS-315）」改「重复读数（供参考：前文/本节复写的动作或句子，看到就顺手改掉）」。
   - 验收：`grep -n "必须改稿\|通过后才交\|repeat.crossSection 为空\|repeat.crossSection 必须为空\|必须处理" src/host/workflowRunner.mjs` = 0；单测断言 S5 的 `ensureTools` 不再含 `tool:'check_draft'`（旧 `ensureTools` any 规则保留）；`test/workflowRunner.test.mjs:1063`（改后汉字数句）保留或等价（见 4 的改写说明）。
2. **首现复核不误报**：`firstMentionReport` 代词归属——只有当某拍**没有**出现任何其他实体的名/称呼时，才把该拍的 `他/她` 记为「该未具名实体代词先现」；该拍已出现别家实体则跳过。用真跑数据（cast 陈穗／ antagonist 徐敏（带描述）／addressMap 含 朱桂英、方琴）复算：`covered 4/4、failures []`。单测：带两个实体、首拍用「陈穗…她」时 朱桂英/方琴 不再被记 pronounFirstAt=1；原有「先代词后名字必须报」用例仍成立（单实体场景）。
3. **插叙/爽点复核不把占位句当旧账**：`flashbackPairs` 与 `payoffLanded` 里 `无（…）`/`不插叙`/`不设回击`/`没有…` 开头的 debt 或 kind 视为「本拍无旧账/无回击」（不进 flashcards/payoffs）；`ok` 只按实质条目判定；零实质插叙仍按既有「零样本要报」口径？——与真跑口径对齐：若拍表里有字段但全是占位句，则视为「拍表没有实质插叙」仍报 1 条（保留零样本红）或在降噪口径下 `ok:false` 一条（选定并在回报写明），但不能报「第 k 拍缺金额」这类逐拍假项。验收：用真跑 S4 拍表复算 → 不再出现 8 条「没写金额/没写物证」假项；`test/plotGates.test.mjs` 原 3 例语义保留并新增占位句用例（合法改写逐条说明）。
4. **partial 写 `record.summary`**：`result.stopped` 分支 `assembleRunArtifacts` 后加 `record.summary = craft.summarizeRun(record, stageIds)` 再 `writeRecord`；单测断言 partial 时 `record.summary.passed` = 已过段数、`done=false`、`failedStages` 含未跑段 id。
5. **数值阈值不再漏回写手**：`workflowRunner.buildContract` 不把 `text.styleLimits` 的逐条数字限值交给 workflow 的 contract（可由 `buildRenderContract({... style:{id,label}, ...})` 不传 `limits`，或传空数组）；`check_draft` 返回体不再含 `check.style` 行（或 style 为空数组）；`test/workflowRunner.test.mjs:719` 的 `stage.output.check.style.length > 0` 合法改写为「check 不含 style 数值限值（或 style 为空）＋check.content.readings 仍在」；`proseRender`/`proseRenderEndpoint` 的既有接口测试不改（那是独立 API，不属于 workflow 写作指令）。验收：真跑同款 S5 check 结果无「句均 13–26/短句占比 ≥40%/对话占比 22–38%/段均 ≤28/感叹号 ≤6」字样；`check.content.readings`（usedRatio/copyRatio/coverage）与 suspicion 仍在。
6. **门禁**：`npm test` 全绿（0 挂）；`node tools/acceptance/acceptance.mjs` 35/0/0；`arch-stats/number-anchors/arch-map/api-doc --check` 全绿；`git diff --stat public/app.js` 空；不改端点/MCP/冻结格式。
7. **合法改写逐条说明**：所有触碰的测试断言逐条在回报列出（旧断言不弱于新断言）。

不做：不重跑真模型（批次末主 agent 复跑）；不改 `checkRender` 的 API 读数字段口径（`proseRenderEndpoint` 仍按原样）；不改 S4.8/S0.5 prompt 内容。

---

## 13. OS-320e 验收记录（2026-12-18，主 agent 复核）

**结论：验收通过（agentic 面）**；另主 agent 收尾补齐了委派模板/技能/S5 prompt 三处残留强制句（见下）。

- **验收点 1（check_draft 纯读数）**：`grep -n "必须改稿\|通过后才交\|repeat.crossSection 为空\|repeat.crossSection 必须为空\|必须处理\|发现问题就改稿\|有硬伤就改\|改完再查" src/host/workflowRunner.mjs src/modules/craft/defaultWorkflow.mjs src/protocol/workflowRequirement.mjs skills/story-master-writer/SKILL.md` → **0 命中**；`grep -n "tool: 'check_draft'" src/host/workflowRunner.mjs` → 0；`workflowRunner.mjs:1121` 工作方式第 2 条、`:1310` check_draft 描述改观察口径；S5 draft `ensureTools` 只剩 `{key:'context', any:true}`（`:1415-1419`）；`reviseBrief`（`:1464,:1468,:1475`）与 `fixBrief`（`:1592`）去掉强制复检句。新例 `test/workflowRunner.test.mjs:2829`（不调 check_draft 直接交稿 → done、无 nudge、system 含「只作观察，不设通过门槛」）。**主 agent 收尾同步**：`src/protocol/workflowRequirement.mjs:102` 委派模板「写完用 check_draft 自检，发现问题就改稿」→「可以调 check_draft 看一眼读数（只作观察，不设门槛）」；`skills/story-master-writer/SKILL.md:22`「自检改稿…有硬伤就改，改完再查」→「按需看读数…观察，不设通过门槛」；`src/modules/craft/defaultWorkflow.mjs:225` S5 prompt「写完用 check_draft 自检」→「可以调 check_draft 看一眼读数（只作观察…不设通过门槛）」；`test/workflowRequirement.test.mjs:41` 断言同步（并新增「无『发现问题就改稿』」反证）。
- **验收点 2（S4.5 不误报）**：`src/modules/craft/v4gates.mjs:196-205,217` 增 `beatHasLabel`——某拍已出现任一实体 label 时，该拍的 `他/她` 不记给未具名实体；`test/v4gates.test.mjs` +2 例（双实体首拍、真跑同款 4 实体带描述 cast＋addressMap → covered 4/4、failures []）。主 agent 用真跑 S4 拍表/S3.5 addressMap/带描述 antagonist 独立复算：`firstMentionReport → ok true, covered 4, total 4, failures []`（修前 2 条误报）。
- **验收点 3（S4.6/S5.6 占位句不算实质条目）**：`src/modules/craft/plotGates.mjs:38-47,115,116,251` `isPlaceholderKind`（空/`无…`/`不插叙…`/`不设回击…`/`没有…` 视为无实质旧账/爽点）；`test/plotGates.test.mjs` +3 例（真跑同款 12 拍 → flashbackPairs ok true/8 旧账/6 回击/paired 8/issues 0；payoffLanded ok true/payoffs 6；全占位 → 零样本红 1 条不逐拍点名）。主 agent 独立用真跑 S4 拍表复算：flashbackPairs ok true（8/6/8/0 条）、payoffLanded ok true（6 条）——修前 9 条误报清零。
- **验收点 4（partial 写 summary）**：`src/host/workflowRunner.mjs:2188-2193` `result.stopped` 分支 `assembleRunArtifacts()` 后 `record.summary = craft.summarizeRun(record, stageIds)`；`test/workflowRunner.test.mjs:208-216`（tokenBudget 用尽例）断言 `summary.done===false`、`passed`=已过段数、`failedStages` 含未跑段。
- **验收点 5（阈值不漏回写手）**：`src/host/workflowRunner.mjs:1702-1706` `buildContract` 只传 `style:{id,label}`（不传 `limits`）；`test/workflowRunner.test.mjs:724-733` 断言 `stage.output.check.style` deepEqual `[]`、`mode==='reference'`、`content.readings.usedRatio/copyRatio` 仍是 number（旧「style.length>0」断言合法改写为更强形状断言）；`proseRender*.test.mjs` 未改（独立 API 照旧）。
- **验收点 6（门禁）**：主 agent 独立重跑 `npm test` → **1714 例 / 1711 过 / 0 挂 / 3 跳过**（worker 回报 1714/1711；另一次全量出现 1 例瞬时挂、复跑与单跑均绿——`chapters.test.mjs` 单例 8/8，如实记录）；`node tools/acceptance/acceptance.mjs` → **35 过 / 0 挂 / 0 警**；`arch-stats --check ✓`；`number-anchors --check ✓`（1714／35／169／app.js 9,240）；`arch:map:check ✓`；`api-doc --check ✓`；`git diff --stat public/app.js` 空。
- **验收点 7（合法改写逐条）**：① `test/workflowRunner.test.mjs:724` 旧 `style.length>0` → `deepEqual([],…)`＋mode/readings（更强）；② `:1077`「重复（必须处理…）」→「重复读数（供参考…）」＋保留逐项计数＋新增无「必须处理」反证；③ `:1063` 汉字数句原样保留；④ `:208` 原 partial 用例仅追加 summary 断言；⑤ `test/workflowRequirement.test.mjs:41` 委派模板文案改写（由主 agent 收尾）＋反证。无删除/skip/放宽。
- **范围**：改 `src/host/workflowRunner.mjs`、`src/modules/craft/{v4gates,plotGates,defaultWorkflow}.mjs`、`src/protocol/workflowRequirement.mjs`、`skills/story-master-writer/SKILL.md`、测试 4 文件＋生成物回写；未越界、未动端点/MCP/冻结格式/`public/`。

---

## 14. OS-320 批次终局真跑（OS-320e 后复测，2026-12-18，主 agent；一次跑完、无续跑）

运行目录 `tmp/os320-run/run-20261218075548`（隔离临时库＋临时 LOCALAPPDATA＋port 0；默认 14 段，S5 sections=3，无字数阈值；模型 deepseek-v4.1-flash）。

| 项 | 修前（§11，run-20261218060623） | 修后（本次，run-20261218075548） |
|---|---|---|
| 结果 | partial（40 分钟 deadline 在 S5 后截断；11/14 段） | **done 14/14**，`summary={done:true,passed:14,total:14,failedStages:[]}`；全程 **29.2 分钟**（无续跑） |
| 写手 `check_draft` 次数 | 43 次（7/14/22）｜写手 72 turns / 70 tools | **8 次**（3/3/2）｜写手 **32 turns / 31 tools**（降 56%/61%） |
| S5 耗时 | 32.4 分 | **14.8 分（886.9s）**（降 54%）；S4.8 9.2 分（552.6s）；S4 132s |
| 复核 notes | S4.5 2 条误报（朱桂英/方琴「第1拍就用他/她」）；S4.6 9 条误报（8 条缺金额/物证＋1 条无回击） | S4.5 1 条真问题（「窗口办事员」整份拍表没提到该称呼——模型自造实体名，复核如实点名）；S4.6 3 条真问题（第 10/11/12 拍旧账后无回击，复核如实点名）；S5.4 2 条（第 5 件计划未露面＋高潮节摊开 0 件）；S5.6 1 条（高潮拍未写 loss）——**误报清零，均为真问题** |
| 数值阈值漏回 | `check.style` 6 行数字（句均 13–26 等） | `check.style === []`，`check.content.readings` 仍在（coverage 1、usedRatio 1、copyRatio 0、avgSentence 17.3）；委派无「字数/必须」字样 |
| 人格/知识/透明 | persona 10、knowledge 6/notes 2、studyNotes 0；过程 17 traces / editor 26 turns | persona 10（`analysis` 4 键齐）、knowledge 8/notes 1、studyNotes 0；editor 34 turns / 19 tool calls、writer 3 节 32 turns；透明包 md 写出（`.001-她.透明交付.md`）；`process.ok=true`、findings 0；正文 `001-她.md` 3,261 页字符 / 汉字 2,494 / 3 节；句均 16.2 字、≤15 字占 54.4%（模型自选，无短句指令） |
| 改稿/回批 | 3/3 节 revise、8 条回批/3 节改 | 3/3 revise（draftChars 3245→finalChars 3256 等量）、7 条回批/3 节改；audit「遵循蓝图 · 写手物证兑现 92% · 问题 0 条」 |
| 透明包/process | partial 落盘但无 `record.summary` | `record.summary` 完整；§14 数据全部来自该 run 的 record/透明包 |

**未闭环（如实记，不属 OS-320 范围）**：
1. **S5.4 计划兑现复核 2 条**：`planLanding` 按「件」判文字锚（第 5 件「糊收据照片放大，认出住院号前几位」正文里以改写出现，锚未命中）；「高潮节摊开 0 件」因 `landedAt` 写的「第 18 节」对不上 3 节短篇——是拍表 `landedAt` 与 `sections` 不一致时的复核口径问题，属启发式近似（`judgment:heuristic`），留后续工单/不改判定。
2. **`studyNotes=0`**：主编本轮没调 `write_study_note`（工具在清单里、提示词未硬要求；「读书笔记是知识库的一部分」自觉写仍待观察）。
3. **29.2 分钟 > 20 分钟目标**：S4.8 9.2 分 + S5 14.8 分 + 前段 4.5 分构成；写手侧每节仍 1×7 件取上下文工具（固定 24 次调用）+ check_draft 8 + revise/review/fix；S5 `maxTurns` 24 上限未删（没撞上，turns 10/12/10）。效率还可压（工具面收拢/去掉必读项），不属 OS-320 收口。
4. **studyNotes 字段缺失时** `read_story_facts`/透明包含 `knowledge` 有 1 篇（修前 2 篇）——模型自选，不是丢需求。

**批次结论**：OS-320 a–e 五子单全部验收通过；真跑从「partial + 43 次 check_draft 循环 + 11 条复核误报 + 阈值漏回 + 无 summary」到「**done 14/14、29.2 分钟、8 次 check_draft、复核零误报、无字数句、summary 完整**」。**归档条件满足**（批次总单转 archive；BOARD/HANDOFF 收口）。
