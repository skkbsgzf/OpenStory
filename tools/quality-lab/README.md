# quality-lab · 离线艺术质量评测（OS-309 起；OS-310 扩到 8 例＋回归门）

> 只在研发/验收时跑，**不进运行时**。强模型只当裁判，不当写手/改稿工——北极星是「用小模型跑出有艺术气息的高级文章」。

## 为什么需要它

改一句提示词、加一个读数，单次真跑只能看到「这轮好像好一点」。没有离线评测，就无法判断改动是真提升还是运气，更无法防止指标把文章磨平。quality-lab 把「艺术」变成可重复的实验：

- **固定案例（8 例）**：`cases/*.json`（家宴对账 / 年会投屏 / 订婚宴退场 / 复诊 / 团购接龙 / 分家账 / 岗位竞聘 / 老屋夹墙），覆盖 6 个文风包与现言/末世/年代/体制/惊悚题材；各带 S3/S3.5/S4 种子，同一道题可反复跑。
- **固定裁判**：MiniMax M4（本机 OpenStory provider 网关 `minimax-m4`，默认 `reasoning_effort=low` 防陷入长思考；可用 `--model` / `QUALITY_JUDGE_MODEL` 换）。
- **两种口径**：分维绝对分（1–10×5 维）＋ 双序 pairwise（同一对稿正反各问一次，对消位置偏置）。

## 裁判维度（SOTA 的「翻译」而不是抄名字）

| 维度 key | 含义 | SOTA 来源 |
|---|---|---|
| `voice` 人物口吻与潜台词 | 对白去掉标签认不认得出是谁；潜台词；态度是否单色；叙述者有没有声音 | EQ-Bench CW v3：Nuanced Characters / Consistent Voice / Weak Dialogue（负向） |
| `emotion` 情绪落点与感染力 | 情绪是否落在动作/物象而不是直说；克制但有温；转折是否赚来的 | EQ-Bench：Emotionally Engaging / Emotionally Complex / Unearned Transformations（负向） |
| `imagery` 具体感官与意象 | 是否只有视觉；关键物象有没有触觉/气味/温度；意象是否新鲜；母题是否回收 | EQ-Bench：Imagery & Descriptive；Antislop 套喻检测 |
| `prose` 语言质感与节奏 | 长短快慢是否随情绪松紧；是否堆辞藻/紫色散文/过度修辞；是否干瘪 | EQ-Bench：Elegant Prose / Sentences Flow / Purple Prose、Overwrought（负向）；Humanizer「soulless」 |
| `craft` 结构与连贯 | 人称指代、时间线、段落、按拍推进、物证兑现 | EQ-Bench：Adherence / Incongruent Ending（负向） |

负向旗标：`slop`（套词套喻）、`purple`（紫色散文）、`overwrought`（过度煽情）、`telling`（直陈心理/说教）、`dry`（干燥像交代）、`confusion`（混乱）。它们对应运行时 `check_draft.texture` 的确定性读数，离线用来**校准读数有没有资格当提醒**。

## 用法

```bash
# 看案例
node tools/quality-lab/run.mjs list-cases

# 单稿分维打分
node tools/quality-lab/run.mjs score tmp/quality-lab/runs/<x>/lib/正文/001-未命名.md --title "家宴对账"

# 两稿双序对比（A=基线，B=新链路）
node tools/quality-lab/run.mjs compare <baseline.md> <candidate.md> --a-name baseline --b-name aql --title "家宴对账"

# 用当前默认工作流真跑一个案例（隔离临时库/临时端口，不碰 8807 与作者真库）
node tools/quality-lab/run-case.mjs jia-yan --tag aql

# 批量评测（真跑＋裁判打分，汇总 tmp/quality-lab/eval-<tag>.json；全量 8 例耗时较长）
node tools/quality-lab/eval.mjs --tag cand --cases jia-yan,lao-wu

# 回归门（对照 tools/quality-lab/baseline.json：底线、跌幅、新增负向旗标）
node tools/quality-lab/gate.mjs --candidate tmp/quality-lab/eval-cand.json
```

结果落在 `tmp/quality-lab/`（不入库）。真跑使用生产默认工作流里的 S4.8（主编持久会话 high＋文艺技能）与 S5（写手 subagent＋一轮 revise high＋主编读稿回批至多 3 条定点修改），节数按案例 `sections` 覆盖（默认 2 节对齐 6 拍）。

## 怎么用结果做判断

1. **先证伪**：候选稿相对基线稿在双序 pairwise 中不赢（或只在单序赢），就不算提升；不要拿单次满分自嗨。
2. **看分维**：`voice / emotion / imagery / prose / craft` 哪一维没动、哪一维掉了，比总分更能指导下一轮改动。
3. **校准读数**：把运行时 `texture` 的套词/直陈/对话占比与裁判的 `dry / telling / slop` 旗标做对照；相关才保留提醒，不相关就删（指标本身也要被评测）。
4. **遵循度另算**：`result.json` 里 `process.ok`、`director.fields.feel`、`writer.orderAnchored`、`planLanded` 等是流程遵循度，不拿艺术分替代；反之亦然。
5. **改技能/提示词先过回归门**：`eval.mjs` → `gate.mjs`；不通过就不合入。基线（`baseline.json`）只登记已实测案例，新基线要人工确认后才回写，不在改提示词的同一提交里给自己发通行证；未登记基线的案例只查绝对底线并明确标注。
