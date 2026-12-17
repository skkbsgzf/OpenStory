# OS-303 · 双线叙事与「计划性复仇」：插叙账本、提前布局表、爽点兑现闸

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 0d92658；插叙账本＋计划表落库＋三道内容闸 plotGates）
日期：2026-12-14。完成：2026-12-14 晚。分支：`develop`。来源：作者 2026-12-14 三条口径——①「需要一点插叙，把大头铺垫在主角小时候」；
②「主角理智隐忍，前期无情绪防守，实际一直在筹划」；③「高潮要把准备工作一起甩出来，对方气急败坏时美美遁走，恶有恶报」。
对应 OS-297／301 之后的**内容判据缺口**：定义驱动与「v4 十段＋两道闸」已就位，但没有任何一处要求
「旧账与当下回击成对」「主角的计划必须在正文兑现」「爽点必须有可见代价」。这三件现在全靠作者肉眼，不靠流水线。

## 目标

让流水线自己保证三件事，且**全部落在定义数据与纯函数闸里，不改编排器主干**：

1. 插叙成账：每条插叙带着金额与物证，且必须在当下有一次它对应的回击；
2. 计划可见：主角「提前做完的事」是表（`planSteps`），每件都要在正文露面，且至少三件在**高潮那节**摊开；
3. 爽点有价：至少三个爽点拍，其中高潮拍必须写清**对手失去什么**（`loss`）与**主角如何全身而退**（`exit`）。

死线照旧只计分：三个闸都**不阻塞**，判完写进 `record.stages[].score.notes` 与报告，流程继续。

## 审单批注（2026-12-14 18:3x，动工前核对代码后的修订）

原任务表方向正确，但有六处会让「全绿 + 真跑」这条验收直接过不去。逐条改在下方任务表里：

| # | 原稿的问题 | 实测依据 | 处置 |
|---|---|---|---|
| A | `sections: 10 → 18`，但分节指令写死 12 拍 | `workflowRunner.mjs` 第 89／100 行 `const beats = 12`；`part=1` 时算出 `第 1–0 拍` | `sectionBrief`／`beatRangeBrief` 改为接收真实拍数；`sections > beats` 时区间单调不减、每节至少落 1 拍。判据：18 节 × 12 拍无空区间 |
| B | 「`scored:false` 照既有口径」是错的 | `scoreOf` 只在段**不在** `craft.stageIds()` 时给 `scored:false`；新段一旦进 `STAGES` 就有分，而 `craftScore` 无分支 → craft=0／form=0 → `degraded:true` → `runOneStage` 因 `form < formTarget` **连跑两次**并拉低均值 | 三个闸各给 `formScore`／`craftScore` 分支（form 按「问题条数」折算，craft 按「通过率」），且闸段不进自修重试 |
| C | `planLanding(planSteps, sections)` 第二参没有来源 | 闸段只拿得到 `rawOutputs.S5.text` 全文，没有分节数组 | 改签名 `planLanding(planSteps, body)`，内部按 `1、` 标记切节（与 `v4gates.sectionsOf` 同口径）；「高潮那节」＝正文最后一节 |
| D | 测试面只列 2 份 | OS-301 实测连带变红 6 份：`craftWorkflow`／`workflowDefinitions`／`workflowViews`／`workflowRunner`／`workflowSpec`／`numberAnchors` | 任务 6 扩为「新增 1 份 + 对齐 6 份」；前端 `STAGE_LABEL`／`FALLBACK_STAGE_IDS` 同步 10→13 |
| E | 新字段不进故事源 | `buildPlotPlanEntries` 只承接 `function／prop／who／chars／noveltyTags／firstMention`，`flashback.amount`／`payoff.loss`／`planSteps` 写库时被静默丢弃 | 任务 2b：把三字段接进 plot 条目（`fact.data/v3` **加字段不改名**，旧条目缺字段不判红）；不落库就等于正文依据仍在记录里，分层白做 |
| F | 提示词原则没写明，会反复打架 | S5 现有五条硬约束与 S5.5 闸重复 | 本单立一句判据：提示词**可以**给「写什么／多长／结构顺序」，**不可以**给「质量判据」；顺手删掉 S5 那五条（已由 S5.5 承担） |

## 动工前必读

- `src/protocol/workflowSpec.mjs`（`GATES`／`GATE_NOTES`／`isGateStage` 三形态互斥的校验）
- `src/modules/craft/v4gates.mjs`（两道既有闸的写法：纯函数、零 I/O、`judgment:'heuristic'`＋一句不许夸大的说明）
- `src/modules/craft/defaultWorkflow.mjs`（S4／S5 现文案；S5 已有 `sections:10`、`contract:true`）
- `src/host/workflowRunner.mjs`（`runGateStage`：闸要全文，record 只留 200 字预览）
- `test/v4gates.test.mjs`／`test/workflowSpec.test.mjs`（闸白名单↔实现逐条对表的既有判据）

## 任务

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 三个闸名进白名单 | `src/protocol/workflowSpec.mjs` | `GATES` 追加 `flashbackPaired`／`planLanded`／`payoffLanded`；`GATE_NOTES` 三句同源说明（错误提示、文档、控制台共用） |
| 2 | 三个闸的纯函数 | `src/modules/craft/plotGates.mjs`（新建，约 220 行） | `flashbackPairs(beats)`／`planLanding(planSteps, body)`（**第二参是正文，不是分节数组**，见批注 C）／`payoffLanded(beats, brief)`；回 `{ok, issues[], measured, judgment:'heuristic', note:PLOT_JUDGMENT_NOTE}` |
| 2b | 新字段进故事源 | `src/modules/fact/fact/planEntries.mjs` | plot 条目承接 `flashback`／`payoff`（写进 `fact` 行的可读描述＋保留结构化字段），`planSteps` 落 `rhythmSpec` 同级新键；**加字段不改 `fact.data/v3` 版本名**，旧条目缺字段不判红。判据：`buildPlotPlanEntries` 跑一份带新字段的拍表，条目里能读回三字段 |
| 3 | 阶段表与分口径 | `src/modules/craft/workflow.mjs` | `STAGES` 追加 `S4.6`（插叙配对）／**`S5.4`（计划兑现，原写 S4.7——它要读正文，只能排在成稿之后）**／`S5.6`（爽点兑现）；**`formScore` 与 `craftScore` 各给三条分支**（批注 B：不给分支就是 form=0→degraded→连跑两次＋拉低均值） |
| 4 | 内置定义扩段与提示词 | `src/modules/craft/defaultWorkflow.mjs` | S3.5 追加 `planSteps`（≥5 件：`when／what／evidence／landedAt`）；S4 追加 `flashback:{debt,amount,prop}` 与 `payoff:{kind,loss}`；S5 `sections:18` 且提示词写明双线交替与「插叙≤400 字、每节回当下」；**同时删掉 S5 那五条质量硬约束**（批注 F：它们归 S5.5 闸）；三闸段插在 S4.5 之后／S5.5 之前 |
| 5 | 句柄扩面 | `src/modules/craft/index.mjs` | `flashbackPairs`／`planLanding`／`payoffLanded`（**取值函数形式**——裸常量会被能力解析层静默丢掉，OS-301 已踩过一次） |
| 5b | 编排器两处修正 | `src/host/workflowRunner.mjs` | ① `sectionBrief`／`beatRangeBrief` 接收真实拍数（批注 A）；② `runGateStage` 分派三个新闸；③ 闸段不进自修重试（`attempt` 恒 1，不吃 `maxAttempts`） |
| 6 | 用例 | 新增 `test/plotGates.test.mjs`（8 例）＋**对齐 6 份既有测试** | 新增：三闸正反例各 2；`GATES` ↔ `plotGates` 导出逐条对表；坏定义（闸名未登记）被 `validateWorkflowDefinition` 点名。对齐：`craftWorkflow`（stageIds 10→13）／`workflowDefinitions`（内置段表 deepEqual）／`workflowViews`（段表）／`workflowRunner`（`STAGE_JSON` 桩＋段数＋`summary.passed`）／`workflowSpec`（段数＋`gate` 断言＋同源）／`numberAnchors`（用例数） |
| 7 | 面板最小档 | `public/views/workflowViews.mjs` | `STAGE_LABEL`／`FALLBACK_STAGE_IDS` 10→13；新增闸在进度列表显示「通过／N 条问题」＋一句 `note`；不新增设置项 |

## 不做

- 不改 `workflowRunner.mjs` 主干（闸段已支持；只需执行 `plotGates` 的三个函数）；
- 不做「自动重写到闸通过」（自修环已有 `maxRounds` 与 craft 目标，别叠第二套）；
- 不碰磁盘格式名（`openstory.workflow-def@1` 不变；新增字段都是可选，旧定义照跑）；
- 不把爽点判定交给模型（那是「让模型自检＝没有闸」的老毛病）。

## 验收

1. `node --test test/plotGates.test.mjs test/workflowSpec.test.mjs test/workflowRunner.test.mjs` 全绿；
2. `npm test`、`node tools/acceptance/acceptance.mjs`、`npm run arch:check`、`npm run api:doc:check`、`npm run arch:map:check`、`npm run branch:check` 全绿，数字锚按 `node tools/number-anchors.mjs --write-docs` 回写；
3. **真跑一条**（夹具：本单附的 C 案输入）：

   ```
   root=<临时库>  bookId=c-jiazu  idea=家族群骂我不管妈，我把住院单、转账、护工单一条条贴进去，最后放母亲的语音
   characters=沈砚秋,三舅沈国栋,二姨沈国芳,表弟沈亮  tropes=清算,打脸,插叙,全身而退  wordsMin=9000 wordsMax=12000
   ```

   断言：S4 输出 `beats` 里 `flashback` ≥6 条且每条有 `amount`；`payoff` ≥3 条且其中一条 `loss` 非空；`planSteps` ≥5 且 `planLanding` 报 `ok:true`；三个闸段在 `record.stages` 里都有 `score.notes`（不阻塞）；S5 正文小节数落在 12–20。
4. 报告三个闸各自 `measured` 的真实读数（不许只说「通过」）。

## 纪律

- 一切写盘仍走既有协议（`hostWrite`／`fact.write`／`chapter.write`），不新开通道；
- 闸是**纯函数**：零 I/O、零模型调用、同输入同输出；判定性质写清 `judgment:'heuristic'` 与一句「抓结构不抓优劣」；
- 提示词改动逐字可对照（旧文案进 git diff，不许悄悄换口径）；
- 本单不合并 `main`，与 OS-297～302 同批等作者裁定。

## 施工回报

**结论：三条内容判据（插叙成账／计划可见／爽点有价）已落成三道确定性闸；十三段定义、句柄、面板、
用例全套到位；门禁全绿，真跑一条跑到 `status: done`（13/13）。**
唯一未达成的是验收第 3 条里「`planLanding` 报 `ok:true`」——**真模型这一篇没把 7 件计划全兑现，
闸如实判了 `false`**。这不是闸的缺陷，反证见「验收记录」④。

### 一、交付物（按任务表）

| # | 交付 | 实况 |
|---|---|---|
| 1 | `GATES`／`GATE_NOTES` 三条 | `src/protocol/workflowSpec.mjs` 追加 `flashbackPaired`／`planLanded`／`payoffLanded`；同源说明一句三处共用 |
| 2 | 三道纯函数 | `src/modules/craft/plotGates.mjs`（新建 300 行）：`flashbackPairs`／`planLanding(planSteps, body)`／`payoffLanded`；零 I/O、零模型调用，报告恒带 `judgment:'heuristic'` 与 `PLOT_JUDGMENT_NOTE` |
| 2b | 新字段进故事源 | `src/modules/fact/fact/planEntries.mjs`：`flashback`／`payoff` 进条目一级字段＋`fact` 行可读描述；`planSteps` 挂**第一拍** `rhythmSpec.planSteps`（别处不复制）；`fact.data/v3` 版本名不变，旧条目缺字段不判红 |
| 3 | 阶段表与分口径 | `src/modules/craft/workflow.mjs`：`STAGES` 十段 → **十三段**（`S0 S1 S2 S3 S3.5 S4 S4.5 S4.6 S5 S5.4 S5.5 S5.6 S6`）；`formScore`／`craftScore` 各给闸段分支（form 按问题条数折算、craft 按通过率）；`summarizeRun` 只数本定义的段 |
| 4 | 内置定义 | `src/modules/craft/defaultWorkflow.mjs`：S3.5 加 `planSteps`（≥5 件）；S4 拍表加 `flashback{debt,amount,prop}` 与 `payoff{kind,loss,exit}`，`split: 3`；S5 `sections: 18` 且**删掉五条质量硬约束**（批注 F）；三闸段插 S4.5 之后／S5.5 之前 |
| 5 | 句柄扩面 | `src/modules/craft/index.mjs`：三个新闸一律**取值函数**形式（`flashbackPairs: () => flashbackPairs`），裸常量会被能力解析层静默丢掉 |
| 5b | 编排器 | `src/host/workflowRunner.mjs`：闸段 `attempt` 恒 1（不进自修）；记录行加 `gate` 摊平读数（`ok`／`issues`）；`shapeOutputs` 的 S3.5 补 `planSteps`；新增只读正文通道 `writers.readChapter` |
| 6 | 用例 | 新增 `test/plotGates.test.mjs`（12 例）＋对齐 6 份既有测试；另在 `test/plotPlanEntries.test.mjs` 补 2 例把批注 E 的判据落成断言 |
| 7 | 面板最小档 | `public/views/workflowViews.mjs`：`STAGE_LABEL`／`FALLBACK_STAGE_IDS` 10 → 13；闸段显示「闸：通过／未通过 · N 条问题 · 一句 note」，不再显示 form/craft（闸只有通过与否，显示分数会让作者以为能靠打磨过关） |

### 二、批注 A–F 逐条处置

- **A**：`sectionBrief`／`beatRangeBrief` 接收真实拍数，18 节 × 12 拍无空区间（用例 `workflowRunner` 覆盖区间单调）。
- **B**：三闸各给 form/craft 分支；闸不进自修（用例断言 `attempts === 1`）。
- **C**：`planLanding(planSteps, body)` 第二参确为**正文**，内部按 `1、`／`1.` 切节（与 `v4gates.sectionsOf` 同口径），「高潮那节」＝正文最后一节。
- **D**：实际连带变红 7 份（比预估多 `plotPlanEntries`），已全部对齐。
- **E**：三字段真进故事源，判据已落成 2 条用例（结构化字段可读回、`fact` 行含金额与代价、计划表只挂第一拍）。
- **F**：S5 提示词只留「写什么／多长／结构顺序」，五条质量判据删除（由 S5.5 闸承担）。

### 三、主线外的两处修正（不在原任务表，实测逼出来的）

1. **续跑时闸拿不到正文**：record 只留 200 字预览，闸要全文。加了 `writers.readChapter` → `latestChapterBody`（读 `正文/` 下最新章）。
   读不到只记 `warn` 并把该段判 `partial`，**不写假 `passed`**（用例：无读通道 → `status: 'partial'`）。
   反证：另起进程从盘上读回 10328 字的正文复判，三道闸读数与跑时**逐字一致**（见验收记录③）。
2. **`planSteps` 写库时只活在编排态里**：`writeFact` 改为读 record 取 S3.5 的 `planSteps` 再传给 `buildPlotPlanEntries`（读 record 而非闭包变量，续跑也成立）。

## 验收记录

### ① 门禁

| 门禁 | 结果 |
|---|---|
| `npm test` | **1542 例 / 1539 过 / 0 挂 / 3 skipped**（exit 0） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `npm run arch:check` | ✓（ARCHITECTURE.md 生成段 53 行数据一致） |
| `npm run api:doc:check` | ✓（160 端点 / 23 模块） |
| `npm run arch:map:check` | ✓ |
| `npm run branch:check` | ✓（施工面 5/5、面向用户文档 5/5、23/23 manifest 登记） |
| `node tools/number-anchors.mjs --write-docs` | 两遍：第一遍回写 1542 例与 4 处文档锚，第二遍「无需回写」 |

### ② 真跑（夹具＝本单 C 案）

临时院子 `%TEMP%/os303-run/la` ＋ 临时库 `.../lib`，daemon 8899，`bookId=c-jiazu`。**未触碰真实库。**

```
status: done   passed 13/13   form 91.2 / craft 81.8 / score 82.8   qualified true
degradedStages: ['S4.5']（既有闸，与本单无关）
S5 正文：10328 字符 / 18 节 / 汉字 7226（目标 9000–12000，未达标但不阻塞）
```

验收第 3 条逐项：`flashback` 12 条（每条带 `amount` 与 `prop`）✓；`payoff` 12 条（`loss`/`exit` 全非空）✓；
`planSteps` 7 件 ✓；S5 小节 18（落在 12–20）✓；三闸段都有 `score.notes` 且**不阻塞**（都 `status: passed`）✓；
`planLanding` 报 `ok:true` ✗（见下）。

### ③ 三道闸的 `measured` 真实读数（验收第 4 条）

| 闸 | `ok` | `measured` | 问题 |
|---|---|---|---|
| S4.6 `flashbackPaired` | **false** | `{flashbacks:12, payoffs:12, paired:11, unpaired:[12]}` | 1 条：第 12 拍的旧账（三舅收「养老钱」说帮存定期、存单写三舅名）在这之后没有任何回击 → 白铺垫。form 100 / craft 80 |
| S5.4 `planLanded` | **false** | `{steps:7, landed:6, inClimax:0, missing:[「逐屏录屏」那件]}` | 2 条：第 5 件计划正文一次没露面；高潮那节只摊开 0 件（< 3）。form 100 / craft 60 |
| S5.6 `payoffLanded` | **true** | `{payoffs:12, climax:12, hasLoss:true, hasExit:true, need:3}` | 0 条。form 100 / craft 100 |

对照既有两道闸：S4.5 `firstMention` `ok:false` 2 条（沈国芳／沈亮首现用「他/她」，名字后置）；S5.5 `readability` `ok:false` 2 条（段首为人物 0.243 < 0.6；15 节无因果/转折句）。

### ④ `planLanded` 判 `false` 是内容缺口而非闸缺陷（反证）

另起进程、从盘上读回正文与记录复判（新读通道的真实演练）：

```
[复判 原样正文]  ok:false  {steps:7, landed:6, inClimax:0}          ← 与跑时读数逐字一致
[反证 真计划表 + 末节摊开]  ok:true  {steps:7, landed:7, inClimax:7}  ← 同一份 7 件计划
```

即：**闸对同一输入给同一结论**（确定性成立），且当正文把准备工作在高潮节摊开时它会给 `ok:true`。
真跑判 `false` 的原因是真模型漏了 1 件、且高潮节一件也没摊——这正是本单要抓的东西。
（注：闸按**首个命中节**判落地，所以「往末节补一句」不能把 `inClimax` 救回来；要过闸必须真在高潮节摊开。
这条口径有意为之：只认第一次出现的位置，才挡得住「前面提过就算数」。）

### ⑤ 顺手记下的两条实测经验（与代码注释同源）

- 带 reasoning 的模型会把 `maxTokens` 全花在思考上（`finish_reason:'length'`、`content` 为空、`reasoning_tokens` 等于额度）：
  这是额度问题，不是「模型不会写」。一节 4400 是基线（2200 时每节都要先白跑一次再翻倍），
  S4 这类分节排拍单发要 8000（4000 时空转、8000 时 81s 交回 1780 字可解析 JSON）。
- `split: 3` 是因为分 2 节时每发输出翻倍、实测撞 provider 的 120s 短任务上限（`PROVIDER_SHORT_TASK_LIMIT_MS`，aborted）；
  超时即 abort 不重试（重试属长任务编排，`maxAttempts` 管的是质量不达标）。

### ⑥ 副作用与清理

- 临时库 `正文/` 里 `001-沈砚秋.md`（首轮 partial 残留）与 `002-沈砚秋.md`（终稿）都在 `%TEMP%/os303-run/lib`，**不是真实库**；
- 隔离 daemon（端口 8899）已停，临时目录已删（读数已抄进本单）。

## 后续（不在本单）

- 真跑暴露的写作缺口（高潮不摊计划、旧账白铺垫、可读性三低）属**提示词与模型能力**问题，
  建议另立一单专攻 S5 的「高潮摊开」写前契约（`contract:true` 已具备，缺的是把 `planSteps` 塞进分节指令）。
- 本单不合并 `main`，与 OS-297～302 同批等作者裁定。

