#!/usr/bin/env node
/**
 * 插件批量验收下发（先注册告知，再标准验收）。
 *
 *   node tools/plugin-test/run.mjs                      # 全部模块 · 注册告知＋标准验收
 *   node tools/plugin-test/run.mjs --module habits       # 单插件诊断
 *   node tools/plugin-test/run.mjs --scope plugin|core   # 插件层 / 核心层
 *   node tools/plugin-test/run.mjs --side frontend       # 只跑前端标准（contract/backend/ui/meta 同理）
 *   node tools/plugin-test/run.mjs --http                # 追加真 daemon：端点存活 + 停用隔离
 *   node tools/plugin-test/run.mjs --ui                  # 追加真 Chromium：编辑/保存/按钮交互
 *   node tools/plugin-test/run.mjs --changed             # 只验本次改动影响到的模块
 *   node tools/plugin-test/run.mjs --attest out.md       # 落一份「变更自证」结论
 *   node tools/plugin-test/run.mjs --json out.json       # 机器可读报告
 *   node tools/plugin-test/run.mjs --list                # 打印验收标准
 *
 * 退出码：0＝blocker 全过；1＝有 blocker 失败（--strict 时 warn 也算）；2＝参数/环境错误。
 */
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS, validateResponse } from '../../src/api/contracts.mjs'
import { isHostComposition } from '../../src/protocol/moduleIdentity.mjs'
import { CRITERIA, PHASES, PROTOCOL_SPEC, criteriaFor } from './standards.mjs'
import { loadContext } from './inspect.mjs'
import { runChecks } from './checks.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
const parsed = new Map()
for (let index = 0; index < argv.length; index += 1) {
  const token = argv[index]
  if (!token.startsWith('--')) continue
  const body = token.slice(2)
  const eq = body.indexOf('=')
  if (eq >= 0) parsed.set(body.slice(0, eq), body.slice(eq + 1))
  else if (argv[index + 1] && !argv[index + 1].startsWith('--')) { parsed.set(body, argv[index + 1]); index += 1 }
  else parsed.set(body, 'true')
}
const flag = (name) => parsed.get(name) === 'true'
const value = (name) => (parsed.get(name) === 'true' ? null : parsed.get(name) ?? null)

const opts = {
  scope: value('scope') ?? 'all',
  phase: value('phase') ?? 'all',
  side: value('side') ?? 'all',
  modules: (value('module') ?? '').split(',').map((item) => item.trim()).filter(Boolean),
  changed: flag('changed'),
  http: flag('http'),
  ui: flag('ui'),
  strict: flag('strict'),
  json: value('json'),
  attest: value('attest'),
  record: flag('record'),
  list: flag('list'),
  quiet: flag('quiet')
}

const width = (text) => [...String(text)].reduce((sum, char) => sum + (/[\u3000-\u9fa5\uff00-\uffef]/u.test(char) ? 2 : 1), 0)
const pad = (text, size) => `${text}${' '.repeat(Math.max(0, size - width(text)))}`
const kindOf = (manifest) => (isHostComposition(manifest.id) ? 'host' : manifest.class || 'unknown')

if (opts.list) {
  process.stdout.write(`\n${PROTOCOL_SPEC} · 验收标准 ${CRITERIA.length} 条\n\n`)
  for (const phase of PHASES) {
    process.stdout.write(`【${phase.title}】${phase.summary}\n`)
    for (const item of CRITERIA.filter((entry) => entry.phase === phase.id)) {
      process.stdout.write(`  ${pad(item.id, 4)}${pad(item.side, 10)}${pad(item.severity === 'blocker' ? '拒收' : '告警', 6)}${item.title}\n`)
      process.stdout.write(`      ${item.rule}\n`)
    }
    process.stdout.write('\n')
  }
  process.exit(0)
}

const sample = (type, key = '') => {
  if (typeof type !== 'string' || type.endsWith('?')) return undefined
  switch (type) {
    case 'string': return key === 'file' || key === 'path' ? '正文/001-第一回 张天师祈禳瘟疫.md' : 'x'
    case 'integer': case 'number': return 1
    case 'boolean': return false
    case 'true': return true
    case 'object': return {}
    case 'array': return []
    case 'messages': return [{ role: 'user', content: 'hi' }]
    default: return undefined
  }
}

function makeProbe(fx) {
  const invoke = async (id) => {
    const endpoint = ENDPOINTS[id]
    const input = {}
    for (const [key, type] of Object.entries(endpoint.request.query ?? endpoint.request.body ?? {})) {
      const sampleValue = sample(type, key)
      if (sampleValue !== undefined) input[key] = sampleValue
    }
    const query = Boolean(endpoint.request.query)
    if (query || endpoint.method !== 'GET') input.root = fx.root
    const url = new URL(`http://127.0.0.1:${fx.daemon.port}${endpoint.path}`)
    const init = { method: endpoint.method }
    if (query) for (const [key, item] of Object.entries(input)) url.searchParams.set(key, String(item))
    else if (endpoint.method !== 'GET') {
      init.headers = { 'content-type': 'application/json' }
      init.body = JSON.stringify(input)
    }
    const response = await fetch(url, init)
    return { status: response.status, payload: await response.json().catch(() => null) }
  }
  const setEnabled = async (module, enabled) => {
    const response = await fetch(`http://127.0.0.1:${fx.daemon.port}/api/ui-state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: fx.root, state: { [`modules.enabled.${module}`]: enabled } })
    })
    if (!response.ok) throw new Error(`切换 ${module} 启停失败：${response.status}`)
  }
  return {
    call: invoke,
    validate: (id, payload) => validateResponse(id, payload),
    withDisabled: async (module, run) => {
      await setEnabled(module, false)
      try { return await run() } finally { await setEnabled(module, true) }
    }
  }
}

function summarize(results) {
  const blocking = results.filter((item) => item.severity === 'blocker' && item.ok === false)
  const warned = results.filter((item) => item.severity === 'warn' && item.ok === false)
  const skipped = results.filter((item) => item.ok === null)
  const failed = opts.strict ? [...blocking, ...warned] : blocking
  return {
    total: results.length,
    passed: results.filter((item) => item.ok === true).length,
    blocking: blocking.length,
    warned: warned.length,
    skipped: skipped.length,
    verdict: failed.length ? 'reject' : warned.length ? 'pass-warn' : 'pass'
  }
}

const cell = (results) => {
  const stats = summarize(results)
  return `${stats.passed}/${stats.total}${stats.skipped ? `·${stats.skipped}跳` : ''}`
}

function changedModules(ctx) {
  const read = (...args) => execFileSync('git', args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] })
  let files = []
  try {
    files = [...read('diff', '--name-only', 'HEAD').split('\n'), ...read('ls-files', '--others', '--exclude-standard').split('\n')]
  } catch { return { ids: [], files: [] } }
  files = files.map((line) => line.trim()).filter(Boolean)
  const ids = new Set()
  for (const file of files) {
    const moduleMatch = file.match(/^src\/modules\/([^/]+)\//u)
    if (moduleMatch) { ids.add(moduleMatch[1]); continue }
    if (/^public\/(views\/|app\.js$)/u.test(file)) {
      for (const module of ctx.manifests) {
        const renders = (module.slots ?? []).filter((slot) => slot.slot === 'tab').map((slot) => ctx.tabs.get(slot.page)?.render).filter(Boolean)
        if (renders.some((render) => (ctx.renders.get(render) ?? []).includes(file))) ids.add(module.id)
      }
      if (file === 'public/app.js') for (const module of ctx.manifests) ids.add(module.id)
      continue
    }
    if (/^src\/(api|host|protocol|kernel|services)\//u.test(file)) for (const module of ctx.manifests) ids.add(module.id)
  }
  return { ids: [...ids], files }
}

function attestation({ rows, targets, selected, uiOut, changed }) {
  const lines = []
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const rejected = rows.filter((row) => row.declare.verdict === 'reject' || row.accept.verdict === 'reject')
  const warned = rows.filter((row) => row.declare.verdict === 'pass-warn' || row.accept.verdict === 'pass-warn')
  lines.push('# 改动自证（plugin-test）', '')
  lines.push(`- 时间：${stamp}`)
  lines.push(`- 标准：${PROTOCOL_SPEC}（${selected.length} 条）`)
  lines.push(`- 范围：${targets.length} 个模块${changed ? '（--changed）' : ''}${opts.http ? ' · HTTP 探测' : ''}${opts.ui ? ' · Chromium 交互' : ''}`)
  if (changed?.files?.length) lines.push(`- 改动文件：${changed.files.length} 个，映射到 ${changed.ids.length} 个模块`)
  lines.push('', '## 结论', '')
  lines.push(`- 通过：${rows.length - rejected.length - warned.length}`)
  lines.push(`- 告警：${warned.length}`)
  lines.push(`- 拒收：${rejected.length}`)
  lines.push('', '| 模块 | 类型 | 注册告知 | 标准验收 | 结论 |')
  lines.push('|---|---|---|---|---|')
  for (const row of rows) {
    const verdict = row.declare.verdict === 'reject' || row.accept.verdict === 'reject' ? '拒收'
      : row.declare.verdict === 'pass-warn' || row.accept.verdict === 'pass-warn' ? '通过·告警' : '通过'
    lines.push(`| ${row.id} | ${row.kind} | ${row.declare.passed}/${row.declare.total} | ${row.accept.passed}/${row.accept.total} | ${verdict} |`)
  }
  const failures = rows.flatMap((row) => row.results.filter((item) => item.ok === false).map((item) => ({ module: row.id, ...item })))
  const skips = rows.flatMap((row) => row.results.filter((item) => item.ok === null).map((item) => ({ module: row.id, ...item })))
  lines.push('', '## 未通过（如实列出，不强制本次解决）', '')
  if (!failures.length) lines.push('无。')
  for (const item of failures) lines.push(`- [ ] ${item.module} · ${item.id} ${item.title}（${item.severity === 'blocker' ? '拒收' : '告警'}）：${item.detail}`)
  lines.push('', '## 跳过项与原因', '')
  if (!skips.length) lines.push('无。')
  for (const item of skips) lines.push(`- ${item.module} · ${item.id} ${item.title}：${item.detail}`)
  if (uiOut) lines.push('', '## 交互证据', '', `截图目录：${uiOut}`)
  lines.push('', '> 这份文件是「改了就要有初步结论」的凭据：跑过什么、过了什么、没跑什么、为什么，全部如实写。')
  return `${lines.join('\n')}\n`
}

async function main() {
  const ctx = loadContext()
  const selected = criteriaFor({ phase: opts.phase, side: opts.side })
  if (!selected.length) { process.stdout.write('没有匹配的验收标准（检查 --phase/--side）\n'); process.exit(2) }
  const changed = opts.changed ? changedModules(ctx) : null
  const targets = ctx.manifests.filter((manifest) => {
    if (opts.modules.length) return opts.modules.includes(manifest.id)
    if (changed) return changed.ids.includes(manifest.id)
    if (opts.scope === 'plugin') return kindOf(manifest) === 'workbench'
    if (opts.scope === 'core') return kindOf(manifest) !== 'workbench'
    return true
  })
  if (!targets.length) {
    process.stdout.write(changed ? '本次改动没有映射到任何模块（文档/工具改动）\n' : '没有匹配的模块（检查 --scope/--module）\n')
    process.exit(changed ? 0 : 2)
  }

  const uiOut = opts.ui ? value('ui-out') ?? join(tmpdir(), `openstory-plugin-ui-${Date.now()}`) : null
  const execute = async (probe, uiEnv) => {
    ctx.http = probe
    ctx.uiReports = new Map()
    const rows = []
    for (const manifest of targets) {
      if (uiEnv) {
        const { runUiFor } = await import('./ui.mjs')
        ctx.uiReports.set(manifest.id, await runUiFor(manifest, { ...uiEnv, outDir: uiOut }))
      }
      const results = await runChecks(manifest, ctx, selected)
      rows.push({
        id: manifest.id,
        name: manifest.name,
        kind: kindOf(manifest),
        declare: summarize(results.filter((item) => item.phase === 'declare')),
        accept: summarize(results.filter((item) => item.phase === 'accept')),
        results
      })
    }
    return rows
  }

  let rows
  if (opts.http || opts.ui) {
    const { withTempDaemon } = await import('../../test/helpers/tempDaemon.mjs')
    const { launchCdpBrowser } = await import('../verify/cdp-browser.mjs')
    rows = await withTempDaemon(async (fx) => {
      let browser = null
      try {
        if (opts.ui) browser = await launchCdpBrowser({ viewport: { width: 1500, height: 980 } })
        return await execute(opts.http ? makeProbe(fx) : null, browser ? { browser, fixture: fx } : null)
      } finally {
        if (browser) await browser.close().catch(() => {})
      }
    }, {
      upstream: opts.http,
      // 知识库的交互/端点验收要真索引与可检索的文档：用仓内官方样板产品包＋脚本化检索夹具。
      knowledge: targets.some((item) => item.id === 'knowledge-base'),
      productKnowledge: targets.some((item) => item.id === 'knowledge-base'),
      scriptedRetrieval: targets.some((item) => item.id === 'knowledge-base')
    })
  } else {
    rows = await execute(null, null)
  }

  if (!opts.quiet) {
    process.stdout.write(`\n${PROTOCOL_SPEC} · ${targets.length} 个模块 · ${selected.length} 条标准${opts.http ? ' · HTTP' : ''}${opts.ui ? ' · UI' : ''}\n\n`)
    process.stdout.write(`  ${pad('模块', 18)}${pad('类型', 10)}${pad('注册告知', 12)}${pad('标准验收', 12)}结论\n`)
    process.stdout.write(`  ${'-'.repeat(60)}\n`)
    for (const row of rows) {
      const verdict = row.declare.verdict === 'pass' && row.accept.verdict === 'pass' ? '通过'
        : row.declare.verdict === 'reject' || row.accept.verdict === 'reject' ? '拒收' : '通过·告警'
      process.stdout.write(`  ${pad(row.id, 18)}${pad(row.kind, 10)}${pad(cell(row.results.filter((item) => item.phase === 'declare')), 12)}${pad(cell(row.results.filter((item) => item.phase === 'accept')), 12)}${verdict}\n`)
    }
  }

  const rejections = rows.flatMap((row) => row.results
    .filter((item) => item.ok === false && (item.severity === 'blocker' || opts.strict))
    .map((item) => ({ module: row.id, ...item })))
  const warnings = rows.flatMap((row) => row.results
    .filter((item) => item.ok === false && item.severity === 'warn')
    .map((item) => ({ module: row.id, ...item })))

  if (rejections.length) {
    process.stdout.write(`\n拒收项（blocker，${rejections.length}）：\n`)
    for (const item of rejections) process.stdout.write(`  ${pad(item.module, 18)}${pad(item.id, 4)}${item.title}——${item.detail}\n`)
  }
  if (warnings.length) {
    process.stdout.write(`\n告警项（warn，${warnings.length}${opts.strict ? '，--strict 已升级为拒收' : '，不阻断'}）：\n`)
    for (const item of warnings) process.stdout.write(`  ${pad(item.module, 18)}${pad(item.id, 4)}${item.title}——${item.detail}\n`)
  }
  if (!rejections.length && !warnings.length && !opts.quiet) process.stdout.write('\n全部标准通过。\n')

  if (opts.attest) {
    await writeFile(opts.attest, attestation({ rows, targets, selected, uiOut, changed }), 'utf-8')
    if (!opts.quiet) process.stdout.write(`\n自证结论已写入 ${opts.attest}\n`)
  }

  if (opts.json) {
    const report = {
      spec: PROTOCOL_SPEC,
      at: new Date().toISOString(),
      options: opts,
      standards: CRITERIA,
      modules: rows.map((row) => ({
        id: row.id, name: row.name, kind: row.kind,
        declare: row.declare, accept: row.accept,
        ui: ctx.uiReports?.get(row.id) ?? null,
        results: row.results
      })),
      totals: {
        modules: rows.length,
        rejected: rows.filter((row) => row.declare.verdict === 'reject' || row.accept.verdict === 'reject').length,
        warnings: warnings.length,
        rejections: rejections.length
      }
    }
    await writeFile(opts.json, `${JSON.stringify(report, null, 2)}\n`, 'utf-8')
    if (!opts.quiet) process.stdout.write(`报告已写入 ${opts.json}\n`)
  }

  if (opts.record) {
    const file = value('record-file') ?? join(ROOT, 'docs', 'acceptance-status.json')
    let ledger = { spec: 'openstory.acceptance-status/v1', modules: {} }
    try {
      const current = JSON.parse(await readFile(file, 'utf-8'))
      if (current?.spec === ledger.spec && current.modules) ledger = current
    } catch { /* 首次记录或文件损坏都重建 */ }
    const at = new Date().toISOString()
    for (const row of rows) {
      ledger.modules[row.id] = {
        at,
        mode: { http: opts.http, ui: opts.ui },
        verdict: row.declare.verdict === 'reject' || row.accept.verdict === 'reject' ? 'reject'
          : row.declare.verdict === 'pass-warn' || row.accept.verdict === 'pass-warn' ? 'pass-warn' : 'pass',
        results: Object.fromEntries(row.results.map((item) => [item.id, item.ok])),
        failures: row.results.filter((item) => item.ok === false).map((item) => ({ id: item.id, detail: item.detail }))
      }
    }
    ledger.at = at
    await writeFile(file, `${JSON.stringify(ledger, null, 2)}\n`, 'utf-8')
    if (!opts.quiet) process.stdout.write(`验收状态已记录 ${file}\n`)
  }

  process.exit(rejections.length ? 1 : 0)
}

main().catch((error) => {
  process.stderr.write(`验收脚本异常：${error?.stack || error}\n`)
  process.exit(2)
})
