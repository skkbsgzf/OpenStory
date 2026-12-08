# OS-283 · 创作工具参数面（agent × tool 两层分工 · P0 止血）

| 项 | 值 |
|---|---|
| 批次 | OS-283（P0 止血；P1 套件声明／P2 传参全链／P3 参数面扩展未开） |
| 依赖 | OS-282（创作链路内容侧补齐之后，才有「同一支笔要写不同东西」的调参需求） |
| 允许改动范围 | `src/modules/agent-runtime/{toolParams,config,chatUpstream,index}.mjs`、`src/modules/deduce/turnProse.mjs`、`src/modules/roleplay/handlers.mjs`、`src/api/handlers/fact.mjs`、`test/{toolParams,agentRuntimeMedia}.test.mjs`、计数与文档 |
| 风险 | 中（改动落在所有模型补全的必经通道上；不过参数默认值与改动前逐项等价，六处调用点均有守卫） |
| 状态 | 已交付（`f2ad7e2`；全量 1389 例／0 挂；验收 33/0/0；数字锚 1389/33/152；arch 51 行一致） |
| 出处 | 作者：「真实的创作场景里面，直连=tool，agent 位于 tool 的上层……所以创作套件里的 tool，各个参数必须配置化，不能写死，通过传参可以修改，也可以被用户定义（设置面板对应修改），不只是 temperature」 |

## 这一单解决什么

**两层分工**：agent 在上层，管 chat／ask／discuss／需求传递；tool 是直连的单发执行层，管 写／编／审／改。
tool 的价值是确定性，所以它的每个参数都必须**可配置、可解释、可复现**。

改动前，产品里六支「笔」的采样参数全写在调用点的字面量里：

| tool | 位置（改前） | 温度 | 字数 | 问题 |
|---|---|---|---|---|
| 拍级正文 | `deduce/turnProse.mjs` | 0.7 | 1500 | 硬编码 |
| ✦候选成书草稿 | `deduce/turnProse.mjs` | 0.8 | 1600 | 硬编码 |
| 戏剧候选提议器 | `deduce/turnProse.mjs` | **漏配（吃默认 0.7）** | 400 | port 只透传 maxTokens，温度整层丢失 |
| 扮演开场 | `roleplay/handlers.mjs` | 0.9 | 700 | 硬编码 |
| 扮演回合 | `roleplay/handlers.mjs` | 0.85 | 600 | 硬编码 |
| 富化语义抽取 | `api/handlers/fact.mjs` | 0.4 | 2000 | 硬编码，且**自己复制了一份三通道分派** |

另外还有一条更要命的通路问题：**`chatCompleteViaUpstream` 的三个通道里，只有 HTTP 真发 temperature**。
`cli` 分支只传 `model`，`dsh-cli` 分支只传 `reasoningEffort`——也就是说，用户把运行时切到 CLI/DSH 之后，
「温度」这个参数在整条创作链路上**是不存在的**，界面上摆的一切调温都是自娱自乐。

本单做三件事：① 建立参数目录（唯一真源）＋三层覆盖链；② 把六处硬编码全部改成按 tool id 取值；
③ 无采样旋钮的通道做**语义透传**并如实标注「这是近似」。

## 一、参数目录：一支笔一条

真源：`src/modules/agent-runtime/toolParams.mjs`（纯函数，不读文件、不发请求）。

| tool id | 名称 | 温度 | 字数 | 引擎钉死 | 为什么是这个数 |
|---|---|---|---|---|---|
| `deduce.prose` | 推演 · 拍级正文 | 0.7 | 1500 | — | 叙述体成文，稳中带活 |
| `deduce.draft` | 推演 · ✦候选成书草稿 | 0.8 | 1600 | — | 要把「点子」铺成能进卷的文字，比正文放开一点 |
| `deduce.candidates` | 推演 · 戏剧候选提议器 | **0.8**（原漏配吃 0.7） | 400 | `maxTokens` | **出点子该比写点子热**，但 0.85+ 是 JSON 风险区 |
| `roleplay.opening` | 扮演 · 开场 | 0.9 | 700 | `maxTokens` | 开场要立人物、立气氛，最热 |
| `roleplay.turn` | 扮演 · 回合 | 0.85 | 600 | `maxTokens` | 有主持人裁决要收束，比开场略冷 |
| `fact.enrich` | 富化 · 语义抽取 | 0.4 | 2000 | `maxTokens` | 抽事实要冷，宁可少发挥也不能编 |

参数表（全部可按 tool 覆盖）：`temperature` 0–2 · `maxTokens` 64–32000 · `topP` 0.01–1 ·
`presencePenalty` −2–2 · `frequencyPenalty` −2–2。越界读侧一律夹紧（拖滑块不该被 400 拦住），
写侧一律拒收（写错了必须让人知道）。

### `enginePinned`：不敢摆的滑块就不摆

`maxTokens` 对四支笔是**引擎的结构性约束**，不是风格旋钮：扮演开场按子调用给 400/500/800/700，
富化引擎 12 个窗各钉 1200–5200，候选提议器由 vendor 按轮给。这些值改小会直接截断 JSON、
改大只是多烧 token——用户在这里设什么都**一定会被调用点盖回去**。

所以目录给每支笔声明 `enginePinned`：写侧拒收（回一句「由引擎按窗口给定，不可覆盖」），
读侧不生效，`toolCatalogPublic()` 的 `userTunable` 把它们排除掉。**OS-146 铁律落到参数面**：
界面上出现的每个设置项必须有真实消费者。

## 二、三层覆盖链

```
① 套件默认   CRAFT_TOOL_CATALOG[<toolId>].defaults        （本单建立的目录层）
② 用户全局   agent-config.json → toolParams.tools.<toolId> （设置页「创作工具参数」，P1 出 UI）
③ 调用点传参 端点请求体 / MCP input 的 params              （单次生效，不落盘，P2 开）
```

逐键合并，`resolveToolParams()` 连来源一起回：`sources.temperature === 'user'` 这类信息直接可用于
UI 显示「已覆盖」与排障。夹紧发生在合并之后——用户给 5 就是 2，不报错也不放行。

## 三、通道能力差异：不假装参数生效

| 通道 | temperature | maxTokens | 本单做法 |
|---|---|---|---|
| HTTP endpoint | 真发 | 真发 | `temperature`／`max_tokens`／`top_p`／`presence_penalty`／`frequency_penalty` 全部进请求体 |
| `cli` | 无旋钮 | 无旋钮 | 温度意图 → system 前缀；字数上限只标注不生效 |
| `dsh-cli` | 无旋钮 | 无旋钮 | system 前缀 ＋ `reasoningEffort` 档位（冷=high／热=low） |

语义档位三档（`TEMPERATURE_BANDS`：strict < 0.45 ≤ mid < 0.75 ≤ free）：

- **保守档**：「严格遵循上面给定的结构与事实，只做必要措辞；不新增情节与细节、不扩写、不换叙述视角。」
- **放开档**：「允许意外的比喻、口吻与节奏变化、更锋利的措辞；不要为了稳妥把话写平。」
- **中段**：**不加任何前缀**——不为了「显得调过参」而污染提示词，`note` 如实写「本次温度档在中段，未做语义近似」。

返回值里的 `applied` 是这次调用的参数回执：`{ toolId, channel, temperature, maxTokens, sources, emulated, band, note }`。
`emulated: true` 就是「参数没真发出去」。**用户显式设置的推理档位永远盖过推断**
（`upstream.reasoningEffort || directive.reasoningEffort`）。

## 四、配置：第五块 `toolParams`

`src/modules/agent-runtime/config.mjs` 从四块变五块（`text`／`image`／`vision`／`agent`／`toolParams`）：

- 形状 `{ tools: { <toolId>: { temperature?, maxTokens?, … } } }`；未知 tool id、未知参数、钉死的键、越界值全部拒收；
- **逐条并**：改 A 笔不会冲掉 B 笔；给 `null` ＝清除该笔的覆盖，回目录默认；
- `configPublicV2()` 只回用户层覆盖（没设过的不出现），目录默认与区间由 `toolCatalogPublic()` 给，
  P1 设置页两者拼起来才是完整参数面；
- 落盘位置仍是本机 `agent-config.json`，凭据红线不变（这一块不含任何 key）。

## 五、顺带收掉的重复

`api/handlers/fact.mjs` 的 enrich `llmPort` 原先自己复制了一份「cli／dsh-cli／HTTP」三通道分派
（这也是 `temperature: 0.4` 硬编码藏身之处）。本单把它并回 `chatCompleteViaUpstream`：
一处通道实现、一处参数目录，错误文案统一成「模型不可用：…」。

## 六、验收读数

| 项 | 读数 |
|---|---|
| 全量单测 | 1389 例／1385 过／**0 挂**／3 跳过（平台相关） |
| 新增专项 | `test/toolParams.test.mjs` 17 例（目录／覆盖链／夹紧／校验／通道／配置往返／HTTP 端到端／四道守卫） |
| 金样 | `agent-runtime-v1` 配置骨架哈希随第五块更新（形状仍冻结） |
| 验收门禁 | 33 检查，33 过 / 0 挂 / 0 警 |
| 数字锚 | 1389 例／门禁 33／端点 152／测试文件 178／`app.js` 9,121 行 |
| 架构 | `ARCHITECTURE.md` 生成段 51 行与实测一致 |

## 七、防回归（四道守卫）

| 守卫 | 拦什么 |
|---|---|
| 硬编码清零 | `turnProse.mjs`／`roleplay/handlers.mjs`／`api/handlers/fact.mjs` 的**非注释行**里再出现 `temperature:` 就红 |
| 空 toolId | 同上三处出现 `toolId: ''` 就红（空 toolId 会静默退回通用默认） |
| 目录有消费者 | `CRAFT_TOOL_CATALOG` 里每一支笔都必须在守卫表里指向真实调用点，且那份文件里真有 `toolId: '<id>'`——**挂一支没人用的笔＝红** |
| 透传非死代码 | `chatUpstream.mjs` 必须真的调用 `channelDirective`、真的发 `emulatedPrompt`、真的做 `upstream.reasoningEffort \|\| directive.reasoningEffort` |

## 不做（P1–P3 留档）

- **P1 套件声明**：`tools.json` schema（套件自带工具默认值）＋创作套件三件套合流（`rules.json`／`SKILL.md`／`tools.json`）
  ＋设置页「创作工具参数」区（读 `configPublicV2().toolParams` ＋ `toolCatalogPublic()`）。
- **P2 传参全链**：端点请求体与 MCP input schema 加 `params`（本单已在 `chatCompleteViaUpstream`
  与角色扮演 `chatComplete(prompt, { params })` 留好通路，只差对外契约），以及 skill 教 agent「什么时候该调温」。
- **P3 参数面扩展**：`top_p`／penalty 的体裁预设、best-of-n 多草稿采样（同参多采择优）。
- 不新增端点、不改 MCP 工具面：本单是**参数面改造**，不是新能力。
- 不为 `provider` 短任务引入 toolId：它自带 `temperature` 默认 0.2 的显式透传，属另一条并列能力。
