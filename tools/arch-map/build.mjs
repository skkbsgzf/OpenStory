#!/usr/bin/env node
/**
 * 全局工程架构图 + 开发/测试完备度汇总（唯一真源，脚本生成）。
 *
 *   node tools/arch-map/build.mjs            # 生成 docs/ARCH-MAP.md / docs/arch-map.json / docs/arch-map.html
 *   node tools/arch-map/build.mjs --check    # 只比对不写；与仓库现状不一致＝退出 1
 *
 * 数据全部现场算：manifest（声明面）、contracts（端点）、TAB_REGISTRY（前端）、
 * plugin-test 的标准判定（验收面）、test 语料（测试归属）、workorders（待办，仅 develop）。
 * 不手写任何模块清单或数字。
 *
 * 分支模型（2026-12-08 作者定）：`main` 只放功能，`docs/workorders/` 只活在 `develop`。
 * 本脚本因此对工单目录做「在则汇总、不在则写明去 develop 看」的处理——
 * 不要把它改回「目录必须在」，否则 main 上生成不出架构图。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS } from '../../src/api/contracts.mjs'
import { isHostComposition } from '../../src/protocol/moduleIdentity.mjs'
import { MODULE_MANIFESTS, MODULE_SOURCES } from '../../src/protocol/modules.mjs'
import { loadContext } from '../plugin-test/inspect.mjs'
import { runChecks } from '../plugin-test/checks.mjs'
import { criteriaFor } from '../plugin-test/standards.mjs'
import { UI_FLOWS } from '../plugin-test/ui.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = {
  md: join(REPO, 'docs', 'ARCH-MAP.md'),
  json: join(REPO, 'docs', 'arch-map.json'),
  html: join(REPO, 'docs', 'arch-map.html')
}
const SPEC = 'openstory.arch-map/v1'
const checkOnly = process.argv.includes('--check')

const kindOf = (manifest) => (isHostComposition(manifest.id) ? 'host' : manifest.class || 'unknown')
const list = (value) => (Array.isArray(value) ? value : [])

/**
 * 宿主侧能力消费者静态扫描：只读 src/host/*.mjs 与 src/api/handlers/*.mjs 的直接子文件，
 * 逐行取 resolve*Capability(..., '<cap.id>') 的静态字面量，不执行代码、不记具体文件名
 * （避免行号／文件改名变成文档噪声）。只把这些 id 喂给声明了该能力的 kernel。
 */
const HOST_RESOLVE_PATTERNS = [
  /resolve[A-Za-z]*Capability\([^)]*?['"]([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9.]+)['"]/gu,
  /resolveCapability\([^)]*?['"]([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9.]+)['"]/gu
]
function hostResolvedCapabilities() {
  const ids = new Set()
  for (const dir of [join(REPO, 'src', 'host'), join(REPO, 'src', 'api', 'handlers')]) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.mjs')) continue
      const text = readFileSync(join(dir, name), 'utf-8')
      for (const line of text.split(/\r?\n/u)) {
        for (const pattern of HOST_RESOLVE_PATTERNS) {
          for (const match of line.matchAll(pattern)) ids.add(match[1])
        }
      }
    }
  }
  return ids
}

/** 五项全局目标：写在图上，供接手的人第一眼对上「为什么这么分层」。 */
const GOALS = [
  ['数据真相在磁盘', '库＝文件夹；运行态只有 `<库>/.openstory/`；浏览器只做内存视图', 'AGENTS.md 规则 9/10'],
  ['世界书单向性', '正文不反向进世界书上下文；世界书不全量进模型', 'AGENTS.md 规则 3'],
  ['插件可停用', '停用＝页签/端点/钩子一起消失，数据保留；核心工作台也不例外', 'AGENTS.md 规则 6'],
  ['前端令牌单一真源', '颜色/字号/间距只走全局令牌；视图不进 app.js 装配壳', 'docs/UI-KIT.md'],
  ['人在环', '拿不准就问；动稿必须有 diff＋log；验收只给结论不替作者拍板', 'AGENTS.md 软规则＋工单口径']
]

function readLedger() {
  const file = join(REPO, 'docs', 'acceptance-status.json')
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf-8'))
    return parsed?.spec === 'openstory.acceptance-status/v1' ? parsed : null
  } catch { return null }
}

async function computeModel() {
  const ctx = loadContext()
  const ledger = readLedger()
  const criteria = criteriaFor({}).filter((item) => !item.http && !['U1', 'U2'].includes(item.id))
  const sources = new Map(MODULE_SOURCES.map((item) => [item.id, item]))
  const modules = []
  for (const manifest of MODULE_MANIFESTS) {
    const results = await runChecks(manifest, ctx, criteria)
    const record = ledger?.modules?.[manifest.id] ?? null
    const ok = (id) => results.find((item) => item.id === id)?.ok === true
    const failText = (ids) => results.filter((item) => ids.includes(item.id) && item.ok === false).map((item) => `${item.id} ${item.title}`)
    const endpoints = list(manifest.endpoints).map((id) => ({ id, path: ENDPOINTS[id]?.path ?? '', method: ENDPOINTS[id]?.method ?? '' }))
    const hit = endpoints.filter((endpoint) => ctx.tests.some((item) => item.text.includes(endpoint.path)))
    const tabPages = list(manifest.slots).filter((slot) => slot.slot === 'tab')
    const tests = ctx.tests.filter((item) => !item.generic && (item.text.includes(`src/modules/${manifest.id}`)
      || list(manifest.endpoints).some((id) => item.text.includes(id))
      || endpoints.some((endpoint) => item.text.includes(endpoint.path))))
    const kind = kindOf(manifest)
    const dims = {
      D: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'],
      B: ['B1', 'B2', 'B3'],
      F: kind === 'workbench' ? ['F1', 'F2', 'F3'] : null,
      E: endpoints.length ? null : null,
      U: kind === 'workbench' ? null : null,
      T: ['T1']
    }
    const allOk = (ids) => {
      const items = results.filter((item) => ids.includes(item.id))
      if (!items.length) return null
      if (items.some((item) => item.ok === false)) return 0
      return items.some((item) => item.ok === true) ? 1 : null
    }
    const score = {}
    score.D = allOk(dims.D)
    score.B = allOk(dims.B)
    if (record?.results?.B4 === false || record?.results?.B5 === false) score.B = 0
    score.F = dims.F && tabPages.length ? allOk(dims.F) : null
    score.E = endpoints.length ? (hit.length === endpoints.length ? 1 : hit.length ? 0.5 : 0) : null
    const u2 = record?.results?.U2
    const u3 = UI_FLOWS[manifest.id]?.length
      ? (u2 === true ? 1 : u2 === false ? 0 : 0.5)
      : tabPages.length ? 0.5 : null
    score.U = kind === 'workbench' ? u3 : null
    score.T = tests.length ? 1 : 0
    const applicable = Object.values(score).filter((value) => value !== null)
    const total = applicable.length ? Math.round((applicable.reduce((sum, value) => sum + value, 0) / applicable.length) * 100) : 0
    const gaps = [...failText(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'B1', 'B2', 'B3', 'F1', 'F2', 'F3'])]
    if (score.E !== null && score.E < 1) gaps.push(`端点 ${hit.length}/${endpoints.length} 被测试调用`)
    if (u3 === 0) gaps.push('交互 flow 最近一次未通过')
    else if (u3 === 0.5) gaps.push(UI_FLOWS[manifest.id]?.length ? '交互 flow 未验证（跑 --ui --record）' : '前端仅冒烟，无交互 flow')
    if (score.T === 0) gaps.push('无专属测试')
    const uiState = score.U === null ? 'n/a'
      : UI_FLOWS[manifest.id]?.length ? (u2 === true ? 'flow 通过' : u2 === false ? 'flow 拒收' : 'flow 待验')
        : '仅冒烟'
    modules.push({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      kind,
      builtin: sources.get(manifest.id)?.source ?? 'builtin',
      description: String(manifest.description ?? '').split('。')[0],
      pages: list(manifest.pages).map((page) => page.id),
      slots: list(manifest.slots).map((slot) => slot.slot),
      endpoints,
      capabilities: list(manifest.capabilities).map((capability) => capability.id),
      requires: list(manifest.requires).map((item) => item.id),
      optionalRequires: list(manifest.optionalRequires).map((item) => item.id),
      tests: tests.map((item) => item.file),
      ui: uiState,
      lastCheck: record ? { at: record.at, mode: record.mode, verdict: record.verdict } : null,
      score,
      total,
      gaps,
      results: results.map((item) => ({ id: item.id, ok: item.ok, title: item.title, detail: item.detail }))
    })
  }
  const consumers = new Map()
  const addConsumer = (capability, consumer) => {
    const users = consumers.get(capability) ?? []
    if (!users.includes(consumer)) users.push(consumer)
    consumers.set(capability, users)
  }
  for (const module of modules) {
    for (const capability of module.requires) addConsumer(capability, module.id)
    for (const capability of module.optionalRequires) addConsumer(capability, module.id)
  }
  const kernelCapabilities = new Set(modules.filter((module) => module.kind === 'kernel').flatMap((module) => module.capabilities))
  for (const capability of hostResolvedCapabilities()) {
    if (kernelCapabilities.has(capability)) addConsumer(capability, '宿主')
  }
  return { at: new Date().toISOString(), modules, consumers }
}

const WORKORDERS_DIR = join(REPO, 'docs', 'workorders')
const WORKORDERS_BRANCH = 'develop'
/**
 * 工单分层（作者 2026-12-17 定）：根目录只放 meta，工单按状态／验收面落子目录：
 *   active/                    施工中
 *   awaiting/agentic|ux|both/  待验收（agentic＝可代验；ux＝须作者开工作台亲验；both＝两面都要）
 *   archive/                   已验收（归档，不计待办）
 * 扫描面＝active/ ＋ awaiting/<三面>/；archive/ 与根目录 meta 不扫。
 */
const WORKORDER_STATUS_DIRS = Object.freeze(['active', join('awaiting', 'agentic'), join('awaiting', 'ux'), join('awaiting', 'both')])

function hasWorkorders() {
  return existsSync(WORKORDERS_DIR)
}

function pendingWorkorders() {
  if (!hasWorkorders()) return []
  const out = []
  for (const rel of WORKORDER_STATUS_DIRS) {
    const dir = join(WORKORDERS_DIR, rel)
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir).filter((name) => /^OS-\d+.*\.md$/u.test(name))) {
      const text = readFileSync(join(dir, file), 'utf-8')
      const status = (text.match(/状态[：:]\s*\**\s*([^\n*]+)/u)?.[1] ?? '').trim()
      if (/已验收|已交付/u.test(status)) continue
      const title = (text.match(/^#\s+(.+)$/mu)?.[1] ?? file).replace(/^OS-\d+\s*/u, '')
      out.push({ file: `${rel.replace(/\\/gu, '/')}/${file}`, title, status })
    }
  }
  return out
}

const avg = (values) => (values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) : 0)
const mean = (values) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0)
const pct = (score) => (score === null ? '—' : `${Math.round(score * 100)}%`)
const mark = (score) => (score === null ? '–' : score === 1 ? '✓' : score === 0.5 ? '◐' : '×')

function layerModel(model) {
  const workbench = model.modules.filter((item) => item.kind === 'workbench')
  const kernels = model.modules.filter((item) => item.kind === 'kernel')
  const host = model.modules.filter((item) => item.kind === 'host')
  const endpointCount = Object.keys(ENDPOINTS).length
  const dupNames = new Set(workbench.concat(kernels).map((item) => item.name).filter((name, index, all) => all.indexOf(name) !== index))
  const chip = (module) => dupNames.has(module.name) ? `${module.name}(${module.id})·${module.total}%` : `${module.name}·${module.total}%`
  return [
    {
      id: 'ui', title: 'L6 前端工作台', path: 'public/',
      role: '装配壳只减不增；视图在 views/；颜色/字号/间距只走令牌；窄面板 675/420 双档自查',
      items: ['app.js（装配壳）', 'views/ 19 个视图', 'ui-kit.mjs', 'wiki/ 中性层'],
      modules: []
    },
    {
      id: 'api', title: 'L5 契约层', path: 'src/api/',
      role: `形状唯一真源：${endpointCount} 端点；双端校验 validateRequest / validateResponse`,
      items: ['contracts.mjs 聚合', 'contracts/ 11 分片', 'handlers/ 域 handler', 'registry.mjs'],
      modules: []
    },
    {
      id: 'host', title: 'L4 宿主', path: 'src/host/',
      role: 'node:http 手写路由 127.0.0.1:8807；MCP stdio；单实例锁＋stamp＋generation；本机模块四道门',
      items: ['daemon.mjs / mcp.mjs（直跑）', 'moduleLoader·moduleRuntime·moduleRoots', 'http / authorize / sse', 'capabilityBindings'],
      modules: host
    },
    {
      id: 'workbench', title: 'L3 工作台插件', path: 'src/modules/<workbench>/',
      role: '12 个工作台：页签 / 右栏 / 设置区 / 宿主动作；停用即页签、端点、钩子一起消失；只能经能力句柄与端点分派取别家东西',
      items: workbench.map(chip),
      modules: workbench
    },
    {
      id: 'kernel', title: 'L2 底座能力（kernel 模块）', path: 'src/modules/<kernel>/',
      role: '10 个内核件：能力句柄供全仓，零端点零页面；插件「依附」的工作面在这里',
      items: kernels.map(chip),
      modules: kernels
    },
    {
      id: 'protocol', title: 'L1 底座契约', path: 'src/protocol/',
      role: '纯函数/只读契约；I/O 只许登记例外；零转供叶；命名/能力图/写协议/spBots 都在这层',
      items: ['hostWrite 写协议', 'changelog（diff＋log）', 'modules·capabilityGraph·capabilityResolver', 'slots / naming / libraryUpgrade'],
      modules: []
    },
    {
      id: 'phys', title: 'L0 物理内核', path: 'src/kernel/',
      role: 'openstory-kernel@1：写管道、错误词表、身份（5 个文件，别处不许复制）',
      items: ['index.mjs', 'atomicWrite.mjs', 'fsDurability.mjs', 'errors.mjs', 'identity.mjs'],
      modules: []
    },
    {
      id: 'data', title: '数据面（真相）', path: '<库>/.openstory/ ＋ %LOCALAPPDATA%/OpenStory/',
      role: '文件即真相：稿件 .md / fact.data/v3 / 扮演 / 日志 / 草稿 / ui-state；机器级院子只放凭据与信任表',
      items: ['project.json（@4）', '故事源/*.json', 'log/<模块>/*.jsonl', 'drafts / deduce / 扮演', 'agent-config / module-roots'],
      modules: []
    }
  ]
}

function asciiTree(layers) {
  const lines = []
  const dw = (text) => [...text].reduce((sum, char) => sum + (/[\u3000-\u9fa5\uff00-\uffef]/u.test(char) ? 2 : 1), 0)
  const W = 66
  lines.push('```')
  layers.forEach((layer, index) => {
    const label = ` ${layer.title}　${layer.path} `
    lines.push(`┌─${label}${'─'.repeat(Math.max(2, W - 3 - dw(label)))}┐`)
    const items = layer.items.length ? layer.items : ['—']
    for (let i = 0; i < items.length; i += 3) {
      const row = items.slice(i, i + 3).join('　·　')
      lines.push(`│ ${row}`)
    }
    lines.push(`└${'─'.repeat(W - 2)}┘`)
    if (index < layers.length - 1) lines.push('        ▲  依赖方向：上层只经「能力句柄 / 端点分派 / 契约」取下层，不许反向 import')
  })
  lines.push('```')
  return lines.join('\n')
}

function markdown(model) {
  const layers = layerModel(model)
  const workbench = model.modules.filter((item) => item.kind === 'workbench')
  const kernels = model.modules.filter((item) => item.kind === 'kernel')
  const hosts = model.modules.filter((item) => item.kind === 'host')
  const overall = mean(model.modules.map((item) => item.total))
  const dims = ['D', 'B', 'F', 'E', 'U', 'T']
  const dimAvg = (dim) => avg(model.modules.map((item) => item.score[dim]).filter((value) => value !== null))
  const pending = pendingWorkorders()
  const workordersHere = hasWorkorders()
  const lines = []
  lines.push('# OpenStory 工程架构图与完备度（脚本生成，勿手改）', '')
  lines.push(`- 规格：\`${SPEC}\`　生成时间：${model.at}`)
  lines.push(`- 真源：\`src/modules/*/module.manifest.json\`（声明面）＋ \`src/api/contracts\`（端点）＋ \`tools/plugin-test\`（验收面）＋ \`test/**\`（测试归属）${workordersHere ? '＋ `docs/workorders`（待办）' : `（本分支不带工单，待办在 \`${WORKORDERS_BRANCH}\`）`}`)
  lines.push('- 重算：`npm run arch:map`；比对：`npm run arch:map:check`（不一致退出 1）')
  lines.push('- 验收台账：`docs/acceptance-status.json`（`run.mjs --record` 写入；表中「最近验收」取这里，交互纵列据此判通过/拒收）')
  lines.push('- 测试口径：[TEST-METHODOLOGY.md](TEST-METHODOLOGY.md)；插件协议：[../tools/plugin-test/README.md](../tools/plugin-test/README.md)', '')
  lines.push(`## 总览`, '')
  lines.push(`| 指标 | 值 |`, `|---|---|`)
  lines.push(`| 模块 | ${model.modules.length}（${workbench.length} 工作台 / ${kernels.length} 内核件 / ${hosts.length} 宿主组合面） |`)
  lines.push(`| 契约端点 | ${Object.keys(ENDPOINTS).length} |`)
  const delivery = mean(['D', 'B', 'F', 'E', 'T'].map(dimAvg))
  const flowCount = workbench.filter((item) => UI_FLOWS[item.id]?.length).length
  lines.push(`| 交付完备度（D/B/F/E/T） | **${delivery}%** |`)
  lines.push(`| 交互覆盖（U） | ${dimAvg('U')}%（${flowCount}/${workbench.length} 个工作台有交互 flow） |`)
  lines.push(`| 全局完备度 | **${overall}%**（六维均值，非质量分） |`)
  for (const dim of dims) lines.push(`| ${dim} 维度均值 | ${dimAvg(dim)}% |`)
  lines.push(`| 待办工单 | ${workordersHere ? pending.length : `不在本分支（看 \`${WORKORDERS_BRANCH}\`）`} |`, '')
  lines.push('> 完备度是覆盖度，不是质量分。B4 停用隔离 ／ B5 端点存活（需 `--http`）与 U2 交互通过（需 `--ui`）要起真 daemon／浏览器，**不计入本图**；这三项看 `tools/plugin-test` 的验收报告。', '')
  lines.push('## 分层全景', '', asciiTree(layers), '')
  lines.push('## 分层职责与禁止事项', '', '| 层 | 路径 | 职责 | 上层不许做的事 |', '|---|---|---|---|')
  const banned = {
    ui: '不许在页面里写死字号/颜色/页签名单',
    api: '不许绕过契约直连 handler',
    host: '不许私接模块内部实现',
    workbench: '不许 import 别的工作台内部；不许直引内核',
    kernel: '不许有端点/页面/设置项',
    protocol: '不许做 I/O（登记例外除外）、不许转供模块实现',
    phys: '不许复制 writeFileAtomic',
    data: '不许把内容留在浏览器存储'
  }
  for (const layer of layers) lines.push(`| ${layer.title} | \`${layer.path}\` | ${layer.role} | ${banned[layer.id]} |`)
  lines.push('')
  lines.push('## 底座能力（插件依附面）', '', '| 能力 | 提供者 | 消费者 | 实现/端点 | 测试 | 完备度 |', '|---|---|---|---|---|---|')
  for (const module of kernels) {
    for (const capability of module.capabilities) {
      const users = [...new Set((model.consumers.get(capability) ?? []).filter((id) => id !== module.id))]
        .sort((a, b) => (a === '宿主' ? 1 : b === '宿主' ? -1 : a < b ? -1 : a > b ? 1 : 0))
      lines.push(`| \`${capability}\` | ${module.id} | ${users.length ? users.join('、') : '—'} | 能力句柄 | ${module.tests.length} 个文件 | ${module.total}% |`)
    }
  }
  lines.push('')
  lines.push('## 工作台插件（依附在底座之上）', '', '| 模块 | 作用范围 | 端点 | 页面 | 依赖 | 测试 | 交互 | 最近验收 | 完备度 | 缺口 |', '|---|---|---|---|---|---|---|---|---|---|')
  const scopeOf = (module) => [...new Set(module.slots)].map((slot) => ({ tab: '页签', right: '右栏', settings: '设置', panel: '面板', 'host-actions': '宿主动作' }[slot] ?? slot)).join('/') || '无'
  const checkOf = (module) => (module.lastCheck
    ? `${module.lastCheck.mode?.http ? 'http＋' : ''}${module.lastCheck.mode?.ui ? 'ui＋' : ''}静态 · ${module.lastCheck.verdict}`
    : '未记录')
  for (const module of workbench) {
    lines.push(`| ${module.name}（${module.id}） | ${scopeOf(module)} | ${module.endpoints.length} | ${module.pages.join('、') || '—'} | ${module.requires.length ? module.requires.slice(0, 4).join('、') + (module.requires.length > 4 ? ` 等 ${module.requires.length} 项` : '') : '—'} | ${module.tests.length} | ${module.ui} | ${checkOf(module)} | ${module.total}% | ${module.gaps.slice(0, 2).join('；') || '—'} |`)
  }
  lines.push('')
  lines.push('## 宿主组合面', '', '| 模块 | 定位 | 完备度 |', '|---|---|---|')
  for (const module of hosts) lines.push(`| ${module.name}（${module.id}） | 恒启用，不随工作台停用 | ${module.total}% |`)
  lines.push('')
  lines.push('## 完备度分布（缺口优先）', '', '| 模块 | D | B | F | E | U | T | 合计 |', '|---|---|---|---|---|---|---|---|')
  const sorted = [...model.modules].sort((left, right) => left.total - right.total)
  for (const module of sorted) lines.push(`| ${module.id} | ${mark(module.score.D)} | ${mark(module.score.B)} | ${mark(module.score.F)} | ${mark(module.score.E)} | ${mark(module.score.U)} | ${mark(module.score.T)} | ${module.total}% |`)
  lines.push('', '> 图例：✓ 满档　◐ 半档　× 缺口　– 不适用（内核无页面/无端点，不计入均值）', '')
  if (pending.length) {
    lines.push('## 待办工单（从工单文件状态实时汇总）', '')
    for (const item of pending) lines.push(`- [${item.file.replace(/\.md$/u, '')}](workorders/${item.file})　${item.title}　—　${item.status}`)
    lines.push('')
  } else if (!workordersHere) {
    lines.push('## 待办工单', '', `本分支不带工单：工单的实时状态与待办汇总都在 \`${WORKORDERS_BRANCH}\` 分支的 \`docs/workorders/\`（\`git switch ${WORKORDERS_BRANCH}\` 后跑 \`npm run arch:map\` 即可在本图看到）。`, '')
  } else {
    lines.push('## 待办工单（从工单文件状态实时汇总）', '', '无（工单全部归档，没有排队中的单）。', '')
  }
  lines.push('## 目标与约束（分层为什么长这样）', '', '| 目标 | 含义 | 出处 |', '|---|---|---|')
  for (const [title, meaning, from] of GOALS) lines.push(`| ${title} | ${meaning} | ${from} |`)
  lines.push('')
  lines.push('## 怎么更新这张图', '', '```bash', 'npm run arch:map          # 改完 manifest / 端点 / 测试后重算', 'npm run arch:map:check    # 门禁用：仓库与图不一致即红', '```', '', '不要手改本文件：所有数字与清单都从真源算出来，手改会被 `--check` 判为漂移。')
  return `${lines.join('\n')}\n`
}

function html(model) {
  const layers = layerModel(model)
  const color = (score) => (score === null ? '#6f6a63' : score >= 0.85 ? '#3b6d11' : score >= 0.6 ? '#854f0b' : '#a32d2d')
  const bg = (score) => (score === null ? '#f1efe8' : score >= 0.85 ? '#eaf3de' : score >= 0.6 ? '#faeeda' : '#fcebeb')
  const chip = (text, tone = 'plain') => {
    const map = { plain: ['#f7f5f1', '#e7e3dd', '#3d3a36'], workbench: ['#fff1f3', '#ffd1da', '#993556'], kernel: ['#e6f1fb', '#b5d4f4', '#185fa5'], host: ['#e1f5ee', '#9fe1cb', '#0f6e56'] }
    const [fill, line, ink] = map[tone] ?? map.plain
    return `<span style="display:inline-block;background:${fill};border:1px solid ${line};color:${ink};border-radius:8px;padding:2px 8px;margin:0 6px 6px 0;font-size:12px">${text}</span>`
  }
  const bands = layers.map((layer) => {
    const tone = layer.id === 'workbench' ? 'workbench' : layer.id === 'kernel' ? 'kernel' : layer.id === 'host' ? 'host' : 'plain'
    const items = layer.items.map((item) => chip(item, tone)).join('')
    return `<div style="display:grid;grid-template-columns:240px 1fr;gap:16px;padding:14px 18px;border:1px solid #e7e3dd;border-radius:14px;background:#fff;margin-bottom:10px">
      <div><div style="font-weight:500;font-size:13px;color:#222">${layer.title}</div>
      <div style="font-size:11px;color:#6f6a63;font-family:ui-monospace,monospace;margin-top:2px">${layer.path}</div>
      <div style="font-size:11px;color:#6f6a63;margin-top:6px;line-height:1.5">${layer.role}</div></div>
      <div style="align-self:center">${items}</div></div>`
  }).join('')
  const cards = [...model.modules].sort((left, right) => left.total - right.total).map((module) => {
    const dims = ['D', 'B', 'F', 'E', 'U', 'T'].map((dim) => `<span style="display:inline-block;min-width:34px;text-align:center;font-size:11px;color:${color(module.score[dim])};background:${bg(module.score[dim])};border-radius:6px;padding:1px 4px;margin-right:4px">${dim} ${mark(module.score[dim])}</span>`).join('')
    return `<div style="border:1px solid #e7e3dd;border-radius:12px;padding:12px 14px;background:#fff">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
        <div><span style="font-size:13px;font-weight:500;color:#222">${module.name}</span>
        <span style="font-size:11px;color:#6f6a63;margin-left:6px">${module.id} · ${module.kind}</span></div>
        <span style="font-size:15px;font-weight:500;color:${color(module.total / 100)}">${module.total}%</span></div>
      <div style="margin-top:8px">${dims}</div>
      <div style="font-size:11px;color:#6f6a63;margin-top:8px;line-height:1.5">${module.gaps.slice(0, 2).join('；') || '无已知缺口'}</div></div>`
  }).join('')
  const overall = mean(model.modules.map((item) => item.total))
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenStory 架构图与完备度</title></head>
<body style="margin:0;background:#faf9f7;font-family:system-ui,'PingFang SC','Microsoft YaHei',sans-serif;color:#222">
<div style="max-width:1180px;margin:0 auto;padding:32px 24px 56px">
  <div style="font-size:11px;color:#6f6a63;font-family:ui-monospace,monospace">${SPEC} · 生成于 ${model.at}</div>
  <h1 style="font-size:22px;font-weight:500;margin:6px 0 4px">OpenStory 工程架构与完备度</h1>
  <p style="font-size:13px;color:#6f6a63;margin:0 0 20px">全部数字与清单由 <code>npm run arch:map</code> 从 manifest / 端点 / 测试 / 工单现场算出；手改会被 <code>--check</code> 判为漂移。</p>
  <div style="display:flex;gap:28px;flex-wrap:wrap;margin-bottom:24px">
    <div><div style="font-size:11px;color:#6f6a63">全局完备度</div><div style="font-size:26px;font-weight:500">${overall}%</div></div>
    <div><div style="font-size:11px;color:#6f6a63">模块</div><div style="font-size:26px;font-weight:500">${model.modules.length}</div></div>
    <div><div style="font-size:11px;color:#6f6a63">契约端点</div><div style="font-size:26px;font-weight:500">${Object.keys(ENDPOINTS).length}</div></div>
    <div><div style="font-size:11px;color:#6f6a63">待办工单${hasWorkorders() ? '' : `（在 ${WORKORDERS_BRANCH}）`}</div><div style="font-size:26px;font-weight:500">${hasWorkorders() ? pendingWorkorders().length : '—'}</div></div>
  </div>
  <h2 style="font-size:14px;font-weight:500;margin:0 0 10px">分层全景（上层经句柄/端点/契约取下层，不许反向 import）</h2>
  ${bands}
  <h2 style="font-size:14px;font-weight:500;margin:28px 0 10px">模块完备度（缺口优先排序）</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px">${cards}</div>
  <p style="font-size:11px;color:#6f6a63;margin-top:18px">图例：D 声明 · B 后端 · F 前端静态 · E 端点覆盖 · U 交互 · T 测试归属；✓ 满档 ◐ 半档 × 缺口 – 不适用。完备度是覆盖度，不是质量分。</p>
</div></body></html>
`
}

const model = await computeModel()
const md = markdown(model)
const htmlText = html(model)
const json = `${JSON.stringify({ spec: SPEC, at: model.at, workorders: { present: hasWorkorders(), branch: WORKORDERS_BRANCH }, modules: model.modules, pending: pendingWorkorders() }, null, 2)}\n`

if (checkOnly) {
  const drift = []
  for (const [file, text] of [[OUT.md, md], [OUT.html, htmlText], [OUT.json, json]]) {
    if (!existsSync(file)) { drift.push(`${file} 不存在`); continue }
    const current = readFileSync(file, 'utf-8')
    // 行尾先归一：`core.autocrlf=true` 的检出是 CRLF，生成器写 LF——不归一会把干净的仓库判成漂移。
    const strip = (value) => value.replace(/\r\n/gu, '\n').replace(/"at":\s*"[^"]+"/u, '').replace(/生成时间：[^\n]+/u, '').replace(/生成于 [^<]+/u, '')
    if (strip(current) !== strip(text)) drift.push(`${file} 与真源不一致`)
  }
  if (drift.length) {
    process.stderr.write(`架构图漂移：\n${drift.map((line) => `  - ${line}`).join('\n')}\n跑 npm run arch:map 重算\n`)
    process.exit(1)
  }
  process.stdout.write('✓ ARCH-MAP 与真源一致\n')
  process.exit(0)
}

writeFileSync(OUT.md, md, 'utf-8')
writeFileSync(OUT.html, htmlText, 'utf-8')
writeFileSync(OUT.json, json, 'utf-8')
process.stdout.write(`✓ 已生成 docs/ARCH-MAP.md · docs/arch-map.html · docs/arch-map.json（${model.modules.length} 个模块）\n`)
