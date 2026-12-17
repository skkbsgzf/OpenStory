# OS-307 · 拆掉句式长短枷锁：文学需求优先于文风读数

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 32080e9；拆掉句式长短枷锁，文学需求优先于文风读数）
日期：2026-12-15。分支：`develop`。来源：作者 2026-12-15 对 OS-306 真跑稿的反馈——

> 「这轮的优化不是很明显，似乎反而暴露了一些已有的机制缺陷。首先我不理解的是为啥断句全部限制成了短而碎的句子，
> 读起来很费劲——**我从未要求过任何跟句式、长短相关的要求，大部分都是你自己给自己定的枷锁**。
> 其次……新版本深度文学化的描写在跟句长的约束打架，明明一个描写能搞定的事情，拆成了三五个句子去琐碎的描写，
> ai 味道很重。**这个对应了你反馈，需要我裁定的那个问题的答案**。」

对应裁定的问题（OS-306 结尾）：文学需求与文风包限值冲突时谁优先 → **文学需求优先**；
文风限值（句均/短句占比/段均/对话占比）只当写后读数，不是写作指令，更不能逼着拆句。

## 根因（不是模型爱写碎句，是四处机制在逼它拆）

| # | 位置 | 原来怎么写 | 后果 |
|---|---|---|---|
| 1 | `src/host/workflowRunner.mjs` `sectionBrief` | 每节分节指令末尾追加「正文段落要短：一段最多两句、一段不超过 40 字；长句拆开，句号多、逗号少。」 | 每写完 18 节都被强制压成 ≤40 字短段、≤2 句 |
| 2 | `src/modules/craft/defaultWorkflow.mjs` S5 提示词 | 旧「默认段落要短，一段最多两句；长句拆开」；OS-306 只补了「深入可放长写密、留白只留短句」，仍以短段为默认 | 深入描写也先被要求拆成短句，节奏单只能局部豁免 |
| 3 | `src/modules/craft/workflow.mjs` `formScore('S5')`＋`DEFAULT_THRESHOLDS` | 形式分给 `avgPara`／`avgSentence`／`dialogueRatio`／`ellipsis` 打分，不达标写 notes；`runOneStage` 拿 `notes` 作「上一轮的问题，这次修掉」重试 | 长句/长段即使写得好也触发重试，被提示「句均 X（目标 11–22）」「段均 X（目标 11–25）」 |
| 4 | `src/modules/craft/workflow.mjs` `craftScore('S5')` reference 分支 | `usedRatio*25 + (1-copyRatio)*15 + styleOk*60`，`styleOk` 含 `shortRatio≥40`／`paraAvg≤28`／`avgSentence 13–26`／`dialogueRatio 22–38` | 文风指纹实质成了 S5 60% 合规分，和「深入描写可长句」的文学需求直接打架 |
| 5 | `src/modules/prose/render.mjs` `promptOf` | 把 `style.limits` 逐条 `- 句均 13–26 / - 短句占比 ≥40% / - 段均 ≤28` 当写作提示列出 | 写手把读数当硬性写作命令，按指标拆句凑数 |

## 施工（OS-307）

| 面 | 改动 | 文件 |
|---|---|---|
| 分节指令 | 删掉整句「正文段落要短…长句拆开，句号多、逗号少」；只保留节号/拍区间/字数/承接/小节号格式 | `src/host/workflowRunner.mjs` |
| 默认 S5 提示词 | 去掉所有句长/段长规定；改为「节奏单标『深入』的拍把物象写透，标『留白』的拍用动作收住；详略与镜头按节奏单来」 | `src/modules/craft/defaultWorkflow.mjs` |
| S4.8 深入写法 | 明说「一处意象可以一句长句写完、不必拆碎」 | `src/modules/craft/defaultWorkflow.mjs` |
| 形式分 | `formScore('S5')` 只算完成度：`words*0.7 + sections*0.3`（字数、小节数），不再打分也不再提示句长/段长/对话占比/省略号；`DEFAULT_THRESHOLDS` 删掉 `avgParaMin/Max`、`dialogueRatioMin/Max`、`avgSentenceMin/Max`、`ellipsisPer1000Min/Max` 8 个键；`textMetrics` 保留作读数 | `src/modules/craft/workflow.mjs` |
| craft 分 | reference 下改 `usedRatio*60 + (1-copyRatio)*40`，`styleOk` 不再乘分（读数在 `check.style[]`）；`lock` 旧口径 `coverage*60+styleOk*40` 逐字保留 | `src/modules/craft/workflow.mjs` |
| 渲染提示词 | reference 的文风块只留风格名＋「按这个风格语感写；风格指纹是写完后 check 的读数参考，不是写作指令——不要求凑句长、段长、短句占比或对话占比，句式与段落随内容与节奏走」；数字限值只留在 `contract.style.limits` 供 `checkRender` 读数，**不进提示词**；`lock` 保留旧数字列表。`literaryBlock` 加「与文风读数冲突时以文学需求为准：一处描写能用一句写完就一句写完，不许为凑句长、段长、短句占比或对话占比拆句、改节奏」 | `src/modules/prose/render.mjs` |
| 复核报告 | reference 下 style 偏离 notes 追加「文学需求优先，不拿句长/段长数字拆句」；失败判据不变（仍只有可疑新造金额） | `src/modules/prose/render.mjs` |
| MCP／文档 | `openstory_prose_render` 描述与 `docs/mcp/novel.md` 改口径：文风限值只做写后读数、与 `literary` 冲突时文学需求优先 | `src/host/mcp.mjs`／`docs/mcp/novel.md` |
| 用例 | `proseRender` +1（文风限值不进提示词、literary 优先、lock 保留）；`craftWorkflow` +2（S5 形式分不盯句长段长／reference 不按文风读数扣分）；`workflowRunner` +1（默认 S5 提示词无短句枷锁、数字限值不进提示词）；更新 `proseRender`／`proseRenderEndpoint` 中「句均要进提示」旧断言；`workflowRunner` 的 OS-304／OS-306 两例加 `maxAttempts:1`（它们测注入内容，不为形式分重试买单） | `test/proseRender.test.mjs`／`test/craftWorkflow.test.mjs`／`test/workflowRunner.test.mjs`／`test/proseRenderEndpoint.test.mjs` |

## 验收记录

### ① 门禁

| 门禁 | 结果 |
|---|---|
| `npm test` | **1592 例 / 1589 过 / 0 挂 / 3 skipped**（并行下 `dshBridge` 十六例里偶发 1 挂，单独复跑 16/16，属既有抖动） |
| `node tools/acceptance/acceptance.mjs` | **35 过 / 0 挂 / 0 警** |
| `node tools/arch-stats.mjs --check` | ✓（ARCHITECTURE.md 生成段 53 行数据一致） |
| `node tools/api-doc/build.mjs --check` | ✓（167 端点 / 23 模块） |
| `node tools/arch-map/build.mjs --check` | ✓ |
| `node tools/branch/policy.mjs` | ✓ |
| `node tools/number-anchors.mjs --check` | ✓（1592 例 / 门禁 35 / 端点 167 / app.js 9,240 行） |

### ② 真跑对照（隔离 daemon＋真 provider `deepseek-v4.1-flash`）

脚本 `tmp/os307-ab/run.mjs`：临时 `LOCALAPPDATA`（拷本机 provider 配置）＋临时库＋随机端口，不碰 8807 与作者真库。
同一份《家宴对账》6 拍素材、同一文风包 `style-wangbuliao-baiyue`、同一份 `literary`、种子 S4 拍表、S5 分 2 节。
新稿直接取 `DEFAULT_WORKFLOW` 的 S4.8／S5 阶段定义（S5 仅把节数 18→2 对齐基线，去掉依赖 S3.5 的计划兑现注入）。

| 读数 | 旧稿 OS-306（含短句枷锁） | 新稿 OS-307 |
|---|---|---|
| 总字数 `measure.totalChars` | 1281 | 1386 |
| 段落数 | 84 | 30 |
| 段均 `paraAvg` | 15.3 | **46.2** |
| 句均 `avgSentence` | 15.4 | **21.3** |
| 短句占比（≤15 字） | 55.4% | **32.3%** |
| 长句占比（≥50 字） | 0% | 1.5% |
| 对话占比（字符） | 10.8% | 4.9% |
| 逗号/千字 | 68.7 | 80.1 |
| `check.ok`（reference） | true | true |
| `check.readings.usedRatio` / `copyRatio` / `anchorRetention` | 0.83 / 0.17 / 0.46 | 0.67 / 0.17 / 0.45 |
| 文风指纹符合项（写后读数） | 5/6 | 3/6（句均、感叹号、逗号达标；短句占比、对话占比、段均偏离） |
| S5 stageScore（form / craft / total） | 65 / 83 / 81.2 | 30 / 73 / 68.7 |
| 可读性闸 | 3/5 | 3/5 |

**怎么读这张表**：

- 新稿段落数从 84 降到 30、段均 15.3→46.2、句均 15.4→21.3、短句占比 55.4%→32.3%：**碎句/碎段消失**，一处描写不再被拆成三五个短句。
  新稿示例（转场深入拍）：`鱼嘴半张着，腮边一圈白，热气从嘴那儿散得比鱼背上快；眼白是鼓的，灰白里嵌一点黑，看不出朝向。热气散尽了，鱼眼还瞪着灯。`
- 文风指纹 3 项偏离（短句占比、对话占比、段均）正是**被文学需求（多陈述、留白、深入长描写）压过去的**旧写作尺寸；
  按作者裁定现在只进 `check.notes` 读数、不扣 craft 分、不判失败、不触发自修。
- S5 `form` 30 低于旧稿 65 **不是退步**：旧形式分里有 66% 来自段均/句均/对话占比/省略号等风格尺寸（旧公式给长段短句发分，新公式只算字数与小节数）；
  新稿正文 `cjk=1178`，低于本次试验阈值 1600–2000，故字数项为 0，仅小节数拿 30。`craft` 73 与旧 83 的差异来自 `usedRatio`（锚点代理少命中拍 2、6，实际正文写到了鱼与母亲改口）与旧 60% 文风合规分被移除。
- 全文（新旧两稿）见 `tmp/os307-ab/run-20261215075119/report.md`；原始读数 `tmp/os307-ab/run-20261215075119/result.json`。

### ③ 偏离报备

1. **`formScore('S5')` 只剩字数与小节数**：`DEFAULT_THRESHOLDS` 删除原先 8 个风格类阈值键；外部若传入这些旧键会被 `normalizeThresholds` 忽略。`textMetrics` 继续产 `avgSentence/paraAvg/dialogueRatio` 等供读数，不再参与形式分。
2. **`craftScore('S5')` reference 公式改为 `usedRatio*60 + (1-copyRatio)*40`**：文风限值不再乘分；旧公式（`usedRatio*25+(1-copyRatio)*15+styleOk*60`）只留作历史工单记录。`lock` 旧公式不变。
3. **`contract.style.limits` 保留**：契约形状未变，限值仍在，供 `checkRender` 出 `style[]` 读数与面板展示；只是 reference 下不再进提示词。
4. **文学需求优先只落在提示词顺序与打分口径**：没有新增 `rules` 布尔字段（避免破坏旧响应形状）；`literary` 存在时 check 的 `notes` 明写「文学需求优先」。

## 后续（不在本单）

1. 作者盲评新稿正文（`report.md`）是否解决「深度描写被拆碎、AI 味」。
2. 若认可，决定 OS-297～307 何时合 `main`。
3. 文风包限值本身要不要随作者口径改写（目前只降级为读数；`style-wangbuliao-baiyue` 的短句/段均指纹仍留给 `runStyleCheck` 自检使用）。
