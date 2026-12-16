/**
 * 检测项：双序盲评对比（kind = 'llm-pairwise'，两稿，依赖 provider）。
 *
 * 同一对稿正反两个顺序各问一次以对消位置偏置：同一稿在两序都赢才算赢，一胜一负记平。
 * 维度/旗标/提示词从检测项配置读取，不内置具体维度名或模型。
 */
import { askJson, textOf } from '../lib/ask.mjs'

export const requiresProvider = true

function paramsOf(check) {
  return check?.params && typeof check.params === 'object' ? check.params : {}
}

function dimensionsOf(check) {
  const dims = Array.isArray(check?.dimensions) ? check.dimensions : []
  if (!dims.length) throw Object.assign(new Error(`检测项 ${check?.id || '（未命名）'} 缺 dimensions 配置`), { code: 'QUALITY_CHECK_CONFIG' })
  return dims
}

function flagLineOf(flag) {
  const label = textOf(flag?.label || flag?.key)
  const desc = textOf(flag?.desc).trim()
  return desc ? `${label}：${desc}` : label
}

/** 由配置生成一次对比的提示（X/Y 顺序由调用方决定）。 */
export function buildRequest(check, { xName = 'X', yName = 'Y', xText = '', yText = '', title = '' } = {}) {
  const dims = dimensionsOf(check)
  const flags = Array.isArray(check?.flags) ? check.flags : []
  const prompt = check?.prompt && typeof check.prompt === 'object' ? check.prompt : {}
  const system = (Array.isArray(prompt.system) ? prompt.system : []).map(textOf).filter(Boolean).join('\n')
    || '你是资深文学编辑与创意写作评测裁判。你要在两个匿名版本 X/Y 中判断哪一版作为小说正文更高级。'
  const task = textOf(prompt.task) || '两版正文写的是同一道题的不同稿。请以盲评方式判断哪一版更有艺术气息、更打动读者。'
  const user = [
    `【对比任务】${title ? title + '：' : ''}${task}`,
    `------ 版本 X（${xName}） ------`,
    '```text',
    textOf(xText).trim(),
    '```',
    `------ 版本 Y（${yName}） ------`,
    '```text',
    textOf(yText).trim(),
    '```',
    '',
    textOf(prompt.dimensionsIntro) || '【评判维度】',
    dims.map((dim, index) => `${index + 1}. **${dim.key}（${textOf(dim.label)}）**：${textOf(dim.desc)}`).join('\n'),
    '',
    textOf(prompt.flagsIntro) || '【负向旗标（命中哪版就在 dim_winners 里判它输）】',
    flags.length ? flags.map((flag) => `- ${flag.key}：${flagLineOf(flag)}`).join('\n') : '（无负向旗标）',
    '',
    '只输出 JSON：',
    '{"winner":"X|Y|tie","confidence":0-1,',
    `"dim_winner":{${dims.map((dim) => `"${dim.key}":"X|Y|tie"`).join(',')}},`,
    '"flags":{"x":[],"y":[]},',
    `"reason":${JSON.stringify(textOf(prompt.reasonLabel) || '为什么这一版更好（具体到句子/手法，不要空话）')}}`
  ].join('\n')
  return { system, user }
}

function winnerOf(result, xName, yName) {
  const value = textOf(result?.winner).trim().toUpperCase()
  if (value === 'TIE' || value === '平' || value === '平局') return 'tie'
  if (value === 'X') return xName
  if (value === 'Y') return yName
  return 'tie'
}

export async function run({ check, provider, a = '', b = '', aName = 'A', bName = 'B', title = '' }) {
  if (!provider || typeof provider.complete !== 'function') {
    throw Object.assign(new Error('双序盲评对比检测项需要 provider'), { code: 'QUALITY_PROVIDER_MISSING' })
  }
  const p = paramsOf(check)
  const dims = dimensionsOf(check)
  const ask = async (xName, yName, xText, yText) => {
    const { system, user } = buildRequest(check, { xName, yName, xText, yText, title })
    const { parsed, meta } = await askJson({
      provider,
      system,
      user,
      maxTokens: Number(p.maxTokens) > 0 ? Number(p.maxTokens) : 6000,
      retry: Number.isInteger(Number(p.maxRetries)) ? Number(p.maxRetries) : 1,
      retryBudgetCap: Number(p.retryBudgetCap) > 0 ? Number(p.retryBudgetCap) : 12000
    })
    return { ...parsed, meta }
  }
  const forward = await ask(aName, bName, a, b) // X=A, Y=B
  const backward = await ask(bName, aName, b, a) // X=B, Y=A
  const first = winnerOf(forward, aName, bName)
  const second = winnerOf(backward, bName, aName)
  const winner = first === second ? first : 'tie'
  const mapDims = (result, xName, yName) => {
    const out = {}
    for (const dim of dims) {
      const value = textOf(result?.dim_winner?.[dim.key]).trim().toUpperCase()
      out[dim.key] = value === 'X' ? xName : value === 'Y' ? yName : 'tie'
    }
    return out
  }
  const dimsForward = mapDims(forward, aName, bName)
  const dimsBackward = mapDims(backward, bName, aName)
  const dimensionWinners = {}
  for (const dim of dims) {
    dimensionWinners[dim.key] = dimsForward[dim.key] === dimsBackward[dim.key] ? dimsForward[dim.key] : 'tie'
  }
  return {
    checkId: check.id,
    kind: 'llm-pairwise',
    ok: true,
    a: aName,
    b: bName,
    winner,
    dimensionWinners,
    orders: {
      forward: { winner: first, raw: forward },
      backward: { winner: second, raw: backward }
    }
  }
}
