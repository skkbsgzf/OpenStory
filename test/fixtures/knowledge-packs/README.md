# 知识包测试夹具（非产品资产）

本目录是**检索验收夹具**，不是产品知识包货架。产品货架是仓根 `knowledge-packs/`。

- 每个包 manifest 必带 `"fixture": true`（守卫：`test/knowledgePackShelfGuard.test.mjs`）。
- 包内可以放 `gold.json`、`distractor-*.md` 等测试资产；产品包不许有这些。
- 消费方只应是 `test/` 与 `tools/`（验收／检索质量），运行时产品面不读这里。
- 新增夹具请直接放本目录；构建脚本默认输出也在这里（`tools/productAssets.mjs` 的落位守卫）。

## 现有夹具

| 包 | 用途 |
|---|---|
| `seed-harem` / `seed-urban` / `seed-western` / `seed-xiuxian` | HyperGraphRAG 检索验收：正例＋干扰项＋黄金 query，文档为短占位正文 |

生成：`node tools/knowledge-runtime/build-seed-packs.mjs`（默认写本目录）。
