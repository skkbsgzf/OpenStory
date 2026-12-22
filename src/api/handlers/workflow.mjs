/**
 * 创作 workflow 端点（ADR 0004）——宿主侧编排。
 *
 * 为什么不在工作台：S0–S2 要写 brief、S3/S4 要写故事源、S5 要写正文，这三处都是宿主写协议；
 * 工作台按边界规则（R-a/R-b）碰不到。阶段判定仍在内核件 craft.workflow@1（纯函数）。
 */
import { readFile, readdir, mkdir, appendFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_ERROR_CODES } from '../contracts.mjs'
import { sendError, sendJson, text } from '../../host/http.mjs'
import { authorizeRoot } from '../../host/authorize.mjs'
import { submitJob, cancelJob } from '../../host/jobCenter.mjs'
import { resolveCapability } from '../../host/capabilityBindings.mjs'
import { runTextOnce } from '../../host/providerTasks.mjs'
import { logFilePath } from '../../protocol/changelog.mjs'
import { logModuleForDir } from '../../protocol/naming.mjs'
import { runWorkflow, readRecord, writeRecord, recordPath, sha256, mergeWorkflowInput } from '../../host/workflowRunner.mjs'
import { loadSkills, suiteSkillDirs } from '../../services/skills.mjs'
// 注意：不要 import services/systemPrompt.mjs（它经 moduleHooks 反引 handlerTable → api/registry，
// 与 registry 形成循环依赖，registry 顶层展开 workflowHandlers 时会 TDZ）。套件目录直接从 skills.mjs 取。
import { normalizeLiterary, normalizeWorkflowParams, normalizeIdeation } from '../../protocol/workflowSpec.mjs'
import { listWorkflowDefinitions, readWorkflowDefinition, writeWorkflowDefinition } from '../../host/workflowDefinitions.mjs'
import { workflowStorage } from '../../host/workflowStorage.mjs'
import { HOST_TOOLS } from '../../host/hostTools.mjs'

/** 代码仓根：用来拦「工作流数据落进代码目录」（OS-298）。 */
const CODE_ROOT = fileURLToPath(new URL('../../..', import.meta.url))
/** 默认定义 id 的兜底值；真源在内核句柄 craft.workflow.defaultWorkflowId()。 */
const FALLBACK_WORKFLOW_ID = 'craft-default'
/** 正文日志模块名从命名真源取（不另抄一份字面量）。 */
const PROSE_LOG_MODULE = logModuleForDir('正文') || '正文'

/**
 * OS-311：模型请求的瞬时上游故障——单发 120s 超时中止（AbortError / DOMException code 20）、
 * undici/fetch 网络层瞬断（`TypeError: fetch failed` 或 cause 为连接重置/超时类）都是瞬时故障，
 * 不是「模型不会写」。按退避重试；思考吃满额度仍走 PROVIDER_EMPTY_RESULT 的翻倍预算重试。
 */
const NETWORK_CAUSE_CODES = Object.freeze(new Set([
  'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_CLOSED'
]))

export function isTransientModelAbort(error) {
  if (!error) return false
  if (error.name === 'AbortError' || error.code === 20) return true
  if (error.name === 'TypeError' && /fetch failed/iu.test(String(error.message || ''))) return true
  return NETWORK_CAUSE_CODES.has(String(error?.cause?.code || '')) || NETWORK_CAUSE_CODES.has(String(error?.code || ''))
}

/**
 * OS-311：瞬时模型故障的重试等待（毫秒，0＝不重试）。
 * 单发超时中止／网络瞬断 3s×attempt；HTTP 429 限流 30s×attempt；5xx 网关抖动 8s×attempt；
 * 都是短期退避，不是「阈值打回重做」。
 */
export function transientModelRetryMs(error, attempt = 1) {
  const step = Math.max(1, Number(attempt) || 1)
  if (isTransientModelAbort(error)) return 3000 * step
  const status = Number(error?.status) || 0
  if (status === 429) return 30000 * step
  if (status >= 500) return 8000 * step
  return 0
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

/**
 * 正文落盘的宿主薄适配（OS-319b 收 B1/B7）：本地实现已删，唯一通道＝prose.write 能力面。
 * `writeChapterWithBackup` 内含 .history 备份＋recordChange＋pruneHistoryForFile，
 * 这里只保留「缺尾换行补齐」的旧调用语义与错误信封转换，不复制第二份写实现。
 */
export async function writeChapterWithBackup(root, file, content, logOptions = {}) {
  const prose = await resolveCapability(root, 'prose.write', { min: 1 })
  if (!prose || !prose.ok) {
    return { ok: false, code: prose?.code || 'PLUGIN_DEGRADED', message: prose?.message || 'prose.write 不可用' }
  }
  const body = String(content ?? '')
  return prose.capability.writeChapterWithBackup(root, file, body.endsWith('\n') ? body : body + '\n', {
    actor: 'workflow',
    ...logOptions
  })
}

/**
 * FACT-FIRST 读侧留痕（OS-319b 收 B2/B6）：allowProseDirectRead 只是内存闸门，
 * 作者立宪要求决定也要落本地——这里把放行记录同步追加到 `.openstory/log/正文/`。
 * 内存队列上限 200 的语义由 factGuard 自己保留；磁盘账 append-only，不设上限。
 */
async function auditProseDirectRead(root, caller, reason) {
  try {
    const prose = await resolveCapability(root, 'prose.write', { min: 1 })
    if (!prose || !prose.ok) return
    const decision = prose.capability.allowProseDirectRead({ caller, reason })
    if (!decision.allowed) return
    const record = { at: new Date().toISOString(), kind: 'prose-direct-read', caller, reason, actor: 'workflow' }
    const rel = logFilePath(PROSE_LOG_MODULE)
    const abs = join(root, ...rel.split('/'))
    await mkdir(dirname(abs), { recursive: true })
    await appendFile(abs, `${JSON.stringify(record)}\n`, 'utf8')
  } catch { /* 审计失败不反噬写作 */ }
}

function thresholdsOf(request) {
  const out = {}
  // OS-320b：只有运行时预算是成本保护；字数等创作阈值已退场，传入也忽略。
  for (const key of ['maxAttempts', 'maxRounds', 'tokenBudget', 'deadlineMs']) {
    const value = Number(request[key])
    if (Number.isFinite(value) && value > 0) out[key] = value
  }
  return out
}

/**
 * S3 人物 → 故事源 character 条目（ADR 0004：产物落故事源，不塞编排态）。
 *
 * 口径：
 *   · 自我欺骗（selfLie）与对手逻辑（hisLogic）都进 memoryPoints，正文写作时可直接取用；
 *   · castRole.tier 只填词表允许的档位（protagonist／supporting／minor），
 *     supporting/minor 必须带 goal＋plotFunction，否则校验会警告/拒；
 *   · 只用稳定 id 覆盖同一个人物，作者既有条目一条不动。
 */
export function characterEntriesFromStage(domain, bookId, outputs) {
  const rows = []
  const cast = Array.isArray(outputs.cast) ? outputs.cast : []
  cast.forEach((item, index) => {
    const name = String(item?.name || '').trim()
    if (!name) return
    const selfLie = String(item?.selfLie || '').trim()
    rows.push({
      name,
      tier: index === 0 ? 'protagonist' : 'minor',
      goal: selfLie ? '让这个自我欺骗成立' : '按拍表推动关系',
      plotFunction: index === 0 ? '承担主角视角' : '在关键一拍逼出代价',
      memoryPoints: selfLie ? ['自我欺骗：' + selfLie] : []
    })
  })
  const foe = outputs.antagonist && typeof outputs.antagonist === 'object' ? outputs.antagonist : null
  const foeName = String(foe?.name || '').trim()
  if (foeName) {
    const hisLogic = String(foe.hisLogic || '').trim()
    rows.push({
      name: foeName,
      tier: 'supporting',
      goal: hisLogic || '守住自己认为对的东西',
      plotFunction: '站在主角对面且真心觉得自己没错',
      memoryPoints: hisLogic ? ['他的逻辑：' + hisLogic] : []
    })
  }
  const built = []
  for (const row of rows) {
    const entry = {
      schema: domain.factSchema(),
      id: domain.stableEntryId({ layer: 'character', domain: '创作流水线', slot: '', name: row.name }),
      layer: 'character',
      name: row.name,
      domain: '创作流水线',
      castRole: { tier: row.tier, goal: row.goal, plotFunction: row.plotFunction },
      memoryPoints: row.memoryPoints,
      status: 'draft',
      provenance: { mode: 'author', book: bookId, book_id: bookId, chapters: [], scenes: [], extractor: 'craft-workflow' },
      fingerprint: { vec: null, metrics: {} }
    }
    const checked = domain.validateFactEntry(entry)
    if (checked.ok) built.push(entry)
  }
  return built
}

/** 把 S3 校验通过的人物条目并进故事源（按稳定 id 覆盖，别的条目一条不动）。 */
async function writeCharacters(root, bookId, outputs) {
  const domainResolved = await resolveCapability(root, 'fact.domain', { min: 1 })
  const writeResolved = await resolveCapability(root, 'fact.write', { min: 1 })
  const storeResolved = await resolveCapability(root, 'fact.store', { min: 3 })
  if (!domainResolved.ok || !writeResolved.ok || !storeResolved.ok) return null
  const built = characterEntriesFromStage(domainResolved.capability, bookId, outputs)
  if (!built.length) return null
  const store = storeResolved.capability.createFactFileStore({ root })
  const listed = await store.list({})
  const byId = new Map(((listed && listed.entries) || []).map((entry) => [entry.id, entry]))
  for (const entry of built) byId.set(entry.id, entry)
  const written = await writeResolved.capability.writeFactEntries({
    root,
    // 写协议要的是 fact.store 能力对象（带 writeFactFile）；store 实例只用来 list()。
    factStore: storeResolved.capability,
    bookId,
    entries: [...byId.values()],
    title: bookId,
    operationId: 'workflow-' + bookId + '-S3',
    actor: 'workflow:' + bookId + '-S3'
  })
  if (!written || !written.ok) return null
  return { ref: '故事源/' + bookId + '.json', hash: sha256(JSON.stringify(built)) }
}

/** 透明交付包（形态甲＝正文/.<base>.透明交付.md）不当章文件：点前缀＋透明交付字样都排除。 */
const isTransparencyFile = (name) => String(name).startsWith('.') || String(name).includes('.透明交付.')

/** 正文目录里下一个空闲章号：001-<名字>.md 起，接在最大值之后（同库多次跑不互相覆盖）。 */
export async function nextChapterFile(root, title) {
  let top = 0
  try {
    for (const name of await readdir(join(root, '正文'))) {
      if (isTransparencyFile(name)) continue
      const hit = String(name).match(/^(\d{3,})-/u)
      if (hit) top = Math.max(top, Number(hit[1]))
    }
  } catch { /* 还没有正文目录：从 1 开始 */ }
  const no = String(top + 1).padStart(3, '0')
  return '正文/' + no + '-' + (title.trim().slice(0, 12) || '未命名') + '.md'
}

/**
 * 读回最近一章正文（闸续跑用）。
 *
 * 为什么需要：闸要的是**正文全文**，而编排态按 ADR ⑤ 只留 200 字预览。同一进程里 S5 刚跑完
 * 时全文还在 `rawOutputs` 里，续跑就不在了——那时若不从盘上读，五道闸只能记「闸未跑」。
 * 「可复跑」是闸的立身之本，所以这里给编排器补一条只读通道（写入仍只走既有协议）。
 */
export async function latestChapterBody(root) {
  // B2/B6：读侧先过 factGuard 闸——事实链有就走事实，降级读正文必须过 allowProseDirectRead 并落盘留痕。
  try {
    const prose = await resolveCapability(root, 'prose.write', { min: 1 })
    if (prose && prose.ok) {
      const context = await prose.capability.loadFactContext({ root })
      if (context && (context.source === 'prose-fallback' || context.source === 'empty' || context.degraded)) {
        await auditProseDirectRead(root, 'workflow.latestChapterBody', '续跑闸要正文全文：事实链为空或未覆盖本章')
      }
    }
  } catch { /* 句柄不可用不阻断既有读回语义 */ }
  try {
    const dir = join(root, '正文')
    const files = (await readdir(dir)).filter((name) => name.endsWith('.md') && !isTransparencyFile(name))
    if (!files.length) return ''
    const withNo = files.map((name) => ({ name, no: Number(String(name).match(/^(\d{3,})-/u)?.[1] || 0) }))
    withNo.sort((a, b) => b.no - a.no)
    return await readFile(join(dir, withNo[0].name), 'utf-8')
  } catch { return '' }
}

/**
 * 把条目按稳定 id 并进故事源（同 id 覆盖，作者手写条目一条不动）。
 * S4 的拍表与自定义定义的 `fact.write` 步骤共用这一条写路径——不许各写一套。
 */
async function writeEntries(root, bookId, entries, operationId) {
  if (!Array.isArray(entries) || !entries.length) return null
  const writeResolved = await resolveCapability(root, 'fact.write', { min: 1 })
  const storeResolved = await resolveCapability(root, 'fact.store', { min: 3 })
  if (!writeResolved.ok || !storeResolved.ok) return null
  const store = storeResolved.capability.createFactFileStore({ root })
  const listed = await store.list({})
  const byId = new Map(((listed && listed.entries) || []).map((entry) => [entry.id, entry]))
  for (const entry of entries) byId.set(entry.id, entry)
  const written = await writeResolved.capability.writeFactEntries({
    root,
    // 写协议要的是 fact.store 能力对象（带 writeFactFile）；store 实例只用来 list()。
    factStore: storeResolved.capability,
    bookId,
    entries: [...byId.values()],
    title: bookId,
    operationId,
    actor: 'workflow:' + bookId + '-' + String(operationId).split('-').pop()
  })
  if (!written || !written.ok) return null
  return { ref: '故事源/' + bookId + '.json', hash: sha256(JSON.stringify(entries)) }
}

async function workflowStart(ctx) {
  const { res, request, allowlist, context } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const root = authorized.root
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const idea = text(request.idea).trim()
  if (!idea) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'idea（故事想法）必填')
  // OS-306：文学需求（前置环节递交的那块）——文字或 {brief, pacing, devices[]}；类型不对 400，不静默丢。
  let literary = null
  try {
    literary = normalizeLiterary(request.literary)
  } catch (error) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, error.message)
  }
  // OS-326：作者参数面板（人称＋四个指数）——只认白名单键与区间，坏形状 400，不静默丢。
  let params = null
  if (request.params !== undefined && request.params !== null) {
    try {
      params = normalizeWorkflowParams(request.params)
    } catch (error) {
      return sendError(res, API_ERROR_CODES.INVALID_ENTRY, error.message)
    }
  }

  // OS-329：交互式分岔——作者选定的方向＋亲手补的细节；只认白名单键，坏形状 400，不静默丢。
  let ideation = null
  if (request.ideation !== undefined && request.ideation !== null) {
    try {
      ideation = normalizeIdeation(request.ideation)
    } catch (error) {
      return sendError(res, API_ERROR_CODES.INVALID_ENTRY, error.message)
    }
  }

  const existing = await readRecord(root, bookId)
  if (!existing.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, existing.message)
  const running = existing.record && existing.record.status === 'running' && Number(existing.record.leaseUntil || 0) > Date.now()
  if (running && request.resume !== true) {
    return sendError(res, 'WORKFLOW_RUNNING', '这个作品已有一条 run 在跑；要接着跑请传 resume:true')
  }

  const craftResolved = await resolveCapability(root, 'craft.workflow', { min: 1 })
  if (!craftResolved.ok) return sendError(res, API_ERROR_CODES.PLUGIN_DEGRADED, craftResolved.message, craftResolved.details)
  const craft = craftResolved.capability
  const env = context && context.env ? context.env : process.env

  // OS-298：落盘位置先过闸——配到代码仓里直接拒，不留「默认落在代码根目录」的口子。
  const storage = workflowStorage({ root, codeRoot: CODE_ROOT, env })
  if (!storage.ok) return sendError(res, storage.code || API_ERROR_CODES.INVALID_ENTRY, storage.message)

  // OS-297：跑哪条流水线由定义决定，作者/agent 只需给 workflowId（缺省＝内置默认）。
  const workflowId = text(request.workflowId).trim() || (typeof craft.defaultWorkflowId === 'function' ? craft.defaultWorkflowId() : FALLBACK_WORKFLOW_ID)
  const loadedDef = await readWorkflowDefinition({ root, id: workflowId, craft, codeRoot: CODE_ROOT, env })
  if (!loadedDef.ok) return sendError(res, loadedDef.code || API_ERROR_CODES.INVALID_ENTRY, loadedDef.message)
  const definition = loadedDef.definition

  const input = {
    idea,
    characters: Array.isArray(request.characters) ? request.characters.map((x) => text(x).trim()).filter(Boolean) : [],
    tropes: Array.isArray(request.tropes) ? request.tropes.map((x) => text(x).trim()).filter(Boolean) : [],
    genre: text(request.genre).trim(),
    style: text(request.style).trim(),
    // OS-306：文学需求随编排态一起存（续跑也带得上）；空则不占字段。
    ...(literary ? { literary } : {}),
    // OS-326：作者参数面板随编排态一起存（续跑只给部分字段时编排器按旧值补齐）。
    ...(params ? { params } : {}),
    // OS-329：交互式分岔（作者选定方向与补充细节）随编排态一起存。
    ...(ideation ? { ideation } : {})
  }
  const thresholds = thresholdsOf(request)
  const target = recordPath(root, bookId)
  // OS-308：主编/写手段按定义里的 skills 注入技能全文（本机/套件/内置货架按既有装载链取）。
  const skillDirs = [
    ...(context?.skillsDirs || []),
    ...suiteSkillDirs(context?.suitesDirs || [], context?.suiteStatePath || '', env)
  ]
  const skillsLoaded = loadSkills(skillDirs)
  const skillBodies = {}
  for (const skill of skillsLoaded.skills || []) {
    // OS-310：craft（技法）与 review（审阅清单，如爽文 10 项自检）都可作写手按需摘录；
    // 其它类别不自动进写作上下文。技能路由器另收元数据投影（不含正文）。
    if (skill.category === 'craft' || skill.category === 'review') skillBodies[skill.name] = skill.body
  }
  const skillCatalog = (skillsLoaded.skills || []).map((skill) => ({
    name: skill.name,
    category: skill.category,
    genres: Array.isArray(skill.genres) ? skill.genres : [],
    stage: skill.stage || '',
    routeGenres: Array.isArray(skill.routeGenres) ? skill.routeGenres : [],
    domain: skill.domain || ''
  }))

  const job = submitJob({
    kind: 'workflow:craft',
    label: '创作 workflow：' + bookId,
    root,
    run: async ({ update, signal }) => {
      update('准备阶段与预算')
      const llm = async (prompt, stageId, maxTokens, options = {}) => {
        update('调模型：' + stageId)
        // 带 reasoning 的模型会把额度先花在思考上（只回 reasoning_content、content 为空）：
        // 这种情况是额度问题而不是「模型不会写」，翻倍再要一次；两次都空才算真失败。
        let budget = maxTokens
        const reasoningEffort = text(options.thinkingEffort).trim()
        // OS-322：阶段温度透传给 provider（底层 providerTasks 已支持，默认 0.2）。
        const temperature = Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : undefined
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            const out = await runTextOnce({
              prompt,
              maxTokens: budget,
              ...(reasoningEffort ? { reasoningEffort } : {}),
              ...(Number.isFinite(temperature) ? { temperature } : {})
            }, env)
            const body = out && typeof out.text === 'string' ? out.text : ''
            if (!body.trim()) throw Object.assign(new Error('模型没有返回内容'), { code: 'AGENT_UPSTREAM_ERROR' })
            return body
          } catch (error) {
            // OS-328：思考吃满（空内容）或输出被额度截断（finish_reason=length，半截 JSON/正文）都翻倍额度重试。
            if (attempt < 3 && (error?.code === 'PROVIDER_EMPTY_RESULT' || error?.code === 'PROVIDER_TRUNCATED_RESULT')) {
              budget = Math.min(16000, Math.round(budget * 2))
              update((error.code === 'PROVIDER_TRUNCATED_RESULT' ? '输出被额度截断，加预算重试：' : '思考吃满额度，加预算重试：') + stageId)
              continue
            }
            const retryWait = transientModelRetryMs(error, attempt)
            if (attempt < 3 && retryWait > 0) {
              const reason = isTransientModelAbort(error)
                ? '模型瞬断（单发超时/中止或网络抖动）'
                : '模型上游限流/临时失败（HTTP ' + (error?.status || '?') + '）'
              update(reason + '，' + retryWait + 'ms 后重试：' + stageId)
              await sleep(retryWait)
              continue
            }
            throw error
          }
        }
        throw Object.assign(new Error('模型连续三次只回思考内容'), { code: 'PROVIDER_EMPTY_RESULT' })
      }
      // OS-308 返工：真 agent 会话的模型步（带 tools/tool_calls 的 messages 请求）。
      const agentComplete = async ({ messages, tools, maxTokens, thinkingEffort, stageId, temperature, model }) => {
        update('调模型：' + stageId)
        let budget = Math.max(1024, Number(maxTokens) || 4000)
        const reasoningEffort = text(thinkingEffort).trim()
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            const out = await runTextOnce({
              messages,
              ...(Array.isArray(tools) && tools.length ? { tools } : {}),
              maxTokens: budget,
              ...(reasoningEffort ? { reasoningEffort } : {}),
              ...(Number.isFinite(Number(temperature)) ? { temperature: Number(temperature) } : {}),
              // OS-330：校对这类机械短任务可点名快模型（非思考），避免把额度全烧在 reasoning 上。
              ...(text(model).trim() ? { model: text(model).trim() } : {})
            }, env)
            return { content: text(out?.text || ''), toolCalls: Array.isArray(out?.toolCalls) ? out.toolCalls : [] }
          } catch (error) {
            // OS-328：同上——空内容或 finish_reason=length 的截断产物都翻倍额度重试（4000→8000→16000）。
            if (attempt < 3 && (error?.code === 'PROVIDER_EMPTY_RESULT' || error?.code === 'PROVIDER_TRUNCATED_RESULT')) {
              budget = Math.min(16000, Math.round(budget * 2))
              update((error.code === 'PROVIDER_TRUNCATED_RESULT' ? '输出被额度截断，加预算重试：' : '思考吃满额度，加预算重试：') + stageId)
              continue
            }
            const retryWait = transientModelRetryMs(error, attempt)
            if (attempt < 3 && retryWait > 0) {
              const reason = isTransientModelAbort(error)
                ? '模型瞬断（单发超时/中止或网络抖动）'
                : '模型上游限流/临时失败（HTTP ' + (error?.status || '?') + '）'
              update(reason + '，' + retryWait + 'ms 后重试：' + stageId)
              await sleep(retryWait)
              continue
            }
            throw error
          }
        }
        throw Object.assign(new Error('模型连续三次没有产出（可能只回思考内容）'), { code: 'PROVIDER_EMPTY_RESULT' })
      }
      const writers = {
        hashes: {},
        // 闸段要正文全文：同一进程内 S5 刚跑完时编排器手里有；续跑时只能从盘上读回来。
        readChapter: async () => await latestChapterBody(root),
        writeChapter: async (prose, meta) => {
          // 同一库可以跑多次：章号接在既有正文之后，绝不覆盖上一轮产物（覆盖只发生在同名重跑）。
          const title = (meta.characters && meta.characters[0]) || '未命名'
          const file = await nextChapterFile(root, String(title))
          await writeChapterWithBackup(root, file, prose)
          return { ref: file, hash: sha256(prose) }
        },
        writeFact: async (stageId, outputs) => {
          // S3：人物落故事源（character 层）。id 用领域稳定 id，按 id 覆盖，绝不删作者手写条目。
          if (stageId === 'S3') return await writeCharacters(root, bookId, outputs)
          if (stageId !== 'S4' || !Array.isArray(outputs.beats) || !outputs.beats.length) return null
          const domainResolved = await resolveCapability(root, 'fact.domain', { min: 1 })
          if (!domainResolved.ok) return null
          // OS-303：计划表是 S3.5 的产物，S4 写库时顺手带上——不带的话「主角提前做完的事」
          // 只活在编排态里，正文写完就查不到了（分层白做）。读 record 而不是读闭包变量：
          // 续跑时 S3.5 可能在上一轮，闭包里没有。
          const current = await readRecord(root, bookId)
          const planSteps = current.record?.stages?.find((row) => row.id === 'S3.5')?.output?.planSteps || []
          const built = domainResolved.capability.buildPlotPlanEntries({ bookId, book: bookId, chapter: 1, beats: outputs.beats, planSteps })
          if (!built.ok) return null
          // 只按稳定 id 覆盖本轮产出的拍条目；作者手写的 plot 条目不删（旧口径「先清空全部 plot 再写」会吃掉手写拍）。
          return await writeEntries(root, bookId, built.entries, 'workflow-' + bookId + '-S4')
        },
        // 自定义定义的 `fact.write` 步骤走这里：条目由步骤给（通常来自 fact.plan）。
        writeFactEntries: async (entries, into) => await writeEntries(root, bookId, entries, 'workflow-' + bookId + '-' + String(into || 'step')),
        // 写手子 agent 的 read_story_facts 工具：经 fact.store 句柄读故事源，不再盘直读（OS-319b 收 B3）。
        // 生产消费方已改走 writers 层之上的 fact.pack 投影；这里保留句柄读口给其它调用方复用。
        readStorySource: async () => {
          try {
            const storeResolved = await resolveCapability(root, 'fact.store', { min: 3 })
            if (!storeResolved || !storeResolved.ok) return null
            const store = storeResolved.capability.createFactFileStore({ root })
            const listed = await store.list({})
            return { ...listed, source: 'fact.store', access: 'read' }
          } catch { return null }
        },
        // OS-333：方案交付件（独立插件模块 plan）——经端点分派写入 方案/<bookId>/（prose.write 通道带 .history）。
        writePlan: async (payload) => await HOST_TOOLS.invokeEndpoint('planWrite', root, { ...(payload && typeof payload === 'object' ? payload : {}), root }, env)
      }
      try {
        // OS-304：暂停段的放行闸——调用了提问卡的（askId）要等那张卡答完（status=answered）；
        // 没挂卡的（纯确认）resume:true 就是作者点了继续。读 collab 存储的活只有宿主能做。
        const asksFile = join(root, '.openstory', 'collab', 'asks.json')
        const pauseGate = async (info) => {
          if (!info || !info.askId) return true
          try {
            const raw = JSON.parse(await readFile(asksFile, 'utf-8'))
            const card = (Array.isArray(raw.asks) ? raw.asks : []).find((item) => item.id === info.askId)
            return Boolean(card && card.status === 'answered')
          } catch { return false }
        }
        // OS-335：世界书读写适配器——经宿主端点分派到 worldbook 模块（不静态 import 其内部）。
        // 读：索引/单篇；写：referenceNotePut（世界书模块内部走 prose.write，带 .history 与 changelog）。
        const worldbookAdapter = {
          index: async () => await HOST_TOOLS.invokeEndpoint('referenceGet', root, { root }, env),
          read: async (path) => await HOST_TOOLS.invokeEndpoint('referenceNoteGet', root, { root, path }, env),
          write: async (note) => await HOST_TOOLS.invokeEndpoint('referenceNotePut', root, {
            root,
            path: note?.path,
            text: note?.text,
            actor: note?.actor || 'workflow',
            ...(note?.meta && typeof note.meta === 'object' ? { meta: note.meta } : {})
          }, env)
        }
        // OS-318：主编查资料的书架适配——经宿主端点分派到 knowledge-base（不静态 import 其内部）。
        // 只读：列目录（catalog）与读原文（document）；装库/索引仍是显式写操作，不在这里。
        const knowledgeAdapter = {
          libraries: async () => await HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', root, {}, env),
          documents: async (query) => await HOST_TOOLS.invokeEndpoint('knowledgeDocumentsGet', root, query && typeof query === 'object' ? query : {}, env),
          read: async ({ libraryId, documentRef }) => await HOST_TOOLS.invokeEndpoint('knowledgeDocumentGet', root, { libraryId, documentRef }, env)
        }
        const out = await runWorkflow({
          root,
          bookId,
          input,
          thresholds,
          llm,
          agentComplete,
          writers,
          craft,
          definition,
          record: request.resume === true ? existing.record : null,
          pauseGate,
          skills: skillBodies,
          skillCatalog,
          knowledge: knowledgeAdapter,
          worldbook: worldbookAdapter,
          // OS-331：宿主 env 的 OPENSTORY_CHECK_MODEL（如 deepseek-chat）传进编排器给机械校对点名快模型。
          checkModel: text(env.OPENSTORY_CHECK_MODEL).trim(),
          isCancelled: () => Boolean(signal && signal.aborted)
        })
        update(out && out.record ? '结束：' + out.record.status : '结束')
        return out
      } catch (error) {
        const current = await readRecord(root, bookId)
        if (current.record) {
          current.record.status = 'failed'
          current.record.events = [...(current.record.events || []), { at: new Date().toISOString(), kind: 'error', detail: String(error && error.message || error).slice(0, 300) }]
          await writeRecord(root, bookId, current.record)
        }
        throw error
      }
    }
  })

  const seeded = existing.record || { spec: 'openstory.craft-workflow@1', bookId, runId: 'run-' + Date.now().toString(36), stages: [], events: [] }
  seeded.jobId = job.id
  seeded.status = 'running'
  // OS-320d §5.1：续跑只把确实给了的非空字段并进旧输入；idea:'resume' 等占位不入库。
  seeded.input = mergeWorkflowInput(seeded.input, input, { existing: Boolean(existing.record) && request.resume === true })
  seeded.definitionId = definition.id
  await writeRecord(root, bookId, seeded)

  return sendJson(res, 200, {
    ok: true,
    runId: seeded.runId,
    jobId: job.id,
    status: 'running',
    workflowId: definition.id,
    recordPath: target
  })
}

/**
 * 列举可用工作流（OS-297／OS-298）：内置定义＋库内 `<库>/.openstory/workflows/*.json`。
 * 只读；坏定义单条带 error 返回，不吞、也不静默回退到内置。
 */
async function workflowDefinitions(ctx) {
  const { res, request, allowlist, context } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const craftResolved = await resolveCapability(authorized.root, 'craft.workflow', { min: 1 })
  const craft = craftResolved && craftResolved.ok ? craftResolved.capability : null
  const env = context && context.env ? context.env : process.env
  const listed = await listWorkflowDefinitions({ root: authorized.root, craft, codeRoot: CODE_ROOT, env })
  if (!listed.ok) return sendError(res, listed.code || API_ERROR_CODES.INVALID_ENTRY, listed.message, listed.storage)
  return sendJson(res, 200, {
    ok: true,
    definitions: listed.definitions,
    storage: {
      source: listed.storage.source,
      base: listed.storage.base,
      definitions: listed.storage.definitions,
      runs: listed.storage.runs
    }
  })
}

async function workflowGet(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const loaded = await readRecord(authorized.root, bookId)
  if (!loaded.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, loaded.message)
  const record = loaded.record
  const interrupted = Boolean(record && record.status === 'running' && Number(record.leaseUntil || 0) < Date.now())
  return sendJson(res, 200, { ok: true, record: record ?? null, recordPath: loaded.path, ...(interrupted ? { interrupted: true } : {}) })
}

async function workflowCancel(ctx) {
  const { res, request, allowlist } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const bookId = text(request.bookId).trim()
  if (!bookId) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'bookId 必填')
  const loaded = await readRecord(authorized.root, bookId)
  if (!loaded.ok) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, loaded.message)
  if (!loaded.record) return sendError(res, API_ERROR_CODES.NOT_FOUND, '这个作品没有 run 记录')
  if (loaded.record.jobId) cancelJob(loaded.record.jobId)
  loaded.record.status = 'cancelled'
  loaded.record.leaseUntil = 0
  await writeRecord(authorized.root, bookId, loaded.record)
  return sendJson(res, 200, { ok: true, status: 'cancelled' })
}

/**
 * 读一份定义的全文（OS-301）：界面编辑器要先看到 JSON 才能改，内置定义也照读
 * （作者想改内置就「拷一份当模板」，读得到才拷得出）。
 */
async function workflowDefinition(ctx) {
  const { res, request, allowlist, context } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const id = text(request.id).trim()
  if (!id) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'id 必填')
  const craftResolved = await resolveCapability(authorized.root, 'craft.workflow', { min: 1 })
  const craft = craftResolved && craftResolved.ok ? craftResolved.capability : null
  const env = context && context.env ? context.env : process.env
  const loaded = await readWorkflowDefinition({ root: authorized.root, id, craft, codeRoot: CODE_ROOT, env })
  if (!loaded.ok) return sendError(res, loaded.code || API_ERROR_CODES.INVALID_ENTRY, loaded.message)
  return sendJson(res, 200, {
    ok: true,
    id: loaded.definition.id,
    source: loaded.source,
    definition: loaded.definition,
    ...(loaded.path ? { path: loaded.path } : {})
  })
}

/**
 * 存一份库内定义（OS-301）：形状先过校验，内置 id 直接拒，覆盖前留 .history。
 * 写的是**库内/指定目录**那一层，内置定义永远由代码提供。
 */
async function workflowDefinitionSave(ctx) {
  const { res, request, allowlist, context } = ctx
  const authorized = authorizeRoot(allowlist, request.root)
  if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
  const id = text(request.id).trim()
  if (!id) return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'id 必填（定义 id 也是文件名）')
  const raw = request.definition
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return sendError(res, API_ERROR_CODES.INVALID_ENTRY, 'definition 必须是 JSON 对象')
  }
  const craftResolved = await resolveCapability(authorized.root, 'craft.workflow', { min: 1 })
  const craft = craftResolved && craftResolved.ok ? craftResolved.capability : null
  const env = context && context.env ? context.env : process.env
  const saved = await writeWorkflowDefinition({ root: authorized.root, id, definition: raw, craft, codeRoot: CODE_ROOT, env })
  if (!saved.ok) return sendError(res, saved.code || API_ERROR_CODES.INVALID_ENTRY, saved.message, saved.errors)
  return sendJson(res, 200, { ok: true, id: saved.id, path: saved.path, replaced: saved.replaced, source: saved.source })
}

export const handlers = { workflowStart, workflowGet, workflowCancel, workflowDefinitions, workflowDefinition, workflowDefinitionSave }
