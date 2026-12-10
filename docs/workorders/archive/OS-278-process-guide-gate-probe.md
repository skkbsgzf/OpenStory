# OS-278 · 引导面契约 × 真源探针 × 门禁机器汇总（流程单）

> 来源：作者 2026-12-04 两篇流程文章（《开发流程 v2》＋《快照五深度验收报告》），2026-12-05 深度裁定，2026-12-06 分期施工。
> 本单改的是**流程与门禁**，不是小说功能；功能面返工另见 `REWORK-20261204-acceptance.md`。

## 一、裁定（先于施工）

| 议题 | 裁定 | 依据 |
|---|---|---|
| 注册表边界 | 管不变量，不管文案：description 词组、协作边、文档锚登记为可断言数据；不从注册表派生 description | 现有 `validateSemanticsRegistry` 是同构范式；描述要有引导力，塞进注册表会变巨型文案表 |
| test:affected | **只作开发内循环**，fail-open（未映射即全量），不得进工单验收口径 | arch-map 测试归属仅覆盖 92/168；`os270KnowledgeSlot`、`os272Views` 恰在未覆盖的 76 个里；全量仅 30s，省时不足以抵漏测风险 |
| 全量并行 | 不改：`node --test` 默认文件级并发（本机 16 并行），实测默认 29.9s vs 强制串行 134.7s | 原方案「全量改并行」已被现状否决 |
| 探针层 | 插本批收尾，只做真源卫生断言＋确定性模糊写，不建属性测试框架 | 三个真源缺陷七层全绿漏网，靠人读代码才发现 |
| 提效排序 | ⑤ gate:report → ⑧ 探针 → ⑦ 回写解耦／⑥ 监督线前移 → ③ 分层挂载；① 最后 | 实测七层机器执行约 2 分钟，验收 1 小时的大头是人肉抄数与串行排队 |
| 工具数 | 补 `openstory_deduce_draft` 后 tools/list = 73，文档锚必须生成/断言，不手改字面量 | 71/72/24 三处漂移实证 |

## 二、CHANGED

- `src/protocol/mcpToolSemantics.mjs`：`TOOL_GUIDE_CONTRACTS`／`TOOL_GUIDE_EDGES`／`TOOL_GUIDE_DOC_ANCHORS`／`validateToolGuides`，启动 fail-closed。
- `src/host/mcp.mjs`：引导面校验接线、`MCP_GUIDE_CHECK`／`MCP_TOOL_DESCRIPTIONS` 导出；compose/ask/settle/fact_write/import/fact_entries 六处描述补双向交叉引用；文档锚 71/72/24 → 73。
- `test/helpers/factHygiene.mjs`＋`test/factHygieneProbe.test.mjs`：真源卫生探针、三态反证、设计板真 handler 多书、真 daemon 8 轮模糊写；`test/os267AdoptCrossBook.test.mjs` 挂探针。
- **`src/api/handlers/fact.mjs`：修复 `factDesignWrite` 漏 `await` 异步写通道的真 bug**（Promise 当结果判 ok，种债/拖拽生产必 400 且后台仍写）。
- `tools/gate-report.mjs`＋`test/gateReport.test.mjs`：一键门禁汇总，分层、`--from` CI 日志别名、复用 unit 摘要、HEAD 锚、JSON 报告。
- `tools/number-anchors.mjs`：`--write-docs` 旧锚→当前锚一键回写（冻结文档不动），失败时带出用例名。
- `.github/workflows/ci.yml`：gates 与 browser-smoke 各加一步 gate:report 汇总进 job summary；`tools/verify/verify-ci-workflow.mjs` 同步断言。
- `tools/verify/page-browser-smoke.mjs`／`test/helpers/pageMatrix.mjs`：等待放宽、超时类失败一次性重试、治理台夹具竞态修复。
- `package.json`：`gate:report`／`test:affected` scripts。
- `tools/test-affected.mjs`＋测试：fail-open 的增量测试入口（仅开发内循环）。

## 三、VERIFIED

- 专项：`mcpGuideContracts` 7/7（含 compose 四格）、`factHygieneProbe` 5/5、`gateReport` 6/6、`numberAnchorsWriteDocs` 2/2、`testAffected` 5/5、`finalAudit` 7/7。
- 本地 `gate-report --layer all` 全绿：1340 例 / 0 挂、验收 33/0/0、数字锚一致、页面矩阵 39/39、MCP 73 工具。
- Node 24 本地全量 1335/1332/0/3 绿（CI 同版本；后续补 5 例增量测试后本地 1340/1337/0/3 绿）。
- GitHub Actions 权威确认：`969e86c` → run #44 红（Node24 `ℹ` 前缀＋页面竞态），`a6a58b1` → **run #45 两 job success**，两处 gate:report 步骤均 success。

## 四、LIMITATIONS

- ⑦⑧ 仍是作者裁定项，未动（readerCognition 编辑面／保存提示条；留痕配额拆分）。
- test:affected 只作开发内循环；工单验收口径仍是 `gate:report --layer unit` 全量＋真链路。
- 未把 `ℹ` 之外的未来 Node 输出格式做版本探测；出现新前缀需补解析器。
