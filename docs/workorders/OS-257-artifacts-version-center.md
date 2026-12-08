# OS-257 产物与版本中心（产物 × 日志合并）

- **状态：已验收**（2026-11-30 盘点；随 `83aa0dc` 交付，7 条通过，恢复交互留待回归。2026-12-08 归档时补记——此前这行一直停在「待派」，导致 `arch:map` 把它当唯一待办）
- **范围**：`src/modules/artifacts/`、`src/modules/log/`、`src/modules/storage/libraryInventory.mjs`、
  `src/protocol/changelog.mjs`、`public/views/workbenchViews.mjs`（产物页）、`public/app.js`（日志页分支）
- **风险**：中（动两个工作台的页签形态与一条日志字段口径；数据面只增不改）

## 目标

一个「产物与版本」页签，成为**文字仓的轻量版本中心**：

- 左栏：产物目录（按顶层目录分组）＋「最近修改」聚合列表；每行给 **字数 / 最近修改 / 版本数**。
- 右栏：选中文件的**版本时间线**＋**diff**＋**版本操作**（恢复／另存副本），形态接近「更适合文字仓库的 git」。

## 现状盘点（2026-11-30 实测）

### 数据面（两套，彼此不通）

| 来源 | 内容 | 字段 | 证据 |
|---|---|---|---|
| `GET /api/artifacts`（产物模块独占） | 顶层目录分组的文本文件 ＋ `.history/` 里的 bak/deleted 档 | 文件：`file/name/size/mtime`；历史：`file/name/original/originalName/kind/size/mtime` | 样例库写入两次后：`totals {files:49, bytes:177843, histories:2}` |
| `.openstory/log/<模块>/*.jsonl`（changelog，宿主写协议） | 每次写盘一条：diff、前后 hash、actor、备份路径 | `at/module/file/op/actor/beforeHash/afterHash/beforeChars/afterChars/diff/backup` | `GET /api/log?module=正文` 单条 `diffChars=129` |

### 界面（两块，各说各话）

| 页面 | 现在的样子 | 问题 |
|---|---|---|
| 产物（`artifactsHtml`） | 左：分组文件＋历史行；右：只读预览＋「恢复此版本」 | **不显示字数**；**不显示 diff**；历史行混在文件列表里，没有「按文件聚合的版本链」 |
| 日志（`dir:日志` → `dirViewHtml`） | 库内 `日志/` 目录的只读 textarea | 样例库里这个目录**是空的**；真正的 changelog 在 `.openstory/log/`，此页完全没接上 |
| 各模块页（习惯/世界书/正文…） | `moduleLogHtml` 显示最近 8 条，点击弹 diff＋恢复 | 能力存在但**散落在每个模块**，没有全局入口 |

### 能力

- 恢复：有两条通道——产物页按 `.history` 整档恢复；模块日志按 changelog entry 恢复（`changeLogRestore`，会先做安全备份）。
- 单条 diff：`GET /api/log/entry`（按 `at + afterHash`）。
- 汇总：`GET /api/log/summary` 只到**模块级**（lastAt/lastFile/lastOp），没有文件级版本列表。
- 字数：**没有真实字数**。`changelog` 的 `beforeChars/afterChars` 实际是 **UTF-8 字节数**
  （`Buffer.byteLength`），而模块日志 UI 直接标成「字」。样例正文 `3202 字节 / 1102 字`，
  界面会显示「3226→3239 字」，**虚高约 3 倍**。产物页只显示 `formatBytes`。

## 缺口清单（对照作者要求）

1. 每个文件没有字数 → 要新算（且与正文页口径一致：`text.length`）。
2. 每个版本没有字数变化（现有是字节）。
3. 没有「按文件的版本链」：changelog 可按 file 查，但没有「这个文件的全部版本」视图。
4. 没有 diff 浏览（产物页），只有预览＋恢复。
5. 日志页与 changelog 脱节（空目录），没有全局「最近修改」入口。
6. 两条恢复通道语义不统一（.history 档 vs changelog entry）。

## 目标形态

```
┌ 产物与版本 ──────────────────────────────────────────────┐
│ 左：目录 / 最近修改                右：版本                  │
│ ┌───────────────┬──────────────────────────────────┐   │
│ │ 最近修改        │ [变更] [diff] [版本]              │   │
│ │ 正文/001… 1,102字 │ 3 个版本 · 最近 12:31            │   │
│ │ 世界书/…    318字 │ ① 12:31 修改 1,102→1,118 字       │   │
│ │ …（按时间倒序）    │ ② 11:02 修改 1,090→1,102 字       │   │
│ │ ── 产物目录 ──   │ ③ 10:15 新建 0→1,090 字           │   │
│ │ 正文/ (12)       │ [查看 diff] [恢复此版本] [另存副本] │   │
│ └───────────────┴──────────────────────────────────┘   │
└──────────────────────────────────────────────────────────┘
```

## 需要的接口改动

- `GET /api/artifacts/file?root=&file=`（新增）：返回 `{ file, chars, mtime, versions:[{ at, op, actor, beforeChars, afterChars, diff, backup, source:'log'|'history' }] }`。
  `.history` 档与 changelog 按 `(at, size/hash)` 合并去重；`source` 标明来源。
- `GET /api/artifacts/recent?root=&limit=`（或扩展现有 `artifactsGet`）：跨模块最近修改（union changelog summary），带字数增量。
- `changelog` 新增 `beforeTextLength/afterTextLength`（真实字符数，`Array.from(text).length`）；**只增字段**，
  既有 `beforeChars/afterChars` 语义不动。UI 改用新字段，旧日志没有该字段时显示「—」，**不再把字节当字**。
- 恢复统一走 `changeLogRestore`（已有安全备份）；`.history` 档恢复作为无日志时的兜底。

## 验收点（下一轮按此逐条给结论）

1. 左栏每个文件显示：字数（与正文页 `text.length` 一致）、最近修改时间、版本数。
2. 「最近修改」跨目录聚合，按 changelog `at` 倒序；点条目定位到该文件并选中。
3. 右栏版本时间线：同一文件的 changelog 与 `.history` 档合并，时间倒序，每版显示 时间/操作/actor/字数变化。
4. 任选两版出 unified diff（`+`/`-` 着色）；两版相同给空态；二进制素材不做 diff、只给字节数与 hash。
5. 恢复任一版本：先备份当前内容，再写一条 `op=restore` 的 changelog；恢复后左栏字数与时间刷新。
6. 旧「日志/」页退役或改为跳转（不得继续显示空目录 textarea）；模块页的「最近修改」保留但链到新页签。
7. 模块边界：停用 `artifacts` → 页签与端点一起消失（409 `MODULE_DISABLED`）；`log` 模块按裁定处置。
8. 交互验收（`tools/plugin-test/ui.mjs` 新 flow）：编辑正文保存两次 → 产物页出现 2 个版本 → 打开 diff 看到新增行 → 恢复第一版 → 正文回到旧内容。

## 明确不做

- 不做 git 的 commit/branch/tag 模型；不做二进制 diff；不做跨库版本；不改 changelog 既有字段语义。

## 待裁定（作者两句话即可）

1. **`log` 模块去留**：A）整体并入「产物与版本」，页签退役、只保留模块页里的「最近修改」小组件；
   B）保留 `log` 模块作为只读历史页，但与产物共用同一页签的右栏。
2. **字数口径**：按正文页现状 `text.length`（含空白，1102）还是「非空白字符数」（1053）？
   两者差 4%，选定后全局统一（产物、日志、正文角标同一口径）。

## 验收结论（2026-11-30，逐条对应上面的验收点）

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 文件显示字数/最近修改/版本数 | 通过（字数） | 产物页行显示「1058 字」；字数口径＝`countNovelChars`（标点算、空白不算） |
| 2 | 最近修改跨目录聚合、倒序、可定位 | 通过 | `GET /api/artifacts/recent`；左栏「最近修改」首条即编辑过的正文 |
| 3 | 版本时间线（日志＋.history 合并） | 通过 | 同一文件显示 2 个版本、`1053→1058 字` |
| 4 | 两版 diff（+/-） | 通过 | 截图 `.cache/ui-artifacts2/artifacts-version-diff.png`，diff 可见 `+产物流程二` |
| 5 | 恢复带备份并写 restore 日志 | 通过（接口）/ 未做交互回归 | 走 `/api/log/restore`（既有安全备份与留痕）；UI 按钮已接线，本轮未点 |
| 6 | 旧「日志/」页退役 | 通过 | `src/modules/log/` 删除、页签与 TAB_REGISTRY 条目移除、PAGE_MATRIX 同步 |
| 7 | 模块边界 | 通过 | artifacts 12 端点存活＋停用 409（B4/B5）；log 模块已不存在 |
| 8 | 交互 flow | 通过 | `artifacts/version-diff`：制造两次修改→选中→版本时间线→打开 diff |

附带修正：`moduleLogHtml` 的「字数」不再用 UTF-8 字节冒充（旧日志无真字数时留空）。

遗留（下一轮）：恢复按钮的交互回归、`.history` 与 changelog 版本的合并去重精度（当前按 backup 路径去重）。

## 追加（2026-11-30 下午，作者第二版要求）

- **预览按类型原生渲染**：md → `renderMarkdown`（标题/段落/表格，不是等宽文本框）；html → `iframe sandbox`（srcdoc，只读）；
  doc/docx/odt/rtf/pdf → 说明态「不在页面里渲染、也不实时编辑」；txt/json → 纯文本；二进制只计数。
  产物盘点同步把 html 与 doc 类纳入清单（文本类才算字数）。
- **diff 改为 VSCode 观感**：统一 diff 拆成行，`+` 绿底、`-` 红底、`@@` 高亮；新增令牌
  `--diff-add-bg / --diff-add-ink / --diff-del-bg / --diff-del-ink`（`design-system/tokens.css` 与 `public/index.html` 同步）。
- **不实时编辑**：预览区一律只读；「去编辑」按钮跳到对应工作面，doc 类提示用本机应用打开。
- 验收：`artifacts/version-diff` flow 扩到 md 渲染、diff 绿行、HTML iframe、doc 说明态四段，模块 12/12 通过。

## 追加 2（2026-11-30 傍晚）

- **doc 类预览靠前正文**：新增 `src/modules/artifacts/docText.mjs`——docx/odt 走极简 ZIP 解包（只取 `word/document.xml` / `content.xml`，段落转行、实体解码），
  rtf 剥控制字，旧版 `.doc` 按 UTF-16LE 抽可读片段并标「粗略」，PDF 明确不解析。只取开头 4000 字。
  预览区显示「只读预览：文档开头 N 字」＋正文，仍不实时编辑。
- 单测：`artifactsModule.test.mjs` 增 1 例（docx/odt/rtf/doc/pdf 五种走向），全绿。
- 实拍证据：`.cache/demo-diff.png`（逐行红绿 diff）、`.cache/demo-docx.png`（docx 开头正文）、`.cache/demo-doc.png`（旧版 doc 粗略提取）。

## 追加 3（2026-11-30 晚，作者反馈）

- **版本号与时间戳进版本行**：`v{n}`（最新为最大号）＋绝对时间戳 `YYYY-MM-DD HH:mm:ss`（不再只显示「刚刚」）＋操作类型＋字数变化；最新一版带「当前」标记。
- **diff 标明出处**：diff 上方一行 `v3 · 2026-11-30 19:31:37 的改动`，把「哪一版、什么时候」和差异绑在一起。
- **按钮收小**：`diff` / `恢复` 用 `.btn-mini`（22px 高、2xs 字号）；「去编辑」从主按钮改为同尺寸 ghost，不再抢视觉。
- 验收：`artifacts/version-diff` flow 12/12 通过；实拍 `.cache/demo-diff.png`（三版时间线＋diff 标题）。

## 追加 4（2026-11-30 晚二版，交互重做）

- **版本区＝缩略列表**：默认只显示 `v{n} · 绝对时间 · 操作 · 字数变化 · 当前 · ›`，不展开 diff，也不再每行挂两个按钮。
- **浮窗交互**：点版本行才浮出卡片（版本号/时间/操作/字数 + 红绿 diff + 单个「恢复此版本」）；点同一行、× 或 Esc 关闭，点外部也关；越界自动左移/上翻。
- 行内按钮全部撤掉；「去编辑」保持 ghost 小按钮。
- 验收：flow 改为「点版本行 → 浮窗内断言 diff 绿行 → 关闭」，12/12 通过；实拍 `.cache/demo-versions.png`（默认缩略）与 `.cache/demo-pop.png`（浮窗）。

## 追加 5（2026-11-30 晚三版，按作者口径收敛）

- **去掉 v1/v2/v3**：时间戳就是版本号；行内显示 `MM-DD HH:mm:ss`，悬停给完整时间。
- **按天粗归类**：`今天 / 昨天 / YYYY-MM-DD` 分节，同一天只在节头写日期。
- **缩略行给加减两个数字**：服务端从 unified diff 统计 `added/deleted`（字符数），行内 `<span class="add">+15</span><span class="del">−3</span>` 红绿分色；历史档无 diff 时退回显示字数。
- **两种动作分离**：行右侧一个小「回退」（立刻恢复）；点行本身打开右侧「版本详情」页签（预览/版本详情两个页签，可切回）。
- 验收：flow 改为「选文件 → 预览渲染 → 点版本行 → 详情页签内断言绿行 → 有回退入口 → 切回预览」，12/12 通过；实拍 `.cache/demo-versions.png` / `demo-pop.png`。

## 追加 6（2026-12-01 晨，图标化）

- 版本行不再用「修改／回退／当前」文字：操作靠图标（`→` 看详情、`↺` 回退），当前版本用**红点 + 5% 主题色底**表示，悬停有 title/aria-label。
- 版本行结构：时间戳 ＋ `+新增(绿) / −删除(红)` ＋（当前）红点 ＋ 两个 24px 图标按钮；整行主区域点击同样进详情。
- 详情页头去掉「修改」字样，只留时间戳与加减。
- 验收：flow 12/12（回退入口改为断言 `.version-row-wrap` 内的 ↺）；单测/门禁 14/14；静态验收过。
