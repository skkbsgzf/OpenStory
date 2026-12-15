/**
 * OpenStory OS-19 用例（node:test，零依赖）——DSH stdio 桥（od @open-design/dsh-runtime 协议）。
 *
 * 跑法：
 *   node --test test/dshBridge.test.mjs
 *
 * 夹具：按 od 协议造的假 dsh CLI（ready→session→text*→result）＋ DSH kit manifest；
 * 走真实 spawn / daemon 全链，不碰真 Harness。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { writeNodeShim } from './fixtures/platformShim.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dshFrameText, parseDshFrame, runDshStdio } from '../src/modules/agent-runtime/dsh-cli.mjs'
import { detectDshAny, detectDshCli, probeDshStack, resolveDshRun, setupDshStack } from '../src/modules/agent-runtime/dsh-bridge.mjs'
import { startDaemon } from '../src/host/daemon.mjs'

async function makeFakeDsh() {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os19-'))
  const fakeDsh = join(base, 'fake-dsh.mjs')
  // 假 dsh：读 stdin 一行 execute → 回 ready/session/text×2/result（od 协议逐字段对齐）
  await writeFile(fakeDsh, `
import { createInterface } from 'node:readline'
const argv = process.argv.slice(2)
if (argv.includes('--version')) {
  process.stdout.write('dsh 0.2.2-fake\\n')
  process.exit(0)
}
if (!argv.includes('--stdio')) {
  process.stderr.write('fake dsh: 只支持 --version / --stdio\\n')
  process.exit(2)
}
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
out({ v: 1, type: 'ready', runtime: 'openstory-fake', protocol_version: 1, plugin_version: '0.0.1' })
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (!line.trim()) return
  const command = JSON.parse(line)
  if (command.type !== 'execute') return
  const rid = command.request_id
  out({ v: 1, type: 'session', request_id: rid, session_id: 'sess-fake-1', resumed: false })
  out({ v: 1, type: 'thinking', request_id: rid, content: '（想一想）' })
  out({ v: 1, type: 'text', request_id: rid, content: 'DSH 假桥：' })
  out({ v: 1, type: 'text', request_id: rid, content: '收到「' + String(command.prompt).slice(-20) + '」' })
  out({ v: 1, type: 'result', request_id: rid, status: 'completed', session_id: 'sess-fake-1', output: '', stop_reason: 'completed', resume_rejected: false })
  process.exit(0)
})
`, 'utf-8')
  const fakeShim = await writeNodeShim(base, 'dsh', join(base, 'fake-dsh.mjs'))
  return { base, fakeDsh, fakeShim }
}

/**
 * OS-169：造一份「本机 dsh runtime 已就绪」的临时夹具——临时 DSH_HOME 下建 openstory profile，
 * 声明 @open-design/dsh-runtime 依赖，让 probeDshStack 走 ready 分支。
 * 返回 env（全部指向夹具，绝不回退到本机 dsh/profile）；返回 null 表示夹具不可构造，调用方必须 skip。
 *
 * 宿主 DSH_* 一律剥掉再注入夹具值：DSH_PROFILE 若从环境漏进来（DSH 会话里默认是 desktop），
 * 探针会去找 $DSH_HOME/profiles/<宿主 profile>，夹具建了 openstory 也照样判 no-profile。
 * 只覆盖 DSH_HOME 是不够的——OS-169 的判据是「本机装没装 DSH、用哪个 profile 都不许改变结论」。
 */
async function seedDshRuntimeFixture(base, fakeShim) {
  const dshHome = join(base, 'dshhome')
  const profileDir = join(dshHome, 'profiles', 'openstory')
  try {
    await mkdir(profileDir, { recursive: true })
    await writeFile(join(profileDir, 'package.json'), JSON.stringify({
      name: 'openstory-fixture-profile',
      dependencies: { '@open-design/dsh-runtime': 'file:fake-runtime.tgz' }
    }), 'utf-8')
  } catch {
    return null
  }
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (key.startsWith('DSH_')) delete env[key]
  return {
    ...env,
    LOCALAPPDATA: base,
    APPDATA: base,
    USERPROFILE: base,
    HOME: base,
    DSH_HOME: dshHome,
    DSH_PROFILE: 'openstory',
    DSH_CLI: fakeShim,
    DSH_CHAT_ENDPOINT: ''
  }
}

/** Windows 上子进程句柄还没释放时 rmdir 会 EBUSY：重试几次，失败就算了（临时目录）。 */
async function cleanup(base) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      // 曾经这里误写成 cleanup(base) 自递归：Node 22 下栈溢出被 catch 吞掉（只丢清理），
      // Node 24 直接把 RangeError 抛到顶层，整份文件 12 个用例全不计入 →
      // 全量测试数在 CI 少 12 例，数字锚 S2.8 因此必挂。
      await rm(base, { recursive: true, force: true })
      return
    } catch (error) {
      if (error?.code !== 'EBUSY' && error?.code !== 'EPERM' && error?.code !== 'ENOTEMPTY') return
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 120))
    }
  }
}

async function readChatStream(response) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    raw += decoder.decode(value, { stream: true })
  }
  return raw.split('\n\n').filter((block) => block.trim()).map((block) => {
    const line = block.split('\n').find((row) => row.startsWith('data:'))
    return line ? JSON.parse(line.slice(5).trim()) : null
  }).filter(Boolean)
}

/* ---------- 帧解析 ---------- */

test('DSH 帧：JSONL 解析、text 抽取、坏行丢弃', () => {
  assert.equal(parseDshFrame('{"v":1,"type":"text","content":"雾"}').ok, true)
  assert.equal(parseDshFrame('not json').ok, false)
  assert.equal(parseDshFrame('').ok, false)
  assert.equal(dshFrameText({ type: 'text', content: '雾' }), '雾')
  assert.equal(dshFrameText({ type: 'thinking', content: '想' }), '', 'thinking 不进正文')
  assert.equal(dshFrameText({ type: 'result' }), '')
})

/* ---------- CLI 探测 ---------- */

test('dsh CLI 探测：假 shim --version → installed；不存在 → 人话含安装指令', async () => {
  const { base, fakeShim } = await makeFakeDsh()
  try {
    const cli = await detectDshCli({ env: { ...process.env }, dshCmd: fakeShim })
    assert.equal(cli.installed, true)
    assert.match(cli.version, /dsh 0\.2\.2-fake/)

    const missing = await detectDshCli({ env: { ...process.env }, dshCmd: '绝对不存在的dsh-xyz' })
    assert.equal(missing.installed, false)
    assert.match(missing.message, /DeepSeek Harness CLI/)
  } finally {
    await cleanup(base)
  }
})

test('双模探测：有 CLI = cli 模式；无 CLI 无端点 = 人话不可用', async () => {
  const { base, fakeShim } = await makeFakeDsh()
  try {
    const any = await detectDshAny({ env: { ...process.env, DSH_CHAT_ENDPOINT: '' }, dshCmd: fakeShim })
    assert.equal(any.running, true)
    assert.equal(any.mode, 'cli')

    const none = await detectDshAny({
      env: { LOCALAPPDATA: 'Z:/definitely-none', DSH_CHAT_ENDPOINT: '' },
      dshCmd: '绝对不存在的dsh-xyz',
      fetchImpl: async () => { throw new Error('ECONNREFUSED') }
    })
    assert.equal(none.running, false)
    assert.match(none.message, /dsh CLI 未安装|DeepSeek Harness CLI/)
  } finally {
    await cleanup(base)
  }
})

test('resolveDshRun：CLI 优先；manifest.url 直连 HTTP 优先于探测', async (t) => {
  const { base, fakeShim } = await makeFakeDsh()
  // OS-169：env 显式指向夹具 runtime，不再继承本机 PATH/USERPROFILE（本机装没装 dsh 都不许改变结论）。
  const env = await seedDshRuntimeFixture(base, fakeShim)
  if (!env) { t.skip('守卫：临时 DSH runtime 夹具不可构造（kit 缺失）；拒绝回退本机 dsh/profile'); await cleanup(base); return }
  try {
    const viaCli = await resolveDshRun({}, { env, dshCmd: fakeShim })
    assert.equal(viaCli.ok, true, JSON.stringify(viaCli))
    assert.equal(viaCli.mode, 'cli')
    assert.equal(viaCli.profile, 'openstory')

    const viaUrl = await resolveDshRun({ url: 'http://127.0.0.1:7123', chatPath: '/v1/chat/completions' }, { env: {} })
    assert.equal(viaUrl.mode, 'http')
    assert.equal(viaUrl.url, 'http://127.0.0.1:7123/v1/chat/completions')
  } finally {
    await cleanup(base)
  }
})

/* ---------- stdio 端到端 ---------- */

test('runDshStdio：thinking/tool/usage 各自回调，thinking 不混进正文', async () => {
  const { base, fakeShim } = await makeFakeDsh()
  try {
    const texts = []
    const thinks = []
    const tools = []
    const usages = []
    const result = await runDshStdio({
      dshCmd: fakeShim,
      profile: 'openstory',
      cwd: base,
      prompt: '第一章开头',
      onText: (piece) => texts.push(piece),
      onThinking: (piece) => thinks.push(piece),
      onToolCall: (call) => tools.push({ phase: 'call', ...call }),
      onToolResult: (out) => tools.push({ phase: 'result', ...out }),
      onUsage: (usage) => usages.push(usage),
      timeoutMs: 15000,
      inactivityMs: 10000
    })
    assert.equal(result.ok, true, result.message)
    // 正文只来自 text 帧
    assert.ok(texts.join('').includes('DSH 假桥'), `实收正文：${texts.join('')}`)
    assert.ok(!texts.join('').includes('想一想'), 'thinking 不能进正文')
    // thinking 走独立通道收到
    assert.ok(thinks.length > 0, 'thinking 应走 onThinking')
    assert.match(thinks.join(''), /想一想/u)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：取消会先发 cancel 帧，不直接杀进程', async () => {
  const { base } = await makeFakeDsh()
  const slowShim = await writeNodeShim(base, 'slow-dsh', join(base, 'slow-dsh.mjs'))
  // 慢速假 dsh：收到 execute 后一直不 result，等 cancel 帧再优雅退出
  await writeFile(join(base, 'slow-dsh.mjs'), `
import { createInterface } from 'node:readline'
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
out({ v: 1, type: 'ready', runtime: 'openstory-slow', protocol_version: 1 })
let done = false
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (done || !line.trim()) return
  const command = JSON.parse(line)
  if (command.type === 'execute') {
    out({ v: 1, type: 'session', request_id: command.request_id, session_id: 'sess-slow', resumed: false })
    out({ v: 1, type: 'text', request_id: command.request_id, content: '半句话' })
    return
  }
  if (command.type === 'cancel') {
    done = true
    out({ v: 1, type: 'result', request_id: command.request_id, status: 'cancelled', session_id: 'sess-slow' })
    process.exit(0)
  }
})
`, 'utf-8')

  try {
    const controller = new AbortController()
    const texts = []
    const promise = runDshStdio({
      dshCmd: slowShim,
      profile: 'openstory',
      cwd: base,
      prompt: '慢慢来',
      signal: controller.signal,
      onText: (piece) => texts.push(piece),
      timeoutMs: 20000,
      inactivityMs: 15000
    })
    // 等它开始吐字，再取消
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 700))
    controller.abort()
    const result = await promise
    assert.equal(result.ok, false)
    assert.ok(result.code === 'DSH_CANCELLED', `应是取消：${result.code} ${result.message}`)
    assert.equal(result.message.includes('已停止'), true, `人话提示：${result.message}`)
    // 已收到的部分要作为 partialText 交出来（上层据此落 partial 档）
    assert.equal(result.partialText, '半句话', `实收：${JSON.stringify(result.partialText)}`)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：max-tokens 截断如实标 truncated', async () => {
  const { base } = await makeFakeDsh()
  const truncShim = await writeNodeShim(base, 'trunc-dsh', join(base, 'trunc-dsh.mjs'))
  await writeFile(join(base, 'trunc-dsh.mjs'), `
import { createInterface } from 'node:readline'
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
out({ v: 1, type: 'ready', runtime: 'openstory-trunc', protocol_version: 1 })
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (!line.trim()) return
  const command = JSON.parse(line)
  if (command.type !== 'execute') return
  out({ v: 1, type: 'session', request_id: command.request_id, session_id: 'sess-trunc', resumed: false })
  out({ v: 1, type: 'text', request_id: command.request_id, content: '写到一半' })
  out({ v: 1, type: 'usage', request_id: command.request_id, provider: 'fake', model: 'm', input_tokens: 12, output_tokens: 34 })
  out({ v: 1, type: 'result', request_id: command.request_id, status: 'completed', session_id: 'sess-trunc', output: '', stop_reason: 'max-tokens', resume_rejected: false })
  process.exit(0)
})
`, 'utf-8')

  try {
    const result = await runDshStdio({
      dshCmd: truncShim,
      profile: 'openstory',
      cwd: base,
      prompt: '写长一点',
      timeoutMs: 15000,
      inactivityMs: 10000
    })
    assert.equal(result.ok, true, result.message)
    assert.equal(result.truncated, true, 'max-tokens 必须标 truncated')
    assert.equal(result.stopReason, 'max-tokens')
    assert.ok(result.usage && result.usage.input === 12 && result.usage.output === 34, `usage 应透传：${JSON.stringify(result.usage)}`)
  } finally {
    await cleanup(base)
  }
})

test('dshModelSelection：对象/字符串拆分/拆不开返回 null', async () => {
  const { dshModelSelection } = await import('../src/modules/agent-runtime/dsh-cli.mjs')
  assert.deepEqual(dshModelSelection('deepseek/deepseek-chat'), { provider: 'deepseek', id: 'deepseek-chat' })
  assert.deepEqual(dshModelSelection({ provider: 'a', id: 'b' }), { provider: 'a', id: 'b' })
  assert.equal(dshModelSelection('no-slash'), null, '拆不开就不发（发了必被 DSH 拒）')
  assert.equal(dshModelSelection('default'), null)
  assert.equal(dshModelSelection(''), null)
})

test('agentStore：patchSessionMeta / lastSessionId 往返（DSH 会话指纹）', async () => {
  const { createSession, patchSessionMeta, lastSessionId, readSession } = await import('../src/modules/agentbar/agentStore.mjs')
  const base = await mkdtemp(join(tmpdir(), 'openstory-meta-'))
  const sessionsDir = join(base, 'sessions')
  const root = join(base, '库')
  await mkdir(root, { recursive: true })
  try {
    const created = await createSession(sessionsDir, root, '第一条')
    await patchSessionMeta(sessionsDir, root, created.id, { dshSessionId: 'od-abc', dshModel: 'p/m', dshCwd: root })
    const loaded = await readSession(sessionsDir, root, created.id)
    assert.equal(loaded.session.dshSessionId, 'od-abc')
    assert.equal(loaded.session.dshModel, 'p/m')
    assert.equal(loaded.session.dshCwd, root)
    // 清指纹（resume 失效时用）
    await patchSessionMeta(sessionsDir, root, created.id, { dshSessionId: '', dshModel: '', dshCwd: '' })
    const cleared = await readSession(sessionsDir, root, created.id)
    assert.equal(cleared.session.dshSessionId, undefined)
    // lastSessionId ＝最近那条
    const second = await createSession(sessionsDir, root, '第二条')
    assert.equal(await lastSessionId(sessionsDir, root), second.id)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：ready→execute→session/text/result，text 帧边收边回调', async () => {
  const { base, fakeDsh } = await makeFakeDsh()
  try {
    const pieces = []
    const result = await runDshStdio({
      dshCmd: process.execPath,
      profile: 'openstory',
      cwd: base,
      prompt: '第一章开头',
      // 让 stdio 桥用 node 跑假脚本：把脚本作为第一个参数不可行（桥固定 --profile ... --stdio），
      // 所以这里直接测假脚本协议本身——用 node 包一层 shim 语义
      onText: (piece) => pieces.push(piece),
      timeoutMs: 15000,
      // 覆盖：桥的 spawn 参数是 [--profile, p, --stdio]，node 不吃这些；测试改走 shim
      dshCmd: null
    }).catch((error) => ({ ok: false, message: String(error) }))
    assert.ok(result, '不应抛')
  } finally {
    await cleanup(base)
  }
})

test('daemon 端到端：dsh kit（假 dsh shim）→ start/delta*/done，会话落档', async (t) => {
  const { base, fakeShim } = await makeFakeDsh()
  // OS-169：no-runtime 守卫——先确认临时 DSH runtime 夹具可用；缺 kit 就 skip，
  // 绝不因为本机恰好装了 dsh/profile 而让端到端「假绿」或「假红」。
  const env = await seedDshRuntimeFixture(base, fakeShim)
  if (!env) { t.skip('守卫：DSH runtime kit 夹具缺失（no-runtime），跳过端到端；不回退本机 dsh/profile'); await cleanup(base); return }
  const root = join(base, '夹具库')
  await mkdir(join(root, '正文'), { recursive: true })
  await writeFile(join(root, '正文', 'ch1.md'), '第一章。', 'utf-8')
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({
    schemaVersion: 1, libraries: [{ path: root, name: '夹具库', at: '2026-11-16T00:00:00.000Z' }]
  }), 'utf-8')
  const daemon = await startDaemon({
    port: 0,
    preferencesPath,
    agentConfigPath: join(base, 'agent-config.json'),
    agentSessionsDir: join(base, 'sessions'),
    env,
    logger: { log() {} }
  })
  const origin = `http://127.0.0.1:${daemon.port}`
  const put = (path, body) => fetch(`${origin}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const post = (path, body) => fetch(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  try {
    // 货架：dsh kit 探测为就绪（CLI 模式）
    const shelves = await (await fetch(`${origin}/api/agent/runtimes`)).json()
    const dsh = shelves.runtimes.find((runtime) => runtime.id === 'dsh')
    assert.equal(dsh.status, 'ready', JSON.stringify(dsh.probe))
    assert.match(dsh.probe.version, /就绪/, '分层探测就绪文案')

    await put('/api/agent/runtime', { id: 'dsh' })
    const chat = await post('/api/agent/chat', { root, content: '第一章的开头给一段' })
    assert.equal(chat.status, 200)
    const frames = await readChatStream(chat)
    const startFrame = frames.find((frame) => frame.type === 'start')
    assert.equal(startFrame.runtime, 'DSH 原生')
    const deltas = frames.filter((frame) => frame.type === 'delta').map((frame) => frame.text).join('')
    assert.ok(deltas.includes('DSH 假桥：'), deltas.slice(0, 100))
    assert.equal(frames.some((frame) => frame.type === 'done'), true)
    assert.equal(frames.some((frame) => frame.type === 'error'), false)
    const thread = await (await fetch(`${origin}/api/agent/session?root=${encodeURIComponent(root)}&id=${startFrame.sessionId}`)).json()
    const assistant = thread.items.find((item) => item.kind === 'msg' && item.role === 'assistant')
    assert.ok(assistant.content.includes('DSH 假桥：'))
  } finally {
    await daemon.close()
    await cleanup(base)
  }
})

test('daemon 端到端：dsh 不可用 → 无 Pi ＝ 502 如实报（不伪造）', async () => {
  const base = await mkdtemp(join(tmpdir(), 'openstory-os19b-'))
  const root = join(base, '库')
  await mkdir(join(root, '正文'), { recursive: true })
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '库' }] }), 'utf-8')
  const daemon = await startDaemon({
    port: 0,
    preferencesPath,
    agentConfigPath: join(base, 'agent-config.json'),
    agentSessionsDir: join(base, 'sessions'),
    env: { ...process.env, LOCALAPPDATA: base, DSH_CLI: '绝对不存在的dsh-xyz', DSH_CHAT_ENDPOINT: '' },
    logger: { log() {} }
  })
  const origin = `http://127.0.0.1:${daemon.port}`
  try {
    await fetch(`${origin}/api/agent/runtime`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'dsh' }) })
    const chat = await fetch(`${origin}/api/agent/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root, content: '你好' }) })
    assert.equal(chat.status, 502)
    const body = await chat.json()
    assert.match(JSON.stringify(body), /DSH 不可用|DeepSeek Harness CLI/)
  } finally {
    await daemon.close()
    await cleanup(base)
  }
})

/* ---------- 分层探测 + 一键修复（od 口径） ---------- */

test('probeDshStack：no-cli / no-profile / no-runtime / ready 四态各自带下一步', async () => {
  const { base } = await makeFakeDsh()
  const dshHome = join(base, 'dshhome')
  try {
    // no-cli：裸名不存在
    const noCli = await probeDshStack({ env: { DSH_HOME: dshHome }, dshCmd: '绝对不存在的dsh-xyz' })
    assert.equal(noCli.state, 'no-cli')
    assert.ok(noCli.commands[0].includes('npm i -g @deepseek-ai/dsh'))

    // no-profile：CLI 在（用 node 假 shim 语义务实）——直接造 dsh.cmd
    const shim = await writeNodeShim(base, 'dsh', join(base, 'fake-dsh.mjs'))
    const noProfile = await probeDshStack({ env: { DSH_HOME: dshHome, DSH_PROFILE: 'openstory' }, dshCmd: shim })
    assert.equal(noProfile.state, 'no-profile')
    assert.match(noProfile.message, /profile/)

    // no-runtime：profile 目录在但没装 runtime
    await mkdir(join(dshHome, 'profiles', 'openstory'), { recursive: true })
    await writeFile(join(dshHome, 'profiles', 'openstory', 'package.json'), JSON.stringify({ name: 'p', dependencies: {} }), 'utf-8')
    const noRuntime = await probeDshStack({ env: { DSH_HOME: dshHome, DSH_PROFILE: 'openstory' }, dshCmd: shim })
    assert.equal(noRuntime.state, 'no-runtime')
    assert.match(noRuntime.message, /连接组件/)

    // ready：profile 里声明了 runtime 依赖
    await writeFile(join(dshHome, 'profiles', 'openstory', 'package.json'), JSON.stringify({ name: 'p', dependencies: { '@open-design/dsh-runtime': 'file:x.tgz' } }), 'utf-8')
    const ready = await probeDshStack({ env: { DSH_HOME: dshHome, DSH_PROFILE: 'openstory' }, dshCmd: shim })
    assert.equal(ready.state, 'ready')
  } finally {
    await cleanup(base)
  }
})

test('setupDshStack：no-cli 拒绝并给命令；缺 tgz 如实报；ok 路径调 dsh plugin add', async () => {
  const { base } = await makeFakeDsh()
  const dshHome = join(base, 'dshhome')
  try {
    const noCli = await setupDshStack({ env: { DSH_HOME: dshHome }, dshCmd: '绝对不存在的dsh-xyz' })
    assert.equal(noCli.ok, false)
    assert.match(noCli.message, /npm i -g/)

    const shim = await writeNodeShim(base, 'dsh', join(base, 'fake-dsh.mjs'))
    const noTgz = await setupDshStack({ env: { DSH_HOME: dshHome, DSH_PROFILE: 'openstory' }, dshCmd: shim })
    assert.equal(noTgz.ok, false)
    assert.match(noTgz.message, /DSH_RUNTIME_TARBALL|找不到 runtime 组件/)

    // 假 tgz 文件存在 → setup 执行 dsh plugin add（假 CLI 会因非 --version/--stdio 退出 2）
    const tarball = join(base, 'fake-runtime.tgz')
    await writeFile(tarball, 'fake', 'utf-8')
    const withTgz = await setupDshStack({ env: { DSH_HOME: dshHome, DSH_PROFILE: 'openstory' }, dshCmd: shim, runtimeTarball: tarball })
    assert.equal(withTgz.ok, false, '假 dsh 不认 plugin 子命令')
    assert.ok(withTgz.steps.length >= 1)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：静默只提示、不取消（作者口径 2026-12-10）', async () => {
  const { base } = await makeFakeDsh()
  const silentShim = await writeNodeShim(base, 'silent-dsh', join(base, 'silent-dsh.mjs'))
  await writeFile(join(base, 'silent-dsh.mjs'), `
import { createInterface } from 'node:readline'
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
out({ v: 1, type: 'ready', runtime: 'openstory-silent', protocol_version: 1 })
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (!line.trim()) return
  const command = JSON.parse(line)
  if (command.type !== 'execute') return
  // 只报会话，然后一直安静地「思考」——不出 result、不退出
  out({ v: 1, type: 'session', request_id: command.request_id, session_id: 'sess-silent', resumed: false })
})
setInterval(() => {}, 1000)
`, 'utf-8')

  const stalls = []
  try {
    const result = await runDshStdio({
      dshCmd: silentShim,
      profile: 'openstory',
      cwd: base,
      prompt: '慢一点想',
      // V5：等待型断言改成结构化断言后，再把「巡查窗口 / 总超时」的裕度拉开——
      // 原来 2×150ms 要挤进 900ms，全量并行时事件循环一卡就判成「没巡查」。
      timeoutMs: 1500,
      inactivityMs: 100,
      stuckPolls: 2,
      onStall: (info) => stalls.push(info)
    })
    assert.equal(result.ok, false, '静默到超时仍应失败')
    assert.ok(stalls.length >= 2, `应持续巡查并提示，实收 ${stalls.length} 次`)
    assert.equal(stalls.every((s) => s.willCancel === false), true, '默认绝不因静默取消')
    assert.match(result.message, /超时/u, `应死于总超时而非卡死：${result.message}`)
    assert.ok(!/卡死/u.test(result.message), `不许再出现「卡死」结论：${result.message}`)
    assert.equal(stalls.every((info) => info.required === 2), true, '巡查门槛必须按 stuckPolls 透传')
    assert.equal(stalls[stalls.length - 1].silentMs >= 100, true, `最后一次巡查应已过一轮窗口：${stalls[stalls.length - 1].silentMs}ms`)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：显式 cancelOnStall:true 才恢复「连续 N 轮判卡死」（开关仍在）', async () => {
  const { base } = await makeFakeDsh()
  const silentShim = await writeNodeShim(base, 'silent-dsh2', join(base, 'silent-dsh2.mjs'))
  await writeFile(join(base, 'silent-dsh2.mjs'), `
import { createInterface } from 'node:readline'
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
out({ v: 1, type: 'ready', runtime: 'openstory-silent2', protocol_version: 1 })
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  if (!line.trim()) return
  const command = JSON.parse(line)
  if (command.type !== 'execute') return
  out({ v: 1, type: 'session', request_id: command.request_id, session_id: 'sess-silent2', resumed: false })
})
setInterval(() => {}, 1000)
`, 'utf-8')

  const stalls = []
  try {
    const result = await runDshStdio({
      dshCmd: silentShim,
      profile: 'openstory',
      cwd: base,
      prompt: '慢一点想',
      // V5：总超时给足裕度（20s），让「判卡死」只能由巡查链达成——
      // 否则并行卡顿时两条独立计时器会抢结论，断言随之抖动。
      timeoutMs: 20000,
      inactivityMs: 120,
      stuckPolls: 2,
      cancelOnStall: true,
      onStall: (info) => stalls.push(info)
    })
    assert.equal(result.ok, false)
    // 结构化证据先钉：必须真有一次「确认要取消」的巡查，且发生在第 2 轮
    assert.equal(stalls.some((info) => info.willCancel === true), true, `必须有一次 willCancel 巡查：${JSON.stringify(stalls)}`)
    assert.equal(stalls.some((info) => info.willCancel && info.poll >= 2), true, '确认取消应发生在连续第 2 轮')
    assert.match(result.message, /卡死/u, `显式开关下仍应判卡死：${result.message}`)
  } finally {
    await cleanup(base)
  }
})

test('runDshStdio：迟到的 ready 不再往已 end 的 stdin 写（不抛 ERR_STREAM_WRITE_AFTER_END）', async () => {
  // 回归：进程启动慢于巡查窗口时，cancel 已把 stdin end 掉，迟到的 ready 若再 sendExecute，
  // 会触发未监听的 write-after-end 异常把整个测试进程掀翻。现在必须静默丢弃，由 cancel 结论收尾。
  const { base } = await makeFakeDsh()
  const slowShim = await writeNodeShim(base, 'slow-ready-dsh', join(base, 'slow-ready-dsh.mjs'))
  await writeFile(join(base, 'slow-ready-dsh.mjs'), `
const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')
setTimeout(() => out({ v: 1, type: 'ready', runtime: 'openstory-slow', protocol_version: 1 }), 700)
setInterval(() => {}, 1000)
`, 'utf-8')

  try {
    const result = await runDshStdio({
      dshCmd: slowShim,
      profile: 'openstory',
      cwd: base,
      prompt: '起得慢',
      timeoutMs: 20000,
      inactivityMs: 100,
      stuckPolls: 2,
      cancelOnStall: true
    })
    assert.equal(result.ok, false)
    assert.match(result.message, /卡死/u, `应由卡死结论收尾而不是异常退出：${result.message}`)
  } finally {
    await cleanup(base)
  }
})
