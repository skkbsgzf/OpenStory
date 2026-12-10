# 知识库 Release/Local 改造工单排期（OS-236～242）

> 日期：2026-11-29。作者只批准原型、架构与排期，**尚未批准施工**。
> 总规划： [`architecture-worldbook-vs-knowledgebase.md`](../../architecture-worldbook-vs-knowledgebase.md)。
> OS-234 已由能力 provider 使用，本批从 **OS-236** 开始。
> 所有工单遵循 [`COMMON-RULES.md`](../COMMON-RULES.md)：一张一验、改动范围硬约束、不碰真实库、不碰 8807。
> **页面边界**：Local 只是作品侧引用组合，不是新工作台。世界书已有成熟 Wiki／图谱，保持页面与数据语义独立；知识库页只拆「知识包 / 本作引用」。
>
> **状态：部分覆盖／其余待办**（2026-12-09 按证据重标）：OS-237、OS-239 的验收点已被 OS-281/282（知识包货架＋装包通路）与 OS-255/244（`scope:'global'` 多库轮转检索）覆盖；OS-240 只上线「知识包」半面；**OS-236、OS-238、OS-240 的「本作引用」、OS-241、OS-242 未开工**——`knowledgeRefs`／作品级 refs／revision 锁定在源码零命中。

## 1. 总依赖图

```text
OS-236 数据契约与迁移设计
  └─ OS-237 Release 包目录/预览/安装与版本信息
       └─ OS-238 Local 引用清单 CRUD + revision 锁定
            └─ OS-239 多库确定性检索编排
                 ├─ OS-240 工作台：知识包 / 本作引用（世界书不融合）
                 └─ OS-241 正文现有资料抽屉新增知识库卡片 + Agent/MCP 消费
                      └─ OS-242 E2E、文档、数字锚与总验收
```

编号连续性说明：**OS-235 预留给 provider 后续修复或独立工单，本批不占用**。
**串行，不并行。** OS-239 之后才允许 OS-240 与 OS-241 并行；推荐先完成工作台闭环，再做正文接入。

## 2. 工单表

| 工单 | 标题 | 依赖 | 允许改动范围 | 风险 | 核心验收点 |
|---|---|---|---|---|---|
| **OS-236** | Release/Local 数据契约与迁移设计 | 无 | `docs/**`、`test/knowledgeLibrary.test.mjs`（只加形状测试） | 中 | 冻结 `knowledgeRefs`、兼容策略、迁移夹具；不改生产行为 |
| **OS-237** | Release 包目录、预览、安装与版本信息 | 236 | `src/modules/knowledge-base/**`、`src/api/contracts/knowledgeBase.mjs`、`test/knowledge*`、`docs/mcp/**` | 中 | 按题材列出包；preview 带 version/revision/license；安装不覆盖源、不静默升级 |
| **OS-238** | Local 引用清单与 revision 锁定 | 237 | `src/modules/knowledge-base/**`、`src/api/contracts/knowledgeBase.mjs`、`test/knowledge*`、`public/views/knowledgeBaseController.mjs` | 高 | 每作品多引用；增删启停；revision 漂移可见；旧 activeLibraryId 兼容 |
| **OS-239** | 多库确定性检索编排 | 238 | `src/modules/knowledge-base/knowledgeSearchService.mjs`、`test/knowledgeSearchService.test.mjs` | 高 | 稳定轮转、预算均分、去重、单库失败不吞；provenance 带 revision |
| **OS-240** | 工作台双视图：知识包 / 本作引用（世界书不融合） | 239 | `public/views/knowledgeBase*.mjs`、`public/index.html`、`public/views/registry.mjs`、`test/knowledgeWorkbench.test.mjs`、`test/helpers/pageMatrix.mjs` | 中高 | 420/675/1280 三档；引用/更新/预览/添加闭环；世界书原有视图不变；app.js 零增长 |
| **OS-241** | 正文现有资料抽屉新增知识库卡片与 Agent/MCP 同源消费 | 240 | `public/views/**`、`public/app.js`（只减不增）、`src/host/mcp.mjs`、`src/modules/knowledge-base/index.mjs`、`test/mcp.test.mjs`、`test/page*` | 高 | 复用现有左世界书资料抽屉新增独立知识库卡片；正文可看本作引用结果；点击打开文档；Agent/MCP 命中同源；不改现有世界书卡片、不注入正文纸面 |
| **OS-242** | E2E、文档、数字锚与总验收 | 241 | `tools/verify/**`、`test/**`、`docs/**`、`ARCHITECTURE.md`、`README.md`、`AGENTS.md` | 中 | 临时双作品双库隔离 E2E；版本锁定/更新/删除/失败恢复；全量门禁全绿 |

## 3. 每张单的“不做”

### OS-236
- 不实现 CRUD、不改 API 响应、不迁移真实数据。
- 不决定 UI 文案与布局（OS-240）。

### OS-237
- 不做作品引用（OS-238）。
- 不做远程下载/社区后端；首版“安装”指登记本机已有的 release 包目录。
- 不自动索引；索引仍是显式长任务。

### OS-238
- 不把 refs 塞进机器级 `knowledge-libraries.json`。
- 不改 kernel 的单库检索协议。
- 不静默升级 revision。

### OS-239
- 不做跨 embedding 模型的分数归一化/重排。
- 不让单包失败变成整体假空。
- 不引入新缓存键之外的隐藏状态。

### OS-240
- 不在 app.js 写渲染函数。
- 不接管、重绘或改名世界书现有 Wiki／图谱／人物视图。
- 不把 Local 引用组合做成与世界书并列的“本作知识库”内容工作台。
- 不做账号、支付、远程市场。
- 不做社区评论/评分。

### OS-241
- 不把知识库片段自动插进正文。
- 不另造第二个正文资料抽屉；复用现有容器，只新增独立卡片。
- 不改世界书现有图谱/摘要/章节/修改记录卡片。
- 不把 release 包写进世界书。
- 不新增 agent 对话能力；只复用现有 promptContext/search。

### OS-242
- 不连接真实 `%LOCALAPPDATA%`、不碰作者库、不重启 8807。
- 不用假上游结果冒充真实语义质量；OS-230 的既有实测记录独立保留。

## 4. 统一验收口径

每张单至少提供：

1. **生产调用点**：新机制必须在真实 HTTP/MCP 路径生效，不接受“只有测试调用”。
2. **反证**：重复 id、非法 revision、源包漂移、单库失败、预算耗尽、空 refs。
3. **持久化**：关闭浏览器/换端口/重启 daemon 后 refs 与锁定 revision 完全复原。
4. **作用域隔离**：作品 A 的 refs 不出现在作品 B；机器级包启停不影响已锁定内容。
5. **可解释性**：每个 hit 都能回答“来自哪个包、哪个版本、哪个文档、哪个 chunk”。
6. **文档同批**：契约、MCP、ARCHITECTURE、数字锚同步更新。

## 5. 风险与控制

| 风险 | 控制 |
|---|---|
| 新旧模型混用导致“有时单库有时多库” | OS-236 先冻结兼容规则；无 root 的老调用继续旧语义，有 root 必须走 refs |
| 跨库分数不可比 | 不做分数重排；稳定轮转 + 均分预算 |
| 源包更新破坏历史作品 | 默认 pin revision；更新必须显式 |
| 包很多导致检索慢 | OS-239 设 refs 数量上限与总 deadline；超限类型化拒绝 |
| UI 状态塞爆 ui-state | refs 只存 id/version/revision/enabled，不存文档正文 |
| 原型把 Local 误画成世界书替身 | 固定三入口：正文现有资料抽屉 / 世界书 / 知识库；世界书页零改，知识库只拆「知识包 / 本作引用」 |
| 原型虚构现有视图 | 世界书只画关系图谱与 Wiki；人物聚合未实现，时间线归故事源；正文知识库卡片明确标规划新增 |
| 真库被误升级 | 迁移只在临时夹具；OS-236 先出报告再决定是否自动迁移 |

## 6. 完成定义（七句）

1. Release 包按题材展示，能预览并添加到本作。
2. 每个作品有独立 refs，换作品不串库。
3. 引用锁定 revision，源变可提示、可显式更新。
4. 多库检索结果确定、可复现、带完整来源。
5. 正文能查本作引用，结果可打开原文；世界书原有 Wiki／图谱保持独立可用。
6. Agent/MCP/界面走同一检索编排，不各查各的。
7. 全量测试、33+ 验收、数字锚、arch、隔离 E2E 全绿，且未用假数据冒充真实语义质量。
