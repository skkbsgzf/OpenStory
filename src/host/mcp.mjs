/**
 * OpenStory MCP server（OS-55）——零依赖 stdio JSON-RPC 2.0。
 *
 * 为什么自写而不用 @modelcontextprotocol/sdk：本仓零 npm 依赖（内核与世界书契约均已
 * 转本仓自持，出处见 docs/kernel-provenance.md；tgz 依赖已移除）。
 * MCP stdio 传输就是
 * newline-delimited JSON-RPC 2.0（官方 spec：消息以 \n 分隔、不得内嵌换行），
 * 服务端只需要 initialize / tools/list / tools/call 三个方法，自写约 200 行。
 *
 * 协议口径（沿用历史本地 MCP，作者约定）：
 *   · 业务错误＝ result.isError: true + 文本里带 ERR_* code（不是 JSON-RPC error）
 *   · 参数缺失/形状错＝ JSON-RPC error -32602
 *   · 未知工具＝ -32601；未知方法＝ -32601
 *   · 工具返回一律结构化 JSON 字符串（content[0].text）
 *
 * 与 daemon 的关系：MCP 是**薄适配层**——所有数据操作走本机 daemon HTTP
 * （127.0.0.1，OPENSTORY_PORT 环境变量，默认 8807），协议与闸门在 daemon
 * 已测试过；唯一的例外是 analysis：分析能力是纯函数内核件（text.analyze@1，
 * 真源在 src/modules/text/），MCP 经协议转供叶直接 import 本地计算，不需要 daemon。
 *
 * 读写分级（对外分发的红线，skills/*.md 里逐条展开）：
 *   · 读＝自由：清单/正文/世界书/图谱/反链/分析，随便调
 *   · 写＝有备份语义：正文与世界书写入都会先把原稿挪进 .history（可逆）；
 *     删除＝挪进 .history 不是真删；absorb（旧目录迁入世界书）**不开 MCP**——
 *     它是显式动稿按钮，作者口径「绝不自动调用」
 *   · Agent 对话/待确认卡不开 MCP：外部 agent 自己就是 agent，不套娃
 */

import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'
import { isModuleEnabled } from '../protocol/modules.mjs'
import { namingEntry } from '../protocol/naming.mjs'
import { CONFIRM_PARAM, TOOL_CONFIRM_LEVELS, confirmSatisfies, semanticsForCall, toolSemanticsOf, validateSemanticsRegistry, validateToolGuides, TOOL_GUIDE_DOC_ANCHORS } from '../protocol/mcpToolSemantics.mjs'
import { SKILL_CATEGORIES } from '../services/skills.mjs'
import { resolveCapability } from './capabilityBindings.mjs'

const require = createRequire(import.meta.url)
const PORT = Number(process.env.OPENSTORY_PORT) || 8807
const BASE = `http://127.0.0.1:${PORT}`

/* ---------- daemon HTTP 客户端 ---------- */

/** 业务错误（daemon 返回 { ok:false, error:{code,message} }）→ 带 code 的异常。 */
async function daemon(path, { method = 'GET', body, query } = {}) {
  let url = `${BASE}${path}`
  if (query) {
    const qs = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') qs.set(key, String(value))
    }
    const q = qs.toString()
    if (q) url += `?${q}`
  }
  let response
  try {
    response = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    })
  } catch (error) {
    const err = new Error(`DAEMON_UNREACHABLE · 连不上 OpenStory daemon（${BASE}）：先启动它（npm start）。原始错误：${error.message}`)
    err.code = 'DAEMON_UNREACHABLE'
    throw err
  }
  let payload = null
  try { payload = await response.json() } catch { payload = null }
  if (!response.ok || payload?.ok === false) {
    const code = payload?.error?.code || `HTTP_${response.status}`
    const message = payload?.error?.message || `请求失败（HTTP ${response.status}）`
    const err = new Error(`${code} · ${message}`)
    err.code = code
    throw err
  }
  return payload
}

/* ---------- 工具实现 ---------- */

/** 习惯 lint（OS-59，与 daemon 同规则）：对将写入的文本跑禁用词/句式检测。 */
function lintHabits(body, habits) {
  const text$ = String(body ?? '')
  const hits = []
  if (!text$.trim() || !habits) return hits
  for (const word of Array.isArray(habits.bannedWords) ? habits.bannedWords : []) {
    const count = text$.split(word).length - 1
    if (count > 0) hits.push({ kind: 'bannedWord', pattern: word, count })
  }
  for (const pattern of Array.isArray(habits.bannedPatterns) ? habits.bannedPatterns : []) {
    const parts = String(pattern).split('…').filter(Boolean)
    let count = 0
    if (parts.length > 1) {
      const escaped = parts.map((part) => part.replace(/[\.*+?^${}()|[\]\\]/gu, '\\$&')).join('[\\s\\S]{0,12}')
      try { count = [...text$.matchAll(new RegExp(escaped, 'gu'))].length } catch { count = 0 }
    } else {
      count = text$.split(pattern).length - 1
    }
    if (count > 0) hits.push({ kind: 'bannedPattern', pattern, count })
  }
  return hits
}

const requireRoot = (args) => {
  const root = String(args.root ?? '').trim()
  if (!root) {
    const err = new Error("缺少必填参数 root（库的绝对路径，先 openstory_libraries 查）")
    err.code = 'E_INVALID_ARGS'
    throw err
  }
  return root
}

/**
 * 模块开关判定用的库根（OS-144 / OS-146 修正口径）：**只认显式 root**。
 *   · 给了 root → 按该库的 ui-state 判定（该库停用分析＝MODULE_DISABLED）；
 *   · 没给 root → 没有库上下文，不做模块闸（分析工具吃的是纯文本，本来不绑定库）。
 *
 * 绝不回落到「本机库清单第一条」：那会让工具行为随本机装了几个库、哪个排在前面漂移，
 * 测试也就不再 hermetic（OS-146 复核实测过：本机任一库停用分析，MCP 测试直接红）。
 */
function moduleRootOf(args) {
  return String(args.root ?? '').trim()
}

const tools = [
  /* ===== meta ===== */
  {
    name: 'openstory_libraries',
    title: '列出本机库',
    description: '列出本机所有 OpenStory 库（小说/剧本等项目的根目录）。任何操作前先调它拿 root。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      const payload = await daemon('/api/libraries')
      return { libraries: payload.libraries || [] }
    }
  },
  {
    name: 'openstory_files',
    title: '列库内文件',
    description: '列出库内某目录的文件（含子目录完整相对路径与大小）。dir 可省略＝顶层概览。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' }, dir: { type: 'string', description: '子目录，如 正文 / 世界书 / 故事源' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/files', { query: { root, dir: args.dir } })
      return { files: payload.files || [] }
    }
  },

  /* ===== novel ===== */
  {
    name: 'openstory_novel_list_chapters',
    title: '章节清单',
    description: '列出小说的章节清单（编号/标题/字数，按 NNN- 前缀解析）。写正文前先看这里定位章号。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/chapters', { query: { root, dir: '正文' } })
      return { chapters: payload.chapters || [], warnings: payload.warnings || [] }
    }
  },
  {
    name: 'openstory_novel_read_chapter',
    title: '读章节正文',
    description: '读一章的完整正文（md 源文）。file 形如 正文/001-标题.md——编号与标题以清单为准。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, file: { type: 'string', description: '正文/001-xxx.md' } },
      required: ['root', 'file'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.file) throw invalidArgs('file')
      // chapterGet 响应形状是 { ok, name, text, chars }——没有 chapter 包裹
      const payload = await daemon('/api/chapter', { query: { root, file: args.file } })
      return { file: args.file, name: payload.name, text: payload.text, chars: payload.chars }
    }
  },
  {
    name: 'openstory_compose',
    title: '备课包',
    description: '写第 N 章前的有界上下文（OS-265 备课包 v1＋OS-270 知识格）：大纲格（正文/大纲/part-NN.md 的「## 第N章」节，全量；OS-272 起附 plannedDebts[] 列挂本章的计划伏笔）＋世界书格（≤8 条；view=writer 缺省只到第 N 章防剧透，author 全知）＋前情格（1..N−1 章摘要 ≤2000 字，缺 enrich 时用 fact 事件标题兜底并标 recap.degraded=no-enrich；有 wiki 但 N 前无摘要标 no-summary）＋知识格（OS-270：本地词面抽 2 问经 openstory_ask 管线检索的答案与引用，按「章 hash＋问题」缓存；无知识库时如实空态）。纯投影只读不写盘；超预算裁剪先砍考据段、记 clipped[]。库内多于一本事实书时必须用 bookId 指定。写章前先调它，不要拿整库上下文自己拼。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        chapter: { type: 'integer', description: '要写的章号（正整数）' },
        view: { type: 'string', enum: ['writer', 'author'], description: 'writer 缺省＝防剧透（世界书只到第 N 章）；author＝全知' },
        bookId: { type: 'string', description: '事实书 id（库里多本时必须指定，先用 openstory_fact_books 查）' }
      },
      required: ['root', 'chapter'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const chapter = Number(args.chapter)
      if (!Number.isSafeInteger(chapter) || chapter <= 0) throw invalidArgs('chapter（正整数章号）')
      return await daemon('/api/compose', { query: { root, chapter, view: args.view, bookId: args.bookId } })
    }
  },
  {
    name: 'openstory_prose_render',
    title: '渲染契约（文学转换器）',
    description: '把「情节」与「文学」切开的一层（OS-305 起 fact 是**素材**不是枷锁）：给定拍表（或从故事源 plot 事件兜底）和文风包，产出**渲染契约**——素材清单（每拍的事件/人物/物证/人物原话/旧账/回击，可改写：用不用、怎么改写由写手定；只不许新造关键事实）＋文风指纹（来自 text 的限值只作写后 check 读数，不写进写作提示、不当写作指令；与 literary 冲突时以文学需求为准——不许为凑句长/段长/短句占比拆句）＋提示词。`mode` 缺省 `reference`（素材可改写）；`lock` 才是旧口径的纯滤镜（「唯一允许写」不许增删，仅显式选择时用）。纯投影不写盘。传了 text 就顺带回 check **读数**：`content.readings`（素材用到几成/未用到拍/照抄率 `copyRatio`/改写保留度 `anchorRetention`/段句与对话读数）、`content.suspicion`（正文里素材没有的金额 `/可疑新造金额`），reference 下只有可疑新造金额进 `failures`，覆盖率与文风偏离只进 notes；`lock` 下才按旧口径判失败。内容兑现是**代理判定**：`check.content.judgment="anchor-proxy"`、`judgmentApplied`、`judgmentNote` 会随报告返回——只核物证有没有落到正文，不校验位置、上下文与逐拍顺序，别当文学质量结论。可传 literary（文字）把作者的文学需求带进契约提示词（比例是意图，不是阈值）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        beats: { type: 'array', description: '拍表 [{i, function, prop?, who?, chars?, lines?:[{who,text}], cost?, witness?, flashback?, payoff?}]；不传则从故事源 plot 事件兜底（读回结构化素材字段）', items: { type: 'object' } },
        bookId: { type: 'string', description: '事实书 id（库内多本且不传 beats 时必须指定）' },
        styleId: { type: 'string', description: '文风包 id（如 style-wangbuliao-baiyue）；不给则只做素材契约（无文风限值）' },
        text: { type: 'string', description: '已写好的正文；给了就回 check 读数（reference 下不把覆盖率/文风偏离当失败）' },
        minPropCoverage: { type: 'number', description: '素材兑现参考阈值（缺省 0.6；reference 下只作读数参考，不判失败）' },
        mode: { type: 'string', enum: ['reference', 'lock'], description: 'reference（缺省）＝素材可改写；lock＝旧口径纯滤镜（内容定死、不许增删）' },
        literary: { type: 'string', description: '文学需求（作者对质感/详略/镜头/留白的具体要求，进契约提示词；比例是意图不是阈值）。端点也接受 {brief, pacing, devices[]}' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const body = { root }
      if (Array.isArray(args.beats)) body.beats = args.beats
      if (args.bookId) body.bookId = args.bookId
      if (args.styleId) body.styleId = args.styleId
      if (typeof args.text === 'string') body.text = args.text
      if (Number.isFinite(Number(args.minPropCoverage))) body.minPropCoverage = Number(args.minPropCoverage)
      if (args.mode) body.mode = args.mode
      if (typeof args.literary === 'string' && args.literary.trim()) body.literary = args.literary
      return await daemon('/api/prose/render', { method: 'POST', body })
    }
  },
  {
    name: 'openstory_agent_picks_get',
    title: '读技能/文风选择',
    description: '读本库的显式技能与文风选择（agent-picks）：picks 为 null 表示没做过显式选择（注入走体裁缺省裁剪）。文风包必须显式选定才会进上下文——11 个 style-* 默认全部剔除，不允许一起灌进去互相打架。选之前先 openstory_skills_list 看有哪些包。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      return await daemon('/api/agent-picks', { query: { root: requireRoot(args) } })
    }
  },
  {
    name: 'openstory_agent_picks_set',
    title: '设技能/文风选择',
    description: '写本库的显式技能与文风选择（agent-picks）。skills 与 style 都是包 id 数组：style 只允许一个（文风单选，多选会被拒），skills 可多选但不能混入 style-* 包。**会覆盖原有选择**，写前先 openstory_agent_picks_get 确认。选完注入规则立刻按新选择生效（体裁缺省裁剪不再适用）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        skills: { type: 'array', items: { type: 'string' }, description: '方法论技能包 id 数组（不含 style-*）' },
        style: { type: 'array', items: { type: 'string' }, description: '文风包 id 数组，最多一个' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const body = { root }
      if (Array.isArray(args.skills)) body.skills = args.skills
      if (Array.isArray(args.style)) body.style = args.style
      return await daemon('/api/agent-picks', { method: 'PUT', body })
    }
  },
  {
    name: 'openstory_novel_write_chapter',
    title: '写章节正文',
    description: '整章覆盖写入。**会先把原稿备份进 .history（可逆）**；写入后返回事实链健康度（factStale=true 说明正文比故事源事实新，建议跑 enrich 同步）。慎用：外部 agent 没有人工确认环节，写前先 read 确认目标章。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, file: { type: 'string' }, text: { type: 'string', description: '完整章节 md 源文（整章覆盖，不是增量）' } },
      required: ['root', 'file', 'text'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.file) throw invalidArgs('file')
      if (typeof args.text !== 'string' || !args.text.trim()) throw invalidArgs('text（完整章节内容）')
      const payload = await daemon('/api/chapter', { method: 'PUT', body: { root, file: args.file, text: args.text } })
      // 习惯回显（OS-59）：写入照常进行（MCP 无人工确认环节），但把命中如实回报，
      // 让上游 agent 自己决定要不要重写——习惯表是作者的规矩，外部 agent 必须知情。
      let habits = null
      try { habits = (await daemon('/api/habits', { query: { root } })).habits } catch { habits = null }
      const habitHits = lintHabits(args.text, habits)
      return {
        ok: true, chars: payload.chars, savedAt: payload.savedAt, backup: payload.backup,
        factStale: payload.factStale ?? null,
        ...(habitHits.length ? { habitHits, habitWarning: '这段正文命中了作者习惯表，建议按提示改写后重写一次' } : {})
      }
    }
  },
  {
    name: 'openstory_novel_new_chapter',
    title: '新建章节',
    description: '自动编号新建空章（最大号+1，三位补零）。title 缺省时用写作套件的默认标题（未配置会拒绝）。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, title: { type: 'string', description: '章标题（可省略，走套件默认）' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/chapters', { method: 'POST', body: { root, dir: '正文', ...(args.title ? { title: args.title } : {}) } })
      return { chapter: payload.chapter }
    }
  },
  {
    name: 'openstory_novel_delete_chapter',
    title: '删除章节',
    description: '删除一章——**不是真删**：原稿挪进 .history 备份（返回 backup 路径，可人工找回）。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, file: { type: 'string' } },
      required: ['root', 'file'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.file) throw invalidArgs('file')
      const payload = await daemon('/api/chapter', { method: 'DELETE', query: { root, file: args.file } })
      return { ok: true, backup: payload.backup }
    }
  },

  /* ===== reference ===== */
  {
    name: 'openstory_reference_index',
    title: '世界书索引',
    description: '世界书（创作型条目知识库）索引：全部笔记（标题/路径/标签/摘要）＋标签清单（含描述）＋统计。找世界书条目先调它。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/reference', { query: { root } })
      return { notes: payload.notes || [], tags: payload.tags || [], stats: payload.stats || null }
    }
  },
  {
    name: 'openstory_reference_graph',
    title: '世界书图谱',
    description: '世界书关系图谱：节点（reference/tag/artifact/entry）＋带权边（link=双链、tag=标签、mention=提及）＋统计。理解「谁关联谁」用这个，不要一个个读文件。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/reference/graph', { query: { root } })
      return { nodes: payload.nodes || [], edges: payload.edges || [], stats: payload.stats || {} }
    }
  },
  {
    name: 'openstory_reference_read_note',
    title: '读世界书笔记',
    description: '读一篇世界书笔记的完整内容（含 frontmatter 标签/双链解析）＋双段反链（谁链接它/谁提到它没建链）。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, path: { type: 'string', description: '世界书/人物/宋江.md 这类完整相对路径' } },
      required: ['root', 'path'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.path) throw invalidArgs('path')
      const payload = await daemon('/api/reference/note', { query: { root, path: args.path } })
      return { note: payload.note, backlinks: payload.backlinks }
    }
  },
  {
    name: 'openstory_reference_write_note',
    title: '写世界书笔记',
    description: '整篇写入世界书笔记（file 给 世界书/子目录/标题.md）。**会先备份原稿进 .history**。规范：frontmatter 带 tags 数组；内部互链用 [[标题]]；链接正文用 [[正文/001-xxx.md|别名]]。单向原则：世界书可以链小说，正文不要回挂世界书。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, file: { type: 'string', description: '世界书/子目录/标题.md' }, text: { type: 'string', description: '完整笔记 md（含 frontmatter tags）' } },
      required: ['root', 'file', 'text'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.file) throw invalidArgs('file')
      if (!String(args.file).startsWith(namingEntry('worldbook').dir + '/')) throw invalidArgs(`file 必须以 ${namingEntry('worldbook').dir}/ 开头（世界书系统只管 ${namingEntry('worldbook').dir}/ 目录）`)
      if (typeof args.text !== 'string' || !args.text.trim()) throw invalidArgs('text')
      // OS-211：走世界书专用写端点（referenceNotePut，归属 worldbook 模块）——
      // 通用章节端点已收窄到载体目录，不再承担世界书写入；写实现仍是同一份 writeChapterWithBackup。
      const payload = await daemon('/api/reference/note', { method: 'PUT', body: { root, path: args.file, text: args.text } })
      let habits2 = null
      try { habits2 = (await daemon('/api/habits', { query: { root } })).habits } catch { habits2 = null }
      const habitHits2 = lintHabits(args.text, habits2)
      return {
        ok: true, chars: payload.chars, backup: payload.backup ?? null,
        ...(habitHits2.length ? { habitHits: habitHits2 } : {})
      }
    }
  },

  {
    name: 'openstory_habits_read',
    title: '读习惯表',
    description: '读本库作者自定义的写作习惯表：文风自述、禁用词、惯用词、禁用句式、禁用修辞、描述公式、口吻参数。**写正文/世界书前必读**——产出必须逐条遵循（这是作者亲自定的规矩，优先级高于一切默认风格）。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/habits', { query: { root } })
    }
  },
  {
    name: 'openstory_habits_put',
    title: '写习惯表',
    description: '写本库作者自定义的写作习惯表（整表覆盖，daemon 侧自动 .history 备份）。只在作者明确要求调整习惯表时使用；改完回读确认。写正文时若产出命中禁用词/句式，优先改产出而不是删规矩。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        habits: { type: 'object', description: '完整习惯表对象（结构同 openstory_habits_read 返回的 habits 字段）' }
      },
      required: ['root', 'habits'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.habits || typeof args.habits !== 'object' || Array.isArray(args.habits)) throw invalidArgs('habits 必须是习惯表对象')
      const payload = await daemon('/api/habits', { method: 'PUT', body: { root, habits: args.habits } })
      return payload
    }
  },

  {
    name: 'openstory_vision_describe',
    title: '看图写作',
    description: '读库内一张世界书图片，用文学语言写一段可复用的人物/场景白描（150–300 字）。给角色写肖像、给场景写氛围、给怪物写道体。**不是**技术性图像描述——产出可直接进世界书正文，也能当生图提示词底稿。配套 skill：skills/visual-describe。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        image: { type: 'string', description: '库内图片相对路径，如 世界书/人物/assets/沈小楼.png' },
        target: { type: 'string', description: 'character / scene / creature / item' },
        focus: { type: 'string', description: '这次特别想抓的点，如「手部」「雨中的光」' }
      },
      required: ['root', 'image'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.image) throw invalidArgs('image')
      const payload = await daemon('/api/vision/describe', {
        method: 'POST',
        body: { root, image: args.image, target: args.target, focus: args.focus }
      })
      return payload
    }
  },
  {
    name: 'openstory_image_generate',
    title: '生图（世界书条目）',
    description: '给世界书条目生成设定图（走设置里的生图后端：OpenAI 兼容 或 ComfyUI）。图片落条目旁 assets/，路径自动回填 frontmatter 的 cover/images。默认风格「2D彩漫风格」，可用 stylePrompt 覆盖。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        path: { type: 'string', description: '世界书/ 下的条目路径，如 世界书/人物/沈小楼.md' },
        prompt: { type: 'string', description: '显式画面描述（留空＝按条目名＋正文摘要自动推）' },
        stylePrompt: { type: 'string', description: '风格覆盖（留空＝设置里的默认风格）' },
        size: { type: 'string' }
      },
      required: ['root', 'path'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.path) throw invalidArgs('path')
      const payload = await daemon('/api/reference/image', {
        method: 'POST',
        body: { root, path: args.path, prompt: args.prompt, stylePrompt: args.stylePrompt, size: args.size }
      })
      return payload
    }
  },

  /* ===== deduce + enrich + fact ===== */
  {
    name: 'openstory_deduce_present',
    title: '推演·开局/续拍',
    description: '推演引擎（种子化 2d6，确定性）：出局面卡＋候选拍包。LLM 只在「戏剧候选」里可选出现。worldview 缺失会如实报 WORLD_EMPTY。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '故事源 bookId（如 shuihu），缺省用主 book' },
        pov: { type: 'string', description: '视角角色 id（可选）' },
        seed: { type: 'integer', description: '随机种子（可选，复现用）' },
        reset: { type: 'boolean', description: '重置推演状态（受控重置，需 confirm:restore）' },
        [CONFIRM_PARAM]: { type: 'string', enum: [...TOOL_CONFIRM_LEVELS], description: '作者确认级别（reset:true 时需要 restore，其余写调用按注册表门槛）' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/deduce/present', { method: 'POST', body: cleanBody(args) })
      return payload
    }
  },
  {
    name: 'openstory_deduce_settle',
    title: '推演·结算',
    description: '结算一拍：action=choose+candidateId 选候选 / veto 等导演动作。产出的条目**只交回调用方，不自动写库**——要落进事实链走 openstory_fact_write 的 preview→adopt；其他落库仍走 enrich 或世界书。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        candidateId: { type: 'string' },
        action: { type: 'string', description: 'choose / veto / …（以局面卡说明为准）' },
        note: { type: 'string', description: '导演备注' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/deduce/settle', { method: 'POST', body: cleanBody(args) })
      return payload
    }
  },
  {
    name: 'openstory_deduce_draft',
    title: '推演·✦草稿渲染',
    // OS-268 草稿通道的 MCP 入口（验收报告 §5.4 缺口）：编排完候选后，MCP agent 也能走到
    // 「成书叙述体」渲染器——渲染只产 Agent 待确认卡，不直接写正文；入卷闸保留作者侧
    // （在 Agent 栏点采纳，走快照闸），不违反「MCP 不写正文」纪律。
    description: '把一条已采纳的「戏剧✦」候选渲染成成书叙述体正文（DEDUCE_DRAFT_SYSTEM_PROMPT，每拍 300–500 字），落一张 Agent 待确认卡——**不直接写正文**，采纳由作者在 Agent 栏点卡走快照闸。只有戏剧✦候选有草稿；必然/命运候选直接结算即可。模型不可用＝AGENT_UPSTREAM_ERROR，不建空卡、不伪造正文。file 缺省＝正文目录最后一章；草稿前先 openstory_deduce_present 拿本拍候选 id。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '故事源 bookId（缺省主 book）' },
        sessionId: { type: 'string', description: '推演会话 id（缺省当前会话）' },
        candidateId: { type: 'string', description: '本拍候选 id（从 openstory_deduce_present 的 candidates 取）' },
        pov: { type: 'string', description: '视角角色（可选）' },
        file: { type: 'string', description: '目标正文文件（可选，缺省最后一章）' },
        agentSessionId: { type: 'string', description: '草稿落入的 Agent 会话 id（可选，缺省建「推演草稿」会话）' }
      },
      required: ['root', 'candidateId'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.candidateId) throw invalidArgs('candidateId')
      return await daemon('/api/deduce/draft', { method: 'POST', body: cleanBody(args) })
    }
  },
  {
    name: 'openstory_enrich_run',
    title: '故事源富化·启动',
    description: '语义增补全量重算（六槽位＋因果图＋需求层级＋台账，写旁挂 wiki）。**长任务 2–6 分钟**：立即返回 jobId，用 openstory_enrich_status 查进度。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' } },
      required: ['root', 'bookId'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      const payload = await daemon('/api/enrich/run', { method: 'POST', body: { root, bookId: args.bookId } })
      return { jobId: payload.jobId }
    }
  },
  {
    name: 'openstory_enrich_status',
    title: '故事源富化·进度',
    description: '查 enrich 长任务进度（jobId 来自 openstory_enrich_run）。',
    inputSchema: {
      type: 'object',
      properties: { jobId: { type: 'string' } },
      required: ['jobId'],
      additionalProperties: false
    },
    async run(args) {
      if (!args.jobId) throw invalidArgs('jobId')
      return await daemon('/api/enrich/status', { query: { jobId: args.jobId } })
    }
  },
  {
    name: 'openstory_job_status',
    title: '查后台任务状态',
    description: '查一个后台任务的**真实状态**：state（running／done／failed／cancelled）＋progress＋error＋result。**异步工具必须用它确认结果**：openstory_fact_write 的 preview、openstory_enrich_run 这类提交后立刻返回 jobId，成败在任务里而不在响应里——此前没有这个工具，抽取失败时调用方只拿到一个 jobId，只能去猜，是「声称可用而实际不通」（D2）。失败时 error 带错误码与模型原文片段，足够判断该重试、改 prompt 还是怀疑 provider。任务不跨 daemon 重启存活，重启后查不到会明确回 NOT_FOUND。',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: '任务 id（形如 job-f80e192d），来自异步工具的返回值' },
        root: { type: 'string', description: '可选：库根（只影响 active 计数）' }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    async run(args) {
      if (!args.jobId) throw invalidArgs('jobId')
      const payload = await daemon('/api/jobs', { query: { id: args.jobId, root: args.root } })
      return { job: payload.jobs?.[0] ?? null, active: payload.active ?? 0 }
    }
  },
  {
    name: 'openstory_workflow_status',
    title: '创作流水线进度',
    description: '读一条创作 workflow 的编排态：status（idle／running／done／degraded／cancelled）＋逐段分数（form／craft／total）＋产物引用（brief／故事源／正文，带 hash 与 revision）＋最近事件。**只读**：起跑与停止只在创作面板（/api/workflow/start 与 /cancel），MCP 不给写口——它会让 agent 在受控 loop 里连调模型，不开套娃通道。形式死线只计分（权重 0.1），不达标只标 degraded，不阻塞流程（ADR 0004）。没有跑过时 record 为 null，不报错。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根（授权白名单内）' },
        bookId: { type: 'string', description: '作品 id（缺省＝库目录名）' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const bookId = text(args.bookId).trim() || root.split(/[\\/]/).pop()
      return await daemon('/api/workflow', { query: { root, bookId } })
    }
  },

  // ── OS-304 人机协同三原语：提问卡／批注／冻结／改稿 ──────────────────────────
  // 数据落 `<库>/.openstory/collab/*.json`（过程数据，不进故事源）；命定的用法：
  // 先 openstory_collab_ask_create 问（每问带 ask／why／options／default），等作者答完
  // （openstory_collab_asks 看 missing 与 status）再往下做；Stage3 让作者用
  // openstory_collab_annotate 批注，再由 openstory_collab_revise 按批注最小改动。
  {
    name: 'openstory_collab_ask_create',
    title: '建提问卡（问作者）',
    description: '**人机协同提问原语**：把「我要跟作者确认的细节」做成一张提问卡（每问必须有 ask，可选 why／options／default／required）。用于开场讨论、大纲确认这类需要作者拍板的节点——不要自己替作者编设定。答完才转到后续步骤：先等在 openstory_collab_asks 里看到 status=answered。**只建卡**，不自动答、不写正文；卡与答案落 `.openstory/collab/asks.json`（过程数据，不进故事源）。options 给了就必须能挑中 default（否则建卡直接拒）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根（授权白名单内）' },
        bookId: { type: 'string', description: '作品 id' },
        title: { type: 'string', description: '这张卡问什么（如「开篇设定确认」）' },
        questions: {
          type: 'array',
          description: '问题数组：{ id?, ask, why?, options?, default?, required? }；ask 必填',
          items: { type: 'object' }
        }
      },
      required: ['root', 'bookId', 'questions'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      if (!Array.isArray(args.questions) || !args.questions.length) throw invalidArgs('questions 必须是非空数组')
      return await daemon('/api/collab/asks', {
        method: 'POST',
        body: { root, bookId: args.bookId, title: args.title, questions: args.questions }
      })
    }
  },
  {
    name: 'openstory_collab_asks',
    title: '读提问卡',
    description: '读提问卡与作答进度：每张卡的 status（open／answered）、missing（还差哪几题没答）、answers（作者给的原话）。**只读**：建卡用 openstory_collab_ask_create，作者作答走界面；agent 不许自己填答案。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '可选：只看这本书的卡' },
        status: { type: 'string', description: '可选：open 或 answered' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/collab/asks', { query: { root, bookId: args.bookId, status: args.status } })
    }
  },
  {
    name: 'openstory_collab_answer',
    title: '提交作答',
    description: '把作者的作答写进一张提问卡（可分批：只认本卡题号，未知题号直接拒，不会静默丢）。必答题全答完 status 才转 answered。**只有在作者真的给了答案时调用**——不要替作者编答案。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        askId: { type: 'string', description: '提问卡 id（openstory_collab_asks 返回）' },
        answers: { type: 'object', description: '{ 题号: 作者的答案 }' }
      },
      required: ['root', 'askId', 'answers'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.askId) throw invalidArgs('askId')
      if (!args.answers || typeof args.answers !== 'object' || Array.isArray(args.answers)) throw invalidArgs('answers 必须是 { 题号: 答案 } 对象')
      return await daemon('/api/collab/asks/answer', { method: 'POST', body: { root, askId: args.askId, answers: args.answers } })
    }
  },
  {
    name: 'openstory_collab_annotations',
    title: '读批注',
    description: '读作者对正文的批注：每条带锚点（chapterFile＋scope／section／para）、类型 kind（不要解释／节奏／加物证／改人称／其他）、note（要改成什么）与状态（open／resolved）。**只读**：改稿只处理还 open 的；已处理的留着当历史。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '可选：只看这本书的批注' },
        chapterFile: { type: 'string', description: '可选：只看这一份正文（相对库根）' },
        status: { type: 'string', description: '可选：open 或 resolved' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/collab/annotations', { query: { root, bookId: args.bookId, chapterFile: args.chapterFile, status: args.status } })
    }
  },
  {
    name: 'openstory_collab_annotate',
    title: '写批注',
    description: '给某一份正文写一条批注（锚到章／节／段，带 kind 与 note）。quote 给了会核对是否真在正文里（quoteFound 如实回，找不着不假装对上）。批注落 `.openstory/collab/annotations.json`，不进故事源；改稿由 openstory_collab_revise 按批注最小改动。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        chapterFile: { type: 'string', description: '正文文件（相对库根，如 正文/第01章.md）' },
        scope: { type: 'string', description: 'chapter／section／paragraph（缺省 paragraph）' },
        section: { type: 'number', description: '第几节（scope=section 必填）' },
        para: { type: 'number', description: '第几段（scope=paragraph 必填，从 0 起）' },
        kind: { type: 'string', description: '不要解释／节奏／加物证／改人称／其他' },
        note: { type: 'string', description: '哪里不对／要改成什么（必填）' },
        quote: { type: 'string', description: '可选：要锚的原句' },
        keep: { type: 'array', description: '可选：不许动的清单', items: { type: 'string' } }
      },
      required: ['root', 'bookId', 'chapterFile', 'note'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      if (!args.chapterFile) throw invalidArgs('chapterFile')
      const body = {
        root, bookId: args.bookId, chapterFile: args.chapterFile,
        ...(args.scope ? { scope: args.scope } : {}),
        ...(args.section !== undefined ? { section: args.section } : {}),
        ...(args.para !== undefined ? { para: args.para } : {}),
        ...(args.kind ? { kind: args.kind } : {}),
        note: args.note,
        ...(args.quote ? { quote: args.quote } : {}),
        ...(Array.isArray(args.keep) ? { keep: args.keep } : {})
      }
      return await daemon('/api/collab/annotations', { method: 'POST', body })
    }
  },
  {
    name: 'openstory_collab_revise',
    title: '按批注改稿',
    description: '**Stage3 改稿动作**：把某份正文上所有还 open 的批注＋原文交给模型做**最小改动**，写回走带 .history 备份的写协议，处理过的批注转 resolved 并留改稿记录。模型输出明显不对（空／代码块／短一半）直接拒、不写盘、不消耗批注。**要花钱调模型**：只在有 open 批注、且作者认可时调用；没有 open 批注会直接回 INVALID_ENTRY。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        chapterFile: { type: 'string', description: '要改的正文（相对库根）' },
        constraints: { type: 'string', description: '可选：这次改稿的额外约束（写进指令）' }
      },
      required: ['root', 'bookId', 'chapterFile'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      if (!args.chapterFile) throw invalidArgs('chapterFile')
      return await daemon('/api/collab/revise', {
        method: 'POST',
        body: { root, bookId: args.bookId, chapterFile: args.chapterFile, ...(args.constraints ? { constraints: args.constraints } : {}) }
      })
    }
  },
  {
    name: 'openstory_collab_freeze',
    title: '冻结章／节',
    description: '给作者认可的章或节打冻标记（scope=chapter 的 target 是正文文件名；scope=section 的 target 是「正文/第01章.md#3」）。冻结＝后续重跑与改稿**默认**不许碰，要动用显式解冻；同目标重复冻结是覆盖（不堆叠）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        scope: { type: 'string', description: 'chapter 或 section' },
        target: { type: 'string', description: '章：正文文件名；节：正文文件名#节号' },
        note: { type: 'string', description: '可选：为什么冻' }
      },
      required: ['root', 'bookId', 'scope', 'target'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      if (!['chapter', 'section'].includes(args.scope)) throw invalidArgs('scope 只能是 chapter 或 section')
      if (!args.target) throw invalidArgs('target')
      return await daemon('/api/collab/freeze', {
        method: 'POST',
        body: { root, bookId: args.bookId, scope: args.scope, target: args.target, ...(args.note ? { note: args.note } : {}) }
      })
    }
  },
  {
    name: 'openstory_enrich_graph',
    title: '知识图谱',
    description: '读富化产出的知识图谱（事件/场景/人物关系，wiki 词条）。分析「谁和谁有关系、因果链」用这个。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' } },
      required: ['root', 'bookId'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.bookId) throw invalidArgs('bookId')
      return await daemon('/api/enrich/graph', { query: { root, bookId: args.bookId } })
    }
  },
  {
    name: 'openstory_fact_curve',
    title: '剧情曲线（fact）',
    description: '读故事源产出的章级剧情曲线（情绪/事件密度/功能段）。分析全书节奏与起伏用这个。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/fact/curve', { query: { root, bookId: args.bookId } })
    }
  },
  {
    name: 'openstory_fact_graph',
    title: '因果图（fact）',
    description: '读故事源事实链的因果图投影（OS-266）：四类节点（事件/时钟/悬念/账本）＋五类边（causes/reveals/advances/resolves/ghost）＋结构校验（无环/种收对账/必然回放）。推演会话的前线账本折算进 clock 节点的 chain/value/max 与 advances 边——响应不含 fronts/trace 原文；metrics 恒为 null（指标位待后续）。分析「谁导致谁、时钟压到哪、伏笔收没收」用这个。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '事实书 id（库里多本时必须指定，先用 openstory_fact_books 查）' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/fact/graph', { query: cleanBody({ root, bookId: args.bookId }) })
      return {
        bookId: payload.bookId,
        graph: payload.graph,
        validation: payload.validation,
        metrics: payload.metrics ?? null
      }
    }
  },

  /* ===== analysis（本地计算，不经 daemon） ===== */
  {
    name: 'openstory_analysis_chapter',
    title: '本章分析',
    description: '对一段文本跑分析引擎（纯本地计算，秒回）：stats（字数/段/句/对白比）+ rhythm（逐段字数）+ emotion（逐段情绪强度）+ style（句长/段长变异系数、套话、连接词）+ aiSmell（AI 味评分与四因子）+ issues（可定位到段落的问题清单）。配合 novel_read_chapter 用：读正文 → 丢进来分析。',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: '要分析的正文 md 源文' }, root: { type: 'string', description: '可选：库根路径——给了就按该库的模块开关判定（该库停用分析＝MODULE_DISABLED）；不给＝不做模块闸（分析吃纯文本，不绑定库）' } },
      required: ['text'],
      additionalProperties: false
    },
    async run(args) {
      if (typeof args.text !== 'string' || !args.text.trim()) throw invalidArgs('text')
      // OS-144 / OS-146：分析模块停用 → 工具回 MODULE_DISABLED（与 daemon 同一判定入口）。
      // 只有显式给了 root 才有库上下文；没给 root 就不判定，绝不回落到本机库清单。
      const moduleRoot = moduleRootOf(args)
      if (moduleRoot && !(await isModuleEnabled(moduleRoot, 'analysis'))) {
        throw Object.assign(new Error('「分析」模块已停用——在设置里重新启用后再调这个工具'), { code: 'MODULE_DISABLED' })
      }
      // OS-195b：宿主经能力解析取句柄，不在模块顶层持有实现登记表。
      const resolved = await resolveCapability(moduleRoot ?? '', 'text.analyze', { min: 1 })
      if (!resolved.ok) throw Object.assign(new Error(resolved.message), { code: resolved.code })
      const { analyzeChapter } = resolved.capability
      const paragraphs = args.text.split(/\n+/u).map((block) => block.trim()).filter(Boolean)
      const result = analyzeChapter(args.text, { paragraphs })
      return { editorial: result.editorial, stats: result.stats, style: result.style, aiSmell: { score: result.aiSmell?.score, factors: result.aiSmell?.factors }, issues: result.issues, emotion: result.emotion, rhythm: result.rhythm }
    }
  },

  /* ---------- 技能货架（OS-91）：让外部 Agent 也能发现并读取 31 个手艺配方 ----------
   * 之前 skills 只经 /api/skills 暴露给左侧 Agent 的选择器，MCP 侧零暴露——
   * 外部 Agent（Claude/编码代理/编码代理…）完全看不到这套技能库。这里补两个工具。 */
  {
    name: 'openstory_skills_list',
    title: '技能清单',
    description: '列出本机技能货架的全部配方（33 个内置＋2 套件捆绑：技法 craft/审阅 review/改写 transform/抽取 extract/操作说明书 operate 五类，含文风包）。返回 name/description/category/genres/stage/version/vendor。开工前先看清单，再用 openstory_skills_read 读全文——选技能靠 description，别凭名字猜。可按体裁过滤。operate 是只读说明书，不自动注入 prompt，写操作只按其声明的官方 MCP 工具＋确认级别执行。',
    inputSchema: {
      type: 'object',
      properties: {
        genre: { type: 'string', description: '体裁 id（如 long-serial / short-story / screenplay）；不传＝全部' },
        category: { type: 'string', enum: [...SKILL_CATEGORIES], description: '只列某一类' }
      },
      additionalProperties: false
    },
    async run(args) {
      const query = args.genre ? { genre: String(args.genre) } : {}
      const payload = await daemon('/api/skills', { query })
      let skills = payload.skills || []
      if (args.category) skills = skills.filter((item) => item.category === args.category)
      return {
        ok: true,
        total: skills.length,
        skills: skills.map((item) => ({
          name: item.name,
          description: item.description,
          category: item.category,
          genres: item.genres,
          stage: item.stage || null,
          version: item.version || null,
          vendor: item.vendor || null
        })),
        ...(payload.warnings?.length ? { warnings: payload.warnings } : {})
      }
    }
  },
  {
    name: 'openstory_skills_read',
    title: '读技能全文',
    description: '读一个技能的 SKILL.md 全文（含 frontmatter 之外的正文、附属 tools/confirm/output 声明）。这是「怎么做事」的真源——craft 类是技法规则可直接遵循，review 类只出问题清单不改文件，transform 类产提案，extract 类产数据，operate 类只读项目构建/升级说明书（不产出小说内容、不执行代码，写操作只准按其声明的官方 MCP 工具＋confirm 级别执行）。**动手前先读这一篇，别只凭 description 发挥**。',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: '技能 id（openstory_skills_list 返回的 name）' } },
      required: ['name'],
      additionalProperties: false
    },
    async run(args) {
      if (typeof args.name !== 'string' || !args.name.trim()) throw invalidArgs('name')
      return await daemon('/api/skill', { query: { name: String(args.name).trim() } })
    }
  },

  /* ---------- 建库原语（OS-213）：从空目录到可写库 ----------
   * 全部走现有 daemon HTTP，本层只做薄适配（不复制任何业务逻辑）。
   * diagnose/scan 只读；create/import/primary 会写盘，故注册表标为写工具，
   * 调用需带满足门槛的 confirm。 */
  {
    name: 'openstory_library_create',
    title: '新建库',
    description: '在一个**绝对路径**下新建 OpenStory 库（写 .openstory/project.json 并登记到本机库列表）。path 必须是绝对路径且目录可写；name 是显示名；primaryCarrier 可选（正文/剧本等主载体 id，缺省按库类型默认）。**会写盘**，调用需 confirm:create。建完先 openstory_library_diagnose 确认形状。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '库根目录绝对路径（不存在会被创建）' },
        name: { type: 'string', description: '库显示名' },
        primaryCarrier: { type: 'string', description: '主载体 id（可选；缺省用库类型默认）' }
      },
      required: ['path', 'name'],
      additionalProperties: false
    },
    async run(args) {
      if (typeof args.path !== 'string' || !args.path.trim()) throw invalidArgs('path')
      if (typeof args.name !== 'string' || !args.name.trim()) throw invalidArgs('name')
      const payload = await daemon('/api/library/create', {
        method: 'POST',
        body: cleanBody({ path: args.path.trim(), name: args.name.trim(), primaryCarrier: args.primaryCarrier })
      })
      return {
        root: payload.root,
        document: payload.document,
        enabled: payload.enabled ?? [],
        needsPrimary: payload.needsPrimary === true,
        registered: payload.registered
      }
    }
  },
  {
    name: 'openstory_library_diagnose',
    title: '诊断库形状',
    description: '只读诊断一个库当前的形状与版本判定（shape/verdict）：目录结构、project.json 是否可读、是否旧版待升级、缺哪些目录。**不写盘、不触发升级**——判断「这个库能不能直接用」先调它。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/library/diagnose', { query: { root } })
      return { shape: payload.shape, verdict: payload.verdict }
    }
  },
  {
    name: 'openstory_library_scan',
    title: '扫描旧源出计划',
    description: '扫描一个外部旧稿目录，产出**导入计划**（会搬什么、跳过什么、冲突什么），零写入。sourcePath 是旧稿目录绝对路径。看完计划再调 openstory_library_import 执行。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '目标库根目录绝对路径' },
        sourcePath: { type: 'string', description: '旧稿目录绝对路径' }
      },
      required: ['root', 'sourcePath'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.sourcePath !== 'string' || !args.sourcePath.trim()) throw invalidArgs('sourcePath')
      const payload = await daemon('/api/library/scan', { method: 'POST', body: { root, sourcePath: args.sourcePath.trim() } })
      return { plan: payload.plan }
    }
  },
  {
    name: 'openstory_library_import',
    title: '导入旧稿',
    description: '按 openstory_library_scan 的计划真正导入旧稿到库（搬文件、留 .history 备份、写日志）。**会写盘**，调用需 confirm:create。先 scan 再 import——不要跳过计划直接搬。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '目标库根目录绝对路径' },
        sourcePath: { type: 'string', description: '旧稿目录绝对路径' }
      },
      required: ['root', 'sourcePath'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.sourcePath !== 'string' || !args.sourcePath.trim()) throw invalidArgs('sourcePath')
      const payload = await daemon('/api/library/import', { method: 'POST', body: { root, sourcePath: args.sourcePath.trim() } })
      return { report: payload.report }
    }
  },
  {
    name: 'openstory_library_primary',
    title: '设主载体',
    description: '切换库的主载体（正文/剧本等）。**会改 project.json**，调用需 confirm:create。expectedRevision 可选：传了就做乐观锁，版本不符拒绝覆盖。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        primaryCarrier: { type: 'string', description: '主载体 id' },
        expectedRevision: { type: 'integer', description: '可选乐观锁：当前 project.json revision' }
      },
      required: ['root', 'primaryCarrier'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.primaryCarrier !== 'string' || !args.primaryCarrier.trim()) throw invalidArgs('primaryCarrier')
      const payload = await daemon('/api/library/primary', {
        method: 'POST',
        body: cleanBody({ root, primaryCarrier: args.primaryCarrier.trim(), expectedRevision: args.expectedRevision })
      })
      return { document: payload.document, enabled: payload.enabled ?? [] }
    }
  },

  /* ---------- OS-222：升级确认链（diagnose→plan→confirm→apply→status/backup verify） ---------- */
  {
    name: 'openstory_upgrade_diagnose',
    title: '只读升级诊断',
    description: '诊断一个库的旧布局/能力迁移现状（会动哪些文件、冲突、备份范围、风险）。**零写入**：不升级、不建备份、不写 journal。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/library/upgrade-diagnose', { query: { root } })
      return { spec: payload.spec, root: payload.root, section: payload.section, writes: payload.writes }
    }
  },
  {
    name: 'openstory_upgrade_plan',
    title: '只读升级计划',
    description: '产出整库升级计划（planId ＋ 文件/迁移器摘要绑定），零写入；planId 供 openstory_upgrade_apply 复核。文件一变 planId 即失效，需重新出计划。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/library/upgrade-plan', { method: 'POST', body: { root } })
      return { plan: payload.plan, planId: payload.planId, writes: payload.writes }
    }
  },
  {
    name: 'openstory_upgrade_apply',
    title: '确认执行升级',
    description: '按已预览的 planId 执行升级/能力迁移。必须 planId + confirm:\'migrate\'；服务端复核 root/文件/迁移器摘要，复用既有备份/journal/回滚；确认后零写入豁免失效。失败如实报 rolledBack。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        planId: { type: 'string', description: 'openstory_upgrade_plan 产出的 planId' },
        operationId: { type: 'string', description: '可选：调用方标识，仅原样回填进返回结果，服务端不据此判重；planId 一次性，重放需重新 plan' }
      },
      required: ['root', 'planId'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.planId !== 'string' || !args.planId.trim()) throw invalidArgs('planId')
      // MCP 级确认闸已在 callTool 用注册表门槛（migrate）验过 confirm 实参；
      // 这里转成 daemon apply 契约要求的布尔 confirm:true（confirm 不转发给 daemon）。
      const body = cleanBody({ root, planId: args.planId.trim(), operationId: args.operationId, confirm: true })
      const payload = await daemon('/api/library/upgrade-apply', { method: 'POST', body })
      return {
        spec: payload.spec, outcome: payload.outcome, planId: payload.planId,
        libraryUpgrade: payload.libraryUpgrade ?? null, capabilityMigrations: payload.capabilityMigrations ?? [],
        journals: payload.journals, backups: payload.backups, rolledBack: payload.rolledBack,
        rollbackErrors: payload.rollbackErrors, message: payload.message
      }
    }
  },
  {
    name: 'openstory_upgrade_status',
    title: '升级/迁移状态',
    description: '只读查升级标记、能力 journal、dataVersions、DATA_VERSION_AHEAD、失败/回滚与备份路径。不写盘、不跑迁移；坏档以 issues 如实报出。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录绝对路径' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/library/migration-status', { query: { root } })
      return { status: payload }
    }
  },
  {
    name: 'openstory_upgrade_backup_verify',
    title: '备份校验',
    description: '只读校验 .history 下升级/能力备份：逐文件 sha256/大小，与 journal 写前哈希核对，缺备份/哈希不符如实报 issues。可给 backup 只看一份（库内相对路径）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        backup: { type: 'string', description: '可选：库内 .history/… 相对路径，只校验这一份备份' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/library/migration-backups', { query: { root, backup: args.backup } })
      return { healthy: payload.healthy, backups: payload.backups, issues: payload.issues, writes: payload.writes }
    }
  },

  /* ---------- 套件原语（OS-213）：建库后配齐写作/编剧套件 ---------- */
  {
    name: 'openstory_suites',
    title: '列套件与状态',
    description: '列出可用套件（写作/编剧等）及每个套件的启用状态与设置。带 root＝按该库的启停状态与覆盖；不带＝本机默认。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '库根目录（可选；带则按该库状态）' } },
      additionalProperties: false
    },
    async run(args) {
      const payload = await daemon('/api/suites', { query: args.root ? { root: String(args.root).trim() } : {} })
      return {
        suites: payload.suites || [],
        overrides: payload.overrides ?? [],
        ...(payload.userDir ? { userDir: payload.userDir } : {}),
        ...(payload.warnings?.length ? { warnings: payload.warnings } : {})
      }
    }
  },
  {
    name: 'openstory_suite_enable',
    title: '启停套件',
    description: '启用或停用一个套件（id 从 openstory_suites 取）。带 root 改该库状态，不带改本机默认。**会写状态文件**，调用需 confirm:create。启停即时反映到模块投影。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '套件 id' },
        enabled: { type: 'boolean', description: 'true＝启用，false＝停用' },
        root: { type: 'string', description: '库根目录（可选）' }
      },
      required: ['id', 'enabled'],
      additionalProperties: false
    },
    async run(args) {
      if (typeof args.id !== 'string' || !args.id.trim()) throw invalidArgs('id')
      if (typeof args.enabled !== 'boolean') throw invalidArgs('enabled')
      const payload = await daemon('/api/suite/state', {
        method: 'PUT',
        body: cleanBody({ id: args.id.trim(), enabled: args.enabled, root: args.root })
      })
      return { enabled: payload.enabled }
    }
  },
  {
    name: 'openstory_suite_settings',
    title: '写套件设置',
    description: '改一个套件的设置项（如写作套件的新建章节默认标题）。id 从 openstory_suites 取，values 是键值对象（只覆盖传入的键）。**会写设置文件**，调用需 confirm:create。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '套件 id' },
        values: { type: 'object', description: '要写入的设置键值（只覆盖传入键）' },
        root: { type: 'string', description: '库根目录（可选）' }
      },
      required: ['id', 'values'],
      additionalProperties: false
    },
    async run(args) {
      if (typeof args.id !== 'string' || !args.id.trim()) throw invalidArgs('id')
      if (!args.values || typeof args.values !== 'object' || Array.isArray(args.values)) throw invalidArgs('values')
      const payload = await daemon('/api/suite/settings', {
        method: 'PUT',
        body: cleanBody({ id: args.id.trim(), values: args.values, root: args.root })
      })
      return { values: payload.values }
    }
  },

  /* ---------- fact 原语（OS-213）：事实链读写与导入 ---------- */
  {
    name: 'openstory_fact_write',
    title: '事实增量回写（两步）',
    description: '事实增量回写：phase=preview 只抽取并落待确认卡（零写入 fact）；phase=adopt 必须带 preview 返回的 cardId 才算写。没有一步直写参数。推演 openstory_deduce_settle 的产出条目要落事实链，走这里 preview→adopt；写前后用 openstory_fact_entries 核对事实链。整份替换请用 openstory_fact_entries_import，本章增量严禁借它覆盖主档。**preview 是异步任务**：返回 jobId 后必须用 openstory_job_status 确认结果——抽取失败时 job 会是 failed 并带回错误码与模型原文片段，成功时 card 才可用，不要假设提交即成功。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        phase: { type: 'string', enum: ['preview', 'adopt'] },
        bookId: { type: 'string' },
        file: { type: 'string' },
        chapter: { type: 'number' },
        extraction: { type: 'object' },
        cardId: { type: 'string' },
        action: { type: 'string', enum: ['adopt', 'reject'] },
        entryIds: { type: 'array', items: { type: 'string' } }
      },
      required: ['root', 'phase'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const phase = String(args.phase || '')
      if (phase === 'preview') {
        const payload = await daemon('/api/fact/increment/preview', {
          method: 'POST',
          body: cleanBody({ root, bookId: args.bookId, file: args.file, chapter: args.chapter, extraction: args.extraction })
        })
        // 异步任务：成败在 job 里。同步把查询工具交出去，免得调用方拿着 jobId 无处可查（D2）。
        return {
          ok: true,
          jobId: payload.jobId || '',
          card: payload.card || null,
          async: payload.async === true,
          statusTool: payload.async === true ? 'openstory_job_status' : '',
          hint: payload.async === true ? '抽取是否成功看 openstory_job_status；失败会带错误码与模型原文片段' : ''
        }
      }
      if (phase === 'adopt') {
        if (!args.cardId) throw invalidArgs('cardId')
        const payload = await daemon('/api/fact/increment/adopt', {
          method: 'POST',
          body: cleanBody({ root, cardId: args.cardId, action: args.action || 'adopt', entryIds: args.entryIds })
        })
        return { ok: true, action: payload.action, cardId: payload.cardId, entryIds: payload.entryIds || [], revision: payload.revision || null, backup: payload.backup || '' }
      }
      throw invalidArgs('phase')
    }
  },


  {
    name: 'openstory_plot_plan',
    title: '拍表 → plot 条目（G7 生产者）',
    description: '把拍表变成**过 schema 校验的** plot 条目：每拍一条，带 rhythmSpec（累进字数窗口＋新意标签）与 readerCognition（firstMention／supplementNeeded）。这两个字段在 fact schema 里有一等位置却长期**没有生产者**（台账 G7），作者流程 v4 的 S3.5 信息差账本与 S4 十二拍只能停在文档里、进不了库。**纯投影零写入**：要落库再调 openstory_fact_entries_import（整份替换＋备份＋日志）。注意 functionType 只能取 推进／转折／揭示／压制／缓冲／铺垫／人物（校验器钉死），人类可读的拍名放 function，物证放 prop。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '库根目录绝对路径' },
        bookId: { type: 'string', description: '事实书 id（与 故事源/<bookId>.json 同源）' },
        book: { type: 'string', description: '书名（写进 provenance.book，缺省同 bookId）' },
        domain: { type: 'string', description: '领域名（缺省同书名）' },
        chapter: { type: 'number', description: '章号（缺省 1）' },
        beats: {
          type: 'array',
          description: '拍表 [{ i?, function, functionType?, prop?, who?, chars?, noveltyTags?, firstMention?, supplementNeeded? }]',
          items: { type: 'object' }
        }
      },
      required: ['root', 'bookId', 'beats'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!Array.isArray(args.beats) || !args.beats.length) throw invalidArgs('beats（至少一拍）')
      return await daemon('/api/fact/plan', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, book: args.book, domain: args.domain, chapter: args.chapter, beats: args.beats })
      })
    }
  },
  {
    name: 'openstory_fact_books',
    title: '列事实书',
    description: '列一个库里的全部事实书（bookId/标题/条目数/revision）。任何 fact 操作前先调它拿 bookId。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' } },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/fact/books', { query: { root } })
      return { books: payload.books || [] }
    }
  },
  {
    name: 'openstory_fact_entries',
    title: '读事实条目',
    description: '读一个事实书的条目（可按 layer 过滤、按 q 全文搜、分页）。返回 bookId/revision/total/entries/layers。写正文前后用它核对事实链。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '事实书 id（可选；缺省用主事实书）' },
        layer: { type: 'string', description: '只取某一层（worldview/character/plot 等）' },
        q: { type: 'string', description: '全文搜索词' },
        offset: { type: 'string', description: '分页起点（数字字符串）' },
        limit: { type: 'string', description: '每页条数（数字字符串）' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      const payload = await daemon('/api/fact/entries', {
        query: cleanBody({ root, bookId: args.bookId, layer: args.layer, q: args.q, offset: args.offset, limit: args.limit })
      })
      return {
        bookId: payload.bookId,
        ...(payload.book ? { book: payload.book } : {}),
        revision: payload.revision,
        total: payload.total,
        entries: payload.entries || [],
        layers: payload.layers || {},
        ...(payload.warnings?.length ? { warnings: payload.warnings } : {})
      }
    }
  },
  {
    name: 'openstory_fact_entries_import',
    title: '导入事实条目',
    description: '把一份**完整的**条目数组写进一个事实书——这是**整份替换**，不是合并：传进来的 entries 就是这本书之后的全部条目。每条都会过 fact schema 校验，任一条不合法整份拒绝零写入。**会覆盖主档**（写前备份、留 operationId 幂等日志），调用需 confirm:create。operationId 相同＝幂等重放不重复写。增量回写请改走 openstory_fact_write（preview→adopt），不要用本工具假装增量。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string', description: '事实书 id' },
        entries: { type: 'array', description: '完整条目数组（整份替换，不是增量）' },
        title: { type: 'string', description: '事实书标题（可选）' },
        wiki: { type: 'object', description: '派生的 wiki 结构（可选；derivedFrom 由内核按写后 revision 覆盖）' },
        operationId: { type: 'string', description: '幂等键（可选；同 id 重放不重复写）' }
      },
      required: ['root', 'bookId', 'entries'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.bookId !== 'string' || !args.bookId.trim()) throw invalidArgs('bookId')
      if (!Array.isArray(args.entries)) throw invalidArgs('entries')
      const payload = await daemon('/api/fact/entries/import', {
        method: 'POST',
        body: cleanBody({
          root, bookId: args.bookId.trim(), entries: args.entries,
          title: args.title, wiki: args.wiki, operationId: args.operationId
        })
      })
      return {
        bookId: payload.bookId,
        entries: payload.entries,
        ...(payload.revision !== undefined ? { revision: payload.revision } : {}),
        ...(payload.backup ? { backup: payload.backup } : {})
      }
    }
  },

  /* ---------- exchange 原语（OS-213）：fact 与外部格式互转 ---------- */
  {
    name: 'openstory_exchange_export',
    title: '导出事实书',
    description: '把一个事实书导出成外部格式（format 如 jsonl/csv/markdown）。save 缺省 false＝只返回数据不落盘；save:true 会写文件（需 confirm:create）。返回 entries 与 lost（导出会丢的字段，说明格式装不下的信息）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        format: { type: 'string', description: '导出格式：jsonl / csv / markdown' },
        save: { type: 'boolean', description: 'true＝落盘；缺省只回数据' }
      },
      required: ['root', 'bookId', 'format'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.bookId !== 'string' || !args.bookId.trim()) throw invalidArgs('bookId')
      if (typeof args.format !== 'string' || !args.format.trim()) throw invalidArgs('format')
      const payload = await daemon('/api/exchange/export', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId.trim(), format: args.format.trim(), save: args.save })
      })
      return {
        bookId: payload.bookId,
        entries: payload.entries || [],
        lost: payload.lost || [],
        ...(payload.file ? { file: payload.file } : {})
      }
    }
  },
  {
    name: 'openstory_exchange_import',
    title: '导入外部格式',
    description: '把外部格式文本导入一个事实书。dryRun:true＝只解析并报告（entries/errors/warnings/skipped，零写入）；缺省或 false＝真写（需 confirm:create，写前备份）。总是先 dryRun 看报告再真导。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        bookId: { type: 'string' },
        format: { type: 'string', description: '导出格式：jsonl / csv / markdown' },
        text: { type: 'string', description: '外部格式原文' },
        dryRun: { type: 'boolean', description: 'true＝只解析不写；缺省真写' }
      },
      required: ['root', 'bookId', 'format', 'text'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.bookId !== 'string' || !args.bookId.trim()) throw invalidArgs('bookId')
      if (typeof args.format !== 'string' || !args.format.trim()) throw invalidArgs('format')
      if (typeof args.text !== 'string') throw invalidArgs('text')
      const payload = await daemon('/api/exchange/import', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId.trim(), format: args.format.trim(), text: args.text, dryRun: args.dryRun })
      })
      return {
        dryRun: payload.dryRun === true,
        entries: payload.entries ?? 0,
        errors: payload.errors || [],
        warnings: payload.warnings || [],
        skipped: payload.skipped || [],
        ...(payload.written ? { written: payload.written } : {})
      }
    }
  },

  /* ---------- 剧本 / 会话 / 扮演构建原语（OS-215）----------
   * 只做薄适配：业务实现与备份/幂等/错误语义都在 daemon 端点。
   * 不开放 absorb、Agent 对话、待确认卡的**创建**；pending 只结算既有卡。 */
  {
    name: 'openstory_script_to_fact',
    title: '剧本转事实',
    description: '把完整剧本文本转成 fact 条目骨架（幕/角色/场景），纯结构映射、不写盘、不调模型。返回 entries、wiki、stats；先 dry-run 看结果，再调 openstory_fact_entries_import 落库（那里才做 schema/revision/备份）。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, text: { type: 'string', description: '完整剧本文本' },
        bookId: { type: 'string' }, domain: { type: 'string' }
      },
      required: ['root', 'text'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.text !== 'string') throw invalidArgs('text')
      return await daemon('/api/script/to-fact', {
        method: 'POST',
        body: cleanBody({ root, text: args.text, bookId: args.bookId, domain: args.domain })
      })
    }
  },
  {
    name: 'openstory_script_from_fact',
    title: '事实转剧本',
    description: '把 fact 条目渲染成剧本文本（可传 entries，或按 bookId 读现档）。纯渲染不写盘、不调模型。返回 text 与 stats；空条目是错误，不渲染空剧本冒充成功。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' },
        entries: { type: 'array', description: '可选：显式条目；省略则按 bookId 读现档' },
        wiki: { type: 'object', description: '可选：派生 wiki 结构' }
      },
      required: ['root'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/script/from-fact', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, entries: args.entries, wiki: args.wiki })
      })
    }
  },
  {
    name: 'openstory_chapters_rename',
    title: '章节重命名',
    description: '保号重命名章节：只换标题段，目标已存在拒绝。**会改文件名并留日志**，调用需 confirm:create。正文/剧本载体外的路径一律拒绝。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, file: { type: 'string' }, title: { type: 'string', description: '新标题（不含 NNN- 前缀）' } },
      required: ['root', 'file', 'title'],
      additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.file !== 'string' || !args.file.trim()) throw invalidArgs('file')
      if (typeof args.title !== 'string' || !args.title.trim()) throw invalidArgs('title')
      return await daemon('/api/chapters/rename', {
        method: 'POST', body: { root, file: args.file.trim(), title: args.title.trim() }
      })
    }
  },

  /* ---------- 多局会话：list / get / new / switch / delete / 整存 ---------- */
  {
    name: 'openstory_sessions',
    title: '列多局会话',
    description: '列一个事实书下的全部推演/扮演会话（主线＋分局）与激活指针。返回 bookId/activeId/sessions。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/sessions', { query: cleanBody({ root, bookId: args.bookId }) })
    }
  },
  {
    name: 'openstory_session_get',
    title: '读会话',
    description: '读一个会话全文（可显式 sessionId；省略走 activeId）。返回 session/activeId。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/session', { query: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId }) })
    }
  },
  {
    name: 'openstory_session_new',
    title: '新建会话',
    description: '在事实书下新建一个空会话并设为激活。**会写会话盘**，调用需 confirm:create。返回 sessionId/session/activeId/sessions。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, title: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/session/manage', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, action: 'new', title: args.title })
      })
    }
  },
  {
    name: 'openstory_session_switch',
    title: '切换会话',
    description: '激活一个已存在的会话。**会改 activeId 指针**，调用需 confirm:create。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' } },
      required: ['root', 'sessionId'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.sessionId !== 'string' || !args.sessionId.trim()) throw invalidArgs('sessionId')
      return await daemon('/api/deduce/session/manage', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, action: 'switch', sessionId: args.sessionId.trim() })
      })
    }
  },
  {
    name: 'openstory_session_delete',
    title: '删除会话',
    description: '非破坏删除一个会话（挪成 .deleted，不是真删）。**最后一局不能删**；调用需 confirm:restore。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' } },
      required: ['root', 'sessionId'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.sessionId !== 'string' || !args.sessionId.trim()) throw invalidArgs('sessionId')
      return await daemon('/api/deduce/session/manage', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, action: 'delete', sessionId: args.sessionId.trim() })
      })
    }
  },
  {
    name: 'openstory_session_put',
    title: '整存会话',
    description: '用完整 session 对象覆盖一个会话（会先备份）。**会写盘**，调用需 confirm:create；日常推进优先用 turn/pending 等细粒度工具，不要把整存当补丁用。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, session: { type: 'object' } },
      required: ['root', 'session'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.session || typeof args.session !== 'object' || Array.isArray(args.session)) throw invalidArgs('session')
      return await daemon('/api/deduce/session', {
        method: 'PUT', body: cleanBody({ root, bookId: args.bookId, session: args.session })
      })
    }
  },

  /* ---------- 扮演 / 推演动作 ---------- */
  {
    name: 'openstory_roleplay_turn',
    title: '推进一回合',
    description: '推进一个扮演/推演回合：选候选 choiceId 或给自定义 customText，可 regenerate 只重写最后一拍。**会保存会话状态**，调用需 confirm:create；模型不可用返回 AGENT_NOT_CONFIGURED/上游错误，不伪造成功。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' },
        choiceId: { type: 'string' }, customText: { type: 'string' }, regenerate: { type: 'boolean' }
      },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/turn', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, choiceId: args.choiceId, customText: args.customText, regenerate: args.regenerate, params: args.params })
      })
    }
  },
  {
    name: 'openstory_roleplay_archive',
    title: '归档一章',
    description: '把当前会话的缓存区归档成扮演/归档下的 md 文件。**会写盘**，调用需 confirm:create。返回 path/words。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' }, title: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/archive', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, title: args.title })
      })
    }
  },
  {
    name: 'openstory_roleplay_export',
    title: '导出会话',
    description: '把当前会话导出成扮演/导出下的 md 文件。**会写盘**，调用需 confirm:create。返回 path/words。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' }, title: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/export', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, title: args.title })
      })
    }
  },
  {
    name: 'openstory_roleplay_promote',
    title: '节点转正文',
    description: '把一个推演节点转成正文章节（复用章节写通道，写前备份）。**会写正文**，调用需 confirm:create；不自动 absorb、不创建待确认卡。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' }, nodeId: { type: 'string' }, title: { type: 'string' } },
      required: ['root', 'nodeId'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.nodeId !== 'string' || !args.nodeId.trim()) throw invalidArgs('nodeId')
      return await daemon('/api/deduce/promote', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, nodeId: args.nodeId.trim(), title: args.title })
      })
    }
  },
  {
    name: 'openstory_roleplay_pending',
    title: '结算待确认卡',
    description: '结算一张**已存在**的待确认卡：write＝单条 upsert 进 fact（不整份替换），dismiss＝丢弃。**会写会话或事实链**，调用需 confirm:create；重复 pendingId 返回 NOT_FOUND。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' },
        pendingId: { type: 'string' }, action: { type: 'string', enum: ['write', 'dismiss'] }
      },
      required: ['root', 'pendingId'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.pendingId !== 'string' || !args.pendingId.trim()) throw invalidArgs('pendingId')
      return await daemon('/api/deduce/pending', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, pendingId: args.pendingId.trim(), action: args.action })
      })
    }
  },
  {
    name: 'openstory_roleplay_branch',
    title: '从节点开分支',
    description: '从某个节点开一个新会话分支（保留全量节点与分叉溯源）。**会写会话态**，调用需 confirm:create。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' }, fromNodeId: { type: 'string' } },
      required: ['root', 'fromNodeId'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.fromNodeId !== 'string' || !args.fromNodeId.trim()) throw invalidArgs('fromNodeId')
      return await daemon('/api/deduce/branch', {
        method: 'POST', body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, fromNodeId: args.fromNodeId.trim() })
      })
    }
  },

  /* ---------- 素材与推演生图 ---------- */
  {
    name: 'openstory_assets',
    title: '列素材',
    description: '盘点一个事实书下的扮演素材（角色/场景/BGM），返回 characters/scenes/bgm 三个数组。目录不存在是合法空态。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' } },
      required: ['root'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      return await daemon('/api/deduce/assets', { query: cleanBody({ root, bookId: args.bookId }) })
    }
  },
  {
    name: 'openstory_asset_read',
    title: '读素材',
    description: '读一个素材本体（.png/.mp3，≤16MB）。MCP 以 base64 返回 dataUrl 与 mediaType；路径越界/盘符/异扩展名/缺档均明确拒绝。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string' }, bookId: { type: 'string' }, path: { type: 'string', description: '素材相对路径，如 角色/沈岚.png' } },
      required: ['root', 'path'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.path !== 'string' || !args.path.trim()) throw invalidArgs('path')
      const query = new URLSearchParams({ root, path: args.path.trim(), ...(args.bookId ? { bookId: args.bookId } : {}) })
      const response = await fetch(`${BASE}/api/deduce/asset?${query}`).catch((cause) => {
        const err = new Error(`DAEMON_UNREACHABLE · 素材读取失败：${cause.message}`); err.code = 'DAEMON_UNREACHABLE'; throw err
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        const err = new Error(payload?.error?.message || `素材读取失败（HTTP ${response.status}）`)
        err.code = payload?.error?.code || `HTTP_${response.status}`
        throw err
      }
      const mediaType = response.headers.get('content-type') || 'application/octet-stream'
      const buffer = Buffer.from(await response.arrayBuffer())
      return {
        path: args.path.trim(), mediaType, bytes: buffer.length,
        dataUrl: `data:${mediaType};base64,${buffer.toString('base64')}`
      }
    }
  },
  {
    name: 'openstory_deduce_image',
    title: '推演生图',
    description: '为当前推演局面生成一张素材图并落到扮演/素材。**会写文件**，调用需 confirm:create；模型不可用返回 AGENT_NOT_CONFIGURED/上游错误，不伪造成功。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' },
        name: { type: 'string' }, prompt: { type: 'string' },
        size: { type: 'string' }, stylePrompt: { type: 'string' }, negative: { type: 'string' }
      },
      required: ['root', 'name', 'prompt'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.name !== 'string' || !args.name.trim()) throw invalidArgs('name')
      if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw invalidArgs('prompt')
      return await daemon('/api/deduce/image', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, name: args.name.trim(), prompt: args.prompt.trim(), size: args.size, stylePrompt: args.stylePrompt, negative: args.negative })
      })
    }
  },

  /* ---------- OS-217 clean-room 前置原语 ---------- */
  {
    name: 'openstory_asset_put',
    title: '写入素材',
    description: '把一个 base64 编码的 PNG/MP3 素材写进 扮演/<bookId>/素材/{角色,场景,bgm}。只收对应扩展名与真实文件签名，≤16MB；默认不覆盖，overwrite:true 会先把旧档备份进 .history，并记录二进制 hash 日志。**会写文件**，调用需 confirm:create。不是任意文件写通道。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' },
        path: { type: 'string', description: '素材库内相对路径，如 角色/沈岚.png' },
        dataBase64: { type: 'string', description: '素材字节的严格 base64' },
        overwrite: { type: 'boolean', description: 'true＝覆盖前备份；缺省不覆盖' }
      },
      required: ['root', 'path', 'dataBase64'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.path !== 'string' || !args.path.trim()) throw invalidArgs('path')
      if (typeof args.dataBase64 !== 'string' || !args.dataBase64.trim()) throw invalidArgs('dataBase64')
      return await daemon('/api/deduce/asset', {
        method: 'PUT',
        body: cleanBody({ root, bookId: args.bookId, path: args.path.trim(), dataBase64: args.dataBase64.trim(), overwrite: args.overwrite })
      })
    }
  },
  {
    name: 'openstory_plugins',
    title: '读插件与模块投影',
    description: '读本机/当前库的完整插件投影：plugins、modules、moduleGraph、slots、套件状态与能力报告。只读，不触发模块启停或升级。clean-room 构建后用它在 MCP 内验证模块归属与能力图。',
    inputSchema: {
      type: 'object',
      properties: { root: { type: 'string', description: '可选；带则按该库状态投影' } },
      additionalProperties: false
    },
    async run(args) {
      return await daemon('/api/plugins', { query: args.root ? { root: String(args.root).trim() } : {} })
    }
  },
  {
    name: 'openstory_roleplay_opening',
    title: '多角色扮演开场',
    description: '调用真实多角色扮演引擎生成开场（主持人＋演员，需可用模型）。会保存 roleplay 会话节点；**不是** openstory_deduce_present 的确定性推演。无模型/空回包明确失败，调用需 confirm:create。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' }, pov: { type: 'string' },
        premise: { type: 'string' }, openingDetail: { type: 'string' }, chapterLimit: { type: 'integer' }
      },
      required: ['root', 'pov'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.pov !== 'string' || !args.pov.trim()) throw invalidArgs('pov')
      return await daemon('/api/roleplay/opening', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, pov: args.pov.trim(), premise: args.premise, openingDetail: args.openingDetail, chapterLimit: args.chapterLimit, params: args.params })
      })
    }
  },
  {
    name: 'openstory_roleplay_scene_turn',
    title: '多角色扮演一回合',
    description: '调用真实多角色扮演引擎推进一回合（主持人裁决→各角色成文→收束），需要可用模型。会保存 roleplay 节点；与 openstory_roleplay_turn（/api/deduce/turn 推演）不同。无模型/空回包明确失败，调用需 confirm:create。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' }, bookId: { type: 'string' }, sessionId: { type: 'string' },
        pov: { type: 'string' }, playerAction: { type: 'string' }, premise: { type: 'string' },
        chapterLimit: { type: 'integer' }, activation: { type: 'string' }
      },
      required: ['root', 'pov', 'playerAction'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (typeof args.pov !== 'string' || !args.pov.trim()) throw invalidArgs('pov')
      if (typeof args.playerAction !== 'string' || !args.playerAction.trim()) throw invalidArgs('playerAction')
      return await daemon('/api/roleplay/turn', {
        method: 'POST',
        body: cleanBody({ root, bookId: args.bookId, sessionId: args.sessionId, pov: args.pov.trim(), playerAction: args.playerAction.trim(), premise: args.premise, chapterLimit: args.chapterLimit, activation: args.activation, params: args.params })
      })
    }
  },
  {
    name: 'openstory_ui_state',
    title: '写库界面状态',
    description: '合并写入一个库的 ui-state（模块开关、界面选择、排版等）。经宿主能力图事务校验并留备份；**会写状态文件**，调用需 confirm:create。不是绕过模块治理的任意状态写入口。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string' },
        state: { type: 'object', description: '要合并进 ui-state 的键值（不是整份替换）' }
      },
      required: ['root', 'state'], additionalProperties: false
    },
    async run(args) {
      const root = requireRoot(args)
      if (!args.state || typeof args.state !== 'object' || Array.isArray(args.state)) throw invalidArgs('state')
      return await daemon('/api/ui-state', { method: 'PUT', body: { root, state: args.state } })
    }
  },
  {
    name: 'openstory_knowledge_libraries',
    title: '列知识库',
    description: '列出跨项目知识库资产与当前激活库；源路径与凭据不返回。响应里的 shelf＝应用自带的产品知识包（按题材分包，带 docCount 与 installed），装了才搜得到。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run() { return await daemon('/api/knowledge/libraries') }
  },
  {
    name: 'openstory_knowledge_pack_install',
    title: '装产品知识包',
    description: '把应用自带的产品知识包（knowledge-packs/ 下按题材分包的套路与常识）装进本机知识库清单，装完即可检索。先用 openstory_knowledge_libraries 看 shelf 里有哪些包、哪些已装。装库会改知识库清单（走 .history 备份），必须显式 confirm:true。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '产品包 id，如 dushi-nvpin（见 shelf 列表）' },
        confirm: { type: 'boolean', description: '必须为 true——装库是动清单的写操作' }
      },
      required: ['id'], additionalProperties: false
    },
    async run(args) {
      if (!text(args.id).trim()) throw invalidArgs('id')
      return await daemon('/api/knowledge/pack/install', { method: 'POST', body: cleanBody({ id: args.id, confirm: args.confirm === true }) })
    }
  },
  {
    name: 'openstory_knowledge_search',
    title: '搜索知识库',
    description: '通过统一 KnowledgeSearchService 全局或单库检索知识库；默认全局检索所有已启用且索引新鲜的库，返回同源 hits、provenance 与逐库诊断。',
    inputSchema: {
      type: 'object',
      properties: { libraryId: { type: 'string' }, libraryIds: { type: 'array', items: { type: 'string' }, description: '全局范围限定；不能与 libraryId 同用' }, scope: { type: 'string', enum: ['global', 'active'] }, categories: { type: 'array', items: { type: 'string' } }, query: { type: 'string' }, topK: { type: 'integer' }, minScore: { type: 'number' }, budgetChars: { type: 'integer' } },
      required: ['query'], additionalProperties: false
    },
    async run(args) {
      if (!text(args.query).trim()) throw invalidArgs('query')
      return await daemon('/api/knowledge/search', { method: 'POST', body: cleanBody({ ...args, scope: args.scope ?? (args.libraryId ? 'active' : 'global') }) })
    }
  },
  {
    name: 'openstory_ask',
    title: '问知识库',
    description: '知识库问答：检索已启用且索引新鲜的库 → 组装依据 → 模型单次 → 返回【答案＋引用】。引用带库名与文档，可用 openstory_knowledge_read 打开原文。检索为空时明说没有依据，不凭模型记忆作答；知识库不可用或模型不可用回类型化错误，不返回空答案。适合需要「有出处的结论」而不是裸片段时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '所属库根；给了才把答案落草稿目录并参与缓存' },
        query: { type: 'string', description: '要问的问题' },
        libraryId: { type: 'string', description: '只问某一个库' },
        libraryIds: { type: 'array', items: { type: 'string' }, description: '限定到若干库（不能与 libraryId 同用）' },
        scope: { type: 'string', enum: ['global', 'active'], description: '默认全局' },
        categories: { type: 'array', items: { type: 'string' }, description: '按内容分类限定' }
      },
      required: ['query'], additionalProperties: false
    },
    async run(args) {
      if (!text(args.query).trim()) throw invalidArgs('query')
      // 固定 wait:true——MCP 调用方要的是答案本体，不是 jobId。
      const result = await daemon('/api/knowledge/ask', {
        method: 'POST',
        // libraryId 折进 libraryIds 由服务侧精确匹配；不要带 scope:'active'——active 分支只认活动库、会忽略 libraryIds。
        body: cleanBody({ ...args, wait: true, scope: args.scope ?? 'global' })
      })
      return result
    }
  },
  {
    name: 'openstory_knowledge_read',
    title: '读知识库文档',
    description: '按 libraryId/documentRef 读取已登记知识库源文档与反链；源文件只读。',
    inputSchema: {
      type: 'object',
      properties: { libraryId: { type: 'string' }, documentRef: { type: 'string' } },
      required: ['libraryId', 'documentRef'], additionalProperties: false
    },
    async run(args) {
      if (!args.libraryId || !args.documentRef) throw invalidArgs('libraryId/documentRef')
      return await daemon('/api/knowledge/document', { query: { libraryId: args.libraryId, documentRef: args.documentRef } })
    }
  }
]

/* ---------- 小工具 ---------- */

function invalidArgs(what) {
  const err = new Error(`缺少或非法参数：${what}`)
  err.code = 'E_INVALID_ARGS'
  return err
}
const text = (value) => String(value ?? '')

/** JSON Schema 子集：required、type、enum、additionalProperties。 */
function validateToolArgs(schema, args) {
  if (!schema || schema.type !== 'object') return []
  if (!args || typeof args !== 'object' || Array.isArray(args)) return ['arguments 必须是对象']
  const errors = []
  const valueMissing = (value) => value === undefined || value === null || value === ''
  for (const key of schema.required ?? []) if (valueMissing(args[key])) errors.push(`缺少必填参数：${key}`)
  const properties = schema.properties ?? {}
  for (const [key, spec] of Object.entries(properties)) {
    const value = args[key]
    if (value === undefined || value === null) continue
    const type = spec?.type ?? spec
    const ok = type === 'integer' ? Number.isSafeInteger(value)
      : type === 'number' ? (typeof value === 'number' && Number.isFinite(value))
      : type === 'boolean' ? typeof value === 'boolean'
      : type === 'string' ? typeof value === 'string'
      : type === 'array' ? Array.isArray(value)
      : type === 'object' ? (value && typeof value === 'object' && !Array.isArray(value))
      : true
    if (!ok) errors.push(`${key} 必须是 ${type}`)
    if (Array.isArray(spec?.enum) && !spec.enum.includes(value)) errors.push(`${key} 必须是 ${spec.enum.join('/')}`)
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) if (!(key in properties)) errors.push(`未知参数：${key}`)
  }
  return errors
}

/** 去掉 undefined/空串的 body（deduce 的可选参数都不污染请求）。 */
function cleanBody(args) {
  const body = {}
  for (const [key, value] of Object.entries(args || {})) {
    if (value !== undefined && value !== null && value !== '') body[key] = value
  }
  return body
}

/** OS-212：confirm 参数声明挂到每个工具的 inputSchema.properties——写工具调用可带
 * 作者确认级别，不再被 additionalProperties:false 的 -32602 打挂；enum 取自单一注册表，
 * 不在 mcp.mjs 手抄第二份。deduce_present 已经声明过同名字段，赋值同一份即可。 */
const CONFIRM_SCHEMA = { type: 'string', enum: [...TOOL_CONFIRM_LEVELS], description: `作者确认级别（${TOOL_CONFIRM_LEVELS.join('/')}）；写工具按注册表门槛要求，读工具可省略` }
for (const tool of tools) tool.inputSchema.properties[CONFIRM_PARAM] = CONFIRM_SCHEMA

/* OS-283 P2：创作工具的一次性调参入口——只列真有消费者的五个键，区间与 toolParams.mjs 同口径。
 * 声明成共用一份而不是四份手抄：改区间只改这里一处，MCP 客户端看到的 schema 也就跟着变。 */
const CRAFT_PARAMS_SCHEMA = {
  type: 'object',
  description: '本次调参（不落盘，只影响这一次调用）：温度决定手感——抽事实冷（0.3–0.45）、写高潮热（0.85–1.0）、常规叙述 0.7 左右。落后端时会如实回 applied（含 emulated：CLI/DSH 上温度以语义前缀近似）；越界或传了引擎钉死的键会 400，不会静默夹紧。',
  properties: {
    temperature: { type: 'number', minimum: 0, maximum: 2, description: '温度 0–2（越高越野，越低越稳）' },
    maxTokens: { type: 'integer', minimum: 64, maximum: 32000, description: '本次字数上限；引擎按窗口钉死的那几支笔不接受此键' },
    topP: { type: 'number', minimum: 0.01, maximum: 1, description: '核采样 0.01–1' },
    presencePenalty: { type: 'number', minimum: -2, maximum: 2, description: '话题新鲜度 −2–2' },
    frequencyPenalty: { type: 'number', minimum: -2, maximum: 2, description: '重复抑制 −2–2' }
  },
  additionalProperties: false
}
// 只有「有笔」的工具收这个参数：草稿、推演回合成文、扮演开场/回合。
for (const name of ['openstory_deduce_draft', 'openstory_roleplay_turn', 'openstory_roleplay_opening', 'openstory_roleplay_scene_turn']) {
  const tool = tools.find((item) => item.name === name)
  if (tool) tool.inputSchema.properties.params = CRAFT_PARAMS_SCHEMA
}

const toolsByName = new Map(tools.map((tool) => [tool.name, tool]))

/** OS-212：对外工具名注册表（只读快照）——operate skill 的 tools 声明必须来自这里。
 * 门禁/测试拿它做白名单，避免说明书声明不存在的工具或伪装成 MCP 工具的 shell/fs 直写。 */
export const MCP_TOOL_NAMES = Object.freeze(tools.map((tool) => tool.name))

/** OS-212：MCP 工具表 ↔ 安全语义注册表双向校验——fail-closed。
 * 工具多一个没分类、注册表多一个假工具、或语义形状坏，都让 MCP 进程启动失败，
 * 不允许 operate 说明书引用一个不存在/未分类的工具，也不允许 shell/fs 伪装混进来。 */
const SEMANTICS_CHECK = validateSemanticsRegistry(tools)
if (!SEMANTICS_CHECK.ok) {
  throw new Error(`MCP 工具语义注册表失配（OS-212 fail-closed）：missing=${JSON.stringify(SEMANTICS_CHECK.missing)} extra=${JSON.stringify(SEMANTICS_CHECK.extra)} malformed=${JSON.stringify(SEMANTICS_CHECK.malformed)} paramMismatch=${JSON.stringify(SEMANTICS_CHECK.paramMismatch)}`)
}
/** 供门禁/测试核对的校验结果（只读）。 */
export const MCP_SEMANTICS_CHECK = Object.freeze({ ...SEMANTICS_CHECK })

/** OS-278：引导面同样 fail-closed——描述词组、协作边、文档锚与注册表数一起校验。 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const GUIDE_DOCS = Object.fromEntries(TOOL_GUIDE_DOC_ANCHORS.map((anchor) => {
  try { return [anchor.file, readFileSync(resolve(REPO_ROOT, anchor.file), 'utf8')] }
  catch { return [anchor.file, undefined] }
}))
const GUIDE_CHECK = validateToolGuides(tools, GUIDE_DOCS)
if (!GUIDE_CHECK.ok) {
  throw new Error(`MCP 引导面契约失配（fail-closed）：phrases=${JSON.stringify(GUIDE_CHECK.missingPhrases)} edges=${JSON.stringify(GUIDE_CHECK.unknownEdgeTools)} mentions=${JSON.stringify(GUIDE_CHECK.missingEdgeMentions)} missingDocs=${JSON.stringify(GUIDE_CHECK.missingDocs)} staleDocs=${JSON.stringify(GUIDE_CHECK.staleDocAnchors)}`)
}
export const MCP_GUIDE_CHECK = Object.freeze({ ...GUIDE_CHECK })
/** 描述原文投影（只读）：供引导面契约测试反证用，不另造第二份描述真源。 */
export const MCP_TOOL_DESCRIPTIONS = Object.freeze(Object.fromEntries(tools.map((tool) => [tool.name, String(tool.description ?? '')])))

/** OS-283 P2：入参 schema 投影（只读）——测试核「某工具到底收不收 params」用，别再手抄一份。 */
export const MCP_TOOL_SCHEMAS = Object.freeze(Object.fromEntries(tools.map((tool) => [tool.name, tool.inputSchema])))

/** 工具列表的 MCP 形状（inputSchema 原样透出）。 */
function toolsForList() {
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema
  }))
}

/** 调一个工具：业务错误 → isError:true 文本（不是 -32602）。 */
async function callTool(name, args) {
  const tool = toolsByName.get(name)
  if (!tool) {
    const err = new Error(`未知工具：${name}（tools/list 看可用清单）`)
    err.code = 'E_UNKNOWN_TOOL'
    throw err
  }
  try {
    // OS-212/213：确认闸——所需级别来自 mcpToolSemantics 单一注册表。
    // · 无条件写工具（create/write/delete/reset）**每次调用都要求**满足门槛的 confirm：
    //   调用它本身就是触发写，不存在「这次不写」的分支，缺 confirm 即 fail-closed 拒绝。
    // · 条件写工具（注册表声明 effect:'read' + mutatesWhen）：只在参数命中升级时要求 confirm，
    //   未命中时按读放行——这是工单「不触发写时放行」的唯一适用情形。
    // · 所有工具都接受 confirm 实参，照声明传参不再被 additionalProperties 的 -32602 打挂。
    const callArgs = args || {}
    const base = toolSemanticsOf(name)
    const effective = semanticsForCall(name, callArgs)
    const needed = effective?.requiredConfirm
    const actual = callArgs[CONFIRM_PARAM]
    const upgraded = Boolean(base && effective && (effective.requiredConfirm !== base.requiredConfirm || effective.effect !== base.effect))
    const isUnconditionalWrite = Boolean(base && base.effect !== 'read')
    const requiresConfirm = Boolean(needed) && (isUnconditionalWrite || upgraded)
    if (requiresConfirm && !confirmSatisfies(String(actual ?? 'read'), needed)) {
      const rule = base?.mutatesWhen
      const err = new Error(upgraded && !isUnconditionalWrite
        ? `该调用触发条件写语义（${rule?.parameter ?? '参数'}=${String(rule?.equals)}），需 ${needed} 确认：${name}`
        : `该工具是写工具（${effective?.effect ?? base?.effect}），必须带 ${needed} 级 confirm 才执行：${name}`)
      err.code = 'CONFIRM_REQUIRED'
      throw err
    }
    // confirm 不是业务参数，不转发给 daemon。
    const forwarded = callArgs[CONFIRM_PARAM] === undefined ? callArgs : Object.fromEntries(Object.entries(callArgs).filter(([key]) => key !== CONFIRM_PARAM))
    const result = await tool.run(forwarded)
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false }
  } catch (error) {
    const code = error.code || 'E_TOOL_FAILED'
    return { content: [{ type: 'text', text: `${code} · ${error.message}` }], isError: true }
  }
}

/* ---------- stdio JSON-RPC 2.0 ---------- */

const SERVER_INFO = { name: 'openstory-local', version: '0.1.0' }
const INSTRUCTIONS = [
  'OpenStory 本地 MCP：小说（正文/剧本读写，写有 .history 备份）/ 世界书（Obsidian 式标签双链笔记，定位＝本项目的创作型条目管理知识库）/ 独立知识库（跨项目储备知识，openstory_knowledge_libraries/search/read）/ 建库与套件 / fact 与 exchange / 多局与推演 / 数据分析。',
  '先 openstory_libraries 拿 root；空目录用 openstory_library_create；读自由，写有备份，absorb 不开（显式动稿）。',
  '世界书只单向链小说：世界书可 [[正文/...]]，正文不要回挂世界书。',
  '技能货架用 openstory_skills_list/read 按需读取：craft 可注入 prompt；operate 是只读操作说明书，不注入、不执行代码，写操作只准调用其声明的官方 MCP 工具并按 confirm 级别经作者确认。',
  '从空目录建项目先 openstory_skills_read {name:"build-project"}：它是基于当前 tools/list 的官方构建说明书，含常用工具速查表、写红线、幂等与失败恢复。',
  '升级/迁移既有项目先 openstory_skills_read {name:"update-project"}：只读诊断→计划→作者确认→apply→状态/备份核对；只声明升级五工具，apply 需 confirm:"migrate"，禁止 shell/fs 改稿、跳过确认或自动降级。',
  '模块级使用说明见仓 docs/mcp/*.md；工具参数、确认与错误语义以 tools/list 为准。'
].join('\n')

/* OS-140 布局归一：stdio 通道装配＋就绪 banner 收成可导出的 main(argv)——本文件即入口
 * （OS-159 起仓根零垫片），文件尾 isMain 走到这里；被纯 import 时只装载工具表，
 * 不挂 stdio、不写 banner（测试/工具面不起服务）。 */
export function main(_argv = []) {
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line) handleMessage(line)
    }
  })
  process.stdin.on('end', () => process.exit(0))
  // banner 走 stderr——stdout 是协议通道，一个字都不能混
  process.stderr.write(`OpenStory MCP → stdio 已就绪（daemon: ${BASE}，工具 ${tools.length} 个）\n`)
}

function handleMessage(line) {
  let message
  try { message = JSON.parse(line) } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  if (message.jsonrpc !== '2.0') return
  const { id, method, params } = message
  // 通知（无 id）不回包
  if (id === undefined || id === null) return

  try {
    switch (method) {
      case 'initialize':
        send({
          jsonrpc: '2.0', id,
          result: {
            protocolVersion: params?.protocolVersion || '2024-11-05',
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions: INSTRUCTIONS
          }
        })
        return
      case 'notifications/initialized':
        return
      case 'ping':
        send({ jsonrpc: '2.0', id, result: {} })
        return
      case 'tools/list':
        send({ jsonrpc: '2.0', id, result: { tools: toolsForList() } })
        return
      case 'tools/call': {
        const name = String(params?.name || '')
        if (!toolsByName.has(name)) {
          send({ jsonrpc: '2.0', id, error: { code: -32601, message: `未知工具：${name}` } })
          return
        }
        // 参数形状校验：required/type/enum/additionalProperties 全部在协议层拒绝。
        const schema = toolsByName.get(name).inputSchema
        const argErrors = validateToolArgs(schema, params?.arguments)
        if (argErrors.length) {
          send({ jsonrpc: '2.0', id, error: { code: -32602, message: argErrors.join('；') } })
          return
        }
        callTool(name, params?.arguments).then((result) => send({ jsonrpc: '2.0', id, result }))
        return
      }
      default:
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `方法不存在：${method}` } })
    }
  } catch (error) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: error.message || 'Internal error' } })
  }
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

/* 直跑判定（OS-140）：node 直接执行本文件时走 main（OS-159 起这是唯一 MCP 入口）。 */
const isMain = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url
  : false

if (isMain) main(process.argv.slice(2))
