/**
 * 产品知识包货架（OS-282）：随应用发布的 `knowledge-packs/`，一包一题材，按需装。
 *
 * 为什么单开一件：知识包装进分发包只是「有文件」，不等于「Agent 能用」——库要先登记，
 * 登记完才有 index、才能被 `knowledgeBaseReferences` 与 `openstory_knowledge_search` 检索到。
 * 以前这一步只靠作者在界面里逐个指目录，八个题材要点八次；Agent 侧更无从知晓有哪些包。
 *
 * 本件只做两件事，都不写盘：
 *   ① `listProductPacks` —— 扫产品货架，报「有哪些包、什么题材、几篇文档、装没装」；
 *   ② `resolvePackRoot` —— 把一个包 id 解成绝对根路径，交给既有的「预览→确认」登记链。
 * 真正的登记仍是 `previewKnowledgeLibrary` ＋ `registerKnowledgeLibrary` 那条唯一写路径，
 * 本件不绕过它、不自己写 `knowledge-libraries.json`。
 *
 * 产品货架不属于任何作品库，因此不按 `root` 收窄——货架位置由 `repoRoot` 决定。
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { loadKnowledgeManifest, scanKnowledgeDocuments } from './knowledgeScanner.mjs'

/** 产品货架目录名（相对仓根）。与 `tools/productAssets.mjs` 的 PRODUCT_ASSET_DIRS 同源。 */
export const PRODUCT_SHELF_DIR = 'knowledge-packs'

const text = (value) => String(value ?? '')

/** 产品货架绝对路径；没有 repoRoot 时返回空串（不猜路径）。 */
export function shelfRootOf(repoRoot) {
  const base = text(repoRoot).trim()
  return base ? join(base, PRODUCT_SHELF_DIR) : ''
}

/**
 * 把包 id 解成目录绝对路径。id 只认稳定小写 slug，杜绝 `../` 一类穿越；
 * 目录不存在或不是目录一律返回 null（由调用方回 NOT_FOUND，不静默兜底）。
 */
export function resolvePackRoot(repoRoot, packId) {
  const id = text(packId).trim()
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id)) return ''
  const shelf = shelfRootOf(repoRoot)
  if (!shelf) return ''
  const target = join(shelf, id)
  if (!existsSync(target)) return ''
  try {
    if (!statSync(target).isDirectory()) return ''
  } catch { return '' }
  return target
}

function packDirs(shelf) {
  if (!shelf || !existsSync(shelf)) return []
  try {
    return readdirSync(shelf)
      .filter((name) => !name.startsWith('.'))
      .filter((name) => {
        try { return statSync(join(shelf, name)).isDirectory() } catch { return false }
      })
      .sort()
  } catch { return [] }
}

/**
 * 扫产品货架。**坏包不抛错**——一个包 manifest 写坏了不许把整个货架读不出来，
 * 而是如实带 `error` 字段列出，让作者看见「这个包有问题」而不是「货架空了」。
 *
 * @param {object} input
 * @param {string} input.repoRoot 仓根（产品货架所在）
 * @param {Array<{id?:string, realRoot?:string, root?:string}>} [input.registered] 已登记库记录
 * @returns {Promise<{ok:true, shelf:string, packs:Array<object>}>}
 */
export async function listProductPacks({ repoRoot, registered = [] } = {}) {
  const shelf = shelfRootOf(repoRoot)
  const registeredIds = new Set((Array.isArray(registered) ? registered : []).map((item) => text(item?.id)))
  const packs = []
  for (const id of packDirs(shelf)) {
    const dir = join(shelf, id)
    const loaded = await loadKnowledgeManifest(dir, 'knowledge.base.json')
    if (!loaded.ok) {
      packs.push({ id, name: id, category: '', categories: [], docCount: 0, entry: '', installed: registeredIds.has(id), error: loaded.message || 'manifest 读取失败' })
      continue
    }
    const { manifest } = loaded
    // 计数只为「作者看一眼够不够厚」，不参与检索；扫描失败当 0，不影响其他包。
    const scanned = await scanKnowledgeDocuments(dir, manifest, {})
    const docCount = scanned?.ok === false ? 0 : (scanned?.files?.length ?? 0)
    packs.push({
      id: text(manifest.id),
      name: text(manifest.name),
      category: text(manifest.classification?.category),
      categories: [...(manifest.classification?.categories ?? [])],
      version: text(manifest.version),
      license: text(manifest.license),
      entry: text(manifest.documentEntry),
      docCount,
      installed: registeredIds.has(text(manifest.id)),
      ...(scanned?.ok === false ? { error: (scanned.errors ?? []).map((error) => text(error.message)).join('；') } : {})
    })
  }
  return { ok: true, shelf, packs }
}

/** 按题材取包（重组为 `{ 题材: [包 id…] }`），供导览与前端分组用；纯函数。 */
export function groupPacksByCategory(packs) {
  const out = new Map()
  for (const pack of Array.isArray(packs) ? packs : []) {
    const key = text(pack?.category).trim() || '未分类'
    if (!out.has(key)) out.set(key, [])
    out.get(key).push(text(pack?.id))
  }
  return Object.fromEntries([...out.entries()].sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN')))
}
