/**
 * OS-297／OS-298：工作流定义的装载（内置优先、坏文件不吞、id 与文件名必须对上）。
 *
 * 关键判定：「读失败一律如实报，**不静默回退到内置**」。
 * 作者以为自己跑的是自己的定义、实际跑的是默认——这类静默降级比直接报错危险得多（OS-290）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listWorkflowDefinitions, readWorkflowDefinition, writeWorkflowDefinition } from '../src/host/workflowDefinitions.mjs'
import { handlers as workflowHandlers } from '../src/api/handlers/workflow.mjs'
import { ENDPOINTS } from '../src/api/contracts.mjs'
import { WORKFLOW_DIR_ENV } from '../src/protocol/workflowSpec.mjs'
import { craftCapability } from '../src/modules/craft/index.mjs'

const craft = craftCapability['craft.workflow']
const CODE = resolve('/srv/openstory-code')

const CUSTOM = Object.freeze({
  id: 'short-1',
  spec: 'openstory.workflow-def@1',
  name: '短篇流水线',
  stages: [
    { id: 'P1', prompt: '一句话写一个场景', score: 'craft' },
    { id: 'P2', steps: [{ use: 'prose.check', from: 'outputs.text' }], score: 'none' }
  ]
})

async function withLib(run) {
  const root = await mkdtemp(join(tmpdir(), 'os-wfdef-'))
  try { return await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}

async function seed(root, id, payload) {
  const dir = join(root, '.openstory', 'workflows')
  await mkdir(dir, { recursive: true })
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload)
  await writeFile(join(dir, `${id}.json`), body, 'utf-8')
  return dir
}

test('workflowDefinitions：空库也能列出内置定义，且标 builtin', async () => {
  await withLib(async (root) => {
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.equal(listed.ok, true, listed.message)
    assert.equal(listed.storage.source, 'library')
    const builtin = listed.definitions.filter((row) => row.builtin)
    assert.equal(builtin.length, 1)
    assert.equal(builtin[0].id, craft.defaultWorkflowId())
    assert.equal(builtin[0].source, 'builtin')
    assert.deepEqual(builtin[0].stageIds, ['S0', 'S0.5', 'S1', 'S2', 'S3', 'S3.5', 'S4', 'S4.5', 'S4.6', 'S4.8', 'S5', 'S5.4', 'S5.6', 'S6'], '内置定义是 v4 十段＋选题（OS-320c）＋两道内容闸＋节奏单/主编单')
    assert.equal(listed.definitions.length, 1, '目录还不存在＝没放过自定义定义，不是错误')
  })
})

test('workflowDefinitions：库内定义能列出来，形状照报', async () => {
  await withLib(async (root) => {
    await seed(root, 'short-1', CUSTOM)
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.equal(listed.ok, true, listed.message)
    const row = listed.definitions.find((entry) => entry.id === 'short-1')
    assert.ok(row, '自定义定义没被列出来')
    assert.equal(row.builtin, false)
    assert.equal(row.source, 'library')
    assert.equal(row.name, '短篇流水线')
    assert.deepEqual(row.stageIds, ['P1', 'P2'])
    assert.equal(row.stages, 2)
    assert.equal(row.error, undefined)
  })
})

test('workflowDefinitions：坏文件单条带 error，其余照列，不整体失败', async () => {
  await withLib(async (root) => {
    await seed(root, 'short-1', CUSTOM)
    await seed(root, 'broken-json', '{ 这不是 json')
    await seed(root, 'bad-shape', { id: 'bad-shape', name: '缺阶段', stages: [] })
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.equal(listed.ok, true, '一份坏文件不许把整张列表打掉')
    const byId = Object.fromEntries(listed.definitions.map((row) => [row.id, row]))
    assert.ok(byId['broken-json'].error, '坏 JSON 必须留痕')
    assert.match(byId['bad-shape'].error, /stages 至少要有一段/)
    assert.equal(byId['short-1'].error, undefined, '好文件不受牵连')
  })
})

test('workflowDefinitions：读内置定义走句柄，读库内定义给出文件路径', async () => {
  await withLib(async (root) => {
    const dir = await seed(root, 'short-1', CUSTOM)
    const builtin = await readWorkflowDefinition({ root, id: craft.defaultWorkflowId(), craft, codeRoot: CODE, env: {} })
    assert.equal(builtin.ok, true, builtin.message)
    assert.equal(builtin.source, 'builtin')
    const custom = await readWorkflowDefinition({ root, id: 'short-1', craft, codeRoot: CODE, env: {} })
    assert.equal(custom.ok, true, custom.message)
    assert.equal(custom.source, 'library')
    assert.equal(custom.path, join(dir, 'short-1.json'))
    assert.deepEqual(custom.definition.stages.map((stage) => stage.id), ['P1', 'P2'])
    // 步骤段过校验后 steps 还在（能存也要能跑）
    assert.equal(custom.definition.stages[1].steps[0].use, 'prose.check')
  })
})

test('workflowDefinitions：同 id 的库内文件不许覆盖内置（默认不许被悄悄换掉）', async () => {
  await withLib(async (root) => {
    const id = craft.defaultWorkflowId()
    await seed(root, id, { ...CUSTOM, id, name: '冒名顶替' })
    const got = await readWorkflowDefinition({ root, id, craft, codeRoot: CODE, env: {} })
    assert.equal(got.ok, true, got.message)
    assert.equal(got.source, 'builtin', '内置优先，库内同 id 只在列举时出现')
    assert.equal(got.definition.name, craft.defaultWorkflow().name)
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.equal(listed.definitions.filter((row) => row.id === id).length, 2, '列举时两路都要能看到，作者才知道自己被盖了')
  })
})

test('workflowDefinitions：文件名与 id 不一致拒收，不猜作者想要哪个', async () => {
  await withLib(async (root) => {
    await seed(root, 'alias-1', CUSTOM)
    const got = await readWorkflowDefinition({ root, id: 'alias-1', craft, codeRoot: CODE, env: {} })
    assert.equal(got.ok, false)
    assert.equal(got.code, 'INVALID_ENTRY')
    assert.match(got.message, /文件名与 id 必须一致/)
  })
})

test('workflowDefinitions：不存在的定义报 NOT_FOUND，不静默回退内置', async () => {
  await withLib(async (root) => {
    const got = await readWorkflowDefinition({ root, id: 'nope-1', craft, codeRoot: CODE, env: {} })
    assert.equal(got.ok, false)
    assert.equal(got.code, 'NOT_FOUND')
    assert.match(got.message, /nope-1/)
  })
})

test('workflowDefinitions：workflowId 不合法先拒（不拿它拼路径）', async () => {
  await withLib(async (root) => {
    for (const bad of ['', '../etc/passwd', 'A-B']) {
      const got = await readWorkflowDefinition({ root, id: bad, craft, codeRoot: CODE, env: {} })
      assert.equal(got.ok, false, '本该拒：' + bad)
      assert.equal(got.code, 'INVALID_ENTRY')
    }
  })
})

test('workflowDefinitions：落点指进代码仓时列举与读取都拒', async () => {
  await withLib(async (root) => {
    const env = { [WORKFLOW_DIR_ENV]: join(CODE, 'wf') }
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env })
    assert.equal(listed.ok, false)
    assert.equal(listed.code, 'INVALID_ENTRY')
    assert.match(listed.message, /代码根目录/)
    const got = await readWorkflowDefinition({ root, id: 'short-1', craft, codeRoot: CODE, env })
    assert.equal(got.ok, false, '内置以外的读都要过落点闸')
    assert.equal(got.code, 'INVALID_ENTRY')
  })
})

test('workflowDefinitions：环境变量改指后，定义就从指定目录读', async () => {
  await withLib(async (root) => {
    const base = join(root, 'wf-outside')
    await mkdir(join(base, 'definitions'), { recursive: true })
    await writeFile(join(base, 'definitions', 'short-1.json'), JSON.stringify(CUSTOM), 'utf-8')
    const got = await readWorkflowDefinition({ root, id: 'short-1', craft, codeRoot: CODE, env: { [WORKFLOW_DIR_ENV]: base } })
    assert.equal(got.ok, true, got.message)
    assert.equal(got.source, 'library')
    assert.equal(got.path, join(base, 'definitions', 'short-1.json'))
  })
})

// ── 端点级：真 handler 走一遍（不只测装载函数）────────────────────────────────

function makeRes() {
  return {
    statusCode: 0, body: null, headers: {},
    writeHead(code) { this.statusCode = code },
    end(body) { this.body = typeof body === 'string' ? JSON.parse(body) : body }
  }
}

const push = async (root, env, extra = {}) => {
  const res = makeRes()
  await workflowHandlers.workflowDefinitions({
    res,
    request: { root },
    context: { env },
    allowlist: { allows: () => true, resolve: () => root },
    ...extra
  })
  return res
}

test('workflowDefinitions 端点：200 回定义＋落点，默认库内', async () => {
  await withLib(async (root) => {
    await seed(root, 'short-1', CUSTOM)
    // 契约形状先钉住：路径就是前端与 MCP 认的那条，改它就是改对外契约。
    assert.equal(ENDPOINTS.workflowDefinitions.method, 'GET')
    assert.equal(ENDPOINTS.workflowDefinitions.path, '/api/workflow/definitions')
    const res = await push(root, {})
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.ok, true)
    assert.equal(res.body.storage.source, 'library')
    assert.equal(res.body.storage.base, join(root, '.openstory'))
    assert.equal(res.body.storage.definitions, join(root, '.openstory', 'workflows'))
    assert.equal(res.body.storage.runs, join(root, '.openstory', 'workflow'))
    assert.deepEqual(res.body.definitions.map((row) => row.id).sort(), [craft.defaultWorkflowId(), 'short-1'].sort())
  })
})

test('workflowDefinitions 端点：落点指进代码仓 → 4xx＋INVALID_ENTRY，明说原因', async () => {
  await withLib(async (root) => {
    // 端点自己算代码仓根（真仓根），所以这里必须指到真仓根里面才触发闸门。
    const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
    const res = await push(root, { [WORKFLOW_DIR_ENV]: join(repoRoot, 'wf-data') })
    assert.equal(res.statusCode >= 400, true, '不许 200：' + JSON.stringify(res.body).slice(0, 120))
    assert.equal(res.body.error.code, 'INVALID_ENTRY')
    assert.match(res.body.error.message, /代码根目录/)
  })
})

// ── OS-301：定义能在界面上编辑——写通道的四条硬规则 ─────────────────────────

test('workflowDefinitionSave：首次保存能落盘，再列能读到（不再只能手放 JSON）', async () => {
  await withLib(async (root) => {
    const wrote = await writeWorkflowDefinition({ root, id: 'short-1', definition: CUSTOM, craft, codeRoot: CODE, env: {} })
    assert.equal(wrote.ok, true, wrote.message)
    assert.equal(wrote.replaced, false, '首次写入不该说覆盖')
    assert.equal(wrote.path, join(root, '.openstory', 'workflows', 'short-1.json'))
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.ok(listed.definitions.some((row) => row.id === 'short-1' && !row.error), '写进去的定义要能被列出来')
    const read = await readWorkflowDefinition({ root, id: 'short-1', craft, codeRoot: CODE, env: {} })
    assert.equal(read.ok, true, read.message)
    assert.deepEqual(read.definition.stages.map((stage) => stage.id), ['P1', 'P2'])
  })
})

test('workflowDefinitionSave：覆盖库内定义要留 .history 备份（手写稿不可逆）', async () => {
  await withLib(async (root) => {
    await writeWorkflowDefinition({ root, id: 'short-1', definition: CUSTOM, craft, codeRoot: CODE, env: {} })
    const again = await writeWorkflowDefinition({
      root, id: 'short-1', definition: { ...CUSTOM, name: '改过的' }, craft, codeRoot: CODE, env: {}
    })
    assert.equal(again.ok, true, again.message)
    assert.equal(again.replaced, true)
    const { readdir } = await import('node:fs/promises')
    const backups = await readdir(join(root, '.openstory', 'workflows', '.history'))
    assert.ok(backups.some((name) => name.startsWith('short-1.json.bak-')), '覆盖前必须留备份：' + backups.join(','))
    const read = await readWorkflowDefinition({ root, id: 'short-1', craft, codeRoot: CODE, env: {} })
    assert.equal(read.definition.name, '改过的')
  })
})

test('workflowDefinitionSave：内置 id 一律拒（默认不许被悄悄换掉）', async () => {
  await withLib(async (root) => {
    const id = craft.defaultWorkflowId()
    const got = await writeWorkflowDefinition({ root, id, definition: { ...CUSTOM, id }, craft, codeRoot: CODE, env: {} })
    assert.equal(got.ok, false)
    assert.equal(got.code, 'OVERRIDE_REJECTED')
    assert.match(got.message, /不许覆盖/)
    // 拒了就不许落盘
    const read = await readWorkflowDefinition({ root, id, craft, codeRoot: CODE, env: {} })
    assert.equal(read.source, 'builtin')
  })
})

test('workflowDefinitionSave：坏定义不落盘，错误逐条带回', async () => {
  await withLib(async (root) => {
    const bad = { id: 'bad-1', name: '缺阶段', stages: [] }
    const got = await writeWorkflowDefinition({ root, id: 'bad-1', definition: bad, craft, codeRoot: CODE, env: {} })
    assert.equal(got.ok, false)
    assert.equal(got.code, 'INVALID_ENTRY')
    assert.match(got.message, /stages 至少要有一段/)
    assert.ok(Array.isArray(got.errors) && got.errors.length, '错误要能逐条回给编辑器')
    const listed = await listWorkflowDefinitions({ root, craft, codeRoot: CODE, env: {} })
    assert.equal(listed.definitions.some((row) => row.id === 'bad-1'), false, '坏定义不许留痕在磁盘上')
  })
})

test('workflowDefinitionSave：id 与请求里的不一致拒收；id 不合法先拒', async () => {
  await withLib(async (root) => {
    const mismatch = await writeWorkflowDefinition({ root, id: 'other-1', definition: CUSTOM, craft, codeRoot: CODE, env: {} })
    assert.equal(mismatch.ok, false)
    assert.match(mismatch.message, /id 与文件名必须一致/)
    for (const bad of ['', '../etc/passwd', 'A-B']) {
      const got = await writeWorkflowDefinition({ root, id: bad, definition: { ...CUSTOM, id: bad }, craft, codeRoot: CODE, env: {} })
      assert.equal(got.ok, false, '本该拒：' + bad)
      assert.equal(got.code, 'INVALID_ENTRY')
    }
  })
})

test('workflowDefinitionSave：落点指进代码仓 → 拒写，一个字节都不落', async () => {
  await withLib(async (root) => {
    const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
    const got = await writeWorkflowDefinition({
      root, id: 'short-1', definition: CUSTOM, craft, codeRoot: repoRoot, env: { [WORKFLOW_DIR_ENV]: join(repoRoot, 'wf-data') }
    })
    assert.equal(got.ok, false)
    assert.equal(got.code, 'INVALID_ENTRY')
    assert.match(got.message, /代码根目录/)
  })
})

const callHandler = async (name, { request = {}, root = '', env = {} } = {}) => {
  const res = makeRes()
  await workflowHandlers[name]({
    res,
    request,
    context: { env },
    allowlist: { allows: () => true, resolve: () => root }
  })
  return res
}

test('workflowDefinition 端点：读全文，内置也读得到（编辑器要能拷模板）', async () => {
  await withLib(async (root) => {
    assert.equal(ENDPOINTS.workflowDefinition.method, 'GET')
    assert.equal(ENDPOINTS.workflowDefinition.path, '/api/workflow/definition')
    const res = await callHandler('workflowDefinition', { request: { root, id: craft.defaultWorkflowId() }, root })
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.source, 'builtin')
    assert.equal(res.body.definition.stages.length, 14, '内置定义是十四段（OS-320c 加选题 S0.5，含 S4.8 主编单，OS-308 去掉可读性闸）')
    const missing = await callHandler('workflowDefinition', { request: { root, id: 'nope-1' }, root })
    assert.equal(missing.statusCode >= 400, true)
    assert.equal(missing.body.error.code, 'NOT_FOUND')
  })
})

test('workflowDefinitionSave 端点：200 并回 replaced，内置 id 回 OVERRIDE_REJECTED', async () => {
  await withLib(async (root) => {
    assert.equal(ENDPOINTS.workflowDefinitionSave.method, 'POST')
    assert.equal(ENDPOINTS.workflowDefinitionSave.path, '/api/workflow/definitions')
    const ok = await callHandler('workflowDefinitionSave', { request: { root, id: 'short-1', definition: CUSTOM }, root })
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.body))
    assert.equal(ok.body.replaced, false)
    assert.equal(ok.body.id, 'short-1')
    const dup = await callHandler('workflowDefinitionSave', { request: { root, id: craft.defaultWorkflowId(), definition: craft.defaultWorkflow() }, root })
    assert.equal(dup.statusCode >= 400, true)
    assert.equal(dup.body.error.code, 'OVERRIDE_REJECTED')
    const noBody = await callHandler('workflowDefinitionSave', { request: { root, id: 'short-2' }, root })
    assert.equal(noBody.statusCode >= 400, true)
    assert.equal(noBody.body.error.code, 'INVALID_ENTRY')
  })
})
