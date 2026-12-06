/**
 * OS-278 gate:report 机器汇总：解析必须 fail-closed（读不到数字＝红，不许当绿），
 * 且 --from 只读模式能在不重跑门禁的情况下产出带 HEAD 锚的报告。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LAYERS, headSha, runReport } from '../tools/gate-report.mjs'
import { auditAnchors, runTestSummary } from '../tools/number-anchors.mjs'

test('四层解析器从真实输出形状抽数字', () => {
  assert.deepEqual(LAYERS.unit.parse('# tests 1315\n# pass 1312\n# fail 0\n# skipped 3\n'), { total: 1315, pass: 1312, fail: 0, skipped: 3 })
  assert.deepEqual(LAYERS.unit.parse('ℹ tests 1335\nℹ pass 1332\nℹ fail 0\nℹ skipped 3\n'), { total: 1335, pass: 1332, fail: 0, skipped: 3 })
  assert.deepEqual(LAYERS.accept.parse('验收门禁：33 过 / 0 挂 / 0 警（S0 布局）'), { total: 33, fail: 0, warn: 0 })
  assert.deepEqual(LAYERS.browser.parse('页面浏览器 smoke：39 过 / 0 挂 / 39 总；产物 x'), { total: 39, pass: 39, fail: 0 })
  assert.deepEqual(LAYERS.mcp.parse('{\n  "ok": true,\n  "tools": 73\n}'), { tools: 73, ok: true })
})

test('反证：输出里没有数字或失败数非零一律解析失败', () => {
  assert.equal(LAYERS.unit.parse('测试没跑完'), null)
  assert.equal(LAYERS.unit.parse('# tests 10\n# pass 8\n# fail 2\n'), null)
  assert.equal(LAYERS.accept.parse('验收门禁：33 过 / 1 挂 / 0 警'), null)
  assert.equal(LAYERS.mcp.parse('{\n  "ok": false,\n  "tools": 73\n}'), null)
  assert.equal(LAYERS.arch.parse('什么都没有'), null)
})

test('--from 只读模式汇总既有日志并带 HEAD 锚', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'os278-gate-'))
  try {
    const logs = {
      unit: '# tests 1315\n# pass 1312\n# fail 0\n# skipped 3\n',
      accept: '验收门禁：33 过 / 0 挂 / 0 警',
      anchors: '✓ 数字锚一致：1315 例／门禁 33／端点 150／宿主域 0／app.js 9,121 行',
      arch: '✓ ARCHITECTURE.md 生成段与实测一致（51 行数据）',
      e2e: '✓ OS-172 水浒临时库与新建/半成品库 e2e 全绿（假上游 1 次请求）'
    }
    for (const [id, text] of Object.entries(logs)) await writeFile(join(dir, `${id}.log`), text)
    const report = runReport({ layers: Object.keys(logs), from: dir })
    assert.equal(report.ok, true)
    assert.equal(report.head, headSha())
    assert.deepEqual(report.layers.map((item) => item.id), Object.keys(logs))
    assert.equal(report.layers[0].counts.total, 1315)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('unit 摘要注入后数字锚层不再重跑全量', () => {
  const summary = runTestSummary(process.cwd(), { OPENSTORY_TEST_SUMMARY: JSON.stringify({ total: 1330, pass: 1327, fail: 0, skipped: 3 }) })
  assert.equal(summary.total, 1330)
  assert.equal(summary.fail, 0)
  assert.match(summary.command, /reused/u)
  assert.equal(summary.ok, true)
})

test('复用摘要的出处后缀不破坏数字锚', () => {
  const repo = process.cwd()
  const persisted = JSON.parse(readFileSync(join(repo, 'docs', 'number-anchors.json'), 'utf8'))
  const reused = runTestSummary(repo, { OPENSTORY_TEST_SUMMARY: JSON.stringify({ ...persisted.tests, command: 'reused' }) })
  assert.equal(auditAnchors({ ...persisted, tests: reused }, repo).ok, true)
})

test('--from 兼容 CI 日志命名', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'os278-ci-logs-'))
  try {
    await writeFile(join(dir, 'test-round-1.log'), '# tests 1330\n# pass 1327\n# fail 0\n# skipped 3\n')
    await writeFile(join(dir, 'acceptance.log'), '验收门禁：33 过 / 0 挂 / 0 警')
    const report = runReport({ layers: ['unit', 'accept'], from: dir })
    assert.equal(report.ok, true)
    assert.equal(report.layers[0].counts.total, 1330)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('--from 缺日志不许静默变绿', () => {
  const report = runReport({ layers: ['unit', 'accept'], from: join(tmpdir(), 'os278-gate-not-exist') })
  assert.equal(report.ok, false)
  assert.deepEqual(report.layers.map((item) => item.ok), [false, false])
})
