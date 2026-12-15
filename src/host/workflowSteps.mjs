/**
 * 工作流步骤执行器（OS-297）——把「定义里的 use」翻成「真实能力调用」。
 *
 * 这是「workflow 可以封装内部任意能力组合」的落地层：定义只写 `use: 'prose.check'`，
 * 这里负责解析句柄、喂参数、把结果放回编排态。**白名单与执行器必须同源**
 * （`src/protocol/workflowSpec.mjs` 的 `STEP_USES` ↔ 本文件 `ADAPTERS`），
 * 登记了没实现＝能存不能跑，所以 `test/workflowSpec.test.mjs` 会逐条对表。
 *
 * 为什么适配器住宿主：能力句柄要按库快照解析（`resolveCapability`），
 * 而写正文要带 `.history` 备份的写协议——两件都只有宿主能做（边界 R-a/R-b）。
 */
import { resolveRef } from '../protocol/workflowSpec.mjs'
import { text } from '../protocol/rootPath.mjs'
import { resolveCapability } from './capabilityBindings.mjs'

export class StepError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

async function cap(root, id, min = 1) {
  const resolved = await resolveCapability(root, id, { min })
  if (!resolved || !resolved.ok) {
    throw new StepError('PLUGIN_DEGRADED', `能力 ${id} 不可用：` + String(resolved?.message || '未提供'))
  }
  return resolved.capability
}

/** 步骤的主要输入：args 里写死的优先，其次 from 引用，最后按 into/约定键从上游取。 */
function inputOf(step, ctx, keys = []) {
  const args = step?.args && typeof step.args === 'object' ? step.args : {}
  if (step?.from) return resolveRef(step.from, ctx)
  for (const key of keys) if (args[key] !== undefined) return args[key]
  for (const key of keys) if (ctx.outputs && ctx.outputs[key] !== undefined) return ctx.outputs[key]
  return undefined
}

function ctxBlock(ctx) {
  const input = ctx.input || {}
  return [
    '【作者输入】想法：' + text(input.idea),
    '人物名：' + (Array.isArray(input.characters) ? input.characters.join('、') : ''),
    '梗：' + (Array.isArray(input.tropes) ? input.tropes.join('、') : ''),
    '',
    '【已有产物】',
    JSON.stringify(Object.keys(ctx.outputs || {})).slice(0, 500)
  ].join('\n')
}

/** 每个适配器：async (step, ctx) => value（返回值直接进 outputs[into]）。 */
const ADAPTERS = Object.freeze({
  async llm(step, ctx) {
    const args = step.args || {}
    const prompt = text(args.prompt).trim()
    if (!prompt) throw new StepError('INVALID_ENTRY', 'llm 步骤缺 args.prompt')
    const withContext = args.withContext !== false
    const raw = await ctx.llm(withContext ? prompt + '\n\n' + ctxBlock(ctx) : prompt, step.into || 'llm', Number(args.maxTokens) || 4000)
    if (text(args.format).trim() === 'json') {
      const parsed = ctx.parseJson ? ctx.parseJson(raw) : null
      if (!parsed) throw new StepError('WORKFLOW_STAGE_EMPTY', 'llm 步骤没有返回可解析 JSON')
      return parsed
    }
    return { text: String(raw ?? '') }
  },

  async 'text.analyze'(step, ctx) {
    const body = text(inputOf(step, ctx, ['text'])).trim()
    if (!body) throw new StepError('INVALID_ENTRY', 'text.analyze 步骤缺正文')
    const capability = await cap(ctx.root, 'text.analyze')
    const metrics = typeof capability.measure === 'function' ? capability.measure(body) : null
    if (!metrics) throw new StepError('PLUGIN_DEGRADED', 'text.analyze 没有 measure（模块版本不符）')
    return { metrics }
  },

  async 'prose.render'(step, ctx) {
    const beats = inputOf(step, ctx, ['beats'])
    if (!Array.isArray(beats) || !beats.length) throw new StepError('INVALID_ENTRY', 'prose.render 步骤缺拍表（beats）')
    const capability = await cap(ctx.root, 'prose.render')
    const styleId = text((step.args || {}).styleId || ctx.input?.style || '').trim()
    let style = null
    if (styleId) {
      const textCap = await cap(ctx.root, 'text.analyze')
      const limits = typeof textCap.styleLimits === 'function' ? textCap.styleLimits(styleId) : { ok: false }
      if (!limits || limits.ok !== true) throw new StepError('INVALID_ENTRY', '文风限值取不到：' + String(limits?.error || styleId))
      style = { id: styleId, label: limits.label, limits: limits.limits }
    }
    // OS-305：step 也接受 args.mode（缺省 reference＝素材可改写；lock＝显式纯滤镜）。
    // OS-306：文学需求（args.literary，缺省取 input.literary）进契约提示词。
    const mode = text((step.args || {}).mode).trim()
    const literary = (step.args || {}).literary !== undefined ? step.args.literary : ctx.input?.literary
    const opts = { beats, style }
    if (mode) opts.mode = mode
    if (literary) opts.literary = literary
    const contract = capability.buildRenderContract(opts)
    return { contract }
  },

  async 'prose.check'(step, ctx) {
    const args = step.args || {}
    const body = text(inputOf(step, ctx, ['text'])).trim()
    const contract = args.contract && typeof args.contract === 'object' ? args.contract : ctx.outputs?.contract
    if (!body) throw new StepError('INVALID_ENTRY', 'prose.check 步骤缺正文')
    if (!contract) throw new StepError('INVALID_ENTRY', 'prose.check 步骤缺契约（先跑 prose.render）')
    const capability = await cap(ctx.root, 'prose.render')
    const textCap = await cap(ctx.root, 'text.analyze')
    const check = capability.checkRender({ text: body, contract, measure: typeof textCap.measure === 'function' ? textCap.measure : null })
    return { check }
  },

  async 'fact.read'(step, ctx) {
    const capability = await cap(ctx.root, 'fact.store', 3)
    const store = capability.createFactFileStore({ root: ctx.root })
    const listed = await store.list({})
    if (listed && listed.ok === false) throw new StepError('INVALID_ENTRY', '故事源读不了：' + String(listed?.error?.message || ''))
    const entries = Array.isArray(listed?.entries) ? listed.entries : []
    const layer = text((step.args || {}).layer).trim()
    return { entries: layer ? entries.filter((entry) => text(entry?.layer) === layer) : entries }
  },

  async 'fact.plan'(step, ctx) {
    const beats = inputOf(step, ctx, ['beats'])
    if (!Array.isArray(beats) || !beats.length) throw new StepError('INVALID_ENTRY', 'fact.plan 步骤缺拍表（beats）')
    const domain = await cap(ctx.root, 'fact.domain')
    const built = domain.buildPlotPlanEntries({ bookId: ctx.bookId, book: ctx.bookId, chapter: 1, beats })
    if (!built || !built.ok) throw new StepError('INVALID_ENTRY', '拍表没通过 schema 校验：' + String(built?.error?.message || ''))
    return { entries: built.entries }
  },

  async 'fact.write'(step, ctx) {
    const args = step.args || {}
    const entries = Array.isArray(args.entries) ? args.entries : (step.from ? resolveRef(step.from, ctx) : ctx.outputs?.entries)
    if (!Array.isArray(entries) || !entries.length) throw new StepError('INVALID_ENTRY', 'fact.write 步骤缺 entries')
    const written = await ctx.writers.writeFactEntries(entries, step.into || 'fact')
    if (!written) throw new StepError('PLUGIN_DEGRADED', '故事源写入失败（能力不可用或写协议拒绝）')
    return written
  },

  async 'chapter.write'(step, ctx) {
    const args = step.args || {}
    const body = text(inputOf(step, ctx, ['text'])).trim()
    if (!body) throw new StepError('INVALID_ENTRY', 'chapter.write 步骤缺正文')
    const saved = await ctx.writers.writeChapter(body, { title: text(args.title).trim() })
    if (!saved) throw new StepError('WORKFLOW_STAGE_EMPTY', '正文落盘失败')
    return saved
  }
})

export const STEP_ADAPTER_NAMES = Object.freeze(Object.keys(ADAPTERS))

/**
 * 依次执行一段的所有步骤。
 * @returns {Promise<{outputs:object, notes:string[], failed:Array}>}
 */
export async function runSteps(stage, ctx) {
  const outputs = {}
  const notes = []
  const failed = []
  for (const step of stage.steps || []) {
    const adapter = ADAPTERS[step.use]
    if (!adapter) {
      failed.push({ use: step.use, required: step.required === true, error: '没有适配器' })
      if (step.required) break
      continue
    }
    try {
      const value = await adapter(step, { ...ctx, outputs: { ...ctx.outputs, ...outputs } })
      const key = text(step.into).trim() || defaultKeyOf(step.use)
      // 适配器可直接回 {metrics} / {contract} / {entries}：键名照给，不猜。
      if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(outputs, value)
      else outputs[key] = value
      if (step.label) notes.push(`${step.label} 完成`)
    } catch (error) {
      const message = String(error?.message || error)
      failed.push({ use: step.use, required: step.required === true, error: message })
      notes.push(`${step.use} 失败：${message}`)
      if (step.required) break
    }
  }
  return { outputs, notes, failed }
}

function defaultKeyOf(use) {
  return { llm: 'llm', 'text.analyze': 'metrics', 'prose.render': 'contract', 'prose.check': 'check' }[use] || 'value'
}
