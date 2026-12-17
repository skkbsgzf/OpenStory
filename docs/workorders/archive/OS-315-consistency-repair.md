# OS-315 · 事实一致性修补：复读读数、回批见前文与拍表、全篇一致性校对、等量改写

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 9eaa87a；事实一致性修补：复读读数＋回批见前文与拍表＋全校对）
来源：作者 2026-12-16「对于新引入的问题，对应的框架流程的根因定位是什么，怎么修补最合适，另外，文稿还是更新到一个在线链接里，我需要看」

## 一句话

OS-314 真跑两例（家宴对账／复诊）后读稿暴露的新问题——两节各写一遍同一动作、主编单拍与拍自相矛盾（鱼腹空着／住院费是你垫的／今天明天退号）、S3 人物表外的「二姨」、物象打卡式复读、悬念背影悬空、改稿轮只扩写——逐条归因到**生成链路的结构盲区**，而非写手偶发失误：① 分 4 发排拍每发只看得见自己 3 拍，合并后无人校对；② 主编回批只给本节正文＋feel＋rubric，看不见前文与拍表事实；③ `check_draft`／改稿回执没有重复读数，改稿轮也没有「等量改写」约束；④ S4.8 提示没有「全篇一个口径／只用人物表／钩子必回收／rubric 不许逼打卡」这些约束。本轮按根因修补：新增**只观察不判定的重复读数**（`repetitionProbe`）、**主编单全篇一致性校对**（`S4.8.check`）、**回批带拍表事实／前文摘录／重复读数**、**改稿等量改写**与**审计重复 warn findings**，并补 4 例离线测试守门。

## ① 根因定位（新问题 → 框架流程层）

| # | 读稿暴露的问题（来自 OS-314 真跑两例透明包） | 触发环节／证据 | 根因 |
|---|---|---|---|
| 1 | 家宴「妈伸出去夹菜的手停在半路」第 1、2 节各写一遍 | 写手改稿轮 `reviseBrief` 只要求「把情绪落到具体动作」；`check_draft` 只回 lint／texture／rubric | 改稿与自检**没有跨节／节内复读读数**，改稿指令也没写「不新增重复动作／句子」——模型把「改」当成「补」，越改越多 |
| 2 | 拍 5 note「鱼腹上那块最嫩的肉还空在那儿」 vs 第 1 节「夹进我碗里」 | S4.8 `split:4`，拍 5 在第 2 发、拍 2 在第 1 发；`auditProcess` 只查 `anchorLanded(prop)` 是否出现，不查状态是否推翻 | 分 4 发**每发只见自己 3 拍**，合并后没有「拍与拍对账」环节；审计只锚物证出现不锚状态一致 |
| 3 | 第 2 节冒出「二姨」「大舅」——S3 `cast` 只有 表弟／母亲／表弟媳／她 | 拍 5 note 自己写了 cast 外具名人物；S4.8 提示无「只用人物表」约束；`readabilityLint` 只查代词先行词 | 主编单生成时没有**人物表闭包**约束，4 发各自起名，回批也看不见 S3 人物表 |
| 4 | 「鱼眼」4 次、「牛奶」5 次打卡式复现；「按」类手势词密 | rubric「每隔一拍镜头扫过牛奶／鱼眼白」；S4.8 rubric 说明未禁止「逼写手反复打卡同一物象」；`check_draft` 无词频读数 | **rubric 写法逼出机械执行**＋无重复读数，写手与主编都看不见「同一个词在本节出现了几次」 |
| 5 | 复诊「那三万是程砚的母亲垫的」vs「住院费是你垫的。卡还你」 | 拍 3 context「程家替她垫了三万」、拍 5 note「住院费是你垫的」；`reviewBrief` 只有本节正文、feel、rubric | 同 #2：拍间主谓矛盾无校对；**主编回批结构上就看不见拍表事实与前文**，抓不到「第 2 节与前文口径不一致」 |
| 6 | 「今天办完，明天我退号」vs 结尾「号我退掉了」 | 拍 5 note 与拍 6 note 时序相反；回批无前文摘录、无拍表事实 | 同 #5：时序约束缺「全篇一个口径」，回批没有可对照的基准 |
| 7 | 拍 1「门内一侧靠墙坐着一个背影」此后再无交代 | 拍 1 note 抛出悬念人物；S4.8 无钩子回收约束；`reviewBrief` 五类硬伤不含「悬念人物要交代」 | 主编单与回批都**没有把「抛出的钩子要回收」当硬伤**，审计也不查未回收伏笔 |
| 8 | 改稿轮只增不减：草稿→终稿 992→1062／905→1048／1031→1107／1050→1105 字 | `reviseBrief` 没有字数上限或「等量改写」要求 | 改稿指令原话是「把情绪落到具体动作」，**没有禁止新增动作／对白**，扩写是理性响应 |

> 共性根因一句话：**OS-314 的显式步骤只覆盖了「句子怎么写得不像机器」，没有覆盖「多拍＋多节拼起来事实是否自洽」**——生成侧缺跨发／跨节校对，观测侧缺重复读数，回批侧缺拍表与前文。

## ② 修补落点（均只读/只观察，不设文学硬闸）

| 文件 | 改动 |
|---|---|
| `src/protocol/textProbes.mjs` | 新增纯函数 `repetitionProbe(input, priorText)`：`crossSection`（小句与前文 4-gram 覆盖 ≥0.6）、`inSection`（节内小句互相 ≥0.75）、`hotBigrams`（本节 ≥4 次的二字词，剔除 `REPEAT_HOT_STOP` 虚词／高频搭配）；只返回读数（无 `ok/pass`），各列表最多 8 条 |
| `src/host/workflowRunner.mjs` | ① `check_draft` 返回新增 `repeat`，描述写明「`repeat.crossSection` 非空必须改稿」；② `reviseBrief` 改为**等量改写，不是扩写**（只换写法或删，不新增动作／对白，改后汉字数只能与草稿持平或更少）＋列出跨节／节内重复＋「rubric 名词不是打卡词表」＋交稿前复检 `repeat.crossSection` 为空；③ `reviewBrief` 五类硬伤→**六类**（③ 增「与拍表事实／读过的前文同口径」，④ 增「前文抛出的悬念人物要交代」，新增 ⑥ 重复），并新增三块：**本区间拍表事实**（`function/who/prop/lines/flashback/payoff/cost`）、**读过的前文**（`excerptTail(previousText, 3600)`，第 1 节写「（这是第 1 节，无前文）」）、**自动重复读数**；④ `fixBrief` 增「不动事实（金额、谁垫谁欠、凭证、时序、结局）／不新增重复动作句子／批注与拍表事实或上一节已写正文冲突时保留原样」＋复检；⑤ 新增 **`editorConsistencyPass`（`stageId = S4.8.check`）**：分 4 发合并后，在同一主编持久会话里给整份 `{arc,voice,rubric,motifs,beats}`，只查五类矛盾（账目口径／物证与动作状态／时序／人物闭包（附 `castLabels()`）／钩子回收），只输出 `{"fixes":[{"i","field","why","to"}],"summary"}`；只接受 `field ∈ treatment|feel|purpose|note|context`、`to` 非空且与现值不同、同拍同字段去重；结果写回 `rhythm.beats` 并把 `{checked,applied,summary|error}` 存 `rhythmOut.consistency`；调用失败／抛错 → `checked:false` 保留原主编单、`editor.history` 截回调用前、记 warn 事件；⑥ `stage.split` 的 `rangeNote` 增「沿用上一发已定下的账目主语与物证状态，后拍不许推翻前拍结果」；⑦ 写手节记录、`review`、透明包数据增 `repeat` |
| `src/host/workflowAgents.mjs` | 透明包：全篇定调区输出 `rhythm.consistency`（已校对改 N 处／未完成）；写手每节输出「重复检查（终稿，只观察）：跨节 n 处…；节内 n 处…；高频二字词…」 |
| `src/modules/craft/workflow.mjs` | `auditProcess`：正文按小节标记拆块后逐节对前文调 `repetitionProbe`（一次只比 input 与 priorText），`REPEAT_ACROSS_SECTIONS`／`REPEAT_IN_SECTION` 记 **warn** finding（owner editor、retryTarget S4.8），只提醒不设 fail；`writer.repeat = {crossSection:n, inSection:n, hotBigrams}` 读数；`note` 更新为「…写手单兑现、事实与重复一致性（OS-315）…」 |
| `src/modules/craft/defaultWorkflow.mjs` | S4.8 提示增「全篇一个口径（同一笔账的主语／时序每拍同一说法，后拍不许推翻前拍；note/context 不许出现 S3 人物表外具名人物；抛出的悬念人物必须后拍交代或回收）」＋ rubric 说明增「不许写成『每隔一拍镜头扫过××』这种逼写手反复打卡的指令」；S5 提示把 `check_draft` 自检（`repeat.crossSection` 非空必须改）、改稿回执（重复读数＋去 AI 味自检）、等量改写写进任务书 |

## ③ 测试与门禁

| 项 | 结果 |
|---|---|
| 定向测试（textProbes／craftWorkflow／workflowSpec／workflowDefinitions／workflowRunner） | **105 例 / 105 过 / 0 挂** |
| 新增测试 | `textProbes`：`repetitionProbe` 读数（跨节／节内／高频二字词，断言无 `ok/pass`，干净文本无重复）；`craftWorkflow`：`auditProcess` 跨节复读只记 warn、不把 `ok` 打成 false；`workflowRunner`：① 分 4 发合并后 `S4.8.check` 恰好一次、沿用主编会话、改拍 5 note 为「程母垫的」、untouched 拍 3 不动、记 stage 事件；校对抛错保留原主编单、`checked:false`、记 warn 事件；② 两节回批：第 1 节带「（这是第 1 节，无前文）」与拍 1 拍表事实，第 2 节带第 1 节正文、拍 2 flashback/payoff/amount、跨节重复 2 处原句、六类硬伤与「读过的前文：1、」；透明包 `sections[1].repeat.crossSection.length === 2`；OS-310 回批测试补六类硬伤／拍表事实／前文／重复读数断言与 `fixBrief` 新文案；OS-309 改稿测试补等量改写、重复读数、`check_draft` 返回 `repeat` 断言 |
| `npm test` 全量 | **1646 例 / 1643 过 / 0 挂 / 3 skipped**（OS-314 为 1642 例；新增 4 例） |
| 数字锚回写 | `docs/number-anchors.json` 1646 例／35 门禁／167 端点／`app.js` 9,240 行；ACCEPTANCE／PUBLISHING／README／AGENTS 四处同步；`node tools/number-anchors.mjs --check` ✓；`npm run arch:stats` 回写 `ARCHITECTURE.md` 生成段 |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |

## ④ 遗留 / 未做（如实登记）

- **修补后尚未重跑两例真跑**：本轮只落代码＋离线守门；`repetitionProbe` 阈值（跨节 0.6、节内 0.75、高频 ≥4）与 `S4.8.check` 实际命中率需再跑家宴对账／复诊对照读稿验证（真跑一轮约 20 分钟）。
- `REPEAT_*` 与 `repeat` 均为只观察读数（warn），没有硬闸；是否升级为 fail 或写入回归门，待实测读数后再定。
- 在线合集（旧八例＋OS-314 两例，十例）：`https://www.workbuddy.cn/space/d/kMe61O8lfCPS0cgT188fgs`（Library 私有文档，作者本人可见）。
