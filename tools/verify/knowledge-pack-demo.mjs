/** 知识库隔离演示：真文档＋真 HTTP 链路＋确定性检索桩，不连接作者 8807。
 *
 * 语料＝`knowledge-packs/official-starter`（产品货架唯一真包）。
 * 检索夹具（四题材种子包等）在 `test/fixtures/knowledge-packs/`，不上产品货架。
 */
import { createServer } from 'node:http'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTempDaemon } from '../../test/helpers/tempDaemon.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const keepAlive = process.argv.includes('--keep-alive') || !process.argv.includes('--once')
const fixture = await makeTempDaemon({ knowledge: true, productKnowledge: true, scriptedRetrieval: true })

const libraries = (await fixture.json('/api/knowledge/libraries')).payload?.libraries ?? []
const catalog = (await fixture.json('/api/knowledge/documents')).payload?.items ?? []
const report = {
  spec: 'openstory.knowledge-demo@1',
  repo,
  origin: fixture.origin,
  project: '官方样板知识库（隔离演示）',
  knowledgePack: 'official-starter',
  libraries: libraries.map((item) => item.id),
  documents: catalog.length,
  queries: 1,
  retrievalMode: fixture.retrievalMode,
  semanticModelVerified: false,
  note: '真文档、真登记、真 HTTP 搜索；命中由确定性 fixture 返回，不冒充真实语义质量。',
  connectedToProduction8807: false
}
console.log(JSON.stringify(report, null, 2))

const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>知识库演示</title><style>body{margin:0;font-family:system-ui;background:#18191a;color:#ede9e2}header{padding:12px 16px;background:#222425;display:flex;gap:12px;align-items:center}a{color:#ee7690}iframe{width:100%;height:calc(100vh - 48px);border:0}</style><header><b>官方样板知识库 · 隔离演示</b><span>${report.libraries.length} 库 · ${report.documents} 篇文档 · demo-fixture · 非真实语义验收</span><a href="${fixture.origin}/" target="_blank">打开工作台</a></header><iframe src="${fixture.origin}/" title="知识库工作台"></iframe></html>`
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(page)
})
await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done) })
const origin = `http://127.0.0.1:${server.address().port}`
console.log(`演示页面：${origin}`)

let closing = false
async function close() {
  if (closing) return
  closing = true
  server.closeAllConnections?.()
  await new Promise((done) => server.close(done))
  await fixture.close()
  if (!keepAlive) process.exit(0)
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
if (!keepAlive) setTimeout(close, 60_000)
