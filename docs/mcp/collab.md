# 人机协同原语（OS-304）· 提问卡／批注／冻结／改稿

创作不是一条全自动流水线。作者 2026-12-15 定的三阶段是**人机协同 → 全自动 → 人机协同**：
先跟作者把细节问清楚、确认大纲，再让工具链自己跑（事实沉淀、编排、一致性、文风），
成稿之后由作者在文稿上批注，Agent 按批注与沉淀数据改稿。这四个域就是两端「人进来」的地方。

**数据落点**：全部落 `<库>/.openstory/collab/*.json`（`asks.json`／`annotations.json`／
`freezes.json`／`revisions.json`）。它们是**过程数据**（人怎么说、怎么改），不是作品事实，
所以**不进故事源**（故事源只收 `worldview`／`character`／`plot` 三层的作品事实）。

## 工具

| 工具 | 必填参数 | 用途 | 确认 |
|---|---|---|---|
| `openstory_collab_ask_create` | `root,bookId,questions` | 建提问卡：每问 `{ id?, ask, why?, options?, default?, required? }`；`default` 必须在 `options` 内 | create |
| `openstory_collab_asks` | `root` | 读提问卡：`status`（open／answered）、`missing`（还差哪几题）、`answers`；可选 `bookId`／`status` 过滤 | read |
| `openstory_collab_answer` | `root,askId,answers` | 提交作答（可分批）；只认本卡题号，未知题号直接拒；必答齐了才转 `answered` | create |
| `openstory_collab_annotations` | `root` | 读批注：锚点（`chapterFile`＋`scope`／`section`／`para`）、`kind`、`note`、`status`；可选 `bookId`／`chapterFile`／`status` 过滤 | read |
| `openstory_collab_annotate` | `root,bookId,chapterFile,note` | 写批注；`scope` 缺省 `paragraph`（需 `para` 从 0 起），`section` 需 `section` 正整数；`quote` 给了会核对是否在正文里（`quoteFound` 如实回） | create |
| `openstory_collab_revise` | `root,bookId,chapterFile` | 按该正文所有 open 批注改稿：调一次模型做最小改动，写回走 `.history` 备份，批注转 `resolved`，留 `revisions.json` | create |
| `openstory_collab_freeze` | `root,bookId,scope,target` | 冻结章／节：`chapter` 的 target 是正文文件名，`section` 的 target 是「正文/第01章.md#3」；同目标重复冻结覆盖不堆叠 | create |

## 用法一：Stage1 —— 问清楚再动笔

```text
1. openstory_collab_ask_create { root, bookId, title:"开篇设定确认", questions:[
     { id:"q1", ask:"主角叫什么？", why:"写作时要统一称呼" },
     { id:"q2", ask:"基调偏冷还是偏暖？", options:["冷","暖"], default:"冷" } ] }
   → 得 ask.id（status=open）
2. 等作者作答（界面或对话里给答案）——**agent 不许替作者编答案**
3. openstory_collab_answer { root, askId, answers:{ q1:"沈岚", q2:"冷" } }
   → status=answered、missing=[] 才算定稿
4. 拿 answers 去更新大纲／后续段输入
```

分批答是允许的（`status` 停在 `open`、`missing` 点名还差哪题）；答完之前不要往下推进设定类工作。

## 用法二：Stage3 —— 作者批注 → 最小改动改稿

```text
1. openstory_collab_annotate { root, bookId, chapterFile:"正文/第01章.md",
     scope:"paragraph", para:2, kind:"节奏", note:"这一节收得太急，补半拍", quote:"她把灯关了" }
   → quoteFound=true 表示引文真在正文里；false 说明锚错了，回头核对
2. openstory_collab_annotations { root, chapterFile:"正文/第01章.md", status:"open" }
3. openstory_collab_revise { root, bookId, chapterFile:"正文/第01章.md", constraints:"别动结尾" }
   → { resolved, before, after, revisionId }
```

改稿的硬口径（不靠提示词自律，靠代码判）：

- 指令里写明「改哪里／改成什么／**不许动哪里**」——未批注的段落要求原样返回；
- 模型输出明显不对（空、残留代码块围栏、短于原文 60%）直接拒 `INVALID_ENTRY`，**不写盘、不消耗批注**；
- 写回只用带 `.history` 备份的原写通道，原文进 `正文/.history/`。

## 用法三：冻结 —— 认可的东西不许悄悄被改

作者认可的章／节可以打冻标记。冻结的意思是「后续重跑与改稿**默认**不能碰，要动用显式解冻」，
不是「永久只读」。冻结表在 `freezes.json`，同目标重复冻结是覆盖。

## 与 workflow 的关系

- 暂停段（`pause` 形态）：流水线跑到这里停下等人，`record.status = 'paused'`、`record.pause`
  记下要等什么；若 `pause.askId` 指向一张提问卡，**那张卡答完**才放行（`resume:true` 重跑同一作品）。
- 注入清单（`inject`）：阶段定义里声明「把上游某张表在指定那节摊进提示词」
  （默认定义里 S3.5 的计划表 → S5 第 18 节），只渲染、不改数据。

## 边界

- 批注与答案都是**作者的原话**，Agent 只搬运不改写；`note` 必填，空批注不收。
- 批注的 `kind` 只收词表：`不要解释`／`节奏`／`加物证`／`改人称`／`其他`。
- 改稿不删批注：处理过的转 `resolved` 留作历史，`revisions.json` 记下改前改后长度与时间。
