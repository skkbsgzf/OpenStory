/**
 * OS-298：工作流的落盘位置——「储存在指定的位置，默认别放到代码根目录下」。
 *
 * 作者口径（2026-12-14）的唯一判据就在这一份用例里：
 *   · 不配环境变量 → 落**库内** `<库>/.openstory/`（定义 workflows/、运行态 workflow/）；
 *   · 配了 `OPENSTORY_WORKFLOW_DIR` → 必须是**绝对路径**，两者一起搬；
 *   · 配到**代码仓里面** → 直接拒（INVALID_ENTRY），不许悄悄写进仓库；
 *   · 库根恰好落在仓内（作者的 tmp/ 实验库）→ 不算违规，那是被 .gitignore 收走的临时库。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { workflowStorage, isInside, definitionPath, WORKFLOW_DIR_ENV } from '../src/host/workflowStorage.mjs'

const LIB = resolve('/srv/openstory-lib')
const CODE = resolve('/srv/openstory-code')

test('workflowStorage：默认落库内 .openstory，老记录照读（definitions 用 workflows/）', () => {
  const got = workflowStorage({ root: LIB, codeRoot: CODE, env: {} })
  assert.equal(got.ok, true, got.message)
  assert.equal(got.source, 'library')
  assert.equal(got.base, join(LIB, '.openstory'))
  assert.equal(got.definitions, join(LIB, '.openstory', 'workflows'))
  assert.equal(got.runs, join(LIB, '.openstory', 'workflow'), '运行态沿用既有路径，历史 record 不许断读')
})

test('workflowStorage：环境变量指到库外独立目录，定义与运行态一起搬', () => {
  const base = resolve('/srv/wf-data')
  const got = workflowStorage({ root: LIB, codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: base } })
  assert.equal(got.ok, true, got.message)
  assert.equal(got.source, 'env')
  assert.equal(got.base, base)
  assert.equal(got.definitions, join(base, 'definitions'))
  assert.equal(got.runs, join(base, 'runs'))
})

test('workflowStorage：相对路径拒收（换了工作目录就漂）', () => {
  const got = workflowStorage({ root: LIB, codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: './wf' } })
  assert.equal(got.ok, false)
  assert.equal(got.code, 'INVALID_ENTRY')
  assert.match(got.message, /必须是绝对路径/)
})

test('workflowStorage：指进代码仓直接拒，文案点明「不许落在代码根目录下」', () => {
  for (const bad of [join(CODE, 'data', 'wf'), CODE]) {
    const got = workflowStorage({ root: LIB, codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: bad } })
    assert.equal(got.ok, false, '本该拒：' + bad)
    assert.equal(got.code, 'INVALID_ENTRY')
    assert.match(got.message, /代码根目录/)
    assert.equal(got.definitions, '', '拒收时不许给出半截路径，否则调用方会照着建目录')
    assert.equal(got.runs, '')
  }
})

test('workflowStorage：库根在仓内不算违规（作者 tmp/ 实验库就该能跑）', () => {
  const inside = workflowStorage({ root: join(CODE, 'tmp', 'lab'), codeRoot: CODE, env: {} })
  assert.equal(inside.ok, true, inside.message)
  assert.equal(inside.source, 'library')
  // 但显式把落点指到仓内仍然拒——这是两条不同的判定，不许混成一条
  const bad = workflowStorage({ root: join(CODE, 'tmp', 'lab'), codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: join(CODE, 'tmp', 'wf') } })
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'INVALID_ENTRY')
})

test('workflowStorage：isInside 含相等、拒父级、拒相对', () => {
  assert.equal(isInside(CODE, CODE), true)
  assert.equal(isInside(CODE, join(CODE, 'a', 'b')), true)
  assert.equal(isInside(join(CODE, 'a'), CODE), false, '父级不算在内')
  assert.equal(isInside(join(CODE, 'a'), join(CODE, 'ab')), false, '前缀相同但不是子目录，别误判')
  assert.equal(isInside(CODE, 'relative/path'), false)
  assert.equal(isInside('', CODE), false)
})

test('workflowStorage：定义文件路径跟落点裁决走，两种分支都不现算目录名', () => {
  const lib = workflowStorage({ root: LIB, codeRoot: CODE, env: {} })
  assert.equal(definitionPath(lib, 'craft-default'), join(LIB, '.openstory', 'workflows', 'craft-default.json'))
  const env = workflowStorage({ root: LIB, codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: resolve('/srv/wf-data') } })
  assert.equal(definitionPath(env, 'craft-default'), join(resolve('/srv/wf-data'), 'definitions', 'craft-default.json'))
  // 直接给目录也认（测试与排错时不必造一个 storage 对象）
  assert.equal(definitionPath('/srv/wf/definitions', 'x1'), join('/srv/wf/definitions', 'x1.json'))
})
