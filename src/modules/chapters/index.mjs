import { workbenchEntry } from '../../protocol/moduleEntry.mjs'
import { createHandlers } from './handlers.mjs'

export const activate = workbenchEntry({
  requires: [
    { id: 'prose.write', min: 1 },
    { id: 'prose.compose', min: 1 },
    // 文学渲染契约：把「情节」与「文学」切开，写前拿到内容锁＋文风限值。
    { id: 'prose.render', min: 1 },
    { id: 'fact.store', min: 3 }
  ],
  pages: { chapters: { id: 'chapters', label: '正文' } },
  // text.analyze 是**软依赖**：只用来把 styleId 翻成文风限值、把正文交给度量函数。
  // 不进 requires——正文工作台不该因为「文风指纹内核」被停用就整体降级；
  // 拿不到句柄时如实要求调用方直接传 styleLimits（见 handlers.proseRender）。
  handlers: (context) => {
    let textHandle = null
    try { textHandle = context.resolve('text.analyze', { min: 1 }) } catch { textHandle = null }
    return createHandlers({
      host: context.host,
      prose: context.resolve('prose.write', { min: 1 }),
      // OS-265：备课包能力经句柄取用（chapters 不直引 prose 内部实现）。
      compose: context.resolve('prose.compose', { min: 1 }),
      render: context.resolve('prose.render', { min: 1 }),
      text: textHandle,
      // 2026-12-02：剧本↔fact 互转并入（剧本不再是独立模块）
      factStore: context.resolve('fact.store', { min: 3 })
    })
  }
})
