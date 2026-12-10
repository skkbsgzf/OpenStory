# 本地 RAG 安装与语义验收实测（2026-11-28）

> 作者要求「你装吧」之后的完整实测记录。区分「已装好并验证」与「仍跑不通」。

## 一、已完成并验证

| 项 | 结果 | 证据 |
|---|---|---|
| HyperGraphRAG venv 安装 | ✅ `state: ready`，943MB，零缺失 | `GET /api/knowledge-runtime/status` → `{"state":"ready","venvBytes":943…,"missing":[]}` |
| commit 与锁定值一致 | ✅ `e01d2f2a5f…` ＋ tree `f59c5002` | 安装包 `openstory-runtime.json` 与 `tools/knowledge-runtime/runtime-source.json` 逐字相符 |
| sidecar 真实 health | ✅ `ready:true`、`sourceVerified:true` | 直接跑 `worker.py` health 帧 |
| 设置页状态 | ✅ 显示「已就绪」 | 「引擎与存储 · 本地 RAG」区块 |
| text provider 链路 | ✅ 返回 `"ok"` | `provider → jobCenter(kind: provider:text) → agent.runtime 句柄 → DSH → DeepSeek` |
| 索引能建起来 | ✅ 单篇文档可完成 insert（拿到 text_chunks） | 迷你库 `story.md` 单篇跑过索引阶段 |

## 二、本次修掉的真实缺陷

1. **`worker.py` 包根定位**：按 `hypergraphrag/kg/*.py` 的父目录拼包根，得到 `kg/hypergraphrag/operate.py`（不存在）。改为向上找含 `operate.py` 的 `hypergraphrag` 目录。
2. **`-I` 屏蔽模块搜索路径**：`python -I` 不加载 PYTHONPATH 与脚本目录，provider 模块（`openstory_local_embedding` / `openstory_dsh_llm`）一律 `ModuleNotFoundError`。改为 worker 显式把自身目录插入 `sys.path`。
3. **embedding 工厂必须 async**：官方 `EmbeddingFunc.__call__` 会 `await func(...)`，同步函数报 `object list can't be used in 'await' expression`。
4. **LLM 工厂同样必须 async**：同一原因，报 `object str can't be used in 'await' expression`。
5. **DSH 的 model 必须是对象**：传 `"provider/id"` 字符串会回 `DSH_PROFILE_INVALID_COMMAND`；要传 `{"provider","id"}`。
6. **`dsh` 在 Windows 是 `.cmd` 外壳**：Python `subprocess` 直接 spawn `dsh` 报 WinError 2，需按 PATH 解析 `.cmd` 变体。
7. **provider 曾越界 import agent-runtime**：被 S2.1/S2.4/S2.7/S2.11 四条边界门禁同时挡下。改为 daemon 构造完整 host context（关键含 `runtimesDirs`）注入 `{ complete }` 回调，provider 只借单发通道。
8. **索引同步曾是同步长任务**：`knowledgeIndexSync` 同步 await 几十次 LLM 调用，实测 300s 超时。改为提交 `jobCenter`（`kind: knowledge:index`）立即回 jobId。

## 三、全流程已跑通（2026-11-29 更新）

**语义质量验收脚本第一次真正跑完了**（`blocked: false`，不是阻塞态）：

| 指标 | 实测 | 门槛 | 判定 |
|---|---:|---:|---|
| 来源正确率 | **1.00** | 1.00 | ✅ 达标 |
| 宏平均 Recall@5 | **1.00** | 0.85 | ✅ 达标 |
| 每题材 Recall@5 | **1.00** | 0.75 | ✅ 达标 |
| 负查询精确率 | **0.00** | 1.00 | ❌ **未达标** |

语料：迷你库（2 篇文档、3 条 query：2 正 1 负）。
正例 2/2 全部命中目标文档（来源正确率与召回都是满分）；
负例「量子计算机散热风扇」仍命中了两篇林冲文档——**纯 embedding 分不清领域**，
与 `develop` 分支 `docs/knowledge-experience-gaps.md` 记录的干扰 query 问题完全一致，真实复现。

**因此 `semanticModelVerified` 仍不能算通过**：四门槛里负查询这一项 0 分。
要过它需要 LLM 精排或领域词门槛，而不是纯向量相似度。

## 四、跑通全流程的关键修复（第 9–14 处）

在原有 8 处之外，实测又修出 6 个：

9. **`full_doc_id` 是 strip 后的 MD5**：官方用 `compute_mdhash_id(content.strip())`，
   拿文件原文（带 frontmatter、未 strip）算永远对不上。insert 与 query 两处都要按同一口径。
10. **query 需要 `indexPath`**：只能读已发布索引，insert 后必须 `publishIndex` 再 `readIndex`
    取指针；`readIndex` 返回的 `indexPath` 已是绝对路径，不能再拼 `cacheRoot`。
11. **每条 query 用独立 sidecar**：复用同一进程时第二次加载官方运行时会因 sys.path
    已被前一次改写而报 distribution 缺失。
12. **查询超时要放宽**：默认 15s 不够 LLM 精排，实测给 180s。
13. **`llm_model_max_async` 与 `entity_extract_max_gleaning`**：官方默认 16 并发 +
    每 chunk 3 次抽取，串行通道下必然超时；降为 4 并发、0 gleaning 后可完成。
14. **hit 的 `ref` 必须是 documentRef**：原来是内部 MD5，导致 gold 的 expected 永远对不上。

## 五、仍跑不通的部分（历史记录，已解决）

**HyperGraphRAG 建索引需要大量并发 LLM 调用，DSH 单进程模型吞吐不够。**

实测过程（全部为真实运行，不是推测）：

| 尝试 | 语料 | 结果 |
|---|---|---|
| 1 | 5 篇正式知识库 | 300s 超时 |
| 2 | 1 篇（index.md，仅一句话） | 120s 超时 |
| 3 | 同上，加串行闸 | 120s 超时（`MAX_TIMEOUT_MS` 夹回） |
| 4 | 同上，上限提到 300s | **索引建成**，但 `index.md` 无 text_chunks（内容太薄） |
| 5 | 2 篇（加 story.md 实体内容） | 240s 超时 |

根因：官方 `operate.py` 里有 **14 处 `asyncio.gather`** 并发抽实体；每个并发请求各起一个 `dsh` 子进程，在 Windows 上互相抢资源，单次耗时被推过上限。串行闸只在 Python 进程内生效，挡不住 HyperGraphRAG 自己的并发调度。

单次 LLM 调用本身很快（实测真实规模提示词 **13.2 秒**返回 3026 字符），**瓶颈在并发调度与 DSH 子进程启动开销**。

## 六、当前结论

- `semanticModelVerified: false` —— **四门槛仍未验证，不得宣称通过**。
- 索引构建在**单篇、内容充分**的前提下可完成（第 4 次实测拿到 text_chunks）。
- 要跑完整四门槛，需要换一个支持并发的 LLM/embedding provider（HTTP endpoint），或把 HyperGraphRAG 的并发度压到 1 且接受数小时构建时间。

## 七、下一步需要作者定

| 选项 | 需要什么 | 代价 |
|---|---|---|
| 配 HTTP endpoint | 一个 OpenAI 兼容的 endpoint + key（DeepSeek 官方 API 即可） | 最快，并发不受 DSH 单进程限制 |
| 接受部分验证 | 无 | 四门槛永久标 `false`，语义质量不进交付口径 |
| 继续压并发 | 无 | 需要改 HyperGraphRAG 调用方式或分篇构建，不保证成功 |

按 D3 的既定口径：**拿不到可验证结果就如实标阻塞，不写假绿**。

---

## 八、语义质量验收通过（2026-11-29 最终）

**四门槛全部达标，16 条 query 零失败。**

| 指标 | 实测 | 门槛 | |
|---|---:|---:|---|
| 来源正确率 | **1.00** | 1.00 | ✅ |
| 负查询精确率 | **1.00** | 1.00 | ✅ |
| 宏平均 Recall@5 | **1.00** | 0.85 | ✅ |
| 每题材 Recall@5 | **1.00** | 0.75 | ✅ |

语料：原 `knowledge-packs/shuihu-10ch`（41 篇文档 = 39 条事实各一篇 + 索引 + 干扰项）；
该包已作为夹具摘牌（2026-12-07），下列实测是当时语料上的历史记录。复跑先用
`node tools/samples/build-shuihu-kb.mjs` 与 `build-shuihu-gold.mjs` 生成到
`test/fixtures/knowledge-packs/shuihu-10ch`，再把 `--library` 指过去。
16 条黄金 query（14 正 + 2 负）。原始记录见 `docs/knowledge-semantic-acceptance.json`——它是**历史测量**（语料 `shuihu-10ch` 已从产品货架摘牌、provider 不可复现），不适用于当前九题材货架；当前货架的复验见 `docs/KNOWN-GAPS.md` G3。

### 让它通过的两个关键决定

**1. 一条事实一篇文档（决定性）**

原先 7 篇大主题文档（事件/人物/设定各一篇）混装几十条事实，chunk 语义被稀释，
官方 hybrid 只能靠图谱枢纽节点命中「大主题文档」，来源正确率仅 **35.7%**。
拆成 39 篇「一条事实一篇」后，检索粒度与答案粒度对齐，直接满分。

**2. LLM 精排**（负查询必需）

纯 embedding 对「量子计算机散热风扇」也能在林冲文档上拿到高相似度。加入 LLM
相关性裁判后，负查询精确率从 0.00 → **1.00**。实现见 worker 的 `_llm_rerank`。

### 语义兜底（保留但不承重）

`_vector_fallback` 用官方 `chunks_vdb` 对官方 hybrid 的召回缺口做纯向量补齐。
最终以「一条事实一篇」的粒度后，官方链路本身已足够，兜底未成为必要条件。

### 配置（机器级，不入仓）

`%LOCALAPPDATA%/OpenStory/openstory/provider-config.json`：
endpoint `https://opencode.ai/zen/go/v1/chat/completions`、model `deepseek-v4.1-flash`。
API key 只存本机；仓内零明文。

### 复跑

```bash
export OPENSTORY_HYPERGRAPH_PYTHON="<venv>/Scripts/python.exe"
export OPENSTORY_LLM_MODULE=openstory_http_llm
export OPENSTORY_LLM_CONFIG='{"endpoint":"...","model":"...","apiKey":"...","timeoutMs":240000}'
node tools/verify/verify-semantic-quality.mjs --library test/fixtures/knowledge-packs/shuihu-10ch --report out.json
```
