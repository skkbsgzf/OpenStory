# OS-308 · 主编/写手真 Agent 分工：持久主编会话＋带工具链的写手 subagent＋透明交付

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 c589fc6＋c5ca4ef；真 Agent 架构：持久主编会话＋写手 subagent＋透明交付）
来源：作者 2026-12-15 蓝图两次裁定——

> ①「所有的文艺审美质量、艺术家气质都要体现在主编 Agent 里，thinking effort high，各种编排文艺的 skill 也加在这里。写手 Agent 只是拿数据干活的外包，目标精准表达主编要的效果，出了问题从主编维度找问题。」
>
> ②「主编 Agent 理论上就是整个 workflow 里 carry 全程的那个 agent，它本身的上下文里就包含了自己之前产出的一些定调信息，不会再有一个 Agent 去管主编 Agent。写手 agent 之所以是 Agent、不是 LLM 直连，就是因为他作为 subagent 拥有自主获取上下文、调用工具的能力。他的人设是精通文字、擅长讲故事的大师，传给他的需求很简单，但他自己需要具备工具链去取上下文、检查并优化自己的水平，不能沦为需求翻译器。」
>
> ③ 透明化要求：「呈现成文时要让我知道主编是怎么想的、为什么这样设计；写手实际收到的指令是什么、每次落笔写多长段落、能调用哪些工具获取上下文和提升文笔；随产物一起递交。」

## 架构（返工版）

| 蓝图要点 | 落地 |
|---|---|
| 主编 Agent 是全程 carry 者 | 定义含 `role:'editor'` 时，**所有非 writer 的模型段**（S0–S4.8、S6）都在**同一个持久会话** `editor.history` 里连续跑：系统上下文只建一次（作者输入＋文学需求＋主编技能全文＋文风参考），每个阶段只追加一段任务，主编此前的产出就是会话里的 assistant 历史；不再每段重灌【前序全部产物】。续跑时把已通过段的产物作为主编旧产出放回会话。`S4.8` 是主编自己的审美决策步（`thinkingEffort:'high'`，分 4 发仍在同一会话中续写）。 |
| 主编有工具但不是被另一 agent 管 | 主编工具：`read_story_state`（按需核对当前产物）、`read_skill`。运行时只做会话/工具/预算/持久化/恢复，不承担内容决策。 |
| 写手 Agent 是 subagent、不是直连翻译器 | `role:'writer'` 段每节派生一个**独立写手 subagent 会话**：系统人设＝精通文字、擅长讲故事的大师（`story-master-writer` 技能）；收到**简短委派**（「第 k/N 节、覆盖拍 a–b、约 X 字、用工具取素材、自检改稿、只交正文」），不拼死写手单、不灌文学需求/文风数字/契约提示词。 |
| 写手自主取上下文 | 写手工具：`read_editor_order`（主编单）、`read_beats`（拍表）、`read_story_facts`（S3 人物 selfLie/hisLogic、S3.5 视角/称呼映射/信息差/tricks/planSteps、S4 拍表、作者文学需求，以及已落盘的 `故事源/<bookId>.json` fact 条目）、`read_style_reference`（文风包）、`read_previous_sections`（前文）、`read_craft_notes`（技法/去 AI 味/读者需求技能摘录）。 |
| 写手自我提升工具链 | `check_draft`（跑写后复核 `checkRender` 读数＋文风/段落统计）、`measure_text`；系统纪律要求落笔前先取上下文、写完 `check_draft` 自检并改稿；运行时在真模型下对「未调工具」「未自检」各推一次 nudge，透明包记录自检次数与是否改稿。 |
| 构件改动 | `src/host/workflowAgents.mjs`（持久会话与 tool_calls 循环、段落统计、透明交付 md）；`src/host/providerTasks.mjs`（`runTextOnce` 支持 `messages` 与 `tools/tool_calls`）；`src/host/workflowRunner.mjs`（主编持久会话、写手 subagent、工具实现、透明包写出）；`src/api/handlers/workflow.mjs`（`agentComplete`、`readStorySource`、`writeTransparency`）；`skills/story-master-writer`（新写手人设，替换 `outsourced-writer`）；`skills/editor-in-chief`（持久主编口径）；`src/modules/craft/defaultWorkflow.mjs`（S5 改「成稿（写手 Agent 按主编单写作）」＋`story-master-writer`）；`public/views/workflowViews.mjs` 标签。 |
| 透明交付 | 每次 role 定义跑完生成 `record.transparency` 并把 **`正文/<章节名>.透明交付.md`** 与正文一起写出：① 成品正文；② 主编怎么想（持久会话轮次、技能/文风、每段轨迹＋逐拍 arc/voice/四字段）；③ 写手实际收到的完整人设与每节委派原文、允许的工具清单、工具调用日志；④ 每节落笔字数/段数/各段字数/段均；⑤ 流程遵循度审计。 |
| 计分 | `craftScore('S5')` reference 分支不再把「素材用到 N%」写入 `score.notes`；`record.process.agents.blueprint` 记录真 agent 判据：`editorPersistentSession/editorStageCalls/editorTurns/editorToolCalls/writerSubagentSections/writerContextToolCalls/writerSelfChecks/writerSectionsRevisedAfterCheck`。 |

## 验收记录

### ① 门禁

| 项 | 结果 |
|---|---|
| `npm test` | **1599 例 / 1596 过 / 0 挂 / 3 skipped**（新增持久主编跨段上下文、写手工具链/自检改稿/透明包、可读性 lint 用例；旧 OS-308 写手单断言改写为新委派口径） |
| `node tools/acceptance/acceptance.mjs` | 35 过 / 0 挂 / 0 警 |
| `node tools/number-anchors.mjs --check` | ✓（1599 例／门禁 35／端点 167／app.js 9240 行） |
| 技能数 | 38 内置（`outsourced-writer` → `story-master-writer`，数量不变）＋套件捆绑 2 |

### ② 蓝图真跑（`tmp/os308-blueprint/run.mjs`，隔离 daemon＋真实 provider deepseek-v4.1-flash）

生产定义 S4.8（editor/high/4 文艺技能/split 4）＋S5（writer/story-master-writer/order:S4.8.rhythm，节数 18→2 对齐 6 拍）；种子 S3/S3.5/S4；《家宴对账》6 拍、`style-wangbuliao-baiyue`、真 provider。运行 12 分 7 秒，`status=done`，passed 2/2，score 84.6（form 36 / craft 90）。

| 检查点 | 实测 |
|---|---|
| 主编持久会话 | `editorStageCalls=4`（S4.8 分 4 发）同属一个 `editor.history`；会话从种子 S3/S3.5/S4 旧产出起步，`editorTurns=4`，无被另一 agent 灌 JSON 的阶段提示 |
| 写手 subagent | 2 节各一个独立会话；共 `22` 轮模型调用、`26` 次工具调用；每节都调用了 `read_editor_order`、`read_beats`、`read_story_facts`、`read_style_reference`、`read_previous_sections`、`read_craft_notes`、`measure_text`、`check_draft` |
| 写手自检改稿 | 每节自检 5/4 次；`writerSectionsRevisedAfterCheck=2`（两节终稿都与被检草稿不同）；`writerContextToolCalls=12`、`writerSelfChecks=9` |
| 流程审计 | `ok:true`、`findings:[]`、`director.complete:true`、四字段覆盖 100%、`planLanded:1`、`anchor`/覆盖率 check.ok |
| 透明交付 | `正文/001-未命名.透明交付.md`（42KB）随正文写出；含完整正文、主编 arc/voice＋逐拍四字段、主编分段轨迹、写手人设与每节委派原文、工具调用明细、每节段落长度（第 1 节 661 字/26 段/段均 25.4，段长 6–46；第 2 节 788 字/28 段/段均 28.1，段长 4–72） |
| 产物 | `result.json`、`lib/正文/001-未命名.md`（1563 字）、`lib/正文/001-未命名.透明交付.md` |

### ③ 偏离报备

1. 写手当前**每节一个独立 subagent 会话**（用 `read_previous_sections` 取前文），避免把前 17 节全文与工具轨迹反复灌进上下文；主编才是跨全流程的单会话。
2. 主编工具目前提供 `read_story_state/read_skill`；本轮主编凭自身持久上下文已够用，`editorToolCalls=0` 属正常（工具是可选的核对手段，不是每段必须调用）。
3. 透明交付只在定义含主编/写手角色时生成；`writers.writeTransparency` 不可用时仍写 `record.transparency` 摘要。
4. `check_draft` 的 `checkRender` 依赖当前 S5 契约；无契约时仍给段落/度量统计供写手自检。

### ④ 返修（2026-12-15 傍晚）：可读性 lint —— 「开篇先代词、不交代人物」的回归

**现象（上一轮真跑 12:09 版）**：正文开篇第一句「塑料袋还挂在他手指上」——`他` 在第 51 字就出现，`表弟` 直到第 484 字才第一次出现；全文 54 段里 26 段 ≤ 10 字（段均 22.9），一句一段把节奏切碎。

**根因（不是写手不听话）**：
1. 返工把 `renderWriterSection` 的机械防呆删掉了。旧版写手单由代码把「人物：表弟／称呼映射：表弟 → 表弟／他／主视角：她」和拍表事实直接贴进写手提示词；新版写手只拿到三行委派＋主编单，人物与指代信息只在工具返回的 JSON 里，而主编 note 本身第一拍就用了「他」。
2. `check_draft` 当时只返回 contract 读数与段落统计，**「读者能不能读懂」没有任何工具看得见**——写手自检循环没有反馈信号，改稿无从谈起。
3. 写手技能必过项只有「人称与视角一致（沿用视角与信息差）」，没有「人物首次出场先用称呼交代、再用人称代词」，也没有碎段/引号统一的自查；审计只查主编单完整性/物证兑现，不看指代。

**修法（保留真 Agent 蓝图，只补工具与纪律）**：
- `workflowAgents.readabilityLint(text, {cast, priorText})`：三类写后可测警告——`antecedent`（首现代词先于任何人物称呼）、`fragments`（≤10 字段占比 >35%）、`quotes`（“” 与「」混用）；`priorText` 使上一节已交代过的人物在下一节可直接用代词。
- `check_draft` 返回 `{paragraphs, metrics, check, lint}`，描述里写明 `lint.warnings` 非空必须改稿；透明交付包每节打印「可读性 lint：通过/未通过」。
- `story-master-writer` 必过项新增「人物先交代再代词」「段落是节奏单位」「引号统一」；`editor-in-chief` 写明 note 里人物第一次出现要写关系称呼/名字；写手 `maxTurns` 12→16（自检轮次增加后给足余量）。

**返修后真跑（`run-20261215104741`，deepseek-v4.1-flash，8 分 3 秒）**：`status=done`、passed 2/2、score 72.9（form 72 / craft 73，字数 1440）；审计 `ok:true`、`findings:[]`；写手 2 节共 21 轮、25 次工具调用，自检 7+6 次，两节改稿；`readabilityLint` 两节均通过——`表弟` 在第 92 字交代、`他` 在其后（第 98 字）；32 段、段均 51.6、无 ≤10 字碎段；成品 `lib/正文/001-未命名.透明交付.md`。

**门禁**：`npm test` 1599 例 / 1596 过 / 0 挂 / 3 skipped；验收门禁 35 过 / 0 挂 / 0 警；数字锚、arch-stats、api-doc、arch-map、branch policy 全过。
