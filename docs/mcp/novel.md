# 小说与章节域

小说章节落在 `正文/NNN-标题.md`，剧本载体按库的章节契约使用同类 `NNN-标题.md` 文件；NNN 是三位编号。写作规矩来自习惯表，事实依据来自故事源，候选剧情可来自推演，但章节工具本身只负责载体文件的读取、写入与命名。

## 工具

| 工具 | 必填参数 | 用途与边界 | 最低确认 |
|---|---|---|---|
| `openstory_novel_list_chapters` | `root` | 列默认正文目录的编号、标题、字数；写前先定位章号 | read |
| `openstory_novel_read_chapter` | `root,file` | 读完整 md 源文；`file` 是库内相对路径 | read |
| `openstory_compose` | `root,chapter` | 写第 N 章前的备课包：大纲格（`正文/大纲/part-NN.md` 的 `## 第N章` 节）＋世界书格（≤8 条；`view=writer` 缺省只到第 N 章，`author` 全知且输出恒含 writer 全部条目）＋前情格（目标书 1..N−1 章摘要 ≤2000 字，缺 enrich 时用该书 fact 事件标题兜底并标 `recap.degraded=no-enrich`；有 wiki 但 N 前无摘要标 `no-summary`）。`bookId`：库里多本事实书时必须指定（不给报 `INVALID_ENTRY`），只有一本时自动用；前情与兜底全部按该书过滤。纯投影不写盘，三格各有独立预算，裁剪记 `clipped[]` | read |
| `openstory_prose_render` | `root` | 文学转换器（第 ② 层：把「情节」与「文学」切开）。给拍表（或从故事源 plot 事件兜底，多本事实书要 `bookId`）＋`styleId`，产出**渲染契约**：内容锁（每拍事件/物证/代价，写手不许增删）＋文风限值（来自 text 文风指纹）＋提示词（明写「你只负责语言，不负责情节」）。传 `text` 才校验并回 `check`（内容兑现率＋文风逐条）；不传只出契约，不假装验过。纯投影不写盘 | read |
| `openstory_agent_picks_get` | `root` | 读本库显式选择的技能与文风（`picks:null`＝没选过，注入走体裁缺省）。11 个 `style-*` 默认全剔除，文风必须显式单选 | read |
| `openstory_agent_picks_set` | `root` | 写显式选择：`skills` 多选（不许混 `style-*`）、`style` 最多一个；**整份覆盖**，写前先 `openstory_agent_picks_get` | create |
| `openstory_novel_write_chapter` | `root,file,text` | 整章覆盖，不是增量 patch；备份原稿并返回 `factStale` 与习惯命中 | create |
| `openstory_novel_new_chapter` | `root` | 取最大编号加一、三位补零新建空章；`title` 可省略，缺省标题来自写作套件 | create |
| `openstory_novel_delete_chapter` | `root,file` | 把原稿挪入 `.history`，不是真删；返回备份路径 | restore |
| `openstory_chapters_rename` | `root,file,title` | 只换标题段、保留编号；目标冲突拒绝，只允许正文/剧本载体路径 | create |

## 渲染契约（写正文的语言纪律）

写正文时「内容」和「文学」是两件事。`openstory_prose_render` 把这条纪律变成可核对的契约：

1. **写前拿契约**：给拍表（或让工具从故事源 plot 事件兜底）＋可选 `styleId`，拿回 `contract`。
   `contract.content.locked` 是**内容锁**——每拍的事件、物证、代价都定死了，写手只能决定语言；
   `contract.style.limits` 是**文风限值**（句均、短句占比、对话占比、段均…），来自 `text` 的文风指纹；
   `contract.prompt` 是给写手的提示词，开头一句是「你只负责语言，不负责情节」。
2. **写完复核**：把写好的正文作为 `text` 再调一次，返回 `check`：
   `check.content.coverage` 是内容兑现率（物证用「引号串／数字／n-gram」三路锚判定，
   忠实改写不算漏），`check.style[]` 是文风逐条实测。
   **这是代理判定**：`check.content.judgment="anchor-proxy"`、`judgmentApplied` 与 `judgmentNote` 随报告返回
   （`notes` 里也有同一句）。它只说明「物证有没有落到正文」，不校验位置、上下文与逐拍顺序——
   别拿它当文学质量结论。

边界：`check` 只在传了 `text` 时才算，没传不回空结论。`styleId` 找不到对应指纹包时按 `INVALID_ENTRY` 拒，
不静默降级成「无限值」。文风单选——要换风格先 `openstory_agent_picks_set` 改选择。



- `openstory_novel_write_chapter` 接收完整章节 `text`。先 `openstory_novel_read_chapter` 确认目标，再把完整结果传回；它不是补丁接口。
- 覆盖写会备份原稿，响应中的 `backup` 是人工恢复线索。`openstory_novel_delete_chapter` 同样是备份式删除。
- 文件名使用 `NNN-标题.md`。新章用 `openstory_novel_new_chapter` 取号，不猜编号；重命名用 `openstory_chapters_rename`，不在写正文时偷偷改文件名。
- 章节写工具只落正文/剧本载体目录。写 `故事源/` 会被拒；写 `世界书/` 使用 `openstory_reference_write_note`。
- `factStale: true` 表示正文比故事源事实新。它**不表示 enrich 会自动补 fact 主档**：合法 fact 变更走 `openstory_fact_books` → `openstory_fact_entries` → `openstory_fact_entries_import`；需要重建跨章实体、因果等派生 wiki 时再运行 `openstory_enrich_run`。

## 典型任务流

**续写下一章**

```text
1. openstory_habits_read {root}                      → 作者写作规矩
2. openstory_novel_list_chapters {root}               → 当前最后一章
3. openstory_fact_books {root}                       → 定位事实书
4. openstory_reference_index {root}                  → 找人物、纪律、伏笔
5. openstory_novel_read_chapter {root,file}           → 读上一章
6. openstory_fact_entries {root,bookId}              → 核对事实依据
7. openstory_novel_new_chapter {root}                → 取新章路径
8. openstory_novel_write_chapter {root,file,text,confirm:"create"} → 完整落盘
```

**改写一章**

```text
1. openstory_novel_read_chapter {root,file}
2. openstory_analysis_chapter {text:"原文"}           → 文风与 AI 味基线
3. 按习惯表改写
4. openstory_novel_write_chapter {root,file,text,confirm:"create"}
5. openstory_analysis_chapter {text:"改写稿"}         → 对照指标
```

**仅调整标题**

```text
openstory_chapters_rename {root,file,title:"新标题",confirm:"create"}
```

标题不含 `NNN-` 前缀。若库有回目式标题纪律，应先读世界书中的纪律笔记，再决定 `title` 内容。
