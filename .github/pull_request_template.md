## 这个 PR 做了什么

<!-- 一句话说清改的是能力还是修的是缺陷；不要写"优化了一下代码"这类没法验收的描述 -->

## 分支与目标

- [ ] 来源分支：`feat/*` / `fix/*` / `docs/*` / `chore/*`（从 `develop` 切）
- [ ] 目标分支：日常改动 → `develop`；**只有发版合并才 → `main`**
- [ ] 合 `main` 的 PR：已按 `AGENTS.md`「分支模型」的配方跑过，`docs/workorders/` 没有进主线

## 门禁（全绿才合）

- [ ] `npm test`
- [ ] `node tools/acceptance/acceptance.mjs`
- [ ] `node tools/number-anchors.mjs --check`
- [ ] `node tools/arch-stats.mjs --check`
- [ ] `npm run arch:map:check`
- [ ] `npm run branch:check`（分支职责：`main` 不带施工面）

> 数字变大或变小了，先 `npm run arch:stats` 与 `node tools/number-anchors.mjs` 回写，别手改文档里的数字。

## 能力变化

- [ ] 新增/改名了模块 → `docs/FEATURES.md` 已登记（S0.3 会逐个点 id）
- [ ] 特性状态有变 → `docs/ROADMAP.md` 与 `docs/FEATURES.md` 已对齐
- [ ] 只是内部整改，用户侧无变化 → 上面两项都不用动，在这里写一句「无用户可见变化」

## 验收证据

<!-- 贴命令与结论（哪几条过、哪几条没过、为什么跳过），不要贴"应该没问题" -->

```
```

## 没做的事

<!-- 明确写出这次不覆盖的部分，以及它记在哪（工单 / 遗留台账 / 路线图） -->
