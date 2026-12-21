# OS-317 · 作家人格独立模块（`persona`）＋谋意一体化（先谋意，再谋篇）

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 751ef63；作家人格内核 persona＋谋意 intent＋人格驱动习惯卡）
来源：作者 2026-12-16 讨论定稿——
「针对你目前总体的审美和文学人格问题，我有一个新的点子，我想给主编Agent赋予一个真实存在的作家人格。所有的情绪设计和剧情走向，本质上是反映出一个创作者的表达欲……创作本身不是技法和参数的堆砌，而是个人观点的外化表达。」
「writer-persona在框架里需要被当做一个独立的模块去敲定，作家人格如何思考，如何判断，如何回忆自己的经历，涉及到agent上下文裁剪，需要有对应的tool调用。全部塞到创作工作流里不行，怎么做最能发挥上限，我需要看到框架层的对应设计，设计完成后，可以安排一些小的词句练习，时事点评等。」
以及作者看完框架设计稿后的裁定：「可以，开干」。
设计稿：`output/persona/2026-12-16-writer-persona-architecture.md`（仓外，不入库；§0–§10）；人格草案：`output/persona/2026-12-16-writer-persona-xiaoman-draft.md`（作者认可）。

## 一句话

给主编 Agent 一个**真实存在的作家人格**（小满／周婷，读者面向 Z 世代），并把它做成**独立内核件**而不是第 43 个技能：身份常驻、记忆按需（工具端上她会用到的、不替她思考、不给结论、不设闸）；人格在「谋意 → 谋篇取舍 → 判断 → 落笔自审」四个决策点在场——新内核件 `src/modules/persona/`（`persona.runtime@1`，端点 `[]`）＋数据包 `personas/xiaoman/`；主编多 4 把工具（`read_persona`／`recall_persona`／`read_memory`／`persona_stance`）、写手多 2 把（`recall_persona`／`read_memory`）＋工作方式第 8 条；S4.8 在 `plan` 之前新增「先谋意」`intent{why, thesis, cuts}`（只在第 1 发写出、合并取首发、缺省不报错）；上下文裁剪做到 L2（工具结果 1,600 字截断＋最近 6 条以外的旧 tool 消息折叠）；透明交付包 v3 新增「作家人格与谋意」节；再按作者追加口径（见 §⑥）把**工具调用习惯与写作习惯**一并交给人格正向驱动——`habits` 常驻习惯卡＋`habitTools`、`kind:'手艺'` 记忆 4 条、工具描述改她的说法且去掉步骤与阈值、透明包「她怎么想的」。

## ① 背景与三条原则（作者口径）

| # | 问题 | 落点 |
|---|---|---|
| 1 | 创作是个人观点的外化：先明确「我真正想说什么」，才知道哪些重要、哪些值得深写、哪些可以一笔带过 | S4.8 先谋意 `intent{why, thesis, cuts}`，排在 `plan` 之前；`cuts` 先于 `plan.share` |
| 2 | 人格「全部塞进创作工作流」会把上下文撑爆，也不符合人的回忆方式——人只记得几件具体的事 | L0 常驻核心卡／声音卡（预算 ≤1,500／≤700）＋L1 工具召回（≤3×80 摘要）＋L2 结果截断与折叠 |
| 3 | 人格在框架里必须是独立模块，有自己的能力句柄、数据格式与工具面 | `src/modules/persona/`（`class: kernel`、`persona.runtime@1`）＋`personas/<id>/`（`openstory-persona@1`） |
| 4 | 只观察不设文学硬闸（OS-314/316 口径延续） | `intent`／`cuts` 只是主编单字段，无阈值、无告警、不进审计；缺 `persona` 包整条流水线照旧 |

> 边界合规（设计稿 §8 自检）：① 内核实现只在 `src/protocol/capabilityImplementations.mjs` 静态登记（R-a）；② 宿主经 `resolveCapability(root,'persona.runtime',{min:1})` 取句柄；③ 不新增 `src/services/`；④ 不改 `src/kernel/`；⑤ 端点 167 不变、技能 41 不变；⑥ 缺包 warn 一次、不注入、不抛。

## ② 修补落点

| 文件 | 改动 |
|---|---|
| `personas/xiaoman/persona.json`（新，114 行，`openstory-persona@1`） | 骨架：`id`／`name`（小满）／`realName`（周婷）／`oneLine`／`self`／`thesis`、六条立场 `stance`（s1–s6，各带 `when` 何时用与 `from` 来自哪几条记忆）、`never` 三条（带「——」后缀，输出截首句）、`limits` 三条、`infoHabit` 信息六步法、`taste` 23 部阅读锚、**`habits` 10 条（五组：开工 2／想起事情的方式 2／什么时候问自己立场 2／改稿 2／不想被打扰的 2；每条 `{id,group,text(≤60),from[]}` 指回真实记忆）＋`habitTools{recallDefault:2, recallMiss}`**、`voice: "voice.md"`、`state{recent, updatedAt}` |
| `personas/xiaoman/voice.md`（新，15 行／407 字；首版 14 行／347 字） | 声音卡：句子短形容词少／比喻一段最多一个、不用「仿佛、宛如……」／最烦：眼里的泪光、嘴角勾起一抹弧度、心里五味杂陈、金句、排比抒情、「我们都明白」／**一句只强调一件事（作者读稿反馈后补，见 ⑤）**／温柔藏在动作里／幽默是冷的自嘲的／第一人称「我」是克制的／语感靠山（李娟、余华、双雪涛、汪曾祺）＋三件「身体记住的事」（菜市场收摊扫帚声、医院走廊凉椅与削苹果皮、深夜关东煮白气） |
| `personas/xiaoman/memories.json`（新，34 条） | 顶层 `{spec, items}`；原生家庭 6／校园 5／职场 6／女性 6／社会 4／感官 3（`m_sense_1..3`）／**手艺 4（`m_craft_1` 红笔圈掉后半句／`m_craft_2` 备忘录里只有名词／`m_craft_3` 念出声卡住就删／`m_craft_4` 打印了四十页一个字没写）**；字段 `id/kind/when/title/digest(≤60)/detail(≤400)/tags(≤8)/tone/use` |
| `src/modules/persona/module.manifest.json`（新，15 行） | `openstory-module@2`、`id:"persona"`、`class:"kernel"`、`capabilities:[{id:"persona.runtime",version:1}]`、`endpoints:[]` |
| `src/modules/persona/index.mjs`（新，567 行，零依赖、确定性、纯读） | `loadPersonaPack`（`options.dir`／`OPENSTORY_PERSONAS_DIR`／默认相对 `import.meta.url` 的 `personas/`）、`core`／`voice`／**`habits`（常驻习惯卡，不带记忆 id）**／`recall`／`memory`／`stance`／`section`／`list`、`personaCapability`、`activate(context)`；`PERSONA_LIMITS`（core 1,500／voice 700／habits 700／habit 60／recall 3×80／memory 450／stance 600／section 1,500）；超限截断＋「（已截断）」＋warnOnce；九码错误信封 `PERSONA_*`（非法 id／缺包／包非法／缺声音卡／空 query／未知 kind／缺记忆／未知分节／根目录缺）。`recall` 打分＝`tags 命中×3 ＋ title 二元组×2 ＋ digest×1 ＋ use×1 ＋ detail×0.5`，`kind` 硬过滤，`limit` 缺省读 `habitTools.recallDefault`（物理上限仍在模块内 1–3），同分按 id 升序，无命中带 `habitTools.recallMiss` 措辞；返回永不带 `detail`；`habits()` 常驻卡与 `section('habits')` 展开带「来自：id（标题）」。
| `src/protocol/capabilityImplementations.mjs` | 加 `import { personaCapability } from '../modules/persona/index.mjs'`、`MODULE_IMPLEMENTATIONS.persona`、`KERNEL_CAPABILITIES.personaRuntime`；内核清单注释改「十个内核模块」 |
| `src/host/workflowRunner.mjs` | ① `loadPersona()`：`resolveCapability(root,'persona.runtime',{min:1})` 取句柄 `core(id)`／`voice(id)`／**`habits(id)`**，缺能力／缺包只 pushEvent warn 一次「作家人格不可用（persona.runtime 未登记）」「作家人格包取不到（id）」，不抛；② 主编 system 注入 `【作家·核心卡】`＋`【作家·习惯卡】`，写手 system 注入 `【作家·声音卡】`＋`【作家·习惯卡】`；③ `personaToolsFor(role)`：主编 4 把（`read_persona`／`recall_persona`／`read_memory`／`persona_stance`），写手 2 把（`recall_persona`／`read_memory`）；**工具描述改她的说法，不再写死「缺省 2」「1–3」「先 recall 再 read」步骤；缺省条数交模块读 `habitTools`**；返回剥掉 `score`／`detail`／`ok`／`chars`；每次调用记 trace（`tool/query/kind/ids/question/lens/id/section`）供透明包；④ 写手 `toolManifest` 与工作方式第 8 条只留事实边界：「人格记忆只供质感与眼光——不要把她记忆里的人物、地点、事件写进这个故事；故事事实以拍表与故事源为准」；⑤ S4.8 分 4 发合并新增 `intent`：只取第 1 发（`why/thesis` trim、`cuts` 滤空串），后 3 发忽略、缺省不报错，并入 `rhythmOut`；`rangeNote` 增「intent 只在第 1 发整段写出……后三发沿用不改」；⑥ `editorConsistencyPass`（`S4.8.check`）compact 带 `intent` 与 `plan`，文案「不得改 intent 与 plan：fixes 只允许 treatment/feel/purpose/note/context 五个字段……若发现 beats 偏离了 intent 的 cuts……改那几拍的 note/context 把它收回来」；⑦ 透明包传 `personaSummary{id,name,realName,available,voiceCard,intent,calls}`；`record.transparency` version 3 附 `persona`；`agents.editor.persona = {id,name,realName}` |
| `src/host/workflowAgents.mjs` | ① L2 上下文裁剪：`runAgentSession` 新增 `toolResultLimit=1600`、`foldOldTools=true`；`truncateToolResult(value, limit)` 返回 `{text, truncated}`，尾注「…（工具结果过长已截断：原长 N 字）」；`foldOldToolResults(history, {keep:6, argsById})` 把最近 6 条以外的 tool 消息折叠成 `（前面翻过的，只记得这些）name(args) → 摘要…（原 N 字）`（幂等、保留 role/tool_call_id/name、user 不折）；tool_result trace 标 `truncated:true`；② `buildTransparencyMarkdown` 新增「### 作家人格与谋意（先谋意，再谋篇）」节，排在「### 全篇定调」之前：作家行＋卡状态（含习惯卡已进主编与写手）、「她的习惯（常驻习惯卡）」逐行、「why」逐行引用、`thesis`、`cuts`、本次召回「**她怎么想的**：`想起("…") → ids` ／ `翻(id)` ／ `问自己("…") → lens` ／ `展开(section)`」，写手调用带「写手·」前缀，未调用写「（这次没有翻记忆，按核心卡、声音卡与习惯卡判断）」 |
| `src/modules/craft/defaultWorkflow.mjs` | S4.8 prompt 增「先谋意，再谋篇，再落拍（OS-317／OS-316）」＋`intent` 三字段说明（`why` 第一人称 150–300 字、`thesis` 一句、`cuts` 三条，先于 `plan` 的 `share`）＋「只在第 1 发整段写出（why 一次写完整），后三发沿用不改」＋冲突裁决次序「① intent 的真诚（我真正想说的）→ ② plan 的节奏 → ③ 平台手法」＋收束检查两问（只问不卡）：「这一拍删了，我还是我吗？」「我的 cuts 兑现了吗」；JSON schema 在 `voice` 后 `plan` 前加 `intent`；S5 prompt 加「口吻以系统里的作家声音卡为准，工具怎么用按她的习惯卡来（想细节或口吻前，可以想起她见过的事，翻到两三条就够）；她的记忆只供质感与眼光——不要把她记忆里的人物、地点、事件写进这个故事，故事事实以拍表与故事源为准」。技能清单不变（41） |
| `tools/acceptance/acceptance.mjs` | S0.1 根目录白名单 `ROOT_DIRS` 加 `personas`（目录 18→19 项，越界 0） |
| `docs/FEATURES.md` | 二、底座内核件 9→10，加 `persona.runtime`／`persona` 一行（S0.3 特性目录覆盖 24/24） |
| `docs/plan/workorder-system-20261124.md` | C6 当前清单「模块 23（9 kernel）」→「模块 24（10 kernel／12 workbench／2 宿主组合面，OS-317 起作家人格为第 10 个内核件）」 |
| 文档生成物 | `npm run api:doc`（`docs/API.md`／`docs/api.json`：167 端点／24 模块，测试覆盖 154/167）；`npm run arch:stats`（ARCHITECTURE.md 生成段 54 行：24 份 manifest＝10 kernel＋12 workbench＋2 host-composition，persona 行入列）；`npm run arch:map`（`docs/ARCH-MAP.md`／`arch-map.html`／`arch-map.json`：24 个模块）；`node tools/number-anchors.mjs --write-docs`（`docs/number-anchors.json`：测试 1664／测试文件 198／模块 24（12+10+2）／端点 167／门禁 35／app.js 9,240；ACCEPTANCE／PUBLISHING／README／AGENTS 同步测试数） |

## ③ 测试与门禁

| 项 | 结果 |
|---|---|
| 新建 `test/personaRuntime.test.mjs`（12 例） | ✓ 12/12：装载与字段约束（34 条、含 `手艺:4`）、分 kind 计数；`habits` 形状（10 条、id 唯一、五组、text ≤60、from 指真实记忆）与 `habitTools`（`recallDefault===2`、`recallMiss`）；core ≤1,500 且不泄漏记忆细节（不含「助学金」「漫长的季节」「m_family」）；voice ≤700；**habits 卡 ≤700 字且不带记忆 id；`section('habits')` 展开带「来自：m_craft_1（红笔圈掉后半句）」**；recall 确定性／limit 夹紧／kind 过滤（含 `kind:'手艺'` 硬过滤与「改稿 删句 堆砌」首条为手艺记忆）／空 query 与未知 kind 报错／无命中带 `habitTools.recallMiss` 原话／命中不带 detail；**临时包覆写 `habitTools` 驱动 recall 缺省条数与空命中话术、习惯卡超限截断告警**；memory 缺 id 报错；stance 形状（「彩礼」→ lens 含 s4、ask 5 问、avoid 3 条、无答案字段、chars ≤600、空命中仍给 ask）；section 六节（stance/voice/habits/taste/state/limits）＋core 被拒；缺包／非法 id／路径穿越 `../secret`；超限截断（临时目录建 `long` 包：thesis 2000 字、voice 1200 字、detail 900 字 → 截断＋「（已截断）」＋warn）；能力句柄冻结＋`activate`（七方法含 `habits`） |
| `test/workflowRunner.test.mjs`（48/48，新增 4 例 OS-317） | ✓ 常驻／先谋意／透明包：4 发 S4.8 都带 `【作家·核心卡】`，4 发都带先谋意指令，4 发都不含记忆条目 id；`intent` 只取第 1 发（后 3 发另写的被忽略）；S5 带 `【作家·声音卡】` 与第 8 条；`record.transparency.version===3`；透明包含谋意节且在「全篇定调」之前、未调用时「（本次未调用人格工具…）」。人格工具链路（桩 `agentComplete` 记录 system／tools／prompt）：主编 4 工具在列、写手 2 工具在列且无 `persona_stance`／`read_persona`；`recall_persona("彩礼 订婚 饭桌") → m_family_4`（无 detail／score）、`persona_stance("彩礼谈不拢，女方该不该让步？") → s4`、`read_persona(taste)`、`read_memory(m_female_4)`、写手 `recall_persona("深夜 便利店 灯") → m_sense_3`／`read_memory(m_sense_3)`；`S4.8.check` 的 prompt 含「不得改 intent 与 plan」与 intent 全文、`consistency.checked===true`；透明包 6 条召回记录（主编在前、写手带前缀）；`agents.editor.persona={id:'xiaoman',name:'小满',realName:'周婷'}`。缺包降级：`persona:'nobody'` → done、仅 1 条 warn「作家人格包取不到（nobody）」、无核心卡／声音卡／第 8 条、谋意节不出现。L2 裁剪：`truncateToolResult` 2,000 字 → 1,600 字＋尾注；`foldOldToolResults` 8 组只折前 2 条、保留 `role/tool_call_id/name`、再调返回 0、user 不动；`runAgentSession` 7 轮 echo（`toolResultLimit:100`）第 8 轮 7 条 tool 均截断、trace 均 `truncated:true`、返回后 history 仅第 0 条折叠、第 6 条原文 |
| `test/workflowSpec.test.mjs`（新增 1 例 OS-317） | ✓ S4.8 prompt 含「先谋意，再谋篇，再落拍」「谋意 `intent`」「cuts 先于 plan 的 share」「只在第 1 发写出（why 一次写完整），后三发沿用不改」「① intent 的真诚（我真正想说的）→ ② plan 的节奏 → ③ 平台手法」「收束检查（交卷前自己问一遍，只问不卡）」「每一拍删了，我还是我吗」「我的 cuts 兑现了吗」「"intent":{"why"」；S4.8 技能清单仍为原 6 项；S5 prompt 含声音卡口径与「不要把她记忆里的人物、地点、事件写进这个故事」 |
| 模块计数同步 | `test/governanceViews.test.mjs`（27/27：24 件、三组 10/12/2、72 条、fact 13 边／9 邻节点／压暗 14 节点）、`test/pluginGovernanceProjection.test.mjs`（8/8：24 件 loaded）、`test/numberAnchors.test.mjs`（modules `{total:24, workbench:12, kernel:10, hostComposition:2}`）、`test/plugins.test.mjs`（kernel 源组 10 项含 `persona`）、`test/shelfManifest2.test.mjs`（23→24）、`test/finalAudit.test.mjs`、`test/hostApi.test.mjs`、`test/capabilityGraph.test.mjs`、`test/moduleActivation.test.mjs`、`test/moduleCoverage.test.mjs`、`test/moduleManifest2.test.mjs` |
| `npm test` 全量 | ✓ **1664 例 / 1661 过 / 0 挂 / 3 跳过**（原 1647，新增 17 例）。注：本机 Edge 159 无头启动主进程秒退（`浏览器启动失败：exit=0`），跑全量时以 `CHROMIUM_PATH` 指向独立 Chromium headless shell（ms-playwright `chrome-headless-shell`）；属本机浏览器环境问题，非本单改动 |
| 数字锚回写 | ✓ `node tools/number-anchors.mjs --write-docs` → `--check`：1664 例／门禁 35／端点 167／宿主域 0／app.js 9,240≤10,500（本机需带 `CHROMIUM_PATH`，否则浏览器用例 1 挂会导致锚记 `ok:false`） |
| 文档一致性 | ✓ `npm run api:doc:check`（167 端点／24 模块）· `npm run arch:check`（54 行生成段）· `npm run arch:map:check`（24 模块）· `npm run branch:check`（develop 施工面 5/5、面向用户文档 5/5、24/24） |
| `node tools/acceptance/acceptance.mjs` | ✓ **验收门禁：35 过 / 0 挂 / 0 警**（S0.1 根目录白名单含 `personas`；S0.3 特性覆盖 24/24） |

## ④ 遗留 / 未做（如实登记）

- **L3 未做**：设计稿的第三层预算（`history > 60,000` 字符时把旧段产出折叠）本轮未实现，只做了 L2（工具结果 1,600 字截断＋最近 6 条以外的旧 tool 消息折叠；`S4.8`／`check` 永不折）。
- **未真跑**：本轮只落代码＋离线守门。人格工具真实调用质量、先谋意 `intent` 的真稿稳定性、缺包降级在真跑中的表现，待后续真跑对照读稿验证。
- **§9 演练（下一步，用真工具跑）**：A 词句练习 3 题（≤80 字，先 `recall_persona` 读 detail → 声音卡落句 → 删的检验）、B 时事点评 2 题（真实热点由助手检索并写清出处、不编造；120–150 字走信息六步法、不站队、句末无金句）、可选 C 单场景 200 字；每题四问（哪一句是她才会写的／哪一句换谁都能写／删掉哪一句反而更像她／有没有说教、总结、站队、煽情）；记录放 `output/persona/practice/`（仓外，不入库）。
- 未设任何阈值/告警（作者口径）；`intent`／`cuts` 是主编自报的意图与取舍，不进审计。

## ⑤ 作者读稿反馈（2026-12-16，§9 练习 A2 定稿）

- 作者原话：「妈妈发来一条六十秒的语音，红点没点开。我把手机扣在桌上，洗碗水开得很大。回来的时候，屏幕还亮着，它又响了一声。------我不喜欢这里加一句recall，它又响了一声。从人因角度上来讲，一个句子只强调一个事情，要么就是讲屏幕亮着，要么就是过来的时候刚好响了一声，这样叠加就会显得怪，像是在堆砌。这种习惯可以记下。」
- 处置：① 声音卡 `personas/xiaoman/voice.md` 在「最烦」之后新增第 4 条 bullet：「一句只强调一件事：屏幕亮着就写屏幕亮着，响了一声就写响了一声，不叠在一句里——人一次只接得住一个重点，叠了像堆砌。」（347→407 字，15 行，≤700 上限）；该卡常驻写手 system 并随透明包 `voiceCard:true`。② 仓外练习稿 `output/persona/practice/2026-12-16-practice.md` A2 定稿删「，它又响了一声」，改为 42 汉字（48 字含标点），四问第 3、4 条同步改写。
- 验证：`node --test test/personaRuntime.test.mjs test/workflowSpec.test.mjs` 30/30、`test/workflowRunner.test.mjs` 48/48、全量仍 1662／1659 过／0 挂／3 跳过。

## ⑥ 作者追加口径（2026-12-16，人格驱动工具习惯，并入本单）

- 作者原话：「我们目前规划的 agent 人格是否也可以体现在，工具的调用习惯上，包括文风，写作习惯的记忆关联。换言之，不再用框死的阈值和 workflow 去约束工具生效，而是让人格去适应工具的使用习惯，以及文字的习惯，进一步确保整个流程完全由艺术家人格正向推动，而不是规则负向约束。」→ 裁定「可以，一并做完吧」。
- 原则：**阈值、步骤、上限不再挂在工具说明与工作方式里对人格说话**；它们退成模块内部的物理护栏（上下文上限、截断、折叠、`from` 必须指真实记忆），不进她的意识。她看见的只有「她的习惯卡」与「她自己的说法」。

四层落点：

| 层 | 文件 | 改动 |
|---|---|---|
| ① 数据层 | `personas/xiaoman/persona.json` | 新增 `habits` 10 条（五组：开工 2／想起事情的方式 2／什么时候问自己立场 2／改稿 2／不想被打扰的 2；各 `{id,group,text≤60,from[]}`，`from` 指回真实记忆，如「一句只强调一件事」来自 `m_craft_1`／`m_craft_3`）；新增 `habitTools{recallDefault:2, recallMiss:"没想起来。先不找了，写我眼前看见的。"}` |
| ① 数据层 | `personas/xiaoman/memories.json` | 30→34 条，新增 `kind:'手艺'` 4 条：`m_craft_1` 红笔圈掉后半句／`m_craft_2` 备忘录里只有名词／`m_craft_3` 念出声卡住就删／`m_craft_4` 打印了四十页一个字没写 |
| ② 能力层 | `src/modules/persona/index.mjs` | `KINDS` 加「手艺」、`SECTIONS` 加 `habits`、`PERSONA_LIMITS` 增 `habits:700`／`habit:60`；新导出 `habits(id)`（常驻习惯卡，只出「组名\n- text」，**不带记忆 id**；超 700 字截断＋warnOnce）；`section('habits')` 展开带「（来自：m_craft_1（红笔圈掉后半句）、…）」；`recall` 缺省条数改读 `habitTools.recallDefault`、空命中 `hint` 改读 `habitTools.recallMiss`（模块内 1–3 仍是物理上限）；能力句柄增 `habits`（现 7 方法）；`loadPersonaPack.counts` 增 `habits` |
| ③ 工具层 | `src/host/workflowRunner.mjs` | `persona.habits` 经 `handle.habits(id)` 取；主编 system 在核心卡后注入 `【作家·习惯卡】`，写手 system 在声音卡后注入 `【作家·习惯卡】`；`personaToolsFor` 去掉写死的 `maxLimit` 与「缺省 2」，不再替模块传 limit（除非调用方给了）；工具描述改成她的说法：`recall_persona`「想起小满见过的事……她想起一件事只写两三个看得见的词……翻到两三条就够，想细看哪条可以 read_memory(id)」，参数 `query`「两三个看得见的名词，空格分开」、`kind` 含「手艺」、`limit`「翻几条；不写就按她平时的习惯来（两三条）」；`read_memory`「只借质感与眼光」；`persona_stance`「她只在写到一个人要做选择、两边又都说得通时，才拿这件事问自己……」；写手工作方式第 8 条只留事实边界（删去「可先 recall_persona…再用 read_memory」步骤）；`personaSummary` 与 `transparency.persona` 增 `habitCard`／`habits` |
| ③ 工具层 | `src/host/workflowAgents.mjs` | `foldOldToolResults` 折叠行改她的口吻：`（前面翻过的，只记得这些）name(args) → 摘要…（原 N 字）`，幂等判断改用 `FOLD_PREFIX` 前缀；透明包「作家人格与谋意」节：作家行卡状态加「习惯卡已进主编与写手」、新增「**她的习惯（常驻习惯卡）**」逐行引用、召回行改「**她怎么想的**：`想起("q") → ids` ｜ `翻(id)` ｜ `问自己("q") → lens` ｜ `展开(section)`」，写手带「写手·」前缀，未调用时「（这次没有翻记忆，按核心卡、声音卡与习惯卡判断）」 |
| ④ 工作流层 | `src/modules/craft/defaultWorkflow.mjs` | S5 prompt 增「工具怎么用按她的习惯卡来（想细节或口吻前，可以想起她见过的事，翻到两三条就够）」；S4.8 文字未动 |
| 文档 | `docs/FEATURES.md` 等 | `persona.runtime` 行补「习惯卡／工具习惯（缺省条数、没想起时的话）一起由人格包驱动」；`ARCHITECTURE.md` 生成段随行数重算（`npm run arch:stats`）；数字锚回写 1664 例 |

- 测试：`test/personaRuntime.test.mjs` 12/12（新增习惯形状、`habits()` 不带记忆 id、`section(habits)` 带来源、`habitTools` 驱动 recall 缺省与空命中话术、习惯超限截断告警）；`test/workflowRunner.test.mjs` 48/48＋`test/workflowSpec.test.mjs`（首例主编／写手 system 含 `【作家·习惯卡】` 且不带 `m_craft_`、写手第 8 条新文案且无「可先 recall_persona」、透明包习惯引用与「她怎么想的」、工具描述无 `1–3|缺省 2|先 recall_persona`、`read_persona` enum 含 habits、折叠前缀改口吻、缺包降级 `habitCard===false`）；全量 **1664 例 / 1661 过 / 0 挂 / 3 跳过**；`number-anchors --check`、`branch:check`、`acceptance`（35 过 / 0 挂 / 0 警）全绿。
- 未做：仍不设任何数值阈值／告警；真跑中人格是否真的按习惯卡调工具（而非查表），待真稿对照读稿验证（§④ 同）。

## ⑦ 三遗留处置（2026-12-21，作者「可以，小修小补完成后，把状态标记更新一下」）

| 遗留 | 裁定 | 落点 / 验证 |
|---|---|---|
| ① `stance.when` 词表是否扩 | **已扩**（数据层，不动代码） | `personas/xiaoman/persona.json` 六条立场各补 2–6 个日常问法词：s1 `下架`／`站队`；s2 `打工人`／`店员`／`加班`／`工资`／`委屈`／`投诉`；s3 `家长`／`老家`／`爸妈`；s4 `女生`／`离婚`／`催生`；s5 `热搜`／`消费`／`消费者`／`网友`／`评论区`／`风波`／`喊话`；s6 `内卷`／`裁员`／`房价`／`学历`／`阶层`。`该不该` 试加后在「彩礼谈崩了，女方该不该让步？」抢走 s4 的前二席位，已撤（通用疑问词不进词表）。`test/personaRuntime.test.mjs` 新增 1 例：原样问「茶百道苹果糖该不该下架？」命中 s1；「公司裁员，打工人加班到凌晨该不该忍？」命中 s2/s6；「热搜上的消费风波…」命中 s5；「今天中午吃什么」仍为空 |
| ② L3（`editor.history > 60,000` 字旧段折叠） | **挂账，暂不补** | 等到出现 10 节以上长稿真跑超阈值再做；折叠会丢主编先前批注，折太早伤连续性。当前 L2 能力仍在、默认关闭 |
| ③ B1 短评末段力度（《茶百道苹果糖》结尾「…哪天它把操作规范和补偿贴出来，我再改口」） | **保留** | 不写进声音卡/习惯卡；留「不站极端、不替人结案、留改口」的写法原样，正文不改 |
