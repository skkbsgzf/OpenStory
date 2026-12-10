# OS-283 · 创作工具参数面（agent × tool 两层分工 · P0 止血）

| 项 | 值 |
|---|---|
| 批次 | OS-283（P0 止血 ✅ → P1 套件声明层 ✅ → **P2 传参全链 ✅**；P3 参数面扩展 ❌ 作者否决，理由见 §十） |
| 依赖 | OS-282（创作链路内容侧补齐之后，才有「同一支笔要写不同东西」的调参需求） |
| 允许改动范围 | `src/protocol/suiteToolParams.mjs`（新）、`src/protocol/{README.md,moduleManifest.mjs}`、`src/modules/agent-runtime/{toolParams,config,chatUpstream,index}.mjs`、`src/modules/deduce/turnProse.mjs`、`src/modules/roleplay/handlers.mjs`、`src/api/{handlers,contracts}/system.mjs`、`src/api/handlers/fact.mjs`、`public/{app.js,views/settingsViews.mjs}`、`suites/writing/*`、`suites/PROTOCOL.md`、`tools/acceptance/capabilityBoundaries.mjs`、`test/{toolParams,agentRuntimeMedia,shelfManifest2}.test.mjs`、计数与文档 |
| 风险 | 中（改动落在所有模型补全的必经通道上；不过参数默认值与改动前逐项等价，六处调用点均有守卫） |
| 状态 | **P0＋P1＋P2 已交付**（P0 `f2ad7e2`；P1 `f0d6e40`；P2 `caf09d8` 见 §九；全量 1399 例／0 挂；验收 33/0/0）；P3 作者否决，边界见 §十 |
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

## 二、覆盖链（P0 三层 → P1 插入套件层，成四层）

> **P1 更新**：本节写的是 P0 的三层。P1 在 ① 与 ② 之间插进「套件声明 `tools.json`」，
> 覆盖链变为 **catalog < suite:<id> < user < callSite**，理由与形状见 §八。以下为 P0 原文留档。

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

## 六、验收读数（P0 交付时快照）

> 当前读数见 §八；本节数字是 P0 提交时的历史快照，不得当现状引用。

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

## 八、P1 套件声明层：三件套合流（2026-12-08）

P0 让「笔」的参数从字面量搬进了目录，但目录是**产品兜底**——所有书写出来的温度都是同一个数。
真实创作里「这本书该多热」是**这本书的属性**，不是宿主的属性。所以 P1 让套件自己声明手感。

### 8.1 `tools.json`：套件自带的一层

内置写作套件 `suites/writing/` 从两件套变三件套：

```
suites/writing/manifest.json   已声明 supplies: ["skill", "tool-params"]
suites/writing/skills/…        SKILL.md   —— 意图层：怎么想（agent 读）
suites/writing/rules.json      （同名装载惯例）—— 引擎怎么推
suites/writing/tools.json      —— 执行层：怎么写（这支笔多热、多长）
```

形状是**最朴素的一层 map**，与 `agent-config.toolParams` 完全同构（`{ "<toolId>": { temperature, maxTokens, … } }`），
不另起一套词汇——同一份键表、同一份区间表、同一套校验函数 `validateToolParamMap`。当前内容与产品兜底逐键相等：

```json
{ "deduce.prose": { "temperature": 0.7 }, "deduce.draft": { "temperature": 0.8 },
  "deduce.candidates": { "temperature": 0.8 } }
```

书写一套书专属手感时只改这个文件，不改 `toolParams.mjs`。三支笔只声明了温度：字数对它们是引擎结构约束
（`enginePinned: maxTokens`），在套件里写也会被读侧剔掉，写在里反而误导作者。

### 8.2 装载：协议层只报事实，判据留在消费方

新文件 `src/protocol/suiteToolParams.mjs`（照 `deduceRules.mjs` 的成熟模板写）：
`loadSuiteToolParams({ suitesDirs, suiteStatePath, root })` → `{ ok, declarations: [{ id, name, entry, params }], warnings }`。

五条口径：

| 口径 | 做法 | 为什么 |
|---|---|---|
| 谁可以声明 | `manifest.supplies` 含 `'tool-params'` | 与 `skill`／`runtime`／`resource` 同一套声明词汇，`moduleManifest.mjs` 的 `SUPPLIES` 加一项 |
| 数据从哪读 | `manifest.entries['tool-params']`（相对套件目录），逐段读 | 套件可以白己组织子目录，装载器不猜文件名 |
| 停用的套件 | `suite-state.json` 里 `enabled === false` → 不贡献 | 停一套书就该掉它的手感，不该还偷偷生效 |
| 状态读不了 | fail-open 按全启用 | 装载状态坏掉不该让全产品退化成默认 |
| 坏包 | 只跳过它自己，`SUITE_TOOL_PARAMS_UNREADABLE`（读不了）／`SUITE_TOOL_PARAMS_SHAPE`（顶层非对象）进 `warnings` | 别人写的包不能拖死整个装载 |

**协议层不认工具目录**：它只说「哪个套件声明了哪些键值」，键名合法性、区间、`enginePinned` 全在
`agent-runtime/toolParams.mjs` 判。这样新增一支笔只需改一处目录，协议层不用跟着动。

### 8.3 四层覆盖链与溯源

```js
catalog  CRAFT_TOOL_CATALOG[<toolId>].defaults            → sources[key] = 'catalog'
suite    suites/*/tools.json（经 mergeSuiteToolParams）    → sources[key] = 'suite:writing'
user     agent-config.json → toolParams.tools.<toolId>    → sources[key] = 'user'
callSite 端点请求体 / MCP input 的 params                  → sources[key] = 'callSite'
```

`mergeSuiteToolParams(declarations)` 落在 `agent-runtime/toolParams.mjs`：逐键合并、越界夹紧、
两套书写同一键就留 `SUITE_TOOL_PARAMS_CONFLICT`（按装载顺序取后者，不静默），声明里的值也过一遍
`validateToolParamMap`，不合法留 `SUITE_TOOL_PARAMS_INVALID` 并跳过该包。

`sources` 现在是 UI 的唯一出处：设置页滑块基线能如实写出「产品默认 0.7／套件 writing 声明 0.72／你的设置 0.9」。

### 8.4 设置页「创作工具参数」

`public/views/settingsViews.mjs` 的 `settingsToolParamsSectionHtml()`，挂在「引擎与存储」页最末：

- 数据一次取齐：`GET /api/config?root=…` 回 `toolParams`（用户覆盖）＋`toolCatalog`（目录／区间／`userTunable`）
  ＋`toolSuite`（套件层与出处）。少一层就会拿产品默认冒充生效值。
- 只渲染 `userTunable` 的键；`enginePinned` 的键不出现，位置给一句说明：「字数上限由引擎按窗口给定
  （改小会截断 JSON），这里不摆」——**OS-146 铁律在参数面的第二种写法**（不是压暗，是不占位）。
- 每支笔一行：滑杆＋实时读数＋出处；有用户覆盖时出「回默认」。拖滑杆只更新读数（`input` 事件），
  松手（`change`）才落盘，避免一次拖动打出几十个 PUT。
- 写回仍走同一块 `toolParams`，`PUT` 前先合并该笔已有覆盖，`null` 清除回上层基线——
  **调温度不会顺手把之前的字数冲掉**。
- 套件声明有 warning 时在区顶部出一个盒，把套件名与原因列出来（坏包在界面上是可见的，不是只在日志里）。

### 8.5 验收读数（P1 交付）

| 项 | 读数 |
|---|---|
| 全量单测 | 1395 例／1392 过／**0 挂**／3 跳过（平台相关） |
| 新增专项 | `test/toolParams.test.mjs` 24 例（P0 的 17＋P1 的 7：内置声明与兜底逐键相等／钉死键与未知工具丢弃／越界夹紧／来源可追溯／两包冲突／四层链逐层覆盖／停用不贡献／坏包只跳自己） |
| 受牵连修正 | `test/shelfManifest2.test.mjs` 的写作套件 supplies 期望改 `['skill','tool-params']` |
| 验收门禁 | 33 检查，33 过 / 0 挂 / 0 警 |
| 数字锚 | 1395 例／门禁 33／端点 152／测试文件 178／`app.js` 9,165 行 |
| 协议登记 | `src/protocol/README.md` 文件表＋`PROTOCOL_IO_EXCEPTIONS` 均已登记 `suiteToolParams.mjs`（门禁 S2.7 认这张表） |

### 8.6 P1 的守卫

| 守卫 | 拦什么 |
|---|---|
| 声明必过校验 | 套件写的值走 `validateToolParamMap`，坏声明在**装载期**就报，不等到跑一次创作才发现 |
| 停用即失感 | 停用套件在两层都生效：界面卡片压暗、参数层不贡献 |
| 四层顺序 | 单测逐层盖：套件盖兜底、用户盖套件、调用点盖一切（`sources.temperature === 'suite:writing'` 这类断言直接钉顺序） |
| 不骗人 | 设置页只显示 `userTunable`，基线出处来自后端 `sources`，不在前端自己猜 |

## 九、P2 传参全链：agent 真的能调这支笔（2026-12-08）

P0 建了目录、P1 让套件有了自己的声明层，但**覆盖链的最后一层一直是空的**——
`params` 只在代码里留了接口，对外没有一格入口。agent 想让「这一拍写热一点」，只能去改作者设置。
这一节把第四层接到端点和 MCP 上，并且接上「调完怎么知道生效没」。

### 9.1 四个入口，两种口径

| 端点 | 笔 | params 作用于 |
|---|---|---|
| `POST /api/deduce/turn`（含 `regenerate`） | `deduce.prose` | 这一拍正文那一次调用 |
| `POST /api/deduce/draft` | `deduce.draft` | 这条草稿那一次调用 |
| `POST /api/roleplay/opening` | `roleplay.opening` | 开场**所有子调用**（主持人裁决/角色/世界/开场）共用一层 |
| `POST /api/roleplay/turn` | `roleplay.turn` | 本回合所有子调用共用一层 |

MCP 侧同名四工具（`openstory_deduce_draft`／`openstory_roleplay_turn`／`openstory_roleplay_opening`／
`openstory_roleplay_scene_turn`）的 `inputSchema.properties.params` 由**一处常量**注入
（`CRAFT_PARAMS_SCHEMA`，五个键＋区间），不是四份手抄——改区间只改一处，客户端看到的 schema 跟着变。

### 9.2 写侧拒收，读侧夹紧（两条路不同口径）

配置文件与套件声明是**别人写的、作者看不见的地方**，越界就夹紧（拖滑块不该被 400 拦住）。
调用点传参正相反：它是**一次性的**，传 12 拿到 2，调用方会以为自己调过了。所以
`validateCallSiteParams(toolId, raw)` 一律拒收，`details.errors` 指到 `params.<key>`：

- 越界（`temperature: 12`）→「temperature 必须在 0–2 之间」
- 未知键（`temperture`）→「未知参数：temperture（这支笔可传：…）」
- 非数字、`params` 不是对象、未知工具 → 各自一句
- **引擎钉死的键也拒收**（扮演开场传 `maxTokens`）→「由引擎按窗口给定，调用点也盖不动；这支笔可传：temperature、topP…」。
  收下它等于假装调过：调用点每次都显式给值，必然盖回去。

### 9.3 回执：`applied`

只收参数不给回执＝黑箱。两个单发端点（`deduceTurn`／`deduceDraft`）的响应加 `applied`：

```json
{ "toolId": "deduce.draft", "channel": "http", "temperature": 0.95, "maxTokens": 1600,
  "sources": { "temperature": "callSite", "maxTokens": "catalog" }, "emulated": false, "band": "native" }
```

三件值得看：`temperature` 是**实际生效值**、`sources` 说明每个键来自哪一层（`callSite` 才是这次传的）、
`emulated: true` 说明**参数没真发出去**（CLI/DSH 只把温度翻成 system 前缀＋推理档位——同档内微调无意义）。
扮演两个端点不给逐子调用回执（一次开场六七个调用，回执表没意义），契约里写明这条差异。

### 9.4 教 agent 怎么调：`skills/craft-tool-tuning`

参数面有了，agent 不知道「什么场景该多热」还是白发。新技能 `craft-tool-tuning`（craft／stage: draft）
写四件事：场景→温度对照（高潮 0.9–1.05、常规 0.7–0.8、收束 0.45–0.6、抽事实 0.3–0.45、出点子 0.8–0.9）；
三条纪律（一次只动一两个键／温度一次挪 ≥0.1／别拿 `maxTokens` 硬掰「写不长」，那是素材与提示词的问题）；
`applied.sources` 与 `emulated` 怎么读；什么时候**不该**调（作者已定、连续五拍扫温度、掩盖内容问题）。

内置技能因此 35 → 36（craft 22 → 23），`/api/skills` 全量 37 → 38。

### 9.5 验收读数（P2 交付）

| 项 | 读数 |
|---|---|
| 全量单测 | 1399 例／1396 过／**0 挂**／3 跳过 |
| 新增专项 | `test/toolParams.test.mjs` 28 例（P1 的 24＋P2 的 4：合法放行与越界拒收／钉死键列出可传键／端点真的校验过／MCP 四工具真的声明了 params） |
| 受牵连修正 | `test/skills.test.mjs` 三处计数（内置 36、craft 23、短剧体裁 23、全量 38） |
| 端点冒烟 | `deduceTurn` 传 `temperature: 12` → 400＋`params.temperature` 指位；`deduceDraft` 传 `maxTokens` → 放行（这支笔可调），继续走到候选 404 |
| 验收门禁 | 33 检查 33 过 / 0 挂 / 0 警 |
| 数字锚 | 见 `docs/number-anchors.json`（端点数不变，仍是 152——本节只加参数不改端点面） |

### 9.6 P2 的守卫

| 守卫 | 拦什么 |
|---|---|
| 校验接线 | 四个端点的 handler 必须真调 `validateCallSiteParams`（只加契约不校验＝假开关），测试按文件名＋笔名逐条核对 |
| MCP 可见 | 四个 MCP 工具必须真有 `params` 且 `additionalProperties: false`（否则 agent 根本传不进来） |
| 回执不许编 | `applied` 从 `chatCompleteViaUpstream` 原样透出，不在端点里另造一份 |

## 不做

- 不新增端点、不改 MCP 工具面：本单是**参数面改造**，不是新能力。
- 不为 `provider` 短任务引入 toolId：它自带 `temperature` 默认 0.2 的显式透传，属另一条并列能力。
- ~~P3 参数面扩展~~：作者否决，见 §十。

## 十、P3 否决记录（作者裁定，2026-12-08）

P2 交付后，agent 自作主张提出两条 P3 扩展（`top_p`／penalty 的体裁预设、best-of-n 同参多采择优），
作者未采纳并即时纠偏。原话：

> 「没看懂，我理解我们目前在梳理的是底座能力接口，为什么要涉及参数选择和预设，这个按照已有的经验，
> 很难判断。至于给用户多份结果，如果用户不这么要求，也不必提供啊。」

据此划清本单边界，作为后续任何「参数面」改动的判据：

| 归本单（接口槽位） | 不归本单（内容与选择） |
|---|---|
| 有哪些键可调、取值范围 | 某个体裁「应该」多热 |
| 当前生效值来自哪一层（`sources`） | 替套件/作者填预设值 |
| 谁可覆盖、越界怎么拒 | 多采择优这类产品交互 |
| 调完怎么核实（`applied` / `emulated`） | 无明确需求就摆出的新玩法 |

理由三条：

1. **经验不足以下判断**：体裁→温度的映射没有可验证依据，产品代填等于把猜测固化进默认值，
   比「留空给作者」更坏。
2. **未要求的能力不进产品面**：best-of-n 是交互形态（要多份结果、要择优界面），不是接口槽位；
   作者没提，就不摆出来占版面。
3. **层级别搞混**：体裁预设若真要有，位置是套件自己的 `tools.json`（套件声明层），
   由写套件的人填；产品只保证这一层能被读到、被用户盖过。P1 已经给了这个能力，不缺。

保留的现状：`top_p`／penalty 已在 `userTunable` 键表内（能调、能溯源、能拒越界），只是**没有预设值**。
这份「空」是刻意的。
