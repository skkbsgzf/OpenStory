#!/usr/bin/env node
/**
 * 接口文档生成器（openstory.api-doc@1）
 *
 * 目的：给**外部 agent 与人**同一份可读、可机器解析的接口文档，并让它能被门禁盯住不漂移。
 * 真源：
 *   - `src/api/contracts/`  → 端点 id／方法／路径／请求／响应／错误码（唯一形状真源）
 *   - `src/modules/*​/module.manifest.json` → 端点归属、页面/槽位、能力、依赖、设置项
 *   - `test/**` → 端点是否被真实调用（与 arch-map 的 E 维度同口径：路径出现在测试文本里）
 *   - `docs/KNOWN-GAPS.md`（若存在）→ 缺口编号，供「模块使用指南」交叉引用
 *
 * 产物：
 *   - `docs/API.md`   人读：每个模块一节 + 端点表 + 请求/响应字段 + 使用示例 + 已知缺口
 *   - `docs/api.json` 机器读：同内容的完整结构，外部 agent 直接解析
 *
 * 用法：`node tools/api-doc/build.mjs`（写）／`--check`（比对，不一致退出 1）
 * 设计约束：产物必须确定性（键排序、无随机、时间戳仅在 `at` 字段且比对时剔除）。
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS } from '../../src/api/contracts.mjs'
import { MODULE_MANIFESTS, MODULE_ENDPOINT_OWNERS } from '../../src/protocol/modules.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..')
const OUT_MD = join(REPO, 'docs', 'API.md')
const OUT_JSON = join(REPO, 'docs', 'api.json')
const SPEC = 'openstory.api-doc/v1'

const read = (p) => { try { return readFileSync(p, 'utf8') } catch { return '' } }
const posix = (p) => p.replace(/\\/gu, '/')

/** 类型串 → 人话（契约里用 `string` / `array` / `string?` 这类扁平写法） */
function typeLabel(type) {
  if (typeof type !== 'string') return String(type)
  const optional = type.endsWith('?')
  const base = optional ? type.slice(0, -1) : type
  const map = { string: '字符串', integer: '整数', number: '数字', boolean: '布尔', object: '对象', array: '数组', messages: '消息数组', true: '任意值', 'string|object': '文字或对象' }
  return `${map[base] ?? base}${optional ? '（可选）' : ''}`
}

function shapeRows(shape, where) {
  if (!shape || typeof shape !== 'object') return []
  const rows = []
  for (const key of Object.keys(shape).sort()) {
    const value = shape[key]
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const sub of Object.keys(value).sort()) rows.push([`${where}.${key}.${sub}`, typeLabel(value[sub])])
    } else {
      rows.push([`${where}.${key}`, typeLabel(value)])
    }
  }
  return rows
}

/** 测试覆盖：与 arch-map 同口径——端点路径出现在 test/ 任一文件文本里即算被真实调用 */
const testText = readdirSync(join(REPO, 'test'))
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => read(join(REPO, 'test', f)))
  .join('\n')

/** 缺口台账只做**链接**，不把内容烤进产物：`KNOWN-GAPS.md` 由人维护、变动频繁，
 *  烤进来会让每次缺口更新都触发 `--check` 漂移告警，制造无谓噪音。 */

const moduleById = new Map(MODULE_MANIFESTS.map((m) => [m.id, m]))
const ownerOf = (endpointId) => MODULE_ENDPOINT_OWNERS[endpointId] ?? null

/** 运行时探针结果（可选）：`npm run api:probe` 产出。没有就如实写「未探测」，不假装有。 */
const probeRaw = read(join(REPO, 'docs', 'api-probe.json'))
let probe = null
try { probe = probeRaw ? JSON.parse(probeRaw) : null } catch { probe = null }
const probeById = new Map((probe?.results ?? []).map((r) => [r.id, r]))

const endpointRows = Object.keys(ENDPOINTS).sort().map((id) => {
  const c = ENDPOINTS[id]
  const owner = ownerOf(id)
  const probed = probeById.get(id) ?? null
  return {
    id,
    method: c.method ?? '?',
    path: c.path ?? '',
    owner,
    ownerName: owner ? (moduleById.get(owner)?.name ?? owner) : '宿主',
    tested: Boolean(c.path) && testText.includes(c.path),
    probe: probed ? { status: probed.status, errorCode: probed.errorCode ?? null, routed: probed.routed === true } : null,
    request: c.request ?? {},
    response: c.response ?? {},
    errors: Array.isArray(c.errors) ? [...c.errors] : []
  }
})

const workbenches = MODULE_MANIFESTS.filter((m) => m.class === 'workbench')
const kernels = MODULE_MANIFESTS.filter((m) => m.class === 'kernel')
const hostFaces = MODULE_MANIFESTS.filter((m) => m.class !== 'workbench' && m.class !== 'kernel')

const moduleDocs = [...workbenches, ...kernels, ...hostFaces].map((m) => {
  const own = endpointRows.filter((e) => e.owner === m.id)
  return {
    id: m.id,
    name: m.name,
    class: m.class ?? 'host-composition',
    version: m.version,
    description: m.description ?? '',
    pages: (m.pages ?? []).map((p) => ({ id: p.id, label: p.label ?? p.id, kind: p.kind ?? 'builtin' })),
    slots: (m.slots ?? []).map((s) => ({ slot: s.slot, page: s.page, order: s.order ?? null })),
    settings: (m.settings ?? []).map((s) => ({ key: s.key, label: s.label, type: s.type, default: s.default ?? null })),
    settingsHint: m.settingsHint ?? '',
    settingsJump: m.settingsJump ?? '',
    capabilities: (m.capabilities ?? []).map((c) => `${c.id}@${c.version}`),
    requires: (m.requires ?? []).map((r) => `${r.id}@${r.min}`),
    optionalRequires: (m.optionalRequires ?? []).map((r) => `${r.id}@${r.min}`),
    endpoints: own.map((e) => e.id),
    gapsDoc: 'docs/KNOWN-GAPS.md'
  }
})

const hostEndpoints = endpointRows.filter((e) => !e.owner)
const stats = {
  modules: MODULE_MANIFESTS.length,
  workbench: workbenches.length,
  kernel: kernels.length,
  hostComposition: hostFaces.length,
  endpoints: endpointRows.length,
  moduleOwned: endpointRows.length - hostEndpoints.length,
  hostOwned: hostEndpoints.length,
  tested: endpointRows.filter((e) => e.tested).length,
  untested: endpointRows.filter((e) => !e.tested).length,
  probed: endpointRows.filter((e) => e.probe).length,
  probeRouted: endpointRows.filter((e) => e.probe?.routed).length
}

const doc = { spec: SPEC, at: new Date().toISOString(), stats, modules: moduleDocs, endpoints: endpointRows }

/* ---------------- 人读 Markdown ---------------- */

const lines = []
const push = (...xs) => lines.push(...xs)

push(`# OpenStory 接口文档与模块使用手册（\`${SPEC}\`）`, '')
push('> 本文件由 `tools/api-doc/build.mjs` 从契约、模块 manifest 与测试**生成**，请勿手改。')
push('> 重算 `npm run api:doc`；比对 `npm run api:doc -- --check`（验收门禁 S2.13 盯漂移）。', '')
push('> 配套：[`ARCH-MAP.md`](ARCH-MAP.md)（分层全景与各模块完备度）、[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（未做/未验的缺口）、[`ARCHITECTURE.md`](../ARCHITECTURE.md)（分层职责）。', '')
push(`- 生成时间：${doc.at}`)
push(`- 规模：${stats.modules} 个模块（${stats.workbench} 工作台 / ${stats.kernel} 内核件 / ${stats.hostComposition} 宿主组合面）· ${stats.endpoints} 个契约端点（模块独占 ${stats.moduleOwned} ＋ 宿主 ${stats.hostOwned}）`)
push(`- 测试覆盖：${stats.tested}/${stats.endpoints} 个端点的路径在 \`test/**\` 里被真实调用（${stats.untested} 个未见调用，见文末「未覆盖端点」）`)
push(`- 运行时实测：${stats.probed ? `${stats.probeRouted}/${stats.probed} 个端点接通且错误信封合规（最近探测 ${probe?.at ?? '未知'}，见文末「运行时实测」）` : '**未探测**（跑 `npm run api:probe`）'}`, '')

push('## 怎么用这份文档', '')
push('| 你是 | 从这里读 |', '|---|---|')
push('| 外部 agent | 直接解析 [`api.json`](api.json)：`modules[].endpoints` 给出归属，`endpoints[]` 给出方法/路径/请求/响应/错误码 |')
push('| 人（使用者） | 读每节的「怎么用」：页面入口、设置项、端点示例 |')
push('| 人（维护者） | 看每节的「完成度」与文末「未覆盖端点」；缺口一律记在 [`KNOWN-GAPS.md`](KNOWN-GAPS.md) |', '')
push('**调用约定**：所有端点都在 `127.0.0.1:8807`，带库的请求必须带 `root`（库根绝对路径）；失败统一 `{ ok:false, error:{ code, message, details? } }`。', '')
push('```bash')
push('curl "http://127.0.0.1:8807/api/health"')
push('curl "http://127.0.0.1:8807/api/chapters?root=/path/to/library"')
push('```', '')

const sectionFor = (mod, title) => {
  push(`## ${title}：${mod.name}（\`${mod.id}\`）`, '')
  if (mod.description) push(mod.description, '')
  const meta = []
  meta.push(`- 角色：${mod.class}`)
  if (mod.pages.length) meta.push(`- 页面：${mod.pages.map((p) => `${p.label}（\`${p.id}\`）`).join('、')}`)
  if (mod.slots.length) meta.push(`- 放置位：${mod.slots.map((s) => `${s.slot}/${s.page}${s.order != null ? `（order ${s.order}）` : ''}`).join('、')}`)
  if (mod.capabilities.length) meta.push(`- 提供能力：${mod.capabilities.map((c) => `\`${c}\``).join('、')}`)
  if (mod.requires.length) meta.push(`- 依赖：${mod.requires.map((c) => `\`${c}\``).join('、')}`)
  if (mod.optionalRequires.length) meta.push(`- 可选依赖：${mod.optionalRequires.map((c) => `\`${c}\``).join('、')}`)
  if (mod.settings.length) meta.push(`- 设置项：${mod.settings.map((s) => `\`${s.key}\`（${s.label}）`).join('、')}`)
  else if (mod.settingsHint) meta.push(`- 设置：${mod.settingsHint}`)
  meta.push('- 已知缺口：[`KNOWN-GAPS.md`](KNOWN-GAPS.md)（按模块名检索）')
  push(...meta, '')

  if (!mod.endpoints.length) {
    push(mod.class === 'kernel' ? '_内核件不提供端点——能力经 `context.resolve()` 句柄消费。_' : '_本模块没有独占端点。_', '')
    return
  }
  push('| 端点 | 方法 | 路径 | 测试覆盖 | 运行时实测 |', '|---|---|---|---|---|')
  for (const id of mod.endpoints) {
    const e = endpointRows.find((x) => x.id === id)
    const probeCell = e.probe ? `HTTP ${e.probe.status}${e.probe.errorCode ? ` \`${e.probe.errorCode}\`` : ''}` : '未探测'
    push(`| \`${e.id}\` | ${e.method} | \`${e.path}\` | ${e.tested ? '✓' : '—'} | ${probeCell} |`)
  }
  push('')
}

for (const m of moduleDocs.filter((x) => x.class === 'workbench')) sectionFor(m, '工作台')
for (const m of moduleDocs.filter((x) => x.class === 'kernel')) sectionFor(m, '内核件')
for (const m of moduleDocs.filter((x) => x.class === 'host-composition')) sectionFor(m, '宿主组合面')

push('## 端点详情', '')
push('按 endpointId 字典序。请求/响应字段来自契约的扁平形状表；`?` 结尾表示可选。', '')
for (const e of endpointRows) {
  push(`### \`${e.id}\``, '')
  const probeNote = e.probe
    ? ` · 实测：HTTP ${e.probe.status}${e.probe.errorCode ? ` \`${e.probe.errorCode}\`` : '（成功）'}${e.probe.routed ? '' : ' ⚠ 异常'}`
    : ''
  push(`\`${e.method} ${e.path}\` · 归属：${e.ownerName}${e.owner ? `（\`${e.owner}\`）` : ''} · 测试覆盖：${e.tested ? '✓ 有调用' : '— 未见调用'}${probeNote}`, '')
  const rows = [...shapeRows(e.request, 'request'), ...shapeRows(e.response, 'response')]
  if (rows.length) {
    push('| 字段 | 类型 |', '|---|---|')
    for (const [k, v] of rows) push(`| \`${k}\` | ${v} |`)
    push('')
  }
  if (e.errors.length) { push(`错误码：${e.errors.map((c) => `\`${c}\``).join('、')}`, '') }
}

push('## 运行时实测', '')
if (!probe) {
  push('_未探测。跑 `npm run api:probe`（临时 daemon ＋ 临时库，不碰真库）。_', '')
} else {
  push(`最近一次探测：${probe.at}　样本：${probe.sample ?? '临时库'}`)
  push('')
  push(`口径：${probe.policy}`)
  push('')
  push(`- 探测端点：${probe.stats.endpoints}　接通：${probe.stats.routed}　异常：${probe.stats.failed}`)
  push('')
  const dist = new Map()
  for (const r of probe.results ?? []) {
    const key = `${r.status}${r.errorCode ? ` ${r.errorCode}` : ''}`
    dist.set(key, (dist.get(key) ?? 0) + 1)
  }
  push('| 实测结果 | 端点数 |', '|---|---|')
  for (const [k, v] of [...dist.entries()].sort((a, b) => b[1] - a[1])) push(`| \`${k}\` | ${v} |`)
  push('')
  const bad = (probe.results ?? []).filter((r) => !r.routed)
  if (bad.length) {
    push(`**异常端点 ${bad.length} 个**（这是缺陷线索，不是验证缺口）：`, '')
    push('| 端点 | 方法 | 路径 | 实测 | 说明 |', '|---|---|---|---|---|')
    for (const r of bad) push(`| \`${r.id}\` | ${r.method} | \`${r.path}\` | HTTP ${r.status} | ${r.note} |`)
    push('')
  } else {
    push('全部端点接通且错误信封合规：4xx 一律返回 `{ ok:false, error:{ code } }`，无 5xx。', '')
  }
}

push('## 未覆盖端点（测试里没有真实调用）', '')
const untested = endpointRows.filter((e) => !e.tested)
if (!untested.length) push('无。', '')
else {
  push(`共 ${untested.length} 个——这是**验证缺口**而不是功能缺口：端点已实现，但测试没有真实调用它。`, '')
  push('| 端点 | 方法 | 路径 | 归属 |', '|---|---|---|---|')
  for (const e of untested) push(`| \`${e.id}\` | ${e.method} | \`${e.path}\` | ${e.ownerName} |`)
  push('')
}
push('---', '')
push(`维护约定：本文件由脚本生成，改契约或 manifest 后跑 \`npm run api:doc\`；门禁 S2.13 会在文档与真源不一致时报红。`)

/* ---------------- 写出 / 比对 ---------------- */

const md = `${lines.join('\n')}\n`
const json = `${JSON.stringify(doc, null, 2)}\n`

const stripAt = (s) => s.replace(/"at": "[^"]*"/u, '"at": ""')
const stripMdAt = (s) => s.replace(/^- 生成时间：.*$/mu, '- 生成时间：')
// 换行归一：Windows 按 autocrlf 检出时文件是 CRLF，而生成物按 LF 产出；
// 不归一会让「新克隆 + 本机跑 --check」误判为漂移（与 arch-map 的同一教训）。
const norm = (s) => s.replace(/\r\n?/gu, '\n')

if (process.argv.includes('--check')) {
  const okJson = existsSync(OUT_JSON) && stripAt(norm(read(OUT_JSON))) === stripAt(norm(json))
  const okMd = existsSync(OUT_MD) && stripMdAt(norm(read(OUT_MD))) === stripMdAt(norm(md))
  if (okJson && okMd) {
    console.log(`✓ 接口文档与契约一致（${stats.endpoints} 端点 / ${stats.modules} 模块）`)
    process.exit(0)
  }
  console.error('✗ 接口文档与真源不一致：跑 `npm run api:doc` 重算')
  if (!okJson) console.error('  · docs/api.json 需重算')
  if (!okMd) console.error('  · docs/API.md 需重算')
  process.exit(1)
}

writeFileSync(OUT_MD, md, 'utf-8')
writeFileSync(OUT_JSON, json, 'utf-8')
console.log(`✓ 已生成 docs/API.md · docs/api.json（${stats.endpoints} 端点 / ${stats.modules} 模块；测试覆盖 ${stats.tested}/${stats.endpoints}）`)
