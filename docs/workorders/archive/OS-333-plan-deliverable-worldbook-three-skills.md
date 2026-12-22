# OS-333：方案交付件（独立插件 plan）＋世界书事实读写＋三技能收口＋人物/分段参数

- 日期：2026-12-22
- 状态：已交付（develop）
- 验收面：both（后端/插件/契约/测试可代验；方案页签与分段滑块须开工作台亲验）
- 前情：作者 2026-12-22 三轮口径——①分段参数（0–100，默认 50，越小越碎；台词独立成段）②对白/人物专项（声口/动作/习惯/状态/信息转译，默认倾向不写死）③技能收口为编剧/文笔/人物三份，工具链条精简④透明交付件转正为「方案交付件」，进官方插件体系与文件管理体系；事实与归档设定进世界书，经读写世界书运行；一步做到底。

## 1. 改动

### 1.1 方案交付件（独立模块 `plan` / 显示名「方案」）
- 新增 `src/modules/plan/{module.manifest.json,index.mjs,handlers.mjs,planStore.mjs}`（workbench，端点 `planList`/`planWrite`，页签 `plan`）。
- 命名表新增 `plan` 行：目录 `方案/`、日志模块 `方案`、契约域 `plan`；产物中心自动盘点 `方案/` 分组，预览/版本/恢复复用 `artifacts/file`。
- 落盘 `方案/<bookId>/index.json`（节索引＋批次历史）、`sections/NN.md`、`batches/bNNN.md`；按节 sha256 判变更，未改不立批；改写节带 `.history` 备份（prose.write 通道）；批次文档含确定性行级 diff。
- 编排器：`src/host/workflowPlan.mjs` 把 rhythm 拆为「总方案＋逐节方案」；收尾经 `writers.writePlan → invokeEndpoint('planWrite')` 写入，`record.plan` 记批次；不再生成 `.透明交付.md`（生产移除，旧回调仅测试兼容）。
- 页面 `public/views/planPage.mjs`：列当前节与批次，点击经 `artifacts/file` 预览全文；`registry`/`app.js`/`pageMatrix` 接线。

### 1.2 世界书事实读写
- `hostTools.invokeEndpoint` 白名单增 `planWrite`、`referenceGet`、`referenceNoteGet`、`referenceNotePut`；`referenceNotePut` 契约/处理器支持可选 `actor`/`meta`。
- 工作流处理器注入 `worldbook` 适配器（index/read/write）；编排器加 `read_worldbook` 工具（主编与写手可用）、S3/S4.8/S5 提示词注入世界书摘要。
- 新增 `src/host/workflowWorldbook.mjs`：S0.5 背景→设定/背景.md；S3 人物→人物/<名>.md（含声口/动作习惯/身份地位/此刻状态）、关系.md；S3.5 视角与信息差/计划表；S4.8 新概念→设定/新概念.md；只写 `世界书/方案/<bookId>/`，不改作者手写笔记；同文跳过。
- 默认流水线不再自动写故事源 fact（`writers.writeFact` 调用移除）；`fact.write` 步骤能力保留供自定义定义。

### 1.3 三技能收口＋人物字段＋分段参数
- 删除 12 个旧 craft 技能合并为：`skills/story-craft/SKILL.md`（编剧）、`skills/prose-craft/SKILL.md`（文笔）、新增 `skills/character-craft/SKILL.md`（人物：声口/动作模式/习惯/状态/对话结构/信息转译；默认倾向不写死）；S4.8/S5 均只挂三份；技能路由与测试同步。
- S3 人物卡新增 `voice`/`actionHabit`/`standing`/`state`；S5 提示词加台词独立成段、写台词动作前查世界书人物档、口癖克制。
- `workflowSpec` 新增第五参数 `segment`（0–100，默认 50，weight 0 不参与温度）；`renderWorkflowParamsBrief` 与 `workflowViews` 滑块/提交；`segmentProbe`（段均句数、超 2 句段、台词夹叙、一段多台词）进 `check_draft` 与改稿回执。
- 工具精简：写手移除 `read_exemplars`/`read_craft_notes`/`measure_text`，提示与技能文档同步。

## 2. 验证

- 全量单测 `npm test`：**1744 例 / 1741 过 / 3 跳过 / 0 挂**（新增 `test/planDeliverable.test.mjs` 7 例：批次/差异/noChange/历史、世界书映射、方案内容构造、分段参数与探针、invokeEndpoint 分派、runWorkflow 归档）。
- 验收门禁 `node tools/acceptance/acceptance.mjs`：**35 过 / 0 挂 / 0 警**。
- 数字锚/架构统计/接口文档/架构图 `--check` 均一致（端点数 171、模块 25＝10 内核＋13 工作台＋2 宿主面、测试文件 207、app.js 9,247 行）。
- 冒烟：`invokeEndpoint('planWrite')`、`referenceNotePut(actor)`、`referenceGet` 与 `runWorkflow` 世界书归档路径实测通过（隔离临时库/临时 LOCALAPPDATA）。

## 3. 局限/后续

- 未跑整条真实 LLM 工作流（作者「先不跑长用例」口径仍适用）；方案页签与分段滑块需开工作台亲验。
- 工具融合只做了安全子集：`read_editor_order`/`read_beats`/`read_story_facts`/`read_previous_sections` 仍分列（合并 `read_context` 留待单独工单，避免大面积测试桩改写）。
- 旧测试夹具的 `writeTransparency` 回调仍被识别为 legacy 路径，生产处理器已不再提供（不写透明件）。
