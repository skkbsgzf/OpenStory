/**
 * OpenStory API 契约——方案交付件域（归档全文 方案/<bookId>/方案.md；内部件 index.json + sections/ + batches/ + runs/）。
 * planWrite 由创作流水线经 invokeEndpoint 调用；预览/版本/恢复复用产物中心端点。
 */
export const planEndpoints = {
  planList: {
    method: 'GET',
    path: '/api/plan',
    request: { query: { root: 'string', bookId: 'string?' } },
    response: { ok: 'true', plans: 'array' },
    errors: ['NO_LIBRARY', 'PATH_ESCAPE', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },

  planWrite: {
    method: 'POST',
    path: '/api/plan/write',
    request: { body: { root: 'string', bookId: 'string', title: 'string?', runId: 'string?', params: 'object?', sections: 'array', runAppendix: 'object?' } },
    response: { ok: 'true', batchId: 'string', file: 'string', changed: 'array', added: 'array', revised: 'array', unchanged: 'array', noChange: 'boolean', runFile: 'string?', deliverable: 'string?' },
    errors: ['NO_LIBRARY', 'PATH_ESCAPE', 'INVALID_ENTRY', 'WRITE_PROTOCOL_IO_FAILED', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  }
}
