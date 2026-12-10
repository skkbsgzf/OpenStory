# 功能缺口台账（`openstory.known-gaps@1`）

> **口径（作者 2026-12-10 定）**：模块功能可以缺失，但缺失**必须被感知、被记录**；**不允许有缺陷**。
>
> - **缺口**＝能力没做、或做了没验证。产品**不得暗示它可用**。
> - **缺陷**＝声称可用而实际不通，或记录与事实不符。**必须为 0**。
>
> 本文件是缺口的唯一台账。`docs/workorders/` 只放在役工单（当前 0 张，历史全部在 `archive/`）。
> 新增缺口先登记本表，再谈排期；缺口修好后删行，并把结论写进对应验收记录。

## 一、能力缺口（功能没做）

| # | 模块 | 缺什么 | 现在怎么被感知 | 还缺的感知 | 归属 |
|---|---|---|---|---|---|
| G1 | knowledge-base | 作品级知识引用（Local refs）：一个作品挂多个知识包、按作品锁定 revision | 知识库页只有「知识包」面，无「本作引用」入口；检索走全局单例 `activeLibraryId` | 页内一句「本作引用尚未实现，当前按全局库检索」 | 待立单 |
| G2 | knowledge-base | 正文资料抽屉的知识库卡片（本作引用结果就地可见） | 资料抽屉只有世界书卡片；知识库侧只有 composer 的 Agent 标注卡 | 抽屉内一行占位说明 | 依赖 G1 |
| G3 | knowledge-base · knowledge-runtime | 真实 provider 下、**当前九题材货架**的语义质量复验（召回／来源正确率） | 设置页「本地 RAG」如实显示运行时缺项；脚本缺 provider 时 `exit 2` ＋ `SEMANTIC_QUALITY_BLOCKED` | 无（已如实报阻塞） | 待立单 |
| G4 | imagegen | 没有独立工作台入口（只有设置区指路，实际能力经世界书/扮演调用） | 设置页一行「配置在 引擎与存储」，能力本身可用 | 无（设计如此，不算缺口） | 不立项 |

## 二、验证缺口（做了但没验到位，不许冒充通过）

| # | 范围 | 缺什么 | 现状证据 |
|---|---|---|---|
| V1 | 8 个工作台 | 本机无 Chromium，`--ui --record` 未跑；交互维度 U = 50% | `docs/ARCH-MAP.md`「交互」列＝**flow 待验** |
| V2 | analysis · storysource | 无专属测试（T 维度 ×） | `docs/ARCH-MAP.md` 缺口列 |
| V3 | artifacts | 3 个独占端点仅 1 个被测试真实调用 | 同上（E 维度 ◐） |
| V4 | roleplay · storysource | 前端只有「打开页签」冒烟，无交互 flow | 同上 |

## 三、缺陷（必须为 0）

| # | 缺陷 | 证据 | 处置 |
|---|---|---|---|
| D1 | `docs/knowledge-semantic-acceptance.json` 记 `pass:true`，但其语料 `shuihu-10ch` 已随 OS-281/282 从产品货架摘牌、provider 也不可复现 → **记录与事实不符**，且被 3 份文档当「通过记录」引用 | 文件 `measuredAt` 2026-11-28、engine `HyperGraphRAG@e01d2f2`；`knowledge-packs/` 已无该语料 | **已处置（2026-12-10）**：加 `passScope`/`supersededAt` 标明「历史测量、不适用于当前货架」；3 处引用同步改写；复验由 G3 承接 |

**当前缺陷计数：0。**

判定依据（2026-12-10 实跑，均在 `develop`）：

- 代码级扫描：`src/**`＋`public/**` 零 `TODO`／`FIXME`／`占位实现`／`暂不支持`
- `npm test`：1414 例 / 1411 过 / 0 挂 / 3 跳过
- `npm run plugin:test`：21 模块 × 18 标准全过
- `node tools/acceptance/acceptance.mjs`：34 过 / 0 挂 / 0 警

## 四、与「明确不做」的边界

「缺失但不做」的裁定仍归 `docs/LEGACY-ITEMS.md`【明确不做】（5 条：fsBrowse 白名单、插件签名体系、Next.js、154 设计系统规模、Obsidian 式无白名单 API）。本表只收「应当有、暂时没有」的缺口。
