/**
 * OS-278 增量测试入口：fail-open 是硬纪律——映射不到就全量，跨切面改动一律全量。
 * 本工具只作开发内循环，测试同时钉死它不会被误当验收口径。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { affectedTests } from '../tools/test-affected.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const corpus = [
  { file: 'test/alpha.test.mjs', text: "import { x } from '../src/modules/fact/fact/designBoardWrite.mjs'" },
  { file: 'test/beta.test.mjs', text: 'nothing relevant here' }
]

test('模块内改动命中专属测试', () => {
  const result = affectedTests(['src/modules/fact/fact/designBoardWrite.mjs'], { corpus })
  assert.equal(result.mode, 'affected')
  assert.deepEqual(result.files, ['test/alpha.test.mjs'])
})

test('反证：映射不到测试时 fail-open 全量', () => {
  const result = affectedTests(['src/modules/unknown/thing.mjs'], { corpus })
  assert.equal(result.mode, 'all')
  assert.deepEqual(result.files, ['test/alpha.test.mjs', 'test/beta.test.mjs'])
})

test('反证：非代码改动 fail-open 全量', () => {
  const result = affectedTests(['docs/workorders/BOARD.md', 'README.md'], { corpus })
  assert.equal(result.mode, 'all')
  assert.equal(result.files.length, 2)
})

test('反证：跨切面改动 fail-open 全量', () => {
  for (const file of ['public/app.js', 'src/api/handlers/fact.mjs', 'src/protocol/mcpToolSemantics.mjs', 'package.json']) {
    const result = affectedTests([file], { corpus })
    assert.equal(result.mode, 'all', `${file} 必须全量`)
  }
})

test('package.json 注册两个 script 且口径说明明确', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.scripts['test:affected'], 'node tools/test-affected.mjs')
  assert.equal(pkg.scripts['gate:report'], 'node tools/gate-report.mjs')
  const source = readFileSync(join(ROOT, 'tools', 'test-affected.mjs'), 'utf8')
  assert.match(source, /仅开发内循环/u)
  assert.match(source, /不得作为工单验收口径/u)
})
