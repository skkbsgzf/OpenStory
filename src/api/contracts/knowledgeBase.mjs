export const knowledgeBaseEndpoints = {
  knowledgeLibrariesGet: {
    method: 'GET', path: '/api/knowledge/libraries',
    request: { query: {} },
    // OS-282：同一响应带产品货架 `shelf`——「已登记」与「可登记」是同一个问题的两半，
    // 分成两个端点会让界面（和 Agent）必须打两次才说得清。缺省不缺字段，模块降级时可为空数组。
    response: { ok: 'true', libraries: 'array', activeLibraryId: 'string?', shelf: 'array?' },
    errors: ['KNOWLEDGE_LIBRARY_CORRUPT', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgePackInstall: {
    method: 'POST', path: '/api/knowledge/pack/install',
    request: { body: { id: 'string', confirm: 'boolean?' } },
    response: { ok: 'true', library: 'object', operationId: 'string' },
    errors: ['CONFIRM_REQUIRED', 'NOT_FOUND', 'INVALID_ENTRY', 'PATH_ESCAPE', 'PLAN_STALE', 'KNOWLEDGE_LIBRARY_CORRUPT', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeLibraryPreview: {
    method: 'POST', path: '/api/knowledge/library/preview',
    request: { body: { root: 'string', id: 'string?', name: 'string?', description: 'string?', manifest: 'string?', customization: 'object?' } },
    response: { ok: 'true', previewId: 'string', fingerprint: 'string', preview: 'object' },
    errors: ['PATH_ESCAPE', 'INVALID_ENTRY', 'NOT_FOUND', 'KNOWLEDGE_LIBRARY_CORRUPT', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeLibraryRegister: {
    method: 'POST', path: '/api/knowledge/library/register',
    request: { body: { previewId: 'string', confirm: 'boolean' } },
    response: { ok: 'true', library: 'object', operationId: 'string' },
    errors: ['CONFIRM_REQUIRED', 'PLAN_NOT_FOUND', 'PLAN_STALE', 'INVALID_ENTRY', 'KNOWLEDGE_LIBRARY_CORRUPT', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeLibraryCreate: {
    method: 'POST', path: '/api/knowledge/library/create',
    request: { body: { id: 'string', name: 'string?', root: 'string' } },
    response: { ok: 'true', library: 'object', operationId: 'string' },
    errors: ['PATH_ESCAPE', 'INVALID_ENTRY', 'NOT_FOUND', 'KNOWLEDGE_LIBRARY_CORRUPT', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeLibraryStatePut: {
    method: 'PUT', path: '/api/knowledge/library/state',
    request: { body: { libraryId: 'string', enabled: 'boolean?', activate: 'boolean?' } },
    response: { ok: 'true', library: 'object', activeLibraryId: 'string?' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'KNOWLEDGE_LIBRARY_CORRUPT', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeLibraryCustomizationPut: {
    method: 'PUT', path: '/api/knowledge/library/customization',
    request: { body: { libraryId: 'string', customization: 'object' } },
    response: { ok: 'true', library: 'object' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'KNOWLEDGE_LIBRARY_CORRUPT', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeDocumentsGet: {
    method: 'GET', path: '/api/knowledge/documents',
    request: { query: { libraryId: 'string?', categories: 'string?' } },
    response: { ok: 'true', libraryId: 'string?', documents: 'array?', tags: 'array?', contentRevision: 'string?', indexStatus: 'string?', graph: 'object?', items: 'array?', libraries: 'array?', scope: 'string?' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PATH_ESCAPE', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeDocumentGet: {
    method: 'GET', path: '/api/knowledge/document',
    request: { query: { libraryId: 'string', documentRef: 'string' } },
    response: { ok: 'true', document: 'object', backlinks: 'object' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PATH_ESCAPE', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeGraphGet: {
    method: 'GET', path: '/api/knowledge/graph',
    request: { query: { libraryId: 'string' } },
    response: { ok: 'true', graph: 'object' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PATH_ESCAPE', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeSearch: {
    method: 'POST', path: '/api/knowledge/search',
    request: { body: { libraryId: 'string?', libraryIds: 'array?', scope: 'string?', categories: 'array?', query: 'string', topK: 'integer?', minScore: 'number?', budgetChars: 'integer?' } },
    response: { ok: 'true', hits: 'array', provenance: 'object?', provider: 'string', scope: 'string', libraries: 'array' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PLUGIN_DEGRADED', 'RUNTIME_MISSING', 'RUNTIME_VERSION_MISMATCH', 'INDEX_NOT_READY', 'STALE_INDEX', 'QUERY_TIMEOUT', 'REQUEST_CANCELLED', 'RUNTIME_CRASHED', 'MODULE_DISABLED']
  },
  knowledgeIndexStatusGet: {
    method: 'GET', path: '/api/knowledge/index/status',
    request: { query: { libraryId: 'string' } },
    response: { ok: 'true', libraryId: 'string', index: 'object', contentRevision: 'string', runtime: 'object' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PATH_ESCAPE', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },
  knowledgeIndexSync: {
    method: 'POST', path: '/api/knowledge/index/sync',
    // OS-234：建索引是长任务（几十次 LLM/embedding 调用），提交到后台任务中心并立即返回 jobId；
    // 进度与结果看任务球。provider 只提供单次能力，编排归宿主任务中心。
    request: { body: { libraryId: 'string', confirm: 'boolean' } },
    response: { ok: 'true', async: 'boolean', jobId: 'string', job: 'object' },
    errors: ['CONFIRM_REQUIRED', 'NOT_FOUND', 'INVALID_ENTRY', 'PLUGIN_DEGRADED', 'RUNTIME_MISSING', 'PROVIDER_UNAVAILABLE', 'MODULE_DISABLED']
  },
  knowledgeAsk: {
    method: 'POST', path: '/api/knowledge/ask',
    // OS-264：检索 → 组装 → 模型单次 → 答案＋引用。
    // wait:true 等任务结束直接回结果（MCP 与脚本用）；缺省立即回 jobId，前端走任务球。
    // 空命中不调模型，回 noEvidence:true；检索不可用回类型化错误码，不回空答案。
    request: { body: { root: 'string?', libraryId: 'string?', libraryIds: 'array?', scope: 'string?', categories: 'array?', query: 'string', wait: 'boolean?' } },
    response: { ok: 'true', answer: 'string?', citations: 'array?', evidence: 'array?', libraries: 'array?', noEvidence: 'boolean?', diagnostics: 'array?', cached: 'boolean?', async: 'boolean?', jobId: 'string?' },
    errors: ['NOT_FOUND', 'INVALID_ENTRY', 'PLUGIN_DEGRADED', 'RUNTIME_MISSING', 'RUNTIME_VERSION_MISMATCH', 'INDEX_NOT_READY', 'STALE_INDEX', 'QUERY_TIMEOUT', 'REQUEST_CANCELLED', 'RUNTIME_CRASHED', 'PROVIDER_UNAVAILABLE', 'MODULE_DISABLED']
  },
  // OS-319d：作家书桌——读小满人格库（Markdown 为源＋旧 JSON 双读，条目自带已剥 front matter 的 body）。
  knowledgePersonaDeskGet: {
    method: 'GET', path: '/api/knowledge/persona/desk',
    request: { query: { root: 'string', id: 'string?' } },
    response: { ok: 'true', id: 'string', items: 'array', counts: 'object' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'PLUGIN_DEGRADED', 'MODULE_DISABLED']
  },
  // OS-319d：写一条读书笔记（study kind），唯一写口是 persona.store.put 能力句柄。
  knowledgePersonaNotePut: {
    method: 'POST', path: '/api/knowledge/persona/note',
    request: { body: { root: 'string', id: 'string?', title: 'string', body: 'string', kind: 'string?', tags: 'array?', from: 'array?' } },
    response: { ok: 'true', file: 'string', revision: 'integer', doc: 'object' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'PLUGIN_DEGRADED', 'MODULE_DISABLED', 'PERSONA_DOC_ID_INVALID', 'PERSONA_KIND_INVALID', 'PERSONA_OWNER_MISMATCH', 'PERSONA_WRITE_FAILED']
  }
}
