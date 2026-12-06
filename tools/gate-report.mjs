#!/usr/bin/env node
/**
 * OS-278：门禁机器汇总（gate:report）——一键跑当前层门禁，输出可直接贴工单的数字与 HEAD 锚。
 *
 *   node tools/gate-report.mjs                              # 工单层：专项无关的全量/验收/数字锚/架构/E2E
 *   node tools/gate-report.mjs --layer unit,accept          # 指定层
 *   node tools/gate-report.mjs --layer all                  # 含浏览器矩阵与 MCP clean-room
 *   node tools/gate-report.mjs --from <日志目录>             # 只读解析既有日志，不重跑
 *   node tools/gate-report.mjs --json out.json              # 另落机器可读报告
 *
 * 退出码：0＝本层全绿；1＝任一层红或解析不到数字（不许把「没跑出来」当通过）。
 * 工单里贴本报告，不再手抄七个数字——OS-270「专项 10/10」过时声称就是手抄产物。
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SCHEMA = 'openstory.gate-report/v1'
const DEFAULT_LAYERS = ['unit', 'accept', 'anchors', 'arch', 'e2e']
const ALL_LAYERS = [...DEFAULT_LAYERS, 'browser', 'mcp']

/** CI 的日志名与层 id 不同；--from 先找 `<id>.log`，再按这张表回退。 */
const FROM_ALIASES = Object.freeze({
  unit: Object.freeze(['test-round-1.log', 'test-round-2.log']),
  accept: Object.freeze(['acceptance.log']),
  anchors: Object.freeze(['anchors.log', 'number-anchors.log']),
  arch: Object.freeze(['arch-check.log']),
  e2e: Object.freeze(['e2e.log']),
  browser: Object.freeze(['run.log']),
  mcp: Object.freeze(['mcp-build.log'])
})

/** 每层：命令模板 + 从输出抽数字的解析器（解析不到＝红，fail-closed）。 */
export const LAYERS = Object.freeze({
  unit: Object.freeze({
    label: '全量单测',
    command: () => ({ file: process.execPath, args: ['--test', ...readdirSync(join(REPO, 'test')).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => `test/${name}`)] }),
    parse: (text) => {
      // Node 22 输出 `# tests`，Node 24（CI）输出 `ℹ tests`——两种都要认，否则汇总误报红。
      const get = (key) => Number(text.match(new RegExp(`^(?:#|ℹ)\\s+${key}\\s+(\\d+)\\s*$`, 'mu'))?.[1] ?? NaN)
      const total = get('tests')
      return total > 0 && get('fail') === 0
        ? { total, pass: get('pass'), fail: 0, skipped: get('skipped') }
        : null
    }
  }),
  accept: Object.freeze({
    label: '验收门禁',
    command: () => ({ file: process.execPath, args: ['tools/acceptance/acceptance.mjs'] }),
    parse: (text) => {
      const m = text.match(/验收门禁：(\d+) 过 \/ (\d+) 挂 \/ (\d+) 警/u)
      if (!m || Number(m[2]) > 0) return null
      return { total: Number(m[1]), fail: 0, warn: Number(m[3]) }
    }
  }),
  anchors: Object.freeze({
    label: '数字锚',
    command: () => ({ file: process.execPath, args: ['tools/number-anchors.mjs', '--check'] }),
    parse: (text) => {
      const m = text.match(/✓ 数字锚一致：(\d+) 例／门禁 (\d+)／端点 (\d+)/u)
      return m ? { tests: Number(m[1]), gates: Number(m[2]), endpoints: Number(m[3]) } : null
    }
  }),
  arch: Object.freeze({
    label: '架构统计',
    command: () => ({ file: process.execPath, args: ['tools/arch-stats.mjs', '--check'] }),
    parse: (text) => {
      const m = text.match(/✓ ARCHITECTURE\.md 生成段与实测一致（(\d+) 行数据）/u)
      return m ? { rows: Number(m[1]) } : null
    }
  }),
  e2e: Object.freeze({
    label: '隔离全栈 E2E',
    command: () => ({ file: process.execPath, args: ['tools/verify/verify-os172-e2e.mjs'] }),
    parse: (text) => (/✓ OS-172 水浒临时库与新建\/半成品库 e2e 全绿/u.test(text) ? { ok: true } : null)
  }),
  browser: Object.freeze({
    label: '页面浏览器矩阵',
    command: (out) => ({ file: process.execPath, args: ['tools/verify/page-browser-smoke.mjs', '--out', join(out, 'browser')] }),
    parse: (text) => {
      const m = text.match(/页面浏览器 smoke：(\d+) 过 \/ (\d+) 挂 \/ (\d+) 总/u)
      if (!m || Number(m[2]) > 0) return null
      return { total: Number(m[3]), pass: Number(m[1]), fail: 0 }
    }
  }),
  mcp: Object.freeze({
    label: 'MCP 洁净构建',
    command: (out) => ({ file: process.execPath, args: ['tools/verify/verify-mcp-build-e2e.mjs', '--out', join(out, 'mcp')] }),
    parse: (text) => {
      const m = text.match(/"ok":\s*(true|false)[\s\S]*?"tools":\s*(\d+)/u)
      return m && m[1] === 'true' ? { tools: Number(m[2]), ok: true } : null
    }
  })
})

export function headSha() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim() }
  catch { return process.env.GITHUB_SHA || 'unknown' }
}

function parseArgs(argv) {
  const out = { layers: DEFAULT_LAYERS, json: '', from: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--layer') {
      const value = argv[++index] ?? ''
      out.layers = value === 'all' ? [...ALL_LAYERS] : value.split(',').map((item) => item.trim()).filter(Boolean)
    } else if (token === '--json') out.json = resolve(argv[++index] ?? '')
    else if (token === '--from') out.from = resolve(argv[++index] ?? '')
    else throw new Error(`未知参数：${token}`)
  }
  const unknown = out.layers.filter((layer) => !Object.hasOwn(LAYERS, layer))
  if (unknown.length) throw new Error(`未知门禁层：${unknown.join(',')}`)
  return out
}

export function runReport({ layers = DEFAULT_LAYERS, from = '', outDir = mkdtempSync(join(tmpdir(), 'openstory-gate-report-')) } = {}) {
  const results = []
  for (const id of layers) {
    const layer = LAYERS[id]
    const started = Date.now()
    let stdout = ''
    let exitCode = 0
    if (from) {
      const candidates = [`${id}.log`, ...FROM_ALIASES[id]]
      let found = false
      for (const name of candidates) {
        try { stdout = readFileSync(join(from, name), 'utf8'); found = true; break } catch { /* 试下一个别名 */ }
      }
      if (!found) exitCode = 1
    } else {
      const command = layer.command(outDir)
      // unit 已跑过全量时把摘要注入数字锚层，省掉内部那次重复全量（约 28s）。
      const env = { ...process.env }
      if (id === 'anchors') {
        const unit = results.find((item) => item.id === 'unit' && item.ok && item.counts)
        if (unit) env.OPENSTORY_TEST_SUMMARY = JSON.stringify({ ...unit.counts, ok: true })
      }
      try {
        stdout = execFileSync(command.file, command.args, { cwd: REPO, encoding: 'utf8', env, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 })
      } catch (error) {
        stdout = `${error.stdout ?? ''}\n${error.stderr ?? ''}`
        exitCode = error.status ?? 1
      }
    }
    const counts = layer.parse(stdout)
    const ok = exitCode === 0 && counts !== null
    results.push({ id, label: layer.label, ok, exitCode, durationMs: Date.now() - started, counts, ...(counts === null ? { tail: stdout.trim().slice(-600) } : {}) })
  }
  const report = { schema: SCHEMA, head: headSha(), at: new Date().toISOString(), mode: from ? 'logs' : 'run', ok: results.every((item) => item.ok), layers: results }
  return report
}

export function formatReport(report) {
  const lines = [`门禁汇总（HEAD ${report.head.slice(0, 12)} · ${report.mode === 'logs' ? '解析既有日志' : '实跑'}）`]
  for (const item of report.layers) {
    const digits = item.counts ? JSON.stringify(item.counts) : '解析不到数字'
    const ms = `${(item.durationMs / 1000).toFixed(1)}s`
    lines.push(`${item.ok ? '✓' : '✗'} ${item.label.padEnd(12)} ${digits}  ${ms}`)
    if (!item.ok && item.tail) lines.push(`  · ${item.tail.replaceAll('\n', ' / ')}`)
  }
  lines.push(report.ok ? '本层门禁全绿。' : '本层门禁有红项——贴本段给监督线，不要手抄数字。')
  return lines.join('\n')
}

function main(argv) {
  let options
  try { options = parseArgs(argv) } catch (error) { console.error(`✗ ${error.message}`); return 2 }
  const report = runReport(options)
  console.log(formatReport(report))
  if (options.json) writeFileSync(options.json, `${JSON.stringify(report, null, 2)}\n`)
  return report.ok ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
