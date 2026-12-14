/** D2：后台任务状态必须可查——异步工具只回 jobId，失败也要能追到原因。
 *
 * 真起临时 daemon（不碰 8807）＋真起 stdio MCP 子进程，验的是：
 *   ① GET /api/jobs?id= 单查命中一个任务，id 不存在回 404 NOT_FOUND；
 *   ② 失败任务的 error 带错误码与**模型原文片段**（「失败必须可诊断」）；
 *   ③ MCP 侧 tools/list 有 openstory_job_status，且能拿到同一个失败任务的 error。
 * 没有 ③ 时，调用方拿着 jobId 只能去猜——这就是台账里那条「声称可用而实际不通」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { withTempDaemon } from './helpers/tempDaemon.mjs'
import { submitJob, getJob } from '../src/host/jobCenter.mjs'

function startMcp(port, env) {
  const child = spawn(process.execPath, [join(import.meta.dirname, '..', 'src', 'host', 'mcp.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env, OPENSTORY_PORT: String(port) } })
  let buffer = ''
  let nextId = 1
  const pending = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!line) continue
      const message = JSON.parse(line)
      if (message.id !== undefined && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
    }
  })
  return {
    request(method, params) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP timeout ${method}`)) }, 15000)
        pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n')
      })
    },
    async close() { if (child.exitCode === null) { child.kill(); await new Promise((done) => child.once('exit', done)) } }
  }
}

test('D2：/api/jobs?id= 与 openstory_job_status 都能拿到失败任务的诊断信息', async () => {
  await withTempDaemon(async (fx) => {
    const job = submitJob({
      kind: 'fact:increment',
      label: 'D2 探针：抽取失败',
      root: fx.root,
      run: async () => {
        throw Object.assign(new Error('抽取结果不是合法 JSON：Unexpected non-whitespace character（原文片段：好的，以下是抽取结果…）'), { code: 'AGENT_UPSTREAM_ERROR' })
      }
    })
    for (let i = 0; i < 100; i++) {
      const snapshot = getJob(job.id)
      if (snapshot && snapshot.state !== 'running') break
      await new Promise((done) => setTimeout(done, 20))
    }

    const one = await fx.json(`/api/jobs?id=${job.id}`)
    assert.equal(one.status, 200, JSON.stringify(one.payload))
    assert.equal(one.payload.jobs.length, 1, '单查只回这一个任务')
    assert.equal(one.payload.jobs[0].state, 'failed')
    assert.match(one.payload.jobs[0].error, /原文片段/u, '失败必须带原文片段，否则调用方无从判断')

    const missing = await fx.json('/api/jobs?id=job-never-existed')
    assert.equal(missing.status, 404)
    assert.equal(missing.payload.error.code, 'NOT_FOUND')
    assert.match(missing.payload.error.message, /没有这个任务/u)

    const mcp = startMcp(fx.daemon.port, fx.env)
    try {
      await mcp.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'd2-probe', version: '0.0.1' } })
      const listed = await mcp.request('tools/list', {})
      const names = listed.result.tools.map((tool) => tool.name)
      assert.ok(names.includes('openstory_job_status'), 'tools/list 必须有 openstory_job_status')

      const reply = await mcp.request('tools/call', { name: 'openstory_job_status', arguments: { jobId: job.id } })
      assert.equal(reply.error, undefined, JSON.stringify(reply.error))
      assert.ok(!reply.result.isError, JSON.stringify(reply.result))
      const payload = JSON.parse(reply.result.content[0].text)
      assert.equal(payload.job.state, 'failed')
      assert.match(payload.job.error, /原文片段/u)
      assert.ok(Array.isArray(payload.job.progress), 'progress 要回，便于看卡在哪一步')
    } finally {
      await mcp.close()
    }
  })
})
