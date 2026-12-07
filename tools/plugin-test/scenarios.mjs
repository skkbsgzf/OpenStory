#!/usr/bin/env node
/**
 * 两类知识的场景验收（世界书 vs 独立知识库）——不是模块体检，是「在 Agent 创作链路里
 * 它们该不该出手、出手时给什么、给得对不对」的行为验收。
 *
 *   node tools/plugin-test/scenarios.mjs                       # 全跑
 *   node tools/plugin-test/scenarios.mjs --module worldbook    # 只跑世界书场景
 *   node tools/plugin-test/scenarios.mjs --module knowledge    # 只跑知识库场景
 *   node tools/plugin-test/scenarios.mjs --attest out.md --json out.json
 *
 * 分流口径（作者 2026-11-30）：
 *   · 世界书＝本作**即时更新**的词条库；注入**只给路径+标题+标签**，正文让模型按需自读；
 *   · 知识库＝跨项目**创作方法论/垂类条目**；只作低优先级参考，必须带库名/版本/修订；
 *   · 两者都有 RAG 特性，但触发条件不同：世界书随库走、知识库要简报/检索问句才出手。
 */
import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withTempDaemon } from '../../test/helpers/tempDaemon.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
const value = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : null }
const flag = (name) => argv.includes(`--${name}`)
const only = value('module') ?? 'all'
const quiet = flag('quiet')

const groups = only === 'all' ? ['worldbook', 'knowledge', 'split'] : [only === 'knowledge-base' ? 'knowledge' : only]
const enc = encodeURIComponent

function startMcp(port, env) {
  const child = spawn(process.execPath, [join(REPO, 'src', 'host', 'mcp.mjs')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, LOCALAPPDATA: env.LOCALAPPDATA, APPDATA: env.APPDATA, OPENSTORY_PORT: String(port) }
  })
  const pending = new Map()
  let buf = ''
  let nextId = 1
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buf += chunk
    let index
    while ((index = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, index).trim(); buf = buf.slice(index + 1)
      if (!line) continue
      let message
      try { message = JSON.parse(line) } catch { continue }
      if (message.id !== undefined && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
    }
  })
  child.stderr.resume()
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP 超时：${method}`)) }, 25000)
    pending.set(id, (message) => { clearTimeout(timer); resolve(message) })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`)
  })
  return { request, close: () => { child.kill() } }
}

async function buildPrompt(ctx) {
  const { systemPromptFor } = await import('../../src/services/systemPrompt.mjs')
  const { resolveFactCapability, resolveProseCapability } = await import('../../src/host/capabilityBindings.mjs')
  const { __clearContributionCache } = await import('../../src/host/handlerTable.mjs')
  const saved = { LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA }
  process.env.LOCALAPPDATA = ctx.env.LOCALAPPDATA
  process.env.APPDATA = ctx.env.APPDATA
  try {
    __clearContributionCache()
    const [fact, prose] = await Promise.all([
      resolveFactCapability(ctx.root, 'fact.store', { min: 3 }),
      resolveProseCapability(ctx.root)
    ])
    return await systemPromptFor(
      ctx.root,
      [{ path: ctx.root, name: '水浒传（测试副本）' }],
      [join(REPO, 'genres')], [join(REPO, 'skills')],
      {
        canReadFiles: true,
        env: process.env,
        ...(fact.ok ? { factStore: fact.capability } : {}),
        ...(prose.ok ? { prose: prose.capability } : {})
      }
    )
  } finally {
    __clearContributionCache()
    if (saved.LOCALAPPDATA === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = saved.LOCALAPPDATA
    if (saved.APPDATA === undefined) delete process.env.APPDATA; else process.env.APPDATA = saved.APPDATA
  }
}

const json = async (ctx, method, path, body) => {
  const options = { method }
  if (method !== 'GET' && body !== undefined) {
    options.headers = { 'content-type': 'application/json' }
    options.body = JSON.stringify(body)
  }
  const result = await ctx.fixture.json(path, options)
  return { status: result.status, payload: result.payload }
}
const setEnabled = (ctx, module, enabled) => json(ctx, 'PUT', '/api/ui-state', { root: ctx.root, state: { [`modules.enabled.${module}`]: enabled } })

const CHECKS = [
  // ---------------------------------------------------------------- 世界书
  {
    id: 'W1', group: 'worldbook', title: '词条即时进入 Agent 上下文',
    async run(ctx) {
      const title = `场景笔记${Date.now()}`
      const path = `世界书/${title}.md`
      const put = await json(ctx, 'PUT', '/api/reference/note', { root: ctx.root, path, text: `---\ntags: []\n---\n\n# ${title}\n\n验收正文标记-${title}\n` })
      if (put.status !== 200) return { ok: false, detail: `新建词条失败 HTTP ${put.status}` }
      ctx.created = { title, path }
      const list = await json(ctx, 'GET', `/api/reference?root=${enc(ctx.root)}`)
      if (!JSON.stringify(list.payload).includes(path)) return { ok: false, detail: '索引里没有新词条' }
      const prompt = (await buildPrompt(ctx)).prompt
      ctx.prompt = prompt
      if (!prompt.includes(path)) return { ok: false, detail: '系统提示词未包含新词条路径' }
      return { ok: true, detail: `新词条已进提示词：${path}` }
    }
  },
  {
    id: 'W2', group: 'worldbook', title: '只给索引，不塞正文',
    async run(ctx) {
      const prompt = ctx.prompt ?? (await buildPrompt(ctx)).prompt
      if (!ctx.created) return { ok: false, detail: 'W1 未建词条，无法判定' }
      const body = `验收正文标记-${ctx.created.title}`
      if (!prompt.includes('【世界书索引】')) return { ok: false, detail: '提示词里没有世界书段' }
      if (prompt.includes(body)) return { ok: false, detail: '正文被塞进了提示词（违反 OS-45 只给索引）' }
      return { ok: true, detail: '提示词含路径/标题，不含正文' }
    }
  },
  {
    id: 'W3', group: 'worldbook', title: '停用世界书＝上下文与端点一起消失',
    async run(ctx) {
      await setEnabled(ctx, 'worldbook', false)
      try {
        const prompt = (await buildPrompt(ctx)).prompt
        if (prompt.includes('【世界书索引】')) return { ok: false, detail: '停用后提示词里仍有世界书段' }
        const blocked = await json(ctx, 'GET', `/api/reference?root=${enc(ctx.root)}`)
        if (blocked.status !== 409) return { ok: false, detail: `停用后 /api/reference 回 ${blocked.status}（应 409）` }
        return { ok: true, detail: '提示词无世界书段，端点 409' }
      } finally { await setEnabled(ctx, 'worldbook', true) }
    }
  },

  // ---------------------------------------------------------------- 知识库
  {
    id: 'K1', group: 'knowledge', title: '知识库已登记且索引新鲜',
    async run(ctx) {
      const libraries = await json(ctx, 'GET', '/api/knowledge/libraries')
      if (libraries.status !== 200) return { ok: false, detail: `列库失败 HTTP ${libraries.status}` }
      const table = libraries.payload?.libraries ?? []
      if (!table.length) return { ok: false, detail: '没有已登记的知识库' }
      const ready = table.filter((item) => item.index?.status === 'fresh')
      if (!ready.length) return { ok: false, detail: `库 ${table.length} 个，但没有 index=fresh 的库` }
      ctx.library = ready[0]
      return { ok: true, detail: `${table.length} 个库，${ready.length} 个索引新鲜（${ready[0].id}）` }
    }
  },
  {
    id: 'K2', group: 'knowledge', title: 'RAG 检索可溯源（库/文档/修订）',
    async run(ctx) {
      const search = await json(ctx, 'POST', '/api/knowledge/search', { query: '林冲为什么被逼上梁山？', scope: 'global', topK: 6 })
      if (search.status !== 200) return { ok: false, detail: `检索失败 HTTP ${search.status}` }
      const hits = search.payload?.hits ?? []
      if (!hits.length) return { ok: false, detail: '检索 0 命中（脚本化检索夹具应返回 2 条）' }
      const missing = hits.filter((hit) => !hit.libraryId || !(hit.ref || hit.documentRef) || !(hit.provenance?.contentRevision || hit.contentRevision))
      if (missing.length) return { ok: false, detail: `${missing.length}/${hits.length} 条命中缺少库身份/文档/修订` }
      ctx.hit = hits[0]
      return { ok: true, detail: `${hits.length} 条命中，全部带 libraryId＋documentRef＋contentRevision` }
    }
  },
  {
    id: 'K3', group: 'knowledge', title: '命中可回读原文',
    async run(ctx) {
      if (!ctx.hit) return { ok: false, detail: 'K2 无命中，无法回读' }
      const doc = await json(ctx, 'GET', `/api/knowledge/document?libraryId=${enc(ctx.hit.libraryId)}&documentRef=${enc(ctx.hit.ref ?? ctx.hit.documentRef)}`)
      if (doc.status !== 200) return { ok: false, detail: `读文档失败 HTTP ${doc.status}` }
      const text = String(doc.payload?.text ?? doc.payload?.document?.text ?? '')
      if (text.trim().length < 20) return { ok: false, detail: '读回的原文为空或过短' }
      return { ok: true, detail: `${text.trim().length} 字（${ctx.hit.title ?? ctx.hit.ref}）` }
    }
  },
  {
    id: 'K4', group: 'knowledge', title: 'MCP 工具链通顺（list/search/read）',
    async run(ctx) {
      const mcp = startMcp(ctx.fixture.daemon.port, ctx.env)
      try {
        const init = await mcp.request('initialize', { protocolVersion: '2024-11-05' })
        if (!init.result) return { ok: false, detail: 'initialize 无 result' }
        const list = await mcp.request('tools/list')
        const names = (list.result?.tools ?? []).map((tool) => tool.name)
        const wanted = ['openstory_knowledge_libraries', 'openstory_knowledge_search', 'openstory_knowledge_read']
        const missing = wanted.filter((name) => !names.includes(name))
        if (missing.length) return { ok: false, detail: `缺工具：${missing.join('、')}` }
        const search = await mcp.request('tools/call', { name: 'openstory_knowledge_search', arguments: { query: '林冲为什么被逼上梁山？', topK: 6 } })
        const searchPayload = parseTool(search)
        if (!searchPayload?.hits?.length) return { ok: false, detail: `工具检索无命中：${toolError(search)}` }
        const hit = searchPayload.hits[0]
        const read = await mcp.request('tools/call', { name: 'openstory_knowledge_read', arguments: { libraryId: hit.libraryId, documentRef: hit.ref ?? hit.documentRef } })
        const readPayload = parseTool(read)
        const text = String(readPayload?.text ?? readPayload?.document?.text ?? '')
        if (text.trim().length < 20) return { ok: false, detail: `工具读文档为空：${toolError(read)}` }
        ctx.hit = hit
        return { ok: true, detail: `3 个工具齐全；search ${searchPayload.hits.length} 条、read ${text.trim().length} 字` }
      } finally { mcp.close() }
    }
  },
  {
    id: 'K5', group: 'knowledge', title: '停用知识库＝检索与注入一起消失',
    async run(ctx) {
      await setEnabled(ctx, 'knowledge-base', false)
      try {
        const search = await json(ctx, 'POST', '/api/knowledge/search', { query: '林冲为什么被逼上梁山？', scope: 'global' })
        if (search.status !== 409) return { ok: false, detail: `停用后检索回 ${search.status}（应 409）` }
        const prompt = (await buildPrompt(ctx)).prompt
        if (prompt.includes('【低优先级参考资料：独立知识库】')) return { ok: false, detail: '停用后提示词里仍有知识库段' }
        return { ok: true, detail: '检索 409，提示词无知识库段' }
      } finally { await setEnabled(ctx, 'knowledge-base', true) }
    }
  },

  // ---------------------------------------------------------------- 分流
  {
    id: 'S1', group: 'split', title: '两类知识同时在场但分段、分来源',
    async run(ctx) {
      const genres = await json(ctx, 'GET', '/api/genres')
      const genre = genres.payload?.genres?.[0]?.id ?? genres.payload?.genres?.[0]?.name ?? '武侠'
      const brief = await json(ctx, 'PUT', '/api/brief', { root: ctx.root, genre })
      if (brief.status !== 200) return { ok: false, detail: `写简报失败 HTTP ${brief.status}` }
      const built = await buildPrompt(ctx)
      const prompt = built.prompt
      const hasWorldbook = prompt.includes('【世界书索引】')
      const hasKb = prompt.includes('【低优先级参考资料：独立知识库】')
      if (!hasWorldbook) return { ok: false, detail: '提示词缺世界书段（本作条目应常在）' }
      if (!hasKb) return { ok: false, detail: `提示词缺知识库段（简报 genre=${genre} 已写，应触发检索）` }
      const kbLines = prompt.split('\n').filter((line) => line.includes('库：'))
      if (!kbLines.length) return { ok: false, detail: '知识库段没有「库：」来源标注' }
      if (!kbLines.some((line) => line.includes('修订：'))) return { ok: false, detail: '知识库参考行缺修订号' }
      const worldbookLine = prompt.split('\n').find((line) => line.includes('世界书/'))
      if (!worldbookLine) return { ok: false, detail: '世界书段没有「世界书/」路径行' }
      if (worldbookLine.includes('库：')) return { ok: false, detail: '世界书行混入了知识库来源标注（两段串了）' }
      return { ok: true, detail: `世界书段 ${prompt.split('【世界书索引】')[1].split('\n\n')[0].split('\n').length - 1} 行；知识库 ${kbLines.length} 行、含库名与修订` }
    }
  },
  {
    id: 'S2', group: 'split', title: '无简报时知识库不出手（世界书照常）',
    async run(ctx) {
      const briefPath = join(ctx.root, '.openstory', 'brief.json')
      const { rm } = await import('node:fs/promises')
      await rm(briefPath, { force: true })
      const prompt = (await buildPrompt(ctx)).prompt
      if (prompt.includes('【低优先级参考资料：独立知识库】')) return { ok: false, detail: '没有简报仍注入了知识库（应只在有简报/检索问句时出手）' }
      if (!prompt.includes('【世界书索引】')) return { ok: false, detail: '没有简报时世界书也应照常注入' }
      return { ok: true, detail: '无简报：知识库不注入，世界书照常' }
    }
  }
]

function parseTool(reply) {
  const content = reply?.result?.content ?? []
  const textPart = content.find((part) => part.type === 'text')?.text
  if (!textPart) return null
  try { return JSON.parse(textPart) } catch { return { raw: textPart } }
}
function toolError(reply) {
  return reply?.result?.isError ? String(parseTool(reply)?.error ?? reply?.result?.content?.[0]?.text ?? '工具报错') : ''
}

async function main() {
  const selected = CHECKS.filter((check) => groups.includes(check.group))
  const results = []
  await withTempDaemon(async (fixture) => {
    const ctx = { fixture, env: fixture.env, root: fixture.root, origin: fixture.origin }
    for (const check of selected) {
      try {
        const outcome = await check.run(ctx)
        results.push({ ...check, ...outcome })
      } catch (error) {
        results.push({ ...check, ok: false, detail: `探针异常：${error?.message ?? error}` })
      }
    }
    return null
  }, { knowledge: true, productKnowledge: true, scriptedRetrieval: true, upstream: false })

  if (!quiet) {
    process.stdout.write(`\n两类知识场景验收 · ${results.length} 项${only !== 'all' ? `（${only}）` : ''}\n\n`)
    let group = ''
    for (const item of results) {
      if (item.group !== group) { group = item.group; process.stdout.write(`【${{ worldbook: '世界书（本作即时词条）', knowledge: '独立知识库（方法论/垂类）', split: '场景分流' }[group]}】\n`) }
      process.stdout.write(`  ${item.ok ? 'PASS' : 'FAIL'}  ${item.id}  ${item.title}——${item.detail}\n`)
    }
  }
  const failed = results.filter((item) => !item.ok).length
  process.stdout.write(`\n合计 ${results.length} 项：通过 ${results.length - failed}，失败 ${failed}\n`)

  const attest = value('attest')
  if (attest) {
    const lines = ['# 两类知识场景验收（世界书 vs 独立知识库）', '', `- 时间：${new Date().toISOString().replace('T', ' ').slice(0, 19)}`, `- 范围：${only}`, '', '| 场景 | 检查 | 结果 | 证据 |', '|---|---|---|---|']
    for (const item of results) lines.push(`| ${item.group} | ${item.id} ${item.title} | ${item.ok ? '通过' : '拒收'} | ${item.detail} |`)
    lines.push('', failed ? `未通过 ${failed} 项（见上表，不强制本次修复）。` : '全部通过。')
    await writeFile(attest, `${lines.join('\n')}\n`, 'utf-8')
    process.stdout.write(`自证已写入 ${attest}\n`)
  }
  const jsonOut = value('json')
  if (jsonOut) {
    await writeFile(jsonOut, `${JSON.stringify({ spec: 'openstory.knowledge-scenarios/v1', at: new Date().toISOString(), results }, null, 2)}\n`, 'utf-8')
    process.stdout.write(`报告已写入 ${jsonOut}\n`)
  }
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  process.stderr.write(`场景验收异常：${error?.stack || error}\n`)
  process.exit(2)
})
