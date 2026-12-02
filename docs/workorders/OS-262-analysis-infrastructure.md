# OS-262 分析基础设施：任务中心 / 结果落盘 / 任务球 / 模型链路

> 归属：OS-261 设计里的「轻任务挂后台、重任务走 runtime」的落地工单。
> 设计口径见 [OS-261](OS-261-analysis-modules-design.md) 的 P1–P4、任务中心接入、结果落盘三节；
> 本文只记代码落点、验收与踩坑，避免同一份设计抄两遍。

## 一、范围

| 子项 | 代码 |
|---|---|
| 分析任务提交到全局任务中心 | `src/api/contracts/system.mjs`（`analysisRun`）、`src/api/handlers/system.mjs` |
| 分析结果落库内本地文件 | `analysisStateGet/Put` + `.openstory/analysis/`、`.openstory/log/分析/` |
| 四 tab 面板与结果展示 | `public/views/analysisHub.mjs` |
| 任务球版式重做 | `public/views/jobBall.mjs`、`public/index.html`（`.job-panel` 段）、`public/app.js`（只留挂载） |
| 模型链路修复 | `src/modules/agent-runtime/chatUpstream.mjs`（`x-opencode-session`）、本机 `agent-config.json` |

## 二、关键决定

1. **分析短任务一律进任务球**：`POST /api/analysis/run` → `submitJob(kind='analysis')`，返回 jobId；
   前端轮询 `/api/jobs` 取 `result.text`。不再用「前端直等 ephemeral 流」的旁路。
2. **结果与正文版本绑定**：`textHash` 落 `analysis/<file>.json`；正文改过即显示「结果基于旧稿」。
3. **与 diff log 同树**：每次保存追加 `.openstory/log/分析/<yyyy-mm>.jsonl`（`op:"analysis"`），
   只记模块与 hash，不复制正文 diff。
4. **任务球版式固化**：球 44px／图标 18px／stroke 1.8；面板 360px；行 12.5/600、chip 10、状态 11；
   失败原因 11.5 两行截断；图标全部内联 SVG，不再混用字符。
5. **模型调用头**：opencode `/zen/go` 必须带 `x-opencode-session`，Pi 兜底与 endpoint kit 都补；
   401 那次是 dsh 自带凭据，不是用户 key 过期。

## 三、验收

- `POST /api/analysis/run` → `{ok,jobId}`；`GET /api/jobs` 可见 `kind=analysis`，任务球面板可展开；
- 真实模型（opencode/deepseek-v4.1-flash）点评两条：「主线未闭合」「开殿缺动机」；
  刷新浏览器后仍在（读 `.openstory/analysis/正文__001-….json`）；
- `.openstory/log/分析/2026-12.jsonl` 有 `op:"analysis"` 记录；
- `chapters` 7 条 flow、单测 32/32、静态 22 模块、`arch:map` 全过；
- 端点数 139 → 141，归属白名单与锚点/文档同步。

## 四、踩坑

- 大段替换 `analysisHub.mjs` 时误删 `paras` / `parseJson`，导致全部任务静默走本地降级；
- `system.mjs` 加 handler 漏 import `submitJob`，任务提交 500；
- reasoning 模型先吃 token，`maxTokens` 400/700 时 `content` 为空，需 1600；
- `an-perm` 改状态后不重绘，合入控件不出现；
- 新增视图文件后 `arch:stats` 必须重跑（视图文件数 23→25）。
