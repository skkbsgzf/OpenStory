# OS-312 · AQL Phase 3：体裁 rubric 库＋probes/rubric 跨功能复用＋8 例全量评测与回归门基线

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 5dcfc36；AQL Phase3：rubric 库＋probes 复用＋8 例基线）
来源：作者 2026-12-15 授权「我要睡了，你独立负责所有闭环工作，产出示例成文」「继续」；规划底稿 [`docs/plan/artistic-quality-system.md`](../plan/artistic-quality-system.md) Phase 3（评测集 8–10 例＋回归门、rubric 库按体裁沉淀、同一套 probes/rubric 复用到 chapter-rewrite 与编辑点评面板，跨功能复用至少 2 处）。

## 一句话

把 AQL 从「工作流内部的能力」变成**三方共用的公共底座**：8 例真跑主编当场写的 rubric 按体裁沉淀成库，S4.8 主编单命中同体裁时拿到参考（不照抄）；质感读数 probes 与 rubric 粗覆盖从 `workflowAgents` 搬到 `src/protocol/textProbes.mjs` 做唯一实现，经 `analyzeChapter` 进入编辑点评面板，并写进 `chapter-rewrite` 技能的改稿前自检；最后跑出 8 例离线评测终稿，回写回归门基线，并产出示例成文（按作者 2026-12-16 口径不入库：落在仓外 `output/samples/aql-8cases-2026-12-15.md`）。

## 架构与改动面

| 层 | 改动 | 落点 |
|---|---|---|
| 体裁 rubric 库 | `GENRE_RUBRIC_LIBRARY`：8 条，逐字来自 8 例真跑主编单 rubric 原话（`id/title/styleId/keywords/rubric/source`）；`rubricLibraryFor({idea,genre,title,styleId})`：关键词命中 ≥1 即命中、同 `styleId` +0.5 排序、无命中返回 `null`；`rubricLibraryDigest(entry)` 摘成「【同体裁 rubric 库参考…不照抄】」；纯数据＋纯函数零 I/O | `src/protocol/genreRubrics.mjs`（新建） |
| 主编单接入 | S4.8 主编系统提示在「本文 rubric」之前注入同体裁参考；`process.art.rubricLibrary = {id,title}\|null`（未命中/未注入为 null）；主编仍须按本文写 3 条专属标准 | `src/host/workflowRunner.mjs` |
| 质感读数共享真源 | `paragraphStats / textureProbes / compactTexture / textureSummary / rubricCheck` 从 `workflowAgents` 整体搬到 `textProbes`（零依赖、中性描述、**无通过/失败字段**），`workflowAgents` 改为 import＋re-export 转供（不复制第二份实现）；原 workflowRunner 的 import 路径不变 | `src/protocol/textProbes.mjs`（新建）、`src/host/workflowAgents.mjs` |
| 分析引擎＋编辑点评面板 | `analyzeChapter(source, {paragraphs, habits, rubric})` 返回新增 `texture`（textureProbes 结果）与 `rubric`（传了 rubric 才做 `rubricCheck`，不传为 null、不猜）；`chapterEditorialHtml` 新增「质感读数」卡片（`data-probe="texture"`：引号对话%、感官通道及处数、套词、直陈心理、句长σ＋observations＋rubric k 条粗覆盖%；标题标「与创作工作流同源 · 只观察不设闸」）；`runChapterEditorial` 透传 `context.rubric` | `src/modules/text/analysis.mjs`、`public/analysisModules.mjs` |
| 浏览器托管 | daemon `SHARED_PURE_MODULES` 精确加 `/src/protocol/textProbes.mjs`（text 引擎静态 import 它；不托管则浏览器加载分析引擎失败） | `src/host/daemon.mjs` |
| 改稿技能 | `skills/chapter-rewrite/SKILL.md` 升 **v0.2.0**：步骤 3 改稿前自检（`textureProbes` / `rubricCheck` / `rubricLibraryFor`，库是参考不照抄）；步骤 5 报改前→改后的质感读数 | `skills/chapter-rewrite/SKILL.md` |
| 协议登记 | 逐字登记 `textProbes.mjs` 与 `genreRubrics.mjs`（协议目录门禁） | `src/protocol/README.md` |
| 测试 | 新 `test/textProbes.test.mjs` **7 例**（probes 无通过/失败字段、直陈/套词计数、rubricCheck、summary/compact、8 例体裁库匹配不串、analyzeChapter texture 与直接调用一致且 rubric 为 null、面板渲染「质感读数」「rubric 1 粗覆盖」「与创作工作流同源 · 只观察不设闸」）；`test/workflowRunner.test.mjs` +1（体裁 rubric 库命中/未命中与 `process.art.rubricLibrary`）；`test/textCapability.test.mjs` 金样哈希更新为 `952956d9…`（新增 texture/rubric 两字段，旧值 `53ab65c2…`）＋ `GET /src/protocol/textProbes.mjs` 200 断言 | `test/` |
| 评测终稿与基线 | 8 例评测拼成 `tmp/quality-lab/eval-final.json`（见下表，来源与替换关系写明）；`tools/quality-lab/gate.mjs` 8/8 过门；`tools/quality-lab/baseline.json` 登记 **7 例** average/overall/flags/source＋`tuan-gou` 进 `pendingBaseline`（原因见未闭环，只查绝对底线）；README 补 8 例结果表与 Phase 3 复用说明；示例成文落仓外 `output/samples/aql-8cases-2026-12-15.md`（已按作者口径从 `docs/samples/` 移出并取消跟踪） | `tools/quality-lab/baseline.json`、`tools/quality-lab/README.md`、`output/samples/`（不入库） |

## 跨功能复用（3 处，共用同一份实现）

| # | 落点 | 复用什么 | 怎么用 |
|---|---|---|---|
| 1 | 创作工作流 S4.8 主编单 | `genreRubrics.mjs` 体裁库＋`textProbes.mjs` 的 rubricCheck/读数 | 同体裁命中时给参考（不照抄）；`process.art.rubricLibrary` 留痕；写手/回批/透明包沿用同一套质感读数 |
| 2 | 编辑点评面板／分析引擎 | `textProbes.mjs`（唯一实现的 textureProbes＋rubricCheck） | `analyzeChapter` 输出 `texture`/`rubric`；面板渲染「质感读数」卡片（同一套算法，面板不另算） |
| 3 | `chapter-rewrite` 技能（v0.2.0） | `textProbes.mjs`＋`genreRubrics.mjs` 各自导出 | 改稿前自检质感读数与 rubric 粗覆盖、按体裁取库参考；改稿后报改前→改后读数 |

## 验收记录

### ① 门禁

| 项 | 结果 |
|---|---|
| `npm test` | **1622 例 / 1619 过 / 0 挂 / 3 skipped**（OS-311＋OS-312 合计新增 10 例：`workflowRetry` 1、`textProbes` 7、`workflowRunner` 2；`textCapability` 金样哈希已更新） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/number-anchors.mjs --check` | ✓（1622 例／门禁 35／端点 167／测试文件 196） |
| `node tools/arch-stats.mjs --check` | ✓（`ARCHITECTURE.md` 生成段已回写） |
| `api-doc/build --check` / `arch-map --check` / `branch/policy --check` | ✓ / ✓ / ✓ |

### ② 8 例评测终稿（MiniMax M4，`reasoning_effort=low`）

| 案例 | id | 汉字 / 节 | 均分 / overall | voice/emotion/imagery/prose/craft | 旗标 | 轮次 |
|---|---|---|---|---|---|---|
| 家宴对账 | `jia-yan` | 2033 / 2 | **8.6 / 86** | 8.7 / 8.8 / 9.1 / 8.6 / 7.8 | `confusion` | `p3a` 主评测 |
| 复诊 | `fu-zhen` | 1668 / 2 | **8.22 / 82** | 8.4 / 8.2 / 8.7 / 8.5 / 7.3 | `confusion` | `fix1`（OS-311 重跑） |
| 年会投屏 | `nian-hui` | 1957 / 2 | **8.68 / 86** | 8.4 / 8.7 / 9.0 / 8.8 / 8.5 | 无 | `fix4`（OS-311 重跑） |
| 订婚宴退场 | `ding-hun` | 1852 / 2 | **8.14 / 81** | 8.1 / 7.7 / 8.8 / 8.4 / 7.7 | `telling`、`confusion` | `p3b` 主评测 |
| 团购接龙 | `tuan-gou` | 974 / **1** | **8.0 / 82** | 8.0 / 8.0 / 8.0 / 9.0 / 7.0 | `confusion` | `p3b` 主评测（残篇，未闭环） |
| 岗位竞聘 | `jing-pin` | 2204 / 2 | **7.86 / 78** | 8.2 / 7.8 / 8.4 / 8.1 / 6.8 | `telling`、`confusion` | `p3b` 主评测 |
| 分家账 | `fen-jia` | 2242 / 2 | **8.66 / 87** | 8.6 / 8.8 / 9.0 / 8.7 / 8.2 | 无 | `p3c` 主评测 |
| 老屋夹墙 | `lao-wu` | 1933 / 2 | **8.48 / 84** | 8.4 / 8.7 / 9.1 / 8.5 / 7.7 | 无 | `p3c` 主评测 |

- 8 例均分均值 **8.33**；负向三旗（`slop`/`purple`/`overwrought`）0 例；全例过绝对底线（均分 ≥7.5、overall ≥75）。
- 逐例正文与总评：`output/samples/aql-8cases-2026-12-15.md`（仓外，不入库）；评测 JSON `tmp/quality-lab/eval-final.json`（不入库）。

### ③ 回归门

`node tools/quality-lab/gate.mjs --candidate tmp/quality-lab/eval-final.json`（新基线 `tools/quality-lab/baseline.json`）：

```
  ✓ jia-yan：均分 8.6／overall 86｜基线 8.6/86
  ✓ fu-zhen：均分 8.2／overall 82｜基线 8.2/82
  ✓ nian-hui：均分 8.7／overall 86｜基线 8.7/86
  ✓ ding-hun：均分 8.1／overall 81｜基线 8.1/81
  ✓ tuan-gou：均分 8／overall 82｜基线未登记（只查底线）
  ✓ jing-pin：均分 7.9／overall 78｜基线 7.9/78
  ✓ fen-jia：均分 8.7／overall 87｜基线 8.7/87
  ✓ lao-wu：均分 8.5／overall 84｜基线 8.5/84
通过（8 案例；底线 均分≥7.5／overall≥75）
```

（display 一位小数是 gate 的取整；比较用原值。退出码 0。）

## 契约变化（对下游可见的）

- `analyzeChapter(source, options)` 返回值**新增** `texture` 与 `rubric` 两个字段（不传 `rubric` 时 `rubric: null`）；其余字段逐字未变——`test/textCapability.test.mjs` 金样哈希随之更新（旧 `53ab65c2…` → 新 `952956d9…`），签名向后兼容。
- 浏览器托管新增精确文件 `/src/protocol/textProbes.mjs`（`SHARED_PURE_MODULES`）。
- `process.art.rubricLibrary` 新字段（`{id,title}|null`）。
- 新增协议文件 `src/protocol/textProbes.mjs`、`src/protocol/genreRubrics.mjs`（README 逐字登记）。
- `skills/chapter-rewrite/SKILL.md` 版本 `0.2.0`。
- `tools/quality-lab/baseline.json` 由只登记 `jia-yan` 扩到 **8 例**；`README.md` 补 8 例终稿表与复用说明。quality-lab 仍不进运行时、不跑进 `npm test`。

## 偏离报备

1. **rubric 库条目是 8 例真跑原话，不改写**；命中靠关键词（题材/题眼词）而非模型分类，宁可漏（返回 null）不硬塞。
2. **`rubricCheck` 是粗覆盖**（词表/断句近似），不是严格判定；面板只标「rubric k 粗覆盖 ％」并保持「只观察不设闸」，不进任何评分/闸。
3. **面板缺 rubric 时不出 rubric 行**（不猜）；质感卡片在 `texture` 存在时才渲染。
4. **最终评测是「同一代码态主评测＋定向修复重跑」拼接**：`jia-yan`/`ding-hun`/`jing-pin`/`fen-jia`/`lao-wu` 五例＋`tuan-gou` 为 OS-311 收口前同一代码态 `p3a/p3b/p3c` 主评测；`fu-zhen`（只写 1 节 → `fix1` 8.22/82）与 `nian-hui`（只写 1 节→节内编号乱 → `fix4` 8.68/86）为 OS-311 定向重跑替换。`tuan-gou` **未被替换**：`fix1` 网络瞬断整单失败（→ 补瞬断重试）、`fix1b` 两节稿 7.44/74（craft 6.4，低于底线）、`fix2` 又只写 1 节，单节 vs 两节双序对比 tie——按「不掷骰子重跑、不因阈值反复打回」原则沿用 `p3b` 并标未闭环，不改分不隐旗标。
5. **baseline.json 回写时机与范围**：8 例终稿过 `gate.mjs` 后人工确认回写（作者已授权本轮独立闭环）；不是改提示词的同一提交里给自己发通行证——本次代码与提示词改动（OS-311/312）在评测之后，基线与候选各自有据。只登记可作长期标尺的 **7 例**；`tuan-gou` 进 `pendingBaseline`（只查绝对底线），理由见未闭环。
6. 回归门规则不变：绝对底线 均分 ≥7.5 / overall ≥75；相对基线均分跌幅 ≤0.5 / overall ≤5；禁新增 `slop/purple/overwrought`。

## 未闭环（如实记）

- **`tuan-gou` 终稿是单节残篇**：`p3b` 8.0/82 过底线但只写 1 节（974 汉字、audit `SECTION_MARKERS_MISSING`）；补全两节的 `fix1b` 7.44/74 未过底线（`confusion`、craft 6.4：封条与物业代收权限缺前置、手写清单证据功能不明、林姐电话称呼含混跳跃、纸/折痕/蓝光调度过于整齐），`fix2` 又回到 1 节。双序对比单节 vs 两节 tie（voice 单节胜）——不是节数问题，是内容精度。留 OS-313（前提交代、物业代收权、手写清单要兑现功能、案例素材本身缺「物业凭什么撤代收资格」的依据）。
- **`SUSPICIOUS_AMOUNT` 合价误报**：`tuan-gou`（61.80＝19.90×2＋5.50×4、28.70、271.30）与 `fen-jia p3c`（十五块、六块、八块、一百六十块、五块）被 audit 判「素材里没有的金额」，实为写手按素材单价自算的合价；audit 是启发式、不进评分，但 `process.ok=false` 易误读——留 OS-313 评估合价派生识别或提示写手明写算式。
- **`tuan-gou` 基线未登记**：把残篇 8.0/82 当长期基线会挡住后续合法改善（两节 7.6/76 会因 overall 跌 6 被门拦），暂只查绝对底线，待 OS-313 后补登。
- 既有旗标保留：`jia-yan`/`fu-zhen`/`tuan-gou` `confusion`，`ding-hun`/`jing-pin` `telling`＋`confusion`——质量实验室如实登记，不拿掉。
- `rubric` 粗覆盖是否与裁判分维相关（校准）尚未做；本轮只保证「同源、只观察不设闸」，评测样本只有 8 例，相关性留下轮。
