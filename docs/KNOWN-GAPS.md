# 功能缺口台账（`openstory.known-gaps@1`）

> **口径（作者 2026-12-10 定）**：模块功能可以缺失，但缺失**必须被感知、被记录**；**不允许有缺陷**。
>
> - **缺口**＝能力没做、或做了没验证。产品**不得暗示它可用**。
> - **缺陷**＝声称可用而实际不通，或记录与事实不符。**必须为 0**。
>
> 本文件是缺口的唯一台账。`docs/workorders/` 只放在役工单（当前 0 张；2026-12-17 清账：OS-290～317 共 21 张已验收并全部归档到 `archive/`；2026-12-18：OS-318 与 OS-319 批次 a–e 全部验收并归档到 `archive/`）；更早历史全部在 `archive/`。
> 新增缺口先登记本表，再谈排期；缺口修好后删行，并把结论写进对应验收记录。
>
> **2026-12-11 OS-290 已收口两条**（按口径删行）：G5 `agent-picks` 无 MCP 写入口 → 已加 `openstory_agent_picks_get/set`；
> G6 注入只取 craft、review/transform 永不进 run → 已加 `phase:'review'` 注入并拆掉渲染器里的分类硬过滤。
>
> **2026-12-14 OS-303 已收口一条**（按口径删行）：V12「闸段只看本次运行内存、续跑拿不到正文」→
> 编排器新增只读正文通道 `writers.readChapter`（读 `正文/` 最新章），续跑时三道内容闸可按盘上正文复跑；
> 读不到只记 `warn` 并判 `partial`，**不写假 `passed`**。反证：另起进程从盘上读回 10,328 字复判，
> 读数与跑时逐字一致。详见 `workorders/archive/OS-303-craft-dual-timeline.md` 验收记录③④。
>
> **2026-12-15 OS-304 已收口一条**（按口径删行）：G13「S5 写前契约没把 `planSteps` 塞进分节指令」→
> 提示词段新增 `inject`（把上游清单在指定那节摊进提示词，空清单不出文本），默认定义 S5 挂
> `from:S3.5.planSteps, at:last`，S5.4 计划兑现闸要查的东西现在真进分节指令。用例：`test/workflowRunner.test.mjs`（注入只进 18/18 节）、`test/workflowSpec.test.mjs`（默认定义 S5 挂注入）。
>
> **2026-12-15 OS-305 已收口一条**（按口径删行）：V13「render 契约把 fact 当**锁**（「不许新增事件」「【内容锁（唯一允许写的东西）】」、覆盖率 0.6 硬门槛）」→
> 默认 `mode:'reference'`（素材可改写，`locked` 改名 `materials` 留兼容别名）；`checkRender` 改**读数**（`readings`＋`suspicion`），reference 下唯一失败判据＝可疑新造金额；
> S5 打分不再用 coverage 乘分（`usedRatio*25 + (1-copyRatio)*15 + styleOk*60`）。详见 `workorders/archive/OS-305-fact-as-material.md`。

> **2026-12-15 OS-306 已收口一条**（作者盲评反馈，按口径记）：V14「前置环节没有文学需求入口、全篇无详略节奏」→
> 工作流起跑新增 `literary`（文字或 `{brief, pacing, devices[]}`，归一进 `input.literary`）；默认定义新增
> `S4.8 节奏单`（`score:'none'`，读文学需求＋拍表逐拍排 `陈述|留白|深入|转场`，比例是意图不是阈值）；
> `inject` 扩 `at:'each'`／`by:'beat'`／`guide:true`，S5 每节只摊本节覆盖拍区间的节奏；渲染契约提示词带
> `【文学需求（作者给的意图，不是硬性阈值）】`。详见 `workorders/archive/OS-306-literary-rhythm.md`。

> **2026-12-15 OS-307 已收口一条**（作者复查 OS-306 反馈，按口径记）：作者从未要求句式/长短限制，
> 「断句全被限成短而碎的句子、深度描写被句长约束拆碎」是四处自设枷锁所致 → `sectionBrief` 删短段短句要求；
> S5 默认提示词去掉短句规定（S4.8 深入拍明说可一句长句写完）；`formScore('S5')` 只算字数＋小节数（删 8 个风格类阈值）；
> `craftScore('S5')` reference 改 `usedRatio*60+(1-copyRatio)*40` 不再乘 `styleOk`；`promptOf` 的 reference 文风块只留
> 风格名＋「读数不是写作指令」，数字限值不进提示词，`literary` 块明写「与文风读数冲突时以文学需求为准」
> （即作者裁定：文学需求优先）。详见 `workorders/archive/OS-307-literary-priority.md`。

## 一、能力缺口（功能没做）

| # | 模块 | 缺什么 | 现在怎么被感知 | 还缺的感知 | 归属 |
|---|---|---|---|---|---|
| G1 | knowledge-base | 作品级知识引用（Local refs）：一个作品挂多个知识包、按作品锁定 revision | 知识库页只有「知识包」面，无「本作引用」入口；检索走全局单例 `activeLibraryId` | 页内一句「本作引用尚未实现，当前按全局库检索」 | 待立单 |
| G2 | knowledge-base | 正文资料抽屉的知识库卡片（本作引用结果就地可见） | 资料抽屉只有世界书卡片；知识库侧只有 composer 的 Agent 标注卡 | 抽屉内一行占位说明 | 依赖 G1 |
| G3 | knowledge-base · knowledge-runtime | 真实 provider 下、**当前九题材货架**的语义质量复验（召回／来源正确率） | 设置页「本地 RAG」如实显示运行时缺项；脚本缺 provider 时 `exit 2` ＋ `SEMANTIC_QUALITY_BLOCKED` | 无（已如实报阻塞） | 待立单 |
| G4 | imagegen | 没有独立工作台入口（只有设置区指路，实际能力经世界书/扮演调用） | 设置页一行「配置在 引擎与存储」，能力本身可用 | 无（设计如此，不算缺口） | 不立项 |
| G7 | fact · enrich | `plot.rhythmSpec`／`plot.readerCognition` 有**生产者**了（`plot.plan@1` 纯函数＋`POST /api/fact/plan`＋`openstory_plot_plan`，87 工具），但 `plot.structureTemplates` 仍无生产者、`enrich` 仍不自动生成、分析页仍不展示这三项 | 分析页只出章节统计；enrich 只写章节级 `emotion`（8 枚举）＋`beats` | **已部分处置（2026-12-12）**：拍表可确定性产出过 `validateFactEntry` 的 plot 条目（`test/plotPlanEntries.test.mjs` 7/7）；剩余＝`structureTemplates` 无生产者、分析页无展示 | 待立单 |
| G8 | analysis | 无**作品级**评估：只有章节级 `analysis_chapter`，没有 rubric、没有跨体裁可比的验收口径 | 分析页只有四模块（stats/rhythm/emotion/…），无「作品体检」入口 | 分析页一句「作品级评估未实现」 | 待立单 |
| G9 | chapters | `novel_write_chapter` 只收 `text`，无 `fromPath`；整章必须由调用方回显 | 8 千字章实测 `out=13,070 tokens`；3 万字章预计撞输出上限 | 无（调用方成本，作者不可见） | 待立单 |
| G10 | chapters · prose | **第 ② 层（文学渲染契约）无前端入口**：能力 `prose.render@1`／`POST /api/prose/render`／`openstory_prose_render` 都在，但正文工作台没有「拿契约」「复核」的按钮；要跑这条链只能走 MCP 或 HTTP | 正文页看不到「本轮按哪套文风限值写」；作者无法在界面里核内容兑现率 | **已部分收口（OS-299，2026-12-14）**：创作流水线的 S5 段现在**自动**写前取契约、写后跑 `checkRender`（`S5.contract:true`），读数进 `score.craft` 与 `output.check`，面板可见——「跑一遍看到内容兑现率」这条路通了。**正文页手动按钮仍没有**（作者写单章时依旧无法就地为某份稿子取契约/复核），故本行保留 | 待立单 |
| G11 | prose · text | `checkRender` 的内容兑现是**锚点代理判定**（引号串／数字／n-gram）：能抓「物证整条没落地」，抓不到「落地了但位置/上下文不对」，也没有逐拍顺序校验 | `check.content.coverage` 只会给比例与漏拍编号；同一物证写在错拍里仍算命中。**OS-299 起 S5 的 craft 分直接吃这个读数**，所以判定的边界会直接影响分数 | **已补（OS-290 遗留项）**：`check.content.judgment="anchor-proxy"`＋`judgmentApplied`＋`judgmentNote` 随报告返回，`notes` 里也有同一句；OS-299 把该报告原样带进 `record.stages[].output.check`，不二次包装 | 待立单 |
| G12 | prose · text | `text.analyze` 的 `dialogueRatio` 只认全角双引号 `“”` 内的字符占比（`/“([^”]*)”/g`），而女频语料的对话是**段落级**（段首为 `「`／`“` 计一段），作者 `pipeline` 用后者 | 2026-12-12 实测同一篇稿：语料口径「对话段占比 0.314（11/11 过）」、第②层口径「`dialogueRatio=16.9（22–38%）` 判失败，换引号前恒为 0」。`style-wangbuliao-baiyue` 的 22–38% 门槛因此对 `「」` 写法的稿子系统性误判 | 渲染复核报告同时报两个口径（段级／字符级） | 待立单 |
| G13 | chapters · craft | **三向转换收尾（OS-249／OS-250，至今未施工）**：`/api/script/to-fact`、`/api/script/from-fact` 两个互转已在；缺「小说↔短篇↔剧本」官方转换端点（确定性骨架已有 `tools/samples/prose-to-script-dryrun.mjs` 10 章→10 幕 29 场） | 面板与 MCP 都没有「转成剧本／转成短篇」入口；只认内容识别 | 无（用户可见缺口：形态互转暂无官方路径） | 待立单 |
| G14 | analysis · quality | **`quality-lab` 回归基线未收尾**：`tuan-gou` 仍是 `pendingBaseline`（残篇 8.0/82，两节稿 7.44/74 低于底线）；`SUSPICIOUS_AMOUNT` 对「合价」（写手按素材单价自算）误报未修 | `tools/quality-lab/baseline.json` 仍把 `tuan-gou` 放 pending；`gate.mjs` 报「基线未登记（只查底线）」；audit 输出 `process.ok=false` | 无（读数可见） | 待立单 |
| G15 | craft · workflow | **OS-258 B3/B4 两项前端走查遗留**：B3「DocumentWorkspace 抽象，剧本/短篇接入同一 Header/Rail/StatusBar」已部分完成（剧本、短篇已进 `chapters` 壳），B4「批注 gutter ↔ 修改卡互链、章节列表字数口径统一」仍未做 | 右栏批注卡 `data-annotation-id` 已在，但正文 gutter 与卡片之间没有互跳；`dir-chars`/`chapter-chars` 两处口径分算 | 无（用户可见：卡片点了不跳到正文位置） | 待立单 |
| G16 | persona | `persona.graph` 图谱投影尚无生产消费者：数据面 `build`／`load`、能力登记与单测已有；知识库「作家书桌」暂只列篇目与写 study 笔记，不渲染人物记忆图 | `docs/ARCH-MAP.md` 的 `persona.graph` 消费者列为「—」 | 无（已如实感知为「—」，不伪造消费者） | 待立单 |

## 二、验证缺口（做了但没验到位，不许冒充通过）

| # | 范围 | 缺什么 | 现状证据 |
|---|---|---|---|
| V1 | 8 个工作台 | 本机无 Chromium，`--ui --record` 未跑；交互维度 U = 50% | `docs/ARCH-MAP.md`「交互」列＝**flow 待验** |
| V2 | analysis · storysource | 无专属测试（T 维度 ×） | `docs/ARCH-MAP.md` 缺口列 |
| V3 | artifacts | 3 个独占端点仅 1 个被测试真实调用 | 同上（E 维度 ◐） |
| V4 | roleplay · storysource | 前端只有「打开页签」冒烟，无交互 flow | 同上 |
| V7 | workflow · craft | **自修环（低 craft 段下一轮重跑）只有单测覆盖**：跨轮重跑按 `record.attempt` 区分「同一次起跑」，真跑里没有被观察到（2026-12-14 那条 run 的 S5 行属于上一 attempt，新起跑按设计跳过） | 真跑已通（2026-12-14：S0–S6 共 7/7 段，总分 73.9，正文 11,109 汉字，`故事源/白月光搬家.json` 与 `正文/002-我.md` 均落盘）；缺的是「同一 attempt 内 round 2 重写」的实测证据，`test/workflowRunner.test.mjs` 只钉了跳过规则与 attempt 标记 |
| V10 | agent-runtime · provider | 宿主 `runTextOnce` 用裸 `fetch`：**不读系统代理**（注册表 `ProxyServer`），只认进程内 `HTTPS_PROXY` 且要 Node 24 的 `NODE_USE_ENV_PROXY=1`。需要代理才能出网的机器上，模型调用直接 `ERR_PROVIDER_UPSTREAM fetch failed`（cause `UND_ERR_CONNECT_TIMEOUT`），而设置页仍显示「已配置」 | 2026-12-14 实测：同一条 `runTextOnce` 探针，无代理环境 6s 内 CONNECT_TIMEOUT；带 `HTTPS_PROXY=http://127.0.0.1:7890`＋`NODE_USE_ENV_PROXY=1` 后 19s 正常返回。本轮真跑因此需要手动带环境变量启动 daemon |
| V9 | workflow · provider | 单发请求受 provider 短任务上限（120s）硬约束：正文写不完一发，所以 S5 固定分节、S4 分 2 节拼。**OS-297 起分节数与分节排拍数已进定义**（`S5.sections`／`S4.split`，可改），但**单节 token 预算仍写死**在 `src/host/workflowRunner.mjs`（`S5_SECTION_TOKENS=2200`），没有按 provider 速度自适应 | 2026-12-14 实测：1600 token 预算下该模型 17 字/秒、170 字就收笔，不带字数指令时每节只交 170 字；带「约 1000 字」后单节可过，但 8 节的 2400 token 预算会撞 120s 被 abort |
| V6 | knowledge-base · test | `os264KnowledgeAsk` 的端到端用例（空命中回 `noEvidence`、任务球回 jobId 可查）在**全量并行**下偶发失败 | 2026-12-12 处置 OS-290 遗留项时，`number-anchors --check` 的内部全量跑出现 1 挂（632.8ms）；单跑 8/8 必绿，同一提交下 `npm test` 连跑两次 1441/1438/0 挂——判为测试时序抖动（与 V5 同类），非产品缺陷，未改该用例 |
| V11 | workflow · 磁盘格式 | **OS-300 的编排态瘦身改了 `record.stages[].output` 的形状**：正文不再存 `output.text` 全文，改为 `output.textPreview`（前 200 字）＋`output.textChars`。历史 record 里仍有 `output.text`，读侧没有统一兼容口 | 已核：面板只读 `score`，MCP 不读 `output.text`，`summarizeRun` 只数阶段——当前**没有消费方**读全文，所以不构成缺陷；但任何「事后从编排态取正文」的脚本都会拿到 `undefined`。真要取正文请读 `正文/` | 待裁定（要么一次性兼容读 `output.text ?? output.textPreview`，要么就这样往前看）。OS-303 复核：新加的闸读正文走的是 `writers.readChapter` 读盘，**没有**去翻 `output.text`，该兼容口仍无消费方 |
| V12 | workflow · 真跑 | **人格驱动工具习惯未真跑闭环**：OS-317 交付后（habits 卡＋工具习惯）的两例真跑（`tmp/quality-lab/runs/20261216163633-jia-yan-xm1217`、`20261216171316-fu-zhen-xm1217`）均 `done`，`audit ok:true`，`intent`/`plan`/`persona` 都进了透明包，但**没有读稿结论**，也没验证「她是否真按习惯卡调工具（而非查表）」 | 两例 run 产出：家宴 2057 字（form 100/craft 83/score 84.7）、复诊 1717 字（form 66/craft 77/score 75.9，字数 1404 低于 1600–2000）。质量结论待作者读稿 |
| V13 | workflow · knowledge-base · persona | **知识库桥／人格工具归属真跑已通、读稿结论待作者**：OS-320 终局真跑（`tmp/os320-run/run-20261218075548`，2026-12-18）done 14/14、29.2 分——真模型下主编调人格工具 10 次（`recall_persona`×…、`persona_stance`、`read_persona`）、`persona.analysis` 四键齐、知识库 8 调用/1 篇要点进主编单、写手 3 节按主编单切片写；**但主编未调 `write_study_note`（studyNotes=0）**、读稿质量结论仍待作者 | 终局真跑 record/透明包已落盘（`tmp/os320-run/run-20261218075548/`）；单测/桩 `workflowKnowledge.test.mjs`、`workflowStudyNote.test.mjs`、`knowledgeDesk.test.mjs` 全过；真模型读稿结论仍待作者亲验 |
| V15 | workflow · audit | **部分已收口（OS-321，2026-12-19）**：S5.4 两条（`planLanding` 锚点漏检、高潮节硬取末节）已修——2 字物证词兜底＋按最高分节取落点，高潮节改按实际落点最集中的节读数；真跑反证 `issues: []`。**剩余**：S5.6 1 条（`payoff.loss` 空，家庭伦理题材的代价落在主角自己身上，非"对手失去什么"）、S4.6 3 条（第 10/11/12 拍旧账后无回击，模型真没排）；两条都不是确定性误报，不擅自放宽判定口径 | 终局真跑 record `stages[].review.notes`；`plotGates.planLanding`／`payoffLanded`；`test/plotGates.test.mjs`；`docs/workorders/archive/OS-321-transparency-thinking-first.md` | S5.6 题材适配与 S4.6 排拍待作者裁定 |
| V16 | workflow · efficiency | **终局真跑 29.2 分 > 20 分目标**：S4.8 9.2 分＋S5 14.8 分＋前段 4.5 分；写手每节仍固定 7 件取上下文工具（24 次）＋check_draft 8＋revise/review/fix；S5 `maxTurns` 24 上限未删（本轮 turns 10/12/10 未撞）；`WRITER_SECTION_TEMPLATE` 仍含「请自行调用工具取上下文（7 件）」 | 终局真跑 `transparency.writer.sections`／`editor.stageTraces` | 待后续降工具面/去冗余与思考档调优（不属 OS-320 收口） |

## 三、缺陷（必须为 0）

| # | 缺陷 | 证据 | 处置 |
|---|---|---|---|
| D1 | `docs/knowledge-semantic-acceptance.json` 记 `pass:true`，但其语料 `shuihu-10ch` 已随 OS-281/282 从产品货架摘牌、provider 也不可复现 → **记录与事实不符**，且被 3 份文档当「通过记录」引用 | 文件 `measuredAt` 2026-11-28、engine `HyperGraphRAG@e01d2f2`；`knowledge-packs/` 已无该语料 | **已处置（2026-12-10）**：加 `passScope`/`supersededAt` 标明「历史测量、不适用于当前货架」；3 处引用同步改写；复验由 G3 承接 |

| D2 | `openstory_fact_write`（phase=preview）在抽取失败时仍返回 `{ok:true, jobId, card:null, async:true}`，调用方无从得知失败；且 MCP **没有 job 查询工具**（`/api/jobs` 只在 REST 层），拿到 jobId 也查不了 → **声称可用而实际不通** | `job-f80e192d`：`state=failed`，`error=抽取结果不是合法 JSON：Unexpected non-whitespace character after JSON at position 2`；实测被发起的 agent 转而去调 DSH 自己的 `job_output`／`job_list`，两次扑空 | **已处置（2026-12-12，OS-290 遗留项）**：①`GET /api/jobs?id=` 加单查口（id 不存在回 `NOT_FOUND`）；②新增 MCP 工具 `openstory_job_status`（77→78），拿 jobId 就能取 `state/error/progress/result`；③`openstory_fact_write` 的 preview 回包显式给出 `statusTool` 与一句指路；④抽取失败改为带错误码＋**模型原文片段**（≤120 字）。用例 `test/jobStatusMcp.test.mjs`：真 daemon＋真 stdio MCP 上验到 failed 状态与片段；工具描述已写明「preview 是异步任务，必须查」 |

| V17 | workflow · writer | **句式硬伤没有确定性读数**（历史缺口，2026-12-21 已收口）：作者指出成稿存在非人独立动词、省略主谓宾、短句拼接，`check_draft` 的 `readabilityLint` 只查首现代词先行词、碎段与引号混用，未覆盖无主语短句链、抽象名词当主语+动作动词等；改稿回执/主编回批靠模型自评，无原句点名 | `src/host/workflowAgents.mjs` `readabilityLint`；`workflowRunner` check_draft 读数；OS-327 真跑断剑稿仍有「这一眼落得实」「他不说话，就那么递着」等短句 | **已收口（OS-328，2026-12-21）**：`textProbes.sentenceProbe` 三类读数（`subjectless` 无主语短句／`abstractAgent` 非人主语＋动作动词／`chopChain` 短句拼接）点名原句；接进 `readabilityLint`、`check_draft`、改稿回执「句式点名」、主编回批「自动句式读数」、S4.8/S5 提示词；只观察不设文学硬闸。校准 6 份真跑稿命中真实硬伤、OS-308 正常正例零误报；真跑见 `archive/OS-328-sentence-probes.md`。余留：词表外拟人写法抓不到（非句法分析器） |
**当前缺陷计数：0**（D1 于 2026-12-10 处置；D2 于 2026-12-12 处置，台账口径要求缺陷恒为 0）。

判定依据（本单收尾 2026-12-18 实跑，均在 `develop`；代码级扫描沿用 2026-12-17 结论，本单未改 `src/`／`public/`）：

- 代码级扫描：`src/**`＋`public/**` 零 `TODO`／`FIXME`／`占位实现`／`暂不支持`
- `npm test`：1697 例 / 1694 过 / 0 挂 / 3 跳过
- `npm run plugin:test`：24 模块 × 18 标准全过（注册告知 6/6；标准验收 7～9/12，其余为本机无真 daemon／Chromium 的明示跳过）
- `node tools/acceptance/acceptance.mjs`：35 过 / 0 挂 / 0 警

## 四、与「明确不做」的边界

「缺失但不做」的裁定仍归 `docs/LEGACY-ITEMS.md`【明确不做】（5 条：fsBrowse 白名单、插件签名体系、Next.js、154 设计系统规模、Obsidian 式无白名单 API）。本表只收「应当有、暂时没有」的缺口。
