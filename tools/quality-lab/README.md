# quality-lab · 文字质量评测独立套件（OS-309 起；OS-314 重构为配置驱动的独立套件）

> 只在研发/验收时跑，**不进运行时、不跑进 `npm test`**。强模型只当裁判，不当写手/改稿工——北极星是「用小模型跑出有艺术气息的高级文章」。
> **套件独立、检测项独立、可配置、provider 依赖**：`suite.json` 是唯一配置源，代码里不写死维度、旗标、阈值、模型名、端点或推理档位。

## 为什么需要它

改一句提示词、加一个读数，单次真跑只能看到「这轮好像好一点」。没有离线评测，就无法判断改动是真提升还是运气，更无法防止指标把文章磨平。quality-lab 把「艺术」变成可重复的实验：

- **固定案例（8 例）**：`cases/*.json`（家宴对账 / 年会投屏 / 订婚宴退场 / 复诊 / 团购接龙 / 分家账 / 岗位竞聘 / 老屋夹墙），覆盖 6 个文风包与现言/末世/年代/体制/惊悚题材；各带 S3/S3.5/S4 种子，同一道题可反复跑。
- **独立套件**：`suite.json`（`spec: openstory.quality-suite@1`）声明套件里有哪些检测项、每项的 kind/mode/是否启用/维度/负向旗标/提示词/阈值，以及回归门规则（`gate.rules` / `gate.checkRules`）。换一套配置就是换一套评测标准（`--suite <文件>` 或 `QUALITY_SUITE_CONFIG`）。
- **裁判模型不是规范**：套件**不设默认模型**。必须用 `--model <模型>`、环境变量 `QUALITY_JUDGE_MODEL` 或套件/检测项的 `model` 字段显式指定，缺了就报 `QUALITY_MODEL_MISSING`。之前用某一家模型（`minimax-m4`，`reasoning_effort=low`）打分只是当时的**临时测试选型**，不是项目级验证规范；需要固定档位时用 `--effort` / `QUALITY_JUDGE_EFFORT` 显式给，默认不向 provider 发 `reasoning_effort` 字段。
- **provider 依赖**：需要裁判的检测项经 provider 取地址与凭据（见下「provider」），不读死本机路径；确定性检测项不依赖 provider，没有模型也能单独跑。
- **三方共用**：8 例主编单写出的 rubric 原话沉淀为体裁库（`src/protocol/genreRubrics.mjs`），质感读数与 rubric 粗覆盖唯一实现在 `src/protocol/textProbes.mjs`——创作工作流 S4.8／主编回批、编辑点评面板（`analyzeChapter`）、`chapter-rewrite` 技能（v0.2.0）用的是同一套，不各算一套；`ai-pattern` 检测项也直接复用 `textProbes.mjs` 的套词/直陈词表（可用配置覆盖）。

## 套件结构（`suite.json` → 进代码的只有「怎么跑」）

| 配置键 | 作用 |
|---|---|
| `provider.profiles` / `provider.default` | 裁判 provider 档案（见下）；`default` 指向一个已声明 profile |
| `model.env` | 读裁判模型名的环境变量（默认 `QUALITY_JUDGE_MODEL`）；套件本身不写默认模型 |
| `reasoningEffort.env` / `default` | 读推理档位的环境变量与缺省（默认空字符串＝不发该字段） |
| `checks[]` | **检测项清单**，每项独立声明：`id`、`kind`、`name`、`description`、`enabled`（false＝默认不跑，`--checks` 可临时挑）、`mode`（`single`/`pairwise`）、`provider`（可覆盖 profile）、`model`（可覆盖模型）、`dimensions[]`（key/label/desc/weight）、`flags[]`（key/label/desc）、`prompt`（题面文本）、`params`（分值域、预算、词表、正则、阈值等） |
| `gate.rules` | 回归门绝对底线与相对基线的默认规则（`minAverage`、`minOverall`、`maxAverageDrop`、`maxOverallDrop`、`forbidNewFlags`）；`baseline.json` 的 `rules`、CLI 入参可再覆盖 |
| `gate.checkRules.<检测项id>` | 每个检测项各自的规则：`enforce`（false＝只报建议不拦截、true＝违规）、`forbidFlags`（绝对禁用）、`forbidNewFlags`（相对基线新增才禁）、`minMetrics`（指标下限） |

### 检测项（相互独立，可单开/单配/单跑）

| id | kind / mode | 依赖 provider | 做什么 | 可配置什么 |
|---|---|---|---|---|
| `dimensions` | `llm-rubric` / single | 是 | 分维绝对评分：按配置维度 1–10 打分 + `overall` 0–100，按权重求均分 + 六负向旗标 | 维度（增删/权重/描述）、旗标、提示词全文、分值域、maxTokens/重试预算 |
| `ai-pattern` | `deterministic` / single | **否** | 去 AI 味读数（与「去 AI 味」显式步骤配套）：套词/套喻密度、直陈心理密度、句长 CV、段长 CV、可配置正则（对称连接/排比、书面连接词、段末/文末升华）、按阈值出旗标（`ai-slop`/`ai-telling`/`ai-uniform`/`ai-parallel`/`ai-sublimation`）；不足 `minChars` 只出读数不评旗标；只报读数不判生死 | 词表（`slopPhrases`/`tellingPhrases`，缺省用 `textProbes.mjs` 词表）、`patterns[]` 正则、`flagRules[]`（metric/op/value/flag/label）、`minChars` |
| `pairwise` | `llm-pairwise` / pairwise | 是 | 双序盲评对比：同一对稿正反两个顺序各问一次，同一稿两序都赢才算赢，一胜一负记平；用于 `compare` | 维度、旗标、提示词、maxTokens/重试预算 |

约定：`llm-*` 检测项的 `params` 用 `maxTokens`/`maxRetries`/`retryBudgetCap`；`ai-pattern` 的 `flagRules[].metric` 必须引用已算出的指标（`slopPer1000`、`tellingPer1000`、`sentenceCv`、`paragraphCv`、`<patternKey>Count`/`<patternKey>Per1000` 等），引用不存在的指标会直接报 `QUALITY_CHECK_CONFIG` 配置错误，不静默忽略。

## provider（地址与凭据来自配置/环境变量，不写死）

| profile type | 地址与凭据来源 | 适用 |
|---|---|---|
| `openstory-provider-config` | 读 provider-config.json 的 `text.endpoint` 与 `text.apiKey`；文件位置：环境变量 `configPathEnv`（默认 `QUALITY_PROVIDER_CONFIG`）> `%LOCALAPPDATA%/OpenStory/provider-config.json` > `~/.config/openstory/provider-config.json` | 本机 OpenStory provider 网关 |
| `openai-compatible` | 任意 OpenAI 兼容 chat/completions 接口：endpoint / key 从 `endpointEnv` / `apiKeyEnv` 指向的环境变量读（也可写 profile 的 `endpoint`/`apiKey`），`apiKeyRequired:false` 可免 key | 外部模型服务、公司内网网关 |

优先级：`--provider <profile>` > 检测项 `provider` > 环境变量 `QUALITY_PROVIDER` > 套件 `provider.default`。请求体 `{model, messages, max_tokens, stream:false}`（effort 非空才带 `reasoning_effort`）；HTTP 非 2xx 报 `JUDGE_HTTP`，回复为空且无 JSON 时报 `JUDGE_EMPTY`（若答案只落在 `reasoning_content` 会自动抠出）。所有模型调用都走 `provider.complete(...)`，检测项可注入假 provider 离线单测（`test/qualitySuite.test.mjs`）。

## 8 例评测终稿（2026-12-15，历史记录）

> 当时评分用的裁判模型是 `minimax-m4`（`reasoning_effort=low`），这只是那一轮评测的**临时测试选型**，不是项目级验证规范；套件现在不设默认模型，后续复评请显式传 `--model`。正文由默认工作流（S4.8 主编 high＋S5 写手改稿/回批）在质量实验室隔离真跑产出。逐例正文与总评落仓外 `output/samples/aql-8cases-2026-12-15.md`（不入库；`output/` 已进 `.gitignore`）。

| 案例 | id | 均分 / overall | voice/emotion/imagery/prose/craft | 负向旗标 | 来源轮次 |
|---|---|---|---|---|---|
| 家宴对账 | `jia-yan` | **8.6 / 86** | 8.7 / 8.8 / 9.1 / 8.6 / 7.8 | `confusion` | `p3a` 主评测 |
| 复诊 | `fu-zhen` | **8.22 / 82** | 8.4 / 8.2 / 8.7 / 8.5 / 7.3 | `confusion` | `fix1`（OS-311 定向重跑） |
| 年会投屏 | `nian-hui` | **8.68 / 86** | 8.4 / 8.7 / 9.0 / 8.8 / 8.5 | 无 | `fix4`（OS-311 定向重跑） |
| 订婚宴退场 | `ding-hun` | **8.14 / 81** | 8.1 / 7.7 / 8.8 / 8.4 / 7.7 | `telling`、`confusion` | `p3b` 主评测 |
| 团购接龙 | `tuan-gou` | **8.0 / 82** | 8.0 / 8.0 / 8.0 / 9.0 / 7.0 | `confusion` | `p3b` 主评测（只写 1 节残篇，未闭环） |
| 岗位竞聘 | `jing-pin` | **7.86 / 78** | 8.2 / 7.8 / 8.4 / 8.1 / 6.8 | `telling`、`confusion` | `p3b` 主评测 |
| 分家账 | `fen-jia` | **8.66 / 87** | 8.6 / 8.8 / 9.0 / 8.7 / 8.2 | 无 | `p3c` 主评测 |
| 老屋夹墙 | `lao-wu` | **8.48 / 84** | 8.4 / 8.7 / 9.1 / 8.5 / 7.7 | 无 | `p3c` 主评测 |

- 8 例均分均值 **8.33**；负向三旗（`slop`/`purple`/`overwrought`）0 例；全例过绝对底线（均分 ≥7.5、overall ≥75）。
- **来源说明**：`p3a/p3b/p3c` 是 OS-311 收口前同一代码态的 8 例主评测；`fu-zhen`（只写 1 节）与 `nian-hui`（只写 1 节→节内编号乱）在 OS-311 修复后定向重跑（`fix1`/`fix4`）替换，逐例保留 source。`telling`/`confusion` 如实登记、不藏。
- **回归门基线**：`baseline.json` 由只登记 `jia-yan` 扩到 **7 例**（8.6/86、8.22/82、8.68/86、8.14/81、7.86/78、8.66/87、8.48/84），新基线来自 `eval-final.json` 过门后人工确认回写（OS-312）。**模型只是当时的测试选型**：基线分数是在 `minimax-m4` 那一轮测得的，换裁判模型复评时不要把旧分数当同一把尺子直接比较（回归门仍先按配置底线跑，必要时用同一模型重跑基线）。
- **`tuan-gou` 暂不登记基线（`pendingBaseline`）**：唯一过底线的 `p3b` 是单节残篇（只写 1 节、974 汉字、audit `SECTION_MARKERS_MISSING`）；两节定向重跑 `fix1b` 7.44/74（craft 6.4）低于绝对底线、`fix2` 又只写 1 节；单节 vs 两节双序对比 tie（分维 voice 单节胜）。把残篇 8.0/82 当长期基线会挡住后续「两节、7.6/76」的合法改善，故只查绝对底线，待 OS-313 内容精度（封控前提／物业代收权／手写清单功能／合价误报）修好后补登。

## 裁判维度（SOTA 的「翻译」而不是抄名字；住在 `suite.json`，可改）

| 维度 key | 含义 | SOTA 来源 |
|---|---|---|
| `voice` 人物口吻与潜台词 | 对白去掉标签认不认得出是谁；潜台词；态度是否单色；叙述者有没有声音 | EQ-Bench CW v3：Nuanced Characters / Consistent Voice / Weak Dialogue（负向） |
| `emotion` 情绪落点与感染力 | 情绪是否落在动作/物象而不是直说；克制但有温；转折是否赚来的 | EQ-Bench：Emotionally Engaging / Emotionally Complex / Unearned Transformations（负向） |
| `imagery` 具体感官与意象 | 是否只有视觉；关键物象有没有触觉/气味/温度；意象是否新鲜；母题是否回收 | EQ-Bench：Imagery & Descriptive；Antislop 套喻检测 |
| `prose` 语言质感与节奏 | 长短快慢是否随情绪松紧；是否堆辞藻/紫色散文/过度修辞；是否干瘪 | EQ-Bench：Elegant Prose / Sentences Flow / Purple Prose、Overwrought（负向）；Humanizer「soulless」 |
| `craft` 结构与连贯 | 人称指代、时间线、段落、按拍推进、物证兑现 | EQ-Bench：Adherence / Incongruent Ending（负向） |

负向旗标：`slop`（套词套喻）、`purple`（紫色散文）、`overwrought`（过度煽情）、`telling`（直陈心理/说教）、`dry`（干燥像交代）、`confusion`（混乱）。它们对应运行时 `check_draft.texture` 的确定性读数，离线用来**校准读数有没有资格当提醒**。`ai-pattern` 是独立确定性检测项，旗标为 `ai-slop`/`ai-telling`/`ai-uniform`/`ai-parallel`/`ai-sublimation`，阈值与词表全部在 `suite.json` 里。

## 去 AI 味显式步骤（OS-314，生成链路 ↔ 评测读数配套）

上一轮生成 8 例时，`de-ai-writing`/`humanizer` 只在写手「按需读的技法」`read_craft_notes` 工具里（写手不读就看不见），S5 默认技能只有 `story-master-writer` + `artistic-revision`；改稿回执与主编回批都没有去 AI 味检查项。OS-314 起改为显式步骤：

1. **S5 写手默认挂 `de-ai-writing` 技能**（`defaultWorkflow.mjs`），清单全文进写手系统提示；
2. **改稿轮回执带「去 AI 味自检」**（`workflowRunner.mjs`）：给套词/直陈/句长σ 读数 + 逐条清单（套词套喻、对称连接与排比、三连排比、段末/文末升华、每句一样长/每段一样多、抽象名词壳与虚化副词），命中就改成具体动作/物象/人话，不靠机械拆句凑「不均匀」；
3. **主编回批新增第 ⑤ 类硬伤「机器味指纹」**（原四类：凭证重抄／态度突变无触发／账目不清／物证位置接不上）；
4. **S4.8 主编单提示**要求 `note` 主动避开机器味指纹；
5. **评测侧**新增确定性检测项 `ai-pattern` 作为可观测、可配置、可单独运行的去 AI 味读数；`gate.checkRules['ai-pattern']` 目前 `enforce:false`（只报建议不拦截），待新基线实测后再决定是否启用拦截。

## 用法

```bash
# 看案例 / 看套件里有哪些检测项（id、kind、mode、enabled、是否依赖 provider、名称）
node tools/quality-lab/run.mjs list-cases
node tools/quality-lab/run.mjs list-checks [--suite <套件配置>]

# 单稿跑套件里 enabled 的 single 检测项（需要裁判的项必须显式给 --model；可只跑确定性项免模型）
node tools/quality-lab/run.mjs score tmp/quality-lab/runs/<x>/lib/正文/001-未命名.md --model <裁判模型> --title "家宴对账"
node tools/quality-lab/run.mjs score tmp/quality-lab/runs/<x>/lib/正文/001-未命名.md --checks ai-pattern

# 两稿双序对比（A=基线，B=新链路；pairwise 模式检测项）
node tools/quality-lab/run.mjs compare <baseline.md> <candidate.md> --model <裁判模型> --a-name baseline --b-name aql --title "家宴对账"

# 用当前默认工作流真跑一个案例（隔离临时库/临时端口，不碰 8807 与作者真库）
node tools/quality-lab/run-case.mjs jia-yan --tag aql

# 批量评测（真跑＋套件检测项打分，汇总 tmp/quality-lab/eval-<tag>.json；全量 8 例耗时较长）
node tools/quality-lab/eval.mjs --model <裁判模型> --tag cand --cases jia-yan,lao-wu [--effort low] [--provider <profile>] [--checks dimensions,ai-pattern]

# 回归门（规则来自 suite.json 的 gate.rules / gate.checkRules；对照 tools/quality-lab/baseline.json）
node tools/quality-lab/gate.mjs --candidate tmp/quality-lab/eval-cand.json [--baseline <baseline.json>] [--suite <套件配置>]
```

通用参数：`--model <模型>`（或 `QUALITY_JUDGE_MODEL`）、`--effort <档位>`（或 `QUALITY_JUDGE_EFFORT`，默认不发）、`--provider <profile>`（或 `QUALITY_PROVIDER`）、`--checks a,b`（只跑指定检测项，可以临时挑配置里 `enabled:false` 的项）、`--skip-checks a`、`--suite <文件>`（或 `QUALITY_SUITE_CONFIG`，默认仓内 `tools/quality-lab/suite.json`）。结果落在 `tmp/quality-lab/`（不入库）。真跑使用生产默认工作流里的 S4.8（主编持久会话 high＋文艺技能）与 S5（写手 subagent＋一轮 revise high＋主编读稿回批至多 3 条定点修改），节数按案例 `sections` 覆盖（默认 2 节对齐 6 拍）。

## 怎么用结果做判断

1. **先证伪**：候选稿相对基线稿在双序 pairwise 中不赢（或只在单序赢），就不算提升；不要拿单次满分自嗨。
2. **看分维**：`voice / emotion / imagery / prose / craft` 哪一维没动、哪一维掉了，比总分更能指导下一轮改动。
3. **校准读数**：把运行时 `texture` 与 `ai-pattern` 的套词/直陈/句长均匀度读数同裁判的 `dry / telling / slop` 旗标做对照；相关才保留提醒，不相关就删（指标本身也要被评测）。
4. **遵循度另算**：`result.json` 里 `process.ok`、`director.fields.feel`、`writer.orderAnchored`、`planLanded` 等是流程遵循度，不拿艺术分替代；反之亦然。
5. **改技能/提示词先过回归门**：`eval.mjs` → `gate.mjs`；不通过就不合入。基线（`baseline.json`）只登记已实测案例，新基线要人工确认后才回写，不在改提示词的同一提交里给自己发通行证；未登记基线的案例只查绝对底线并明确标注。`gate.checkRules` 里 `enforce:false` 的检测项只打建议不拦截。
6. **换裁判先对齐尺子**：模型是测试选型不是规范——换模型复评时把 `--model` 传清楚，旧基线分数来自哪一模型要如实标注（`baseline.json` 的 note / 案例 source）。
