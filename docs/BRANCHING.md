# 分支与仓库治理（作者 2026-12-08 定）

> 这份文件回答两个问题：**哪份文档该放哪条线**，以及**本地与线上各要守什么规矩**。
> 机械面由门禁 `S0.3` 与 `npm run branch:check` 把关（真源 `tools/branch/layout.mjs`，改清单要同步本文表格）。

## 一、两个分支按「读者」分工

| 分支 | 读者 | 放什么 | 不放什么 |
|---|---|---|---|
| `main`（默认分支） | 用产品的人 | 已验收的特性、特性目录、特性路线图、使用手册、架构与协议、门禁与实测数字 | **任何施工面**：工单、缺陷、遗留台账、一次性盘点、批次计划的过程记录 |
| `develop` | 做产品的人 | `main` 的全部 ＋ `docs/workorders/` 等施工面文档 | —（它是 `main` 的超集） |

判据只有一句：**「这是在记谁做完了什么」→ `develop`；「这是在说明这东西是什么、怎么用、凭什么可信」→ `main`。**

两条硬约束：

1. `develop ⊃ main`：`main` 上有的东西 `develop` 一定有；反向不成立（施工面文档只在一侧）。
2. `main` 上不出现施工面路径——不是提醒，是门禁（S0.3 直接数目录）。

## 二、文件归属表

**`main` 与 `develop` 都有（产品面）**

| 路径 | 是什么 |
|---|---|
| `README.md` | 产品说明 ＋ 版本史（发版时在这里追一条） |
| `ARCHITECTURE.md` | 分层与实测数字（生成段由 `npm run arch:stats` 回写） |
| `AGENTS.md` | 给 agent 的入仓须知（含分支模型与合并配方） |
| `docs/FEATURES.md` | 特性目录：只列已验收的能力，带验收强度与完备度 |
| `docs/ROADMAP.md` | 特性路线图：方向与判据，不写工单号 |
| `docs/BRANCHING.md` | 本文 |
| `docs/DEMO.md` | 使用手册／上手演示 |
| `docs/ARCH-MAP.md`、`docs/arch-map.{json,html}` | 模块完备度与分层全景（脚本生成，勿手改） |
| `docs/ACCEPTANCE.md`、`docs/TEST-METHODOLOGY.md`、`docs/PUBLISHING.md`、`docs/DISTRIBUTION.md` | 验收口径、测试口径、发布与分发边界 |
| `docs/UI-KIT.md`、`docs/UX-STRUCTURE.md`、`docs/FACT-FIRST.md`、`docs/MODULE-POSITIONING.md` | 前端契约、跳转层级、数据体系声明、模块分界 |
| `docs/adr/`、`docs/plan/` | 决策留痕与批次规划（**历史记录，不按新规则改写**，见 §七） |
| `docs/protocol/`、`docs/mcp/`、`docs/kernel-provenance.md`、`docs/error-code-rename.md` | 协议、工具面、内核出处与改名对照 |
| `docs/number-anchors.json`、`docs/acceptance-status.json`、`docs/knowledge-semantic-acceptance.json` | 数字锚与验收台账（机器真源）。语义验收是**历史测量**（`passScope.appliesToCurrentShelf:false`），当前货架的复验由 `docs/KNOWN-GAPS.md` G3 承接 |

**只在 `develop`（施工面，`main` 上物理不存在）**

| 路径 | 是什么 | 为什么不在主线 |
|---|---|---|
| `docs/workorders/` | 看板 `BOARD.md`、`active/` 施工中、`awaiting/{agentic,ux,both}/` 待验收（按验收面）、`archive/` 已验收、`HANDOFF.md`、`COMMON-RULES.md` | 记的是进度与批次，不是能力 |
| `docs/LEGACY-ITEMS.md` | 遗留台账（没做完／明确不做） | 内部欠账，不是产品说明 |
| `docs/AUDIT-ARTIFACTS.md` | 产物 × 转换关系盘点 | 一次性施工盘点 |
| `docs/AUDIT-SYNC.md` | 同源同步盘点 | 一次性施工盘点 |
| `docs/knowledge-experience-gaps.md` | 知识库体验缺口 | 下一轮施工的输入 |

新增文档先按判据归类；归到施工面就往 `tools/branch/layout.mjs` 的 `DEV_ONLY_PATHS` 加一行，归到产品面就往 `USER_FACING_DOCS` 加一行——**清单没登记，门禁就不认**。

## 三、本地仓库规范

### 3.1 分支

| 分支 | 用途 | 生命周期 |
|---|---|---|
| `main` | 产品状态；任何时刻 clone 下来就是可归档的版本 | 永久，**只接受合并** |
| `develop` | 施工状态；工单与代码改动都先落这里 | 永久 |
| `feat/<主题>`、`fix/<主题>`、`docs/<主题>`、`chore/<主题>` | 单件活儿 | 短命，合完即删 |

- 特性分支一律**从 `develop` 切**，合回 `develop`。
- 版本发布时才从 `develop` 合 `main`（配方见 §五）。
- **不许 force-push `main` 与 `develop`**；已经推上去的历史只追加、不改写。

### 3.2 提交

- 格式：`type(scope): 摘要`，`type` ∈ `feat｜fix｜docs｜chore｜test｜refactor｜merge`。
- 正文写「改了什么 + 怎么验的」；**工单号只出现在 `develop` 侧的提交里**，`main` 的合并提交写主题不写单号。
- 一个提交只做一件事；生成物（`docs/ARCH-MAP.*`、`docs/number-anchors.json`）跟着触发它们的改动一起提交，不单独攒。
- 提交前后工作树都要干净：`git status` 有未提交改动就别切分支（切了会被 git 拒绝，别 `-f`）。

### 3.3 收工三件（做完一单必须按序做完）

1. **归档**（`develop`）：工单写「施工回报」→ 状态改「已验收／已交付」→ 已完成批次挪进 `docs/workorders/archive/` → `npm run arch:map` 让待办归零。
2. **验证**：`npm test`、`node tools/acceptance/acceptance.mjs`、`node tools/number-anchors.mjs --check`、`node tools/arch-stats.mjs --check`、`npm run arch:map:check` 全绿；数字变了先 `npm run arch:stats` 与 `node tools/number-anchors.mjs` 回写。
3. **合并**：按 §五 合进 `main`，合并后再跑一遍上面五条。

状态停在「待派」冒充后续排期＝违规：架构图会把已交付的单一直算成待办（OS-257 踩过，2026-12-08 修正）。

## 四、在线仓库规范（GitHub：`skkbsgzf/OpenStory`）

### 4.1 分支与保护

**现状（2026-12-08 用 `git ls-remote` 与仓库 API 核对过）**：远端 `main`、`develop` 两条分支都已存在，
`main` 是默认分支（`default_branch: main`）。下表「分支」三项已是事实；**两行保护规则仍是待办**——
保护设置只能在仓库 Settings 里点，agent 改不了，`ls-remote` 能证明分支在，证明不了保护开没开。

| 项 | 规矩 |
|---|---|
| 默认分支 | `main`（新 clone、PR 默认目标都是它）✅ 已确认 |
| 长期分支 | `main`、`develop` 两条，其余都是短命分支 ✅ 已建 |
| `main` 保护（**待开**） | 禁直推、禁 force-push、要求 PR、要求 CI `gates` 与 `browser-smoke` 两个 job 绿 |
| `develop` 保护（**待开**） | 禁 force-push；允许直推（单人仓），CI 必须绿 |
| PR 目标 | 日常 PR → `develop`；只有发版合并才 → `main` |

> 保护没开之前的过渡期纪律：**`main` 上的直推只允许「已在 `develop` 验证过绿」的内容**，
> 推完立刻看一眼 Actions 是不是绿的。开了保护以后这条就不靠自觉，靠规则。

CI 已经是「push 全分支 ＋ PR」都跑（`.github/workflows/ci.yml`）：单测跑两遍、验收门禁、架构数字、隔离 E2E、MCP 净室构建、旧库升级 E2E、页面浏览器 smoke。**任何一条红都不合 `main`。**

### 4.2 PR 与 issue

- PR 模板在 `.github/pull_request_template.md`：写清分支来源、改了什么、跑了哪几条门禁、有没有数字回写。
- **issue 是用户侧入口，不是排期真相**：缺陷与需求从 issue 进来，在 `develop` 落成工单（或并入 `LEGACY-ITEMS.md`），修完归档、合 `main`；issue 本身按「已修并进入主线」关闭。
- 缺陷模板 `.github/ISSUE_TEMPLATE/bug_report.yml`：要版本、要复现三步、要日志或截图——**没有复现路径的 issue 不算缺陷，只是感受**。

### 4.3 标签与发布

- 只在 `main` 上打标签：`vMAJOR.MINOR.PATCH`（已有 `v0.1.0`／`v0.2.0`／`v0.3.0`）。
- 发版三步必须同源，缺一不算发版：
  1. `package.json` 的 `version`（`/api/health.appVersion` 与「设置 → 关于」读的就是它）；
  2. `README.md` §版本 追一条特性清单（用户语言，不写工单号）；
  3. `git tag -a vX.Y.Z` 打在 `main` 的同一个提交上，并推 `--tags`。
- **当前版本**：`0.4.0`（2026-12-09）——`package.json`、`README.md` §版本、`git tag v0.4.0` 三处已同源。
  历史偏差（`package.json` 停在 `0.2.0` 而标签已到 `v0.3.0`，积压 111 条提交）随本次发版清零。

## 五、合并配方（`develop` → `main`，已实测跑通）

```bash
git switch main
git merge --no-ff --no-commit develop
git checkout --ours docs/ARCH-MAP.md docs/arch-map.html docs/arch-map.json  # 生成物：等会儿重算
git rm -rf docs/workorders docs/LEGACY-ITEMS.md docs/AUDIT-ARTIFACTS.md docs/AUDIT-SYNC.md docs/knowledge-experience-gaps.md  # 施工面 5 条全留 develop（真源 tools/branch/layout.mjs 的 DEV_ONLY_PATHS）
npm run arch:map                                # 重算：待办一栏写「不在本分支」
npm test && node tools/acceptance/acceptance.mjs
git add docs && git commit -m "merge(develop): <主题>"
```

必然出现的两类冲突，别当事故：

- `docs/ARCH-MAP.md`／`arch-map.html`／`arch-map.json`：脚本生成，两边都会改 → 取 `--ours` 后重算；
- `docs/workorders/*` 的 `modify/delete`：`develop` 改过、`main` 删过 → `git rm -rf` 收走；
- **施工面另外 4 份**（`LEGACY-ITEMS`／`AUDIT-ARTIFACTS`／`AUDIT-SYNC`／`knowledge-experience-gaps`）
  在 `develop` 是新增、在 `main` 不存在 → 合并会把它们「加」进主线，必须一并 `git rm`，
  否则 S0.3 会红（门禁按 `DEV_ONLY_PATHS` 全 5 条判，不只判 workorders）。

**反向半步（`main` → `develop`，补齐血缘）**：合完主线后 `develop` 会缺那条合并提交
（`develop..main = 1`）。别直接快进——主线的树没有工单，快进等于把 141 份工单全删。正确姿势：

```bash
git switch develop
git merge --no-ff --no-commit main
git checkout ORIG_HEAD -- docs/workorders docs/LEGACY-ITEMS.md docs/AUDIT-ARTIFACTS.md docs/AUDIT-SYNC.md docs/knowledge-experience-gaps.md
npm run arch:map && git add -A docs
git commit -m "merge(main→develop): 补回主线合并提交的血缘缺口"
```

**这里的坑（2026-12-08 演练实测）**：141 个工单文件里，**只有 `develop` 侧改过的那两三个会报
`modify/delete` 冲突，其余上百个 git 会静默按「删除成立」处理**。所以别用「把冲突文件 `git add` 进去」
的常规解法收尾——那样主线只会复活几个工单残桩，`docs/workorders/` 目录半死不活，S0.3 判「施工面 0/5」
本该是 0 却读出 2。收尾一律 `git rm -rf docs/workorders`，然后 `git status` 确认它彻底不在树里。

数字漂移就照常 `npm run arch:stats`、`node tools/number-anchors.mjs` 回写再跑门禁。

## 六、后续管理措施（按节奏执行，不是一次性整理）

| 触发点 | 动作 |
|---|---|
| 每张单收工 | 归档工单 + 五条门禁绿 + 合 `develop`（不攒批） |
| 每次合 `main` | §五 全流程；合完确认 `npm run branch:check` 与 `npm run arch:map:check` 都绿 |
| 每次发版 | 版本号三处同源（`package.json`／README §版本／tag）；顺手核对 `docs/FEATURES.md` 的验收强度列与 `docs/acceptance-status.json` 一致 |
| 每周 | 看 `npm run arch:map` 的「待办」与完备度分布；`docs/workorders/archive/` 里已验收的单不再翻 |
| 每月 | ① `docs/LEGACY-ITEMS.md` **只减不增**（新增一条必须写明判据与谁裁定）；② `docs/FEATURES.md` 与 `docs/ROADMAP.md` 对齐：路线图里已上线的条目挪进特性目录，删掉不再做的方向 |
| 每季度 | 抽查主线是否混入施工面（S0.3 已抓）、`docs/plan/` 里已完结的批次是否该挪进 `develop` |

三条不许做的事：

1. 不许在 `main` 上开工单、写缺陷记录、贴施工回报；
2. 不许把「未验收」的能力写进 `docs/FEATURES.md`（宁可写「可用，验收强度 B」也不许写成已验收）；
3. 不许让 `docs/LEGACY-ITEMS.md` 与 `docs/FEATURES.md` 说同一件事——一个是欠账，一个是能力。

## 七、例外与已裁定的不改写

- **`docs/plan/` 留 `main`**：它是批次规划，用户侧也看得到开发节奏，且 `test/finalAudit.test.mjs` 与数字锚都读它；其中引用的工单号只作历史指针。
- **`docs/adr/` 留 `main`，历史引用不改写**：ADR 是决策留痕，里面指向 `docs/workorders/*`、`docs/LEGACY-ITEMS.md` 的链接只在 `develop` 上可点开——这是「主线不带施工面」的必然结果，不是待修死链。
- **`docs/plan/` 与 `docs/adr/` 里的旧数字**不追新：它们是当时的快照，当前数字以 `docs/number-anchors.json` 与 `ARCHITECTURE.md` 生成段为准。

## 八、机械守卫

| 守卫 | 抓什么 |
|---|---|
| `S0.3`（`node tools/acceptance/acceptance.mjs`） | 分支职责：`main` 不得有施工面路径；`develop` 必须齐；面向用户文档必须在；`docs/FEATURES.md` 必须逐个登记模块 id |
| `npm run branch:check` | 同一条判据的人读版，出问题逐行指出路径与理由 |
| `npm run arch:map:check` | 架构图与真源是否一致 |
| `node tools/number-anchors.mjs --check` | 文档里的数字是否与实测一致（施工面文档缺失＝跳过，不算失败） |

`S0.3` 在 detached 检出（CI 的 PR merge ref、导出包）判「跳过」并写明理由——**不猜分支去判红**，也不假装验过。

想在合并**提交之前**先看「这棵树按主线判据合不合格」，用分支名的环境变量入口顶替：
`GITHUB_HEAD_REF=main node tools/branch/policy.mjs`（`S0.3` 读的就是同一份 `tools/branch/layout.mjs`，
判据只有一处，不存在第二套标准）。演练完记得把临时分支删掉，别让它留在 `git branch` 里。
