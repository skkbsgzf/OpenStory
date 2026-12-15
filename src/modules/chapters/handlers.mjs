/**
 * chapters 端点 handler（OS-194 从 src/api/handlers/chapters.mjs 归位 7 个独占端点；
 * changeLog*4 与 draftPut 是宿主共享端点，仍留 src/api/handlers/chapters.mjs）。
 *
 * 内核 prose 句柄经 activate(context) 的 context.resolve('prose.write') 注入，
 * 宿主工具经 context.host 注入；本文件只 import node:/protocol。
 *
 * OS-211 写边界：四个写真端点（chapterPut／chaptersCreate／chaptersRename／chapterDelete）
 * 一律先过 `prose.assertCarrierWrite`——只许落载体目录（正文／剧本）。`故事源/` 走 fact
 * 写协议（schema/revision/operationId），`世界书/` 走世界书专用端点（referenceNotePut），
 * `.openstory/` 归宿主写通道；MCP 与直接 HTTP 都过同一道闸（MCP 只是 daemon 的薄适配）。
 */
import { listDrafts, loadDraft } from '../../protocol/libState.mjs'
// 2026-12-02：剧本↔fact 互转并入本模块（剧本不再是独立 carrier，写进 正文/ 由内容识别）
import { factToScript, scriptToFact } from './scriptFact.mjs'

export function createHandlers({ host, prose, compose, render, text: textCap, factStore }) {
  const { apiErrors, sendError, sendJson, text, authorizeRoot, suiteValue, validateResponse } = host

  /** 写边界拦下＝INVALID_ENTRY（400），details 带允许的载体目录清单。 */
  function rejectOutsideCarrier(res, file) {
    const guarded = prose.assertCarrierWrite(file)
    if (!guarded.ok) sendError(res, guarded.code ?? apiErrors.INVALID_ENTRY, guarded.message, guarded.details)
    return guarded.ok
  }

  async function chapterGet(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const chapter = await prose.readChapter(authorized.root, request.file)
    if (!chapter.ok) return sendError(res, chapter.code, chapter.message, chapter.details)
    return sendJson(res, 200, chapter)
  }

  async function chapterPut(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    if (!rejectOutsideCarrier(res, request.file)) return null
    const written = await prose.writeChapterWithBackup(authorized.root, request.file, request.text)
    if (!written.ok) return sendError(res, written.code, written.message, written.details)
    // FACT-FIRST 规则 5：正文写入**不**隐式触发事实链重建（重建要跑模型、要花钱），
    // 但必须如实告诉调用方「这本书的事实链已落后于正文」，由 UI 决定提示还是自动重跑。
    const health = await prose.factHealth(authorized.root).catch(() => null)
    return sendJson(res, 200, {
      ok: true,
      chars: written.chars,
      savedAt: written.savedAt,
      ...(written.backup ? { backup: written.backup } : {}),
      ...(written.changeId ? { changeId: written.changeId } : {}),
      ...(written.logError ? { logError: written.logError } : {}),
      ...(health ? { factStale: health.stale, factEntries: health.entries } : {})
    })
  }

  async function chaptersGet(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const listed = await prose.listChapters(authorized.root, request.dir)
    if (!listed.ok) return sendError(res, listed.code ?? apiErrors.INVALID_ENTRY, listed.message, listed.details)
    // 大纲（正文/大纲.md）是右栏插件的文档，不进章节清单、不参与编号。
    const chapters = listed.chapters.filter((item) => !/(^|\/)大纲\.md$/u.test(item.file) && !/^正文\/大纲\//u.test(item.file))
    return sendJson(res, 200, { ok: true, chapters, ...(listed.warnings?.length ? { warnings: listed.warnings } : {}) })
  }

  async function chaptersCreate(ctx) {
    const { res, request, context, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    // OS-211：新建也受载体目录约束（dir 就是章节落点目录）。
    if (!rejectOutsideCarrier(res, `${text(request.dir).replace(/[\\/]+$/u, '')}/_.md`)) return null
    // title 缺省＝用写作套件的「新建章节默认标题」（套件停用＝无默认，createChapter 自行拒绝）
    const defaultTitle = text(request.title).trim()
      || text(await suiteValue(context.suitesDirs, context.suiteStatePath, 'writing', 'newChapterTitle', '', authorized.root))
    const created = await prose.createChapter(authorized.root, request.dir, defaultTitle)
    if (!created.ok) return sendError(res, created.code ?? apiErrors.INVALID_ENTRY, created.message, created.details)
    return sendJson(res, 200, { ok: true, chapter: created.chapter })
  }

  async function chaptersRename(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    if (!rejectOutsideCarrier(res, request.file)) return null
    const renamed = await prose.renameChapter(authorized.root, request.file, request.title)
    if (!renamed.ok) return sendError(res, renamed.code ?? apiErrors.INVALID_ENTRY, renamed.message, renamed.details)
    return sendJson(res, 200, { ok: true, chapter: renamed.chapter, ...(renamed.previousFile ? { previousFile: renamed.previousFile } : {}) })
  }

  async function chapterDelete(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    if (!rejectOutsideCarrier(res, request.file)) return null
    const deleted = await prose.deleteChapter(authorized.root, request.file)
    if (!deleted.ok) return sendError(res, deleted.code ?? apiErrors.INVALID_ENTRY, deleted.message, deleted.details)
    return sendJson(res, 200, { ok: true, backup: deleted.backup })
  }

  /**
   * OS-265：备课包 v1。能力体在 prose.compose@1；本 handler 只做授权与错误信封，
   * 不直引 prose 内部实现。
   */
  async function composeGet(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const result = await compose.compose({
      root: authorized.root,
      chapter: request.chapter,
      view: request.view,
      bookId: request.bookId
    })
    if (!result?.ok) return sendError(res, result?.code ?? apiErrors.INVALID_ENTRY, result?.message ?? '备课包生成失败', result?.details)
    return sendJson(res, 200, result)
  }

  /**
   * 文学渲染契约（prose.render@1 的 HTTP 薄适配）。作者 2026-12-11 三层里的第 ② 层：
   * 把「情节」与「文学」切开——内容锁来自事实链拍表，文风限值来自 text 的文风指纹，
   * 本 handler 只做授权、取现成限值、拼错误信封，不自己算阈值。
   * 给了 text 就顺带校验（写后）；只给 beats 就只出契约（写前）。
   */
  async function proseRender(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)

    // OS-305：mode 只能是 reference（默认，素材可改写）／lock（旧口径，纯滤镜）。写错不静默回落。
    const askedMode = text(request.mode).trim()
    if (askedMode && askedMode !== 'reference' && askedMode !== 'lock') {
      return sendError(res, apiErrors.INVALID_ENTRY, 'mode 只能是 reference（默认，素材可改写）或 lock（纯滤镜）')
    }
    // OS-306：文学需求（文字或 {brief, pacing, devices[]}）——类型不对 400；进契约提示词，不当阈值。
    const rawLiterary = request.literary
    if (rawLiterary !== undefined && rawLiterary !== null && typeof rawLiterary !== 'string'
      && (typeof rawLiterary !== 'object' || Array.isArray(rawLiterary))) {
      return sendError(res, apiErrors.INVALID_ENTRY, 'literary 只能是文字或对象 {brief, pacing, devices[]}')
    }

    let beats = Array.isArray(request.beats) ? request.beats : null
    // 没直接给拍表时，从故事源 plot 事件兜底（与备课包同源：只经 fact.store 句柄读，不另开读取口）。
    // OS-305：两种条目形状都认——OS-303 planEntries 的新 plot 条目（layer/name/prop/fact/who/lines/…）
    // 与旧夹具（type/title/summary/sequence）；物证不再恒为空（旧写法只读 summary/desc，新条目没有这两个字段）。
    if (!beats) {
      const store = factStore.createFactFileStore({ root: authorized.root })
      const listed = await store.list({})
      if (!listed?.ok && listed?.ok !== undefined) {
        return sendError(res, apiErrors.INVALID_ENTRY, listed?.error?.message ?? '故事源数据读不了', listed?.error?.details)
      }
      const entriesAll = Array.isArray(listed?.entries) ? listed.entries : []
      // OS-305：多本事实书时必须按 bookId 收窄——此前不分书，多本库会把多本书的拍混成一张拍表。
      const wantedBook = text(request.bookId).trim()
      if (!wantedBook) {
        const bookIds = [...new Set(entriesAll.map((entry) => text(entry?.bookId)).filter(Boolean))]
        if (bookIds.length > 1) {
          return sendError(res, apiErrors.INVALID_ENTRY, `库内有多本事实书（${bookIds.join('、')}）：请给 bookId，不静默合并拍表`)
        }
      }
      const entries = wantedBook
        ? entriesAll.filter((entry) => text(entry?.bookId) === wantedBook || text(entry?.provenance?.book_id) === wantedBook)
        : entriesAll
      if (wantedBook && !entries.length) {
        return sendError(res, apiErrors.INVALID_ENTRY, `故事源里没有这本书：${wantedBook}`)
      }
      beats = entries
        .filter((entry) => text(entry?.type).trim() === 'plot' || text(entry?.layer).trim() === 'plot')
        .sort((a, b) => (Number(a?.sequence ?? a?.index) || 0) - (Number(b?.sequence ?? b?.index) || 0))
        .map((entry, index) => {
          // 新条目 name＝「第 N 拍·function 文本」：去掉生成前缀还原这一拍的事件描述。
          const rawName = text(entry?.name)
          const nameFn = rawName.replace(/^第\s*\d+\s*拍[·.．]\s*/u, '')
          const factText = text(entry?.fact)
          const propSeg = factText.split(/[；;]/u).map((s) => s.trim()).find((s) => s.startsWith('物证：'))
          const beat = {
            i: Number(entry?.index ?? entry?.sequence) || index + 1,
            function: text(entry?.title) || (nameFn && nameFn !== rawName ? nameFn : '') || rawName || factText,
            prop: text(entry?.prop) || (propSeg ? propSeg.slice(3) : '') || text(entry?.summary) || text(entry?.desc),
            cost: entry?.cost ?? null
          }
          if (text(entry?.who)) beat.who = text(entry.who)
          const chars = Number(entry?.chars)
          if (Number.isFinite(chars) && chars > 0) beat.chars = chars
          if (Array.isArray(entry?.lines) && entry.lines.length) beat.lines = entry.lines
          if (entry?.flashback && typeof entry.flashback === 'object') beat.flashback = entry.flashback
          if (entry?.payoff && typeof entry.payoff === 'object') beat.payoff = entry.payoff
          if (entry?.readerCognition?.firstMention !== undefined) beat.firstMention = entry.readerCognition.firstMention === true
          return beat
        })
      if (!beats.length) {
        return sendError(res, apiErrors.INVALID_ENTRY, '故事源里没有 plot 类事件可渲染；请直接传 beats')
      }
    }

    // 文风限值：优先按 styleId 从 text 的文风指纹取（软依赖，可能没启用）；
    // 拿不到 text 时要求调用方直接给 styleLimits——不静默降级成「无限值」。
    let style = null
    const styleId = text(request.styleId).trim()
    const givenLimits = Array.isArray(request.styleLimits) ? request.styleLimits : null
    if (styleId) {
      if (!textCap) return sendError(res, apiErrors.INVALID_ENTRY, '文风指纹能力未启用（text 模块被停用）：请直接传 styleLimits，或先启用该模块')
      const limits = textCap.styleLimits(styleId)
      if (!limits.ok) return sendError(res, apiErrors.INVALID_ENTRY, limits.error)
      style = { id: styleId, label: limits.label, limits: limits.limits }
    } else if (givenLimits) {
      style = { id: 'caller', label: '调用方给定限值', limits: givenLimits }
    }

    const contract = render.buildRenderContract({
      beats,
      style,
      minPropCoverage: Number.isFinite(Number(request.minPropCoverage)) ? Number(request.minPropCoverage) : undefined,
      ...(askedMode ? { mode: askedMode } : {}),
      ...(rawLiterary !== undefined && rawLiterary !== null ? { literary: rawLiterary } : {})
    })

    // 写后校验：给了正文才算；没有度量函数时只验内容兑现并如实说明（不假装验过文风）
    let check = null
    const body = text(request.text)
    if (body.trim()) {
      check = render.checkRender({
        text: body,
        contract,
        measure: textCap ? textCap.measure : null
      })
    }

    return sendJson(res, 200, { ok: true, contract, check })
  }

  async function draftGet(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const mod = text(request.module)
    if (!mod) return sendError(res, apiErrors.INVALID_ENTRY, 'module 必填')
    const wantedId = text(request.id)
    if (wantedId) {
      const result = await loadDraft(authorized.root, mod, wantedId)
      return sendJson(res, 200, { ok: true, draft: result.draft ?? null })
    }
    const listed = await listDrafts(authorized.root, mod)
    return sendJson(res, 200, { ok: true, drafts: listed.drafts ?? [] })
  }

  async function resolveEntries(root, request) {
    if (Array.isArray(request.entries)) return { ok: true, entries: request.entries }
    const bookId = text(request.bookId).trim()
    const store = factStore.createFactFileStore({ root })
    const listed = store.list({})
    if (!listed.ok) {
      return { ok: false, code: apiErrors.INVALID_ENTRY, message: listed?.error?.message ?? '故事源数据读不了', details: listed?.error?.details }
    }
    const entries = Array.isArray(listed.entries) ? listed.entries : []
    if (!entries.length) return { ok: false, code: apiErrors.FACT_EMPTY ?? apiErrors.INVALID_ENTRY, message: '这个库还没有故事源条目' }
    if (!bookId) return { ok: true, entries }
    const scoped = entries.filter((entry) => (entry.sourceFile
      ? text(entry.sourceFile) === bookId || text(entry.bookId) === bookId
      : text(entry.bookId) === bookId))
    if (!scoped.length) {
      return { ok: false, code: apiErrors.NOT_FOUND, message: `故事源里没有这本书：${bookId}` }
    }
    return { ok: true, entries: scoped }
  }

  /** 剧本 → fact 条目骨架（不写盘）。 */
  async function scriptToFactHandler(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    if (typeof request.text !== 'string') {
      return sendError(res, apiErrors.INVALID_ENTRY, 'text 必须是剧本全文（字符串）')
    }
    let converted
    try {
      converted = await scriptToFact(request.text, {
        ...(text(request.bookId).trim() ? { bookId: text(request.bookId).trim() } : {}),
        ...(text(request.domain).trim() ? { domain: text(request.domain).trim() } : {})
      })
    } catch (error) {
      return sendError(res, apiErrors.INVALID_ENTRY, `剧本解析失败：${text(error?.message || error)}`)
    }
    const payload = {
      ok: true,
      entries: Array.isArray(converted.entries) ? converted.entries : [],
      wiki: converted.wiki ?? {},
      stats: converted.stats ?? {}
    }
    const checked = validateResponse('scriptToFact', payload)
    if (!checked.ok) return sendError(res, apiErrors.INVALID_ENTRY, '剧本互转响应形状不符合契约', { errors: checked.errors })
    return sendJson(res, 200, payload)
  }

  /** fact 条目 → 剧本文本（不写盘）。 */
  async function scriptFromFactHandler(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const resolved = await resolveEntries(authorized.root, request)
    if (!resolved.ok) return sendError(res, resolved.code, resolved.message, resolved.details)
    // 空条目不是「渲染出空剧本」而是没有可渲染的东西——如实报错，别让调用方以为成功。
    if (!resolved.entries.length) {
      return sendError(res, apiErrors.INVALID_ENTRY, '没有可渲染的 fact 条目（传 entries 或先构建故事源）', { entries: 0 })
    }
    let rendered
    try {
      rendered = factToScript(resolved.entries, request.wiki ?? null)
    } catch (error) {
      return sendError(res, apiErrors.INVALID_ENTRY, `剧本渲染失败：${text(error?.message || error)}`)
    }
    // factToScript 历史上返回 { text, stats }，也兼容直接返回字符串的实现。
    const scriptText = typeof rendered === 'string' ? rendered : text(rendered?.text)
    const stats = typeof rendered === 'string' ? {} : (rendered?.stats ?? {})
    const payload = { ok: true, text: scriptText, stats }
    const checked = validateResponse('scriptFromFact', payload)
    if (!checked.ok) return sendError(res, apiErrors.INVALID_ENTRY, '剧本渲染响应形状不符合契约', { errors: checked.errors })
    return sendJson(res, 200, payload)
  }

  return { chapterGet, chapterPut, chaptersGet, chaptersCreate, chaptersRename, chapterDelete, composeGet, proseRender, draftGet, scriptToFact: scriptToFactHandler, scriptFromFact: scriptFromFactHandler }
}
