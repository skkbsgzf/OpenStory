# OS-243 · 知识库文档集与统一 RAG 搜索面板

| 项 | 值 |
|---|---|
| 日期 | 2026-11-29 |
| 依赖 | OS-227 知识库工作台 |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 83aa0dc） |
| 风险 | 中——只改知识库前端，不改后端检索契约 |

## 背景

知识库已经有标签目录、Markdown 阅读、反链、索引状态和真实 RAG 搜索接口，但顶部只有一个单行搜索框，命中结果不可点击，无法形成“文档集检索 → 打开原文”的产品闭环。本轮补本体前端，不实现 Release/Local 多库编排，也不把知识库与世界书融合。

## 交付

1. 统一 RAG 搜索面板：显示当前库、索引/运行时状态、查询、结果来源、相关度和命中片段。
2. 结果可打开原文：复用 `/api/knowledge/document`，支持 `hit.ref` 与 `provenance.documentRef`。
3. 文档阅读以单文档接口返回为准；即使 hit 对应文档不在预载列表中也能显示。
4. 目录过滤与语义检索分开，保留标签分类、Markdown、反链。
5. Enter 搜索由知识库控制器自己绑定，`public/app.js` 保持 10,060 行零增长。
6. 切库清空旧查询、旧命中与旧文档；旧请求响应不得覆盖当前库/文档。
7. 无结果、检索中、索引未就绪、运行时缺失、请求失败分别呈现。

## 验证

- `node --test test/knowledgeWorkbench.test.mjs`：4/4。
- `npm test`：1089 例，1087 过／2 跳过／0 失败。
- `node tools/acceptance/acceptance.mjs`：33 过／0 挂／0 警。
- `node tools/number-anchors.mjs --check`：通过；`app.js` 10,060 行零增长。
- `node tools/arch-stats.mjs --check`：通过。
- `node tools/verify/verify-ci-workflow.mjs`：通过。
- 完整页面 Chromium smoke：39/39；报告完整性通过。
- `node tools/verify/verify-os172-e2e.mjs`：水浒 10/10＋新建/半成品 13/13。
- 定向 `knowledge-base-search`：1500/675/420 三档，命中可打开原文，无横向溢出。

## 不做

- 不实现 Release 包市场、Local refs、revision 锁定、多库检索。
- 不新增 API、不改 `knowledge.retrieval@1`。
- 不修改世界书页面、数据或图谱。
- 不把知识库片段自动插入正文。
