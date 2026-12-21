export const workflowEndpoints = {
  workflowStart: {
    method: 'POST',
    path: '/api/workflow/start',
    // ADR 0004 + OS-320b：人只给「想法／人物名／梗」，其余由 agent 在受控 loop 里自产。
    // 不设创作阈值：字数/小节数不入参、不打分；硬停只有 tokenBudget／deadline／cancel。
    // resume:true 时读既有编排态续跑（跳过未变段）。
    request: {
      body: {
        root: 'string',
        bookId: 'string',
        idea: 'string',
        characters: 'array?',
        tropes: 'array?',
        genre: 'string?',
        // OS-306：文学需求——文字，或 {brief?, pacing?, devices?[]}。比例是意图不是阈值（由 S4.8 节奏单落实）。
        literary: 'string|object?',
        // OS-326：作者参数面板——{person:'first'|'third-limited'|'third-omniscient', seriousness/divergence/restraint/pace:0–100}。
        // 人称由起点定死，全篇不换；四个指数在运行时换算成内部 temperature（不向作者暴露），写手逐节再按拍子手法微调。
        params: 'object?',
        // OS-329：交互式分岔——作者在候选灵感里选定的方向与亲手补的细节 {label?, direction, notes?}；给了就沿它写，不再重新摆开。
        ideation: 'object?',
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
    // 读编排态：阶段产出/遵循度复核/产物引用/事件。没有 run 时 record:null（不报错）。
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
  },

  workflowDefinition: {
    method: 'GET',
    path: '/api/workflow/definition',
    // OS-301：读一份定义的全文（内置也照读）。界面编辑器靠它取「当前长什么样」，
    // 「拷一份内置当模板」也靠它——读得到才拷得出。
    request: { query: { root: 'string', id: 'string' } },
    response: { ok: 'true', id: 'string', source: 'builtin|library', definition: 'object', path: 'string?' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'NOT_FOUND']
  },

  workflowDefinitionSave: {
    method: 'POST',
    path: '/api/workflow/definitions',
    // OS-301：定义要能在界面上编辑，不再只能手放 JSON。
    // 四条规则：形状先校验（坏定义不落盘）／内置 id 一律拒（防默认被悄悄换掉）／
    // 文件名与 id 必须一致／覆盖前留 .history 备份。
    request: { body: { root: 'string', id: 'string', definition: 'object' } },
    response: { ok: 'true', id: 'string', path: 'string', replaced: 'boolean', source: 'string' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'OVERRIDE_REJECTED']
  },

  // ── OS-304 人机协同原语 ───────────────────────────────────────────────
  // 流水线现在只有「人给灵感 → 全自动」这一段；这三样是两端（Stage1 讨论／Stage3 改稿）
  // 的最小工具：提问卡、批注、冻结。数据落 `<库>/.openstory/collab/*.json`（宿主所有，
  // 不走故事源——答案与批注是过程数据，不是作品事实）。
  collabAskCreate: {
    method: 'POST',
    path: '/api/collab/asks',
    // Agent 一次问一组问题：每问带 ask（问什么）、可选 why（为什么问）／options／default。
    request: { body: { root: 'string', bookId: 'string', title: 'string?', questions: 'array' } },
    response: { ok: 'true', ask: 'object' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'PLUGIN_DEGRADED']
  },

  collabAsksGet: {
    method: 'GET',
    path: '/api/collab/asks',
    // 读提问卡：给作者看「还差哪几题没答」，也给续跑时对账。
    // status 取值 open／answered（请求契约只写 string：枚举在 handler 与 collab.mjs 词表里判）。
    request: { query: { root: 'string', bookId: 'string?', status: 'string?' } },
    response: { ok: 'true', asks: 'array' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY']
  },

  collabAnswer: {
    method: 'POST',
    path: '/api/collab/asks/answer',
    // 作者作答（可分批）。只认本卡题号；必答全答完才转 answered。
    request: { body: { root: 'string', askId: 'string', answers: 'object' } },
    response: { ok: 'true', ask: 'object' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'NOT_FOUND', 'PLUGIN_DEGRADED']
  },

  collabAnnotationsGet: {
    method: 'GET',
    path: '/api/collab/annotations',
    // 读批注：改稿只取还 open 的那些；已处理的留着当历史（不删）。
    // status 取值 open／resolved（open 含所有未 resolved 的）。
    request: { query: { root: 'string', bookId: 'string?', chapterFile: 'string?', status: 'string?' } },
    response: { ok: 'true', annotations: 'array' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY']
  },

  collabAnnotate: {
    method: 'POST',
    path: '/api/collab/annotations',
    // 作者批注：锚在具体一份正文上（chapterFile），可锚章／节／段；quote 给了会核对在不在正文里。
    // scope 取值 chapter／section／paragraph（缺省 paragraph）；kind 取值见 collab.mjs 的 ANNOTATION_KINDS。
    request: {
      body: {
        root: 'string', bookId: 'string', chapterFile: 'string',
        scope: 'string?', section: 'number?', para: 'number?',
        kind: 'string?', note: 'string', quote: 'string?', keep: 'array?'
      }
    },
    response: { ok: 'true', annotation: 'object', quoteFound: 'boolean?' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'NOT_FOUND', 'PLUGIN_DEGRADED']
  },

  collabRevise: {
    method: 'POST',
    path: '/api/collab/revise',
    // Stage3 的改稿动作：把「未处理批注 + 原文」交给模型做**最小改动**，写回走带 .history 的写协议。
    // 返回处理了几条批注、改前改后字数；模型输出明显不对（空／代码块／短一半）判 INVALID_ENTRY 不写盘。
    request: { body: { root: 'string', bookId: 'string', chapterFile: 'string', constraints: 'string?' } },
    response: { ok: 'true', chapterFile: 'string', resolved: 'number', before: 'number', after: 'number', revisionId: 'string' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'NOT_FOUND', 'PLUGIN_DEGRADED', 'PROVIDER_UNAVAILABLE']
  },

  collabFreeze: {
    method: 'POST',
    path: '/api/collab/freeze',
    // 冻结：作者认可的章／节打冻标记，后续重跑与改稿默认不许碰（要动用显式解冻）。
    // scope 取值 chapter／section（其它值由 handler 拒 INVALID_ENTRY）。
    request: { body: { root: 'string', bookId: 'string', scope: 'string', target: 'string', note: 'string?' } },
    response: { ok: 'true', freeze: 'object' },
    errors: ['NO_LIBRARY', 'INVALID_ENTRY', 'PLUGIN_DEGRADED']
  }
};
