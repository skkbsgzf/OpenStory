/** OS-311：单发模型请求超时中止（AbortError / DOMException code 20）与网络层瞬断（fetch failed）应识别为瞬时故障并退避重试。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { isTransientModelAbort, transientModelRetryMs } from '../src/api/handlers/workflow.mjs'

test('OS-311 模型单发中止/网络瞬断识别：AbortError / code 20 / fetch failed / 连接类 cause 才算瞬时故障，空内容/普通错误不混入', () => {
  assert.equal(isTransientModelAbort(new DOMException('This operation was aborted', 'AbortError')), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('aborted'), { name: 'AbortError' })), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('aborted'), { code: 20 })), true)
  // OS-311：undici/fetch 网络层瞬断（真跑 tuan-gou fix1 曾以「TypeError: fetch failed」整单失败）
  assert.equal(isTransientModelAbort(new TypeError('fetch failed')), true)
  assert.equal(isTransientModelAbort(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('socket'), { cause: { code: 'UND_ERR_SOCKET' } })), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('dns'), { cause: { code: 'EAI_AGAIN' } })), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })), true)
  assert.equal(isTransientModelAbort(Object.assign(new Error('cert'), { cause: { code: 'CERT_HAS_EXPIRED' } })), false)
  assert.equal(isTransientModelAbort(new TypeError('Cannot read properties of undefined')), false)
  assert.equal(isTransientModelAbort(Object.assign(new Error('text provider 返回空内容'), { code: 'PROVIDER_EMPTY_RESULT' })), false)
  assert.equal(isTransientModelAbort(Object.assign(new Error('HTTP 500'), { code: 'PROVIDER_UPSTREAM_ERROR' })), false)
  assert.equal(isTransientModelAbort(new Error('普通错误')), false)
  assert.equal(isTransientModelAbort(null), false)
  assert.equal(isTransientModelAbort(undefined), false)
  assert.equal(transientModelRetryMs(new DOMException('aborted', 'AbortError'), 1), 3000)
  assert.equal(transientModelRetryMs(new TypeError('fetch failed'), 1), 3000)
  assert.equal(transientModelRetryMs(Object.assign(new Error('reset'), { cause: { code: 'ECONNRESET' } }), 2), 6000)
  assert.equal(transientModelRetryMs(Object.assign(new Error('HTTP 429'), { status: 429 }), 2), 60000)
  assert.equal(transientModelRetryMs(Object.assign(new Error('HTTP 502'), { status: 502 }), 1), 8000)
  assert.equal(transientModelRetryMs(Object.assign(new Error('HTTP 400'), { status: 400 }), 1), 0)
  assert.equal(transientModelRetryMs(new Error('普通错误'), 1), 0)
})
