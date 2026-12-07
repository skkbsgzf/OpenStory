/**
 * 产品资产目录的公允边界（OS-281 夹具摘牌批）。
 *
 * 背景：验收工具链的构建产物曾直接落进 `knowledge-packs/`，目录后来被产品语义
 * 追认成「知识包货架」，夹具就穿着产品马甲留了下来。这里把边界写成可测的纯函数：
 *
 *   ① 产品资产目录只放人工审核过的真内容包，构建脚本默认不得写入；
 *   ② 夹具构建产物落 `test/fixtures/knowledge-packs/`。
 *
 * 守卫测试见 `test/knowledgePackShelfGuard.test.mjs`。
 */
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** 产品资产货架：只放人工审核过的真内容包。 */
export const PRODUCT_ASSET_DIRS = Object.freeze(['knowledge-packs'])

/** 夹具构建产物的默认落位。 */
export const FIXTURE_OUT_ROOT = 'test/fixtures/knowledge-packs'

export function normalizeRel(repoRoot, target) {
  const abs = isAbsolute(target) ? resolve(target) : resolve(repoRoot, target)
  return relative(repoRoot, abs).split(sep).join('/')
}

/** 目标落在哪个产品资产目录下；不在任何产品目录返回 null。 */
export function productAssetDirOf(repoRoot, target) {
  const rel = normalizeRel(repoRoot, target)
  return PRODUCT_ASSET_DIRS.find((dir) => rel === dir || rel.startsWith(`${dir}/`)) ?? null
}

/**
 * 构建产物落位守卫：目标落在产品资产目录就抛错，除非调用方显式 allowProduct。
 * 产品包入库必须人工审核（内容量、许可、无夹具标记），不走脚本直写。
 */
export function assertFixtureOutDir(target, repoRoot, { allowProduct = false } = {}) {
  const dir = productAssetDirOf(repoRoot, target)
  if (dir && !allowProduct) {
    throw new Error(`构建产物不得直接写入产品资产目录 ${dir}/：${normalizeRel(repoRoot, target)}；夹具请写 ${FIXTURE_OUT_ROOT}/`)
  }
  return { ok: true, rel: normalizeRel(repoRoot, target), product: Boolean(dir) }
}
