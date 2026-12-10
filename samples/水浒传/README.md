# 演示库 · 水浒传（前 10 回唯一事实源 · MCP-only 重建）

OpenStory 的示例库（公版内容，可自由使用）。用库切换器 → 导入库 → 选本目录即可打开。

## 这个样本怎么来的

本目录**不是手搓业务文件**，而是由受版本控制的构建配方经真实 MCP 工具，从空目录重建：

```bash
node tools/verify/verify-shuihu-10ch.mjs --out <临时目录>
node tools/samples/install-shuihu-sample.mjs --candidate <临时目录> --recipe-10ch
node tools/samples/resample-shuihu-10ch.mjs   # OS-277：接 267 处理器，真实模型逐章抽到拍级并走写通道回写
```

- 建库、套件、习惯、18 篇世界书、**144 条合法 fact**（OS-277 拍级重抽后）、**第 1–10 回正文**、**第 1–10 回剧本**、
  会话/多局、归档、素材、exchange 导出全部来自 MCP 调用；构建脚本自身只创建隔离环境与审计文件。
- 113 次工具调用；语义 digest：`d7482f63cd590c755dd97454d96bd458c227a63feb644d25dc5e155ee7a60c10`（该 digest 对应 OS-277 重抽前的 clean-room 构建，重抽产物未重跑 clean-room 全链）。
- **唯一事实源＝前 10 回的事实链**（144 条 `fact.data/v3` 条目，其中 77 条拍级事件／每章 6–8 条，＋wiki 派生层）；正文只作逐字出处——遵循 [FACT-FIRST](../../docs/FACT-FIRST.md)。
- 主档与派生 wiki 的 revision 一致（6/6）；本次 operationId `os277-shuihu-resample-2026-12-03T22-59-05-831Z`，causes 归一化 `os277-shuihu-resolve-…`（wiki 同步 `os277-shuihu-wiki-…`），`.history` 备份由写通道真实产生、不随样例门面分发；18 篇世界书、6 节点会话、第 1 章归档、2 个角色立绘、1 个场景图与 BGM 保留。
- 内容输入冻结在 `tools/samples/shuihu-input/`（第 1 回正文）与 `tools/samples/shuihu-input-10ch/`（第 2–10 回正文、第 1–10 回剧本）；
  **当前事实链＝`故事源/shuihu.json`（OS-277 真实抽取产物）**；`tools/samples/shuihu-10ch-facts.mjs` 是重抽前的受控配方（历史基线），派生层在 `tools/samples/shuihu-10ch-wiki.mjs`（章级脉络保留作旁证）。

## 剧本体量

10 回剧本按「场景 → 动作 → 对白 → 后果」写，不再是一幕两句话的骨架：

| 回 | 字数 | 幕 | 台词 |
|---|---:|---:|---:|
| 第一回 误走妖魔 | 2277 | 5 | 54 |
| 第二回 王进私走 | 2027 | 6 | 66 |
| 第三回 拳打镇关西 | 1892 | 6 | 54 |
| 第四回 大闹五台山 | 1927 | 6 | 62 |
| 第五回 倒拔垂杨柳 | 2031 | 5 | 61 |
| 第六回 误入白虎堂 | 2288 | 6 | 77 |
| 第七回 风雪山神庙 | 2023 | 6 | 53 |
| 第八回 智取生辰纲 | 2574 | 7 | 68 |
| 第九回 火并王伦 | 1733 | 4 | 56 |
| 第十回 宋江杀惜 | 2512 | 7 | 75 |

合计 21,284 字。`verify-shuihu-10ch.mjs` 有硬门槛（每回 ≥1500 字 / ≥4 幕 / ≥40 台词），退化会红。

## 配套知识库投影（已摘牌）

同一事实链的知识库投影（manifest + docs + gold）原放在 `knowledge-packs/shuihu-10ch/`，
2026-12-07 作为夹具摘牌：**具体作品的人物/事件/设定属样例层，不占通用考据层的产品货架**。
产品货架 `knowledge-packs/` 只留人工审核的真内容包（当前十个题材包：`official-starter` 样板＋九个题材包）。

需要用水浒语料做检索验收时，从事实链重新生成到测试夹具区：

```bash
node tools/samples/build-shuihu-kb.mjs --out test/fixtures/knowledge-packs/shuihu-10ch
node tools/samples/build-shuihu-gold.mjs --out test/fixtures/knowledge-packs/shuihu-10ch/gold.json
```

- 构建脚本默认就写 `test/fixtures/knowledge-packs/`，写产品目录会被落位守卫拒绝。
- 登记只在知识库工作台经 **preview → confirm** 执行，不会被本样本或构建脚本自动登记。
- 知识库是跨项目资产，与作品世界书不共享数据语义，只共用中性 wiki 呈现层。

## 已知边界

- clean-room 使用**假文本上游**验证协议与落盘（`semanticModelVerified:false`）；**不 BYOK**。
- 黄金 query 已有独立真实 HyperGraphRAG 四门槛通过记录（`docs/knowledge-semantic-acceptance.json`）；该记录不表示 clean-room 样本自身使用真模型，也不等于工作台索引/检索链路已经端到端验证，且其语料已从产品货架摘牌（属历史测量，见 `docs/KNOWN-GAPS.md` G3）。
- 识图/生图/enrich 的真实模型能力仍需作者配置；样本不伪造这些结果。
- 安装器在替换前保留同盘旧样本备份，全部校验通过后才换入；失败可回滚。

## 可以试什么

1. 世界书：18 篇条目、标签树、双链、反链与图谱。
2. 正文：第 1–10 回纯净写作面、习惯命中、分析面板、故事源三形态与回目对偶。
3. 剧本：第 1–10 回剧本（21,284 字，多幕多角色），可试剧本↔fact 互转。
4. 故事源：144 条合法事实（77 条拍级事件，每条带章锚点／章内序／`causes`／`function`）、10 回章纲、剧情曲线、因果图、世界书关联与 wiki 派生。
5. 扮演：主线 6 节点、MCP 分局、第 1 章归档、角色/场景/BGM 素材。
6. 知识库：登记 `knowledge-packs/official-starter/`（官方样板 5 篇）可试全局目录、分类与检索；水浒语料按上面「配套知识库投影」重建到夹具区后再登记。

详细操作见 [`docs/DEMO.md`](../../docs/DEMO.md)、[`skills/build-project/SKILL.md`](../../skills/build-project/SKILL.md) 与 [`docs/FACT-FIRST.md`](../../docs/FACT-FIRST.md)。
