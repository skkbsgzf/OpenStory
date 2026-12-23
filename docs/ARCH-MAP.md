# OpenStory 工程架构图与完备度（脚本生成，勿手改）

- 规格：`openstory.arch-map/v1`　生成时间：2026-12-23T04:36:01.606Z
- 真源：`src/modules/*/module.manifest.json`（声明面）＋ `src/api/contracts`（端点）＋ `tools/plugin-test`（验收面）＋ `test/**`（测试归属）＋ `docs/workorders`（待办）
- 重算：`npm run arch:map`；比对：`npm run arch:map:check`（不一致退出 1）
- 验收台账：`docs/acceptance-status.json`（`run.mjs --record` 写入；表中「最近验收」取这里，交互纵列据此判通过/拒收）
- 测试口径：[TEST-METHODOLOGY.md](TEST-METHODOLOGY.md)；插件协议：[../tools/plugin-test/README.md](../tools/plugin-test/README.md)

## 总览

| 指标 | 值 |
|---|---|
| 模块 | 25（13 工作台 / 10 内核件 / 2 宿主组合面） |
| 契约端点 | 171 |
| 交付完备度（D/B/F/E/T） | **92%** |
| 交互覆盖（U） | 50%（5/13 个工作台有交互 flow） |
| 全局完备度 | **92%**（六维均值，非质量分） |
| D 维度均值 | 100% |
| B 维度均值 | 100% |
| F 维度均值 | 89% |
| E 维度均值 | 85% |
| U 维度均值 | 50% |
| T 维度均值 | 88% |
| 待办工单 | 1 |

> 完备度是覆盖度，不是质量分。B4 停用隔离 ／ B5 端点存活（需 `--http`）与 U2 交互通过（需 `--ui`）要起真 daemon／浏览器，**不计入本图**；这三项看 `tools/plugin-test` 的验收报告。

## 分层全景

```
┌─ L6 前端工作台　public/ ───────────────────────────────────────┐
│ app.js（装配壳）　·　views/ 19 个视图　·　ui-kit.mjs
│ wiki/ 中性层
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L5 契约层　src/api/ ──────────────────────────────────────────┐
│ contracts.mjs 聚合　·　contracts/ 11 分片　·　handlers/ 域 handler
│ registry.mjs
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L4 宿主　src/host/ ───────────────────────────────────────────┐
│ daemon.mjs / mcp.mjs（直跑）　·　moduleLoader·moduleRuntime·moduleRoots　·　http / authorize / sse
│ capabilityBindings
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L3 工作台插件　src/modules/<workbench>/ ──────────────────────┐
│ 分析·67%　·　产物·83%　·　故事·92%
│ 导入导出·100%　·　习惯·92%　·　生图与识图·100%
│ 知识库(knowledge)·100%　·　知识库(knowledge-base)·92%　·　方案·58%
│ 扮演·92%　·　故事源·70%　·　创作流水线·70%
│ 世界书·92%
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L2 底座能力（kernel 模块）　src/modules/<kernel>/ ────────────┐
│ Agent 运行时·100%　·　创作流水线内核·100%　·　推演引擎·100%
│ 事实内核·100%　·　知识检索运行时内核·100%　·　媒体引擎·100%
│ 作家人格内核·100%　·　正文内核·100%　·　存储内核·100%
│ 文本内核·100%
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L1 底座契约　src/protocol/ ───────────────────────────────────┐
│ hostWrite 写协议　·　changelog（diff＋log）　·　modules·capabilityGraph·capabilityResolver
│ slots / naming / libraryUpgrade
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ L0 物理内核　src/kernel/ ─────────────────────────────────────┐
│ index.mjs　·　atomicWrite.mjs　·　fsDurability.mjs
│ errors.mjs　·　identity.mjs
└────────────────────────────────────────────────────────────────┘
        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import
┌─ 数据面（真相）　<库>/.openstory/ ＋ %LOCALAPPDATA%/OpenStory/ ──┐
│ project.json（@4）　·　故事源/*.json　·　log/<模块>/*.jsonl
│ drafts / deduce / 扮演　·　agent-config / module-roots
└────────────────────────────────────────────────────────────────┘
```

## 分层职责与禁止事项

| 层 | 路径 | 职责 | 上层不许做的事 |
|---|---|---|---|
| L6 前端工作台 | `public/` | 装配壳只减不增；视图在 views/；颜色/字号/间距只走令牌；窄面板 675/420 双档自查 | 不许在页面里写死字号/颜色/页签名单 |
| L5 契约层 | `src/api/` | 形状唯一真源：171 端点；双端校验 validateRequest / validateResponse | 不许绕过契约直连 handler |
| L4 宿主 | `src/host/` | node:http 手写路由 127.0.0.1:8807；MCP stdio；单实例锁＋stamp＋generation；本机模块四道门 | 不许私接模块内部实现 |
| L3 工作台插件 | `src/modules/<workbench>/` | 12 个工作台：页签 / 右栏 / 设置区 / 宿主动作；停用即页签、端点、钩子一起消失；只能经能力句柄与端点分派取别家东西 | 不许 import 别的工作台内部；不许直引内核 |
| L2 底座能力（kernel 模块） | `src/modules/<kernel>/` | 10 个内核件：能力句柄供全仓，零端点零页面；插件「依附」的工作面在这里 | 不许有端点/页面/设置项 |
| L1 底座契约 | `src/protocol/` | 纯函数/只读契约；I/O 只许登记例外；零转供叶；命名/能力图/写协议/spBots 都在这层 | 不许做 I/O（登记例外除外）、不许转供模块实现 |
| L0 物理内核 | `src/kernel/` | openstory-kernel@1：写管道、错误词表、身份（5 个文件，别处不许复制） | 不许复制 writeFileAtomic |
| 数据面（真相） | `<库>/.openstory/ ＋ %LOCALAPPDATA%/OpenStory/` | 文件即真相：稿件 .md / fact.data/v3 / 扮演 / 日志 / 草稿 / ui-state；机器级院子只放凭据与信任表 | 不许把内容留在浏览器存储 |

## 底座能力（插件依附面）

| 能力 | 提供者 | 消费者 | 实现/端点 | 测试 | 完备度 |
|---|---|---|---|---|---|
| `agent.runtime` | agent-runtime | agentbar、deduce、knowledge、worldbook、宿主 | 能力句柄 | 9 个文件 | 100% |
| `craft.workflow` | craft | workflow、宿主 | 能力句柄 | 12 个文件 | 100% |
| `deduce.engine` | deduce | imagegen、roleplay、宿主 | 能力句柄 | 21 个文件 | 100% |
| `fact.store` | fact | agentbar、chapters、deduce、exchange、library、prose、roleplay、storysource、worldbook、宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.pack` | fact | deduce、prose、宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.enrich` | fact | storysource | 能力句柄 | 32 个文件 | 100% |
| `fact.engine` | fact | — | 能力句柄 | 32 个文件 | 100% |
| `fact.books` | fact | 宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.write` | fact | 宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.domain` | fact | exchange、宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.increment` | fact | 宿主 | 能力句柄 | 32 个文件 | 100% |
| `fact.design` | fact | — | 能力句柄 | 32 个文件 | 100% |
| `knowledge.retrieval` | knowledge-runtime | knowledge-base | 能力句柄 | 1 个文件 | 100% |
| `media.generate` | media | imagegen、worldbook | 能力句柄 | 2 个文件 | 100% |
| `media.describe` | media | imagegen | 能力句柄 | 2 个文件 | 100% |
| `persona.runtime` | persona | 宿主 | 能力句柄 | 3 个文件 | 100% |
| `persona.store` | persona | knowledge-base、宿主 | 能力句柄 | 3 个文件 | 100% |
| `persona.domain` | persona | — | 能力句柄 | 3 个文件 | 100% |
| `persona.graph` | persona | — | 能力句柄 | 3 个文件 | 100% |
| `persona.shelf` | persona | 宿主 | 能力句柄 | 3 个文件 | 100% |
| `prose.write` | prose | chapters、exchange、plan、roleplay、宿主 | 能力句柄 | 8 个文件 | 100% |
| `prose.compose` | prose | chapters、宿主 | 能力句柄 | 8 个文件 | 100% |
| `prose.render` | prose | chapters、宿主 | 能力句柄 | 8 个文件 | 100% |
| `storage.roots` | storage | agentbar、artifacts、exchange、library | 能力句柄 | 8 个文件 | 100% |
| `library.list` | storage | library、宿主 | 能力句柄 | 8 个文件 | 100% |
| `storage.scaffold` | storage | library、宿主 | 能力句柄 | 8 个文件 | 100% |
| `storage.inventory` | storage | artifacts、宿主 | 能力句柄 | 8 个文件 | 100% |
| `text.analyze` | text | analysis、habits、roleplay、宿主 | 能力句柄 | 5 个文件 | 100% |

## 工作台插件（依附在底座之上）

| 模块 | 作用范围 | 端点 | 页面 | 依赖 | 测试 | 交互 | 最近验收 | 完备度 | 缺口 |
|---|---|---|---|---|---|---|---|---|---|
| 分析（analysis） | 右栏 | 0 | analysis | text.analyze | 0 | n/a | http＋静态 · pass | 67% | 无专属测试 |
| 产物（artifacts） | 页签 | 3 | artifacts | storage.roots、storage.inventory | 5 | flow 待验 | http＋静态 · pass | 83% | 端点 1/3 被测试调用；交互 flow 未验证（跑 --ui --record） |
| 故事（chapters） | 页签 | 11 | chapters | prose.write、prose.compose、prose.render、fact.store | 19 | flow 待验 | http＋静态 · pass | 92% | 交互 flow 未验证（跑 --ui --record） |
| 导入导出（exchange） | 宿主动作 | 2 | exchange | fact.store、fact.domain、storage.roots、prose.write | 2 | n/a | http＋静态 · pass | 100% | — |
| 习惯（habits） | 页签 | 2 | habits | text.analyze | 4 | flow 待验 | http＋静态 · pass | 92% | 交互 flow 未验证（跑 --ui --record） |
| 生图与识图（imagegen） | 设置 | 2 | imagegen | deduce.engine、media.generate、media.describe | 1 | n/a | http＋静态 · pass | 100% | — |
| 知识库（knowledge） | 设置 | 4 | knowledge | agent.runtime | 19 | n/a | http＋静态 · pass | 100% | — |
| 知识库（knowledge-base） | 页签/宿主动作 | 16 | knowledge-base | base.write | 16 | flow 待验 | http＋静态 · pass | 92% | 交互 flow 未验证（跑 --ui --record） |
| 方案（plan） | 页签 | 2 | plan | prose.write | 1 | 仅冒烟 | 未记录 | 58% | F1 视图实现可解析；F2 视图不在装配壳里 |
| 扮演（roleplay） | 页签 | 18 | roleplay | deduce.engine、fact.store、prose.write、text.analyze | 20 | 仅冒烟 | http＋静态 · pass | 92% | 前端仅冒烟，无交互 flow |
| 故事源（storysource） | 页签 | 0 | storysource | fact.store、fact.enrich | 0 | 仅冒烟 | http＋静态 · pass | 70% | 前端仅冒烟，无交互 flow；无专属测试 |
| 创作流水线（workflow） | 页签 | 0 | workflow | craft.workflow | 0 | 仅冒烟 | 未记录 | 70% | 前端仅冒烟，无交互 flow；无专属测试 |
| 世界书（worldbook） | 页签 | 8 | worldbook | fact.store、media.generate、agent.runtime | 10 | flow 待验 | http＋静态 · pass | 92% | 交互 flow 未验证（跑 --ui --record） |

## 宿主组合面

| 模块 | 定位 | 完备度 |
|---|---|---|
| Agent 栏（agentbar） | 恒启用，不随工作台停用 | 100% |
| 库管理（library） | 恒启用，不随工作台停用 | 100% |

## 完备度分布（缺口优先）

| 模块 | D | B | F | E | U | T | 合计 |
|---|---|---|---|---|---|---|---|
| plan | ✓ | ✓ | × | × | ◐ | ✓ | 58% |
| analysis | ✓ | ✓ | – | – | – | × | 67% |
| storysource | ✓ | ✓ | ✓ | – | ◐ | × | 70% |
| workflow | ✓ | ✓ | ✓ | – | ◐ | × | 70% |
| artifacts | ✓ | ✓ | ✓ | ◐ | ◐ | ✓ | 83% |
| chapters | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ | 92% |
| habits | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ | 92% |
| knowledge-base | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ | 92% |
| roleplay | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ | 92% |
| worldbook | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ | 92% |
| agent-runtime | ✓ | ✓ | – | – | – | ✓ | 100% |
| agentbar | ✓ | ✓ | – | – | – | ✓ | 100% |
| craft | ✓ | ✓ | – | – | – | ✓ | 100% |
| deduce | ✓ | ✓ | – | – | – | ✓ | 100% |
| exchange | ✓ | ✓ | – | ✓ | – | ✓ | 100% |
| fact | ✓ | ✓ | – | – | – | ✓ | 100% |
| imagegen | ✓ | ✓ | – | ✓ | – | ✓ | 100% |
| knowledge | ✓ | ✓ | – | ✓ | – | ✓ | 100% |
| knowledge-runtime | ✓ | ✓ | – | – | – | ✓ | 100% |
| library | ✓ | ✓ | – | – | – | ✓ | 100% |
| media | ✓ | ✓ | – | – | – | ✓ | 100% |
| persona | ✓ | ✓ | – | – | – | ✓ | 100% |
| prose | ✓ | ✓ | – | – | – | ✓ | 100% |
| storage | ✓ | ✓ | – | – | – | ✓ | 100% |
| text | ✓ | ✓ | – | – | – | ✓ | 100% |

> 图例：✓ 满档　◐ 半档　× 缺口　– 不适用（内核无页面/无端点，不计入均值）

## 待办工单（从工单文件状态实时汇总）

- [active/OS-346-worldbook-entry-templates](workorders/active/OS-346-worldbook-entry-templates.md)　：向世界书模块提需求——词条类型与模板（人物卡/关系/背景/设定/概念）　—　待派（需求单，提给世界书模块；未开工）

## 目标与约束（分层为什么长这样）

| 目标 | 含义 | 出处 |
|---|---|---|
| 数据真相在磁盘 | 库＝文件夹；运行态只有 `<库>/.openstory/`；浏览器只做内存视图 | AGENTS.md 规则 9/10 |
| 世界书单向性 | 正文不反向进世界书上下文；世界书不全量进模型 | AGENTS.md 规则 3 |
| 插件可停用 | 停用＝页签/端点/钩子一起消失，数据保留；核心工作台也不例外 | AGENTS.md 规则 6 |
| 前端令牌单一真源 | 颜色/字号/间距只走全局令牌；视图不进 app.js 装配壳 | docs/UI-KIT.md |
| 人在环 | 拿不准就问；动稿必须有 diff＋log；验收只给结论不替作者拍板 | AGENTS.md 软规则＋工单口径 |

## 怎么更新这张图

```bash
npm run arch:map          # 改完 manifest / 端点 / 测试后重算
npm run arch:map:check    # 门禁用：仓库与图不一致即红
```

不要手改本文件：所有数字与清单都从真源算出来，手改会被 `--check` 判为漂移。
