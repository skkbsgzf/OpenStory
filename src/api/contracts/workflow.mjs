export const workflowEndpoints = {
  workflowStart: {
    method: 'POST',
    path: '/api/workflow/start',
    // ADR 0004：人只给「想法／人物名／梗」，其余由 agent 在受控 loop 里自产。
    // 死线只计分（form 权重 0.1），永不阻塞；硬停只有 tokenBudget／deadline／cancel。
    // resume:true 时读既有编排态续跑（跳过未变段）。
    request: {
      body: {
        root: 'string',
        bookId: 'string',
        idea: 'string',
        characters: 'array?',
        tropes: 'array?',
        genre: 'string?',
        wordsMin: 'number?',
        wordsMax: 'number?',
        maxAttempts: 'number?',
        maxRounds: 'number?',
        tokenBudget: 'number?',
        deadlineMs: 'number?',
        resume: 'boolean?'
      }
    },
    response: { ok: 'true', runId: 'string', jobId: 'string?', status: 'string', recordPath: 'string' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'WORKFLOW_RUNNING', 'MODULE_DISABLED', 'PLUGIN_DEGRADED']
  },

  workflowGet: {
    method: 'GET',
    path: '/api/workflow',
    // 读编排态：阶段/分数/产物引用/事件。没有 run 时 record:null（不报错）。
    request: { query: { root: 'string', bookId: 'string' } },
    response: { ok: 'true', record: 'object?', recordPath: 'string', interrupted: 'boolean?' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY']
  },

  workflowCancel: {
    method: 'POST',
    path: '/api/workflow/cancel',
    // 取消当前 run：job cancel + record 标 cancelled（已产产物保留）。
    request: { body: { root: 'string', bookId: 'string' } },
    response: { ok: 'true', status: 'string' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'NOT_FOUND']
  },

  workflowDefinitions: {
    method: 'GET',
    path: '/api/workflow/definitions',
    // 工作流定义是数据（openstory.workflow-def@1），不是写死在编排器里的阶段表。
    // 返回内置定义＋库内/指定目录定义，并回告落点裁决结果：storage.source
    //   library = 默认库内 <库>/.openstory/{workflows,workflow}
    //   env     = OPENSTORY_WORKFLOW_DIR 指定的独立目录
    // 落点指进代码仓一律拒（INVALID_ENTRY），不静默回退内置。
    request: { query: { root: 'string' } },
    response: {
      ok: 'true',
      definitions: 'array',
      storage: { source: 'library|env', base: 'string', definitions: 'string', runs: 'string' }
    },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY']
  }
};
