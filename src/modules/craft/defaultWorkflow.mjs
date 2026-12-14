/**
 * 内置工作流定义：创作流水线（`craft-default`）。
 *
 * 这七段就是 ADR 0004 的 S0–S6，但**以数据形式存在**——编排器只认定义，
 * 不再把阶段与提示词写死在 `src/host/workflowRunner.mjs` 里。
 * 这样作者/agent 想换一条流水线（研究型、润色型、纯能力组合型），只要放一份 JSON，
 * 不必改代码；也修掉了「能力建好了、编排绕过它」的老毛病（S5 的 contract 位）。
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
  description: '作者只给想法／人物名／梗，七段自产：读者体验 → 一件具体的事 → 研究 → 人物 → 拍表 → 成稿 → 归档。形式死线只计分，不阻塞。',
  builtin: true,
  onError: 'stop',
  thresholds: Object.freeze({
    wordsMin: 10000,
    wordsMax: 20000,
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
      id: 'S4',
      label: '拍表（12 拍＋代价＋创新）',
      score: 'craft',
      split: 2,
      prompt: '排十二拍：每拍必须发生什么、物证、代价。至少一处不可逆代价。再指认创新落点。只输出 JSON：'
        + '{"beats":[{"i":1,"function":"这一拍必须发生什么","prop":"物证","cost":{"level":0,"event":""}}],"innovation":"本品类少见的一拍是什么"}'
    }),
    Object.freeze({
      id: 'S5',
      label: '成稿（分块写）',
      score: 'craft',
      sections: 10,
      // 第 ② 层：写前取渲染契约（内容锁＋文风限值进提示词），写后跑复核。
      // 这一位是本文件存在的直接理由——旧编排器没有它，S5 的 craft 恒为 0。
      contract: true,
      prompt: '按拍表写正文：第一人称，具体物证，克制解释。只输出正文本身（小节标记按分节指令给），不要额外说明。'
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
