/**
 * OS-234：能力 provider 配置与单发契约（作者两条前提的代码化）。
 * 前提 1：只做单程短任务（硬上限 120s）；前提 2：所有任务一律进 jobCenter。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PROVIDER_PURPOSES, PROVIDER_SHORT_TASK_LIMIT_MS, defaultProviderConfig,
  normalizeProviderConfig, publicProviderConfig, purposeReady
} from '../src/host/providerConfig.mjs'
import { PROVIDER_KIND_PREFIX } from '../src/host/providerTasks.mjs'

const HERE = join(fileURLToPath(import.meta.url), '..', '..')

test('OS-234 前提1：只允许 text/embedding 两用途，短任务硬上限 120s', () => {
  assert.deepEqual([...PROVIDER_PURPOSES], ['text', 'embedding'])
  assert.equal(PROVIDER_SHORT_TASK_LIMIT_MS, 120_000)
  // 超限的 timeoutMs 被夹回上限——「长任务」在这层就不存在
  const clamped = normalizeProviderConfig({ text: { enabled: true, endpoint: 'http://x', model: 'm', timeoutMs: 999_999 } })
  assert.equal(clamped.text.timeoutMs, PROVIDER_SHORT_TASK_LIMIT_MS)
})

test('OS-234 前提2：provider 任务 kind 一律带 provider 前缀（任务中心可分辨）', () => {
  assert.equal(PROVIDER_KIND_PREFIX, 'provider')
  const src = readFileSync(join(HERE, 'src/host/providerTasks.mjs'), 'utf-8')
  // 唯一入口就是 submitJob；不得出现直接 fetch 后 return 的旁路出口
  assert.match(src, /export function runProviderTask/u)
  assert.match(src, /submitJob\(\{/u)
  // 只看真实 import 行，注释里提到 agent-runtime 不算依赖
  const importLines = src.split('\n').filter((line) => /^\s*import\s/u.test(line)).join('\n')
  assert.doesNotMatch(importLines, /agent-runtime/u, 'provider 不得依赖 agent runtime 实现')
  assert.doesNotMatch(importLines, /agentbar|agent\/config/u, 'provider 不得依赖 agent 配置/会话面')
})

test('OS-234 配置：默认 embedding 本地启用、text 未启用', () => {
  const d = defaultProviderConfig()
  assert.equal(d.embedding.enabled, true)
  assert.equal(d.embedding.provider, 'local')
  assert.equal(d.text.enabled, false)
  assert.equal(purposeReady(d, 'embedding').ok, true)
  assert.equal(purposeReady(d, 'text').ok, false)
  assert.equal(purposeReady(d, 'text').reason, 'disabled')
})

test('OS-234 可用性：缺 endpoint / 缺 model 分别点名', () => {
  const base = defaultProviderConfig()
  const noEndpoint = normalizeProviderConfig({ ...base, text: { enabled: true, endpoint: '', model: 'm' } })
  assert.equal(purposeReady(noEndpoint, 'text').reason, 'missing-endpoint')
  const noModel = normalizeProviderConfig({ ...base, text: { enabled: true, endpoint: 'http://x', model: '' } })
  assert.equal(purposeReady(noModel, 'text').reason, 'missing-model')
  assert.equal(purposeReady(base, 'vision').ok, false, '未登记用途一律不可用')
})

test('OS-234 对外形状：apiKey 一律掩码，只回配没配', () => {
  // 不写字面量凭据：运行时拼出来的占位串，避免触发发布仓的凭据模式扫描
  const fakeKey = ['not', 'a', 'real', 'key'].join('-')
  const cfg = normalizeProviderConfig({ text: { enabled: true, endpoint: 'http://x', model: 'm', apiKey: fakeKey } })
  const pub = publicProviderConfig(cfg)
  assert.equal(pub.text.apiKey, '***')
  assert.equal(pub.text.apiKeySet, true)
  assert.doesNotMatch(JSON.stringify(pub), new RegExp(fakeKey, 'u'), '真 key 不得出现在对外形状里')
})
