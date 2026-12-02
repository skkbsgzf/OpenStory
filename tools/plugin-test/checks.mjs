/**
 * 验收判定：standards.mjs 每条标准在这里有一个函数。
 * 每个函数返回 { ok: true|false|null, detail, evidence? }；ok=null 表示「本环境跳过」。
 */
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { isHostComposition } from '../../src/protocol/moduleIdentity.mjs'
import { validateModuleManifest } from '../../src/protocol/modules.mjs'
import { manifestBytes, sha256, REPO, MODULES_DIR } from './inspect.mjs'

const list = (value) => (Array.isArray(value) ? value : [])
const name = (manifest) => manifest?.name || manifest?.id || '?'
const kindOf = (manifest) => (isHostComposition(manifest.id) ? 'host' : manifest.class || 'unknown')

const activationCache = new Map()

async function activateOne(manifest) {
  const cached = activationCache.get(manifest.id)
  if (cached) return cached
  const { activateModules } = await import('../../src/host/moduleLoader.mjs')
  const { CAPABILITY_SNAPSHOT, MODULE_SOURCES } = await import('../../src/protocol/modules.mjs')
  const pending = activateModules({ snapshot: CAPABILITY_SNAPSHOT, manifests: [manifest], sources: MODULE_SOURCES })
    .then((result) => ({ ok: true, result }))
    .catch((error) => ({ ok: false, error: error?.message || String(error) }))
  activationCache.set(manifest.id, pending)
  return pending
}

/** tab 槽页面 → 前端视图解析结果。 */
function tabViews(manifest, ctx) {
  const pages = new Map(list(manifest.pages).map((page) => [page.id, page]))
  return list(manifest.slots)
    .filter((slot) => slot.slot === 'tab')
    .map((slot) => {
      const page = pages.get(slot.page)
      const entry = ctx.tabs.get(slot.page)
      const iframe = page?.kind === 'iframe'
      const entryFile = iframe && page.entry ? join(MODULES_DIR, manifest.id, page.entry) : null
      return { slot, page, entry, iframe, entryFile }
    })
}

const checks = {
  // ------------------------------------------------------------------ 注册告知
  D1(manifest) {
    const checked = validateModuleManifest(manifest, { dirName: manifest.id, stage: 'C' })
    const issues = [...(checked.errors ?? [])]
    if (checked.ok && checked.manifest?.spec !== 'openstory-module@2') issues.push(`spec 非 openstory-module@2（${checked.manifest?.spec}）`)
    if (Object.prototype.hasOwnProperty.call(manifest, 'core')) issues.push('回潮了 core 字段')
    return { ok: issues.length === 0, detail: issues.join('；') || 'openstory-module@2' }
  },

  D2(manifest, ctx) {
    const issues = []
    const source = ctx.sources.get(manifest.id)
    const dirName = source ? basename(source.sourceDir) : manifest.id
    if (dirName !== manifest.id) issues.push(`id 与目录不一致（${manifest.id} / ${dirName}）`)
    if (!manifest.name) issues.push('缺 name')
    if (!/^\d+\.\d+\.\d+/u.test(manifest.version ?? '')) issues.push(`version 非 semver（${manifest.version}）`)
    if (!isHostComposition(manifest.id)) {
      if (!['workbench', 'kernel'].includes(manifest.class)) issues.push(`class 非法（${manifest.class}）`)
      if (!manifest.entry) issues.push('缺 entry')
      else if (!existsSync(join(MODULES_DIR, manifest.id, manifest.entry))) issues.push(`entry 文件不存在（${manifest.entry}）`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || `${kindOf(manifest)} · v${manifest.version}` }
  },

  D3(manifest, ctx) {
    const source = ctx.sources.get(manifest.id)
    if (!source) return { ok: false, detail: 'MODULE_SOURCES 里没有登记' }
    const actual = sha256(manifestBytes(manifest.id))
    return source.manifestSha256 === actual
      ? { ok: true, detail: `sha256 ${actual.slice(0, 12)}…` }
      : { ok: false, detail: `摘要不符（登记 ${source.manifestSha256.slice(0, 12)}… ≠ 实际 ${actual.slice(0, 12)}…）` }
  },

  D4(manifest, ctx) {
    const issues = []
    const owners = new Map()
    for (const item of ctx.manifests) for (const endpoint of list(item.endpoints)) owners.set(endpoint, [...(owners.get(endpoint) ?? []), item.id])
    for (const endpoint of list(manifest.endpoints)) {
      if (!ctx.endpoints[endpoint]) { issues.push(`未知端点 ${endpoint}`); continue }
      const ownerList = owners.get(endpoint) ?? []
      if (ownerList.length > 1) issues.push(`${endpoint} 被多个模块认领（${ownerList.join('/')}）`)
    }
    for (const capability of list(manifest.capabilities)) {
      if (!ctx.capabilities.has(capability.id)) issues.push(`能力 ${capability.id} 不在能力图里`)
    }
    if (manifest.class === 'kernel') {
      const implementation = ctx.implementations[manifest.id]
      if (!implementation) issues.push('未进入 MODULE_IMPLEMENTATIONS 注册表')
      else for (const capability of list(manifest.capabilities)) {
        const surface = implementation[capability.id]
        if (!surface || !Object.values(surface).some((value) => typeof value === 'function')) issues.push(`能力 ${capability.id} 无函数句柄`)
      }
    }
    const count = `${list(manifest.endpoints).length} 端点 / ${list(manifest.capabilities).length} 能力`
    return { ok: issues.length === 0, detail: issues.join('；') || count }
  },

  D5(manifest, ctx) {
    const issues = []
    const pageIds = new Set(list(manifest.pages).map((page) => page.id))
    for (const page of list(manifest.pages)) if (!page.id || !page.label) issues.push(`页面 ${page.id ?? '?'} 缺 id/label`)
    for (const slot of list(manifest.slots)) if (!pageIds.has(slot.page)) issues.push(`slot ${slot.slot} 引用了未声明的页面 ${slot.page}`)
    for (const view of tabViews(manifest, ctx)) {
      if (view.iframe) {
        if (!view.entryFile || !existsSync(view.entryFile)) issues.push(`iframe 页面 ${view.slot.page} 缺 entry 文件`)
      } else if (!view.entry) issues.push(`tab 页面 ${view.slot.page} 前端没有内置视图，也不是 iframe`)
    }
    const tabs = list(manifest.slots).filter((slot) => slot.slot === 'tab').length
    return { ok: issues.length === 0, detail: issues.join('；') || `${pageIds.size} 页面 / ${tabs} 页签位` }
  },

  D6(manifest, ctx) {
    const issues = []
    for (const requirement of list(manifest.requires)) {
      const capability = ctx.capabilities.get(requirement.id)
      if (!capability) { issues.push(`依赖 ${requirement.id} 不在能力图里`); continue }
      const min = Number(requirement.min) || 1
      if (capability.version < min) issues.push(`依赖 ${requirement.id}@${min} 只有 v${capability.version}`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || `${list(manifest.requires).length} 项硬依赖可解析` }
  },

  // ------------------------------------------------------------------ 后端验收
  async B1(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面不参与 activate' }
    const outcome = await activateOne(manifest)
    if (!outcome.ok) return { ok: false, detail: `activate 抛错：${outcome.error}` }
    const item = outcome.result.activated.find((entry) => entry.id === manifest.id)
    if (!item) return { ok: false, detail: '未进入 activated（快照禁用或 entry 无效）' }
    const missing = list(manifest.requires).filter((requirement) => !item.resolved.some((resolved) => resolved.id === requirement.id))
    if (missing.length) return { ok: false, detail: `hard requires 未解析：${missing.map((item2) => item2.id).join('、')}` }
    return { ok: true, detail: `activated · ${item.resolved.length} 项依赖已解析` }
  },

  async B2(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面不参与贡献校验' }
    const outcome = await activateOne(manifest)
    if (!outcome.ok) return { ok: false, detail: 'activate 失败，无法校验贡献' }
    const contribution = outcome.result.activated.find((entry) => entry.id === manifest.id)?.contribution ?? {}
    const issues = []
    const declared = {
      capabilities: new Set(list(manifest.capabilities).map((item) => item.id)),
      handlers: new Set(list(manifest.endpoints)),
      pages: new Set(list(manifest.pages).map((item) => item.id)),
      settingsConsumers: new Set(list(manifest.settings).map((item) => item.key))
    }
    for (const [field, table] of Object.entries(declared)) {
      for (const key of Object.keys(contribution[field] ?? {})) if (!table.has(key)) issues.push(`${field}:${key} 未声明`)
    }
    for (const key of declared.handlers) if (typeof contribution.handlers?.[key] !== 'function') issues.push(`端点 ${key} 无 handler`)
    for (const capability of declared.capabilities) {
      if (manifest.class === 'kernel' && !contribution.capabilities?.[capability]) issues.push(`能力 ${capability} 未由 activate 返回`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || '贡献与声明一致' }
  },

  async B3(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面无独占端点' }
    const outcome = await activateOne(manifest)
    if (!outcome.ok) return { ok: false, detail: 'activate 失败，端点不可判' }
    const contribution = outcome.result.activated.find((entry) => entry.id === manifest.id)?.contribution ?? {}
    const missing = list(manifest.endpoints).filter((endpoint) => typeof contribution.handlers?.[endpoint] !== 'function')
    return missing.length ? { ok: false, detail: `缺 handler：${missing.join('、')}` } : { ok: true, detail: `${list(manifest.endpoints).length} 个 handler 就绪` }
  },

  async B4(manifest, ctx) {
    if (!ctx.http) return { ok: null, detail: '需要 --http（临时 daemon）' }
    const endpoints = list(manifest.endpoints)
    if (!endpoints.length) return { ok: true, detail: '无独占端点，无隔离面' }
    return ctx.http.withDisabled(manifest.id, async () => {
      const issues = []
      for (const endpoint of endpoints) {
        const response = await ctx.http.call(endpoint)
        if (response.status !== 409) issues.push(`${endpoint} 停用后回 ${response.status}（应 409）`)
        else if (response.payload?.error?.code !== 'MODULE_DISABLED') issues.push(`${endpoint} 错误码 ${response.payload?.error?.code}（应 MODULE_DISABLED）`)
      }
      return { ok: issues.length === 0, detail: issues.join('；') || `${endpoints.length} 个端点停用隔离正常` }
    })
  },

  async B5(manifest, ctx) {
    if (!ctx.http) return { ok: null, detail: '需要 --http（临时 daemon）' }
    const endpoints = list(manifest.endpoints)
    if (!endpoints.length) return { ok: true, detail: '无独占端点，跳过存活探测' }
    const issues = []
    const notes = []
    for (const endpoint of endpoints) {
      const response = await ctx.http.call(endpoint)
      const message = String(response.payload?.error?.message ?? '')
      // 路由缺失/未实现才是插件缺陷；业务 404（文件不存在）与 502/503（上游未配置）不算。
      if (message.includes('没有这个端点') || message.includes('端点未实现')) issues.push(`${endpoint} 路由缺失`)
      else if (response.status === 502 || response.status === 503) notes.push(`${endpoint} 依赖上游（${response.status}）`)
      else if (response.status >= 500) issues.push(`${endpoint} 回 ${response.status}${message ? `（${message.slice(0, 24)}）` : ''}`)
      else if (response.status === 200) {
        const checked = ctx.http.validate(endpoint, response.payload)
        if (!checked.ok) issues.push(`${endpoint} 响应不合契约：${checked.errors?.[0] ?? ''}`)
      }
    }
    if (issues.length) return { ok: false, detail: issues.join('；') }
    const detail = `${endpoints.length} 个端点存活${notes.length ? `（${notes.length} 个依赖上游）` : ''}`
    return { ok: true, detail }
  },

  // ------------------------------------------------------------------ 前端验收
  F1(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面无模块页面' }
    const views = tabViews(manifest, ctx)
    if (!views.length) return { ok: true, detail: '无 tab 槽页面' }
    const issues = []
    for (const view of views) {
      if (view.iframe) { if (!view.entryFile || !existsSync(view.entryFile)) issues.push(`${view.slot.page} iframe entry 缺失`); continue }
      const render = view.entry?.render
      if (!render) { issues.push(`${view.slot.page} 注册表缺 render`); continue }
      if (!ctx.renders.has(render)) issues.push(`${view.slot.page} → render ${render} 没有定义`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || `${views.length} 个页签视图可解析` }
  },

  F2(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面' }
    const issues = []
    for (const view of tabViews(manifest, ctx)) {
      const render = view.entry?.render
      if (view.iframe || !render) continue
      const files = ctx.renders.get(render) ?? []
      if (!files.length) { issues.push(`${render} 无定义（先过 F1）`); continue }
      const inViews = files.some((file) => file.startsWith('public/views/'))
      const inApp = files.includes('public/app.js')
      if (!inViews && inApp && !ctx.hostKept.has(render)) issues.push(`${render} 定义在 app.js 且不在宿主白名单`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || '视图均在 public/views/ 或宿主白名单' }
  },

  F3(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面' }
    const files = new Set()
    for (const view of tabViews(manifest, ctx)) {
      const render = view.entry?.render
      if (!render) continue
      for (const file of ctx.renders.get(render) ?? []) if (file.startsWith('public/views/')) files.add(file)
    }
    if (!files.size) return { ok: null, detail: '视图由宿主装配壳渲染，本模块无独立视图文件' }
    const issues = []
    for (const file of files) {
      const text = ctx.readFile(file)
      if (/#[0-9a-fA-F]{3,8}\b/u.test(text)) issues.push(`${file} 有裸色值`)
      if (/\b(?:rgba?|hsla?)\(/u.test(text)) issues.push(`${file} 有 rgb/hsl 字面量`)
      if (/font-size\s*:\s*[\d.]+px/u.test(text)) issues.push(`${file} 有裸 font-size px`)
    }
    return { ok: issues.length === 0, detail: issues.join('；') || `${files.size} 个视图文件零裸值` }
  },

  F4(manifest, ctx) {
    const settings = list(manifest.settings)
    const issues = []
    for (const setting of settings) if (!ctx.consumers.has(`${manifest.id}:${setting.key}`)) issues.push(`设置 ${setting.key} 未登记消费者`)
    if (manifest.settingsJump && !ctx.settingsSections.has(manifest.settingsJump)) issues.push(`settingsJump 目标 ${manifest.settingsJump} 不在 SETTINGS_NAV`)
    return { ok: issues.length === 0, detail: issues.join('；') || `${settings.length} 项设置 / 指路 ${manifest.settingsJump ?? '无'}` }
  },

  // ------------------------------------------------------------------ 前端交互
  U1(manifest, ctx) {
    if (isHostComposition(manifest.id)) return { ok: true, detail: '宿主组合面无模块页面' }
    const ui = ctx.uiReports?.get(manifest.id)
    if (!ui) return { ok: null, detail: '未跑 --ui（交互脚本未执行）' }
    if (ui.level === 'interaction') return { ok: true, detail: `已编列 ${ui.flows.length} 条交互 flow` }
    if (ui.level === 'smoke') return { ok: false, detail: '只有打开页签冒烟，没有编辑/读写/按钮 flow' }
    return { ok: false, detail: '没有可交互页面' }
  },

  U2(manifest, ctx) {
    const ui = ctx.uiReports?.get(manifest.id)
    if (!ui) return { ok: null, detail: '需要 --ui（真 Chromium）' }
    if (ui.level !== 'interaction') return { ok: null, detail: `未编列交互脚本（${ui.level === 'smoke' ? '仅冒烟' : '无页面'}）` }
    const failed = ui.flows.filter((flow) => !flow.ok)
    if (failed.length) return { ok: false, detail: failed.map((flow) => `${flow.id}：${flow.error}`).join('；') }
    return { ok: true, detail: `${ui.flows.length} 条 flow 全部通过：${ui.flows.map((flow) => flow.id).join('、')}` }
  },

  // ------------------------------------------------------------------ 测试归属
  T1(manifest, ctx) {
    const endpoints = list(manifest.endpoints)
    const paths = endpoints.map((endpoint) => ctx.endpoints[endpoint]?.path).filter(Boolean)
    // 只认「真的碰到这个模块」的引用：文件名、模块目录、独占端点 id/路径。
    // 仅在一句话里提到模块 id 不算专属覆盖（通用治理测试到处都是模块名）。
    const own = ctx.tests.filter((item) => !item.generic && (item.file.includes(manifest.id)
      || item.text.includes(`src/modules/${manifest.id}`)
      || endpoints.some((endpoint) => item.text.includes(endpoint))
      || paths.some((path) => item.text.includes(path))))
    if (own.length) return { ok: true, detail: `${own.length} 个专属测试：${own.slice(0, 3).map((item) => item.file.replace('test/', '')).join('、')}` }
    return { ok: false, detail: '只有通用治理测试提到它，没有专属覆盖' }
  }
}

export async function runChecks(manifest, ctx, criteria) {
  const results = []
  for (const criterion of criteria) {
    const fn = checks[criterion.id]
    if (!fn) { results.push({ id: criterion.id, ...criterion, ok: null, detail: '未实现' }); continue }
    try {
      const outcome = await fn(manifest, ctx)
      results.push({ id: criterion.id, ...criterion, ok: outcome.ok, detail: outcome.detail })
    } catch (error) {
      results.push({ id: criterion.id, ...criterion, ok: false, detail: `探针异常：${error?.message || error}` })
    }
  }
  return results
}

export { checks, tabViews, REPO }
export { name as moduleName, kindOf }
