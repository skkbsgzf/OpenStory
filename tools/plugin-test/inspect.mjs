/**
 * 验收探针：把「仓里的真实状态」读成验收脚本能判的数据。
 * 只读——不写库、不改文件、不起常驻进程。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENDPOINTS } from '../../src/api/contracts.mjs'
import { MODULE_IMPLEMENTATIONS } from '../../src/protocol/capabilityImplementations.mjs'
import {
  BASE_CAPABILITIES, CAPABILITY_SNAPSHOT, MODULE_MANIFESTS, MODULE_SOURCES, MODULES_DIR
} from '../../src/protocol/modules.mjs'
import { TAB_REGISTRY } from '../../public/views/registry.mjs'
import { SETTINGS_NAV } from '../../public/views/settingsViews.mjs'
import { HOST_KEPT_RENDERERS } from '../acceptance/moduleCoverage.mjs'

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export { MODULES_DIR }
export const SPEC = 'openstory-plugin-acceptance@1'

const pathOf = (...parts) => join(REPO, ...parts)

/** 能力图：id → { version, providers[] }，不依赖运行期快照。 */
export function capabilityIndex(manifests = MODULE_MANIFESTS) {
  const index = new Map()
  const add = (id, version, provider) => {
    if (!id) return
    const item = index.get(id) ?? { id, version: 0, providers: [] }
    item.version = Math.max(item.version, Number(version) || 0)
    if (provider) item.providers.push(provider)
    index.set(id, item)
  }
  for (const capability of BASE_CAPABILITIES) add(capability?.id, capability?.version ?? 1, 'base')
  for (const manifest of manifests) {
    for (const capability of manifest.capabilities ?? []) add(capability.id, capability.version, manifest.id)
  }
  return index
}

/** 通用治理测试：一份文件里提到 ≥6 个模块 id 的，算「全仓口径」，不计入任何模块的专属覆盖。 */
export function classifyTests(manifests = MODULE_MANIFESTS) {
  const dir = pathOf('test')
  const files = readdirSync(dir).filter((name) => name.endsWith('.test.mjs'))
  const ids = manifests.map((manifest) => manifest.id)
  const corpus = files.map((name) => {
    const text = readFileSync(join(dir, name), 'utf-8')
    const hits = ids.filter((id) => new RegExp(`['"\`/]${id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}['"\`/]`, 'u').test(text))
    return { file: `test/${name}`, text, moduleHits: hits, generic: hits.length >= 6 }
  })
  return corpus
}

/** 渲染名 → 定义所在文件（app.js 与 public/views/*.mjs / public/*.mjs）。 */
export function renderIndex() {
  const files = [
    pathOf('public', 'app.js'),
    ...readdirSync(pathOf('public', 'views')).filter((name) => name.endsWith('.mjs')).map((name) => pathOf('public', 'views', name)),
    ...readdirSync(pathOf('public')).filter((name) => name.endsWith('.mjs')).map((name) => pathOf('public', name))
  ]
  const index = new Map()
  for (const file of files) {
    const text = readFileSync(file, 'utf-8')
    for (const match of text.matchAll(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=/gu)) {
      const name = match[1] ?? match[2]
      if (!name) continue
      const list = index.get(name) ?? []
      list.push(relative(REPO, file).replaceAll('\\', '/'))
      index.set(name, list)
    }
  }
  return index
}

/** 设置项消费者表（test/moduleSettingsConsumers.test.mjs 的 SETTING_CONSUMERS 字面量）。 */
export function settingConsumers() {
  const file = pathOf('test', 'moduleSettingsConsumers.test.mjs')
  if (!existsSync(file)) return new Map()
  const text = readFileSync(file, 'utf-8')
  const map = new Map()
  for (const match of text.matchAll(/'([\w.-]+:[\w.-]+)'\s*:\s*'([^']+)'/gu)) map.set(match[1], match[2])
  return map
}

export function settingsSectionIds() {
  return new Set(SETTINGS_NAV.flatMap((group) => (group.sections ?? []).map((section) => section.id)))
}

export function tabRegistryIndex() {
  return new Map(TAB_REGISTRY.map((entry) => [entry.id, entry]))
}

/** 模块目录下全部 .mjs 源码（深度 2，够覆盖 <id>/ 与 <id>/engine/）。 */
export function moduleSources(id) {
  const root = join(MODULES_DIR, id)
  if (!existsSync(root)) return []
  const out = []
  const walk = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) { if (depth > 0) walk(full, depth - 1); continue }
      if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js')) out.push({ file: relative(REPO, full).replaceAll('\\', '/'), text: readFileSync(full, 'utf-8') })
    }
  }
  walk(root, 2)
  return out
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

export function manifestBytes(id) {
  const file = join(MODULES_DIR, id, 'module.manifest.json')
  return existsSync(file) ? readFileSync(file, 'utf-8') : ''
}

/** 一次性把验收要用的静态事实读齐。 */
export function loadContext() {
  return {
    spec: SPEC,
    repo: REPO,
    manifests: MODULE_MANIFESTS,
    sources: new Map(MODULE_SOURCES.map((source) => [source.id, source])),
    endpoints: ENDPOINTS,
    implementations: MODULE_IMPLEMENTATIONS,
    capabilities: capabilityIndex(),
    tests: classifyTests(),
    renders: renderIndex(),
    consumers: settingConsumers(),
    settingsSections: settingsSectionIds(),
    tabs: tabRegistryIndex(),
    hostKept: new Set(Object.keys(HOST_KEPT_RENDERERS)),
    snapshotId: CAPABILITY_SNAPSHOT.id,
    snapshotOk: CAPABILITY_SNAPSHOT.ok,
    readFile: (rel) => readFileSync(join(REPO, rel), 'utf-8')
  }
}
