# OS-314 · 文字质量评测独立套件＋去 AI 味显式步骤＋旧样章移出

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 785ddf1；quality-lab 独立套件＋去 AI 味显式步骤＋旧样章移出）
来源：作者 2026-12-16 消息——
①「一并移出」；②「我想知道，上一轮生成的时候，有没有把去 ai 味的步骤加进去？这个理论可以解决部分问题。」
③「以 M4 作为评测模型目前只是一个临时的测试决定，并非项目级的验证规范，你需要确保文字质量评估是一个独立的套件，套件内的各个检测项是独立的，可配置的，provider 依赖的，而不是写死的。」

## 一句话

把上一轮遗留的旧样章移出代码库；如实回答「上一轮没有把去 AI 味做成步骤」并把它改为**生成链路的显式步骤**（S5 默认技能＋改稿回执自检＋主编回批第 ⑤ 类硬伤）；把 `tools/quality-lab` 重构为**配置驱动的独立评测套件**：`suite.json` 是唯一配置源，检测项相互独立、可配置、依赖 provider，代码里不写死模型/端点/参数（旧 `judge.mjs` 删除，M4 只作为历史测试选型如实标注）。

## ① 旧样章移出（与 `aql-8cases` 同处理）

| 项 | 处理 |
|---|---|
| `docs/samples/sample-wangbuliao-baiyue-2026-11-16.md` | `git mv` 到 `output/samples/` 并取消 git 跟踪（`output/` 已在 `.gitignore`），`docs/samples/` 目录不再存在；仓外副本保留 |
| `tools/eval/write-sample.mjs` | 默认输出目录 `docs/samples/` → `output/samples/`，注释同步；自动建目录 |
| `docs/DISTRIBUTION.md` | 仓内删除项去掉 `docs/samples/`；「不在仓」行补 `output/`（示例成文、样章等作者侧产物不跟代码上库） |
| `tools/acceptance/cleanGates.mjs` | `PUBLISH_EXCLUDE_PREFIXES` 去掉已不存在的 `docs/samples/` |
| `output/samples/aql-8cases-2026-12-15.md`（仓外） | 头部改为绝对引用 `tools/quality-lab/README.md` 与 OS-312 工单；说明标注「仓外产物，`output/` 已进 `.gitignore`」 |

## ② 去 AI 味：上一轮有没有加进去？——没有做成步骤（事实核查）

- **上一轮（产出 8 例终稿）的写手技能**：S5 只挂 `story-master-writer` + `artistic-revision`；`de-ai-writing` 与 `humanizer` 仅在 `read_craft_notes` 工具「按需读的技法」名单 `baseCraftNames` 里（写手不主动读就看不见）；`artistic-revision` 只有一条「禁均匀感」边界条。
- **改稿轮回执**：只有主编 feel、本文 rubric、可读性 lint、质感读数（套词/直陈/句长σ）、rubric 粗覆盖——**没有去 AI 味检查项**。
- **主编读稿回批**：4 类硬伤是凭证重抄／态度突变无触发／账目不清／物证位置接不上——**不含机器味指纹**。
- **审稿技能路由**：`skillsReviewPhase` 的 `phase:'review'` 才会路由 transform 类（`humanizer`），但默认工作流不走那条链。

### OS-314 改为显式步骤

| 落点 | 改动 |
|---|---|
| `src/modules/craft/defaultWorkflow.mjs` S5 | `skills` 增挂 `de-ai-writing`（清单全文进写手系统提示 `【写手人设与技能】`）；S5 提示词与 S4.8 主编单提示各点名机器味指纹与「去 AI 味自检」 |
| `src/host/workflowRunner.mjs` 写手工作方式第 3 条 | 改稿轮说明补：对照 `de-ai-writing` 清单逐条查机器味（套词/套喻、对称连接与排比、段末/文末升华、每句一样长/每段一样多、抽象名词壳与虚化副词），不许靠机械拆句凑「不均匀」 |
| `src/host/workflowRunner.mjs` 改稿回执 `reviseBrief` | 读数区新增一列「去 AI 味自检（de-ai-writing 清单）」：套词/套喻 N 处、直陈心理 M 处、句长σ + 逐条清单 + 「命中就改成具体动作、物象或人话；没命中就原样交回」 |
| `src/host/workflowRunner.mjs` 主编回批 `reviewBrief` | 四类硬伤 → 五类，新增 ⑤「读起来像『机器写的』的指纹」（AI 套词套喻、对称连接与排比、三连排比、段末/文末升华、每句一样长/每段一样多） |
| `src/host/workflowAgents.mjs` 透明包 | 写手系统提示节选上限 6000→9000 字（挂上 `de-ai-writing` 后变长，保证工作方式 1–6 条全文可见） |

> 配套：评测侧新增确定性检测项 `ai-pattern` 作为可观测、可配置、可单独运行的去 AI 味读数（套词/直陈密度复用 `src/protocol/textProbes.mjs` 词表，可覆盖；句长 CV、段长 CV；可配置正则：对称连接/排比、书面连接词、段末/文末升华；可配置阈值旗标 `ai-slop`/`ai-telling`/`ai-uniform`/`ai-parallel`/`ai-sublimation`）。回归门 `gate.checkRules['ai-pattern'].enforce=false`，先只报建议不拦截，待新基线实测后再定是否启用。

## ③ 文字质量评测独立套件（`tools/quality-lab/` 重构）

| 文件 | 职责 |
|---|---|
| `suite.json`（新） | 唯一配置源（`spec: openstory.quality-suite@1`）：provider profiles、`model.env`（不设默认模型）、`reasoningEffort`（默认空）、`checks[]`（`dimensions`/`ai-pattern`/`pairwise` 各自 kind/mode/enabled/provider/model/params/dimensions/flags/prompt）、`gate.rules` 与 `gate.checkRules` |
| `lib/config.mjs`（新） | 校验（spec/id/checks 唯一/维度权重/正则编译/flagRules op 与数值/provider profile/gate）、加载优先级 `--suite` > `QUALITY_SUITE_CONFIG` > 仓内 `suite.json`、`selectChecks`（`enabled` 为开关；显式 `--checks` 可临时挑禁用项；`mode` 过滤；空则 `QUALITY_NO_CHECKS`） |
| `lib/providers.mjs`（新） | provider 档案解析：`openstory-provider-config`（provider-config.json 的 `text.endpoint/apiKey`，位置 env > LOCALAPPDATA > `~/.config`）与 `openai-compatible`（endpoint/key 从环境变量或 profile 读）；模型解析顺序 `--model` > 检测项 `model` > `suite.model.env` > `suite.model.name`，全缺抛 `QUALITY_MODEL_MISSING`；effort 解析 `--effort` > 检测项 > env > 默认空（空则不发 `reasoning_effort`）；`createProvider` 统一 `complete({system,user,maxTokens})`，`fetchImpl` 可注入；HTTP 非 2xx `JUDGE_HTTP`、空回复 `JUDGE_EMPTY`（带 reasoning） |
| `lib/ask.mjs`（新） | 抠 JSON（围栏/前后废话）、格式重试（追加格式提醒）、空回复先抠 `reasoning_content` 再翻倍预算（上限来自配置） |
| `checks/dimensions.mjs`（新） | `kind: llm-rubric`：题面/规整（只认声明维度与旗标、夹值、缺项 0/false）/加权聚合/执行；维度旗标权重提示词全来自配置 |
| `checks/pairwise.mjs`（新） | `kind: llm-pairwise`：双序正反各问一次，两序同胜才算赢，一胜一负记平；分维胜者同规则 |
| `checks/aiPattern.mjs`（新） | `kind: deterministic`：不依赖 provider；`measureAiPattern(text, check)` 纯函数；`params.minChars` 以下只出读数不评旗标；`flagRules` 引用不存在指标直接报 `QUALITY_CHECK_CONFIG` |
| `checks/index.mjs`（新） | `CHECK_KINDS` 注册表（按 kind 分派，未知 `QUALITY_CHECK_KIND_UNKNOWN`）与 `requiresProviderOf` |
| `suite.mjs`（新） | `previewProviders`（开跑前解析需要 provider 的检测项，缺模型早失败）、`runCheck`、`runChecks`（逐项独立执行，结果互不覆盖，附各自 `provider` 信息；确定性项 `provider:null`） |
| `eval.mjs` / `gate.mjs` / `run.mjs`（重写） | 三个 CLI 改为套件驱动：`list-checks`、`score --model …`（可 `--checks ai-pattern` 免模型）、`compare`、`eval --model …`、`gate --candidate … [--baseline] [--suite]`；`gate` 规则合并 `defaultRules(套件) < baseline.rules < 入参`，每案例 `ok/advisory/violation`，`--checkRules` 的 `enforce` 决定是否拦截，只跑确定性项时不误报缺均分 |
| `judge.mjs`（删除） | 旧实现写死 `DEFAULT_JUDGE_MODEL='minimax-m4'`、`DEFAULT_JUDGE_EFFORT='low'` 与本地 gateway 读取路径，已 `git rm`；`grep` 确认 `tools/ test/ src/` 无残留（仅 README/suite note/历史工单作事实说明提及 M4） |
| `test/qualitySuite.test.mjs`（新，20 例） | 离线守门（假 provider/假 fetch）：仓库 suite 自校验、配置校验与加载错误码、选检测项、模型/effort 优先级与 `QUALITY_MODEL_MISSING`（断言错误文案不含 minimax-m4）、两种 profile 凭据来源与缺项报错、`createProvider` body（effort 空不发字段）/headers/HTTP 错误/空回复、askJson 重试与 reasoning 抠 JSON、dimensions/pairwise/ai-pattern 纯函数与 run、suite.runCheck/RunChecks 独立性、evaluateGate 规则优先级/跌分/新增禁旗/enforce advisory 与违规/确定性-only 不误报缺均分、CLI 烟测（list-checks 与 gate 退出码 0/1） |
| `README.md` / `baseline.json` note（改写） | 套件结构、检测项表、provider 两档案、无默认模型口径、用法与参数、去 AI 味显式步骤、`gate.checkRules` 语义；基线说明改为「当时 minimax-m4 是临时测试选型，不是项目级验证规范；换裁判复评旧分数不是同一把尺子」 |

## 验收记录

| 项 | 结果 |
|---|---|
| `node --test test/qualitySuite.test.mjs` | **20 例 / 20 过 / 0 挂** |
| 相关定向测试（workflowSpec＋workflowRunner＋skills＋skillsReviewPhase＋qualitySuite） | **102 例 / 102 过** |
| `npm test` 全量 | **1642 例 / 1639 过 / 0 挂 / 3 skipped**（新增 `qualitySuite` 20 例；测试文件 196→197） |
| `node tools/number-anchors.mjs --check` | ✓（1642 例／门禁 35／端点 167／测试文件 197） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警**（S5.4 凭据模式：修掉测试固件里 ≥8 字符的假密钥字面量后 0 命中） |
| `arch-stats --check` / `api-doc --check` / `arch-map --check` / `branch/policy` | ✓ / ✓ / ✓ / ✓ |
| 套件 CLI 烟测 | `run.mjs list-checks` 列出 3 项（dimensions provider / ai-pattern no-provider / pairwise provider）；`score --checks ai-pattern` 不传模型可跑（jia-yan 正文 1969 字：套词 0、直陈 0、句长CV 0.617、段长CV 0.641、无旗标）；`score --checks dimensions` 不传模型报 `QUALITY_MODEL_MISSING`（不悄悄用任何默认模型）；`gate.mjs --candidate tmp/quality-lab/eval-final.json` 8/8 通过 |

## 遗留 / 未做（如实登记）

- **未用新套件重跑 8 例真跑**：本轮只做架构重构、显式步骤接入与离线守门；新基线需在选定裁判模型后跑 `eval.mjs --model <模型>` 再人工确认回写。`baseline.json` 的 7 例分数仍来自 OS-312 那轮的 `minimax-m4` 临时选型。
- **`ai-pattern` 尚未启用拦截**：`gate.checkRules['ai-pattern'].enforce=false` 先只报建议；阈值（套词 ≥2.5‰、直陈 ≥4‰、句长 CV ≤0.22、排比 ≥2‰、升华 ≥1）是初始值，需实测校准。
- **`tuan-gou` 仍 `pendingBaseline`**（内容精度问题，留 OS-313）。

## 补记 · 2026-12-16 真跑两例（作者口径：只跑两例、只看质量）

按作者「跑两个测试用例即可，我依然只关注质量，而不是任何其他规则束缚的指标」：用接入显式步骤后的默认工作流（`run-case.mjs <id> --tag q314`）隔离真跑前两例，**不跑裁判分与回归门，只读稿**。

| 案例 | 轮次 | 用时 | 产出 | 改稿轮字数 |
|---|---|---|---|---|
| 家宴对账 `jia-yan` | `20261216034240-jia-yan-q314` | 19m28s | 2231 字符（汉字 1867） | 草稿 2031 → 终稿 2229 |
| 复诊 `fu-zhen` | `20261216034241-fu-zhen-q314` | 15m19s | 2247 字符（汉字 1872） | 草稿 2098 → 终稿 2244 |

- **生效证据**：两份透明交付包里写手系统提示均含 `# 去 AI 味写作` 节选与改写后的工作方式第 3 条（改稿轮含去 AI 味自检）；写手技能清单均为 `story-master-writer` / `artistic-revision` / `de-ai-writing`。
- **两例新正文**落仓外 `output/samples/q314-2cases-2026-12-16.md`，对照旧终稿 `output/samples/aql-8cases-2026-12-15.md`。
- **读稿结论**：
  - **家宴对账 优于旧终稿**：开场寒暄（大舅家孩子、姨父的腰）、水渍、「同一双筷子，同一个位置，我那时也说了行」、结尾「水是凉的，我没去调」——有温度、不靠形容词，叙述者开始有声音。残留问题：改稿轮把「妈伸出去夹菜的手停在半路」同一动作在两节里各写一遍；「鱼腹上那块最嫩的肉还空在那儿」与第 1 节已夹进碗里相抵；二姨到第 2 节才无交代出现（拍表只写「亲戚」），若她是姨表弟之母「哪所学校」的问法不合亲属逻辑；「按」类手势词仍密，「鱼眼」4 次、「牛奶」5 次复现偏机械。
  - **复诊 句子更活但事实链出现硬伤**：打错字退格重敲、只摘一只手套、程母半句「当年我是为……」被儿子一眼顶回都写得活；但核心账目自相矛盾——前文「那三万是程砚的母亲垫的：卡是她的……签字也是她签的」，后文许知意却说「住院费是你垫的。卡还你」；「今天办完，明天我退号」与同一场结尾「号我退掉了」相抵；「门内一侧靠墙坐着一个背影」此后再无交代；结尾「影子在身后拉长」回到套语。主编单自己的 rubric 要求「账目逐条能对上」，写手没做到。
- **判断**：显式步骤的收益在句子的活人感；但改稿轮的「扩写」会引入动作复读与事实漂移，且清单式去 AI 味救不了事实链。若继续，读稿必查项应是「账目/亲属/时间线自洽」，不是再加修辞清单。
