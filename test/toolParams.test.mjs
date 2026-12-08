/**
 * OS-283 创作工具参数面：目录 / 三层覆盖链 / 通道语义透传 / 配置往返 / 硬编码清零守卫。
 *
 * 这一层的价值是「确定性」——agent 在 tool 上层管意图，tool 直连执行，
 * 参数必须可配置、可复现、可解释。所以测试盯四件事：
 *   ① 目录是唯一真源：默认值落区间、引擎钉死的键一目了然；
 *   ② 三层覆盖链的顺序与来源标注不许反（用户 < 调用点，钉死的键用户层不生效）；
 *   ③ 无采样旋钮的通道如实标注 emulated，并真把语义前缀塞进 prompt；
 *   ④ 产品代码里不再有硬编码温度（有＝这条改造会悄悄退化）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CRAFT_TOOL_CATALOG,
  CRAFT_TOOL_IDS,
  TOOL_PARAM_KEYS,
  TOOL_PARAM_RANGES,
  TEMPERATURE_BANDS,
  normalizeToolParamMap,
  normalizeToolParamOverride,
  validateToolParamMap,
  resolveToolParams,
  channelDirective,
  toolCatalogPublic
} from '../src/modules/agent-runtime/toolParams.mjs'
import {
  emptyConfigV2,
  normalizeConfigV2,
  validateConfigPatch,
  saveConfigV2,
  loadConfigV2,
  configPublicV2
} from '../src/modules/agent-runtime/config.mjs'
import { chatCompleteViaUpstream, resolveChatUpstream } from '../src/modules/agent-runtime/chatUpstream.mjs'

const REPO = new URL('../', import.meta.url)

/* ---------- ① 目录 ---------- */

test('目录：六支创作工具齐全，默认值都落在合法区间内', () => {
  assert.deepEqual([...CRAFT_TOOL_IDS].sort(), [
    'deduce.candidates', 'deduce.draft', 'deduce.prose',
    'fact.enrich', 'roleplay.opening', 'roleplay.turn'
  ])
  for (const id of CRAFT_TOOL_IDS) {
    const entry = CRAFT_TOOL_CATALOG[id]
    assert.equal(entry.id, id, `${id} 的 id 字段要与键一致`)
    assert.ok(entry.label && entry.group && entry.what, `${id} 缺人读的说明（设置页要用）`)
    for (const [key, value] of Object.entries(entry.defaults)) {
      assert.ok(TOOL_PARAM_KEYS.includes(key), `${id} 的默认键 ${key} 不在参数表里`)
      const range = TOOL_PARAM_RANGES[key]
      assert.ok(value >= range.min && value <= range.max, `${id}.${key} 默认值 ${value} 越界`)
    }
    for (const key of entry.enginePinned) {
      assert.ok(key in entry.defaults, `${id} 钉死的 ${key} 不在默认值里，属于写错`)
    }
  }
})

test('目录：创作要热、抽事实要冷——这是参数面的产品意图，不是随手数', () => {
  assert.ok(CRAFT_TOOL_CATALOG['roleplay.opening'].defaults.temperature > CRAFT_TOOL_CATALOG['deduce.prose'].defaults.temperature)
  assert.ok(CRAFT_TOOL_CATALOG['deduce.candidates'].defaults.temperature >= CRAFT_TOOL_CATALOG['deduce.prose'].defaults.temperature)
  assert.ok(CRAFT_TOOL_CATALOG['fact.enrich'].defaults.temperature < TEMPERATURE_BANDS.strict)
})

test('目录：public 视图只摆有真实消费者的键（OS-146）', () => {
  const publicCatalog = toolCatalogPublic()
  assert.equal(publicCatalog.length, CRAFT_TOOL_IDS.length)
  const enrich = publicCatalog.find((entry) => entry.id === 'fact.enrich')
  assert.deepEqual(enrich.enginePinned, ['maxTokens'])
  assert.equal(enrich.userTunable.includes('maxTokens'), false)
  assert.equal(enrich.userTunable.includes('temperature'), true)
  const prose = publicCatalog.find((entry) => entry.id === 'deduce.prose')
  assert.deepEqual(prose.userTunable, TOOL_PARAM_KEYS, '没有被引擎钉死的工具，五个键都可调')
})

/* ---------- ② 三层覆盖链 ---------- */

test('覆盖链：目录默认 → 用户全局 → 调用点传参，来源逐键标注', () => {
  const base = resolveToolParams({ toolId: 'deduce.prose' })
  assert.deepEqual(base.values, { temperature: 0.7, maxTokens: 1500 })
  assert.deepEqual(base.sources, { temperature: 'catalog', maxTokens: 'catalog' })

  const withUser = resolveToolParams({
    toolId: 'deduce.prose',
    upstream: { toolParams: { 'deduce.prose': { temperature: 1.1 } } }
  })
  assert.equal(withUser.values.temperature, 1.1)
  assert.equal(withUser.values.maxTokens, 1500, '没设的键留在目录默认')
  assert.deepEqual(withUser.sources, { temperature: 'user', maxTokens: 'catalog' })

  const withCall = resolveToolParams({
    toolId: 'deduce.prose',
    upstream: { toolParams: { 'deduce.prose': { temperature: 1.1 } } },
    callSite: { temperature: 0.2, maxTokens: 900 }
  })
  assert.equal(withCall.values.temperature, 0.2, '调用点盖用户设置')
  assert.equal(withCall.values.maxTokens, 900)
  assert.deepEqual(withCall.sources, { temperature: 'callSite', maxTokens: 'callSite' })
})

test('覆盖链：越界一律夹紧，不抛也不放行', () => {
  const clamped = resolveToolParams({
    toolId: 'deduce.draft',
    upstream: { toolParams: { 'deduce.draft': { temperature: 5, maxTokens: 1, topP: 0 } } }
  })
  assert.equal(clamped.values.temperature, TOOL_PARAM_RANGES.temperature.max)
  assert.equal(clamped.values.maxTokens, TOOL_PARAM_RANGES.maxTokens.min)
  assert.equal(clamped.values.topP, TOOL_PARAM_RANGES.topP.min)
  assert.equal(Number.isInteger(clamped.values.maxTokens), true, '字数上限取整')
})

test('覆盖链：引擎钉死的键用户层不生效（调用点每次都会给值，滑块只会骗人）', () => {
  const resolved = resolveToolParams({
    toolId: 'fact.enrich',
    upstream: { toolParams: { 'fact.enrich': { temperature: 0.95, maxTokens: 800 } } }
  })
  assert.equal(resolved.values.temperature, 0.95, '可调的键照常生效')
  assert.equal(resolved.values.maxTokens, 2000, '钉死的键回目录默认')
  assert.equal(resolved.sources.maxTokens, 'catalog')
})

test('覆盖链：没有 toolId 的老调用沿用旧默认（provider 短任务等）', () => {
  const resolved = resolveToolParams({ toolId: '', callSite: { temperature: 0.2 } })
  assert.equal(resolved.values.temperature, 0.2)
  assert.equal(resolved.values.maxTokens, 1500)
})

test('规整：未知键与未知 tool 丢弃，空覆盖不落盘', () => {
  assert.deepEqual(normalizeToolParamOverride({ temperature: 0.9, nonsense: 1 }).values, { temperature: 0.9 })
  assert.deepEqual(normalizeToolParamOverride({ nonsense: 1 }).dropped, ['nonsense'])
  assert.deepEqual(normalizeToolParamMap({ 'no.such.tool': { temperature: 1 }, 'deduce.prose': { temperature: 0.5 }, 'deduce.draft': {} }), {
    'deduce.prose': { temperature: 0.5 }
  })
})

/* ---------- ③ 写入校验 ---------- */

test('校验：未知工具、未知参数、越界、钉死的键都 400 且话说清楚', () => {
  const errors = validateToolParamMap({
    'no.such.tool': { temperature: 1 },
    'deduce.prose': { temperature: 9, nonsense: 2 },
    'fact.enrich': { maxTokens: 800 }
  })
  const fields = errors.map((error) => error.field)
  assert.ok(fields.includes('toolParams.tools.no.such.tool'))
  assert.ok(fields.includes('toolParams.tools.deduce.prose.temperature'))
  assert.ok(fields.includes('toolParams.tools.deduce.prose.nonsense'))
  assert.ok(fields.includes('toolParams.tools.fact.enrich.maxTokens'))
  const pinned = errors.find((error) => error.field === 'toolParams.tools.fact.enrich.maxTokens')
  assert.match(pinned.message, /由引擎按窗口给定/u)
  assert.deepEqual(validateToolParamMap({ 'deduce.prose': { temperature: 0.9 } }), [])
  assert.deepEqual(validateToolParamMap({ 'deduce.prose': null }), [], 'null 是清除，不算错')
})

/* ---------- ④ 通道语义透传 ---------- */

test('通道：HTTP 真发采样参数，不挂语义前缀', () => {
  const directive = channelDirective({ channel: 'http', temperature: 0.95 })
  assert.equal(directive.emulated, false)
  assert.equal(directive.systemPrefix, '')
  assert.equal(directive.band, 'native')
})

test('通道：CLI 低温走保守前缀，DSH 再叠推理档位；中段不谎称近似', () => {
  const cold = channelDirective({ channel: 'dsh-cli', temperature: 0.3 })
  assert.equal(cold.band, 'strict')
  assert.match(cold.systemPrefix, /保守/u)
  assert.equal(cold.reasoningEffort, 'high')
  assert.equal(cold.emulated, true)

  const hot = channelDirective({ channel: 'dsh-cli', temperature: 0.9 })
  assert.equal(hot.band, 'free')
  assert.match(hot.systemPrefix, /放开/u)
  assert.equal(hot.reasoningEffort, 'low')

  const mid = channelDirective({ channel: 'cli', temperature: 0.6 })
  assert.equal(mid.band, 'mid')
  assert.equal(mid.systemPrefix, '')
  assert.equal(mid.reasoningEffort, '')
  assert.match(mid.note, /未做语义近似/u)

  const cliCold = channelDirective({ channel: 'cli', temperature: 0.2 })
  assert.equal(cliCold.reasoningEffort, '', 'CLI 没有推理档位这个旋钮，不许编一个')
})

/* ---------- ⑤ 配置往返 ---------- */

test('配置：toolParams 是可存可读的第五块，未知工具与钉死的键不进配置', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os-tool-params-'))
  const configPath = join(base, 'agent-config.json')
  try {
    assert.deepEqual(emptyConfigV2().toolParams, { tools: {} })
    assert.deepEqual(normalizeConfigV2({}).toolParams, { tools: {} })

    await saveConfigV2(configPath, { toolParams: { tools: { 'deduce.prose': { temperature: 1.2 }, 'fact.enrich': { maxTokens: 800 } } } })
    const loaded = await loadConfigV2(configPath)
    assert.deepEqual(loaded.config.toolParams.tools, { 'deduce.prose': { temperature: 1.2 } }, '钉死的 maxTokens 落盘前就被拒收')

    const publicConfig = configPublicV2(loaded.config, configPath)
    assert.deepEqual(publicConfig.toolParams.tools, { 'deduce.prose': { temperature: 1.2 } })

    // 逐条并：改另一支笔不许把已设的覆盖冲掉
    await saveConfigV2(configPath, { toolParams: { tools: { 'roleplay.turn': { temperature: 0.6 } } } })
    const merged = await loadConfigV2(configPath)
    assert.deepEqual(Object.keys(merged.config.toolParams.tools).sort(), ['deduce.prose', 'roleplay.turn'])

    // null ＝清除回目录默认
    await saveConfigV2(configPath, { toolParams: { tools: { 'deduce.prose': null } } })
    const cleared = await loadConfigV2(configPath)
    assert.deepEqual(cleared.config.toolParams.tools, { 'roleplay.turn': { temperature: 0.6 } })

    // 其它块照旧不受影响
    await saveConfigV2(configPath, { text: { model: 'fixture' } })
    const stillThere = await loadConfigV2(configPath)
    assert.equal(stillThere.config.text.model, 'fixture')
    assert.deepEqual(stillThere.config.toolParams.tools, { 'roleplay.turn': { temperature: 0.6 } })
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('配置：validateConfigPatch 把越界与钉死的键拦在写之前', () => {
  assert.deepEqual(validateConfigPatch({ toolParams: { tools: { 'deduce.prose': { temperature: 0.8 } } } }), [])
  const errors = validateConfigPatch({ toolParams: { tools: { 'deduce.prose': { temperature: 9 } } } })
  assert.equal(errors.length, 1)
  assert.equal(errors[0].field, 'toolParams.tools.deduce.prose.temperature')
  assert.equal(validateConfigPatch({ toolParams: 'nope' }).length, 1)
})

/* ---------- ⑥ 端到端：参数真的发出去了 ---------- */

test('HTTP 通道：用户覆盖的 temperature/maxTokens 真进请求体，回包带 applied 溯源', async () => {
  let body = null
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      body = JSON.parse(raw)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '写好了。' } }] }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/v1/chat/completions`
  try {
    const out = await chatCompleteViaUpstream({
      upstream: {
        ok: true,
        url,
        headers: {},
        model: 'fixture-model',
        toolParams: { 'deduce.prose': { temperature: 1.15, topP: 0.8, presencePenalty: 0.4 } }
      },
      toolId: 'deduce.prose',
      system: '你是叙述者',
      user: '把这一拍写出来'
    })
    assert.equal(out.text, '写好了。')
    assert.equal(body.model, 'fixture-model')
    assert.equal(body.temperature, 1.15)
    assert.equal(body.max_tokens, 1500, '字数取目录默认')
    assert.equal(body.top_p, 0.8)
    assert.equal(body.presence_penalty, 0.4)
    assert.equal(body.messages[0].role, 'system')
    assert.doesNotMatch(body.messages[0].content, /采样档/u, 'HTTP 通道不在提示词里绕温度')
    assert.equal(out.applied.emulated, false)
    assert.equal(out.applied.sources.temperature, 'user')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('全链：resolveChatUpstream 把配置里的覆盖带出来，一路走到请求体', async () => {
  // 这条盯的是最容易漏的接缝——参数若没挂到 upstream 上，上层写什么都白搭。
  let body = null
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      body = JSON.parse(raw)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '嗯。' } }] }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/v1/chat/completions`
  try {
    const config = normalizeConfigV2({
      text: { endpoint: url, model: 'fixture-model' },
      toolParams: { tools: { 'roleplay.turn': { temperature: 0.35 } } }
    })
    const upstream = await resolveChatUpstream(config, { runtimesDirs: [], env: {} })
    assert.equal(upstream.ok, true, upstream.message)
    assert.deepEqual(upstream.toolParams, { 'roleplay.turn': { temperature: 0.35 } })
    const out = await chatCompleteViaUpstream({ upstream, toolId: 'roleplay.turn', system: '推进这一幕' })
    assert.equal(out.text, '嗯。')
    assert.equal(body.temperature, 0.35, '用户设置必须出现在真实请求里')
    assert.equal(body.max_tokens, 600, '其余键留在目录默认')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

/* ---------- ⑦ 守卫：硬编码清零、目录每支笔都有消费者 ---------- */

/** 去掉整行注释，避免把说明里的示例当成代码。 */
function codeOnly(source) {
  return source
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim()
      return !(trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*'))
    })
    .join('\n')
}

test('守卫：三个创作域不再写死 temperature / maxTokens 默认值', async () => {
  for (const file of ['src/modules/deduce/turnProse.mjs', 'src/modules/roleplay/handlers.mjs', 'src/api/handlers/fact.mjs']) {
    const code = codeOnly(await readFile(new URL(file, REPO), 'utf8'))
    assert.doesNotMatch(code, /temperature\s*:/u, `${file} 又出现了硬编码温度——参数面会被绕过去`)
    assert.doesNotMatch(code, /toolId:\s*['"]{2}/u, `${file} 有空 toolId 调用，会退成通用默认`)
  }
})

test('守卫：目录里每一支笔都有真实调用点（没有消费者就不许挂目录）', async () => {
  const consumers = {
    'deduce.prose': 'src/modules/deduce/turnProse.mjs',
    'deduce.draft': 'src/modules/deduce/turnProse.mjs',
    'deduce.candidates': 'src/modules/deduce/turnProse.mjs',
    'roleplay.opening': 'src/modules/roleplay/handlers.mjs',
    'roleplay.turn': 'src/modules/roleplay/handlers.mjs',
    'fact.enrich': 'src/api/handlers/fact.mjs'
  }
  const cache = new Map()
  for (const id of CRAFT_TOOL_IDS) {
    const file = consumers[id]
    assert.ok(file, `${id} 在目录里，但守卫表里没有它的消费者——挂了个没人用的笔`)
    if (!cache.has(file)) cache.set(file, await readFile(new URL(file, REPO), 'utf8'))
    assert.match(cache.get(file), new RegExp(`toolId: ['"]${id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}['"]`, 'u'), `${file} 没消费 ${id}`)
  }
})

test('守卫：chatUpstream 的无旋钮通道必须真的用语义透传（不是死代码）', async () => {
  const source = await readFile(new URL('src/modules/agent-runtime/chatUpstream.mjs', REPO), 'utf8')
  assert.match(source, /channelDirective\(/u)
  assert.match(source, /emulatedPrompt/u, 'CLI/DSH 分支要发带语义前缀的 prompt')
  assert.match(source, /directive\.reasoningEffort/u, 'DSH 要按温度意图叠推理档位')
  assert.match(source, /upstream\.reasoningEffort \|\| directive\.reasoningEffort/u, '用户显式档位必须盖过推断')
})
