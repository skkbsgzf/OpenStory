import { workbenchEntry } from '../../protocol/moduleEntry.mjs'
import { createHandlers } from './handlers.mjs'

export const activate = workbenchEntry({
  requires: [{ id: 'prose.write', min: 1 }],
  pages: { plan: { id: 'plan', label: '方案' } },
  handlers: (context) => createHandlers({
    host: context.host,
    prose: context.resolve('prose.write', { min: 1 })
  })
})
