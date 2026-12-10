#!/usr/bin/env node
/**
 * 接口运行时探针（openstory.api-probe@1）
 *
 * 目的：给 `docs/API.md` 补一档「**运行时实测**」——契约里声明了、测试也提到了，
 * 但端点在真 daemon 上到底接不接通、错误信封合不合规，只有跑一次才知道。
 *
 * 口径（刻意保守，不冒充业务正确性）：
 *   - 只断言**路由与信封**：状态码 < 500，且 4xx 时必须返回 `{ ok:false, error:{ code } }`。
 *   - 不造业务参数、不判业务语义——缺参回 400 是**正常**，说明校验在跑。
 *   - 500 或信封不合规＝缺陷线索，照实记进结果，不做粉饰。
 *
 * 安全：全程临时 `LOCALAPPDATA` ＋ 临时库（`test/helpers/tempDaemon.mjs`），
 * 不连 8807、不读作者真库；探测结束临时目录即弃。
 *
 * 用法：`npm run api:probe`；产物 `docs/api-probe.json`。
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS } from '../../src/api/contracts.mjs'
import { withTempDaemon } from '../../test/helpers/tempDaemon.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..')
const OUT = join(REPO, 'docs', 'api-probe.json')

const verdictOf = (status, payload) => {
  if (!status) return { routed: false, why: '请求未完成（连接/超时）' }
  if (status >= 500) return { routed: false, why: `HTTP ${status}（服务端错误）` }
  if (status < 400) return { routed: true, why: '', code: null }
  const code = payload?.error?.code
  if (payload?.ok !== false || typeof code !== 'string' || !code) {
    return { routed: false, why: `HTTP ${status} 但缺统一错误信封（ok:false + error.code）` }
  }
  return { routed: true, why: '', code }
}

const results = []
await withTempDaemon(async (fixture) => {
  const root = fixture.root ?? ''
  for (const id of Object.keys(ENDPOINTS).sort()) {
    const endpoint = ENDPOINTS[id]
    const method = (endpoint.method || 'GET').toUpperCase()
    const query = root ? `?root=${encodeURIComponent(root)}` : ''
    const target = `${endpoint.path}${query}`
    const init = { method, headers: {} }
    if (method !== 'GET' && method !== 'HEAD') {
      init.headers['content-type'] = 'application/json'
      init.body = '{}'
    }
    const started = Date.now()
    let status = 0
    let payload = null
    try {
      const response = await fixture.json(target, init)
      status = response.status
      payload = response.payload
    } catch { /* status 保持 0，由 verdictOf 记「未完成」 */ }
    const v = verdictOf(status, payload)
    results.push({
      id,
      method,
      path: endpoint.path,
      status,
      errorCode: v.code ?? null,
      routed: v.routed,
      note: v.why,
      ms: Date.now() - started
    })
  }
}, { sample: true })

const bad = results.filter((r) => !r.routed)
const doc = {
  spec: 'openstory.api-probe@1',
  at: new Date().toISOString(),
  policy: '只断言路由与错误信封：状态码 <500，4xx 必须有 {ok:false,error:{code}}；不判业务语义。缺参回 4xx 属预期。',
  sample: '临时库（test/helpers/tempDaemon.mjs 的 sample 副本），非作者真库',
  stats: { endpoints: results.length, routed: results.length - bad.length, failed: bad.length },
  results
}
writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`, 'utf-8')
console.log(`✓ 已探测 ${results.length} 个端点：接通 ${doc.stats.routed}，异常 ${doc.stats.failed} → docs/api-probe.json`)
for (const r of bad.slice(0, 12)) console.log(`  ✗ ${r.id} ${r.method} ${r.path} — ${r.note}（HTTP ${r.status}）`)
