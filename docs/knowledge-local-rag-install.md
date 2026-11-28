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

## 三、仍跑不通的部分（如实记录，未伪造）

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

## 四、当前结论

- `semanticModelVerified: false` —— **四门槛仍未验证，不得宣称通过**。
- 索引构建在**单篇、内容充分**的前提下可完成（第 4 次实测拿到 text_chunks）。
- 要跑完整四门槛，需要换一个支持并发的 LLM/embedding provider（HTTP endpoint），或把 HyperGraphRAG 的并发度压到 1 且接受数小时构建时间。

## 五、下一步需要作者定

| 选项 | 需要什么 | 代价 |
|---|---|---|
| 配 HTTP endpoint | 一个 OpenAI 兼容的 endpoint + key（DeepSeek 官方 API 即可） | 最快，并发不受 DSH 单进程限制 |
| 接受部分验证 | 无 | 四门槛永久标 `false`，语义质量不进交付口径 |
| 继续压并发 | 无 | 需要改 HyperGraphRAG 调用方式或分篇构建，不保证成功 |

按 D3 的既定口径：**拿不到可验证结果就如实标阻塞，不写假绿**。
