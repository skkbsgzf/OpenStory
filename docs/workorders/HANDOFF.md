# 工单交接说明（给 workbuddy / 后续执行者）

> **归档口径（2026-12-04）**：OS-200 及更早的 50 张工单（均已交付／已实施）迁入 [`archive/`](archive/)，后续不再纳入验收扫描与状态回写；根目录只留 OS-201 起的在役工单。

> **当前状态看 [`BOARD.md`](BOARD.md) 顶部「当前快照」（2026-12-22，`develop`）**：测试 1737 例（1734 过／3 跳过／0 挂）、门禁 35、端点 169、MCP 87 工具、`app.js` 9,240 行、模块 24、测试文件 206、内置技能 42。**在役 0 张**（2026-12-22：OS-332 开场立人＋每拍一件事＋主编单正向化归档；2026-12-22：OS-331 中文文法 skill＋信息链讲法归档；2026-12-22：OS-330 背景锚/人物亮相/铺垫衔接归档；2026-12-21：OS-329 交互式分岔＋场面/心里按时机入手归档；2026-12-21：OS-328 句式优化落地归档；2026-12-21：OS-327 选题先摆开再选归档；2026-12-21：OS-326 作者参数面板归档；2026-12-20：OS-325 立意前移批次归档；2026-12-21：OS-324 逐拍主编单按节叙述归档；2026-12-20：OS-323 透明件呈现层归档；OS-322 阶段温度透传归档；2026-12-19：OS-321 透明件编排层与思考优先验收归档；2026-12-18 收口：OS-320 批次 a–e 全部验收归档；终局真跑 done 14/14 · 29.2 分 · 无续跑；要点：无字数阈值/无 form-craft 分、需求模板占位符逐节切片、选题 S0.5＋人格分析前置、续跑不丢、check_draft 降纯读数/复核误报清零）——2026-12-17 清账：OS-290～317 共 21 张已验收并归档 [`archive/`](archive/)（OS-290／291 文学转换器、plot 拍表生产者；OS-297～299 workflow 定义驱动／落点／独立运行；OS-301～308 v4 十段、定义编辑器、双线叙事闸、人机协同、fact 作素材、文学需求与句式解绑、主编/写手真 Agent 分工；OS-309～312 AQL 艺术质量环三阶段；OS-314～317 质量评测套件、事实一致性修补、谋篇与白描教学、作家人格独立模块）；2026-12-18 归档 2 张：**OS-318**（[`archive/OS-318-workflow-knowledge-bridge.md`](archive/OS-318-workflow-knowledge-bridge.md)，创作流水线的知识库桥：主编备资料写进主编单、写手只读不自己查）与 **OS-319 批次**（[`archive/OS-319-persona-fact-parity-batch.md`](archive/OS-319-persona-fact-parity-batch.md)，人格域升格为与事实域平级的超级公民；a–e 全部已验收，记录见总单 §9–§13；规划底稿 `docs/plan/persona-fact-parity-batch.md` 不动）；历史已验收：OS-243～277 等全部归档。**功能缺口不再以工单记账**——见 [`docs/KNOWN-GAPS.md`](../KNOWN-GAPS.md)（含 2026-12-17 登记的三向转换、quality-lab 基线、OS-258 B3/B4、人格真跑 V12；2026-12-18 新增 G16 `persona.graph` 无生产消费者、V13 知识库桥／人格工具归属真跑未做）。作者 2026-12-02 口径：**「我给诉求，你来决策……往上迭代创作能力，工程细节我不 care」「不必额外安排验证」**——执行者遇到计划「细扣点」里的问题自己定，不回问作者。下面 2026-11-26 及更早的交接段落是历史记录，数字不代表现状。
>
> **看板已清零（2026-12-07）**：原「已知未闭环」四条全部结案（演示报告动态读数、OS-247 核定、AGENTS 模块清单校正、`.zcode/` 口径说明），OS-243／244／255／266／269／272／279／280 一律转「已验收」终态，不再挂「待验收」。新增 OS-281 记录测试夹具摘牌批（种子包迁 `test/fixtures/`、水浒知识包删除、fixture 自标协议、构建落位守卫、货架守卫 6 例）；OS-282 记录题材知识包货架（九个题材包＋扫码架＋`pack/install` 装包端点＋craft 导览技能），含都市女频真模型验收 `tools/verify/verify-dushi-nvpin-acceptance.mjs`（手工单，不入 33 道门禁）。
>
> **第五批已收口（2026-11-26）**：作者要求「每个页面需要有对应的前端可视测试，以及后端必要功能的测试」，由监督线独立完成 OS-206～210。真实 Chromium 34/34（47 viewport／34 截图）、22 个页面 API、41 个模块端点停用恢复、MCP 24 工具隔离链路全绿；隔离 E2E 水浒 10/10＋新建 13/13。全量 930 例／928 过／2 跳过／0 挂、门禁 29/0/0、端点 108、`app.js` 10,044。五张实施提交 `963d4a8`→`cc2ea1e` 未 push；CI 双 job 结构已本地验，远端待 push 后执行。总验收见 [`batch5-final-acceptance.md`](archive/batch5-final-acceptance.md)。
> **已推送并过 CI（2026-11-26）**：`main` 推到 `6f4c66b`；GitHub Actions 在 `ubuntu-latest` **首次全绿**（run 45658464076：两轮测试 845／843 过／2 跳过／0 挂 → 验收门禁 29／0／0 → arch check）。
> 首次接通暴露并修掉 4 类只在 Linux 现形的问题：①假 dsh shim 写死 Windows `.cmd`；②单实例用例假设 `child.kill()` 是硬杀（POSIX 的 SIGTERM 会走清理）；③`courtyardRoot()` 顺手建目录——假路径在 Linux 被当相对路径、把仓根建出 `C:`／`D:`／`X:\…`（S0.1 红），Windows 上则写到了 C 盘根；④两处平台差异让跳过数与文档锚对不上（`ARCHITECTURE.md` 按 CRLF 新克隆、会话目录用例 win32 专属），后者改为两平台都跑、按平台断言。
> **第四批已收口（2026-11-26）**：设置页「插件治理台」上线——能力图、21 件卡片流与启停确认、降级四处灰显、设置页两大域七项收敛、显示名迁入投影。6 张主单＋4 张段内返工全部验收；902 例／900 过／2 跳过／0 挂、门禁 29／0／0、端点 108、`app.js` 10,107→10,044（净降 63）、模块清单零改动。**24 个提交未 push**。七句出口条件逐句实测 17/17，总验收记录 [`batch4-final-acceptance.md`](archive/batch4-final-acceptance.md)。
> **上一阶段（2026-11-26 上午）：第四批「插件前端适配」开工**——作者交来规划书与原型（WorkBuddy 侧产出），监督线核实后立 6 张单，作者当日回「可以」。工单在 [`BOARD.md`](BOARD.md)「第四批」段；规划（含规划书原文、原型要点、裁定、监督线核出的实况）见 [`docs/plan/plugin-frontend-batch-20261126.md`](../plan/plugin-frontend-batch-20261126.md)。派发头部规则自本批起用 [`DISPATCH-RULES.md`](DISPATCH-RULES.md)（计划文件每批带 `rules`）。
> **上一批（2026-11-25 晚）：清账批已全部收口**——D 批验收有条件通过，作者裁定「遗留全部做完，不接受妥协」「待定里的 Pinax 业务必须全部退役」。12 张工单在 [`BOARD.md`](BOARD.md)「清账批」段，规划见 [`docs/plan/cleanup-batch-20261125.md`](../plan/cleanup-batch-20261125.md)，验收记录见 [`OS-185-188-batch-d-acceptance.md`](archive/OS-185-188-batch-d-acceptance.md)。
> **派发方式**：CodeBuddy CLI（`.zcode/os-batch-runner.mjs`，模型 `hy4flash`），每轮由监督线验收后再开下一轮；提交由编排器做，**任何执行者不要自行 push**。
> **e2e 口径（2026-11-25 起）**：一律走隔离脚本 `tools/verify/verify-os172-e2e.mjs`（临时 daemon＋临时 `LOCALAPPDATA`＋假上游）；编排器不重启也不连接 8807——常驻进程是作者在用的旧 daemon，新版「首次打开即升级真库」，碰它等于替作者升级真库。
> **当前数字锚**：测试 845 例（843 过 / 0 挂 / 2 条件跳过）、门禁 29 过 / 0 挂 / 0 警、`app.js` 10,107 行（上限 10,500）、端点 108、41 个独占端点、宿主域端点 0、测试文件 109。机器真源见 `docs/number-anchors.json`。
> **OS-172 口径**：运行态只有 `.openstory/`；目录为 `世界书/`、`故事源/`、`扮演/`、`导入导出/`；新库为 `openstory-project@4`／`openstory.carrier.*`／`openstory-wiki-derived@2`；旧库首次打开时一次性升级，备份、冲突后缀与 retired 留档齐全，不删旧数据。
> **作者的库**：真库升级与切换由作者亲自做（先停旧 daemon 再开新版）；测试一律临时夹具库，绝不碰 `D:/Projects/**` 与真实院子。
>
> 本文件保留派单方式、每单踩坑预告与历史交接原文。体系全貌见 [`docs/plan/workorder-system-20261124.md`](../plan/workorder-system-20261124.md)，实时状态见 [`BOARD.md`](BOARD.md)。

## 1. 当前真实状态（2026-11-25）

- 分支 `main`；**整批未提交**：HEAD 仍是 `ce44e43`，第三批全部改动在工作树里（施工会话未执行 commit、push）。验收前快照 `refs/backup/batch3-d-worktree-20261125`（`e773d1f`），bundle 在 `D:\_openstory-backup\`。
- OS-169～173 的设计与 B1–B5 已完成；当前 20 份 manifest＝7 kernel＋11 workbench＋2 宿主组合面，生产 stage C。C 批实现与 src 边界清账已完成；D1–D4 已实现（套件升格 module@2、slot 注册表、覆盖路由、迁移器），第三方可执行模块装载按 ADR 0003 暂不开放。细节见 `BOARD.md`、ADR 0002/0003 与各工单。
- `core/`、`vendor/`、`pinaxAdapter` **已从仓里消失**；Host API = `host-api@2`（七命名空间）；物理内核在 `src/kernel/`（身份 `openstory-kernel@1`），七内核件作为 module@2 kernel 提供业务能力。
- 旧库迁移入口在 `src/protocol/libraryUpgrade.mjs`；daemon 在授权 root 后、读取模块状态前执行一次性升级，失败返回 `LIBRARY_UPGRADE_FAILED`。
- 错误码已去 `PINAX_` 前缀（`src/kernel/errors.mjs` 25 条值无前缀；对照表 `docs/error-code-rename.md`）。
- **OS-157 验收已补齐**（独立复核 8/8、`PINAX_KB_WATCH` 收口，见工单 §验收记录）；OS-158～167 全部已验收提交，见 `BOARD.md`。

## 2. 第三批工单索引与后续顺序

| 顺序 | 工单 | 文件 | 风险 | 一句话 |
|---|---|---|---|---|
| C6 工具层已完成 | OS-173 | `OS-173-base-constitution.md` | 低 | ADR/协议、stage C、能力边界与动态激活门禁；src 清账已完成 |
| 已完成 | OS-172 | `OS-172-interop-retire.md` | 高 | 去 Pinax 化：旧库一次性升级、目录正名、谱系名清扫与导入通道退役 |
| 已完成 | OS-171 | `OS-171-ci-pipeline.md` | 低 | CI 就绪流水线（`npm test` 两轮＋验收门禁） |
| 已完成 | OS-170 | `OS-170-doc-number-anchors.md` | 低 | 数字锚自动化与 `app.js` 行数上限锚 |
| 已完成 | OS-169 | `OS-169-test-hermetic.md` | 低 | 测试环境健壮性：修 5 红，测试不依赖本机环境 |
| 历史 1 | OS-158 | `OS-158-no-browser-storage.md` | 低 | 浏览器端存储清零（皮肤进服务端）＋门禁 |
| 2 | OS-159 | `OS-159-root-layout.md` | 中 | 仓根不散落 .mjs、文档入 `docs/`、`scripts/` 并入 `tools/` |
| 3 | OS-160 | `OS-160-sample-hidden-data.md` | 中 | 样例库自带隐藏数据与插件配置；套件状态库级化 |
| 4 | OS-161 | `OS-161-modules-habits-source-artifacts.md` | 中 | 习惯／故事源／产物中心升格模块插件 |
| 5 | OS-162 | `OS-162-exchange-module.md` | 中 | 导入导出模块＋NovelPedia 适配器 |
| 6 | OS-163 | `OS-163-core-chapters-script.md` | 中 | 正文／剧本升核心模块（不可停用） |
| 7 | OS-164 | `OS-164-core-worldbook-roleplay.md` | 中 | 世界书／扮演升核心模块＋世界书目录归属 |
| 8 | OS-165 | `OS-165-module-coverage.md` | 低 | 模块覆盖面门禁＋模块闸审计＋台账 |
| 9 | OS-166 | `OS-166-courtyard-rename.md` | **高** | 本机院子改名＋首启迁移（只拷贝不删） |
| 10 | OS-167 | `OS-167-library-manifest.md` | **高** | 库清单分家＋导入 Pinax 清单 |
| 11 | OS-168 | `OS-168-final-archive.md` | 低 | 总收口：路线归档、文档同步、总复核清单 |

顺便：作者 2026-11-24 更新口径为「**跑完再 push**」——OS-158~160 虽是原先的「push 前整备」，
但现在不中途推送；OS-161~168 全部验收通过后统一 push。

## 3. 怎么派（一条命令一张单）

```bash
cd D:/OpenStory
node .zcode/os-batch-runner.mjs \
  --plan <plan.json> --status <status.json> \
  --model hy4flash --rounds 2
```

`plan.json` 形状（**`allow` 是硬约束，越界即返工；迁移类单必须带 `tools/acceptance/**` 与 `core/.vendored-manifest.json`**）：

```json
{ "batches": [ {
  "id": "OS-161",
  "title": "OS-161：<提交标题>",
  "ticket": "D:/OpenStory/docs/workorders/archive/OS-161-modules-habits-source-artifacts.md",
  "allow": ["src/**", "public/**", "test/**", "tools/acceptance/**", "docs/**", "ARCHITECTURE.md", "AGENTS.md"],
  "mustPass": ["test/tabRegistry.test.mjs"]
} ] }
```

编排器已内置的闸（2026-11-24 补）：
- 开工前：工作树干净、编排器自身无未提交改动、全量测试基线绿；
- 施工后：范围检查 → 五道门禁（测试／验收／水浒／新建／vendor）→ 红线测试逐个报；
- **provider 限流或空结果直接停线不提交**（CodeBuddy 撞 429 时退出码仍是 0、result 是空串）；
- **只改了工单归档不算实质改动**，不提交；
- 本批改了后端会**先重启 daemon 再跑 e2e**（防旧进程假绿）；
- 门禁脚本与 daemon 入口按候选路径解析（OS-159 挪动脚本后仍可用）。

## 4. 每张单的踩坑预告

- **OS-159（挪文件）**：`package.json` 的 `start`／`mcp`、门禁 `arch-stats` 调用、测试里的 `../daemon.mjs`、文档里的启动命令，四处要一起改；改完一定要用新命令真起一次 daemon。
- **OS-160（套件状态库级化）**：样例库里的配置要**用脚本跑真实路径生成**，不许手写 JSON 冒充；不提交日志/历史/凭据/本机绝对路径（有洁净门禁拦）。
- **OS-163 / OS-164（核心模块）**：`public/views/registry.mjs` 条目上的 `core` 是**页签可达面**，与模块级 `core:true` 是两件事，别互相改写；`app.js` 只许减不许增。
- **OS-166 / OS-167（动真实数据）**：所有验证必须用**临时 `LOCALAPPDATA` 注入**，绝不碰真实的 `%LOCALAPPDATA%\PinaxNext\`、`%LOCALAPPDATA%\OpenStory\` 与 `D:/Projects/**`；OS-166 只拷贝不删旧院。
- **所有单**：收尾必须跑 `npm run arch:stats`（否则 S0.2 红）；`core/**`、`vendor/**` 已不存在，任何单都不该再出现它们。

## 5. 主 agent 搁置的验收（接手者第一件事）—— **已完成，见 OS-157 工单验收记录**

1. **OS-157 验收**（提交 `ce14075`）：已亲验通过的部分——`core/`、`vendor/`、`pinaxAdapter` 三个路径都已消失；Host API 五键（`enrich/factStore/fail/ok/writeFileAtomic`）；码值无前缀、对照表 27 行；两条金样测试照绿（`decoupleStep2` 7/7、`decoupleStep3` 9/9）；门禁 S2.4 已改口径为「`src/**` 无 core 路径说明符」。
   **还差**：独立复核（建议 `deepseek-v4-pro` 或 `glm-5.3`，探针已确认可用）＋ 浏览器冒烟（进库／正文／世界书／扮演）＋ 把验收记录写进 `OS-157-kernel-retire.md` 与看板。
2. **顺带发现的遗留**：`test/kb-health.test.mjs:86` 仍传 `PINAX_KB_WATCH` 环境变量——产品代码里已无人读它，属于测试自己在用一个废弃名字，应改成新名或删除（小改动，可并入 OS-158）。

## 6. 不走工单的挂账（已入 `docs/LEGACY-ITEMS.md`）

| 事项 | 说明 |
|---|---|
| NovelPedia 真实数据复验 | 适配器按规范实测（ADR 附录取证）；NovelPedia 写入器落地后要用真实产物复验一次 |
| RAG 导出 | 只有规划，无代码 |
| 无自动化 UI 测试 | 候选做法：假 DOM 冒烟（OS-147 的探针思路产品化） |
| 模块闸无 root 的兜底 | **OS-165 已审结、无残留**：41 个独占端点契约全带 root，MCP 不显式给 root 就不判定，daemon 的「默认库＞第一条」兜底对独占端点不可达；详见 `docs/LEGACY-ITEMS.md`【已裁定】 |
| 「设置键→消费者」守卫表空跑 | 机制有效，暂无可登记键 |
| 上游 fact 内核不再跟进 | 转自有后成立；互认靠既有金样测试 |

## 7. 作者侧待办

| 事项 | 说明 |
|---|---|
| git push | 作者口径「跑完再 push」。建议顺序：先提交第三批整体 → 派 OS-188a 修完 → 再推；目前未推送 |
| 打 tag | 是否要 `v0.3.0` 之类的版本 tag，作者定 |
| 桌面端开新库 | **随互认拆除作废**（OS-172）；改为作者用新版首次打开既有真库时看升级报告 |

## 8. 工作纪律（对任何执行者都适用）

- `core/**`、`vendor/**` 已删，任何工单都不许再引入；
- 零 npm 依赖、零构建；
- 测试一律临时夹具库，**绝不碰 `D:/Projects/**`**；
- 不执行 git 写操作（提交由编排器做），不动 `.zcode/`；
- 既有测试只许新增或等价加强，不许删除／skip／放宽；
- 遇到门禁不可能通过或规格矛盾——停下来如实上报，不要绕过。
