import * as chapters from './chapters.mjs'
import * as chapterWrite from './chapterWrite.mjs'
import * as composeKit from './compose.mjs'
import * as guard from './factGuard.mjs'
import * as render from './render.mjs'

export const proseCapability = Object.freeze({
  'prose.write': Object.freeze({
    // OS-195b：FACT-FIRST 写前守卫归 prose.write——读事实经 fact.store/fact.pack 句柄。
    CONTEXT_SOURCE: guard.CONTEXT_SOURCE,
    factHealth: guard.factHealth,
    loadFactContext: guard.loadFactContext,
    loadFactDerived: guard.loadFactDerived,
    buildFactPackView: guard.buildFactPackView,
    PROSE_DIRECT_READS: guard.PROSE_DIRECT_READS,
    allowProseDirectRead: guard.allowProseDirectRead,
    resetProseAudit: guard.resetProseAudit,
    setFactGuardHandles: guard.setFactGuardHandles,
    sanitizeChapterTitle: chapters.sanitizeChapterTitle,
    parseChapterName: chapters.parseChapterName,
    chapterFileName: chapters.chapterFileName,
    readChapter: chapters.readChapter,
    listChapters: chapters.listChapters,
    nextChapterNumber: chapters.nextChapterNumber,
    createChapter: chapters.createChapter,
    renameChapter: chapters.renameChapter,
    deleteChapter: chapters.deleteChapter,
    historyBackupPath: chapterWrite.historyBackupPath,
    // OS-211：写边界判定（载体目录白名单）——章节端点与宿主回写共用同一份口径。
    CARRIER_WRITE_DIRS: chapterWrite.CARRIER_WRITE_DIRS,
    assertCarrierWrite: chapterWrite.assertCarrierWrite,
    assertGuardedTextWrite: chapterWrite.assertGuardedTextWrite,
    HISTORY_KEEP_DEFAULT: chapterWrite.HISTORY_KEEP_DEFAULT,
    resolveHistoryKeepPerFile: chapterWrite.resolveHistoryKeepPerFile,
    pruneHistoryBackups: chapterWrite.pruneHistoryBackups,
    mapWriteErrorCode: chapterWrite.mapWriteErrorCode,
    moduleOfPath: chapterWrite.moduleOfPath,
    writeChapterWithBackup: chapterWrite.writeChapterWithBackup
  }),
  // OS-265：备课包 v1（大纲格＋世界书格＋前情格）——写第 N 章前的有界上下文。
  'prose.compose': Object.freeze({
    compose: composeKit.compose,
    COMPOSE_BUDGET: composeKit.COMPOSE_BUDGET,
    outlineFileOf: composeKit.outlineFileOf,
    outlineSectionOf: composeKit.outlineSectionOf,
    selectWorldbook: composeKit.selectWorldbook,
    // OS-270：知识格概念抽取/问生成的确定性规则对外暴露，测试逐字钉死「问什么」。
    extractKnowledgeConcepts: composeKit.extractKnowledgeConcepts,
    buildKnowledgeQuestions: composeKit.buildKnowledgeQuestions,
    // P1-1：世界书纯函数投影对外暴露，测试拿它跟 referenceStore 逐字对照防语义漂移。
    maskCodeLocal: composeKit.maskCodeLocal,
    extractInlineTagsLocal: composeKit.extractInlineTagsLocal,
    extractWikiLinksLocal: composeKit.extractWikiLinksLocal
  }),
  // OS-2xx：文学渲染契约（作者 2026-12-11 三层里的第 ② 层）；OS-305 起素材是参考不是锁：
  // `mode:'reference'`（默认，素材可改写）／`mode:'lock'`（旧口径，纯滤镜只换皮）。
  // 文风限值由调用方注入，渲染器只负责语言；content.materials 是素材，content.locked 是兼容别名。
  'prose.render': Object.freeze({
    RENDER_VERSION: render.RENDER_VERSION,
    RENDER_JUDGMENT: render.RENDER_JUDGMENT,
    RENDER_MODES: render.RENDER_MODES,
    RENDER_MODE_DEFAULT: render.RENDER_MODE_DEFAULT,
    buildRenderContract: render.buildRenderContract,
    checkRender: render.checkRender
  })
})

export async function activate(context) {
  context.resolve('base.write', { min: 1 })
  context.resolve('base.naming', { min: 1 })
  // OS-195b：内核之间只经句柄——装载期把 fact.store/fact.pack 注入写前守卫。
  const store = context.resolve('fact.store', { min: 3 })
  const pack = context.resolve('fact.pack', { min: 1 })
  guard.setFactGuardHandles({ store, pack })
  // OS-265：备课包读前情/op 兜底也要事实链——同一 fact.store 句柄注入 compose。
  // OS-270（隐藏缺口 2）：知识格问知识库走底座端点分派，不 import knowledge-base 内部；
  // 宿主工具袋的 invokeEndpoint 就是 handlerFor('knowledgeAsk', root) 的唯一生产入口。
  const invoke = typeof context.host?.invokeEndpoint === 'function' ? context.host.invokeEndpoint : null
  const ask = invoke
    ? (root, request) => invoke('knowledgeAsk', root, { ...request, wait: true }, context.host.env)
    : null
  composeKit.setComposeHandles({ store, ask })
  return { capabilities: proseCapability }
}
