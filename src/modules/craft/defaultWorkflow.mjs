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
  description: '作者只给想法／人物名／梗，十四段自产：读者体验 → 一件具体的事 → 研究 → 人物 → 视角与信息差 → 拍表 → 首现校验 → 插叙配对 → 节奏单 → 成稿 → 计划兑现 → 可读性闸 → 爽点兑现 → 归档。形式死线只计分，五道闸可复跑，都不阻塞。',
  builtin: true,
  onError: 'stop',
  thresholds: Object.freeze({
    wordsMin: 10000,
    wordsMax: 20000,
    // OS-303：S5 分 18 节连写，小节数上限必须跟上，否则 form 分把满分稿判成 degraded。
    sectionsMin: 14,
    sectionsMax: 20,
    maxAttempts: 2,
    maxRounds: 2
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
      label: '节奏单（详略·留白·镜头）',
      score: 'none',
      // OS-306：作者在前置需求里给的文学需求（input.literary）由这一段翻成「逐拍节奏单」：
      // 哪拍陈述、哪拍留白（少写，用动作代替情绪与争辩）、哪拍深入（特写具体物象/感官/镜头）、
      // 哪拍转场（用具体物象接住切换）。比例（如 80% 陈述＋10% 留白＋10% 深入）是**意图不是阈值**：
      // 这里不设闸、不校验比例，由本段按全篇起伏分配；产物 S4.8.rhythm 逐节注进 S5。
      inject: Object.freeze([Object.freeze({
        from: 'S4.beats',
        at: 'last',
        guide: true,
        title: '待排节奏的拍表（每拍：i／function／prop／who／lines／flashback／payoff／cost）',
        fields: Object.freeze(['i', 'function', 'prop', 'who', 'lines', 'flashback', 'payoff', 'cost'])
      })]),
      prompt: '你是这篇短篇的编排：先读【作者输入】里的文学需求，再按拍表排一份**节奏单**（只管详略与镜头，不改情节）。'
        + '逐拍指定 treatment，只能取 陈述|留白|深入|转场：'
        + '陈述＝按当下直叙；留白＝少写，用动作代替情绪与争辩（写清「不写什么」和「只写什么动作」）；'
        + '深入＝特写：落到具体物象、感官、镜头（如鱼嘴张合、鱼眼白、热气），不许写「加强描写」这种空话；'
        + '转场＝写清用哪个具体物象接住时间/场景切换。'
        + '作者给的比例（如 80/10/10）是意图不是阈值：按这篇的起伏分配，留白与深入要落在真吃劲的拍上，不许平均撒。'
        + '只输出 JSON：'
        + '{"arc":"全篇节奏一句话：哪里松、哪里紧、在哪收住","voice":"叙述基调的落法（一句话）",'
        + '"beats":[{"i":1,"treatment":"陈述|留白|深入|转场","note":"这一拍怎么写：具体到物象或动作；留白拍写清不写什么、只写什么"}]}'
    }),
    Object.freeze({
      id: 'S5',
      label: '成稿（分块写）',
      score: 'craft',
      sections: 18,
      // 第 ② 层：写前取渲染契约（素材清单＋文风限值＋文学需求进提示词），写后跑复核。
      // 这一位是本文件存在的直接理由——旧编排器没有它，S5 的 craft 恒为 0。
      contract: true,
      // OS-304/G13：S3.5 的计划表要真的进分节指令——把「主角提前做完的事」在最后一节摊开。
      // 为什么是数据（inject）而不是写死在编排器里：清单从哪来、摊在哪节、拿哪几个字段都是定义的
      // 事；换条流水线（别的上游键、别的节号）改一行 JSON 就行，代码只做通用渲染。
      // OS-306：S4.8 的节奏单逐节摊（at:'each'），按本节覆盖的拍区间筛条目（by:'beat'），
      // guide:true＝写法指导（不是「必须全部摊进正文」的兑现清单）。
      inject: Object.freeze([
        Object.freeze({
          from: 'S3.5.planSteps',
          at: 'last',
          title: '计划兑现（S5.4 闸要查）',
          fields: Object.freeze(['when', 'what', 'evidence']),
          note: '每件写清是什么、物证是什么；摊不开就过不了 S5.4 计划兑现闸。'
        }),
        Object.freeze({
          from: 'S4.8.rhythm.beats',
          at: 'each',
          by: 'beat',
          guide: true,
          title: '本节节奏单',
          fields: Object.freeze(['treatment', 'note']),
          note: '按这些意图分配详略与镜头；比例是意图不是字数指标，别逐条硬凑。'
        })
      ]),
      // 提示词只给「写什么／多长／结构顺序」，**不给质量判据**（直陈句、比喻密度、段首主语归 S5.5 闸）。
      // 理由：规则写进创作指令＝让写手边写边自审，交出的是应试作文，不是文学。
      prompt: '按拍表写正文：第一人称，具体物证，克制解释。只输出正文本身（小节标记按分节指令给），不要额外说明。'
        + '双线交替：每次插叙不超过 400 字，插完必须立刻回到当下这一拍；旧账的金额与物证要写具体。'
        + '默认段落要短，一段最多两句；长句拆开。节奏单标「深入」的拍可以放长写密，标「留白」的拍只留动作与短句；全篇详略与镜头按节奏单来。'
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
      id: 'S5.5',
      label: '可读性闸（五条）',
      score: 'craft',
      // 闸段：对 S5 正文跑 v4gates.readabilityCheck 五条规则（直陈／因果／比喻密度／段首主语／人物开口）。
      gate: 'readability'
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
