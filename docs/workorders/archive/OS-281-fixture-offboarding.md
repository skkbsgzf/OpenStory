# OS-281 · 测试夹具摘牌：产品资产目录回归干净

| 项 | 值 |
|---|---|
| 批次 | OS-281（质量清账，OS-280 之后） |
| 依赖 | 无（独立清账单） |
| 允许改动范围 | `knowledge-packs/`（摘牌迁出／删除）、`test/fixtures/knowledge-packs/`（新址与 README）、`tools/productAssets.mjs`（新建落位守卫）、`src/modules/knowledge-base/{knowledgeManifest,knowledgeLibraryStore}.mjs`、`public/views/knowledgeBaseViews.mjs`、`public/index.html`（徽标样式）、`tools/knowledge-runtime/build-seed-packs.mjs`、`tools/samples/build-shuihu-{kb,gold}.mjs`、`tools/verify/*`、`test/helpers/{tempDaemon,pageMatrix}.mjs`、`test/knowledgeAndWorldbookEndpoints.test.mjs`、`test/knowledgePackShelfGuard.test.mjs`（新建）、`tools/acceptance/cleanGates.mjs`、相关文档 |
| 风险 | 中（动产品目录布局 ＋ 一处删包连带 8 处引用；无运行时消费，风险集中在测试与演示链） |
| 状态 | 已验收（守卫 6/6、知识库相关批 42/42、页面单页 1/1、S5 清洁门禁 727 文件全绿、全量 1362/0/3）；2026-12-09 作者追认 |
| 出处 | 作者「检测 agent 发现了一些尾巴」：早期准备测试夹具时，一部分代码混进了核心业务库 |

## 判据（三条件同时成立才算污染）

1. 位于**产品资产目录**（随分发包出货的位置，本仓＝`knowledge-packs/`）；
2. 消费方**全部是测试与验收工具**（`src/`＋`public/` 运行时引用数为 0）；
3. 没有 **fixture 自我标注**，也没有守卫测试拦着别人再放进来。

三条全中即判污染；只有一两条的是良性对照（`official-starter` 是产品包、`runtimes/echo-kit` 是自带 fixture 自标的正确做法）。

## 三处污染与处置

| # | 资产 | 位置 | 消费方 | 处置 |
|---|---|---|---|---|
| 1 | 四题材种子包 `seed-harem`／`seed-urban`／`seed-western`／`seed-xiuxian` | `knowledge-packs/` | `build-seed-packs.mjs`、页面矩阵、插件场景 | `git mv` 到 `test/fixtures/knowledge-packs/`，manifest 加 `fixture: true` |
| 2 | 水浒十回知识包 `shuihu-10ch`（41 篇 docs＋`gold.json`） | `knowledge-packs/` | `knowledge-shuihu-demo`、`verify-shuihu-10ch`、`verify-semantic-quality`、`tempDaemon`、`pageMatrix`、`page-browser-smoke`、`verify-page-report` | 作者裁定**删除**（`git rm` 整包，git 历史可恢复）；连带改造 8 处引用 |
| 3 | `gold.json` ×5 | 各包内 | 只有评测脚本 | 随包一并摘牌；产品包内不再允许出现 |

## 为什么必须摘

- **产品位是真的**：OS-226 工单明写「种子包可被公开分发包包含」。位置没错，是内容被夹具占了——真正的产品知识包（题材套路与基础知识）因此一直缺位。
- **`gold.json` 是评测金标**：它进分发包等于把答案连同题目一起发出去，也会让「产品知识库」这一概念失真。
- **删包不是删一行**：水浒包被 6 处工具／矩阵／文档硬引用，摘牌必须连带把演示链换成产品包，否则测试红。

## 三条防复发措施

### 1. fixture 自标协议（manifest 级，学 `runtimes/echo-kit/manifest.json`）

- `knowledge.base.json` 允许 `"fixture": true`；`knowledgeManifest.mjs` 校验它必须是布尔值并原样输出。
- `knowledgeLibraryStore.mjs` 在库记录上带 `fixture`（登记与扫描两条路径都带）。
- 前端库行显示「夹具」徽标（虚线框、`--meta` 色），让人一眼看出这不是产品知识库。
- 裸字段不写＝不是夹具，缺省 false——不给「忘写就当夹具」留后门。

### 2. 构建产物落位纪律（`tools/productAssets.mjs`）

```js
export const PRODUCT_ASSET_DIRS = Object.freeze(['knowledge-packs'])
export const FIXTURE_OUT_ROOT = 'test/fixtures/knowledge-packs'
export function productAssetDirOf(repoRoot, target) { ... }
export function assertFixtureOutDir(target, repoRoot, { allowProduct = false } = {}) {
  // 落进产品目录且未显式 allowProduct → 抛错并给出夹具路径
}
```

- `build-seed-packs.mjs`、`build-shuihu-kb.mjs`、`build-shuihu-gold.mjs` 默认输出改夹具区，
  并在写盘前调 `assertFixtureOutDir`。
- 想真的产出产品包，必须**显式**传 `--allow-product`——默认安全，越界要人签字。

### 3. 货架守卫测试（`test/knowledgePackShelfGuard.test.mjs`，6 例；OS-282 扩到 8 例）

| # | 断言 |
|---|---|
| 1 | `knowledge-packs/` 只有白名单内的产品包（当前＝`official-starter`） |
| 2 | 产品包内不得有 `fixture` 自标、不得有 `gold.json`、不得有 `exclude` 遮罩、不得有 distractor 文档 |
| 3 | 产品包内容量门槛：平均每篇 ≥ 20 行（防「占位空壳」冒充产品包） |
| 4 | 夹具货架（`test/fixtures/knowledge-packs/`）必须自标 `fixture: true` 且必须有 `gold.json` |
| 5 | `assertFixtureOutDir` 拒绝写入产品目录 |
| 6 | `tools/` 脚本不得留 `?? '…knowledge-packs'` 之类的产品目录默认值 |

## 连带改造（删包后果）

- `test/helpers/tempDaemon.mjs`：`shuihuKnowledge` → `productKnowledge`，登记 `knowledge-packs/official-starter`。
- `tools/verify/knowledge-shuihu-demo.mjs` → `knowledge-pack-demo.mjs`：语料换 `official-starter`，
  文档数改为读 `/api/knowledge/{libraries,documents}` 的**动态读数**，修掉旧写死「3 库 45 文档」。
- `test/helpers/pageMatrix.mjs`：场景 `knowledge-base-shuihu-demo` → `knowledge-base-product-demo`（'官方样板知识库演示'），
  断言改「5 篇文档」、去 `data-kb-category="古典白话"`、命中打开改 `innerText.length > 100`、查询语换「三品官员的妻子该怎么称呼？」。
- `page-browser-smoke.mjs`／`verify-page-report.mjs`：`shuihuDemo` → `productDemo`（`--shuihu-demo` 保留兼容）。
- `verify-shuihu-10ch.mjs`：去掉 `gold.json` 与知识包源断言，只留**样本正文**重建链（样本本身没删，删的是知识库投影）。
- `verify-semantic-quality.mjs`：默认语料改 `official-starter`。
- `tools/acceptance/cleanGates.mjs`：`knowledge-packs` 进 `PUBLISH_INCLUDE_DIRS`、移出排除前缀——产品包该发货。
- 文档同步：`docs/DEMO.md`、`docs/knowledge-local-rag-install.md`、`samples/水浒传/README.md`、`README.md`、`AGENTS.md`、`docs/DISTRIBUTION.md`。

## 验收

| 项 | 结果 |
|---|---|
| 货架守卫 | 6/6 全绿 |
| 知识库相关批 | 42/42 |
| 页面矩阵单页（`knowledge-base-product-demo`） | 1/1 |
| S5 清洁门禁 | 727 文件全绿 |
| 全量单测 | 1362 例／1359 过／0 挂／3 跳过 |
| 数字锚 | `✓ 1362 例／门禁 33／端点 151／宿主域 0／app.js 9121≤10500` |
| 架构统计 | `✓ ARCHITECTURE.md 生成段与实测一致（51 行数据）` |

**OS-282 叠加后的最终读数**（本单单独落地时为 1362 例／端点 151／守卫 6 例）：
全量 1371 例（1368 过／3 跳过／0 挂）、端点 152、MCP 74、守卫 8 例；
S5 清洁门禁随产品包入列扩到 778 文件，四条规则零命中。

## 不做

- 不补题材知识包内容（那是下一单的事，框架与内容另立）。
- 不改磁盘格式名，不动 `.openstory/project.json` 与 `fact.data/v3`。
- 不恢复水浒知识包：作者裁定删除，样本正文与 `samples/水浒传/` 保留。
