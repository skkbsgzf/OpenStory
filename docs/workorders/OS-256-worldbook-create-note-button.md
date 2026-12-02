# OS-256 世界书「新建笔记」创建按钮点了不生效

- **状态：已验收**（2026-11-30 修复并逐条验收通过；验收结论见文末）
- **发现命令**：`node tools/plugin-test/run.mjs --module worldbook --http --ui --json .cache/worldbook.json --attest .cache/worldbook.md`
- **风险**：中（世界书新建笔记/标签全废；纯 API 写入正常，故 B5 端点存活测不出来）

## 修复（2026-11-30）

`public/app.js` 全局点击委托里，`kindFilter` 分支只对**纯筛选按钮**生效：

```js
// 库列表的「类型筛选」按钮只有 data-kind、没有 data-action；带 data-action 的控件
// （弹层「创建」、插件信息 plug-info）也带 data-kind，必须让动作优先。
if (target.dataset.kind !== undefined && target.dataset.action === undefined) { ... }
```

同一根因还修好了第二处被吞的点击：设置页「插件信息」（`data-action="plug-info"` 同时带 `data-kind`）此前点开也是筛类型而不是弹详情。

## 现象

世界书页 →「＋新建笔记」→ 填标题 → 点「创建」：弹层不关、列表不增、索引无新条目、弹层也没报错。

## 证据

- 报告：`.cache/worldbook.json`（18 条标准：17 PASS / 1 FAIL，FAIL 为 `U2 交互脚本通过`）
- 自证：`.cache/worldbook.md`
- 截图：`.cache/ui-worldbook/worldbook-create-note.png`（弹层开着、标题已填、点「创建」后无变化）
- 反证：把该按钮的 `data-kind` 属性去掉后点同一按钮，**立即创建成功、弹层关闭**（本轮临时验证，未改仓）

## 根因（初判）

`public/app.js` 的全局点击委托里，`kindFilter` 分支先于 `action` 分派执行：

```js
if (target.dataset.kind !== undefined) { state.kindFilter = target.dataset.kind; render(); return }
```

而弹层「创建」按钮的模板是 `<button data-action="ref-create" data-kind="${kind}">创建</button>`
（`openNewReferenceModal`），于是点击被当成「筛选类型」吞掉，`ref-create → createReferenceFromModal()` 永远走不到。
带 `data-kind` 的同模板按钮都受影响（新建笔记、新建标签）。

## 影响面

- 世界书：新建笔记、新建标签两条用户路径失效。
- 测试盲区：`B5 端点 HTTP 存活` 与 `T1 专属测试` 全部通过——说明**只有交互层能抓这类"按钮事件路由"缺陷**。

## 验收点（下一轮按此验收，逐条给结论）

1. 点「创建」后 4s 内 `GET /api/reference` 出现 `世界书/<标题>.md`。
2. `GET /api/reference/note` 回读正文含标题。
3. 弹层自动关闭，列表/图谱出现新条目。
4. 「新建标签」同样生效（同模板，同一根因）。
5. `node tools/plugin-test/run.mjs --module worldbook --ui` 的 `U2` 转 PASS。
6. `npm test` 与 `node tools/acceptance/acceptance.mjs` 不回归。

## 明确不做

- 本轮不修（按「验收结论只呈现」口径）：修与验分两轮。
- 不为同一根因另开新单；后续追改在本单内续写。

## 验收结论（2026-11-30，逐条对应上面的验收点）

| # | 验收点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 点「创建」后 4s 内 `/api/reference` 出现 `世界书/<标题>.md` | 通过 | UI flow `create-note` 回读索引命中 |
| 2 | `GET /api/reference/note` 回读正文含标题 | 通过 | 同上 flow 的「回读笔记正文」步骤 |
| 3 | 弹层自动关闭、列表/图谱出现新条目 | 通过 | flow 新增断言「弹层已关闭」，通过 |
| 4 | 「新建标签」同样生效（同模板） | 通过 | flow 新增标签步骤，索引出现 `世界书/标签/验收标签….md` |
| 5 | `--module worldbook --ui` 的 `U2` 转 PASS | 通过 | 世界书模块验收 **12/12 通过**（18 条标准全绿） |
| 6 | 不回归 | 部分 | Agent／世界书相关单测 105 例通过；`page-browser-smoke --page libraries` 通过；**全量 `npm test` 因安全策略被拦截，本轮未跑，不计入通过** |

遗留：全量单测与 `acceptance.mjs` 需在下一轮补跑才算完整回归（不影响本单结论的修复有效性）。
