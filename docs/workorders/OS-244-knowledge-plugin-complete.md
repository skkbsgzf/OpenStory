# OS-244 · 知识库插件完整闭环与水浒演示

| 项 | 值 |
|---|---|
| 日期 | 2026-11-29 |
| 依赖 | OS-227、OS-230、OS-243 |
| 状态 | 已验收（2026-12-09 作者裁定追认；证据：提交 83aa0dc，测试命中 1 处） |
| 风险 | 高——检索生产链、前端交互与隔离演示 |

## 交付范围

把独立知识库插件补成可用闭环，并与《水浒传》演示绑定：

1. 生产索引链：异步 runtime/provider → staging → insert → 停 sidecar → publish → readIndex → fresh 回写 → cleanup。
2. 查询链：按已发布索引身份读取绝对路径，再走单库检索；API/MCP/Agent 共用同一 service 与 provenance。
3. 库级 `category/categories` 与文档 tags 分开；扫描错误可见；空库创建真实目录/manifest。
4. 前端：标签筛选、真实图谱挂载、节点选择与打开、知识库内双链、请求竞态保护、错误反馈、任务状态轮询。
5. 水浒包：39 条事实文档＋索引＋干扰项，共 41 篇；补充库级分类与文档说明。
6. 隔离演示：真文档、真登记、真 HTTP 搜索；确定性 fixture 明确标注 `demo-fixture`，不冒充真实语义验收。

## 主要文件

- 后端：`src/modules/knowledge-base/**`、`src/modules/knowledge-runtime/**`、`src/host/{providerConfig,knowledgeRuntimeManager,hostTools,http,handlerTable,moduleLoader,capabilityBindings}.mjs`
- 前端：`public/views/knowledgeBaseController.mjs`、`public/views/knowledgeBaseViews.mjs`、`public/index.html`
- 测试：`test/knowledgeIndexSync.test.mjs`、`test/knowledgeConsumers.test.mjs`、知识库既有测试、`test/helpers/{tempDaemon,pageMatrix}.mjs`
- 演示：`tools/verify/knowledge-shuihu-demo.mjs`、`knowledge-packs/shuihu-10ch/**`、`docs/DEMO.md`

## 验证

- 全量单测：1110 例，1107 过／3 跳过／0 失败。
- 交付验收：33／33。
- 完整页面 Chromium：39／39；水浒独立场景 1／1，1500/675/420 三档。
- 隔离 E2E：水浒 10／10＋新建/半成品 13／13。
- 架构统计、数字锚、CI workflow、页面报告均通过。
- `app.js` 保持 10,060 行，只改既有注入签名，零增长。

## 限制

- 本轮未重跑真实 HyperGraphRAG 模型语义召回；既有独立真实四门槛记录保留。
- 隔离演示使用脚本化检索桩，页面与 manifest 明确 `semanticModelVerified:false`。
- 未连接、重启或改写作者 8807，未读写作者真实院子。
