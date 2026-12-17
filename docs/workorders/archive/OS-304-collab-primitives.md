# OS-304 · 人机协同原语与 workflow 协作机制：提问卡／批注／冻结／改稿、`pause`、`inject`

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 3e488bf；提问卡／批注／冻结／改稿七端点＋7 MCP＋pause 段＋inject）
日期：2026-12-15。分支：`develop`。来源：作者 2026-12-15 三阶段产品蓝图——

> 「Stage1：人机协同，Agent 整理出一系列问题，跟用户确认细节，更新故事大纲。
> Stage2：Agent 独立运行全套工具流程……产出初稿。
> Stage3：人机协同，用户基于文档进行标注、点评等，Agent 基于过程中沉淀的数据，进行改稿、润色……
> **整个过程我希望避免写死，先从工具链角度，补全人机协同的体验。再通过 workflow 的一些机制，确保其中的一些，调用链条通顺，可靠。**」

对应缺口：OS-297～303 已把「定义驱动＋闸」做通，但**人机只在一头一尾出现，中间没有交换面**——
提问／作答／批注／冻结／改稿一个都没有，流水线也只有一个单向的「跑完或跑挂」，
没有「跑到这里停下来等作者拍板」和「把上游清单摊进这一节提示词」的机制。
外加 KNOWN-GAPS **G13**（S5 分节指令拿不到 `planSteps`，S5.4 闸抓出来的缺口流水线自己不改正）。

## 目标

按作者口径「**先补全工具链，再用 workflow 机制把调用链接通**」，分三批：

1. **P0 三原语**：`ask/answer`（提问卡）、`annotate/revise`（批注＋改稿）、`freeze`（冻结）——
   纯函数放 `craft.workflow@1` 句柄，文件读写与模型调用放宿主 handler；七个端点 + 七个 MCP 工具；
2. **P1 机制**：workflow 段形态从三种扩为**四种**（`prompt`／`steps`／`gate`／**`pause`**）；
   提示词段新增 **`inject`**（把上游某清单在指定那节摊进提示词）；
3. **P2 接上**：默认定义 S5 挂 `inject: [{ from:'S3.5.planSteps', at:'last', … }]`，**G13 结案**。

## 口径与边界（施工中立的规矩）

- **过程数据不进故事源**：答案与批注不是作品事实，不落 `fact.data/v3`（`FACT_LAYERS` 只有 worldview／character／plot 三档）。
  落 `<库>/.openstory/collab/*.json`：`asks.json`／`annotations.json`／`freezes.json`／`revisions.json`。**（偏离：原建议落 fact）**
- **纯函数与 I/O 分开**（R-a／R-b）：`src/modules/craft/collab.mjs` 零 I/O、零模型调用；
  读写与 `runTextOnce` 只在 `src/api/handlers/collab.mjs`。
- **改稿硬口径**：指令写明「改哪里／改成什么／不许动哪里」；输出闸挡空／代码块围栏／短于原文 60%；
  **不过闸不写盘、不消耗批注**；写回走带 `.history` 备份的 `writeChapterWithBackup`。
- **空清单不出文本**：`inject` 的清单拿不到或为空就不渲染（出空指令会让模型以为已经交代过）。
- 新端点登记铁律：契约分片 → `tools/acceptance/moduleCoverage.mjs` 白名单 → `test/numberAnchors.test.mjs` 总数。

## 交付物

| 批 | 交付 | 位置 | 实况 |
|---|---|---|---|
| P0 | 三原语纯函数 | `src/modules/craft/collab.mjs`（新建 233 行） | `COLLAB_SCHEMA`／`ANNOTATION_KINDS`（不要解释／节奏／加物证／改人称／其他）／`ANNOTATION_SCOPES`／`normalizeAskQuestions`／`applyAnswers`／`normalizeAnnotation`／`openAnnotations`／`isFrozen`／`buildRevisePrompt`／`checkReviseOutput(raw,{original,minRatio:0.6})`；零 I/O |
| P0 | 句柄扩面 | `src/modules/craft/index.mjs` | `craft.workflow` 追加 9 个成员，**全经取值函数**（裸常量会被能力解析层静默丢掉） |
| P0 | 七端点 | `src/api/contracts/workflow.mjs` | `collabAskCreate`／`collabAsksGet`／`collabAnswer`／`collabAnnotationsGet`／`collabAnnotate`／`collabRevise`／`collabFreeze`；枚举参数写 `string`、取值在注释与 handler 判（契约校验只认七种基本类型） |
| P0 | 七个 handler | `src/api/handlers/collab.mjs`（新建 247 行） | `craftOf`／`loadJson`／`saveJson`／`joinRoot`（拦越界）／`uid`；`annotate` 回调 `quoteFound`；`revise` 链 `openAnnotations → buildRevisePrompt → runTextOnce → checkReviseOutput → writeChapterWithBackup → 标 resolved＋写 revisions.json` |
| P0 | 注册与白名单 | `src/api/registry.mjs`／`tools/acceptance/moduleCoverage.mjs`／`test/numberAnchors.test.mjs` | `HOST_HANDLERS` 并入 `collabHandlers`；白名单新组 7 条；端点 **167**（宿主 **103**、模块 64） |
| P0 | 用例 | `test/collab.test.mjs`（新建 428 行，**17 例**） | 8 条纯函数＋真 daemon 7 端点（含自建假 OpenAI 上游 `createServer`、`nextProviderText` 控输出、`provider-config.json` 落 `courtyardPath`） |
| P1 | 第四段形态 `pause` | `src/protocol/workflowSpec.mjs` | `normalizePause`／`isPauseStage`；`validateWorkflowDefinition` 形态互斥扩为四种，`forms.length > 1` 拒收 |
| P1 | `inject` 校验与渲染 | `src/protocol/workflowSpec.mjs` | `normalizeInject`／`injectionApplies`／`renderInjection`；`inject` 只许挂提示词段，挂其它形态报「inject 只能挂在提示词段」；`at:'last'` 即最后一节 |
| P1 | `resolveRef` 带点阶段 id 修正 | `src/protocol/workflowSpec.mjs` | 原先 `S3.5.planSteps` 被切成 `S3→5→planSteps` 恒 `undefined`；改为**最长前缀＝已有阶段 id** 匹配 |
| P1 | 编排器 | `src/host/workflowRunner.mjs` | `runWorkflow({… pauseGate})`；`injectionsFor`（本次运行 `rawOutputs` 优先、退到 `stageContext()`，取不到记 `warn` 不假注入）；三处 `callStage` 追加注入（sections／split／单发）；`pause` 段分支（未放行 → `status:'paused'`、`record.pause`、`leaseUntil=0`、`pushEvent('pause')`；放行 → 记 `passed`＋`output.pause.released`，`score.scored=false`） |
| P1 | `pauseGate` | `src/api/handlers/workflow.mjs` | 读 `.openstory/collab/asks.json`：`pause.askId` 指的卡 `status==='answered'` 才放行；没挂卡即放行 |
| P2 | S5 挂注入（G13 结案） | `src/modules/craft/defaultWorkflow.mjs` | S5 `inject: [Object.freeze({ from:'S3.5.planSteps', at:'last', title:'计划兑现（S5.4 闸要查）', fields:['when','what','evidence'], note:'…摊不开就过不了 S5.4 计划兑现闸。' })]` |
| P2 | 用例补强 | `test/workflowSpec.test.mjs`／`test/workflowRunner.test.mjs` | +5 例（pause 第四形态／inject 校验／renderInjection／默认定义 S5 挂注入）＋dotted ref；+3 例（pause 停／pause 放行／inject 只进 18/18 节） |
| MCP | 七工具 | `src/host/mcp.mjs`／`src/protocol/mcpToolSemantics.mjs` | `openstory_collab_ask_create`／`_asks`／`_answer`／`_annotations`／`_annotate`／`_revise`／`_freeze`（全走 `daemon()` 薄适配）；语义 4 条 `create()`／3 条 `read`；工具面 **80 → 87** |
| MCP | 文档与声明 | `docs/mcp/collab.md`（新建）／`docs/mcp/OVERVIEW.md`／`skills/build-project/SKILL.md`／`references/tool-cheatsheet.md`／`test/os265Compose`／`os266FactGraph`／`os267FactIncrement`／`os274PlotStandardLine` | 工具数 87 五处对齐；build-project frontmatter 逐名声明全部 82 个非升级工具（含 7 个 collab）；速查表补「人机协同（7）」一节；四个既有测试的 `MCP_TOOL_NAMES.length, 80 → 87` |

## 不做（本单边界）

- **界面最小入口没做**：作者路线表 P0 写「界面给最小可用入口」，本单只交端点＋MCP，前端还没任何入口
  （见「后续」）；这是本单唯一的显式欠项。
- 不做「用模型判断要不要停下来问作者」——`pause` 挂 `askId` 时只认卡 `answered`，确定性判。
- 不改 `fact.data/v3` 磁盘格式名与任何既有端点形状。
- 不做自动多轮改稿（一次 `revise` 只吃当前 open 批注，改完标 `resolved`）。

## 验收记录

### ① 门禁（2026-12-15）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1566 例 / 1563 过 / 0 挂 / 3 skipped** |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `npm run arch:check` | ✓（生成段 53 行数据一致；技能 3,557 字节） |
| `npm run api:doc:check` | ✓（**167 端点 / 23 模块**） |
| `npm run arch:map:check` | ✓ |
| `npm run branch:check` | ✓（施工面 5/5、面向用户文档 5/5、23/23 manifest 登记） |
| `node tools/number-anchors.mjs --write-docs` | 两遍：回写 1566 例／端点 167／app.js 9,240 行；文档锚「无需回写」 |

### ② 提交切分

| 提交 | 内容 |
|---|---|
| `3e488bf` | P0：三原语纯函数＋七端点＋handler＋17 例测试 |
| `b192fa3` | P1/P2：`pause` 第四形态＋`inject`＋默认定义 S5 注入（G13 结案）＋runner 接 `pauseGate` |
| 本单末次提交 | MCP 面：7 工具＋语义＋`docs/mcp/collab.md`＋87 计数对齐＋台账回写 |

### ③ 实测说明

- `pause` 停在段前，**不改 `status` 以外任何字段**；放行重跑同一定义时 `wasPaused` 与 `prior` 都成立才过
  `pauseGate`，不会出现「一跑就过」的假停。
- `inject` 的测试用真 18 节断言：计划清单只出现在 `at:'last'` 那一节（第 18 节），前 17 节逐节不含；
  清单为空时渲染结果为空串（不出空指令）。
- `collabRevise` 的用例覆盖了「模型输出被输出闸挡住 → 不写盘、批注保持 open、不新增 revisions 记录」与
  「通过 → 盘上文本与 `revised.trim()` 一致、`.history` 下出现 `第01章.md.bak-<stamp>` 备份」。

### ④ 偏离说明（必须向作者报备）

1. **协同数据落 `.openstory/collab/*.json` 而不是故事源 fact**——理由是 `FACT_LAYERS` 只有
   worldview／character／plot 三档，答案与批注不是「作品事实」；已在契约注释、handler 头注、MCP 描述、
   `docs/mcp/collab.md`、`skills/build-project/SKILL.md` §3.9 写明。
2. **P0 的界面最小入口未做**（详见「后续」第 1 条）。
3. `docs/number-anchors.json` 的「测试文件」锚与 `api-doc` 的端点测试覆盖（**154/167**）未变：
   collab 7 端点由 `test/collab.test.mjs` 走真 HTTP 验，未按端点 id 字面登记，故未计入覆盖率统计。

## 后续（不在本单）

1. **界面最小入口**：正文页／故事源页加「批注」「提问卡」「冻结」三个最小入口，
   `workflow` 面板显示 `paused` 与暂停原因（`record.pause`），让作者不靠 MCP 也能用这三样；
2. **Stage1 大纲回写**：`answer` 的答案目前只落在 `asks.json`，还没自动进故事大纲／`fact`，需另立口径决定哪些答案要转成 plot 条目；
3. **V11**（历史 record 的 `output.text` 兼容口）仍待作者裁定（A 补兼容口／B 只立口径，建议 B）；
4. OS-297～304 何时合 `main` 待作者裁定。
