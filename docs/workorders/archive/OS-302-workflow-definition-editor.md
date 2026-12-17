# OS-302 · 定义界面编辑器（读全文＋存定义）

**状态：已验收**（2026-12-17 清账归档：实际交付已落地，门禁全绿 1664/1661/0/3；提交 4ad95b6；定义读写端点＋面板 JSON 编辑器）

日期：2026-12-14。分支：`develop`。来源：作者原话——「全部做，做完后给我一些截屏」，
对应 OS-297 末尾的**待裁定 2**（定义要不要给界面编辑）。

## 为什么要开这张单

OS-297／298 把定义搬成了数据、把落点做成了可配，但**写入通道只有「作者手放 JSON 文件」**：

- 想改一句提示词，得先知道 `<库>/.openstory/workflows/<id>.json` 在哪；
- 改错了没有校验，要等到起跑时才在编排器里炸；
- 想改内置定义，没有任何合法路径——手放一份同 id 文件只会被内置优先规则悄悄忽略（OS-298 第 5 例钉住的正是这事）。

「定义是数据」如果只有读通道，作者实际拿到的仍是一张不能碰的表。

## 交付

| # | 交付物 | 位置 | 说明 |
|---|---|---|---|
| 1 | 读全文端点 | `GET /api/workflow/definition?root=&id=` | 内置也照读（「拷一份当模板」的前提）；回 `source: builtin\|library` |
| 2 | 存定义端点 | `POST /api/workflow/definitions` | 形状先校验 → 内置 id 拒 → id/文件名一致 → 覆盖前留 `.history` |
| 3 | 写函数（唯一 I/O 点） | `src/host/workflowDefinitions.mjs` 的 `writeWorkflowDefinition` | 四条规则全在这一处；返回 `{ok, id, path, replaced}` |
| 4 | 路径口径修正 | `src/host/workflowStorage.mjs` 的 `definitionPath` | 原先写死 `base/definitions/`，与库内分支的 `workflows/` 对不上；改为跟 `storage.definitions` 走 |
| 5 | 面板编辑器 | `public/views/workflowViews.mjs`＋`public/app.js`＋`public/index.html` | `<details>` 折叠块：来源下拉＋载入／拷一份内置／保存；JSON 等宽字；错误回显分「状态／错误」两处 |
| 6 | 用例 | `test/workflowDefinitions.test.mjs` +6 例（含 2 例真 handler）／`test/workflowViews.test.mjs` +2 例／`test/workflowStorage.test.mjs` 改写 1 例 | 四条规则逐条断言；内置 id 回 `OVERRIDE_REJECTED`；备份真的落在 `.history` |
| 7 | 契约与门禁 | `src/api/contracts/workflow.mjs`＋`moduleCoverage.mjs`＋`numberAnchors.test.mjs` | 端点 158→160（宿主 94→96，模块独占仍 64） |

## 四条硬规则（写通道的全部约束）

1. **形状先过 `validateWorkflowDefinition`**：坏定义不落盘，错误逐条回给编辑器
   （`errors` 数组，作者看到的是「stages[0]：prompt／steps／gate 必须给一个」这种原话）。
2. **内置 id 一律拒**（`OVERRIDE_REJECTED`）：内置定义随代码走，覆盖它＝静默改掉所有人的默认。
   要改就「拷一份当模板」——面板上的按钮就是干这个的，自动把 id 改成 `<原 id>-copy`、名字加「（副本）」。
3. **文件名与 id 必须一致**：URL 给 `other-1`、定义里写 `short-1` 直接拒。
   否则列表显示一个名字、跑起来另一个（OS-298 第 6 例在读侧已钉过同一件事）。
4. **覆盖前留 `.history`**：`<库>/.openstory/workflows/.history/<id>.json.bak-<时间戳>`。
   与既有写协议同语义——手写定义被覆盖不可逆，不能只靠「我记得原文」。

## 前端两个不显眼但要紧的选择

1. **读通道不走 `request`**：`request` 会置 `busy` 并重渲染，而重渲染会把作者正在改的 JSON 冲掉。
   所以编辑器单独一条 `read`（`api()` 直读），只有保存才走 `request`。
2. **`<details>` 的展开态记在模块变量里**（`editorOpen`）：面板每轮轮询都会重渲染，
   不记就会在作者打字时自己合上。保存成功后重新渲染时仍展开，并把落盘后的规范化 JSON 读回来。

## 验收点

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| A1 | 首次保存能落盘，再列／再读都能看到 | 通过 | `workflowDefinitions.test.mjs` 第 13 例 |
| A2 | 覆盖库内定义留 `.history` 备份，`replaced=true` | 通过 | 第 14 例（真查目录） |
| A3 | 内置 id 拒写（`OVERRIDE_REJECTED`），且读侧仍是内置 | 通过 | 第 15 例 |
| A4 | 坏定义不落盘，`errors` 逐条带回，磁盘上不留痕 | 通过 | 第 16 例 |
| A5 | id 不一致／id 不合法先拒 | 通过 | 第 17 例 |
| A6 | 落点指进代码仓 → 拒写，一个字节不落 | 通过 | 第 18 例（真仓根） |
| A7 | 读全文端点：内置读得到（十段），不存在回 `NOT_FOUND` | 通过 | 第 19 例 |
| A8 | 存定义端点：200 带 `replaced`；内置 id 回 `OVERRIDE_REJECTED`；缺 body 回 `INVALID_ENTRY` | 通过 | 第 20 例 |
| A9 | 面板：编辑器在、内置时提前说「保存会失败，请先拷一份」、选中库内定义时该提示消失 | 通过 | `workflowViews.test.mjs` 6–7 例 |
| A10 | `definitionPath` 跟落点裁决走（库内 `workflows/`、env `definitions/`、直接给目录也认） | 通过 | `workflowStorage.test.mjs` 第 7 例 |

## 浏览器实测抓到的两个真问题（都已修，留痕）

真机点一遍才暴露的，不是单测能抓到的：

1. **保存失败的原文被读回错误盖掉**。`request()` 原先 `catch` 后把错误咽进 `state.workflow.error`
   就结束，编辑器拿不到失败事实，继续往下「回读刚存的定义」→ 回读 404 → 屏幕上只剩
   「没有这个工作流定义」，真正的「定义不合法：stages 至少要有一段」被挤没了。
   修法：`request()` 出错后 `throw`（面板顶部那行照旧显示），编辑器 `catch` 到就停、
   把服务端原文回显；`start`／`cancel` 各自 `catch {}` 吃掉（错误已由面板显示）。
2. **保存一按下去，正在改的 JSON 就没了**。保存会触发重渲染（定义列表要刷新），
   文本框跟着重建。修法：草稿留在模块变量 `draftJson` 里，渲染时回填（走 `esc()`，
   顺带把 `</textarea>` 这类注入也挡住）；`input` 事件持续更新草稿，
   所以连轮询触发的重渲染也不会吃掉未保存的编辑。
   同理，两行回显（状态／错误）也改成模块变量 + 渲染回填——数据取回来还会有一次异步 `render()`，
   直接写 DOM 会被冲掉。

## 未做（不许当已完成）

- **没有表单化编辑**：只给 JSON 文本框。表单（逐段填提示词、点选能力组合）是下一步，
  但先把「能改、改了能存、存坏会被拦」这条路走通；
- 没有版本对比／回滚 UI：`.history` 里有备份，但面板不给「看 diff／回滚」按钮；
- 没有从面板新建空白定义：现在靠「拷一份内置当模板」；
- 编辑器不锁并发：两个窗口同时改同一份定义，后保存的赢（备份留得住，但没有冲突提示）。

## 门禁（与本批 OS-301 合并实跑）

| 门禁 | 结果 |
|---|---|
| `npm test` | **1520 例 / 1517 过 / 3 跳过 / 0 挂** |
| `acceptance` | **35 过 / 0 挂 / 0 警** |
| `number-anchors --check` | ✓ 1520 例 / 35 门禁 / **160 端点** / `app.js` 9,240≤10,500 |
| `arch:check` ✓ · `api:doc:check` ✓（160 端点 / 23 模块）· `arch:map:check` ✓ · `branch:check` ✓ |

端点 158→**160**（`workflowDefinition` 读全文／`workflowDefinitionSave` 存定义，两枚都归宿主白名单：
定义落在库内或指定目录、写通道由宿主裁决，不归任何工作台独占。宿主 94→**96**，模块独占仍 64）。
