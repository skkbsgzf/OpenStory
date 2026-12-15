/**
 * OS-212：MCP 工具安全语义**单一注册表**（纯数据、零副作用、零 I/O）。
 *
 * 为什么要有这一张表：operate 说明书可以声明「写操作只能调用哪些官方工具、要什么确认级别」，
 * 但加载器不能靠工具名前缀猜读写，Agent 也不能靠自然语言自己判断。于是把每个 MCP 工具的
 * `effect`（读/建/写/删/重置）与 `requiredConfirm`（read/create/migrate/restore）钉在一处：
 *   · `src/services/skills.mjs` 装载时用它做 fail-closed 校验（未知/未分类工具直接拒收）；
 *   · `src/host/mcp.mjs` 用它做双向校验（工具表 ↔ 注册表，多一个少一个都拒绝启动）；
 *   · `test/mcp.test.mjs` 拿它核对 tools/list，防止声明不存在的工具或伪装成 MCP 工具的 shell/fs。
 *
 * 约定：`requiredConfirm` 是**最低**确认门槛，不是精确值；`confirm` 级别按
 * read < create < migrate < restore 递增，满足或高于门槛即可。
 * `deduce_present` 正常续拍只保存会话状态（写），`reset:true` 会清掉局面——必须升级到 restore；
 * 无法参数化的工具整体按写工具算，不给「这次可能是只读」的侥幸口子。
 */

/** 效果分类：只读 / 新建 / 写入（覆盖写、改表）/ 删除（进 .history）/ 重置（清会话态）。 */
export const TOOL_EFFECTS = Object.freeze(['read', 'create', 'write', 'delete', 'reset'])
/** 写效果集合——只读类 skill（review/extract）与非 operate skill 一律不得声明。 */
export const WRITE_EFFECTS = Object.freeze(TOOL_EFFECTS.filter((effect) => effect !== 'read'))
/** 作者确认级别（低 → 高）——MCP 工具 schema 的 confirm enum 只许从这条 re-export 取，不许再手抄一遍。 */
export const TOOL_CONFIRM_LEVELS = Object.freeze(['read', 'create', 'migrate', 'restore'])
/** 工具 schema 中承载作者确认级别的字段名（单一真源；mcp.mjs 的 properties 与闸都取这里）。 */
export const CONFIRM_PARAM = 'confirm'

const CONFIRM_RANK = Object.freeze(Object.fromEntries(TOOL_CONFIRM_LEVELS.map((level, index) => [level, index])))

/** 确认级别是否满足工具的最低门槛。 */
export function confirmSatisfies(actual, required) {
  const a = CONFIRM_RANK[actual]
  const r = CONFIRM_RANK[required]
  if (a === undefined || r === undefined) return false
  return a >= r
}

const read = Object.freeze({ effect: 'read', requiredConfirm: 'read' })
const create = (extra) => Object.freeze({ effect: 'create', requiredConfirm: 'create', ...extra })
const write = (extra) => Object.freeze({ effect: 'write', requiredConfirm: 'create', ...extra })
const erase = (extra) => Object.freeze({ effect: 'delete', requiredConfirm: 'restore', ...extra })

/**
 * 87 个现有 MCP 工具的语义表（与 src/host/mcp.mjs 的 tools 数组逐名对应；
 * 后续工单新增工具必须同步这里，否则 mcp.mjs 启动即 fail-closed）。
 */
export const MCP_TOOL_SEMANTICS = Object.freeze({
  /* ===== meta ===== */
  openstory_libraries: read,
  openstory_files: read,
  // D2：后台任务状态只读——异步工具的成败靠它确认，不给写口。
  openstory_job_status: read,
  // OS-296 创作流水线：只读编排态（阶段／分数／产物引用／事件）。起跑与停止在面板上，MCP 不给写口。
  openstory_workflow_status: read,

  /* ===== OS-304 人机协同原语（过程数据落 .openstory/collab/，非故事源） ===== */
  // 建提问卡：写 collab 存储（不进故事源）→ create。
  openstory_collab_ask_create: create(),
  openstory_collab_asks: read,
  // 提交作答：改卡上 answers（作者真给了才调，agent 不许代答）→ write。
  openstory_collab_answer: write(),
  openstory_collab_annotations: read,
  // 写批注：落 collab 存储 → write。
  openstory_collab_annotate: write(),
  // 按批注改稿：调一次模型＋带 .history 备份写回正文＋批注转 resolved → write。
  openstory_collab_revise: write(),
  // 冻结章／节：写 freezes 表（同目标覆盖，不堆叠）→ write。
  openstory_collab_freeze: write(),

  /* ===== novel ===== */
  openstory_novel_list_chapters: read,
  // OS-265 备课包：纯投影只读（不写 drafts、不写缓存），超预算只记 clipped[]。
  openstory_compose: read,
  // 文学转换器：只出契约与校验结果，不写盘（第 ② 层的唯一入口）。
  openstory_prose_render: read,
  // 文风与会话选择：读免费；写要显式（单选文风、不许混入 style-*）。
  openstory_agent_picks_get: read,
  openstory_agent_picks_set: write(),
  openstory_novel_read_chapter: read,
  openstory_novel_write_chapter: write(),
  openstory_novel_new_chapter: create(),
  openstory_novel_delete_chapter: erase(),

  /* ===== reference ===== */
  openstory_reference_index: read,
  openstory_reference_graph: read,
  openstory_reference_read_note: read,
  openstory_reference_write_note: write(),
  openstory_habits_read: read,
  openstory_habits_put: write(),
  openstory_vision_describe: read,
  openstory_image_generate: write(),

  /* ===== deduce + enrich + fact ===== */
  // 正常续拍也保存会话状态；reset=true 清盘，确认门槛升到 restore。
  openstory_deduce_present: write({
    mutatesWhen: Object.freeze({ parameter: 'reset', equals: true, effect: 'reset', requiredConfirm: 'restore' }),
    parameterEffects: Object.freeze({ reset: 'reset' })
  }),
  openstory_deduce_settle: write(),
  // OS-268 草稿：建 Agent 待确认卡（不写正文、不入卷），入卷闸仍在作者侧点卡。
  openstory_deduce_draft: create(),
  openstory_enrich_run: write(),
  openstory_enrich_status: read,
  openstory_enrich_graph: read,
  openstory_fact_curve: read,
  // OS-267：phase=adopt 才写；schema 里没有一步直写参数。
  openstory_fact_write: write({ mutatesWhen: { parameter: 'phase', equals: 'adopt', effect: 'write', requiredConfirm: 'create' }, parameterEffects: { phase: 'write' } }),
  // OS-266：因果图只读投影（事实链＋推演账本），不写盘、不落日志。
  openstory_fact_graph: read,

  /* ===== analysis（本地纯计算） ===== */
  openstory_analysis_chapter: read,

  /* ===== 技能货架 ===== */
  openstory_skills_list: read,
  openstory_skills_read: read,

  /* ===== OS-213 建库原语 ===== */
  // 建库：在作者给定的绝对路径创建库并登记（写盘＋注册）→ create。
  openstory_library_create: create(),
  // 只读诊断：不触发升级、不写业务文件。
  openstory_library_diagnose: read,
  // 扫描旧源：只产计划，零写入。
  openstory_library_scan: read,
  // 导入旧源：真搬文件，覆盖前有 plan 与备份 → write。
  openstory_library_import: write(),
  // 主载体切换：改 project.json → write。
  openstory_library_primary: write(),

  /* ===== OS-213 套件原语 ===== */
  openstory_suites: read,
  openstory_suite_enable: write(),
  openstory_suite_settings: write(),

  /* ===== OS-213 fact 原语 ===== */
  openstory_fact_books: read,
  // G7：拍表→plot 条目是纯投影（不写盘），读写语义按 read 登记。
  openstory_plot_plan: read,
  openstory_fact_entries: read,
  // 整份替换事实链条目：有备份，但语义是覆盖写。
  openstory_fact_entries_import: write(),

  /* ===== OS-213 exchange 原语 ===== */
  // 导出缺省只返回数据（读）；save=true 才落盘 → 条件写。
  openstory_exchange_export: Object.freeze({
    effect: 'read',
    requiredConfirm: 'read',
    mutatesWhen: Object.freeze({ parameter: 'save', equals: true, effect: 'write', requiredConfirm: 'create' })
  }),
  // 导入：缺省（不传 dryRun）就是真写——这是默认路径，不能因为「可能传了 dryRun」就放行。
  // 注册表的 mutatesWhen 只能「命中参数才升级」，无法表达「参数缺省即写」，所以整体按写工具：
  // 即使 dryRun:true 也要 confirm（宁严不宽；dryRun 的零写入由实现保证）。
  openstory_exchange_import: write(),

  /* ===== OS-215 剧本/扮演构建原语 II ===== */
  openstory_script_to_fact: read,
  openstory_script_from_fact: read,
  openstory_chapters_rename: write(),

  openstory_sessions: read,
  openstory_session_get: read,
  openstory_session_new: create(),
  openstory_session_switch: write(),
  openstory_session_delete: erase(),
  openstory_session_put: write(),

  openstory_roleplay_turn: write(),
  openstory_roleplay_archive: create(),
  openstory_roleplay_export: create(),
  openstory_roleplay_promote: write(),
  openstory_roleplay_pending: write(),
  openstory_roleplay_branch: create(),

  openstory_assets: read,
  openstory_asset_read: read,
  openstory_asset_put: create(),
  openstory_deduce_image: write(),

  /* ===== OS-217 clean-room 前置：模块投影与多角色扮演 ===== */
  openstory_plugins: read,
  // 这两项调用真实多角色扮演引擎（与 openstory_roleplay_turn 的推演 turn 区分）。
  // 会生成并保存 roleplay 节点，故按写工具处理；无模型必须明确失败，不伪造正文。
  openstory_roleplay_opening: write(),
  openstory_roleplay_scene_turn: write(),

  /* ===== OS-218 样本运行态补齐 ===== */
  // ui-state 写会改模块/界面状态；走宿主图事务与备份，按写工具处理。
  openstory_ui_state: write(),

  /* ===== OS-222 升级确认链 ===== */
  // diagnose/plan/status/backup_verify 只读：零写入、不跑迁移，读工具可自动调用。
  openstory_upgrade_diagnose: read,
  openstory_upgrade_plan: read,
  openstory_upgrade_status: read,
  openstory_upgrade_backup_verify: read,
  // apply 是整库迁移/覆盖写：必须满足 migrate 级确认；boolean confirm 只是业务闸，
  // 不能替代 MCP 的 confirm 级别闸（两者都要过）。
  openstory_upgrade_apply: write({ requiredConfirm: 'migrate' }),

  /* ===== OS-229 独立知识库只读消费 ===== */
  openstory_knowledge_libraries: read,
  openstory_knowledge_search: read,
  openstory_knowledge_read: read,
  // OS-282：装产品知识包＝往知识库清单里加一条记录（走预览→确认与 .history 备份），属 create。
  openstory_knowledge_pack_install: create(),
  // OS-264：问答只读——唯一的写入是按 root 落问答草稿（与「未保存编辑草稿」同类，
  // 不是对库内正文/条目的写入），因此仍按 read 计；不持有任何改稿能力。
  openstory_ask: read
})

/** 取一个工具的语义；未分类/未知一律 null（调用方必须 fail-closed，不许回落成 read）。 */
export function toolSemanticsOf(name) {
  const key = typeof name === 'string' ? name : ''
  return Object.hasOwn(MCP_TOOL_SEMANTICS, key) ? MCP_TOOL_SEMANTICS[key] : null
}

/** 该工具是否写工具（含 create/write/delete/reset）。 */
export function isWriteTool(name) {
  const semantics = toolSemanticsOf(name)
  return Boolean(semantics && semantics.effect !== 'read')
}

/**
 * 按实参解析真实语义：命中 mutatesWhen 时升到参数指定的效果与确认门槛；
 * 没有参数化声明的工具整体按注册表语义算（无法参数化＝整体写工具）。
 */
export function semanticsForCall(name, args = {}) {
  const semantics = toolSemanticsOf(name)
  if (!semantics) return null
  const rule = semantics.mutatesWhen
  if (rule && args && typeof args === 'object' && args[rule.parameter] === rule.equals) {
    return Object.freeze({ effect: rule.effect, requiredConfirm: rule.requiredConfirm })
  }
  return semantics
}

/**
 * 工具的最坏确认门槛（基础语义 + 所有 mutatesWhen 升级中的最高者）。
 * P1-4：skill 声明 tools 时**无法绑定实参**（没有参数绑定语法），按工单「无法参数化时整体按写工具」
 * 口径，声明该工具的 operate 说明书必须满足它的最坏门槛——否则一份 `confirm:create` 的说明书
 * 就能合规带上可在 reset=true 时清盘的 deduce_present，等于放行 restore 级写操作无人拦。
 */
export function maxRequiredConfirm(name) {
  const semantics = toolSemanticsOf(name)
  if (!semantics) return null
  let highest = semantics.requiredConfirm
  const rule = semantics.mutatesWhen
  if (rule && TOOL_CONFIRM_LEVELS.includes(rule.requiredConfirm)
    && CONFIRM_RANK[rule.requiredConfirm] > CONFIRM_RANK[highest]) highest = rule.requiredConfirm
  return highest
}

/**
 * 工具 schema 参数真源：由 `validateSemanticsRegistry(tools)` 在启动时从真实
 * `tools[].inputSchema.properties` 注入（只认已经过双向校验的工具表，不再手抄第二份）。
 * 注入前为空集——此时 semanticsEntryMalformed 对任何带 mutatesWhen 的条目报 malformed，
 * 防止注册表在没接上真实 schema 时被静默接受。
 */
const TOOL_PARAM_NAMES_INTERNAL = new Map()

/** 供校验/测试读取的参数名投影（只读副本；真源是注入的 schema）。 */
export function toolParamNames(name) {
  return Object.freeze([...(TOOL_PARAM_NAMES_INTERNAL.get(name) ?? [])])
}

/** 单条语义的形状校验（含嵌套 mutatesWhen/parameterEffects）——纯函数，可独立反证。
 * `params` 可由调用方传入（校验临时 schema），缺省取真实注入值。 */
export function semanticsEntryMalformed(name, semantics, params = TOOL_PARAM_NAMES_INTERNAL.get(name) ?? []) {
  if (!semantics || typeof semantics !== 'object' || Array.isArray(semantics)) return true
  if (!TOOL_EFFECTS.includes(semantics.effect) || !TOOL_CONFIRM_LEVELS.includes(semantics.requiredConfirm)) return true
  const rule = semantics.mutatesWhen
  if (rule !== undefined) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return true
    if (!TOOL_EFFECTS.includes(rule.effect) || !TOOL_CONFIRM_LEVELS.includes(rule.requiredConfirm)) return true
    if (typeof rule.parameter !== 'string' || !rule.parameter || !params.includes(rule.parameter)) return true
  }
  const effects = semantics.parameterEffects
  if (effects !== undefined) {
    if (!effects || typeof effects !== 'object' || Array.isArray(effects)) return true
    for (const [parameter, effect] of Object.entries(effects)) {
      if (!params.includes(parameter) || !TOOL_EFFECTS.includes(effect)) return true
      // P1：parameterEffects 与 mutatesWhen 描述同一参数时必须一致——
      // 否则「单一真源」内部自相矛盾（mutatesWhen 说 reset→reset，parameterEffects 却写 write）。
      if (rule && parameter === rule.parameter && effect !== rule.effect) return true
    }
  }
  return false
}

/**
 * 双向校验：MCP 工具表与注册表必须逐名相等，且 mutatesWhen/parameterEffects 指向的参数
 * 必须在真实 `inputSchema.properties` 里存在。
 * `tools` 项形如 `{ name, inputSchema }`；也兼容只传名字数组（此时拿不到 schema，
 * 带参数语义的条目一律 malformed，fail-closed 不放行）。
 */
export function validateSemanticsRegistry(tools) {
  const entries = Array.isArray(tools) ? tools : []
  const names = entries.map((tool) => String(typeof tool === 'string' ? tool : tool?.name ?? ''))
  const registered = Object.keys(MCP_TOOL_SEMANTICS)
  const nameSet = new Set(names)
  const registeredSet = new Set(registered)
  const missing = names.filter((name) => !registeredSet.has(name))
  const extra = registered.filter((name) => !nameSet.has(name))
  const schemas = new Map(entries
    .filter((tool) => tool && typeof tool === 'object')
    .map((tool) => [String(tool.name ?? ''), Object.keys(tool.inputSchema?.properties ?? {})]))
  const paramsFor = (name) => (schemas.get(name) ?? TOOL_PARAM_NAMES_INTERNAL.get(name) ?? [])
  const malformed = registered.filter((name) => semanticsEntryMalformed(name, MCP_TOOL_SEMANTICS[name], paramsFor(name)))
  const paramMismatch = [...schemas].filter(([name, params]) => {
    const semantics = MCP_TOOL_SEMANTICS[name]
    if (!semantics) return false
    const referenced = [semantics.mutatesWhen?.parameter, ...Object.keys(semantics.parameterEffects ?? {})].filter(Boolean)
    return referenced.some((parameter) => !params.includes(parameter))
  }).map(([name]) => name)
  // 只在本次校验全绿时提交 schema 真值（一次同步赋值），反证用的临时 schema 不污染已装载值。
  const ok = !missing.length && !extra.length && !malformed.length && !paramMismatch.length
  if (ok) for (const [name, params] of schemas) TOOL_PARAM_NAMES_INTERNAL.set(name, params)
  return { ok, missing, extra, malformed, paramMismatch, count: names.length }
}

/**
 * 引导面契约（与上面的安全语义同一张注册表）：description 里必须出现的引导词组。
 * 为什么钉词组而不是整段 description：描述要有引导力，得允许人写；但「写章前先调」
 * 「空命中不凭记忆答」「整份替换会覆盖」这类句子一旦消失，agent 的行为就漂了。
 * 与安全语义一样 fail-closed：工具表少了词组＝启动失败，不靠事后文档扫尾。
 */
export const TOOL_GUIDE_CONTRACTS = Object.freeze({
  // 四格必须逐格登记：OS-265 三格 → OS-270 知识格曾漏回写描述，只靠文档扫尾兜不住。
  openstory_compose: Object.freeze({ descriptionMustInclude: Object.freeze(['大纲格', '世界书格', '前情格', '知识格', '写章前先调它', '不要拿整库上下文自己拼', 'plannedDebts[]']) }),
  openstory_ask: Object.freeze({ descriptionMustInclude: Object.freeze(['检索为空时明说没有依据', '不凭模型记忆作答']) }),
  openstory_fact_write: Object.freeze({ descriptionMustInclude: Object.freeze(['preview', 'adopt', '没有一步直写参数', 'openstory_deduce_settle', 'openstory_fact_entries', 'openstory_job_status']) }),
  openstory_fact_entries: Object.freeze({ descriptionMustInclude: Object.freeze(['写正文前后用它核对事实链']) }),
  openstory_fact_entries_import: Object.freeze({ descriptionMustInclude: Object.freeze(['整份替换', '会覆盖主档', 'openstory_fact_write']) }),
  openstory_deduce_settle: Object.freeze({ descriptionMustInclude: Object.freeze(['不自动写库', 'openstory_fact_write']) }),
  openstory_deduce_draft: Object.freeze({ descriptionMustInclude: Object.freeze(['待确认卡', '不直接写正文']) })
})

/**
 * 工具协作边：一条记录覆盖一对工具（即「双向登记」），`from` 是要在 description 里
 * 点名对方的一侧。`settle→fact_write` 这类边过去只存在于一侧的自然语言里，
 * 另一侧的 agent 永远看不到；现在它和可断言的词组同住一张表。
 */
export const TOOL_GUIDE_EDGES = Object.freeze([
  Object.freeze({ pair: Object.freeze(['openstory_deduce_settle', 'openstory_fact_write']), from: 'openstory_deduce_settle', note: 'settle 产出只在调用方手里；落事实链走 preview→adopt' }),
  Object.freeze({ pair: Object.freeze(['openstory_compose', 'openstory_ask']), from: 'openstory_compose', note: 'compose 的知识格经 ask 管线检索' }),
  Object.freeze({ pair: Object.freeze(['openstory_fact_entries_import', 'openstory_fact_write']), from: 'openstory_fact_entries_import', note: '危险通道反向指向增量安全通道' }),
  Object.freeze({ pair: Object.freeze(['openstory_fact_write', 'openstory_fact_entries']), from: 'openstory_fact_write', note: '写前后核对事实链' })
])

/**
 * 文档锚：散文里声称的 tools/list 数必须与注册表数一致。{count} 是占位符。
 * frontmatter 的 `tools` 是 build-project 的设计子集（68/73），刻意不在这里对账。
 */
export const TOOL_GUIDE_DOC_ANCHORS = Object.freeze([
  Object.freeze({ file: 'skills/build-project/SKILL.md', label: '正文工具数', expected: '（{count} 个）' }),
  Object.freeze({ file: 'skills/build-project/SKILL.md', label: '边界工具数', expected: '（当前 {count} 工具）' }),
  Object.freeze({ file: 'skills/build-project/references/tool-cheatsheet.md', label: '速查表工具数', expected: '共 **{count} 个工具**' }),
  Object.freeze({ file: 'src/protocol/mcpToolSemantics.mjs', label: '注册表注释工具数', expected: '{count} 个现有 MCP 工具' }),
  Object.freeze({ file: 'docs/mcp/OVERVIEW.md', label: 'MCP 概览工具数', expected: '**{count} 个工具**' })
])

/** 引导面校验（纯函数）：`docs` 是 相对路径 → 文件全文 的映射，由调用方读盘后传入。 */
export function validateToolGuides(tools, docs = {}) {
  const names = (Array.isArray(tools) ? tools : []).map((tool) => String(typeof tool === 'string' ? tool : tool?.name ?? ''))
  const nameSet = new Set(names)
  const descriptionOf = new Map((Array.isArray(tools) ? tools : [])
    .filter((tool) => tool && typeof tool === 'object')
    .map((tool) => [String(tool.name ?? ''), String(tool.description ?? '')]))
  const count = names.length
  const missingPhrases = []
  for (const [name, contract] of Object.entries(TOOL_GUIDE_CONTRACTS)) {
    if (!nameSet.has(name)) { missingPhrases.push({ tool: name, phrase: '<工具缺失>' }); continue }
    for (const phrase of contract.descriptionMustInclude) {
      if (!descriptionOf.get(name).includes(phrase)) missingPhrases.push({ tool: name, phrase })
    }
  }
  const unknownEdgeTools = []
  const missingEdgeMentions = []
  const seenPairs = new Set()
  for (const edge of TOOL_GUIDE_EDGES) {
    const [a, b] = edge.pair
    if (!a || !b || a === b || !nameSet.has(a) || !nameSet.has(b)) { unknownEdgeTools.push(edge.pair); continue }
    const key = [a, b].sort().join('|')
    if (seenPairs.has(key)) missingEdgeMentions.push({ from: edge.from, phrase: '<协作边重复登记>' })
    seenPairs.add(key)
    if (!edge.pair.includes(edge.from)) missingEdgeMentions.push({ from: edge.from, phrase: '<from 不在 pair 内>' })
    const other = edge.from === a ? b : a
    if (!descriptionOf.get(edge.from).includes(other)) missingEdgeMentions.push({ from: edge.from, phrase: other })
  }
  const missingDocs = []
  const staleDocAnchors = []
  for (const anchor of TOOL_GUIDE_DOC_ANCHORS) {
    const text = docs[anchor.file]
    if (typeof text !== 'string') { missingDocs.push(anchor.file); continue }
    const expected = anchor.expected.replaceAll('{count}', String(count))
    if (!text.includes(expected)) staleDocAnchors.push({ file: anchor.file, label: anchor.label, expected })
  }
  const ok = !missingPhrases.length && !unknownEdgeTools.length && !missingEdgeMentions.length
    && !missingDocs.length && !staleDocAnchors.length
  return { ok, count, missingPhrases, unknownEdgeTools, missingEdgeMentions, missingDocs, staleDocAnchors }
}
