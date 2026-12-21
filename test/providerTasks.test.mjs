/** OS-328：带 reasoning 的上游把额度先花在思考上，输出会被截断（finish_reason=length）。
 *  半截 JSON/正文不能当正常交卷：runTextOnce 必须报 PROVIDER_TRUNCATED_RESULT，调用方据此翻倍额度重试。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeProviderConfig } from '../src/host/providerConfig.mjs'
import { runTextOnce } from '../src/host/providerTasks.mjs'

async function withMockTextEnv(payload, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'os-provider-'))
  const env = { ...process.env, LOCALAPPDATA: dir, APPDATA: dir }
  await writeProviderConfig({
    text: {
      enabled: true,
      backend: 'http',
      endpoint: 'https://example.invalid/v1/chat/completions',
      model: 'deepseek-flash',
      timeoutMs: 5000
    },
    embedding: { enabled: false, provider: 'local', endpoint: '', model: '', dim: 512, timeoutMs: 1000 }
  }, env)
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
  try {
    return await fn(env)
  } finally {
    globalThis.fetch = originalFetch
    await rm(dir, { recursive: true, force: true })
  }
}

test('OS-328 文本补全 finish_reason=length 报 PROVIDER_TRUNCATED_RESULT，不把半截内容当交卷', async () => {
  await withMockTextEnv({
    model: 'deepseek-flash',
    choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '{"explore":[{"id":"A","take":"半句' } }]
  }, async (env) => {
    await assert.rejects(
      () => runTextOnce({ prompt: 'hi', maxTokens: 4000 }, env),
      (error) => error?.code === 'PROVIDER_TRUNCATED_RESULT' && /截断/u.test(error.message)
    )
  })
})

test('OS-330 单发可显式指定快模型（机械校对点名非思考模型，没给仍用配置模型）', async () => {
  await withMockTextEnv({
    model: 'deepseek-flash',
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"fixes":[]}' } }]
  }, async (env) => {
    const originalFetch = globalThis.fetch
    const bodies = []
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ model: 'deepseek-chat', choices: [{ finish_reason: 'stop', message: { content: '{"fixes":[]}' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    try {
      await runTextOnce({ prompt: 'hi', model: 'deepseek-chat', maxTokens: 1000 }, env)
      await runTextOnce({ prompt: 'hi', maxTokens: 1000 }, env)
    } finally {
      globalThis.fetch = originalFetch
    }
    assert.equal(bodies[0].model, 'deepseek-chat', '显式模型覆盖配置模型')
    assert.equal(bodies[1].model, 'deepseek-flash', '没给就回落到配置模型')
  })
})

test('OS-328 文本补全 finish_reason=stop 正常返回；空内容仍报 PROVIDER_EMPTY_RESULT', async () => {
  await withMockTextEnv({
    model: 'deepseek-flash',
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ok":true}' } }]
  }, async (env) => {
    const out = await runTextOnce({ prompt: 'hi', maxTokens: 4000 }, env)
    assert.equal(out.text, '{"ok":true}')
  })
  await withMockTextEnv({
    model: 'deepseek-flash',
    choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '' } }]
  }, async (env) => {
    await assert.rejects(
      () => runTextOnce({ prompt: 'hi', maxTokens: 4000 }, env),
      (error) => error?.code === 'PROVIDER_EMPTY_RESULT'
    )
  })
})
