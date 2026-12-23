# OS-345：写行为不写否定（否定动作规则＋探针）＋归档布局归位（output/ 交付、tmp 清理、脚本归 tools）

- 日期：2026-12-23
- 状态：已交付（develop；否定动作规则未真跑验证）
- 验收面：agentic（代码/测试/归档布局可核；新写法效果待下一轮真跑）
- 来由：作者给的具体写法建议——「当你想写『他走过去，没拿那罐药』，不妨换个角度，写『他走过去，眼神在那罐药上驻留了片刻后又迅速挪走』：你写他没有做什么，对人物行为没有任何贡献，不如从侧面体现出他做了什么，通过细微行为、表情与反应来表现；这样能最佳地规避无意义的否定句式。」同轮另有两条待定：tmp 已迁移可清理；世界书只保留一处、不自造格式，缺能力向世界书提需求（另立 OS-346）。

## 1. 写行为不写否定（OS-345）

### 1.1 规则（真源：`skills/prose-craft`）
- 新增 §1.2「写他做了什么，不写他没做什么」：否定动作句对人物行为没有贡献，还容易变成无意义否定；改成侧写——眼神在哪停了一下又挪开、手指怎么收紧、话怎么咽回去、呼吸与脚步的快慢。
- 黑名单加一条「否定动作句代替行为」并给改法；并说明与「空无强调」（给空处加分量）的区别：两者都要换成「发生了什么」。
- 例外：事实与能力层面的否定可留（没有药了、他不是掌门、说不得）。

### 1.2 落地
- `skills/prose-craft/SKILL.md`：§1.2 新增＋黑名单条目。
- `src/modules/craft/defaultWorkflow.mjs`：S4.8 提示新增「**写行为不写否定（OS-345）**」；S5 提示同步。
- `src/host/workflowRunner.mjs`：写手 system 补一条；改稿回执新增「否定动作（只作观察，按 prose-craft 1.2 改侧写）」一行。
- `src/protocol/textProbes.mjs`：新增 `negativeActionProbe(input)`——点名「否定＋动作动词」的叙述句（跳过对话；排除「不动声色/不用说/说不得/看不见…」等固定说法与事实型否定）。
- `src/host/workflowAgents.mjs`：`readabilityLint` 新增 `negativeAction` 警告（≥2 处才报，只作观察）；返回体带 `negativeAction`。
- `src/host/workflowRunner.mjs`：`check_draft` 返回体带 `negativeAction`。

### 1.3 验证
- 探针实测：「她走过去，没拿那罐药。」「他没有说话，只把手按在桌上。」→ 命中；「屋里没有药了。」「他不是掌门。」「她把话咽回去。」→ 不误报。
- 新增单测 1 例（`test/workflowRunner.test.mjs`，OS-345）；全量 **1749 例 / 1746 过 / 3 跳过 / 0 挂**；验收 **35/0/0**。

## 2. 归档布局归位

- **交付件归 `output/`**：`output/creative-k3-sword/` 成为唯一归档交付包（`正文.md` / `方案.md` / `附卷.md` / `世界书/` / `怎么读.md`）；`output/` 与 `tmp/` 均不入库（`.gitignore` 已定）。
- **tmp 清理**：删除本流程遗留的临时产物（`tmp/os326-creative/runs/**`、`tmp/os332-micro`、`tmp/os340-micro`、`tmp/os3xx*` 试验目录、`tmp/deliver` 等）；`tmp/` 只保留与本流程无关的历史研究目录与日志。
- **工具归 `tools/`**：真跑脚本 `tmp/os326-creative/run.mjs` → **`tools/creative-run/run.mjs`**（相对路径与产出目录同步修正：产出落 `tmp/creative-runs/<case>-<tag>-<stamp>/`，隔离临时库与临时 LOCALAPPDATA 不变）。
- **事实只留世界书一处**（作者口径）：`src/host/workflowPlan.mjs` 的总方案「背景设定」不再复述地点／年头／世道，改为指向世界书归档（`世界书/方案/<bookId>/设定/背景.md`）；测试同步。

## 3. 遗留

- 否定动作规则**未真跑验证**：下一轮跑时看「否定代替行为」是否减少。
- 世界书词条结构（人物卡字段、模板、渲染视图）不在本轮自造，已立 **OS-346** 需求单向世界书模块提需求。
- `tmp/` 里与本流程无关的历史研究目录（`quality-lab`、`shots`、`momo-demo` 等）未清理，等作者定。
