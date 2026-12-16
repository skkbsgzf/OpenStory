/**
 * 内置工作流定义：创作流水线（`craft-default`）——v4 十段。
 *
 * 这十段是 v4 流程（`tmp/nvpin/创作流程v4-选题体验与可读性.md`），**以数据形式存在**：
 * 编排器只认定义，不把阶段与提示词写死在 `src/host/workflowRunner.mjs` 里。
 * 这样作者/agent 想换一条流水线（研究型、润色型、纯能力组合型），只要放一份 JSON，
 * 不必改代码；也修掉了「能力建好了、编排绕过它」的老毛病（S5 的 contract 位）。
 *
 * OS-300 补进 v4 的三段，它们形态不一样，别混：
 *   · S3.5 提示词段——主视角＋称呼映射＋信息差账本（上帝知道≠读者知道）；
 *   · S4.5／S5.5 **闸段**（`gate`）——不问模型，跑 `v4gates` 的确定性规则，所以「可复跑」。
 *
 * 纯数据零 I/O：本文件不读盘、不 import 任何模块实现。
 * 形状真源是 `src/protocol/workflowSpec.mjs`（spec／白名单／校验都在那边）。
 */

export const DEFAULT_WORKFLOW_ID = 'craft-default'

export const DEFAULT_WORKFLOW = Object.freeze({
  spec: 'openstory.workflow-def@1',
  version: 1,
  id: DEFAULT_WORKFLOW_ID,
  name: '创作流水线（默认）',
  description: '作者只给想法／人物名／梗，十三段自产：读者体验 → 一件具体的事 → 研究 → 人物 → 视角与信息差 → 拍表 → 首现校验 → 插叙配对 → 主编单 → 按单成稿 → 计划兑现 → 爽点兑现 → 归档。文艺审美与节奏全在主编段（high 思考档＋文艺技能）；写手只拿数据按主编单单点书写。形式死线只计分，可复跑，都不阻塞。',
  builtin: true,
  onError: 'stop',
  thresholds: Object.freeze({
    wordsMin: 10000,
    wordsMax: 20000,
    // OS-303：S5 分 18 节连写，小节数上限必须跟上，否则 form 分把满分稿判成 degraded。
    sectionsMin: 14,
    sectionsMax: 20,
    maxAttempts: 2,
    maxRounds: 2,
    // OS-309：作者口径「token 与时间预算不设限」，但绝不许阈值反复打回重写。
    // 预算只作极端兜底；重写只发生在解析失败/空产物，不因分数低于目标而重跑。
    tokenBudget: 480000,
    deadlineMs: 7200000
  }),
  stages: Object.freeze([
    Object.freeze({
      id: 'S0',
      label: '读者体验',
      score: 'craft',
      prompt: '你是女频短篇的策划。基于作者给的想法/人物/梗，给出读者体验规划。只输出 JSON：'
        + '{"reader":"目标读者是谁","situation":"她此刻的处境","wantsToSee":"她打开这篇想看什么","pov":"代入谁",'
        + '"readerPosition":"代入后获得什么位置","cost":"这个选择的代价","resonance":["共鸣点"],"thrill":["爽点，没有就写无"],'
        + '"tears":["泪点"],"laugh":["笑点"],"thrillScore":0,"viable":"成不成立的一句话判决","diagnosis":"诊断"}'
    }),
    Object.freeze({
      id: 'S1',
      label: '一件具体的事',
      score: 'craft',
      prompt: '写一件具体的事（不是主题），第一人称，像亲眼看到的一瞬。再写一个你真答不上来的困惑。只输出 JSON：'
        + '{"why":"我一直在想……（≥60 字，具体到场景/动作）","confusion":"一个非修辞的困惑（≥10 字）","wantsToUnderstand":["要弄清的问题"],'
        + '"provenance":"user-input|knowledge|genre-pack（依据来源，不许伪造亲历）"}'
    }),
    Object.freeze({
      id: 'S2',
      label: '研究（细节＋同类）',
      score: 'craft',
      prompt: '基于上面的关切做研究，给出可核对的生活细节与同类作品。只输出 JSON：'
        + '{"lifeDetails":[{"detail":"具体细节（≥12 字，不许概括词）","where":"出处（谁说的/在哪看到）","kind":"life|process|corpus"}],'
        + '"works":[{"title":"同类作品","good":"好在哪","bad":"缺在哪"}]}'
    }),
    Object.freeze({
      id: 'S3',
      label: '人物（selfLie／hisLogic）',
      score: 'craft',
      prompt: '定人物。主角必须有一件自我欺骗；对手必须有站得住的逻辑。只输出 JSON：'
        + '{"cast":[{"name":"姓名","selfLie":"主角对自己的谎言"}],"antagonist":{"name":"对手","hisLogic":"他为什么真心觉得自己没错"},'
        + '"relations":[{"from":"谁","to":"谁","type":"关系"}]}'
    }),
    Object.freeze({
      id: 'S3.5',
      label: '视角与信息差（称呼映射＋账本）',
      score: 'craft',
      prompt: '把"上帝知道的事"翻译成"读者能知道的事"。三件东西缺一不可：'
        + '① 主视角是谁、他/她的位置与盲区；② 称呼映射表——每个人物在正文里第一次出现时读者看到的叫法；'
        + '③ 信息差账本——哪一拍谁还不知道什么。诡计要写清埋在哪一拍、兑现在哪一拍。只输出 JSON：'
        + '{"pov":{"who":"主视角是谁","position":"他/她站在什么位置","blindSpot":"他/她看不见什么"},'
        + '"addressMap":{"姓名":["正文里读者看到的称呼1","称呼2"]},'
        + '"infoGap":[{"beat":1,"who":"谁","what":"这一拍他/她还不知道什么（≥12 字）"}],'
        + '"tricks":[{"name":"诡计","setupBeat":1,"payBeat":9}],'
        // OS-303：主角「提前做完的事」必须是表——理智隐忍不是人设，是一堆已经做完的动作。
        + '"planSteps":[{"when":"什么时候做的（小时候／三年前／上周）","what":"提前做完了哪一件事",'
        + '"evidence":"能证明这件事的东西（单据／记录／物证）","landedAt":"正文里打算在哪一节摊开"}]}'
    }),
    Object.freeze({
      id: 'S4',
      label: '拍表（12 拍＋代价＋创新）',
      score: 'craft',
      // OS-303：每拍多了 flashback／payoff 两组字段，单发输出几乎翻倍——分 2 节时实测撞 provider
      // 的 120s 短任务上限（`PROVIDER_SHORT_TASK_LIMIT_MS`，aborted）。分 3 节＝每发只排 4 拍。
      split: 3,
      prompt: '排十二拍：每拍必须发生什么、物证、代价。至少一处不可逆代价。再指认创新落点。'
        // OS-303：三条内容口径——旧账要成对、计划要落地、爽点要付账。
        + '旧账（插叙）要带金额与物证，且每一次旧账在它之后都必须有一次回击；'
        + '至少三拍写清对手失去了什么、主角怎么全身而退。只输出 JSON：'
        + '{"beats":[{"i":1,"function":"这一拍必须发生什么","prop":"物证","cost":{"level":0,"event":""},'
        + '"flashback":{"debt":"旧账是什么","amount":"金额或数量","prop":"能拿出来的物证"},'
        + '"payoff":{"kind":"回击方式","loss":"对手失去什么","exit":"主角怎么全身而退"}}],'
        + '"innovation":"本品类少见的一拍是什么"}'
    }),
    Object.freeze({
      id: 'S4.5',
      label: '首现校验（闸）',
      score: 'craft',
      // 闸段：不问模型。跑 v4gates.firstMentionReport——读者第一次遇到每个实体能不能认出。
      // 交给模型自检等于没有闸，它永远说读者能看懂。
      gate: 'firstMention'
    }),
    Object.freeze({
      id: 'S4.6',
      label: '插叙配对（闸）',
      score: 'craft',
      // 闸段：不问模型。每条旧账都要有金额与物证，且它之后必须有一次回击（v4「铺垫不能白铺垫」）。
      gate: 'flashbackPaired'
    }),
    Object.freeze({
      id: 'S4.8',
      label: '主编单（审美·详略·镜头·上下文）',
      score: 'none',
      // OS-308 蓝图：所有文艺审美质量与艺术家气质集中在主编段——高思考档、
      // 注入文艺编排技能与文风参考，读全量上游产物，输出逐拍主编单。
      // 写手（S5）只执行主编单，不再接收文学需求原文或文风限值，避免前后打架。
      // 输出 S4.8.rhythm = {arc, voice, plan:{shape, beats:[{i,share,mood,transition,close,blank}], exit}, rubric, motifs, beats:[{i,treatment,feel,purpose,note,context}]}。
      // OS-316：先谋篇（plan）过艺术自审，再落逐拍 detail；计划骨架来自 rhythm-design，白描/留白正例来自 plain-painting。
      // 分 4 发排拍（每发 3 拍）：带 high 思考档＋逐拍四字段，单发 12 拍会撞 provider 120s 上限。
      role: 'editor',
      thinkingEffort: 'high',
      context: 'full',
      split: 4,
      skills: Object.freeze([
        'editor-in-chief',
        'rhythm-design',
        'plain-painting',
        'storyboard-craft',
        'fanqie-pattern-playbook',
        'reader-needs-ironrules'
      ]),
      prompt: '你是这篇短篇的**主编**：所有文艺审美、叙述气质与节奏编排都在你这一步定；写手只按你的单干活。'
        + '先通读【前序全部产物】（读者体验、人物、主视角与信息差账本、计划表、拍表）与【作者输入】里的文学需求；'
        + '技能与文风包只作审美参考，不是数值指标。'
        + '**谋定而后动（OS-316）：先谋篇、过艺术自审，再落逐拍 detail。**'
        + '在写任何一拍的写法之前，先给全篇谋篇单 `plan`——它是节奏设计图（心法见 rhythm-design）：'
        + '`shape`＝全篇节奏骨架 2–4 句（分几口气、哪里松哪里紧、在哪收住）；'
        + '`plan.beats` 与拍一一对应（每发只给本区间的拍）：'
        + '`share`＝这一拍占全文的份量（如「约两成，开篇铺底」；按起伏分、不平均——作者要的留白比例是意图不是配额）；'
        + '`mood`＝这一拍的情绪（一个词或半句，连起来要是一条有起落的线）；'
        + '`transition`＝这一拍怎么进、怎么出（手法＋具体载体：物象承接／动作接／声音接／场景直切／时间跳切／突发事件／意识流／蒙太奇；不做转场就写「并进下一拍」）；'
        + '`close`＝这一拍收在哪一个动作/实物/声音上、哪一句是「这页翻过」的信号；'
        + '`blank`＝这一拍哪里故意不写（留白落点）；'
        + '`exit`＝退场与收束（前面用过的物象从哪一拍起退场、全篇最后停在哪一个动作/物象上，停完不再回头盘点）。'
        + '写完 `plan` 先按艺术自审四问过一遍（松紧有没有交替？每个转场有没有可见的记号？每个收束是不是落在动作/实物/声音上？留白有没有落点？）——不过就先改 `plan`，过了再把 `plan` 展开成逐拍 beats 的 detail。'
        + '只排给定区间的拍（i 用真实拍号），逐拍给出五件东西（在 plan 过审之后）：'
        + '① treatment 只能取 陈述|留白|深入|转场；'
        + '② purpose＝**塑造意义**：这一拍在全局、人物关系或读者认知上要达成什么（为什么这样写）；'
        + '③ note＝**写法指令**：落到具体物象、动作、镜头、语气；长句/白描/留白/转场按塑造意图决定，不平均、不凑比例、不拆句；'
        + '④ context＝**上下文配合**：承接前拍什么、给后拍留什么钩子、信息差与人物态度在此拍怎么落地；'
        + '⑤ feel＝**情绪落点**：读者在这一拍该被戳到哪种具体感受（如憋屈／难堪／松动／解气／心口一紧／余味），以及这份感受落在哪个物象或动作上；**克制≠无温**——不许直说心理或抒情，但也不许把感受删干（不许写「不写情绪」）。'
        + '每一拍都要兑现 `plan` 里那一格的 transition／close／blank；上一拍已经收住或翻篇的事，后一拍不再回头点名或盘点（物象该退场就退场；余味是读者自己回头，不是人物把桌上的东西再数一遍）。'
        + '任何特殊描写（长描写、白描、留白、转场）都必须写清其所以然与上下文配合，不能单句漂亮却与全局脱节；要用白描/留白时，回看 plain-painting 的正例找手感（先远后近、只用可核对的事实、最重的事用最轻一句收住），写清这一处借哪种手感，不写成禁令清单。'
        + '计划表（主角提前做完的事）与信息差账本必须落进相应拍的 purpose/context/note，最后一节要能摊开计划表（S5.4 闸要查）。'
        + '凡对账、算钱、旧账翻案，note 必须交代清账目关系：谁欠谁、每笔多少、凭证是什么、今天要办的新事是什么——多笔金额不许混成一团让读者算不清；'
        + '同一张凭证（借条／收据／账本）第二次出场只写人物反应与物证位置，不重抄面额、日期与内容；劝和／反水方改口前必须有一拍可见触发（看到凭证、被追问或桌上动作），不许原地忽然转弯；'
        + '物证（账本、借条、收据、牛奶箱等）每拍的位置与移动要接得上（门口就是门口、桌边就是桌边），不许同段瞬移。'
        + '全篇一个口径（OS-315）：同一笔账的「谁垫付／谁欠／还给谁／多少／凭证」与「今天办什么、明天办什么」，每一拍的 note/context/rubric 必须是同一个说法，后一拍不许把前一拍已写的结果推翻（前拍写「鱼肉夹进碗里」，后拍不能写「鱼腹还空着」）；'
        + 'note/context 里不许出现 S3 人物表之外的具名人物（需要群像就写「亲戚」「有人」）；note 里抛出的悬念人物（背影、守候者之类）必须在后一拍交代或回收，不许悬空；'
        + 'note 要主动避开「机器写的」指纹（OS-314 去 AI 味）：套词/套喻（仿佛、空气凝固、命运的齿轮、嘴角勾起一抹）、对称连接与排比（不仅……而且、不是……而是、三连排比）、段末/文末升华（人性的……／时代的缩影）、每句一样长或每段一样多（全篇一个速度）——要的是具体动作、物象与人话，不是辞藻。'
        + '全篇的 arc/voice 各一句；rubric＝**本文专属好看标准 3 条**（具体到可被正文兑现、可自查，如「每道菜只被让一次」「每次劝和都配一个手上动作」，不要写「文笔好」这类空话；也不许写成「每隔一拍镜头扫过××」这种逼写手把同一物象反复打卡的指令）；'
        + 'motifs＝**要回响的物象** 2–4 个（item 写物象，turn 写它每次出现时含义/情绪怎么变、哪一拍起退场）。'
        + '只输出 JSON：'
        + '{"arc":"全篇节奏一句话：哪里松、哪里紧、在哪收住","voice":"叙述基调的落法（一句话）",'
        + '"plan":{"shape":"全篇节奏骨架 2–4 句：分几口气、哪里松哪里紧、在哪收住",'
        + '"beats":[{"i":1,"share":"这一拍占全文的份量（如：约两成，开篇铺底）","mood":"这一拍的情绪（一个词或半句）","transition":"怎么进、怎么出：手法＋具体载体（物象/动作/声音/场景直切/时间跳切/意识流/蒙太奇）","close":"收在哪一个动作/实物/声音上、哪一句是翻篇信号","blank":"这一拍故意不写什么（留白落点）"}],'
        + '"exit":"退场与收束：哪些物象从哪一拍起退场、全篇最后停在哪，停完不再回头盘点"},'
        + '"rubric":["本文专属好看标准1","标准2","标准3"],'
        + '"motifs":[{"item":"要回响的物象","turn":"第一次出现是什么，后面每次怎么变，哪一拍起退场"}],'
        + '"beats":[{"i":1,"treatment":"陈述|留白|深入|转场","feel":"读者该被戳到的感受＋落在哪个物象/动作","purpose":"此拍的塑造意义","note":"此拍的具体写法","context":"与上下文如何配合"}]}'
    }),
    Object.freeze({
      id: 'S5',
      label: '成稿（写手 Agent 按主编单写作）',
      score: 'craft',
      sections: 18,
      // OS-308 返工：写手是主编派出的 subagent——人设是精通文字、擅长讲故事的大师，
      // 收到的委派只是「写第几节/覆盖哪几拍/字数量级」，素材/前文/文风由它自己用工具取，
      // 写完用 check_draft 自检改稿。contract 仍保留作写后读数，不进提示词。
      role: 'writer',
      order: 'S4.8.rhythm',
      // OS-314：去 AI 味从「写手按需读的技法」升级为写手默认挂载技能（de-ai-writing 清单全文进写手系统提示），
      // 与改稿回执里的去 AI 味自检读数、主编回批的第 ⑤ 类硬伤（机器味指纹）配套成显式步骤。
      // OS-316：白描/留白/共鸣的正例教学随写手常驻（plain-painting）；改稿轮与主编回批都会用到。
      skills: Object.freeze(['story-master-writer', 'artistic-revision', 'de-ai-writing', 'plain-painting']),
      // OS-309：AQL 的「迭代」——草稿交回后运行时给一次改稿回执（读数＋rubric），
      // 写手在同一会话里改一轮语言质感；思考预算放在改稿轮（high）。只改一轮，不因读数反复打回。
      revise: Object.freeze({ rounds: 1, effort: 'high' }),
      // OS-310：主编读稿回批（AQL 的「评判→迭代」闭环）——写手自改后主编读整节，
      // 最多 3 条可定位的定点意见；写手只改那几处。无意见就不动，绝不因批注再打回。
      review: Object.freeze({ annotations: 3, effort: 'high' }),
      contract: true,
      prompt: '你是主编派来的写手 Agent：人设是精通文字、擅长讲故事的小说大师。用工具自己取主编单、拍表、事实、前文与文风参考，写草稿后用 check_draft 自检（lint、repeat.crossSection 非空必须改）；随后运行时会给你一轮改稿回执（含重复读数与去 AI 味自检），按它把最干的两三处改成真正发生的场景，并对照 de-ai-writing 清单把套词套喻、对称排比、段末升华与每句一个速度改成具体动作、物象或人话（等量改写不改事实、不靠加写；不重复前文动作，不把 rubric 名词反复打卡）；交稿后主编还会读稿回批至多三条定点意见，只按批注改那几处；按主编单的塑造意义与写法写准这一章，不自行改戏；白描/留白找手感回看 plain-painting 的正例（只给可核对的事实、最重的事用最轻一句收住），翻篇后不再回头点前面的物象。只交正文本身（第一行小节号按分节指令），不要解释。'
    }),
    Object.freeze({
      id: 'S5.4',
      label: '计划兑现（闸）',
      score: 'craft',
      // 闸段：主角提前做完的事必须都在正文露面，至少三件在高潮那节摊开。
      // 只能排在成稿之后——它读的是正文，不是拍表。
      gate: 'planLanded'
    }),
    Object.freeze({
      id: 'S5.6',
      label: '爽点兑现（闸）',
      score: 'craft',
      // 闸段：高潮那拍必须写清对手失去什么（loss）与主角怎么全身而退（exit）。
      gate: 'payoffLanded'
    }),
    Object.freeze({
      id: 'S6',
      label: '归档记分',
      score: 'craft',
      prompt: '只输出 JSON：{"archive":"一句话归档说明","craft":["品类覆盖"],"design":["设计"],"novelty":["新意"]}'
    })
  ])
})

/** 内置定义清单（宿主列举时与库内定义合并）。 */
export const BUILTIN_WORKFLOWS = Object.freeze([DEFAULT_WORKFLOW])
