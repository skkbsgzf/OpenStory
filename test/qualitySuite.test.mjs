/**
 * OS-314：文字质量评测独立套件的守门测试。
 *
 * 覆盖四件事，全部离线（注入假 provider / 假 fetch，不触网、不跑真工作流）：
 *   ① 套件配置驱动：校验、加载优先级、检测项独立开关/选择/按模式过滤；
 *   ② provider 依赖而非写死：不设默认模型（缺模型必须报错，绝不落到 minimax-m4）、
 *      effort 默认不发、两种 profile 的地址/凭据来源、HTTP 错误透传；
 *   ③ 检测项各自独立：dimensions / pairwise / ai-pattern 只读自己的配置，输出互不覆盖；
 *   ④ 回归门规则全部来自入参（默认规则 < 基线 < 显式覆盖），checkRules 的 enforce/advisory 语义。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  SUITE_SPEC,
  validateSuiteConfig,
  loadSuiteConfig,
  selectChecks,
  findCheck,
  defaultMode,
  normalizeList
} from '../tools/quality-lab/lib/config.mjs'
import {
  resolveProviderConfigPath,
  resolveModel,
  resolveEffort,
  createProvider,
  resolveProvider
} from '../tools/quality-lab/lib/providers.mjs'
import { parseJsonFromText, askJson } from '../tools/quality-lab/lib/ask.mjs'
import * as dimensions from '../tools/quality-lab/checks/dimensions.mjs'
import * as pairwise from '../tools/quality-lab/checks/pairwise.mjs'
import { measureAiPattern, run as runAiPattern } from '../tools/quality-lab/checks/aiPattern.mjs'
import { moduleFor, requiresProviderOf } from '../tools/quality-lab/checks/index.mjs'
import { previewProviders, runCheck, runChecks } from '../tools/quality-lab/suite.mjs'
import { evaluateGate } from '../tools/quality-lab/gate.mjs'

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)))

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'quality-suite-'))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function tempSuite(dir, name, config) {
  const file = join(dir, name)
  writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config, null, 2), 'utf-8')
  return file
}

function fakeResponse({ status = 200, payload = {}, bodyText = '' } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => bodyText
  }
}

function chatPayload(content, { reasoning = '', model = 'served-model', usage = null } = {}) {
  return {
    model,
    choices: [{ message: { content, ...(reasoning ? { reasoning_content: reasoning } : {}) } }],
    usage
  }
}

/** 迷你套件：一个确定性检测项 + 一个分维检测项（自定义维度/旗标），provider 走环境变量。 */
function miniSuite() {
  return {
    spec: SUITE_SPEC,
    id: 'mini-suite',
    name: '迷你测试套件',
    provider: {
      default: 'compat',
      profiles: {
        compat: { type: 'openai-compatible', endpointEnv: 'Q_EP', apiKeyEnv: 'Q_KEY', apiKeyRequired: true }
      }
    },
    model: { env: 'QUALITY_JUDGE_MODEL' },
    reasoningEffort: { env: 'QUALITY_JUDGE_EFFORT', default: '' },
    checks: [
      {
        id: 'ai-pattern',
        kind: 'deterministic',
        name: '去 AI 味读数',
        enabled: true,
        mode: 'single',
        params: {
          minChars: 10,
          patterns: [{ key: 'parallel', label: '排比', regex: '不是[^。！？\\n]{0,20}而是' }],
          flagRules: [{ flag: 'ai-parallel', metric: 'parallelPer1000', op: '>=', value: 1, label: '排比密' }]
        }
      },
      {
        id: 'dims',
        kind: 'llm-rubric',
        name: '分维',
        enabled: true,
        mode: 'single',
        params: { min: 1, max: 10, overallMin: 0, overallMax: 100, maxTokens: 200, maxRetries: 0 },
        prompt: { system: ['系统提示'], dimensionsIntro: '【维】', flagsIntro: '【旗】' },
        dimensions: [
          { key: 'a', label: '甲', desc: '甲描述', weight: 3 },
          { key: 'b', label: '乙', desc: '乙描述', weight: 1 }
        ],
        flags: [{ key: 'f1', label: '旗一', desc: '旗一描述' }]
      }
    ]
  }
}

const dimsCheckOf = (suite) => findCheck(suite, 'dims')

// ───────────────────────── ① 配置层 ─────────────────────────

test('仓库 suite.json 自校验：检测项独立声明、不设默认模型、effort 默认不发', () => {
  const { path, config } = loadSuiteConfig({ env: {} })
  assert.equal(config.spec, SUITE_SPEC)
  assert.equal(validateSuiteConfig(config).ok, true)
  assert.ok(config.id)
  const ids = config.checks.map((check) => check.id)
  assert.deepEqual(ids, ['dimensions', 'ai-pattern', 'pairwise'])
  assert.equal(new Set(ids).size, ids.length)
  // 套件不设默认模型：model 只有 env/note，没有 name；检测项也不自带模型名
  assert.equal(config.model.name, undefined)
  assert.equal(config.reasoningEffort.default, '')
  assert.ok(config.checks.every((check) => !check.model))
  assert.ok(config.provider.profiles[config.provider.default], 'provider.default 必须指向已声明 profile')
  assert.ok(path.endsWith('suite.json'))
})

test('validateSuiteConfig：合法最小配置通过，各类坏配置逐条报错', () => {
  const minimal = { spec: SUITE_SPEC, id: 'tmp', checks: [{ id: 'x', kind: 'deterministic', name: 'X' }] }
  assert.deepEqual(validateSuiteConfig(minimal), { ok: true, errors: [] })

  assert.equal(validateSuiteConfig(null).ok, false)
  assert.match(validateSuiteConfig({ ...minimal, spec: 'other@1' }).errors.join('\n'), /spec 必须是/)
  assert.match(validateSuiteConfig({ ...minimal, id: ' ' }).errors.join('\n'), /缺套件 id/)
  assert.match(validateSuiteConfig({ ...minimal, checks: [] }).errors.join('\n'), /checks 必须是非空数组/)
  assert.match(
    validateSuiteConfig({ ...minimal, checks: [{ id: 'x', kind: 'deterministic', name: 'A' }, { id: 'x', kind: 'deterministic', name: 'B' }] }).errors.join('\n'),
    /id 重复/
  )
  assert.match(
    validateSuiteConfig({ ...minimal, checks: [{ id: 'x', kind: 'deterministic', name: 'X', enabled: 'yes' }] }).errors.join('\n'),
    /enabled 必须是布尔值/
  )
  assert.match(
    validateSuiteConfig({
      ...minimal,
      checks: [{
        id: 'x', kind: 'llm-rubric', name: 'X',
        dimensions: [{ key: 'a', label: 'A', weight: 0 }],
        params: { flagRules: [{ flag: 'f', metric: 'm', op: '≈', value: 1 }, { flag: 'f', metric: 'm', op: '>=', value: 'x' }] }
      }]
    }).errors.join('\n'),
    /weight 必须是正数[\s\S]*op 不支持[\s\S]*value 必须是数字/
  )
  assert.match(
    validateSuiteConfig({
      ...minimal,
      checks: [{ id: 'x', kind: 'deterministic', name: 'X', params: { patterns: [{ key: 'p', regex: '(' }] } }]
    }).errors.join('\n'),
    /regex 无法编译/
  )
  assert.match(
    validateSuiteConfig({
      ...minimal,
      provider: { default: 'missing', profiles: { a: { type: 'openai-compatible' } } }
    }).errors.join('\n'),
    /provider\.default 指向不存在的 profile/
  )
})

test('loadSuiteConfig：路径优先级与两类错误码', () => {
  withTempDir((dir) => {
    const a = tempSuite(dir, 'a.json', { spec: SUITE_SPEC, id: 'a', checks: [{ id: 'x', kind: 'deterministic', name: 'X' }] })
    const b = tempSuite(dir, 'b.json', { spec: SUITE_SPEC, id: 'b', checks: [{ id: 'x', kind: 'deterministic', name: 'X' }] })
    const broken = tempSuite(dir, 'broken.json', '{ not json')
    const invalid = tempSuite(dir, 'invalid.json', { spec: 'wrong', id: 'c', checks: [] })
    const missing = join(dir, 'nope.json')

    assert.equal(loadSuiteConfig({ configPath: a, env: { QUALITY_SUITE_CONFIG: b }, fallbackPath: missing }).config.id, 'a')
    assert.equal(loadSuiteConfig({ configPath: '', env: { QUALITY_SUITE_CONFIG: b }, fallbackPath: missing }).config.id, 'b')
    assert.equal(loadSuiteConfig({ configPath: a, env: {} }).path, resolve(a))

    assert.throws(() => loadSuiteConfig({ configPath: missing, env: {} }), (error) => error.code === 'QUALITY_SUITE_MISSING')
    assert.throws(() => loadSuiteConfig({ configPath: broken, env: {} }), (error) => error.code === 'QUALITY_SUITE_INVALID')
    assert.throws(() => loadSuiteConfig({ configPath: invalid, env: {} }), (error) => error.code === 'QUALITY_SUITE_INVALID' && error.errors.length > 0)
  })
})

test('selectChecks：配置是唯一开关来源，显式 --checks 可临时挑被禁用项，mode 过滤', () => {
  const suite = miniSuite()
  suite.checks.push({ id: 'off', kind: 'deterministic', name: '停用项', enabled: false })
  suite.checks.push({ id: 'pair', kind: 'llm-pairwise', name: '对比项' })

  assert.equal(defaultMode('llm-pairwise'), 'pairwise')
  assert.equal(defaultMode('llm-rubric'), 'single')
  assert.equal(defaultMode('deterministic'), 'single')
  assert.deepEqual(normalizeList(' a, b ,,c '), ['a', 'b', 'c'])
  assert.deepEqual(normalizeList(['a', ' b ']), ['a', 'b'])

  const ids = (list) => list.map((check) => check.id)
  assert.deepEqual(ids(selectChecks(suite)), ['ai-pattern', 'dims', 'pair'])
  assert.deepEqual(ids(selectChecks(suite, { mode: 'single' })), ['ai-pattern', 'dims'])
  assert.deepEqual(ids(selectChecks(suite, { mode: 'pairwise' })), ['pair'])
  // 显式挑：能临时跑配置里 enabled:false 的项；也能挑 pairwise 进单稿批次（这里只验证选择本身）
  assert.deepEqual(ids(selectChecks(suite, { checks: 'off' })), ['off'])
  assert.deepEqual(ids(selectChecks(suite, { checks: ['dims', 'off'], skip: 'off' })), ['dims'])

  assert.throws(() => selectChecks(suite, { checks: 'nope' }), (error) => error.code === 'QUALITY_CHECK_UNKNOWN')
  assert.throws(() => selectChecks(suite, { mode: 'single', checks: 'pair' }), (error) => error.code === 'QUALITY_NO_CHECKS')
  assert.throws(() => selectChecks(suite, { skip: 'ai-pattern,dims,pair' }), (error) => error.code === 'QUALITY_NO_CHECKS')
  assert.equal(findCheck(suite, 'dims').id, 'dims')
  assert.equal(findCheck(suite, 'nope'), null)
})

// ───────────────────────── ② provider 层 ─────────────────────────

test('resolveModel / resolveEffort：优先级明确，缺模型直接报错且不设默认模型', () => {
  const suite = { model: { env: 'QUALITY_JUDGE_MODEL' }, reasoningEffort: { env: 'QUALITY_JUDGE_EFFORT', default: '' } }
  assert.equal(resolveModel({ suite, check: {}, overrides: { model: 'm-cli' }, env: { QUALITY_JUDGE_MODEL: 'm-env' } }), 'm-cli')
  assert.equal(resolveModel({ suite, check: { model: 'm-check' }, overrides: {}, env: { QUALITY_JUDGE_MODEL: 'm-env' } }), 'm-check')
  assert.equal(resolveModel({ suite, check: {}, overrides: {}, env: { QUALITY_JUDGE_MODEL: 'm-env' } }), 'm-env')
  assert.equal(resolveModel({ suite: { ...suite, model: { env: 'QUALITY_JUDGE_MODEL', name: 'm-suite' } }, check: {}, overrides: {}, env: {} }), 'm-suite')

  let caught = null
  try { resolveModel({ suite, check: {}, overrides: {}, env: {} }) } catch (error) { caught = error }
  assert.ok(caught, '没有任何显式来源时必须报错')
  assert.equal(caught.code, 'QUALITY_MODEL_MISSING')
  assert.match(caught.message, /不设默认模型/)
  assert.doesNotMatch(caught.message, /minimax-m4/u)

  assert.equal(resolveEffort({ suite, check: {}, overrides: {}, env: {} }), '')
  assert.equal(resolveEffort({ suite, check: {}, overrides: {}, env: { QUALITY_JUDGE_EFFORT: 'low' } }), 'low')
  assert.equal(resolveEffort({ suite, check: { reasoningEffort: 'medium' }, overrides: {}, env: { QUALITY_JUDGE_EFFORT: 'low' } }), 'medium')
  assert.equal(resolveEffort({ suite, check: { reasoningEffort: 'medium' }, overrides: { effort: 'high' }, env: { QUALITY_JUDGE_EFFORT: 'low' } }), 'high')
})

test('resolveProviderConfigPath：显式环境变量 > LOCALAPPDATA > ~/.config', () => {
  assert.equal(resolveProviderConfigPath({ QUALITY_PROVIDER_CONFIG: 'D:/x/pc.json', LOCALAPPDATA: 'C:/L' }), 'D:/x/pc.json')
  assert.equal(resolveProviderConfigPath({ LOCALAPPDATA: 'C:/L' }), join('C:/L', 'OpenStory', 'provider-config.json'))
  assert.match(resolveProviderConfigPath({}), /provider-config\.json$/)
})

test('resolveProvider：两种 profile 的地址/凭据来源与缺项报错', () => {
  withTempDir((dir) => {
    const pc = join(dir, 'provider-config.json')
    writeFileSync(pc, JSON.stringify({ text: { endpoint: 'http://127.0.0.1:9/chat', apiKey: 'k-test' } }), 'utf-8')
    const suite = {
      provider: {
        default: 'gw',
        profiles: {
          gw: { type: 'openstory-provider-config', configPathEnv: 'Q_PC' },
          compat: { type: 'openai-compatible', endpointEnv: 'Q_EP', apiKeyEnv: 'Q_KEY', apiKeyRequired: true },
          dead: { type: 'mystery' }
        }
      },
      model: { env: 'QUALITY_JUDGE_MODEL' },
      reasoningEffort: { env: 'QUALITY_JUDGE_EFFORT', default: '' }
    }
    const check = { id: 'dims', model: null }

    const gw = resolveProvider({ suite, check, overrides: { model: 'm-gw' }, env: { Q_PC: pc, LOCALAPPDATA: dir } })
    assert.equal(gw.id, 'gw')
    assert.equal(gw.model, 'm-gw')
    assert.equal(gw.endpoint, 'http://127.0.0.1:9/chat')
    // 缺模型时（即使凭据齐全）也要在解析 provider 阶段就报错
    assert.throws(
      () => resolveProvider({ suite, check, overrides: {}, env: { Q_PC: pc, LOCALAPPDATA: dir } }),
      (error) => error.code === 'QUALITY_MODEL_MISSING'
    )
    assert.throws(() => resolveProvider({ suite, check, overrides: { model: 'm' }, env: { LOCALAPPDATA: dir } }), (error) => error.code === 'QUALITY_PROVIDER_CONFIG_MISSING')

    const compat = resolveProvider({
      suite, check, overrides: { model: 'm-x', effort: 'low' }, env: { QUALITY_PROVIDER: 'compat', Q_EP: 'http://ep/v1', Q_KEY: 'k' }
    })
    assert.equal(compat.id, 'compat')
    assert.equal(compat.model, 'm-x')
    assert.equal(compat.reasoningEffort, 'low')
    assert.throws(
      () => resolveProvider({ suite, check, overrides: { model: 'm', provider: 'compat' }, env: { Q_EP: 'http://ep/v1' } }),
      (error) => error.code === 'QUALITY_PROVIDER_KEY_MISSING'
    )
    assert.throws(
      () => resolveProvider({ suite, check, overrides: { model: 'm', provider: 'compat' }, env: { Q_KEY: 'k' } }),
      (error) => error.code === 'QUALITY_PROVIDER_ENDPOINT_MISSING'
    )
    // 缺模型：凭据齐全也必须在 resolveProvider 阶段就报错（不写死模型）
    assert.throws(
      () => resolveProvider({ suite, check, overrides: { provider: 'compat' }, env: { Q_EP: 'http://ep/v1', Q_KEY: 'k' } }),
      (error) => error.code === 'QUALITY_MODEL_MISSING'
    )
    assert.throws(
      () => resolveProvider({ suite, check, overrides: { model: 'm', provider: 'nope' }, env: {} }),
      (error) => error.code === 'QUALITY_PROVIDER_UNKNOWN'
    )
    assert.throws(
      () => resolveProvider({ suite, check, overrides: { model: 'm', provider: 'dead' }, env: {} }),
      (error) => error.code === 'QUALITY_PROVIDER_TYPE_UNKNOWN'
    )
  })
})

test('createProvider：body/headers 由参数决定，effort 为空不发字段，HTTP/空回复错误可诊断', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) })
    return fakeResponse({ payload: chatPayload('{"ok":true}', { reasoning: '想法', model: 'served-x', usage: { total_tokens: 3 } }) })
  }
  const provider = createProvider({
    profileId: 'p', profile: { type: 'openai-compatible' }, credentials: { endpoint: 'http://ep', apiKey: 'k-1' },
    model: 'm-1', reasoningEffort: '', fetchImpl
  })
  const out = await provider.complete({ system: 'S', user: 'U', maxTokens: 321 })
  assert.equal(out.content, '{"ok":true}')
  assert.equal(out.model, 'served-x')
  assert.equal(out.reasoningChars, 2)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://ep')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.headers.authorization, 'Bearer k-1')
  assert.equal(calls[0].body.model, 'm-1')
  assert.equal(calls[0].body.max_tokens, 321)
  assert.equal(calls[0].body.stream, false)
  assert.equal('reasoning_effort' in calls[0].body, false, 'effort 为空时不得发送 reasoning_effort')
  assert.deepEqual(calls[0].body.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }])

  await provider.complete({ user: 'U2', reasoningEffort: 'low' })
  assert.equal(calls[1].body.reasoning_effort, 'low')

  const httpFail = createProvider({
    profileId: 'p', credentials: { endpoint: 'http://ep', apiKey: '' }, model: 'm',
    fetchImpl: async () => fakeResponse({ status: 500, bodyText: 'boom' })
  })
  await assert.rejects(() => httpFail.complete({ user: 'u' }), (error) => error.code === 'JUDGE_HTTP' && error.status === 500 && /boom/u.test(error.message))

  const emptyFail = createProvider({
    profileId: 'p', credentials: { endpoint: 'http://ep' }, model: 'm',
    fetchImpl: async () => fakeResponse({ payload: chatPayload('', { reasoning: '{"a":1}' }) })
  })
  await assert.rejects(() => emptyFail.complete({ user: 'u' }), (error) => error.code === 'JUDGE_EMPTY' && error.reasoning === '{"a":1}')
})

// ───────────────────────── askJson 公共层 ─────────────────────────

test('parseJsonFromText：允许代码围栏与前后废话', () => {
  assert.deepEqual(parseJsonFromText('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseJsonFromText('前言 {"a":2} 后话'), { a: 2 })
  assert.equal(parseJsonFromText('没有 JSON'), null)
  assert.equal(parseJsonFromText(''), null)
})

test('askJson：非 JSON 追加格式提醒重试；空 content 先抠 reasoning；缺 provider 报错', async () => {
  const users = []
  const scripted = [
    { content: '抱歉，我只能给一段文字' },
    { content: '{"scores":{"a":7}}', model: 'm' }
  ]
  const provider = {
    async complete({ user }) {
      users.push(user)
      return { ...scripted.shift(), model: 'm', usage: null }
    }
  }
  const out = await askJson({ provider, system: 's', user: '原题', maxTokens: 100, retry: 2 })
  assert.deepEqual(out.parsed, { scores: { a: 7 } })
  assert.equal(users.length, 2)
  assert.ok(users[0] === '原题')
  assert.match(users[1], /【格式提醒】/)

  let reasoningCalls = 0
  const emptyProvider = {
    async complete() {
      reasoningCalls += 1
      throw Object.assign(new Error('空'), { code: 'JUDGE_EMPTY', reasoning: '{"winner":"X"}', model: 'm', usage: null })
    }
  }
  const fallback = await askJson({ provider: emptyProvider, user: 'u' })
  assert.deepEqual(fallback.parsed, { winner: 'X' })
  assert.equal(fallback.meta.fromReasoning, true)
  assert.equal(reasoningCalls, 1)

  await assert.rejects(() => askJson({ provider: null, user: 'u' }), (error) => error.code === 'QUALITY_PROVIDER_MISSING')
  await assert.rejects(
    () => askJson({ provider: { complete: async () => ({ content: '总是不是 JSON', model: 'm' }) }, user: 'u', retry: 0, maxTokens: 10 }),
    (error) => error.code === 'JUDGE_BAD_JSON'
  )
})

// ───────────────────────── ③ 检测项各自独立 ─────────────────────────

test('dimensions：题面/规整/加权聚合/执行全部由检测项配置驱动', async () => {
  const check = dimsCheckOf(miniSuite())
  const { system, user } = dimensions.buildRequest(check, { text: '正文一句话。', title: '题', context: '' })
  assert.equal(system, '系统提示')
  assert.match(user, /\*\*a（甲）\*\*：甲描述/)
  assert.match(user, /\*\*b（乙）\*\*：乙描述/)
  assert.match(user, /- f1：旗一：旗一描述/)
  assert.doesNotMatch(user, /\*\*voice（/u, '不得出现配置里没有的维度')

  const normalized = dimensions.normalizeScoreResult(
    { scores: { a: 99, b: 'x', other: 5 }, overall: 200, flags: ['f1'], revise_notes: ['r1', ''], rationale: '总评' },
    check
  )
  assert.deepEqual(normalized.scores, { a: 10, b: 0 })
  assert.equal(normalized.overall, 100)
  assert.deepEqual(normalized.flags, { f1: true })
  assert.deepEqual(normalized.revise_notes, ['r1'])
  assert.equal('other' in normalized.scores, false)

  assert.deepEqual(dimensions.aggregateScores({ scores: { a: 8, b: 6 }, overall: 80 }, check), { average: 7.5, overall: 80 })
  assert.equal(dimensions.requiresProvider, true)

  const seen = []
  const provider = {
    id: 'p', type: 'x', model: 'm-domain', reasoningEffort: '',
    async complete(request) {
      seen.push(request)
      return { content: JSON.stringify({ scores: { a: 7, b: 9 }, overall: 82, flags: { f1: false }, strongest: 's', weakest: 'w', revise_notes: ['改'], rationale: 'r' }), model: 'm-domain', usage: null }
    }
  }
  const result = await dimensions.run({ check, provider, text: '正文', title: '题' })
  assert.equal(result.kind, 'llm-rubric')
  assert.equal(result.checkId, 'dims')
  assert.deepEqual(result.aggregate, { average: 7.5, overall: 82 })
  assert.deepEqual(result.flags, { f1: false })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].system, '系统提示')
})

test('pairwise：双序提问，两序同胜才算赢，一胜一负记平', async () => {
  const suite = miniSuite()
  const check = {
    id: 'pair', kind: 'llm-pairwise', name: '对比',
    prompt: { system: ['对比系统'], task: '对比任务', reasonLabel: '理由' },
    dimensions: [{ key: 'a', label: '甲', desc: '甲描述' }, { key: 'b', label: '乙', desc: '乙描述' }],
    flags: [{ key: 'f1', label: '旗一', desc: '' }]
  }
  const built = pairwise.buildRequest(check, { xName: 'A稿', yName: 'B稿', xText: '甲文', yText: '乙文', title: '题' })
  assert.equal(built.system, '对比系统')
  assert.match(built.user, /版本 X（A稿）/)
  assert.match(built.user, /版本 Y（B稿）/)
  assert.match(built.user, /\*\*a（甲）\*\*：甲描述/)

  const replies = (list) => {
    const queue = [...list]
    const calls = []
    return {
      calls,
      provider: {
        id: 'p', type: 'x', model: 'm-pair', reasoningEffort: '',
        async complete({ user }) {
          calls.push(user)
          return { content: JSON.stringify(queue.shift()), model: 'm-pair', usage: null }
        }
      }
    }
  }

  // 正序 X 胜（A 胜），逆序 Y 胜（Y=A 也胜）→ A 两序同胜
  const p1 = replies([
    { winner: 'X', dim_winner: { a: 'X', b: 'tie' }, reason: 'r1' },
    { winner: 'Y', dim_winner: { a: 'Y', b: 'X' }, reason: 'r2' }
  ])
  const r1 = await pairwise.run({ check, provider: p1.provider, a: '甲文', b: '乙文', aName: 'A', bName: 'B', title: '题' })
  assert.equal(r1.kind, 'llm-pairwise')
  assert.equal(r1.winner, 'A')
  assert.equal(r1.dimensionWinners.a, 'A')
  assert.equal(r1.dimensionWinners.b, 'tie')
  assert.equal(r1.orders.forward.winner, 'A')
  assert.equal(r1.orders.backward.winner, 'A')
  assert.equal(p1.calls.length, 2)
  assert.ok(p1.calls[0].indexOf('版本 X（A）') < p1.calls[0].indexOf('版本 Y（B）'))
  assert.ok(p1.calls[1].indexOf('版本 X（B）') < p1.calls[1].indexOf('版本 Y（A）'))

  // 正序 A 胜、逆序 X 胜（X=B 胜）→ 一胜一负记平
  const p2 = replies([
    { winner: 'X', dim_winner: { a: 'X', b: 'Y' }, reason: 'r1' },
    { winner: 'X', dim_winner: { a: 'X', b: 'Y' }, reason: 'r2' }
  ])
  const r2 = await pairwise.run({ check, provider: p2.provider, a: '甲文', b: '乙文', aName: 'A', bName: 'B' })
  assert.equal(r2.winner, 'tie')
  assert.equal(r2.orders.forward.winner, 'A')
  assert.equal(r2.orders.backward.winner, 'B')
  assert.equal(r2.dimensionWinners.a, 'tie')

  await assert.rejects(() => pairwise.run({ check, provider: null, a: 'x', b: 'y' }), (error) => error.code === 'QUALITY_PROVIDER_MISSING')
  assert.equal(suite.checks.length, 2)
})

test('ai-pattern：确定性读数、可配置词表/正则/阈值，短稿只出读数不评旗标', () => {
  const check = findCheck(miniSuite(), 'ai-pattern')
  const sample = '她不是不想说而是不敢说。空气仿佛凝固了，她心里一松。'
  const measured = measureAiPattern(sample, check)
  assert.equal(measured.tooShort, false)
  assert.equal(measured.metrics.paragraphs, 1)
  assert.ok(measured.metrics.sentenceCv > 0, '句长 CV 是稳定数')
  assert.equal(measured.patterns.parallel.count, 1)
  assert.ok(measured.metrics.slopTotal >= 1)
  assert.equal(measured.metrics.tellingTotal, 1)
  assert.deepEqual(measured.flags, ['ai-parallel'])
  assert.equal(measured.flagDetails[0].metric, 'parallelPer1000')
  assert.ok(measured.observations.length >= 1)

  // 短稿（不足 minChars）：只出读数，不评旗标
  const short = measureAiPattern('不是不行而是怕。', check)
  assert.equal(short.tooShort, true)
  assert.deepEqual(short.flags, [])
  assert.equal(short.patterns.parallel.count, 1)

  // 词表可被配置覆盖，不依赖内置词表
  const custom = measureAiPattern('某某某某某某某某某某某某某某', {
    id: 'ai',
    params: {
      minChars: 5,
      slopPhrases: ['某某'],
      tellingPhrases: ['某某某某'],
      flagRules: [
        { flag: 'c-slop', metric: 'slopPer1000', op: '>=', value: 1 },
        { flag: 'c-tell', metric: 'tellingPer1000', op: '>', value: 1 }
      ]
    }
  })
  assert.ok(custom.metrics.slopTotal > 0)
  assert.ok(custom.metrics.tellingTotal > 0)
  assert.deepEqual(custom.flags, ['c-slop', 'c-tell'])

  // 规则引用不存在的指标：直接报配置错误，不静默忽略
  assert.throws(
    () => measureAiPattern('足够长的一句测试正文内容。', { id: 'bad', params: { minChars: 1, flagRules: [{ flag: 'f', metric: 'nope', op: '>=', value: 1 }] } }),
    (error) => error.code === 'QUALITY_CHECK_CONFIG'
  )

  const runResult = runAiPattern({ check, text: sample })
  assert.equal(runResult.kind, 'deterministic')
  assert.equal(runResult.ok, true)
  assert.equal(runResult.provider, null)
  // 返回值要带实测读数（不是只有壳）：与 measureAiPattern 同一份读数和旗标
  assert.equal(runResult.checkId, 'ai-pattern')
  assert.equal(runResult.tooShort, false)
  assert.equal(runResult.patterns.parallel.count, 1)
  assert.deepEqual(runResult.flags, ['ai-parallel'])
  assert.equal(runResult.metrics.paragraphs, measured.metrics.paragraphs)
  assert.equal(requiresProviderOf(check), false)
})

test('checks 注册表：按 kind 分派，未知 kind 抛 QUALITY_CHECK_KIND_UNKNOWN', () => {
  assert.equal(moduleFor({ id: 'x', kind: 'llm-rubric' }), dimensions)
  assert.equal(moduleFor({ id: 'x', kind: 'llm-pairwise' }), pairwise)
  assert.equal(moduleFor({ id: 'x', kind: 'deterministic' }).requiresProvider, false)
  assert.throws(() => moduleFor({ id: 'x', kind: 'magic' }), (error) => error.code === 'QUALITY_CHECK_KIND_UNKNOWN')
  assert.equal(requiresProviderOf({ id: 'x', kind: 'llm-rubric' }), true)
  assert.equal(requiresProviderOf({ id: 'x', kind: 'deterministic' }), false)
})

test('suite.runCheck/runChecks：检测项独立执行、结果不互相覆盖、provider 信息各自标注', async () => {
  const suite = miniSuite()
  const [aiCheck, dimsCheck] = suite.checks
  const env = { Q_EP: 'http://ep/v1', Q_KEY: 'k-test' }

  // 确定性项不需要 provider/模型也能单独跑（环境里没有任何模型）
  const onlyAi = await runCheck({ suite, check: aiCheck, input: { text: '她不是不想说而是不敢说。空气仿佛凝固了，她心里一松。' }, env: {} })
  assert.equal(onlyAi.provider, null)
  assert.equal(onlyAi.checkId, 'ai-pattern')
  assert.equal(onlyAi.name, '去 AI 味读数')
  assert.ok(Array.isArray(onlyAi.flags))

  // 预览：只列需要 provider 的检测项；缺模型早失败，不悄悄用某个默认模型
  const preview = previewProviders({ suite, checks: suite.checks, overrides: { model: 'judge-x' }, env })
  assert.deepEqual(Object.keys(preview), ['dims'])
  assert.equal(preview.dims.id, 'compat')
  assert.equal(preview.dims.model, 'judge-x')
  assert.equal(preview.dims.reasoningEffort, '')
  assert.throws(
    () => previewProviders({ suite, checks: suite.checks, overrides: {}, env }),
    (error) => error.code === 'QUALITY_PROVIDER_UNKNOWN' || error.code === 'QUALITY_MODEL_MISSING'
  )

  // 两个检测项一起跑：dimensions 走假 fetch，ai-pattern 不碰网络
  const calls = []
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push({ url, body })
    return fakeResponse({
      payload: chatPayload(JSON.stringify({ scores: { a: 7, b: 9 }, overall: 82, flags: { f1: true }, strongest: 's', weakest: 'w', revise_notes: ['r'], rationale: 'R' }))
    })
  }
  const results = await runChecks({ suite, checks: suite.checks, input: { text: '她不是不想说而是不敢说。空气仿佛凝固了，她心里一松。', title: '题' }, overrides: { model: 'judge-x' }, env, fetchImpl })
  assert.deepEqual(Object.keys(results).sort(), ['ai-pattern', 'dims'])
  assert.equal(results['ai-pattern'].kind, 'deterministic')
  assert.equal(results['ai-pattern'].provider, null)
  assert.equal(results.dims.kind, 'llm-rubric')
  assert.deepEqual(results.dims.aggregate, { average: 7.5, overall: 82 })
  assert.deepEqual(results.dims.provider, { id: 'compat', type: 'openai-compatible', model: 'judge-x', reasoningEffort: '' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://ep/v1')
  assert.equal(calls[0].body.model, 'judge-x')
  assert.equal('reasoning_effort' in calls[0].body, false)

  // 跑分项必须显式给模型
  await assert.rejects(
    () => runCheck({ suite, check: dimsCheck, input: { text: '正文' }, overrides: {}, env, fetchImpl }),
    (error) => error.code === 'QUALITY_MODEL_MISSING'
  )
})

// ───────────────────────── ④ 回归门（纯函数） ─────────────────────────

test('evaluateGate：规则来自入参（默认 < 基线 < 覆盖），跌分/新增禁旗/低于底线都违规', () => {
  const baseline = {
    rules: { minAverage: 7.5, minOverall: 75, maxAverageDrop: 0.5, maxOverallDrop: 5, forbidNewFlags: ['slop', 'purple', 'overwrought'] },
    cases: {
      a: { average: 8.6, overall: 86, flags: ['confusion'] },
      b: { average: 8.2, overall: 82, flags: [] }
    }
  }
  const passCandidate = {
    tag: 'pass',
    cases: {
      a: { average: 8.5, overall: 84, flags: ['confusion'] },
      b: { average: 8.2, overall: 82, flags: [] }
    }
  }
  const pass = evaluateGate({ baseline, candidate: passCandidate, defaultRules: { minAverage: 99 } })
  assert.equal(pass.ok, true)
  assert.equal(pass.violations.length, 0)
  assert.equal(pass.cases.length, 2)
  assert.equal(pass.rules.minAverage, 7.5, '基线 rules 覆盖默认规则')
  assert.equal(pass.cases.every((row) => row.status === 'ok'), true)

  const override = evaluateGate({ baseline, candidate: passCandidate, rules: { minAverage: 9 }, defaultRules: { minAverage: 1 } })
  assert.equal(override.rules.minAverage, 9, '显式规则覆盖基线')
  assert.equal(override.ok, false)
  assert.ok(override.violations.some((line) => line.includes('低于底线 9')))

  const failCandidate = {
    tag: 'fail',
    cases: {
      a: { average: 8.0, overall: 80, flags: ['slop'] },
      b: { average: 7.0, overall: 70, flags: [] }
    }
  }
  const fail = evaluateGate({ baseline, candidate: failCandidate, defaultRules: baseline.rules })
  assert.equal(fail.ok, false)
  assert.ok(fail.violations.length >= 5)
  const rowA = fail.cases.find((row) => row.id === 'a')
  assert.equal(rowA.status, 'violation')
  assert.equal(rowA.averageDrop, 0.6)
  assert.equal(rowA.overallDrop, 6)
  assert.deepEqual(rowA.introducedFlags, ['slop'])
  assert.ok(fail.violations.some((line) => line.includes('新增负向旗标：slop')))
  assert.ok(fail.violations.some((line) => line.includes('低于底线 75')))
})

test('evaluateGate：布尔对象旗标、未登记基线案例只查底线、空候选必违规', () => {
  const baseline = { rules: { minAverage: 7.5, minOverall: 75, maxAverageDrop: 0.5, maxOverallDrop: 5, forbidNewFlags: ['slop'] }, cases: { a: { average: 8.6, overall: 86, flags: ['confusion'] } } }
  const boolFlags = evaluateGate({
    baseline,
    candidate: { cases: { a: { average: 8.6, overall: 86, flags: { confusion: true, slop: false } } } },
    defaultRules: baseline.rules
  })
  assert.equal(boolFlags.ok, true)

  const unregistered = evaluateGate({
    baseline,
    candidate: { cases: { z: { average: 9, overall: 90, flags: [] } } },
    defaultRules: baseline.rules
  })
  assert.equal(unregistered.ok, true)
  assert.equal(unregistered.cases[0].baseline, null)

  const empty = evaluateGate({ baseline, candidate: { cases: {} }, defaultRules: baseline.rules })
  assert.equal(empty.ok, false)
  assert.ok(empty.violations.some((line) => line.includes('没有任何案例')))
})

test('evaluateGate.checkRules：enforce=false 只出建议不拦截，enforce=true 拦截；minMetrics 同理', () => {
  const baseline = { rules: { minAverage: 7.5, minOverall: 75, maxAverageDrop: 5, maxOverallDrop: 20, forbidNewFlags: [] }, cases: { a: { average: 8.2, overall: 82, flags: [] } } }
  const candidate = {
    cases: {
      a: {
        average: 8.2, overall: 82, flags: [],
        checks: { 'ai-pattern': { kind: 'deterministic', flags: ['ai-parallel'], metrics: { sentenceCv: 0.1 } } }
      }
    }
  }
  const defaultRules = baseline.rules
  const ruleBase = { forbidNewFlags: ['ai-parallel'], minMetrics: { sentenceCv: 0.2 } }

  const advisory = evaluateGate({
    baseline, candidate, defaultRules,
    defaultCheckRules: { 'ai-pattern': { ...ruleBase, enforce: false } }
  })
  assert.equal(advisory.ok, true, 'enforce=false 时不能拦截')
  assert.equal(advisory.advisories.length, 2)
  assert.equal(advisory.cases[0].status, 'advisory')
  assert.ok(advisory.violations.length === 0)

  const enforced = evaluateGate({
    baseline, candidate, defaultRules,
    defaultCheckRules: { 'ai-pattern': { ...ruleBase, enforce: false } },
    checkRules: { 'ai-pattern': { ...ruleBase, enforce: true } }
  })
  assert.equal(enforced.ok, false)
  assert.ok(enforced.violations.some((line) => line.includes('检测项 ai-pattern 命中禁用旗标：ai-parallel')))
  assert.ok(enforced.violations.some((line) => line.includes('指标 sentenceCv=0.1 低于 0.2')))

  // 绝对禁用（forbidFlags）不看基线是否也有
  const absoluteBase = { ...baseline, cases: { a: { average: 8.2, overall: 82, flags: [], checks: { 'ai-pattern': { flags: ['ai-parallel'] } } } } }
  const absolute = evaluateGate({
    baseline: absoluteBase, candidate, defaultRules,
    defaultCheckRules: { 'ai-pattern': { enforce: true, forbidFlags: ['ai-parallel'] } }
  })
  assert.equal(absolute.ok, false)
  assert.ok(absolute.violations.some((line) => line.includes('命中禁用旗标：ai-parallel')))

  // enforce=true 但候选缺该检测项结果 → 违规；enforce=false 缺结果 → 静默跳过
  const missingEnforced = evaluateGate({
    baseline, candidate: { cases: { a: { average: 8.2, overall: 82, flags: [] } } }, defaultRules,
    checkRules: { 'ai-pattern': { enforce: true } }
  })
  assert.ok(missingEnforced.violations.some((line) => line.includes('缺检测项结果 ai-pattern')))
  const missingAdvisory = evaluateGate({
    baseline, candidate: { cases: { a: { average: 8.2, overall: 82, flags: [] } } }, defaultRules,
    defaultCheckRules: { 'ai-pattern': { enforce: false } }
  })
  assert.equal(missingAdvisory.ok, true)
  assert.equal(missingAdvisory.advisories.length, 0)
})

test('evaluateGate：只跑确定性检测项（无分维均分）时不误报缺均分', () => {
  const baseline = { rules: { minAverage: 7.5, minOverall: 75, maxAverageDrop: 0.5, maxOverallDrop: 5, forbidNewFlags: [] }, cases: { a: { average: 8.6, overall: 86, flags: [] } } }
  const candidate = { cases: { a: { title: '只跑确定性读数', checks: { 'ai-pattern': { kind: 'deterministic', flags: [], metrics: { sentenceCv: 0.5 } } } } } }
  const result = evaluateGate({
    baseline, candidate,
    defaultRules: baseline.rules,
    defaultCheckRules: { 'ai-pattern': { enforce: false, forbidNewFlags: ['ai-parallel'] } }
  })
  assert.equal(result.ok, true)
  assert.equal(result.cases[0].average, null)
  assert.equal(result.cases[0].status, 'ok')
  assert.equal(result.violations.length, 0)
})

// ───────────────────────── CLI 烟测（只读输出，不落盘） ─────────────────────────

test('CLI 烟测：run.mjs list-checks 打印套件检测项；gate.mjs 按配置规则给出通过与未通过退出码', () => {
  const list = spawnSync(process.execPath, ['tools/quality-lab/run.mjs', 'list-checks'], { cwd: REPO, encoding: 'utf-8' })
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /ai-pattern\tdeterministic\tsingle\tenabled\tno-provider/u)
  assert.match(list.stdout, /dimensions\tllm-rubric\tsingle\tenabled\tprovider/u)
  assert.match(list.stdout, /pairwise\tllm-pairwise\tpairwise\tenabled\tprovider/u)

  withTempDir((dir) => {
    const baseline = join(dir, 'baseline.json')
    writeFileSync(baseline, JSON.stringify({ rules: { minAverage: 7.5, minOverall: 75, maxAverageDrop: 0.5, maxOverallDrop: 5, forbidNewFlags: [] }, cases: {} }), 'utf-8')
    const passCand = join(dir, 'pass.json')
    writeFileSync(passCand, JSON.stringify({ tag: 'pass', cases: { x: { average: 9, overall: 90, flags: [], checks: { 'ai-pattern': { kind: 'deterministic', flags: ['ai-parallel'] } } } } }), 'utf-8')
    const pass = spawnSync(process.execPath, ['tools/quality-lab/gate.mjs', '--candidate', passCand, '--baseline', baseline], { cwd: REPO, encoding: 'utf-8' })
    assert.equal(pass.status, 0, pass.stdout + pass.stderr)
    assert.match(pass.stdout, /通过（1 案例/u)
    assert.match(pass.stdout, /1 条建议（未拦截）/u, '套件默认 gate.checkRules 对 ai-pattern 是 enforce:false')

    const failCand = join(dir, 'fail.json')
    writeFileSync(failCand, JSON.stringify({ tag: 'fail', cases: { x: { average: 5, overall: 50, flags: ['slop'] } } }), 'utf-8')
    const fail = spawnSync(process.execPath, ['tools/quality-lab/gate.mjs', '--candidate', failCand, '--baseline', baseline], { cwd: REPO, encoding: 'utf-8' })
    assert.equal(fail.status, 1, fail.stdout + fail.stderr)
    assert.match(fail.stdout, /未通过/u)
  })
})
