import { workbenchEntry } from '../../protocol/moduleEntry.mjs'
import { createHandlers } from './handlers.mjs'

export const activate = workbenchEntry({
  requires: [{ id: 'prose.write', min: 1 }, { id: 'prose.compose', min: 1 }, { id: 'fact.store', min: 3 }],
  pages: { chapters: { id: 'chapters', label: '正文' } },
  handlers: (context) => createHandlers({
    host: context.host,
    prose: context.resolve('prose.write', { min: 1 }),
    // OS-265：备课包能力经句柄取用（chapters 不直引 prose 内部实现）。
    compose: context.resolve('prose.compose', { min: 1 }),
    // 2026-12-02：剧本↔fact 互转并入（剧本不再是独立模块）
    factStore: context.resolve('fact.store', { min: 3 })
  })
})
