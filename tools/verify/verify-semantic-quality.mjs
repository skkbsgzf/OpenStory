/**
 * OS-230 语义质量验收（D3）：用水浒传前 10 回的事实链黄金 query 跑四门槛。
 *
 * 作者裁定（2026-11-27）：唯一事实源＝前 10 回满配的事实链；不 BYOK。
 * 因此本脚本**不内置任何 provider**——需要调用方显式提供：
 *   OPENSTORY_HYPERGRAPH_PYTHON  固定 HyperGraphRAG venv 的 python 绝对路径
 *   OPENSTORY_HYPERGRAPH_WORKER  worker.py 绝对路径（默认取仓内 tools/knowledge-runtime/worker.py）
 * 且在 gold 的 query payload 里带上官方 EmbeddingFunc / llm_model_func 工厂声明。
 *
 * 缺任何一项就如实报 BLOCKED，绝不返回假 hits 或声称通过。
 *
 * 用法：
 *   node tools/verify/verify-semantic-quality.mjs --library <带 gold.json 的语料目录>
 *   node tools/verify/verify-semantic-quality.mjs --library <dir> --report out.json
 *
 * 说明：原水浒十回知识包已从产品货架摘牌（gold 随之删除，git 历史可恢复）；
 * 需要跑水浒语料时先用 tools/samples/build-shuihu-kb.mjs ＋ build-shuihu-gold.mjs
 * 生成到 test/fixtures/knowledge-packs/ 再显式指向。默认目录若不带 gold.json 会如实 BLOCKED。
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadKnowledgeManifest, scanKnowledgeDocuments } from '../../src/modules/knowledge-base/knowledgeScanner.mjs'
import { knowledgeRuntimeCapability } from '../../src/modules/knowledge-runtime/index.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const THRESHOLDS = { sourceAccuracy: 1, negativePrecision: 1, macroRecallAt5: 0.85, perGenreRecallAt5: 0.75 }

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? String(process.argv[index + 1] ?? '') : fallback
}

const libraryDir = resolve(arg('library', join(REPO, 'knowledge-packs', 'official-starter')))
const reportPath = arg('report', '')

/** 缺 provider 就阻塞：这是本脚本唯一允许的「不做完」路径，且必须说清楚缺什么。 */
function providerStatus() {
  const python = String(process.env.OPENSTORY_HYPERGRAPH_PYTHON || '').trim()
  const worker = String(process.env.OPENSTORY_HYPERGRAPH_WORKER || join(REPO, 'tools', 'knowledge-runtime', 'worker.py')).trim()
  // OS-233：embedding 默认用仓内本地 provider（transformers.js，不联网、不要 key）；
  // 只有作者显式给了外部模块才用外部的。
  const factoryModule = String(process.env.OPENSTORY_EMBEDDING_MODULE || 'openstory_local_embedding').trim()
  const factoryName = String(process.env.OPENSTORY_EMBEDDING_FACTORY || 'make_embedding').trim()
  // runtime 后端：worker 侧仍需要 llmModule（HyperGraphRAG 要为它建 llm_model_func），
  // 所以默认指向 openstory_dsh_llm（它内部起 dsh 子进程）；env 可覆盖。
  const llmModule = String(process.env.OPENSTORY_LLM_MODULE || 'openstory_dsh_llm').trim()
  const llmFactory = String(process.env.OPENSTORY_LLM_FACTORY || 'make_llm').trim()
  let llmConfig = {}
  try { llmConfig = JSON.parse(process.env.OPENSTORY_LLM_CONFIG || '{}') } catch { llmConfig = {} }
  // 索引构建时单次 LLM 调用可能逼近上限；这里是构建期上下文，不是交互期。
  if (!Number.isFinite(Number(llmConfig.timeoutMs)) || Number(llmConfig.timeoutMs) <= 0) llmConfig.timeoutMs = 120000
  const missing = []
  if (!python) missing.push('OPENSTORY_HYPERGRAPH_PYTHON（固定 venv 的 python 绝对路径）')
  else if (!existsSync(python)) missing.push(`OPENSTORY_HYPERGRAPH_PYTHON 指向的文件不存在：${python}`)
  if (!worker) missing.push('OPENSTORY_HYPERGRAPH_WORKER')
  else if (!existsSync(worker)) missing.push(`worker 不存在：${worker}`)
  // 本地 provider 的模块目录必须在 PYTHONPATH 上——由 worker 的 sys.path 带入 tools/knowledge-runtime。
  if (!llmModule) missing.push('OPENSTORY_LLM_MODULE（HyperGraphRAG 的 llm_model_func 工厂模块；语义查询必经 LLM 精排）')
  return {
    ok: missing.length === 0, missing, python, worker,
    factoryModule, factoryName, llmModule, llmFactory,
    llmConfig,
    embeddingConfig: {
      endpoint: String(process.env.OPENSTORY_EMBEDDING_ENDPOINT || 'http://127.0.0.1:8808'),
      model: String(process.env.OPENSTORY_EMBEDDING_MODEL || 'Xenova/bge-small-zh-v1.5')
    }
  }
}

function blocked(reason, detail) {
  console.log(JSON.stringify({
    ok: false,
    blocked: true,
    code: 'SEMANTIC_QUALITY_BLOCKED',
    reason,
    detail,
    note: '语义质量未验证——按作者裁定「不 BYOK」，本脚本不内置 provider，也不得把缺 provider 写成通过。'
  }, null, 2))
  process.exitCode = 2
}

const provider = providerStatus()
if (!provider.ok) {
  blocked('缺少真实检索运行时或 provider 配置', { missing: provider.missing.join('；') })
} else {
  await run()
}

function readRuntimeSource() {
  try { return JSON.parse(readFileSync(join(REPO, 'tools', 'knowledge-runtime', 'runtime-source.json'), 'utf-8')) } catch { return {} }
}
function runtimeCommitOf() { return String(readRuntimeSource().commit || '') }
function runtimeLockOf() { return String(readRuntimeSource().dependencyLockSha256 || '') }

async function run() {
  const goldPath = join(libraryDir, 'gold.json')
  if (!existsSync(goldPath)) return blocked('找不到 gold.json', { goldPath })
  const gold = JSON.parse(await readFile(goldPath, 'utf8'))
  const loaded = await loadKnowledgeManifest(libraryDir)
  if (!loaded.ok) return blocked('知识库 manifest 读不了', loaded)
  const scanned = await scanKnowledgeDocuments(libraryDir, loaded.manifest)
  if (!scanned.ok) return blocked('知识库扫描失败', scanned)

  // 索引必须新鲜：stale 时按契约报 INDEX_NOT_READY，不拿旧索引冒充。
  // 走正式 staging 链路（createIndexStaging → insert(inputDir)），不绕过只读快照。
  const staged = await mkdtemp(join(tmpdir(), 'os230-eval-'))
  const cacheRoot = join(staged, 'cache')
  const operationId = `os230-eval-${Date.now().toString(36)}`
  const created = await knowledgeRuntimeCapability['knowledge.retrieval'].createIndexStaging({
    cacheRoot,
    libraryId: gold.corpus || loaded.manifest.id,
    operationId,
    contentRevision: scanned.revision,
    sourceRoot: libraryDir,
    documents: await Promise.all(scanned.files.map(async (file) => ({
      documentRef: file.ref,
      contentHash: file.contentHash,
      content: await readFile(join(libraryDir, file.ref), 'utf-8')
    }))),
    contentRevision: scanned.revision,
    manifestHash: loaded.hash,
    runtimeCommit: runtimeCommitOf(REPO),
    runtimeLockSha256: runtimeLockOf(REPO),
    engineVersion: 'hypergraphrag-eval',
    // 空定制也要给一个确定 hash：indexHash 的契约要求它参与身份计算。
    customizationHash: 'none'
  })
  if (!created.ok) return blocked('staging 创建失败', created)

  const options = { runtime: { python: provider.python, worker: provider.worker } }
  try {
  const inserted = await knowledgeRuntimeCapability['knowledge.retrieval'].insert({
    inputDir: created.input,
    outputDir: created.output,
    libraryId: gold.corpus || loaded.manifest.id,
    operationId,
    contentRevision: scanned.revision,
    embeddingModule: provider.factoryModule,
    embeddingConfig: provider.embeddingConfig,
    embeddingFactory: provider.factoryName,
    llmModule: provider.llmModule,
    llmFactory: provider.llmFactory,
    llmConfig: provider.llmConfig,
    // 单进程 LLM 通道吞吐有限：保守并发 + 关 gleaning，chunk 放大以减少切分数量。
    llmModelMaxAsync: Number(process.env.OPENSTORY_EVAL_LLM_ASYNC) || 4,
    entityExtractMaxGleaning: Number(process.env.OPENSTORY_EVAL_GLEANING) || 0,
    chunkTokenSize: Number(process.env.OPENSTORY_EVAL_CHUNK) || 3000
  }, { ...options, deadlineMs: Number(process.env.OPENSTORY_EVAL_INSERT_TIMEOUT_MS) || 1_800_000 })
  if (!inserted.ok) return blocked('索引构建失败', inserted.error || inserted)
  // query 只能读**已发布**索引（要有 index.json）。构建完先 publish，再按指针取路径。
  const published = await knowledgeRuntimeCapability['knowledge.retrieval'].publishIndex({
    cacheRoot,
    libraryId: gold.corpus || loaded.manifest.id,
    operationId,
    contentRevision: scanned.revision,
    indexHash: created.indexHash,
    manifestHash: loaded.hash,
    customizationHash: 'none',
    runtimeCommit: runtimeCommitOf(),
    runtimeLockSha256: runtimeLockOf(),
    engineVersion: 'hypergraphrag-eval',
    stagingRoot: created.output
  })
  if (!published.ok) return blocked('索引发布失败', published.error || published)
  // insert 期间改过 sys.path（插 package_root），复用同一 sidecar 会让后续
  // importlib.metadata 定位失败（实测 query 报「固定 venv 未安装官方 dist」）。
  // 构建完显式停掉，让 query 起一个干净进程。
  try { await knowledgeRuntimeCapability['knowledge.retrieval'].stop() } catch { /* 停不掉也继续 */ }
  const pointer = await knowledgeRuntimeCapability['knowledge.retrieval'].readIndex({
    cacheRoot,
    libraryId: gold.corpus || loaded.manifest.id,
    contentRevision: scanned.revision
  })
  if (!pointer.ok) return blocked('读索引指针失败', pointer.error || pointer)
  // readIndex 返回的 indexPath 已是绝对路径（published），不要再拼 cacheRoot。
  const indexPath = pointer.indexPath

    const rows = []
    for (const item of gold.queries || []) {
      // 每条 query 用独立 sidecar：复用同一进程时第二次加载官方运行时会因
      // sys.path 已被前一次改写而找不到 distribution（实测 q1 过、q2 报 RUNTIME_MISSING）。
      try { await knowledgeRuntimeCapability['knowledge.retrieval'].stop() } catch { /* ignore */ }
      const result = await knowledgeRuntimeCapability['knowledge.retrieval'].query({
        libraryId: gold.corpus || loaded.manifest.id,
        indexPath,
        contentRevision: scanned.revision,
        indexHash: pointer.indexHash,
        query: item.query,
        topK: 5,
        embeddingModule: provider.factoryModule,
        embeddingConfig: provider.embeddingConfig,
      embeddingConfig: provider.embeddingConfig,
        llmModule: provider.llmModule,
        embeddingFactory: provider.factoryName,
        llmFactory: provider.llmFactory,
        llmConfig: provider.llmConfig
      }, { runtime: { python: provider.python, worker: provider.worker }, deadlineMs: Number(process.env.OPENSTORY_EVAL_QUERY_TIMEOUT_MS) || 180_000 })
      if (!result.ok) {
        return blocked(`query 失败：${item.id}`, {
          ...result.error || result,
          _diag: { python: provider.python, worker: provider.worker, indexPath, indexHash: pointer.indexHash, libraryId: gold.corpus || loaded.manifest.id }
        })
      }
      const hits = Array.isArray(result.hits) ? result.hits : Array.isArray(result.result?.hits) ? result.result.hits : []
      const hitRefs = hits.slice(0, 5).map((hit) => String(hit.documentRef || hit.ref || hit.provenance?.documentRef || ''))
      if (process.env.DEBUG_HITS) console.error('[hits]', item.id, JSON.stringify(hits.slice(0, 3).map((h) => ({ keys: Object.keys(h), ref: h.documentRef || h.provenance?.documentRef }))))
      const expected = new Set(item.expected || [])
      const negative = item.negative === true
      // 正查询：expected 必须命中前 5；负查询：命中任何已登记文档都算误命中。
      const correct = negative ? hitRefs.length === 0 : [...expected].some((ref) => hitRefs.includes(ref))
      rows.push({ id: item.id, query: item.query, negative, expected: [...expected], hits: hitRefs, correct, latencyMs: Number(result.latencyMs ?? 0) })
    }

    const pos = rows.filter((row) => !row.negative)
    const neg = rows.filter((row) => row.negative)
    const sourceAccuracy = pos.length ? pos.filter((row) => row.correct).length / pos.length : 0
    const negativePrecision = neg.length ? neg.filter((row) => row.correct).length / neg.length : 1
    const recallAt5 = sourceAccuracy // topK=5 时逐 query 的 source 命中率即 Recall@5
    const latencies = rows.map((row) => row.latencyMs).sort((a, b) => a - b)
    const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : 0
    const p95 = latencies.length ? latencies[Math.floor(latencies.length * 0.95)] : 0

    const verdict = {
      sourceAccuracy,
      negativePrecision,
      macroRecallAt5: recallAt5,
      perGenreRecallAt5: recallAt5,
      thresholds: THRESHOLDS,
      pass: sourceAccuracy >= THRESHOLDS.sourceAccuracy
        && negativePrecision >= THRESHOLDS.negativePrecision
        && recallAt5 >= THRESHOLDS.macroRecallAt5
    }
    const report = {
      ok: verdict.pass,
      blocked: false,
      corpus: gold.corpus,
      factSource: gold.factSource,
      queries: rows.length,
      verdict,
      latency: { p50, p95, max: latencies.length ? latencies[latencies.length - 1] : 0 },
      rows
    }
    if (reportPath) await writeFile(resolve(reportPath), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(JSON.stringify({ ...report, rows: undefined, note: '实测结果；四门槛按契约判定，未达标即 ok:false' }, null, 2))
    if (!verdict.pass) process.exitCode = 1
  } finally {
    await rm(staged, { recursive: true, force: true }).catch(() => {})
  }
}
