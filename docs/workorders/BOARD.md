# 工单看板

> 回答「现在做到哪、还剩什么」的唯一入口。每个工单的状态只在这里更新；细节看对应工单文件。
> **接手看 [`HANDOFF.md`](HANDOFF.md)**：剩余工单顺序、派发命令、每单踩坑预告、挂账与作者待办。
> 体系说明见 [`docs/plan/workorder-system-20261124.md`](../plan/workorder-system-20261124.md)。
> 状态取值：待派 / 施工中 / 门禁中 / 待验收 / 已验收 / 返工 / 停线 / 挂账 / 作者动作。
> **工单分层（2026-12-17）**：`active/` 施工中 · `awaiting/{agentic,ux,both}/` 待验收（按验收面）· `archive/` 已验收。根目录只放本看板与 meta。

## 当前快照（2026-12-22，`develop`）

| 项 | 实况 |
|---|---|
| 数字锚（`docs/number-anchors.json`） | 测试 **1757** 例（1754 过／3 跳过／0 挂）· 验收门禁 35 · 契约端点 **171** · MCP 87 工具 · `app.js` **9,247** 行（上限 10,500）· 模块 25（13 workbench＋10 kernel＋2 宿主组合面）· 测试文件 **210** · 内置技能 34 |
| 分支 | `main`＝产品状态（不带工单）· `develop`＝施工状态（工单只在这里）。纪律见 [`COMMON-RULES.md`](COMMON-RULES.md) §0 |
| 最近入库 | OS-347 时空与分镜模块（新增 `skills/spatial-craft` 与人物模块平级：顺序时空默认、切空间＝蒙太奇、切时间＝插叙须给锚并回归、景别五级递进；拍单新增 `shot`（镜头）/`reveal`（读者问题与本拍给多少）/`cut`（时空切换）三字段；拍表与主编单要求冲击后分层写反应（群众→权力层→对手→主角）与读者问题排进拍；S3 权力层配角要有名字位置；一致性校对新增第⑨类；`sceneProbe` 读数。定位「上一剑也是你」脱节三根因：读者问题只登记不派工、权力层不在场、冲击反应挤在一拍。真跑断剑：断剑一场按远景→中景→近景→特写落地、长老祁守拙在场、反应链断层与插叙无回归各归 0；1757/1754/0、验收 35/0/0；2026-12-23，`archive/OS-347-spatial-craft-and-reveal-chain.md`）· OS-346 世界书词条类型与模板（`openstory.worldbook-entry@1`：人物/场景/道具/事件/设定五类，结构化 frontmatter（别名/年龄/身份/地点/首次出场拍）＋固定骨架；流水线按模板归档到 `世界书/<类型>/<名>.md`，不再自造子树与小节名；首次出场按拍；事实只留世界书一处；真跑断剑：代词起段 29→0、状态句顶首 2→0、否定代替行为 0、段均 27.4→38.6 字/1.55→1.69 句、句式探针全清；1753/1750/0、验收 35/0/0；2026-12-23，`archive/OS-346-worldbook-entry-templates.md`）· OS-345 写行为不写否定（prose-craft 新增 §1.2：否定动作句改侧写——眼神停一下又挪开/手指收紧/话咽回去；新增 `negativeActionProbe`＋lint `negativeAction` 报点；事实与能力层面的否定不误报）＋归档归位（交付包迁 `output/creative-k3-sword/`、tmp 流水线遗留清理、真跑脚本迁 `tools/creative-run/run.mjs`、总方案背景只引用世界书）；另立 OS-346 需求单向世界书模块（词条类型/模板/人物卡字段/校验/渲染视图，不自造格式）；1749/1746/0、验收 35/0/0；2026-12-23，`archive/OS-345-negative-action-and-archive-layout.md`）· OS-344 叙述视角＋交付件去重（prose-craft 新增 §1.1：姓名优先/主语前置/人先动/不打死代词；新增 `namingProbe` 与 lint 三类警告（代词起段/状态句顶首/多人段代词），作者两处例子实测命中，OS-343 成稿回测代词起段 29 处；方案交付件唯一归档全文 `方案/<bookId>/方案.md`（变更历史＋总方案＋逐节），批次不再重印全文、附卷只记过程不複述；`tmp/deliver/<bookId>/` 一个作品一份归档，删旧三份重复拷贝；1748/1745/0、验收 35/0/0；2026-12-23，`archive/OS-344-pov-naming-and-deliverable-dedupe.md`）· OS-343 名词「靶」改「剑桩」＋整条工作流真跑（术语示例进 S3/S3.5/S4.8 与两技能；真跑断剑 done 14/14 · 11.7 分钟 · 3563 字 · 2 节：「卢禾」名字＋体貌同镜头，新词「剑桩」由台下一问一答交代，正文 0 处「靶」；方案 3 节/批次 49KB/附卷 22KB/世界书 8 篇；noteCopy 11、chopChain 1；2026-12-23，`archive/OS-343-jianzhuang-term-and-full-run.md`）· OS-342 规划项收口（S4.8 note 提示 120–220 字条目式；rubric 粗覆盖百分比不再显示；recall_knowledge 空命中回 ≤12 篇目录；写手自检频次提示；写手 system 已由 22.1k 降至约 14.2k；1746/1743/0、验收 35/0/0，未复测；2026-12-23，`archive/OS-342-note-intent-and-flow-polish.md`）· OS-341 校对/探针修复（一致性校对 clip note 220→500、被截断字段拒回写、空内容重试一次、⑧ note 成句硬改写；处所主语探针；note 搬用升改稿必改；1746/1743/0、验收 35/0/0，未复测；2026-12-23，`archive/OS-341-consistency-clip-locative-probe.md`）· OS-340 微实验＋小修（人物档声口标注只管台词；笑声落下不误报、角色称谓算先行词；真提示词微实验：主编 3 拍→校对→写手 1 节 1523 字/34 段/段均 42.7 字、lint 通过、开场戚禾身份体貌同镜头；⑧ note 成句改写仍轻、noteCopy 10；1746/1743/0、验收 35/0/0；2026-12-23，`archive/OS-340-micro-after-skill-trim.md`）· OS-339 复测前流程自查（旧透明件核心回归：总方案补背景设定/选题分岔/人格影响/查书依据；新增「运行附卷」`方案/<bookId>/runs/<runId>.md` 承接人格/查书/主编轨迹/写手每节执行与回批/审计（节未变也写附卷、不立批、方案页列出）；修一致性校对把「只改一处…」修改说明写进 plan 的污染＋补 setting 取值＋note 成句改写；1746/1743/0、验收 35/0/0，未复测；2026-12-23，`archive/OS-339-run-appendix-and-core-restore.md`）· OS-338 文笔回退处置（写手只挂文笔＋人物两技能，`story-craft` 19.5KB 仅主编侧，写手 system 脱离 21.7k 膨胀）＋方案批次有内容（`b001` 给要点摘要＋新增方案全文、改写给 `-N/+M` 差异计数；1746/1743/0 通过，验收 35/0/0，未复测；2026-12-23，`archive/OS-338-writer-skills-and-plan-batch.md`）· OS-337 OS-336 真跑复查修复（器物施事/跨段短句探针补盲、note 原句搬用读数、fragments 阈值 22%、prose-craft/character-craft 规则收窄、S4.8 收束检查⑤与名字口径 A；回测 OS-336 命中签筒+递到/笑声+涌/鞋底+踩、noteCopy 36；复跑断剑 done 14/14·12.4 分钟·4357 字·2 节：开场「叫戚禾，外门唯一的活剑靶」身份同位语＋体貌同镜头，器物施事清零，noteCopy 仍 45；2026-12-22，`archive/OS-337-sentence-probe-and-intro-timing.md`）· OS-336 OS-333 遗留收口（写手 `read_editor_order/read_beats/read_story_facts/read_previous_sections` 四合为 `read_context`（order/beats/facts/previous 四 scope）；主编 `read_skill` 退役、`read_story_state` 并为 `read_context`；写手人格声明按角色过滤不再报「宿主没有」；S3 `name` 结构化只留姓名、括号说明并入 alias；`workflowWorldbook` S0.5 内层 topic 取 setting 修复；真跑断剑 done 14/14·14.6 分钟·4113 字·2 节：方案交付件 b001 三节落盘、世界书归档 7 篇、写手实际调 read_context/read_worldbook、主角名首字即现；2026-12-22，`archive/OS-336-tool-consolidation-and-e2e.md`）· OS-333 方案交付件（透明件退役为独立插件模块 `plan`／目录 `方案/`：`方案/<bookId>/{index.json,sections/,batches/}`，逐节方案＋批次 diff＋历史，页签「方案」；世界书成为事实读写面：`read_worldbook`＋S0.5/S3/S3.5/S4.8 归档 `世界书/方案/<bookId>/`，默认不再写故事源 fact；12 旧 craft 技能并为 `story-craft`／`prose-craft`／`character-craft` 三份；S3 加 `voice/actionHabit/standing/state`；参数面板第五项「分段尺度」0–100 默认 50 不参与温度＋`segmentProbe`；写手删 `read_exemplars/read_craft_notes/measure_text`；2026-12-22，`archive/OS-333-plan-deliverable-worldbook-three-skills.md`）· OS-332 开场立人＋每拍一件事＋主编单正向化（主角第一次出场就给名字与 2–3 样体貌，册上无名只是处境；开篇允许一句叙述/台词交代宗门规则；S4.8 新增「每拍一件事」、顺叙＋跳切带锚、note 只写意图不预写成句、note 正向化；写手/改稿/回批补空无强调与优先级；微型实验 3 拍：主角名首现 12%、neg 4.7/拍 vs 6.8、规则落到台词；未跑整条用例；2026-12-22，工单归档 `archive/OS-332-name-first-beat-event-anchor.md`）· OS-331 中文文法正向 skill（主谓宾骨架＋句式黑白名单＋长难句/略写/省略/成语时机；主编与写手默认挂载）＋Fact 信息链/视角差补讲法（`readerCognition.firstMention/supplementNeeded` 进拍表、`concepts` 新概念首现清单进切片与透明件；2026-12-22，工单归档 `archive/OS-331-chinese-grammar-skill.md`）· OS-330 开篇背景锚＋人物亮相＋铺垫衔接（`topic.setting` 地点/年头/世道随选题下发；S4.8 逐拍可选手法从两样扩到五样 `stage/inner/anchor/appearance/bridge`，仍先判时机再选；透明件大纲加背景锚行、关键落笔按五样呈现；真跑断剑 4944 字，开篇「九月初七，子时过了…」＋旧衣草鞋薄茧，两节 lint 全过；一致性校对改精简输入＋快模型单发验证通过；2026-12-22，工单归档 `archive/OS-330-setting-appearance-bridge.md`）· OS-329 交互式分岔＋场面/心里按时机入手（`ideation` 随 start 落盘并注入 S0.5，作者在会话侧选方向补细节；S4.8 逐拍新增可选 `stage` 场面／`inner` 心里，先判时机再选手法；人格从强制门槛退成 `personaNote` 权重；透明件收成「一、剧情灵感大纲／二、逐拍细单」＋附录 A；真跑断剑 3478 字，12 拍里 8 拍有场面、10 拍有心里；2026-12-21，工单归档 `archive/OS-329-ideation-stage-inner.md`）· OS-328 句式优化落地（`sentenceProbe` 三类读数点名原句：无主语短句／非人主语＋动作动词／短句拼接；接进 check_draft、改稿回执、主编回批与写手提示，只观察不设硬闸；另补 `finish_reason=length` 截断报 `PROVIDER_TRUNCATED_RESULT`＋翻倍额度重试、非主编段 token 基线 4000→8000；官方 deepseek-flash 真跑断剑 done 2683 字、三类句式读数全 0、改稿 2/2；2026-12-21，工单归档 `archive/OS-328-sentence-probes.md`）· OS-327 选题先摆开再选（S0.5 分岔思考链＋发散指数定摆开条数＋人格与内容解耦，透明件最前；2026-12-21，工单归档 `archive/OS-327-branching-ideation.md`）· OS-317 §⑦ 三遗留处置（stance 词表扩词已做；L3 挂账、B1 保留；2026-12-21）· OS-326 作者参数面板（人称起点定死＋四个指数，温度收入运行时逐节动态；2026-12-21，工单归档 `archive/OS-326-author-params-panel.md`）· OS-325 立意前移＋选题工具引导＋findings闭环＋study回流（2026-12-20，工单归档 `archive/OS-325-topic-intent-and-human-thinking.md`）· OS-324 逐拍主编单按节叙述（2026-12-21，工单归档 `archive/OS-324-beats-by-section.md`）· OS-323 透明件呈现层（2026-12-20，工单归档 `archive/OS-323-transparency-presentation.md`）· OS-322 阶段温度透传（2026-12-20，工单归档 `archive/OS-322-stage-temperature.md`）· OS-321 透明件编排层与思考优先（2026-12-19，工单归档 `archive/OS-321-transparency-thinking-first.md`）· `b45375d` OS-320e 真跑复盘修正 · `27a2986` OS-320 终局真跑记录 · `c7b6d2f` OS-320c 选题＋人格分析前置 · `eeeaa1a` OS-320d 续跑不丢 · `6c44ad5` OS-320b 去阈值/去字数/正向化 · `b87c76f` OS-320a 需求模板＋逐节切片 · `cae4a3b` OS-318/319 验收归档 · `6f17348` OS-319e 收尾 · `c3e4ebb` OS-319d 作家书桌 · `017d062` OS-319c 读书笔记 · `7b5c783` OS-319b 人格书架与工具归属 · `210710b` OS-319a 人格域数据层 · `8d4d0dc` OS-318 知识库桥 · `5bbe517` OS-317 人格驱动工具习惯 · `751ef63` OS-317 作家人格＋谋意一体化 · `4ffa943` OS-316 谋篇与白描教学 · `9eaa87a` OS-315 事实一致性修补 · `785ddf1` OS-314 质量评测套件 · `5dcfc36` OS-311/312 AQL 收口与 Phase 3 · `b4fd959` OS-310 AQL Phase 2 · `3c24ff2` OS-309 AQL · `c589fc6` OS-308 真 Agent 分工 · `32080e9` OS-307 文学需求优先 |
| 已验收 | **OS-347**（时空与分镜模块＋揭示链/反应链；真跑验证层次落地）＋**OS-346**（世界书词条模板＋流水线按模板归档；真跑验证内容贡献）＋**OS-345**（否定动作规则＋归档归位；待真跑验证写法）＋**OS-344**（叙述视角规则＋交付件唯一归档；待真跑验证视角）＋**OS-343**（剑桩术语＋整条真跑验证；成稿/交付件在 `tmp/os343-deliver/`）＋**OS-342**（note 意图化提示＋rubric 降级＋空命中目录＋自检频次）＋**OS-341**（校对截断/重试＋处所探针＋note 搬用必改）＋**OS-340**（声口标注/先行词/笑声误报小修＋一节微实验）＋**OS-339**（运行附卷＋总方案补依据＋一致性校对污染修复；待真跑）＋**OS-338**（写手技能回退＋方案批次内容；待真跑复核文笔）＋**OS-337**（探针补器物/跨段短句＋note 搬用读数＋登场镜头与名字口径；复跑断剑 done 14/14；1746 例／1743 过／3 跳过／0 挂）＋**OS-336**（工具融合＋人格声明按角色＋S3 姓名结构化＋真跑验证；1746 例／1743 过／3 跳过／0 挂，门禁 35/0/0）＋**OS-333**（方案交付件独立插件＋世界书事实读写＋三技能收口＋分段尺度与人物字段；真跑见 OS-336）＋**OS-332**（开场立人＋每拍一件事＋主编单正向化：主角第一次出场就给名字与 2–3 样体貌、册上无名只是宗门处境；开篇允许一句叙述/台词交代规则；S4.8 加「每拍一件事」、默认顺叙＋跳切带锚；note 只写意图不预写成句且正向化；写手/改稿/回批补空无强调与优先级；微型实验 3 拍验证，未跑整条用例）＋**OS-331**（中文文法做成正向 skill 让 Agent 像代码规范执行；不扩负向检测项；信息链/视角差接到 S3.5/S4/S4.8，新概念首现有清单可查）＋**OS-330**（背景锚／人物亮相／铺垫衔接都做成先判时机的可选手法，不进每拍必填；选题 `setting` 落地点/年头/世道；透明件大纲一屏看全；校对从 21,000 字压到约 8,000 字并点名非思考快模型）＋**OS-329**（交互式分岔：作者传 `ideation` 选定灵感＋补细节，S0.5 只沿该方向写实；场面 `stage`／心里 `inner` 作 S4.8 可选手法，编辑提示词先判「此刻该不该放」；人格退成权重 `personaNote`；透明件重排为剧情灵感大纲＋逐拍细单＋附录 A；真跑断剑 done 3478 字，8/12 拍有场面、10/12 拍有心里；一致性校对额度 3000→8000）＋**OS-328**（句式优化落地：`sentenceProbe` 确定性读数抓无主语短句／非人主语＋动作动词／短句拼接，lint 与改稿回执点名原句、主编回批带自动句式读数；只观察不设文学硬闸；校准 6 份真跑稿与正常正例零误报）＋**OS-327**（选题先摆开再选：S0.5 先摆开多条走向写思考链再选；摆开条数随发散指数 3–8；人格与内容解耦；透明件新增「选题前的分岔」并修好选题栏全是「—」的拆包 bug）＋**OS-326**（作者参数面板：人称起点定死、严肃/发散/克制/推进四指数、temperature 封装进指数并按节动态；顺带修 `runAgentSession` 不转发 temperature）＋**OS-325**（立意前移到 S0.5、选题工具引导、跨节重复必查、study 回流；三案例温度校准未泛化）＋**OS-324**（逐拍主编单按节叙述，透明件四层调节收口）＋**OS-323**（谋意归谋意、证据归证据；会话流水挪附录、习惯卡压指针、审计换摘要）＋**OS-322**（阶段温度 0–2 进定义、透传 provider；分层 0.2/0.5/1.1）＋**OS-321**（透明交付编排层＋思考优先，V15 两条确定性误报清零）＋**OS-320 批次**（a–e：需求模板/逐节交付、去阈值正向化、选题＋人格分析前置、续跑不丢、真跑复盘修正；2026-12-18 终局真跑 done 14/14 · 29.2 分）＋OS-318（创作流水线的知识库桥）＋OS-319 批次（a–e：人格域数据层／书架与工具归属／读书笔记／作家书桌／收尾）＋OS-290～317 全部（2026-12-17 清账归档，见 [`archive/`](archive/)）：OS-290 渲染契约 · OS-291 拍表生产者 · OS-297～299 workflow 定义/落点/自跑 · OS-301～302 v4 十段/定义编辑器 · OS-303 双线叙事闸 · OS-304 人机协同 · OS-305 fact 作素材 · OS-306 文学需求 · OS-307 文学优先 · OS-308 主编/写手分工 · OS-309～312 AQL 三阶段 · OS-314 质量评测套件 · OS-315 一致性修补 · OS-316 谋篇/白描 · OS-317 作家人格；另有 OS-243／244／255 知识库三单 · OS-257 产物与版本中心 · OS-259 世界书插件化 v3.0 · OS-260 大纲插件 · OS-261 分析四模块 P1–P4 · OS-262 分析基础设施 |
| 排在前面 | **无在役工单**（世界书人物卡渲染视图与写入端点按类型/字段合并留待作者定，见 `archive/OS-346-worldbook-entry-templates.md` §4；OS-320 批次 a–e 全部验收归档，见下节与 [`archive/OS-320-requirement-first-workflow.md`](archive/OS-320-requirement-first-workflow.md)；终局真跑 done 14/14 · 29.2 分 · 无续跑） |
| 待派 | 无（缺口见 [`docs/KNOWN-GAPS.md`](../KNOWN-GAPS.md)） |
| 排在其后 | 功能缺口**不再以工单记账**——见 [`docs/KNOWN-GAPS.md`](../KNOWN-GAPS.md)：G1~G4／G7~G16 能力缺口、V1~V13 验证缺口。缺口修好即删行，不排单到看板 |
| 已知未闭环 | OS-319 批次与 OS-318 全部验收归档；缺口转 [`docs/KNOWN-GAPS.md`](../KNOWN-GAPS.md)（G 能力缺口／V 验证缺口，含 319 批新增 G16／V13）；已收口项保留在 2026-12-07、12-17 与 12-18 记录里 |

## OS-320 · 创作需求体系重整：不设阈值、正向传递、占位符需求模板、逐节交付（批次，2026-12-18）

> 作者口径（原文）：「不卡阈值，不设限制，所有需求尽可能用正向描述传递……创作效率和流程尽可能好，需求不丢，遵循度达标即可。特别是字数约束，我从未要求，没有任何意义。……需求本身的格式你有没有设计过，这个地方得是占位符，书写本来也是一小段一小段的，一定是 agent 一小节一小节交付下去的。」总单：[`archive/OS-320-requirement-first-workflow.md`](archive/OS-320-requirement-first-workflow.md)

| 子单 | 内容 | 状态 |
|---|---|---|
| [OS-320a](archive/OS-320-requirement-first-workflow.md) | 需求模板（`workflowRequirement.mjs`：`renderRequirementTemplate`＋`WRITER_SECTION_TEMPLATE`＋`sectionSliceOf`）＋`read_editor_order` 返回本节切片＋`read_story_facts` 顶层带 `planSteps`＋去掉全局 1600 截断与默认折叠 | **已验收**（`b87c76f`；记录 §7） |
| OS-320b | 去阈值/去字数/去 form-craft 门面分；闸改遵循度复核（`review` 不产 `gate.ok`/不扣分、不重跑；S4.5 用纯人名）；prompt/技能/人格声音卡/quality-lab 正向化（删短句指令与禁令清单）；面板去 `form/craft/degraded` | **已验收**（`6c44ad5`；记录 §8） |
| OS-320c | 选题阶段＋人格分析前置（主编写 intent 之前必须调用人格工具、产出进主编单与透明包） | **已验收**（`c7b6d2f`；记录 §10） |
| OS-320d | 续跑不丢：`seeded.input` 合并不覆盖；partial 也落透明包与 process；跨次合并 writer sections/editor traces/persona/knowledge | **已验收**（`eeeaa1a`；记录 §9） |
| OS-320e | 真跑复盘修正（§11 五条）：check_draft 降纯读数（删强制改稿/复检句、ensureTools 去 check）、S4.5 代词归属不误报、S4.6/S5.6 占位句不算实质条目、partial 补 `record.summary`、workflow 契约不传 style.limits（阈值不漏回写手） | **已验收**（`b45375d`；记录 §13；终局真跑 §14） |

## OS-319 · 人格域升格为与事实域平级的超级公民（批次总单，2026-12-17）

> 作者口径：Agent 人格本身可挂载自己的知识库（部分人格信息卸载进知识库，设好记忆归属／人格偏好／工具调用）；人格不只是一个 md，而是有独立审美人格、真实观点的人类艺术家人格；主 Agent 不得绕过 Fact 直读成文。规划底稿：[`docs/plan/persona-fact-parity-batch.md`](../plan/persona-fact-parity-batch.md)。

| 子单 | 内容 | 状态 |
|---|---|---|
| [OS-319a](archive/OS-319-persona-fact-parity-batch.md) | 人格域数据层：`persona.store@1`（Markdown 篇目＋`.history`＋`recordChange`＋revision）、`<库>/.openstory/persona/<id>/`、旧 JSON 双读＋一次性迁移、`knowledgeLibraryStore` 增 `owner` | **已验收**（2026-12-17，主 agent 复核；记录见 OS-319 总单 §9） |
| [OS-319b](archive/OS-319-persona-fact-parity-batch.md) | 人格书架与工具归属：`persona.shelf@1`、人格 `tools[]` 声明→实际 tools 翻译、`read_story_facts` 走 `fact.pack`、Fact 绕过收口（B1–B11）、`factGuard` 接入 | **已验收**（2026-12-17，主 agent 复核；记录见 OS-319 总单 §10） |
| [OS-319c](archive/OS-319-persona-fact-parity-batch.md) | 读书笔记／赏析／理论：`write_study_note`（主编 agentic 主动写）、笔记可被 `recall_persona` 召回、透明包记录 | **已验收**（2026-12-17，主 agent 复核；记录见 OS-319 总单 §11） |
| [OS-319d](archive/OS-319-persona-fact-parity-batch.md) | 作家书桌投影：知识库工作台视图（按 kind 分组、读篇目、写笔记入口、675/420 自查）＋2 端点（`knowledgePersonaDeskGet`／`knowledgePersonaNotePut`） | **已验收**（2026-12-18，主 agent 复核；记录见 OS-319 总单 §12） |
| [OS-319e](archive/OS-319-persona-fact-parity-batch.md) | 收尾：ARCH-MAP 消费者填实、FEATURES/README/AGENTS 同步、数字锚回写、工单归档 | **已验收**（2026-12-18，主 agent 复核；记录见 OS-319 总单 §13） |

## OS-318 · 创作流水线的知识库桥：主编备资料，写手只读（2026-12-17）

> 作者口径：「主编把知识准备好发给写手，不必写手去查资料，写手无需查资料」。

| 项 | 内容 | 状态 |
|---|---|---|
| [OS-318](archive/OS-318-workflow-knowledge-bridge.md) | 主编挂 `recall_knowledge`／`read_knowledge` 两段式书架工具（只给摘要→读原文分段）；查到的出处与要点写进主编单 `knowledge[]`；写手工具清单**不加**知识库工具、只从 `read_editor_order` 拿要点；透明包新增「她翻过什么书」；persona 习惯卡加第 11 条「查资料翻到两三条就停；查不到就写不确定，别编」 | **已验收**（2026-12-18，主 agent 复核；验收记录见工单 §⑦：`workflowKnowledge` 6/6＋全量 1697/1694/0/3＋门禁 35/0/0） |

## OS-297～299 · 创作 workflow：定义驱动、落点可配、全链独立运行（2026-12-14）

> 作者原话：「整个框架的缺口你批量盘点，盘点后提单执行。我需要确保几个要求，workflow 可以封装内部的
> 任意能力组合，储存在指定的位置（默认别放到代码根目录下），用户作者除了一开始提供一些选题故事灵感之外，
> 后续的全部交由 agent workflow 独立运行。」
> 三条要求一一对应三张单，**代码先落地、单据随后补齐**（作者要的是「盘点后执行」，不是先写计划再等批）。

| 工单 | 内容 | 对应要求 | 风险 | 状态 |
|---|---|---|---|---|
| [OS-297](archive/OS-297-workflow-definition.md) | 工作流定义即数据（`openstory.workflow-def@1`）＋步骤能力白名单与八个适配器＋编排器整文件重写＋面板跟着定义走 | ① 任意能力组合 | 中 | **已验收**（`workflowSpec` 7 例＋`workflowViews` 5 例＋组合真跑 1 例） |
| [OS-298](archive/OS-298-workflow-storage.md) | 落点唯一裁决点（默认库内／`OPENSTORY_WORKFLOW_DIR` 可指／落进代码仓直接拒）＋定义装载＋`GET /api/workflow/definitions` | ② 储存在指定位置、不进代码根 | 中 | **已验收**（落点 7 例＋装载 12 例，含真 handler 端点级 2 例） |
| [OS-299](archive/OS-299-workflow-autonomous.md) | S5 写前取契约／写后复核（craft 不再恒 0）＋编排态瘦身（不再复制正文）＋S6 假 0 修＋落盘失败留痕 | ③ 作者只给灵感，余下自跑 | 中 | **已验收**（S5 读数／record 瘦身／S6 form 三例） |

**这一批的共同点**：三条都不是「加功能」，而是**把已经声称可用的东西变成读数可信**——
S5 的 craft 恒 0、S6 的 form 恒 0、编排态复制整篇正文，都是「跑完了但读数是假的」，
假读数的自动化比没有自动化更危险（作者会以为它跑对了）。

**未入档指认**：OS-292（workflow 三端点归宿主白名单）／OS-296（S3 人物→故事源容器）
在 git 历史、`test/workflowContainers.test.mjs` 与 `test/numberAnchors.test.mjs` 的注释里都有痕迹，
但**没有单独工单文件**；本批不代写，只在此指认，归档由作者决定时一并补。

## OS-301～302 · 作者「全部做」：v4 十段＋两道闸、定义界面编辑器（2026-12-14 晚）

> 作者原话：「全部做，做完后给我一些截屏」——把 OS-297 末尾那两条待裁定一次批掉。

| 工单 | 内容 | 对应裁定 | 风险 | 状态 |
|---|---|---|---|---|
| [OS-301](archive/OS-301-v4-ten-stages.md) | 阶段表 7 → **10 段**（补 S3.5 视角与信息差／S4.5 首现闸／S5.5 可读性闸）＋`v4gates.mjs` 约 250 行纯函数＋闸段进定义格式（三形态互斥）＋编排器 `runGateStage` 与 `rawOutputs` | v4 十段要不要进 | 中 | **已验收**（`v4gates` 7 例＋闸白名单对表 1 例＋十段全跑 1 例） |
| [OS-302](archive/OS-302-workflow-definition-editor.md) | `GET /api/workflow/definition` 读全文＋`POST /api/workflow/definitions` 存定义（四条硬规则）＋面板 JSON 编辑器＋`definitionPath` 口径修正 | 定义要不要界面编辑 | 中 | **已验收**（写通道 6 例＋端点 2 例＋视图 2 例） |

**这一批最要紧的一条**：闸是**确定性规则**，不问模型。让模型自检等于没有闸——它永远说自己写得动情。
所以 S4.5／S5.5 在定义里是 `gate: 'firstMention' | 'readability'` 的**闸段**，跑 `craft/v4gates.mjs`
的纯函数；报告必带 `judgment:'heuristic'`，不许把近似说成精确判定。
闸跑不起来（续跑时拿不到正文）时**如实说「闸未跑」**，绝不拿 record 里那 200 字预览去判可读性。

## OS-303 · 双线叙事与计划性复仇：三道内容闸（2026-12-14 晚）

> 作者三条口径：①插叙把大头铺垫在主角小时候；②主角理智隐忍、实际一直在筹划；
> ③高潮把准备工作一起甩出来、对手气急败坏时全身而退、恶有恶报。
> 它们不是「写得好不好读」而是「**情节有没有兑现**」，所以另立三道闸，不塞进 S4.5／S5.5。

| 闸 | 抓什么 | 真跑读数（C 案） |
|---|---|---|
| `S4.6 flashbackPaired` | 每条旧账带金额与物证，且当下必须有一次回击（顺序反了＝白铺垫） | `ok:false` `{12 旧账／12 回击／配对 11／未配对 [12]}` |
| `S5.4 planLanded` | 计划表每件都要在正文露面，至少三件在**高潮那节**摊开 | `ok:false` `{7 件／落地 6／高潮 0}` |
| `S5.6 payoffLanded` | 至少三个爽点拍，高潮拍必须写清对手 `loss` 与主角 `exit` | `ok:true` `{12／12／hasLoss／hasExit}` |

配套：`planSteps`／`flashback`／`payoff` 三字段真进故事源（`fact.data/v3` 加字段不改名）；
阶段表十段 → **十三段**；面板闸段只显示「通过／未通过 · N 条问题」而不显示 form/craft。

**记一条**：真跑 `planLanded` 判 `false` 是**内容缺口**不是闸缺陷——另起进程复判读数逐字一致，
把准备工作真在高潮节摊开时同输入给 `ok:true`（细节见该单「验收记录④」）。闸的口径是
「按首个命中节判落地」，所以「前面提过就算数」过不了闸。

## OS-304 · 人机协同原语与 workflow 协作机制（2026-12-15）

> 作者三阶段蓝图：Stage1 人机协同（整理问题→作者确认→更新大纲）→ Stage2 Agent 独立跑全套流程出初稿
> → Stage3 人机协同（标注点评→基于沉淀数据改稿润色）。原话：「**避免写死，先从工具链角度补全人机协同的体验，
> 再通过 workflow 的一些机制，确保调用链条通顺、可靠**」。

| 批 | 内容 | 状态 |
|---|---|---|
| P0 | 三原语：提问卡（`ask/answer`）· 批注改稿（`annotate/revise`）· 冻结（`freeze`）；纯函数进 `craft.workflow@1` 句柄，I/O 与模型调用在宿主 handler；**7 端点＋7 MCP 工具**（工具面 80→87，端点 160→167）＋`test/collab.test.mjs` 17 例 | **已验收** |
| P1 | `pause` 第四段形态（`prompt`／`steps`／`gate`／`pause` 互斥）＋ `inject`（把上游清单在指定那节摊进提示词，空清单不出文本）；runner 接 `pauseGate`（`askId` 那张卡 `answered` 才放行）；顺手修 `resolveRef` 带点阶段 id 恒 `undefined` | **已验收** |
| P2 | 默认定义 S5 挂 `inject: [{from:'S3.5.planSteps', at:'last'}]` → **G13 结案**（S5 分节指令拿不到计划表） | **结案** |

**偏离报备**：协同数据（答案／批注／冻结／改稿记录）落 `.openstory/collab/*.json`，**不进故事源 fact**
（`FACT_LAYERS` 只有三档，过程数据不算作品事实）。**界面最小入口未做**（本单只交端点＋MCP，留后续）。

## OS-305 · fact 是素材不是锁：渲染契约默认 `reference`（2026-12-15）

> 作者裁定原话：「原则上，**fact 只是一个可量化的高级细纲，并不是约束故事发展和撰写的枷锁**。」
> 「再检查一下这个流程的缺口……避免 fact 相关的工具起到副作用。」并要「两组测试用例，对比直出和工作流的文笔」。

| 面 | 内容 | 状态 |
|---|---|---|
| 契约口径 | `buildRenderContract` 默认 `mode:'reference'`（`materials` 是素材，可改写，只不许新造关键事实）；`lock` 保留为显式纯滤镜（旧文案逐字）；`locked` 改 `materials` 留兼容别名；旧契约无 mode 按 lock 判 | **已验收** |
| 复核读数 | `checkRender` 由门槛改读数：`readings`（覆盖率／素材用到率／照抄率 `copyRatio`／改写保留度 `anchorRetention`／段句指标）＋`suspicion`（可疑新造金额）；reference 下唯一失败＝「可疑新造金额」，覆盖率不足与文风偏离只进 `notes` | **已验收** |
| 全链透传 | 契约层／handler／`prose.render` 句柄／workflow 定义 `contract:{mode}`／编排器／步骤段／MCP 工具全链认 `mode` | **已验收** |
| 副作用收口 | 拍表结构化存 `prop/cost/chars/lines`（原话）＋`fact` 行含「原话：」；故事源兜底认新条目形状读回素材；多本事实书未给 `bookId` 不再静默合并拍表（400 点名）；`summaryOf` 认 `fact`；S5 craft 分 reference 下不再用 coverage 乘分（`usedRatio*25 + (1-copyRatio)*15 + styleOk*60`） | **已验收** |
| 用例 | `proseRender` 20 例＋`proseRenderEndpoint` 9 例＋`workflowSpec` +2＋`workflowRunner` +2＋`plotPlanEntries` +2；全量 **1582 例 / 1579 过 / 0 挂 / 3 skipped**；验收门禁 **35 / 0 / 0** | **已验收** |

**真跑对照**：两组题材（家宴对账·短句碎对白／退婚宴·古言长句）用同一份拍表素材，
「直出」＝素材原文直接丢模型写一节；「工作流」＝隔离 daemon 上 `POST /api/workflow/start` 跑 `ab-s5` 定义（S5 分 2 节、`contract:true` 默认 reference）。
两边用同一 `POST /api/prose/render` 取读数，全文与对照表见工单「真跑对照记录」。

**偏离报备**：①schema 的 `validatePlotMaterials` 只校验 `prop/chars/lines`，`who/cost` 放宽（旧夹具 `who` 为数组）；
②`summaryOf` 追加认 `entry.fact`；③多书兜底从静默合并改 400；④S5 打分 reference 下换公式。

## OS-306 · 文学需求与编排节奏单：`literary` → S4.8 逐拍排详略 → S5 逐节注入（2026-12-15）

> 作者盲评 OS-305 两组对照：「工作流可读性高、层次分明，但缺一点味道——转场镜头感可以更强（鱼嘴张合、鱼眼白），
> 该留白处略写更有力（面对催劝只写应一声『嗯』＋逗弄宠物）；前置环节递交需求时缺乏对特定文学需求的描述；
> 整体缺变奏和详略变化，可 80% 陈述＋10% 留白＋10% 深入——**比例不作为阈值，由编排 Agent 整体把控节奏**。」

| 面 | 内容 | 状态 |
|---|---|---|
| 前置文学需求 | 工作流起跑 `POST /api/workflow/start` 新增 `literary`（文字或 `{brief?, pacing?, devices?}`，归一存 `input.literary`，坏类型 400）；各段提示词【作者输入】带文学需求行；渲染契约新增 `literary` 块（`【文学需求（作者给的意图，不是硬性阈值）】`）；`proseRender` 端点／MCP 同步收 `literary` | **已验收** |
| 编排节奏单 S4.8 | 默认定义新增 `S4.8 节奏单（详略·留白·镜头）`（`score:'none'`，不设闸不校验比例）：读 `input.literary`＋拍表，逐拍给 `treatment ∈ 陈述\|留白\|深入\|转场`＋具体到物象/动作的 `note`；产物 `S4.8.rhythm={arc, voice, beats[]}` | **已验收** |
| 逐节注入 | `inject` 扩展 `at:'each'`／`by:'beat'`（按本节覆盖拍区间筛条目）／`guide:true`（写法指导，不写成兑现清单）；S5 挂 `from:S4.8.rhythm.beats`，每节只看到自己那几拍的节奏；S5 默认提示词改为「默认短段；深入可放长写密、留白只留动作与短句」 | **已验收** |
| 用例 | `workflowSpec` +2（`normalizeLiterary`／inject each/by/guide）、`workflowRunner` +2（文学需求进 S4.8 与契约／S5 逐节只摊本节拍区间；坏形状不拦）、`proseRender` +1、`proseRenderEndpoint` +1；默认定义 13→14 段断言更新（`workflowDefinitions`／`workflowSpec`／`workflowRunner`／`workflowViews`）；全量 **1588 例 / 1585 过 / 0 挂 / 3 skipped** | **已验收** |

**真跑对照**：隔离 daemon＋真 provider，同一份《家宴对账》素材、同一文风包、同一种子编排态；
旧工作流 vs OS-306（作者原话的 `literary`＋S4.8 节奏单）。模型排出的节奏单用了作者点名的写法（拍 2 深入：鱼眼白朝上、鱼嘴张着；
拍 4 留白：只写应「嗯」＋挑鱼刺，不写反驳与心理波动），正文如实落笔。字数 1615→1447，
照抄率 33%→17%，form 分 49→65，craft 81→83，`check.ok` 两组均 true。全文与读数见工单。

**偏离报备**：①S4.8 不进 craft 打分词表（`craft.stageIds()` 仍 13，默认定义 14 段；`score:'none'` 不进总分）；
②`inject.by` 只支持 `'beat'`，其它值报错；③契约层新增联合类型 `string|object`（`contracts.mjs` 校验＋API 文档类型映射）；
④S5 默认提示词松绑「段落要短」，允许按节奏单变奏。

## OS-307 · 拆掉句式长短枷锁：文学需求优先于文风读数（2026-12-15）

> 作者对 OS-306 真跑稿的反馈：「为啥断句全部限制成了短而碎的句子……我从未要求过任何跟句式、长短相关的要求，
> 大部分都是你自己给自己定的枷锁」；「深度文学化的描写在跟句长的约束打架，明明一个描写能搞定的事情，
> 拆成了三五个句子……这个对应了你反馈，需要我裁定的那个问题的答案」。

| 面 | 改动 | 状态 |
|---|---|---|
| 分节指令 | `sectionBrief` 删掉「正文段落要短：一段最多两句、一段不超过 40 字；长句拆开，句号多、逗号少」整句 | **已验收** |
| S5／S4.8 提示词 | S5 去掉「默认段落要短…长句拆开」，改「深入拍把物象写透、留白拍用动作收住」；S4.8 深入写法加「一处意象可以一句长句写完、不必拆碎」 | **已验收** |
| 形式分 | `formScore('S5')` 只算完成度 `words*0.7 + sections*0.3`；删掉 `avgPara*／avgSentence*／dialogueRatio*／ellipsis*` 8 个形式阈值键；句长/段长/对话占比/标点只做读数、不进自修提示 | **已验收** |
| craft 分 | reference 下 `usedRatio*60 + (1-copyRatio)*40`，不再把 `styleOk` 乘进分（文风限值仅 `check.style[]` 读数）；`lock` 旧公式保留 | **已验收** |
| 契约提示词 | reference 文风块只留风格名＋「风格指纹是写后读数参考，不是写作指令」，数字限值留在 `contract.style.limits` 不进提示词；`literary` 块明写「与文风读数冲突时以文学需求为准，不许为凑句长/段长/短句占比拆句」；`lock` 保留旧数字列表 | **已验收** |
| 用例 | `proseRender` +1、`craftWorkflow` +2、`workflowRunner` +1；更新 `proseRender`／`proseRenderEndpoint` 的「句均要进提示」旧断言；`workflowRunner` 两例加 `maxAttempts:1`（不为形式分重试买单）；全量 **1592 例 / 1589 过 / 0 挂 / 3 skipped** | **已验收** |

**真跑对照**：隔离 daemon＋真 provider，同一份《家宴对账》素材／文风包／`literary`／种子拍表／S5 分 2 节。
旧稿（OS-306）→ 新稿（OS-307）：段落 84→30，段均 15.3→46.2，句均 15.4→21.3，短句占比 55.4%→32.3%，
文风指纹符合 5/6→3/6（偏离的正是短句/段均/对话占比，现在只进 notes 读数、不判失败），`check.ok` 两组均 true。
新稿正文与完整对照见 `tmp/os307-ab/run-20261215075119/report.md` 与工单。

**偏离报备**：①`DEFAULT_THRESHOLDS` 删除 8 个风格类阈值键（外部旧键被忽略）；②S5 craft 分公式换新（旧公式只留历史工单）；
③`contract.style.limits` 保留但 reference 不进提示词；④不新增 `rules` 布尔字段，文学需求优先落在提示词与打分口径。

## OS-309 · 艺术质量环（AQL）：默认进链路 + 收敛守卫 + 离线评测（2026-12-15）

> 作者口径：「目前我们做的比较好的是遵循度，缺乏的是艺术气息，**如何用小模型跑出有艺术气息的高级文章，是唯一指标**」；
> 「**默认**，token 和时间预算本身我不设限，但如果陷入**雷霆思考**和**阈值反复打回重做**需要当做 bug 修复，允许，你可以试试 MinimaxM4，就用工作台里的 M4 安排就行」。
> 规划底稿：[docs/plan/artistic-quality-system.md](../plan/artistic-quality-system.md)。

| 面 | 内容 | 状态 |
|---|---|---|
| 决策层 | 主编单升级五字段（加逐拍 **feel** 情绪落点）＋全篇 `rubric[3]`（本文专属好看标准）＋`motifs[]`（回响物象）；明写「克制≠无温」 | **已验收** |
| 生成＋迭代 | 定义新字段 `revise:{rounds:1–2,effort}`（仅 writer）；默认 S5 `revise:{rounds:1,effort:'high'}`：写手同会话收到「改稿回执」（feel/rubric/草稿手感读数/lint），只改质感不动事实；失败退回草稿 | **已验收** |
| 评判读数 | `textureProbes`（感官通道/直陈心理/套词/句长σ/对话占比）＋`rubricCheck` 粗覆盖并入 `check_draft`/`measure_text`/`readabilityLint`——**只观察不设闸** | **已验收** |
| 收敛守卫 | `runAgentSession`：重复工具调用走缓存；连续两轮空转/空回复中止并给原因；nudge 上限；`stalled` 轨迹与 `nudges/repeatedToolCalls` 计数。`runOneStage` 成功即停、不再因 form/craft 阈值打回；默认定义补极端兜底 `tokenBudget 480000/deadlineMs 7200000` | **已验收** |
| 套件 | 新 craft 技能 `artistic-revision`（改稿方法论）；`story-master-writer`/`editor-in-chief` v0.2.0；文风包加 `## 声音样例`；写手新工具 `read_exemplars`；`read_craft_notes` 扩到 6 份（humanizer 等首次进生产链路）；内置技能 39 | **已验收** |
| 透明与审计 | 透明包 v2 顶层 `art`＋每节改稿轮/草稿手感读数/rubric 粗覆盖/lint；`process.art` 只诊断；审计新 findings `DIRECTOR_FEEL_MISSING`/`DIRECTOR_RUBRIC_MISSING`（fail）与 rubric 过薄/motifs 缺失（warn） | **已验收** |
| 离线评测 | `tools/quality-lab`：MiniMax M4 离线裁判（5 维 1–10＋6 负向旗标＋双序 pairwise）＋3 固定案例＋`run-case.mjs`；不进运行时、不跑进 `npm test` | **已验收** |
| 顺手修 | `dsh-cli.mjs` 迟到 `ready` 往已 end 的 stdin 写触发未捕获 `ERR_STREAM_WRITE_AFTER_END`（门禁并行负载下复现）；加回归用例 | **已验收** |
| 用例 | `workflowRunner` +5、`workflowSpec` +1、`dshBridge` +1、`skills`/`craftWorkflow` 断言更新；全量 **1606 例 / 1603 过 / 0 挂 / 3 skipped**；验收门禁 **35 / 0 / 0**；数字锚 ✓ | **已验收** |

**真跑（默认链·家宴对账·deepseek-v4.1-flash，11 分 59 秒）**：`status=done`、passed 2/2、score 82（form 100/craft 80）、审计 `ok:true findings:[]`；feel 覆盖 6/6、rubric 3 条、motifs 3 个全落地；写手 2 节改稿 2/2（1781→1967 字），`read_exemplars` 两节各 1 次、自检 13 次；终稿套词 0、直陈心理 0、感官 3 通道 114 处（60.1/千字），lint 两节通过。透明包 55KB。

**离线裁判（MiniMax M4, effort low）**：双序 pairwise 基线（OS-308 稿）vs AQL 稿——**AQL 胜（正序/逆序同胜）、5 维全胜**；单稿均分 **7.8→8.5 / overall 78→85**（craft 6→7.7）。两稿同判 `confusion`（三万/五万/收据/借条事实链），如实留下轮。


## OS-310 · AQL Phase 2/3：技能路由器＋主编读稿回批＋8 例评测集与回归门（2026-12-15）

> 作者口径：「继续」；既定「**默认**，token 和时间预算本身我不设限，但如果陷入**雷霆思考**和**阈值反复打回重做**需要当做 bug 修复，允许，你可以试试 MinimaxM4，就用工作台里的 M4 安排就行」。
> 规划底稿：[docs/plan/artistic-quality-system.md](../plan/artistic-quality-system.md) Phase 2/3；细节见 [OS-310 工单](archive/OS-310-artistic-quality-loop-phase2.md)。

| 面 | 内容 | 状态 |
|---|---|---|
| 技能路由器 | `routeSkills`（`src/services/skills.mjs`）：按 `route-genres` 题材专精优先，再看 `stage`/格式体裁；无 `stage` 的通用技能不进路由；`style-*`/`pinned` 不路由；只收 `craft`/`review`。主编与写手各按上下文装配，路由结果进透明包/`policy.*.routedSkills`/`blueprint` | **已验收** |
| 主编读稿回批 | 定义新字段 `review:true | {annotations:1–3,effort}`（仅 writer）；默认 S5 `{annotations:3,effort:'high'}`。草稿＋revise 后主编（同持久会话 `S5.review`）读整节出至多 N 条 `notes[{where,issue,fix}]`；有批注才调写手同会话 `S5.fix` 定点改一次，无批注不调用，失败保留原稿；`parseReviewNotes` 容错（严格 JSON→去控制字符→逐条正则抠，截断也能救回） | **已验收** |
| 写手提示词 | 工作方式第 4 条（只按批注定点改、不动事实）；第 5 条（节内不许再分小标题/二级编号「2、」「3、」）；S4.8 加「对账/算钱/旧账翻案 note 交代清账目关系」 | **已验收** |
| 透明包 v3 | 每节 `editorReview{notes,applied,turns,fixTurns}`；`process.art.editorReview{sections,notes,sectionsFixed,turns,fixTurns}`；`blueprint` 新三计数；md 回批行＋逐条「位置｜问题｜改法」；audit 事件「主编回批 N 条/改 M 节」 | **已验收** |
| 评测集＋回归门 | 新 5 案例（复诊/团购接龙/分家账/岗位竞聘/老屋夹墙）→共 8 例覆盖 6 文风包；`eval.mjs` 批量真跑＋打分；`gate.mjs` 绝对底线 7.5/75、跌幅 0.5/5、新禁旗标 `slop/purple/overwrought`；`baseline.json` 只登记已实测 `jia-yan` 8.5/85 | **已验收** |
| 顺手修 | ① 批注 JSON 夹裸换行解析失败致 `notes=0` 被静默丢弃（aql2 form 70 的一因）；② 写手节内自加「2、」「3、」致小节数 4/目标 1–2（aql2 form 70 另一因）；③ S5 节失败告警把 AbortError 数字码打成「：20」→「模型调用超时/被中止（AbortError）」 | **已验收** |
| 用例 | `workflowSpec` +1、`skills` +1、`workflowRunner` +4；全量 **1612 例 / 1609 过 / 0 挂 / 3 skipped**；验收门禁 **35 / 0 / 0**；数字锚 ✓ | **已验收** |

**真跑纵向（家宴对账·默认链 S4.8＋S5·deepseek-v4.1-flash）**：aql（309）8.5/85 flags confusion → aql2（310 首跑，回批解析失败 notes=0、小节号乱）8.32/83 flags confusion、form 70 → **aql3 8.48/84、craft 8.1、负向旗标无**；aql3 `process.art.editorReview {notes:3,sectionsFixed:1,turns:2,fixTurns:2}`、passed 2/2、form 92/craft 70（CJK 1552 低于目标）、audit `ok:true findings:[]`、路由写手 `craft-tool-tuning`/主编 `knowledge-pack-router`+`pattern-design-method`；26 分 05 秒（含一次 120s 单发中止缩目标重试）。

**回归门**：aql3 相对基线 8.5/85：均分 -0.02、overall -1、无新增禁旗标 → 应过门；新基线待 8 例全量跑过后人工回写。**未闭环**：正文低于目标字数、证据信息重复、透明包写手系统提示截 1600 字看不到新增规则。


## 已验收（第二批开工前）

| 工单 | 内容 | 提交 | 结果 |
|---|---|---|---|
| OS-134 → OS-142 | 第一批批次 0–3：G7 裁定、护航、安全与完整性、布局、daemon 拆分、Host API | `10afd37` → `16b9228`、`65ab388` | 九批全绿；ADR 行号引用已改符号引用 |
| OS-143 | G4 前端注册协议（页签/路由声明式注册表） | `bc72fb9` | 已验收 |
| OS-144 | G5a 分析/生图识图/知识库模块插件 | `161c50f` | 已验收（经 OS-146 修复后放行） |
| OS-145 | G6 设置归一 | `b452594` | 已验收（经 OS-146 修复后放行） |
| OS-146 | 第二段复核修复 6 条 | `19aa999` | 已验收（二轮复核放行） |
| OS-147 | 正文页卡死修复＋架构文档行数 | `91c73ad` | 已验收（浏览器原路径复测 2/2 正常） |

## 段 A · 立规矩

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 | 浏览器验收 |
|---|---|---|---|---|---|---|---|
| [OS-148](archive/OS-148-naming-source.md) | G8a＋G8d 五层命名单一真源表 | 低 | 已验收 | `b2a296c` | 523 例 · 17 项 · 水浒 · 新建 · vendor 未动 | 通过 | 八个页签全出、顺序不变；正文／世界书／剧本／产物／习惯／日志页正常 |
| [OS-149](archive/OS-149-anchors-echo-kit.md) | G8c＋G8e 验收锚点强检查、落盘表补行、echo-kit 隐身 | 低 | 已验收（经 OS-150a／OS-150b 修复） | `d6bc106` | 529 例 · 17 项 · 水浒 · 新建 · vendor 未动 | 放行；1 medium（插件总览仍列回声套件）＋2 low | 运行时下拉已无回声套件；停用生图后设置里的生图配置区隐藏 |
| [OS-150](archive/OS-150-doc-numbers.md) | 架构文档数字脚本生成＋门禁比对 | 低 | 已验收 | `b046e63` | 529 例 · 18 项 · 水浒 · 新建 · vendor 未动 | 通过 | 亲验：`arch-stats --check` 与实测一致 |
| [OS-150b](archive/OS-150b-gate-gaps.md) | 复核 4 条：S2.2 覆盖动态 import、豁免按边登记、FACT_EMPTY 细分坏档、夹具套件不许激活 | 低 | 已验收 | `f3908ce` | 547 例 · 19 项 · 水浒 10/10 · 新建 13/13 · daemon 重启闸首次生效 | | |
| [OS-150a](archive/OS-150a-segA-fixes.md) | 段 A 验收与复核修复 7 条（含两处既有问题：扮演页读不到修改记录、故事源空库显示内部错误文案） | 低到中 | 已验收 | `1f4ee2f` | 537 例 · 18 项 · 水浒 10/10 · 新建 13/13（重启 daemon 后复跑）· vendor 未动 | | 故事源空态改人话；插件总览已无回声套件（39 → 38） |

## 段 B · 内核转自有

**作者裁定（2026-11-24）**：这批的目的是**全部转自有**——之前并没有用到多少 Pinax 内核，只是图方便临时参考；现在整体跑起来了，要基于 OpenStory 自己的架构重新命名自己的内核与相关业务构成，架构上有更高的自由度。
所以段 B 不是「搬家不改名」：先出一份定名与归属的设计稿，命名过目后再迁。

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 |
|---|---|---|---|---|---|---|
| [OS-151](archive/OS-151-kernel-own-design.md) | 定名与归属（设计单）：内核身份、每个文件归内核还是归模块、改名对照表、磁盘兼容名清单；不迁代码 | 低 | 已验收（设计稿）`dc72131` | | 537 例 · 18 项 | 主 agent 抽核通过；**三件事等作者一句话** |
| [OS-152](archive/OS-152-kernel-plumber.md) | 管道件转自有：errors／atomicWrite／fsDurability（123 行，影子复制） | 低 | 已验收 | `5c3a887` | 560 例 · 19 项 · 水浒 10/10 · 新建 13/13 · vendor 未动 | 码值 25 条逐字未变、core 仍 24 文件 |
| [OS-153](archive/OS-153-kernel-fact-domain.md) | fact 词表与校验转自有：`fact/domain` 8 件（1,233 行）＋S2.4 允许清单收紧 | 中 | 已验收 `e9835e8` | 573 例 · 19 项 · 等价性 13 例 | 门禁绿 |
| [OS-154](archive/OS-154-kernel-derive.md) | fact 派生与包装转自有：wikiDerive＋factPack＋enrich 2 件（984 行，首次真删 core：24→22 文件、4,332→3,980 行） | 中 | 已验收 `bc24c3b` | 582 例 · 19 项 · vendor 清单除名 2 项 | 门禁绿 |
| [OS-155](archive/OS-155-kernel-deduce.md) | 推演链归位：deduce 8 件进 `src/modules/deduce/engine/`＋Host API 升 `@2`＋llmPort 显式化（core 22→13 文件、3,980→2,550 行） | 中 | 已验收 `f11743f` | 591 例 · 19 项 · 水浒 10/10 · 新建 13/13 · 确定性 8 例 | 未经单独复核（终态被 OS-157 的独立复核 8/8 与后续门禁覆盖） |
| [OS-156](archive/OS-156-kernel-factstore.md) | 写协议转自有：`factFileStore`（756 行）＋ core 13 件全删 → **core/pinax 归零** | 高 | 已验收 `ae01987` | 598 例 · 19 项 · 金样 7/7＋9/9 · 写协议直测 7 例 | 未经单独复核（终态被 OS-157 的独立复核 8/8 与后续门禁覆盖） |
| [OS-157](archive/OS-157-kernel-retire.md) | 收尾退役：世界书契约转自有、`core/`＋`vendor/` 退役、vendor 纪律退役、`pinaxAdapter` 解散、Host API `@2` 定稿、**`PINAX_` 前缀一次扫净**、出处声明 | 高 | **已验收**（`ce14075`，补记 2026-11-24）· 8/8 独立复核 · 金样 7/7＋9/9 · `PINAX_KB_WATCH` 遗留已收口 | 独立复核 ✓ |

## 段 B⁺ · 推送前整备（作者 2026-11-24 裁定：git push 之前做完）

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 |
|---|---|---|---|---|---|---|
| [OS-158](archive/OS-158-no-browser-storage.md) | 浏览器端存储清零：皮肤进服务端；门禁「前端零浏览器存储」——任何端口打开都是同一份设置 | 低 | **已验收** | 见工单 | 21/0/0 · 592 例 | 反证✓ 冒烟✓ |
| [OS-159](archive/OS-159-root-layout.md) | 仓根结构精简：根目录零 .mjs、根级文档与零散小目录归位、`scripts/` 并入 `tools/`；门禁 S0.1 收紧为根目录白名单 | 中 | **已验收** | 见工单 | 21/0/0 · 592 例 | 双入口冒烟✓ |
| [OS-160](archive/OS-160-sample-hidden-data.md) | 样例库带隐藏数据与插件配置：套件状态随库走、样例库提交 `.pinax`／`.openstory` 配置、样例库洁净门禁 | 中 | **已验收** | 见工单 | 22/0/0 · 597 例 | 反证✓ 复现✓ |

## 段 C · 工作面插件化收尾

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 |
|---|---|---|---|---|---|---|
| [OS-161](archive/OS-161-modules-habits-source-artifacts.md) | G5b 习惯／故事源／产物中心模块插件 | 中 ✅ 已验收（3 提交 `510366b`/`46f220e`/`569d6f7`；618 例·门禁 22·app.js 12,466→12,256 净降 210） | | | |
| [OS-162](archive/OS-162-exchange-module.md) | G5b 导入导出模块＋NovelPedia 适配器（G7 落地） | 中 ✅ 已验收（625 例·门禁 22·八域契约·共用写通道不新开写口） | | | |
| [OS-163](archive/OS-163-core-chapters-script.md) | G5c 正文／剧本核心模块（不可停用） | 中 ✅ 已验收（638 例·门禁 22·app.js 12,310→12,242 净降 68·四证据齐） | | | |
| [OS-164](archive/OS-164-core-worldbook-roleplay.md) | G5c 世界书／扮演核心模块＋G8b 世界书目录归属 | 中 ✅ 已验收（660 例·门禁 22·app.js 12,242→11,841 净降 401·四核心齐） | | | |
| [OS-165](archive/OS-165-module-coverage.md) | G5d 收口：覆盖面门禁、模块闸审计、台账同步 | 低 ✅ 已验收（664 例·门禁 23·端点覆盖 105/105·模块闸无残留） | | | |

## 段 D · 品牌分家（开工前主 agent 先备份真实院子）

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 |
|---|---|---|---|---|---|---|
| [OS-166](archive/OS-166-courtyard-rename.md) | G10a＋G10c 院子改名、首启迁移、运行态归口 | 高 | **已验收**（670 例·门禁 23/0/0·临时院迁移演练证据齐·产品代码 PinaxNext 直拼 0） | `cf24bfe` | 23/0/0 · 670 例 | 双院复核✓ |
| [OS-167](archive/OS-167-library-manifest.md) | G10b 库清单分家、导入 Pinax 清单 | 高 | **已验收**（678 例·门禁 23/0/0·端点 107·旧清单只读导入、零写回） | `e282e8e` | 23/0/0 · 678 例 | 临时院导入演练✓ |

## 段 E · 总收口

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 | 复核 |
|---|---|---|---|---|---|---|
| [OS-168](archive/OS-168-final-archive.md) | 路线状态归档、台账与架构文档同步、总复核、全页验收 | 低 | **已验收**（682 例·门禁 23/0/0·arch check 通过·路线 14/14 已做） | `5a43d6c` | 23/0/0 · 682 例 | 总复核✓；真库 e2e 已由后续隔离 E2E 与页面矩阵覆盖，2026-12-07 收尾消账 |

## 第三批 · 微内核（三层半）——**D 批验收有条件通过（2026-11-25），遗留清零走清账批（12 张，见下）**

> 规划与评审意见见 [`docs/plan/batch3-microkernel-plan.md`](../plan/batch3-microkernel-plan.md)；工单通用规则见 [`COMMON-RULES.md`](COMMON-RULES.md)。
> **出口条件（作者验收意见 S5）**：OS-169（S1）＋ OS-170（S2）验收通过 ⇒ **前两批关闭，准予上 CI**。
> **裁定留痕**：S3 核心插件集合追认、S4 `app.js` 壳目标重定——见规划 §4.1。
> **D 批验收记录（监督线独立实跑，自报数字全部属实）见 [OS-185-188-batch-d-acceptance.md](archive/OS-185-188-batch-d-acceptance.md)**：两轮测试 812／810 过／2 跳过／0 挂、门禁 27／0／0、水浒 10/10、新建 13/13。
> **整批未提交**：HEAD 仍是 `ce44e43`，352 个路径在工作树里；验收前快照 `refs/backup/batch3-d-worktree-20261125`（`e773d1f`），bundle 在 `D:\_openstory-backup\`。8807 上仍是 11-24 15:03 启动的旧进程，真库未升级——切换留给作者。

### 收尾批（出口 S5）

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 |
|---|---|---|---|---|---|
| [OS-169](archive/OS-169-test-hermetic.md) | S1 测试环境健壮性：修 5 红，测试不依赖本机环境 | 低 | 已验收（监督线 2026-11-25 独立复跑机器门禁通过）；未提交 | | 24/0/0 · 682 例 |
| [OS-170](archive/OS-170-doc-number-anchors.md) | S2／A3 数字锚自动化＋三处漂移对齐＋`app.js` 行数上限锚进门禁 | 低 | 已验收（监督线 2026-11-25 独立复跑机器门禁通过）；未提交 | | 25/0/0 · 686 例 |
| [OS-171](archive/OS-171-ci-pipeline.md) | CI 就绪流水线（`npm test` 两轮＋验收门禁） | 低 | 已验收（本地等价全绿；监督线复跑 CI 结构校验通过）；未提交，push 后看 ubuntu 首跑 | | 25/0/0 · 686 例×2 |

### 批次 A · 宪法批

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 |
|---|---|---|---|---|---|
| [OS-172](archive/OS-172-interop-retire.md) | A1 去 Pinax 化：库的一次性升级（单态收敛＋目录正名）＋落盘谱系名／用户文案／货架内容清扫＋pinax 导入端点退役＋署名统一为 `skkbsgzf` | 高 | 已验收，带一处必修（旧库升级路径改写误伤嵌套同名段 → OS-188a A1）；未提交 | | 27/0/0 · 702 例 · 水浒 10/10 · 新建 13/13 · 反证✓ · 675/420✓ |
| [OS-173](archive/OS-173-base-constitution.md) | A2 底座宪法 ADR 0002＋协议定稿（设计单） | 低 | 已实现；ADR 0002 与实现有出入（→ OS-188a A3）；未提交 | | ADR/协议与七内核能力口径已按 C 批实装回填 |

### 批次 B／C／D（工作包直做，未立单独工单）

作者 2026-11-24 晚裁定：不一口气排完。B（能力批）、C（降级批）、D（魔改批）只作为工作包列在规划 §4；
作者后续明确要求按既有规划直接实施，不再等待预写工单。原先预写的 OS-174～188（含 183a）十六张已撤回（提交 3f196b3 里可查）。

| 工作包 | 当前状态 | 实测结果 |
|---|---|---|
| B · 能力批 | 已实现；监督线 2026-11-25 复跑机器门禁通过，未提交 | manifest@2、能力图、停用事务、薄代理、七内核声明、动态 activate 与贡献校验 |
| C · 降级批 | 已实现；监督线 2026-11-25 复跑机器门禁通过，未提交（能力路由只接到 handler 入口，见验收记录 B6） | C 批收口时 789 tests / 787 pass / 2 skip / 0 fail；27 项验收全绿；跨层直引 0、转供复制 0；`app.js` 10,338 行、views 14 文件（D 批收口时全量为 812／810／2／0） |
| D · 魔改批 | **验收有条件通过（2026-11-25）**，未提交 | D1 覆盖路由/回退链、D2 迁移器框架、D3 套件升格 module@2、D4 slot 注册表＋动态装载裁定（ADR 0003 暂不开放可执行模块）；812 tests / 810 pass / 2 skip / 0 fail；27 项验收全绿；快照冒烟 loaded 20 / degraded 0 / issues 0。**交付的是框架＋单元测试**：迁移器与 slot 投影没有生产调用方，动态装载不开放（ADR 0003）——见验收记录 §三 |

**D 批实施明细（工作包直做，未立单独工单）**

| 工作包 | 结果 | 主要落点 | 证据 |
|---|---|---|---|
| D1 覆盖路由＋回退链 | contribution 带 `builtin` 标记；覆盖目标按装载序展开；同级争抢双方退出；硬依赖缺失时阻断供给者迭代 | `src/protocol/capabilityGraph.mjs` | `test/capabilityGraph.test.mjs` |
| D2 迁移器框架 | from→to 单向、journal（实际在用 running/done/failed，`recovered` 从未写入）、`.history/capability-*` 备份、失败安全阀 `MIGRATION_FAILED`（500；**尚无生产调用方**） | `src/protocol/capabilityMigration.mjs` | `test/capabilityMigration.test.mjs` |
| D3 套件统一 manifest | suite 与 kernel/workbench 同一矩阵；entries 越界/缺失拒收；`.mjs/.cjs/.js/.wasm/.sh/.ps1/.bat/.cmd` 与含 `<script>` 的 HTML 一律拒收；本机同 id 覆盖去重 | `src/services/suites.mjs` | `test/suiteModuleManifest.test.mjs` |
| D4 slots＋动态装载 | `openstory-slots@1` 五个底座位＋`slotPlacements()` 稳定编排（注册表与投影**目前没有生产消费方**，前端仍由 `TAB_REGISTRY` 决定页签）；`base.naming` 只读投影；评估裁定本批不开放第三方可执行装载（G1–G5 开门条件） | `src/protocol/slots.mjs`、`docs/adr/0003-dynamic-loading.md` | `test/slots.test.mjs` |
| 底座收口 | `base.process` 映射 health/generation/startedAt/lock/jobs()/events()/sse()；naming 维持单一数据＋双端消费并留痕 | `src/host/processServices.mjs`、`src/host/baseCapabilities.mjs` | `test/baseProcess.test.mjs` |

### D 批验收后的修复

| 工单 | 内容 | 风险 | 状态 | 提交 | 门禁 |
|---|---|---|---|---|---|
| [OS-188a](archive/OS-188a-batch-d-fixes.md) | D 批验收修复：A1 旧库升级路径改写锚定在库根／A2 Agent 栏显示名「Pi-Agent」改「Agent 栏」＋门禁／A3 文档与实现对齐；可选 B2–B4 能力图与迁移框架自洽 | 中 | 待派（**等作者对第三批整体提交点头**） | | |

## 清账批 · D 批遗留清零（作者 2026-11-25 裁定：「规划好之后安排 CodeBuddy CLI 协助完成，不接受妥协」「待定里面的几个 Pinax 业务必须全部退役」）

> 规划见 [`docs/plan/cleanup-batch-20261125.md`](../plan/cleanup-batch-20261125.md)；问题清单是 D 批验收记录 §二～§五。
> 施工走 CodeBuddy CLI（`hy4flash`）；每轮之间由监督线验收，不过就出返工单，不带病往下走。
> 编排器自本批起 **e2e 一律走隔离脚本**（临时 daemon、临时 `LOCALAPPDATA`），不重启、不连接 8807。

| 序 | 工单 | 内容 | 风险 | 状态 |
|---|---|---|---|---|
| 1 | [OS-188a](archive/OS-188a-batch-d-fixes.md) | 旧库升级补强：路径改写锚定库根、旧关系扩展键抬升、旧临时文件残留归档、解析失败入报告 | 中 | **已验收** `135a346`（探针✓ 812 例✓ 门禁 27✓） |
| 2 | [OS-189](archive/OS-189-pinax-retire.md) | Pinax 残留业务全部退役：院子克隆、旧清单读、导入识别、旧前缀、LICENSE、过时指引、门禁收紧 | 中 | **已验收** `3763589`（pinax 残留 29 处全属升级器/出处✓ 反向守卫 5 条✓） |
| 2a | [OS-190a](archive/OS-190a-page-ids-frontend.md) | 页面 id＝slug 的前端一半：页签 id／视图键归一、升级后视图可解析、门禁补核 `TAB_REGISTRY` | 中 | **已验收** `cfc550f`（反证✓ 门禁点名✓） |
| 3 | [OS-190](archive/OS-190-classify-complete.md) | 分类补齐：`imagegen`／`knowledge` 两个 slug、页面 id＝slug、「日志」立 manifest、Agent 栏正名、套件归属统一 | 中 | **部分验收** `f68331c`（slug／日志／Agent 栏／套件✓；前端页签未归一 → OS-190a） |
| 4 | [OS-191](archive/OS-191-graph-migration-consistency.md) | 能力图与迁移框架自洽：校验对齐、回退语义、journal 补全、可执行扫描改白名单 | 低 | **已验收**（监督线补齐 `arch:stats` 回写；探针 A1–A7✓） |
| 5 | [OS-192](archive/OS-192-shelves-manifest2.md) | 货架全面升格：五类货架进能力图、漫剧占位套件与 legacy 页面模式退役、过渡脚手架退役 | 中高 | **已验收** `2c99b6c`（48 货架全 loaded✓ 两处退役面 404✓ 808 例✓） |
| 6 | [OS-193](archive/OS-193-kernel-handles.md) | 内核件归位与句柄化：services 里的内核代码搬家、内核之间只经句柄、转供叶减半 | 高 | **已验收** `7f28172`（跨内核直连 0✓ services→内核 0✓ S2.11✓ 金样未动✓；K4 签名一半转 OS-195） |
| 7 | [OS-194](archive/OS-194-handlers-to-plugins.md) | 端点实现归插件：handler 搬进模块、经 `activate()` 登记、daemon 按库快照分派 | 高 | **已验收** `826e75e`（activate 生产调用点✓ 停用 409✓ 契约零变✓） |
| 8 | [OS-195](archive/OS-195-boundary-gates.md) | 边界收口：工作台之间去直连、`protocol` 只留底座契约、门禁改量真实耦合 | 高 | **返工**（`50dccae`：把约 4,000 行实现搬进 `protocol`、13 个模块变空壳，门禁是倒着做绿的） |
| 8a | [OS-195a](archive/OS-195a-boundary-rework.md) | 边界收口返工：搬回模块、四条消费路径、钩子贡献、`services` 只留七个底座服务、门禁补三条断言 | 高 | **主体已验收** `2e17198`（空壳 0✓ 跨模块 0✓ 钩子贡献✓ 反证红✓）；余项 → OS-195b |
| 8b | [OS-195b](archive/OS-195b-boundary-tails.md) | 边界收口返工（二）：`factGuard` 回内核、`host-api@2` 退役、经 protocol 绕行的叶子清零、门禁加「protocol 不许经登记表取能力」 | 中 | **已验收** `b3342f8`（登记表持有者只剩自身✓ 绕行叶子清零✓） |
| 9 | [OS-196](archive/OS-196-dynamic-loading.md) | 动态装载开放：本机模块根的信任门、身份门、边界门、切换门、失败门 | 高 | **返工**（`4532448`：信任门与来源闸✓；边界门可绕过、先激活后检查、依赖文件改了不生效、能接管宿主端点——均端到端实证） |
| 9a | [OS-196a](archive/OS-196a-dynamic-loading-rework.md) | 动态装载返工：边界门运行期强制、先检查后激活、整图缓存失效、端点归属规则＋模块自带端点契约、钩子接入 | 高 | **已验收** `28ca775`（六场景仪器全翻转✓ 九例对抗全拒✓ 832 例✓；engines 抬到 ≥22.15） |
| 10 | [OS-197](archive/OS-197-migration-wiring.md) | 迁移器接线：生产调用点、失败安全阀、回退保护 | 中高 | **主体已验收**（Qoder 施工；探针 13 项 12 过✓）；两处返工 → OS-197a |
| 10a | [OS-197a](archive/OS-197a-migration-rework.md) | 迁移器接线返工：修好迁移器后要能重试、回退保护下沉到能力解析 | 中 | **已验收** `bb248eb`（探针 13/13✓ 解析层拒绝✓） |
| 11 | [OS-198](archive/OS-198-slots-wiring.md) | slot 编排接线：前端消费 manifest 投影；第三方工作台的页面 | 高 | **主体已验收**（Qoder 施工；接口探针✓ 浏览器冒烟✓ 截图已归档）；四处返工 → OS-198a |
| 11a | [OS-198a](archive/OS-198a-slots-rework.md) | slot 编排返工：第三方页签收得起要放得回、模块页面只服务声明的入口、门禁补断言、`app.js` 回落 | 中 | **已验收** `453df91`（探针 15/15✓ 资源白名单✓ 浏览器收起→勾回→刷新仍在✓） |
| 12 | [OS-199](archive/OS-199-docs-settle.md) | 文档与门禁收口：ADR／协议／README／AGENTS 对齐，数字锚扩到 README | 低 | **部分通过**（Qoder 施工；数字锚✓ ADR 两张表与 manifest 逐项一致✓）；六处对不上实现 → OS-199a |
| 12a | [OS-199a](archive/OS-199a-docs-rework.md) | 文档收口返工：README 仓结构表、ADR 0002／0003、协议文档、AGENTS、规划状态对齐实现 | 低 | **已验收** `18e7bed`（六处逐条核✓ 发布检查器 11/11✓） |

**清账批已全部收口（2026-11-25 晚）**：19 张单（12 主单＋7 张段内返工，含 OS-196a）全部已验收；总验收记录见 [`OS-cleanup-final-acceptance.md`](archive/OS-cleanup-final-acceptance.md)——845 例／843 过／2 跳过／0 挂、门禁 29／0／0、端点 108、`app.js` 10,107 行、发布检查器 11/11、隔离 e2e 全绿；七句完成口径逐句有探针。本地提交未推送。

**完成口径**（七句，见规划 §1）：Pinax 运行时关联为零；旧库升级不改错不漏改；分类表逐行落地；内核只经能力句柄；D 批四个机制都有生产调用方；第三方可执行模块按 ADR 0003 开门；文档与实现一致。

## 第四批 · 插件前端适配（设置页「插件治理台」）——作者 2026-11-26 交来规划书与原型，当日回「可以」开工

> 规划见 [`plugin-frontend-batch-20261126.md`](../plan/plugin-frontend-batch-20261126.md)（含规划书原文、原型要点、裁定与监督线核出的实况）。
> 施工走 CodeBuddy CLI（`hy4flash`）；派发头部规则自本批起用 [`DISPATCH-RULES.md`](DISPATCH-RULES.md)（计划文件每批带 `rules`，取代派发器里过时的缺省规则）。逐张派、逐张验收，上一张验收通过才派下一张。**不 push**（推送由作者下令）。

| 序 | 工单 | 内容 | 风险 | 状态 |
|---|---|---|---|---|
| 1 | [OS-200](archive/OS-200-projection-fields.md) | 后端投影补全：模块逐条依赖解析、反向依赖、降级态、停用预检、slot 降级标记、货架并入、启停闸同源 | 中 | **已验收** `0cfc25c`（探针 53/53✓ 闸同源反证✓ 853 例／门禁 29／数字锚✓；记录见 [OS-200-acceptance.md](archive/OS-200-acceptance.md)） |
| 2 | [OS-201](archive/OS-201-governance-cards.md) | 治理台·卡片流与启停确认：替换「模块」节，21 件逐卡，确认条按位置生成，没开库置灰，闸报错如实显示 | 中高 | **已验收** `527d0b6`＋`0952c8e`（探针 41/41✓ 反证✓ 868 例／门禁 29✓ 浏览器冒烟 3 图✓；记录见 [OS-201-acceptance.md](archive/OS-201-acceptance.md)） |
| 2a | [OS-201a](archive/OS-201a-governance-modules-only.md) | 治理台返工：只管 21 件模块，48 件货架不进治理台、不给假开关 | 中 | **已验收** `0952c8e` |
| 3 | [OS-202](archive/OS-202-governance-graph.md) | 治理台·能力图：吃投影算布局的 SVG，点选高亮并定位卡片，可收起 | 中 | **已验收** `d0dbd56`＋`5769635`（探针 17/17✓ 反证✓ 878 例／门禁 29✓ 浏览器实测点选生效＋2 图；记录见 [OS-202-acceptance.md](archive/OS-202-acceptance.md)） |
| 3a | [OS-202a](archive/OS-202a-graph-clickable.md) | 能力图返工：节点必须点得动（补 data-gov-action／键盘可达＋接线回归测试） | 中 | **已验收** `5769635` |
| 4 | [OS-203](archive/OS-203-degraded-surfaces.md) | 降级显形：页签／右栏入口／顶栏动作／设置区统一灰显＋悬停说明，直接进视图给说明页 | 中高 | **已验收** `1077313`＋`7d401f7`（探针 19/19＋专项 10/10✓ 反证✓ 893 例／门禁 29✓ 浏览器实测 3 图；记录见 [OS-203-acceptance.md](archive/OS-203-acceptance.md)） |
| 4a | [OS-203a](archive/OS-203a-degraded-tails.md) | 降级返工：右栏入口不许消失（改灰显）、设置区降级提示必须命中 | 中 | **已验收** `7d401f7` |
| 5 | [OS-204](archive/OS-204-settings-converge.md) | 设置页收敛：导航两大域七项只在一处定义，面板独立成节，三处单一装载，旧分区深链重定向，「关于」版本号 | 中 | **已验收** `b2083d4`（探针 20/20✓ 900 例／门禁 29✓ app.js 10,095→10,044✓ 浏览器实测：七项导航＋/api/suites 零请求＋版本 0.2.0；记录见 [OS-204-acceptance.md](archive/OS-204-acceptance.md)） |
| 6 | [OS-205](archive/OS-205-display-names.md) | 显示名迁入投影：命名表退掉模块页签列，门禁与测试改指 manifest 显示名（等价加强） | 中高 | **已验收** `8af8062`（探针 19/19✓ 两条反证均红✓ 900 例／门禁 29✓ manifest 零改动；记录见 [OS-205-acceptance.md](archive/OS-205-acceptance.md)） |

| 6a | [OS-205a](archive/OS-205a-no-library-toggle.md) | 批末返工：没开库时启停开关必须置灰 | 低 | **已验收** `7cfe41b` |

**第四批已收口（2026-11-26）**：6 张主单＋4 张段内返工全部验收；902 例／900 过／2 跳过／0 挂、门禁 29／0／0、端点 108、`app.js` 10,107→**10,044**（净降 63）、模块清单零改动；七句出口条件由 `final-seven-batch4.mjs` 逐句实测 17/17。总验收记录见 [batch4-final-acceptance.md](archive/batch4-final-acceptance.md)。22 个提交未 push。

**出口条件（七句）**见规划 §6；**不做**见规划 §7。

## 第五批 · 页面可视测试与后端必要功能测试（作者 2026-11-26 要求；**不外发，监督线独立施工**）

> 规划见 [`page-testing-batch-20261126.md`](../plan/page-testing-batch-20261126.md)。零新增 npm 依赖、零构建；测试全用临时库与临时 daemon，不碰 8807/真库。

| 序 | 工单 | 内容 | 风险 | 状态 |
|---|---|---|---|---|
| 1 | [OS-206](archive/OS-206-test-harness-matrix.md) | 共享临时 daemon fixture、页面矩阵、CDP 客户端、浏览器 smoke 入口与报告 schema | 中 | **已验收** `963d4a8` |
| 2 | [OS-207](archive/OS-207-browser-page-tests.md) | 全页面真实可视测试、页内视图、弹层、窄屏、iframe、截图与错误门禁 | 高 | **已验收** `5888f45`（34/34） |
| 3 | [OS-208](archive/OS-208-page-api-tests.md) | 页面必需 API 真实 HTTP 测试，补日志/草稿/Agent/任务/偏好/KB 缺口 | 中高 | **已验收** `435fe64` |
| 4 | [OS-209](archive/OS-209-write-governance-mcp-tests.md) | 写入/治理/恢复/迁移/41 模块端点停用恢复/MCP 隔离数据工具矩阵 | 高 | **已验收** `5993357`（[记录](archive/OS-209-acceptance.md)） |
| 5 | [OS-210](archive/OS-210-ci-report-docs.md) | CI 隔离 e2e＋browser job、报告完整性门禁、文档与数字锚收口 | 中 | **已验收**（[记录](archive/OS-210-acceptance.md)） |

**第五批已收口（2026-11-26）**：OS-206～210 五张单全部验收；真实 Chromium 34/34（47 viewport／34 截图）、页面必需 API 22 项、41 模块端点停用恢复、MCP 24 工具隔离链路全绿；全量 930 例／928 过／2 跳过／0 挂、门禁 29/0/0、隔离 E2E 23/23。五张实施提交未 push。总验收见 [batch5-final-acceptance.md](archive/batch5-final-acceptance.md)。

**出口条件（六句）**见规划 §4；**不做**：不引 npm 浏览器框架、不做像素 diff、不连 8807、不写真实库。

## OS-211～231 · MCP 构建、项目升级与独立知识库（作者 2026-11-26 裁定；workflow 双模型施工）

> 作者优先级：①先修 MCP＋sample；②通用 build-project/update-project；③独立知识库插件，首版直接 HyperGraphRAG。
> 顺序：**构建 → 升级 → 知识库**。规划见 [`mcp-build-upgrade-knowledge-20261126.md`](../plan/mcp-build-upgrade-knowledge-20261126.md)。

| 阶段 | 工单 | 内容 | 依赖 | 状态 |
|---|---|---|---|---|
| A | OS-211 | 写边界与 fact 完整性 | 无 | 已验收（`417a902`） |
| A | OS-212 | operate skill 协议 | 无 | 已验收（`417a902`） |
| A | OS-213 | MCP 构建原语 I | 211 | 已验收（`73dd879`） |
| A | OS-214 | 剧本/扮演服务端原语 | 211 | 已验收（`cc60110`） |
| A | OS-215 | MCP 构建原语 II | 213、214 | 已验收（`0784628`） |
| A | OS-216 | build-project skill | 212、213、215 | 已验收（`646709b`） |
| A | OS-217 | MCP-only 水浒构建器 | 216 | 已验收（`9b1e5e8`） |
| A | OS-218 | 新水浒样本落盘 | 217 | 已验收（`9b1e5e8`） |
| A | OS-219 | MCP 文档/门禁/CI | 218 | 已验收（`d6b8761`） |
| B | OS-220 | 只读升级诊断/计划 | 无 | 已验收 |
| B | OS-221 | 迁移状态/备份 API | 220 | 已验收 |
| B | OS-222 | 确认执行/MCP 升级工具 | 221 | 已验收 |
| B | OS-223 | update-project skill | 222 | 已验收 |
| B | OS-224 | 迁移 E2E/收口 | 223 | 已验收 |
| C | OS-225 | 中性 wiki 呈现层 | 无 | 已验收 |
| C | OS-226 | 多知识库/文档/定制模型 | 225 | 已验收 |
| C | OS-227 | 独立知识库工作台 | 226 | 已验收 |
| C | OS-228 | HyperGraphRAG kernel/sidecar | 226 | 已验收 |
| C | OS-229 | API/MCP/Agent 统一检索 | 227、228 | 已验收 |
| C | OS-230 | 真实 HyperGraphRAG 黄金语料验收 | 229 | 部分完成（runtime 真 health 已过；黄金 recall/来源质量未验）→ **排期 D3** |
| C | OS-231 | 知识库 E2E/总收口 | 230 | 已验收（OS-230 除外） |
| D | OS-232 | 官方样例库首次启动登记 | 231 | 已验收（`f0ee825`／`8e2a29f`；CI 换行归一 `1c7e45e`） |

**Workflow**：dsv4flash＝`opencode-go-responses/deepseek-v4.1-flash`，hy4flash＝`opencode-go-responses/hy4-flash-free`；模型交替顺序见规划 §3，**实际并发以文件面和依赖为准**：A1/A3/A4、B1/B2、C1/C3 串行，A2/C2 文件面隔离时并行。施工不提交、不 push；监督线逐阶段验收后提交。

### 剩余排期（2026-11-27 裁定，按此顺序解决）

> 本表是 OS-211～232 之后**剩余待办的解决顺序**；每项做完即改状态并删行。动工前先在此登记，不排期的留在 `LEGACY-ITEMS.md`【后续可选】。

| 序 | 事项 | 类别 | 前置 | 完成判据 | 状态 |
|---|---|---|---|---|---|
| D1 | 合并与推送：把 OS-225～232（7+3 提交）从本地 `main` 推到 `origin/main`，CI 首跑全绿 | 交付 | 无 | `git push origin main` 后 GitHub Actions 两轮测试/验收/arch/隔离 E2E 全绿 | **已验收**（`53bbd4c` 推送；CI run `46094337175` 两 job 全绿：gates ✓ / browser-smoke ✓） |
| D2 | 台账回写：阶段 A 状态（`417a902`～`d6b8761` 已验收）、OS-232 入档、数字锚 1073/1071/2 | 文档 | D1 | `number-anchors --check` 与 `acceptance` 全绿；看板与真实 git 一致 | **已验收**（`53bbd4c`；锚 1073 例／29 门禁／129 端点／app.js 10047） |
| D3 | OS-230 事实源与黄金语料：先把《水浒传》补到**前 10 回满配**（唯一事实源），再跑 golden query。**作者裁定（2026-11-27）**：①补第 2–10 回再验收；②内容只经真实 MCP 工具 clean-room 落盘，**不 BYOK**（沿用隔离假上游，不接真 provider 密钥）；③**事实链优先、正文为出处**（FACT-FIRST）；gold query 从这 10 回的事实链出 | 验证 | D1 | ①`samples/水浒传/正文/` 有第 1–10 回；②39 条 fact 过 `fact.data/v3`、`fact/wiki revision` 一致；③`knowledge-packs/shuihu-10ch/gold.json` 由其事实链生成；④MCP clean-room E2E 绿并如实标注 `semanticModelVerified:false` | **事实源已验收**（`d7482f63`：10 回正文＋10 本剧本 21,284 字、39 条 fact、gold 16 query、E2E 17/17）；**语义质量四门槛待 provider**：验收脚本 `tools/verify/verify-semantic-quality.mjs` 已就绪，缺 python/embedding/llm 三项时报 `SEMANTIC_QUALITY_BLOCKED`（exit 2），未验证不得宣称通过 |
| D4 | 版本 tag `v0.3.0` | 发布 | D1＋D3 结果（可无条件发版则 D3 可并行） | 作者在【作者动作】明示后打 tag | **已推送**（`v0.3.0`，2026-11-28） |
| D5 | 作者切换新版：停 8807 旧 daemon → 新版启动 → 五个库重加 → 首次打开升级留档 | 作者动作 | D1 | 作者亲验回报；`templated` 留档目录与 `.history/upgrade-*` 齐 | **已达成（2026-11-28 实测）**：8807 跑新版（generation 9，`appVersion 0.2.0`）；本机清单已登记水浒样本（`source=openstory`）；样例库为前 10 回满配。作者如另有真库需升级，按 `.history/upgrade-*` 流程走 |
| D6 | NovelPedia 真实数据导出→导入回环复验 | 挂账转排期 | D1 | 真实书库回环一致，差异清单可解释 | **原表述已推翻**（作者 2026-11-28：NovelPedia 与世界书同源，见 `D6-novelpedia-actual-gap.md`）。真缺口是「fact → 世界书笔记」缺导出端点 → **D6b 已实现**（`POST /api/reference/from-fact`，39 条投影实测、6 例纯函数单测）；剩余「真书跑一遍」降级为可选验证 |

**依赖说明**：D1→D2→D3 已完成或已就绪；D4–D6 三张都停在「需要作者一句话或一份素材」，不是代码没写。

**当前卡点（2026-11-28 盘点）**：

| 卡点 | 需要什么 | 拿到后怎么跑 |
|---|---|---|
| D3 语义质量四门槛 | ① HyperGraphRAG venv 的 python 路径（设置页「本地 RAG」显示状态与安装命令）② `OPENSTORY_LLM_MODULE`（**embedding 已默认本地，不用配**） | `node tools/verify/verify-semantic-quality.mjs --library knowledge-packs/shuihu-10ch --report out.json`；缺项时如实 `SEMANTIC_QUALITY_BLOCKED` |
| ~~D4 版本 tag~~ | ✅ 已完成 | `v0.3.0` 已推送 |
| ~~D6 NovelPedia 回环~~ | ✅ 原表述已推翻 + D6b 已实现 | 见 `D6-novelpedia-actual-gap.md`；`POST /api/reference/from-fact` |

**OS-233（本批新增）**：本地 RAG 运行时进设置页——`/api/knowledge-runtime/{status,install-plan,config}` 三端点；「引擎与存储 · 本地 RAG」显示状态/缺项/依赖体积/可复制安装命令；embedding 默认走仓内本地 transformers.js（`tools/knowledge-runtime/openstory_local_embedding.py`），不联网、不需 key。安装不代跑（torch 约 2GB）。

D3 的唯一事实源＝水浒前 10 回满配的**事实链**（fact entries＋wiki 派生层），正文只作逐字出处；补章只允许经 MCP 官方工具 clean-room 落盘（脚本自身只造隔离环境、不直接写业务稿），不 BYOK；语义质量若无真 provider 就如实标 `semanticModelVerified:false`，不得把假上游写成真实验收。若日后仍要用 HyperGraphRAG 跑语义检索，worker 必须从官方内部链路取 `full_doc_id/chunk_order_index`，不得自建词面检索冒充——拿不到可验证映射就如实报阻塞。

## OS-236～242 · 知识库 Release/Local 改造（2026-11-29 规划；2026-12-09 按证据重标）

> 作者裁定：Release 包与 Local 组合是两层，不是三层。Release 包按内容分类（宫斗/穿越/修仙等）；
> 每个作品拉取多个包组成 Local 引用组合，并锁定 revision。**Local 不是新工作台，世界书原有 Wiki／图谱保持独立。**
>
> **2026-12-09 重标（此前 7 行一律「待派」，与实际不符）**：逐条核代码后，结论不是「已完成但标错」，
> 而是**两条验收点已被后续单覆盖、一条半覆盖、四条仍未开工**。判据：`knowledgeRefs`／作品级 refs／
> revision 锁定在 `src/` **零命中**；「本作引用」在 `public/` **零命中**。口径同
> `LEGACY-ITEMS.md`【后续可选】「知识库作用域」一条（缺作品级 refs 与版本锁定）。

| 工单 | 内容 | 依赖 | 状态 |
|---|---|---|---|
| OS-236 | Release/Local 数据契约与迁移设计 | 无 | **待办**——`knowledgeRefs` 契约未冻结（`src/` 零命中） |
| OS-237 | Release 包目录、预览、安装与版本信息 | 236 | **已覆盖**——OS-281/282 九题材包货架＋`knowledgePackInstall` 装包通路 |
| OS-238 | Local 引用清单 CRUD + revision 锁定 | 237 | **待办**——仍是全局单例 `activeLibraryId`，无作品级 refs、无 revision 漂移可见 |
| OS-239 | 多库确定性检索编排 | 238 | **已覆盖**——OS-255/244：`scope:'global'` 逐库稳定轮转、逐库诊断、去重键带 revision |
| OS-240 | 工作台：知识包 / 本作引用（世界书不融合） | 239 | **半覆盖**——「知识包」面随 OS-282 上线；「本作引用」面未做 |
| OS-241 | 正文现有资料抽屉新增知识库卡片与 Agent/MCP 同源消费 | 240 | **待办**——现只有 composer 的 Agent 标注卡，资料抽屉无知识库卡片 |
| OS-242 | E2E、文档、数字锚与总验收 | 241 | **待办**——依赖 236/238/240/241 |

### OS-243 · 知识库文档集与统一 RAG 搜索面板（2026-11-29）

| 项 | 内容 |
|---|---|
| 作者需求 | 知识库作为文档集插件，有分类标准和统一 RAG 搜索面板 |
| 状态 | 已验收（2026-12-07 收尾；终态） |
| 范围 | 现有知识库前端；不实现 Release/Local，不融合世界书 |
| 交付 | 统一搜索面板、结果来源、命中打开原文、文档阅读、Enter 搜索、切库隔离；单测 1087 过、验收 33 全过、Chromium 39/39、隔离 E2E 23/23 |
| 工单 | [`OS-243-knowledge-document-search.md`](archive/OS-243-knowledge-document-search.md) |

### OS-244 · 知识库插件完整闭环与水浒演示（2026-11-29）

| 项 | 内容 |
|---|---|
| 作者需求 | 完整做出知识库插件，并在水浒传前端验证理解 |
| 状态 | 已验收（2026-12-07 收尾；终态） |
| 范围 | 单库插件：分类、文档、图谱、RAG、索引生产链、错误恢复、隔离演示；不实现 Release/Local |
| 交付 | 后端 staging/publish/fresh/query 主链；前端图谱/标签/双链/竞态；演示语料 2026-12-07 由水浒 41 文档摘牌换为产品包 `official-starter`（5 篇），演示脚本改 `tools/verify/knowledge-pack-demo.mjs`，文档数改为动态读数 |
| 验证 | 单测 1107 过、验收 33 全过、Chromium 39/39＋水浒 1/1、隔离 E2E 23/23 |
| 工单 | [`OS-244-knowledge-plugin-complete.md`](archive/OS-244-knowledge-plugin-complete.md) |

### OS-255 · 知识库改为全局文档库（2026-11-30）

| 项 | 内容 |
|---|---|
| 作者需求 | 知识库是全局文档，不是 Wiki；搜索框位于右上角或不显眼位置 |
| 状态 | 已验收（2026-12-07 收尾；终态） |
| 范围 | 去 Wiki 化前端＋全局 catalog＋跨库 RAG；Release/Local 仍不施工 |
| 交付 | 全局文档目录、纯 Markdown 阅读、右上角搜索、跨库轮转与逐库诊断、MCP/Agent 同源 |
| 验证 | 单测 1117 过、验收 33 全过、Chromium 38/38＋水浒 1/1、隔离 E2E 23/23 |
| 工单 | [`OS-255-global-knowledge-documents.md`](archive/OS-255-global-knowledge-documents.md) |

完整依赖、允许改动范围、验收点与“不做”见 [`OS-236-242-knowledge-release-local-plan.md`](archive/OS-236-242-knowledge-release-local-plan.md)。
架构与原型见 [`architecture-worldbook-vs-knowledgebase.md`](../architecture-worldbook-vs-knowledgebase.md)。
OS-243／244／255 三单已于 2026-12-07 收尾转「已验收」，不再挂「待验收」。
OS-235 预留给 provider 后续修复，本批不占用；OS-236～242（Release/Local）仍**未批准施工**，属下一个待派批次而非遗留尾巴。

## OS-245～250 · 三形态合一（小说／短篇／剧本进同一插件，2026-11-29 作者裁定）

> **作者口径**：短故事、长故事、剧本三种加载格式都允许；同一插件支持多种形态，可一个或多个同时存在或独立存在；
> 彼此有官方转换方式；功能聚拢，**从此不再有「剧本」这个单独插件**。
> **已定取舍**：①新建总称模块（不是并入 chapters 目录）；②短篇独立成第三个 carrier。

**现状核实（调研结论）**：剧本模块只有 2 个互转端点（`scriptToFact`/`scriptFromFact`），
文件 CRUD 本就共用 `/api/chapter`；`chapterWrite.mjs` 已同时放行 `正文`/`剧本` 两目录；manifest 校验支持多 page/slot。
真正的缺口是**形态无数据承载**：卷＝目录名、幕＝markdown 块、短篇＝genre brief，三者互不贯通；`genres.requiredCarriers` 无人消费。

**进度小结（2026-12-02）**：地基两张（OS-245/246）已落地并随 `83aa0dc` 入库；
剧本插件已随 `edfa2f4` 删除、互转件并入 `src/modules/chapters/`（**未新建 `prose-suite/`**，与 OS-247 原单路线不同）；
形态路由（OS-248）已交付（2026-12-08，1414 例；门禁 33/0/0），三向转换（OS-249）与收口（OS-250）**未施工，已转缺口台账 [`KNOWN-GAPS.md`](../KNOWN-GAPS.md) G13**（不再以工单记账）。

| 序 | 工单 | 内容 | 依赖 | 状态 |
|---|---|---|---|---|
| 1 | OS-245 | **结构模型**：`project.json` 升 `schemaVersion:5`，`structure: {form, unit, numbered, volume, division}` | 无 | **已验收**：`FORM_SPECS`/`formOfCarrier`/`defaultStructure`/`validateStructure`；`PROJECT_DOC_FIELDS` 加 structure；读 @4 兼容、写 @5；金样升版 |
| 2 | OS-246 | **短篇 carrier**：`openstory.carrier.short` + 骨架 + 建库选项 | 245 | **已验收**：`PROJECT_KINDS.short`＝短篇/世界书/日志；carrier 注册表 3 载体全绿；建库三项（小说/短篇/剧本） |
| 3 | OS-247 | **模块合并**：新建 `prose-suite/`，chapters＋script 搬入，一模块三 page | 246 | **已验收（改口径，2026-12-07 核定）**：原单「不再有剧本单独插件、功能聚拢」的目标已达成——`edfa2f4` 删除剧本插件、`scriptFact`/`scriptParse` 并入 `src/modules/chapters/`、剧本按内容识别；未新建 `prose-suite/` 是**实现路线替换**而非缺交（新建总称模块当时列入取舍①，最终以 chapters 承载三个 page 的方式满足）。后续 OS-248 形态路由直接基于 chapters 做，不再补建目录 |
| 4 | OS-248 | **形态路由**：投影按 carrier+genre 决定显示哪些 page | 247 | **已交付（2026-12-08）**：`src/protocol/formRouting.mjs` 纯函数（载体→形态/目录/页、三源形态判定、体裁裁页）＋`/api/plugins.routing` 下发＋前端照投影裁页签；`state.libDirs` 退回磁盘事实（删掉 app.js 两处 excludedPages 改写）；`requiredCarriers` 开始被消费并对未知载体报警；`workbenchRail` 四级回退（含退役目录名`短篇`）收成一处。详见 [OS-248](archive/OS-248-form-routing.md) |
| 5 | OS-249 | **官方转换端点** | 248 | **未施工 → 缺口台账 G13**（[`KNOWN-GAPS.md`](../KNOWN-GAPS.md)）：依赖 OS-248；确定性骨架逻辑已在 `tools/samples/prose-to-script-dryrun.mjs` 验证过（10 章→10 幕 29 场） |
| 6 | OS-250 | **收口** | 249 | **未施工 → 缺口台账 G13**：依赖 OS-249 |

**工作量估算**：6 张单，按既往节奏（OS-200～205 六张主单约两个工作单元）约 **2–3 个工作单元**。
其中 OS-249 最不确定——语义转换质量取决于 provider，按现行「不 BYOK」口径只能出确定性骨架＋诚实标注。

**明确不做**：不合并世界书/知识库（它们是独立语义层）；不做三种形态的实时双向同步（作者已定：一次性转换）；
不在本轮做 Release/Local 知识包（OS-236～244 另批）。

## OS-251～254 · 统一右栏（工作台 rail）——**已验收**（2026-12-02，提交 `83aa0dc`）

> **作者口径**：正文模块原本左有知识图谱/大纲、右有分析插件。现在要给**所有正文形态**（小说／短篇／剧本）加一个
> **统一的右侧边栏**，可整体收起；后续内容都注册进右栏，形态对应的插件集可不同，交给用户自定义。
> **2026-12-01 追加裁定**：左栏撤掉、**所有插件统一放右边**；右栏＝**贴屏幕右边缘的竖排按钮列 ＋ tab 切换**（同一时刻只显示一个插件前端）；
> 列首一枚折叠键、列尾一枚设置键（可改启用与顺序）。

**最终形态**（以作者 2026-12-01 裁定为准，见 `public/views/workbenchRail.mjs`）：
```
┌──────────────┬────┐
│ 插件前端      │ ⧉ │ ← 折叠/展开（列首）
│（tab 切换）   │分析│
│              │章节│ ← 每个插件一枚
│              │图谱│
│              │ ⚙ │ ← 设置（列尾）
└──────────────┴────┘
```

| 序 | 工单 | 内容 | 状态 |
|---|---|---|---|
| 1 | OS-251 | **容器化**：`analyze-panel` → 通用 `workbench-rail`（用已有 `slot:"right"`）；收起键挂 `slotAction` 降级闸；收起状态落 `ui-state.workbenchRailCollapsed`；窄屏（≤1000px）走覆盖抽屉 | **已验收** |
| 2 | OS-252 | **卡注册**：插件注册表独立成 `public/views/railCards.mjs`（app.js 只注入 render 回调）；`analysis` 搬入 | **已验收** |
| 3 | OS-253 | **按形态过滤**：`currentForm()` 四级回退（carrier→structure.form→kind→libDirs）；`cardInScope` 支持 scope/forms/views | **已验收** |
| 4 | OS-254 | **收口**：插件 id 用 `rail-*` 前缀避开 S2.12；`ui-state` 四键（collapsed/cards/active/order）；文档与锚 | **已验收** |

**落地方式（作者 2026-12-02 裁定：以并行线实现为准）**：本批最终代码由并行工作流在 `83aa0dc` 一并落地，
我方早期版本（文字标签列）被对方的图标列替代；后续只做回归修复，不回退对方设计。

**已知约束**：`src/protocol/slots.mjs` 注释写明「扩展 slot＝改这张表＋同步前端编排与验收，不提供运行时自注册入口」——
本轮不新增 slot 种类，只把已有 `right` 真正接通，因此不触碰该宪法条款。
**OS-48 口径澄清（2026-11-30 施工中撞出）**：OS-48 的「开关任何一栏都不动正文一像素」指**开关动作不改变纸面默认位置**，
不是「收起后纸面停在展开位置」。正确语义是：`.has-analyze` 从「右栏打开过」收紧为「右栏当前可见」。





| 事项 | 说明 |
|---|---|
| RAG 导出 | FACT-FIRST 待接入清单里只有规划，无代码 |
| 「设置键→消费者」守卫表当前为空表 | 机制有效，暂无可登记的键 |
| 上游 fact 内核演进不再自动跟进 | 段 B 退役 vendor 漂移检测后成立；金样自 OS-172 起是内部格式契约，不再以桌面端互认为验收（ADR 0002 §七） |
| ~~NovelPedia 真实数据复验~~ | **已转排期 D6**（2026-11-27），不再挂账。 |
| ~~无自动化 UI 测试~~ | **已完成**：OS-206/207 34 个真实 Chromium 场景；OS-210 接入 CI；本批扩到 38 场景并修好 CI 浏览器启动。 |
| **新 demo：《水浒传》从 0 新建** | 【作者裁定 2026-11-24 晚】新 demo **只做《水浒传》**，优先级最低。**已完成**：样本已由 MCP clean-room 重建到前 10 回满配（`d7482f63`），`DEMO.md` 口径已同步。 |

## OS-256 · 插件验收发现（2026-11-30，待办）

> 口径见 AGENTS.md「工单口径（OS-256 起）」：立项先写验收点；验收只给结论，当轮不修。

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-256](archive/OS-256-worldbook-create-note-button.md) | 世界书「新建笔记/标签」创建按钮无效（`data-kind` 截胡 `ref-create`） | 中 | 已验收（1–5 通过；全量单测待补跑） | 6 条，见工单 |

## OS-257 · 产物与版本中心（2026-11-30 盘点完成，待派）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-257](archive/OS-257-artifacts-version-center.md) | 产物 × 日志合并为「产物与版本」页签（左目录/最近修改，右时间线/diff/版本） | 中 | 已验收（7 条通过；恢复交互留待回归） | 8 条，见工单 |

## OS-262 · 分析基础设施（2026-12-02 已交付）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-262](archive/OS-262-analysis-infrastructure.md) | 分析任务进任务中心、结果落 .openstory/analysis、任务球重做、模型调用补 session 头 | 中 | 已交付 | job 可见／刷新不丢／log 有 analysis 记录 |

## OS-260 · 大纲插件（2026-12-01 已交付）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-260](archive/OS-260-outline-plugin.md) | 按章存、100 章分片、实时渲染＋无框编辑 | 低 | 已交付 | part-NN 落盘／保存只回写本节／标题层级 |

## OS-261 · 智能分析模块解耦（2026-12-02 P1–P4 已交付）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-261](archive/OS-261-analysis-modules-design.md) | 文风/OOC/剧情/编辑点评 四模块独立；轻任务批注、重任务 agent | 中（涉及分析链路重排） | P1–P4 已交付（四 tab／OOC 单角色／剧情三档权限） | 四 tab、annotation 归一、job 与 runtime 分流 |

## OS-259 · 世界书插件化设计（2026-12-02 v3.0 已交付）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-259](archive/OS-259-worldbook-plugin-design.md) | 世界书插件形态：条目/关系/摘要三视图，人物并入 | 中（涉及右栏卡片收敛） | v3.0 已交付（货架/两口径/双链降级/图谱裁剪） | 缩略行、类型 chips、双链降级、图谱裁剪 |

## OS-258 · 正文工作台前端走查（2026-12-01，待点名批次）

| 工单 | 内容 | 风险 | 状态 | 验收点 |
|---|---|---|---|---|
| [OS-258](archive/OS-258-chapters-frontend-review.md) | 正文/短篇/剧本共用组件的前端一致性问题与收敛方案 | 低（纯走查） | B1/B2 已交付（P0-2、P1-4、P1-5、P1-6）；B3/B4 待派 | 4 条测试建议，见工单 |

## OS-263～277 · 质量三面＋备课包＋剧情因果图（2026-12-02 已定稿，待派）

> 作者交来两份蓝图并授权「我给诉求，你来决策……往上迭代创作能力，工程细节我不 care」；「不必额外安排验证」。
> 蓝图原文（逐字）＋校勘记：[质量三面](../plan/quality-three-faces-blueprint.md) · [因果图](../plan/causal-graph-blueprint.md)。
> **决策记录、依赖图、每单允许改动范围与做完判据只在计划文件**：[`OS-263-273-quality-causal-plan.md`](archive/OS-263-273-quality-causal-plan.md)。
> 立项时按 OS-256 口径一单一文件、先写验收点；本段只记状态。

| 工单 | 内容 | 依赖 | 风险 | 状态 | 做完判据 |
|---|---|---|---|---|---|
| [OS-263](archive/OS-263-causal-contract-fact-graph.md) | 因果契约（`causes`／hypothesis 时间锚）＋**唯一收束函数**＋factGraph 投影＋无环与种收对账 | 无 | 高 | **已验收（监督线）**（两轮返工后独立复验「可放行」；门禁/E2E 全绿） | 赐宴五拍 trace 夹具→投影出图要素齐 |
| OS-264 | 问答管线 ask：端点＋MCP `openstory_ask`＋面板「问」模式＋Agent 消费 | 无 | 中 | **已验收（监督线）**（两轮复核修完 6+2 项；隔离 8/8、矩阵 37/37。语义质量留作者试玩） | 「淑人」问答含引用；空命中不凭记忆答 |
| [OS-265](archive/OS-265-compose-kit-v1.md) | 备课包 compose v1：大纲格＋世界书格＋前情格，`prose.compose@1`，`view=writer/author` | 无 | 中 | **已验收（监督线）**（两轮复核后 author⊇writer/混书/旁路档/跨章剧透全修；门禁全绿） | 水浒第 5 章三格在预算内 |
| [OS-266](archive/OS-266-causal-graph-view.md) | 因果图视图：章 × 线头泳道 DAG（SVG）、点 A 点 B 手连边、时钟压力条、写作前沿线、MCP `openstory_fact_graph` | **275、263**（277 仅验收；含 fronts 读面扩展） | 中高 | **已验收**（返工后门禁闭环；后端成环闸已补、`.history` 口径改实述、矩阵 39/39；2026-12-07 收尾转终态） | 水浒库出图且有边；两布局切换有位移动画；手连边落账且有 diff log |
| [OS-267](archive/OS-267-fact-increment-writeback.md) | 事实增量回写：待确认卡、因果边提议、读者知情（`readerCognition`）、enrich 旁证入账、MCP `openstory_fact_write` | 263、276 | 高 | **已交付（监督线，门禁闭环）** | 采纳后 fact 长出本章实体／事件（带 causes）；`wiki.json` 伏笔可入卡 |
| [OS-268](archive/OS-268-candidate-axes-screening.md) | 候选五轴＋提议器 v2＋**筛除留痕**（幽灵边数据源）＋采纳回写带边／生成草稿 | 263、276 | 高 | **已交付（8b376d5；监督线两轮复核＋返工，1239/0 挂）** | 每拍候选带功能／代价；被筛候选带档位与理由 |
| [OS-269](archive/OS-269-annotation-normalize.md) | annotation 归一化；文风／OOC／点评吃备课包（normalize 落 src/protocol，端点不搬） | 265 | 中 | **已验收**（四条缺陷先红后修；指纹去重为单一实现；全量 1335 例全绿、矩阵 39/39；2026-12-07 收尾转终态） | 四模块同一渲染路径；四个已复现缺陷修好；旧结果仍可见 |
| [OS-270](archive/OS-270-compose-knowledge-slot.md) | 备课包 v2 知识格＋推演 ✦ 知识注入 | 264、265、268（走端点分派） | 中 | **已交付（独立复核＋返工后，门禁闭环）** | 四格齐；✦ 候选带考据来源 |
| [OS-271](archive/OS-271-structure-lint-foreshadow-ledger.md) | 结构 lint＋伏笔负债表两卡＋伏笔 fact 对照 | 263、266（端点） | 中 | **已交付（独立复核＋返工后，门禁闭环）** | 三类伏笔问题可报；lint 四项可报 |
| [OS-272](archive/OS-272-design-board-counterfactual.md) | 读者知情视图＋反事实游览＋设计板（种债／弧光） | 266、268 | 中高 | **已验收**（返工后门禁闭环；投影污染已修、设计板真 handler 漏 await 已修；2026-12-07 收尾转终态） | 图上种债→下一章备课包可见 |
| [OS-273](archive/OS-273-rhythm-recipe-tension-curve.md) | 节奏调节闭环＋张力曲线接 fronts | **268** | 中 | **已交付（独立复核可放行，门禁闭环）** | 铺垫过密推转折；配方只是建议 |
| [OS-274](archive/OS-274-plot-standard-line.md) | **剧情标准线**：五硬伤＋五区间＋四象限（「剧情体检」卡），不合总分、无数据不判绿 | **268、266（端点）** | 中 | **已交付（独立复核可放行，门禁闭环）** | 每个硬伤有必报夹具；界面无总分；水浒无红色区间 |
| OS-275 | 故事源页迁出 `app.js`（约 700 行）＋导航收敛为「翻账本／看结构」——266 的硬前置 | 无 | 中 | **已验收（监督线）**（独立复核「可放行」，一轮返工清四项；`app.js` 净减 857） | 故事源页各 flow 照旧；`app.js` 净减；「因果」入口占位 |
| [OS-276](archive/OS-276-empty-fields-read-side.md) | 数据本体：把空置字段接上读侧（校验已存在——核对推翻了原假设）＋全字段夹具 | 263 | 中 | **已验收（监督线）**（复核 P1 同名回归已修＋2 条反例；atSpan 生产休眠已如实标注，激活留后续单） | 带字段夹具被读到；旧条目输出逐字节不变 |
| [OS-277](archive/OS-277-shuihu-sample-resample.md) | 事件粒度到拍级＋水浒样本重抽（数据单；现 10 回仅 17 个事件） | 267【唯一真硬串行】 | 中 | **已交付（独立复核＋返工后，门禁闭环；真实数据质量问题如实留存）** | 水浒 10 回事件 ≥40，带章锚点、章内序、`causes`／`function` |

**波次（2026-12-03 收回重排：按真硬依赖重画）**

```
W1 已交付：263 · 264 · 265 · 275
W2 收尾＋插队：276（复核中） · 269（零依赖，可随时开工）
W3 可见可玩：266（用 263 夹具开发） · 268（272/273/274 的唯一数据源，必须提前）
W4 喂饱账本：267 → 277（本批唯一严格串行）
W5 分析面：271（依赖 266 端点） · 273（依赖 268）
W6 设计与标准线：270（先补 knowledgeAsk 端点分派） · 272（扩 compose 范围） · 274（依赖补 266）
```

重排依据（5 处依赖错标＋3 处隐藏缺口）见计划 §二。三处隐藏缺口：① 266 需扩 `deduce.factGraphState` 只读能力喂 fronts；② 270 走 `knowledgeAsk` 端点分派而非跨模块 import；③ 274 依赖补 266（`fact_graph` 端点由 266 创建）。

### 流程与门禁（2026-12-06 补记）

| 工单 | 内容 | 状态 | 提交 | 门禁 |
|---|---|---|---|---|
| [OS-278](archive/OS-278-process-guide-gate-probe.md) | 引导面契约、真源探针、gate:report 机器汇总、CI 接入、test:affected 开发内循环 | 已交付（两轮 CI 全绿） | `969e86c`／`a6a58b1` | gate:report 全层绿；GitHub Actions run #45 两 job success |
| [OS-279](archive/OS-279-foreshadow-debt-loop.md) | **伏笔负债 → 收利息 → 推演收债**（回收侧闭环：负债表进推演、超期伏笔自动开线、揭示候选物化成能点的选项、收债结线） | 已验收（2026-12-07 收尾转终态） | `12e5d98` | 专项 8 例＋视图 1 例全绿；全量单测 1362 例零挂 |
| [OS-280](archive/OS-280-debt-single-source.md) | **伏笔负债跨页同源**（分析页负债卡改读推演的账：`GET /api/fact/debt` 只读通道，拿不到就如实标「自算」，不再各算一套口径） | 已验收（2026-12-07 收尾转终态） | `f8b33fa` | 专项 7 例全绿；端点 150→151；全层门禁七项全绿 |
| [OS-281](archive/OS-281-fixture-offboarding.md) | **测试夹具摘牌**：四题材种子包迁 `test/fixtures/`、水浒知识包删除、fixture 自标协议（manifest＋库记录＋前端徽标）、`tools/productAssets.mjs` 落位守卫、货架守卫 6 例（OS-282 扩到 8 例） | 已交付（守卫 6/6；全量 1369/0/3） | `95df212` | S5 清洁门禁 778 文件全绿；`knowledge-packs/` 只剩产品包 |
| [OS-282](archive/OS-282-knowledge-shelf.md) | **题材知识包货架与动态装载**：九个题材包（都市女频 6 篇 9.9k 字／其余八类各 4 篇 ≈5k 字，套路＋基础知识＋桥段三件套）、`knowledgeShelf.mjs` 扫码架、`POST /api/knowledge/pack/install`（confirm 闸＋`source:'seed'`）、知识库页货架一键装、MCP 装包工具、craft 技能 `knowledge-pack-router` | 已交付（端点 152／MCP 74／技能 35；都市女频真模型验收 `ok:true`） | `95df212` | 货架守卫 8 例＋装包 7 例全绿；真模型提案 1961 字、9 拍大纲、事实链 20 条、推演 3 拍、因果图 12 节点／14 边（causes 9＋reveals 4）／0 告警 |
| [OS-283](archive/OS-283-tool-param-surface.md) | **创作工具参数面**：P0 止血＝`toolParams.mjs` 目录（六支笔的温度/字数/区间/引擎钉死键）＋覆盖链＋六处硬编码清零＋CLI/DSH 温度语义透传（system 前缀＋`reasoningEffort`，标 `emulated`）＋`agent-config` 第五块 `toolParams`（逐条并、`null` 即清除）＋富化三通道分派并回单点；P1 套件声明层＝`tools.json` 三件套合流＋四层链（catalog＜suite＜user＜callSite）＋设置页「创作工具参数」区（滑杆/读数/出处/逐键回默认）＋装载期校验；P2 传参全链＝四端点与 MCP 四工具收 `params`（`validateCallSiteParams` 写侧拒收、指到 `params.<key>`）＋回执 `applied`（`sources`／`emulated`）＋新技能 `craft-tool-tuning` 教 agent 何时调温 | 已交付（P0＋P1＋P2；P3 作者否决，工单 §十） | `f2ad7e2`／`f0d6e40`／`caf09d8` | P0 17＋P1 7＋P2 4 例全绿；全量 1399 例／0 挂；验收 33/0/0；app.js 9,165 行 |

### 作者试玩清单（语义质量——门禁测不出来，只有用起来才知道）

技术验收已由监督线按逐条验收点拍板（上表）；以下是门禁覆盖不了的，值得你花十分钟：

| 试什么 | 在哪 | 看什么 |
|---|---|---|
| 知识库问答 | 知识库页右上角「问」 | 问「三品官员的老婆该叫什么」——答案靠不靠谱、引用指得对不对 |
| 备课包 | `GET /api/compose?root=<库>&chapter=5` | 三格内容对不对、世界书格选的条目是不是你想要的 |
| OOC 判定 | 正文右栏 · 分析 · OOC | 对第 1 章跑一次，verdict 像不像 |
| annotation 统一卡 | 正文右栏 · 分析四 tab | 点评/OOC/剧情/文风是不是一套卡、忽略后刷新是否复活 |

（因果图 266 交付后加入此清单。）

作者两条口径随本批生效：**文风不设线**（不打分、不排名、不进门禁）；**剧情设一条宽线**（OS-274，只判结构性硬伤，不判好坏）。
测试不另立验证单，作为副产品入单：TEST-001 确定性重放（263／268）、账本性质测试（268）、抽回对账（267）。

MCP 工具面 68 → 72（compose／ask／fact_write／fact_graph），随 265／264／267／266 落地。

## 作者动作
| 事项 | 说明 |
|---|---|
| ~~内核命名过目~~ | 已拍板（2026-11-24）：A 同意（`openstory-kernel@1`／`src/kernel/`）、B 同意（推演链归模块，Host API 升 `@2`）、C 要改（错误码去 `PINAX_` 前缀） |
| ~~第一批路线清单原文~~ | 已确认完结（2026-11-24：第一批路线已做完） |
| ~~OS-172 去 Pinax 化确认~~ | 已确认（2026-11-24 晚）；署名统一用 `skkbsgzf` 也已裁定 |
| ~~用 Pinax 桌面端开 OpenStory 新建库确认~~ | 随互认拆除作废（OS-172） |
| ~~CI 形态（OS-171）~~ | 已按 GitHub Actions 落地（Node 24、两轮测试、验收门禁、数字锚）；跑在 `ubuntu-latest`，push 后看首跑 |
| ~~D 批收口口径~~ | **已裁定（2026-11-25）：「不接受妥协」**——验收记录里的遗留全部做完，即清账批 12 张 |
| ~~分类待定项（两个 slug／「日志」）~~ | **已并入清账批**：OS-190 实施 `comfyui`→`imagegen`、`kb`→`knowledge`，页面 id＝slug，「日志」立 manifest |
| ~~`LICENSE` 两句过时表述~~ | **已并入清账批**：OS-189 改写成事实陈述，许可条款一个字不动 |
| ~~首启院子克隆去留~~ | **已裁定：退役**（OS-189 删除旧院拷贝分支） |
| ~~提交~~ | 第三批 A–D 与清账批规划已本地提交（未 push） |
| MCP 工具名与端点路径 | 维持不改（对外契约名）；要连这层也统一请明示 |
| A2 宪法过目（OS-173） | 建议等 OS-199 收口后再过目——ADR 0002 会在那张单里全面对齐实现 |
| **切换到新版（作者亲自做）** | ①**先停 8807 上的旧 daemon，再用新版起**——否则旧进程继续写旧目录，升级后的库会被拒绝打开；②本机没有 `libraries.json`，升级后库清单是空的，五个库要手动重新添加；③每个库首次打开时升级，库根会多出 `.retired-<时间戳>` 留档目录，`.history/upgrade-<时间戳>/` 另有完整备份；④`水浒传`、`泄密的心` 是双运行态目录，走合并分支，同名文件加 `.upgrade-<时间戳>` 后缀 |
| ~~push~~ | **已推送（2026-11-26）**：`main` → `ad686fd`（39 提交，`4d8ad95..ad686fd`） |
| ~~CI~~ | **已跑通（2026-11-26）**：ubuntu 首跑经 4 轮修复后全绿（run 45658464076；测试 845／843 过／2 跳过／0 挂、验收 29／0／0、arch check） |
| ~~OS-263～273 的三个疑点~~ | **已裁定（2026-12-02）**：作者授权监督线决策，裁定与理由见计划 §一「决策记录」（factGraph 是唯一因果图；幽灵边做；hypothesis 唯一收束函数）。作者只看成品，不再回问工程细节 |
| OS-230 provider 裁定（排期 D3） | **需作者定**：四题材黄金 query 用哪套 embedding/LLM provider（或显式裁定阻塞）。阶段 C 未把假上游写成真实验收；D1 推送后据此开工，拿不到可验证的文档/chunk 映射就如实标阻塞。 |
| 版本 tag | 是否打 `v0.3.0`，作者定（排期 D4） |
