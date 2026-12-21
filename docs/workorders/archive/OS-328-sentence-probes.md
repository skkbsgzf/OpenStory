# OS-328 · 句式优化落地：三类句式硬伤加确定性读数并点名原句（2026-12-21）

**状态：已验收**（2026-12-21，主 agent 自验；验收面 `agentic`）

> 作者口径（2026-12-21）：写出来的句式很奇怪——很多非人类的独立动词、省略主谓宾的情况、短句拼接，没有真实拦住。
> 约束不变：只观察、点名原句，不设文学硬闸；改不改、怎么改归写手与主编（守「不设文学硬闸」与「指标一旦当闸就会被凑」的教训）。

## 1. 做了什么

### 1.1 共享读数 `sentenceProbe`（`src/protocol/textProbes.mjs`）

纯函数、零 I/O；三类读数全部返回**原句**，不返回 `ok/pass`：

| 读数 | 抓什么 | 判定口径（宁准勿滥，逐句可核对） |
|---|---|---|
| `subjectless` 无主语短句 | 句首直接上谓语、省掉了主谓 | 整句 ≤18 汉字、首小句 ≤8 汉字；句首（剥掉再/又/才/就…等副词后）是动作动词，或「往/朝…＋动作」方向短语、或「连人带…」；首小句与前 12 字内没有「我/你/他/她/它」等代词；排除「…的是/的人/的话」名词化判断句、「说完/又说/接话」这类承接语、以及「抹布/落日/说法/笑声」等动词起头的名词 |
| `abstractAgent` 非人主语＋动作动词 | 抽象名词/身体部位自己做人的动作 | 小句以抽象名词或身体部位起头（沉默/安静/空气/声音/目光/眼神/眼睛/指甲/脚步/纸声/接缝/断口/一句话/两个字/膝盖/嘴角…，允许「喉咙里/心里…」处所前缀与 ≤4 字短修饰），紧接有生动作动词（落/砸/劈/撞/抵/踩/涌/上来/挪/压/伸…）；「声音压得很低」这类常用说法不报 |
| `chopChain` 短句拼接 | 一串碎小句连着往下砸 | 一句里连着 ≥4 个 ≤6 汉字的碎小句、且 ≥3 句是谓语起头（无主语）；或一段里连着 ≥3 个 ≤8 汉字的非对白短句 |

**按句切分不切进引号**：`splitSentences` 跟踪引号深度，右侧引号紧跟句末标点时在右引号后断句（旧版按 `。！？` 直接 split 会把「”回头叫…」切成句首假象）。

### 1.2 接进可读性 lint 与改稿链路

- `readabilityLint`（`src/host/workflowAgents.mjs`）在原有 antecedent / fragments / quotes 之外追加三类 warning（`subjectless` 计数 ≥2 才报；`abstractAgent`、`chopChain` ≥1 即报），每条消息**引用原句**（截 24–30 字、最多 3 例），并给出可执行方向（补回主语／把动作还给具体的人／并成一句完整的话）；返回值多带 `sentence` 原始读数。
- `check_draft` 工具结果自动带 `lint.warnings` 与 `lint.sentence`；工具描述写明 `sentence` 三读数。
- **改稿轮回执**（`workflowRunner`）在「可读性 lint」行下新增「句式点名」一行：被点名的原句逐一处理（补主语／把动作还给人／并句），没点名就不动；仍写明「只作观察，不是必须凑的指标」。
- **主编读稿回批**新增「自动句式读数」一行：把点名原句交给主编，读着碍口就在批注里引用原句点名改法，读着成立就不必硬改（仍只批注、不重写）。
- **写手 system 第 2/3 条、S4.8 主编单提示、S5 提示词**：S4.8 要求 note 写完整主谓句（具体的人做主语、动作落在人身上，不让抽象名词/身体部位做人的动作）；写手改稿轮与 S5 提示词点明三类句式与处理方式。
- **透明件**（`workflowAgents.buildTransparencyMarkdown`）：终稿可读性 lint 的「通过」口径补上「句式无点名」；未通过时逐条列出点名的原句。
- 相关协议说明 `src/protocol/README.md` 的 `textProbes.mjs` 条目同步。

## 2. 校准（真跑语料，只观察不误报）

用 6 份已成稿（家宴 OS-326、k1–k4、断剑 deep1）与 OS-308 的「正常叙述」正例跑 `sentenceProbe`：

| 稿件 | subjectless | abstractAgent | chopChain | 典型点名 |
|---|---|---|---|---|
| 家宴（OS-326） | 1 | 0 | 0 | 仅「翻到第三页，夹着对折的借条，纸边发毛」1 处，低于告警线（≥2）不报 |
| k1 哑妹 | 4 | 3 | 1 | 「蹲下，摘，抖掉根上的土，码进篮子；再蹲下」「脚步踩得实」「声音劈着出去」「膝盖先撞在石头上」 |
| k2 末世 | 1 | 0 | 0 | 低于告警线不报 |
| k3 断剑（初版） | 3 | 2 | 0 | 「往前半步」「说得慢」「指甲抵进掌心」「喉咙里一句话上来了」 |
| k3 断剑 deep1 | 1 | 3 | 0 | 「这一眼落得实」「眼睛落在她头顶…」「眼睛挪到那三个字旁边」 |
| k4 无限流 | 7 | 0 | 0 | 「转身走」「看了两秒」「坐下翻手机」等 |
| OS-308 正常正例 | 0 | 0 | 0 | 无误报（`clean.ok === true`） |

调校中压掉的误报：手/指头＋压/停（「手指压住一个角」是正常写法，已从抽象主语表去掉手部）、「白气先进门」「热气往上走」、「声音压得很低」、「说完我就闭了嘴」（含代词即视为有主语）、引号内对白与引号后残句、冒号后列举清单（「除名，下外山…」不算短句拼接）。

## 3. 真跑（句式优化后成稿）

- 命令：`node tmp/os326-creative/run.mjs --prompt k3-sword --tag os328 --params '{"person":"third-limited","seriousness":40,"divergence":90,"restraint":35,"pace":70}'`（与 OS-327 deep1 同题同参数，便于对照）。
- **被 provider 额度挡住，未产出新成稿**：2026-12-21 08:17–08:38 连续 6 次尝试，前 4 次为过程失败（S0.5 JSON 不可解析／S1 后 agent 超轮数／S3.5 后 HTTP 429），最后 2 次一开始就 429。
  直连诊断（带 `x-opencode-session`，仅取响应头与错误体）确认：`HTTP 429`，`retry-after: 415134`，错误体为
  `GoUsageLimitError: OpenCode Go usage limit reached (monthly, resets in 4d 19h)`，提示需 owner 在 console 开启 Use balance。
  → 新成稿待额度恢复／换可用 provider 后重跑回填；本次未改 provider 配置、未换模型（尊重作者对用哪个模型的指定权）。
- **新读数在旧稿上的点名效果（可先核对）**：
  - `k3-sword-deep1`（OS-327 断剑稿，2343 字）：`subjectless 1 / abstractAgent 3 / chopChain 0`；`readabilityLint` 点名
    「这一眼落得实」（这一眼＋落得）、「眼睛落在她头顶…」（眼睛＋落在）、「眼睛挪到那三个字旁边」（眼睛＋挪）。
  - `k3-sword`（OS-326 初版断剑稿）：`subjectless 3 / abstractAgent 2`；点名「往前半步。」「说得慢。」「劈到半捆，天开始暗。」
    「指甲抵进掌心。」（指甲＋抵）「喉咙里一句话上来了，我又咽回去。」（喉咙里一句话＋上来）。
  - 说明新读数确实能抓住作者指出的句式硬伤，并把原句送进改稿回执；但**「改写后是否真的变好」尚未经过新真跑验证**。

## 4. 验证

- 单测：`test/workflowRunner.test.mjs` 新增 OS-328 两例——
  ① `sentenceProbe`＋`readabilityLint` 三类分别出 code、消息点名原句、无 `pass/ok` 字段、正常叙述零误报；
  ② 端到端：写手草稿含三类硬伤，`check_draft` 结果带 `lint.sentence` 与原句，改稿回执出现「句式点名」并引用原句，草稿原样交回也不打回（`attempts=1`、`passed`）。
- 全量：见 §5 与看板数字锚。

## 3.1 切到 DeepSeek 官方接口（deepseek-flash）后的截断问题与修复（2026-12-21 下午）

作者提供官方 key（模型 V4.1-Flash，接口模型 id `deepseek-flash`）后切 provider 配置重跑，首跑仍在 S0.5 失败：

- **现象**：S0.5 报「模型没有返回可解析的 JSON」；S0 首试同样截断（2229 字断在句中）。临时加环境变量 `OS_DEBUG_RAW` 把 `callStage` 原文落盘诊断，确认每条被截断的 JSON 都断在半句——`deepseek-flash` 官方接口默认 `reasoning_effort: high`，**思考 token 占满 `max_tokens`（非主编段基线 4000）**，`finish_reason=length`，而旧代码对「有内容但被截断」无任何识别，半截 JSON 直接被当作正常交卷。
- **修复**（`providerTasks.mjs`＋`handlers/workflow.mjs`＋`workflowRunner.mjs`）：
  1. `runTextOnce` 读 `choices[0].finish_reason`；`finish_reason === 'length'` 且非工具调用时抛 `PROVIDER_TRUNCATED_RESULT`（附「content N 字」），不再把截断内容当正常结果。
  2. `workflow.mjs` 的 LLM 回退与 `agentComplete` 两个重试循环：`PROVIDER_EMPTY_RESULT` 与 `PROVIDER_TRUNCATED_RESULT` 都翻倍额度重试（4000→8000→16000），进度日志区分「输出被额度截断」与「思考吃满额度」。
  3. `workflowRunner` 非主编、非分拍段的 `maxTokens` 基线 4000 → 8000（与分拍段同档）；回退 LLM 路径同改。主编段 12000、分拍段 8000 不变。
  4. 新增 `test/providerTasks.test.mjs` 两例：`finish_reason=length` 报 `PROVIDER_TRUNCATED_RESULT`；`stop` 正常返回、空内容仍报 `PROVIDER_EMPTY_RESULT`。
- **重跑结果（`k3-sword-os328i-20261221090827`）**：**done**，10.5 分钟，正文 **2683 字**（2 节）；段耗时 S0 33s／S0.5 37.9s／S4 63s／S4.8 169.8s／S5 257.1s；写手 2 节／23 轮／22 次工具调用；改稿 2/2、主编回批 6 条/改 2 节；审计问题 0。
  - 句式读数：两节终稿 `subjectless 0 / abstractAgent 0 / chopChain 0`；第一节 `revisedAfterCheck=true`（草稿经改稿回执后重写）。
  - 分岔：S0.5 摆出 **10 条走向**（A–J，发散 90）并选中 A「换主角身份（器库磨剑三年的借调外门何瑛）」，理由与逐条落选原因进了透明件最前；透明件题名取到《庚字七号》。
  - 逐节温度：S5 两节 1.37 / 1.37（第三人称限知、严肃 40、发散 90、克制 35、推进 70）。
  - 本轮同时修掉透明件「工具归属 写手：[object Object]」：`buildTransparencyMarkdown` 兼容告警对象 `{code,tool,message}` 与字符串两种形态。
- **未变的口径**：`OS_DEBUG_RAW` 诊断改动已撤回，不入代码。

## 5. 真跑结果与全量数字

- 全量单测：**1732 例 / 1728 过 / 3 跳过 / 0 挂**（新增 `test/providerTasks.test.mjs` 2 例）；`node tools/acceptance/acceptance.mjs`：35 过 / 0 挂 / 0 警（`arch:stats` 回写后）。
- 新真跑：**完成**，见 §3.1（`k3-sword-os328i-20261221090827`，2683 字，句式读数全 0、改稿 2/2）；2026-12-21 的失败目录 `tmp/os326-creative/runs/k3-sword-os328*-*` 留在本地不入库。
- 对照 deep1（OS-327，2343 字，`subjectless 1 / abstractAgent 3`）：新稿在更长的篇幅里三类读数均为 0，且改稿回执确实触发（第一节 `revisedAfterCheck`）。

## 6. 未做 / 余留

- 抽象主语/动词词表是确定性词表，不是句法分析器：词表外的拟人写法抓不到、边界句靠阈值与「只观察」兜底；**不做文学硬闸**（作者口径不变）。
- 仅断剑一题真跑验证句式优化；长稿多节的句式是否稳定、低发散参数对照、其他题（末世/无限流等）仍待后续。
- `deepseek-flash` 默认思考档 high，非主编段 8000 基线是本次实测够用的一档；更长 JSON 产出（如更多分岔、多节）仍可能触发截断重试，届时看日志「输出被额度截断」。
