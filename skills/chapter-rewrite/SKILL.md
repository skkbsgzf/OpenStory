---
name: chapter-rewrite
description: 按作者给的方向重写一整章，结果只落成提案，作者采纳才进正文。
tools: [openstory_novel_read_chapter]
output: proposal
domain: prose
category: transform
genres: ["*"]
vendor: skkbsgzf
version: 0.2.0
---

## 何时用

作者说「这一章重写」「按这个方向再写一遍」「把开头改狠一点」时。

## 可用性

`openstory_novel_read_chapter` 可读取原章。OpenStory 当前没有可直接保存改写稿的工具，该保存能力不可用；重写稿只在回复中作为提案交付，由作者采纳，不自动落盘。

## 步骤

1. 用 `openstory_novel_read_chapter` 读原章，记下字数；需要前后文时再读相邻章。
2. 先复述这次要改的三件事（视角、节奏、具体段落），一句话一条，等作者点头或按原指令执行。
3. **改稿前自检（OS-312，与编辑点评面板／创作工作流同一套口径）**：
   - 原章先过一遍质感读数（引号对话占比／感官通道／套词命中／直陈心理／句长σ）——只是观察，不当阈值；这份读数与「编辑点评面板 · 质感读数」卡片是同一套算法（`src/protocol/textProbes.mjs` 的 `textureProbes`）。
   - 若作者或上下文给了本文 rubric，逐条对照粗覆盖（`rubricCheck`）；若只知题材，可查同体裁 rubric 库 `src/protocol/genreRubrics.mjs` 的 `rubricLibraryFor({ idea, genre, title })` 作启发——库是 8 例真跑主编单沉淀的参考，不是模板，不照抄。
4. 写完整一章作为提案，不直接覆盖正文，也不声称已经保存。改稿方向以作者指令为准；自检读数只用来提醒「哪些地方读起来干/齐/在交代」。
5. 告诉作者改动幅度（字数变化）、主要调整点、以及改前→改后的质感读数变化（一行即可），并给出完整重写稿供作者采纳。

## 禁止

- 不越过提案直接声称「已改好正文」。
- 不删改其他章节，不顺手重排结构。
- 不复用旧稿里没过审的句子来凑字数。

## 数据契约

契约登记在 `next/skills/contracts.mjs`（`SKILL_CONTRACTS['chapter-rewrite']`），装配方按它裁剪事实包：

- requires：plot 层（当前章事件，跨度 `current + before:1 + after:1`）＋ character 层（全场角色锚点，`knowledgeOf: cast`）。
- produces：`plot` 正文增量（`mode: author`，落 `draft`）；触发新设定时另出 `worldview` 条目（`mode: author`，落 `proposed`，不直写 adopted）。
- 文风约束不在 fact 三层里（ADR S1 已把 style 解耦到能力包）：由装配方从文风能力包另行补给，不塞进事实包。
