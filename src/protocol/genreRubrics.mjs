/**
 * OS-312（AQL Phase 3）体裁 rubric 库——按体裁沉淀的「好看标准」参考。
 *
 * 数据来自 OS-310/311 的 8 例真跑主编单（每篇主编当场写出的 rubric 原话，不改写），
 * 只做「同体裁参考」：主编单仍须按本文写出 3 条专属标准，不照抄；编写/改稿/点评
 * 三方共用同一份库（工作流 S4.8、编辑点评面板、chapter-rewrite 技能）。
 * 纯数据＋纯函数、零 I/O；本文件不许 import 任何 node: 模块。
 */

export const GENRE_RUBRIC_LIBRARY = Object.freeze([
  Object.freeze({
    id: "jia-yan",
    title: "家庭伦理·强对白（家宴对账）",
    styleId: "style-wangbuliao-baiyue",
    keywords: Object.freeze(["家宴","对账","借钱","表弟","亲戚","旧账","借条"]),
    rubric: Object.freeze([
      "两笔钱各只念一次：旧账五万（二零一九年三月、择校费、借条在她手里）与新借三万，念清谁欠谁、凭证是什么、今天要给他办的事是什么；借条、收据、账本第二次出场只写人的脸和物证的位置，不重抄面额与日期。",
      "母亲每一次劝和、表弟媳每一次帮腔、她自己的每一次应答，都配一个小动作（挪账本、拨鱼刺、擦杯沿），嘴上说的与手上做的必须不一致。",
      "两箱牛奶从玄关进门到最后家宴散场始终靠着鞋柜、没拆没挪，每个出手的拍位都能看见它在原地。",
      "席间每个人只在轮到自己那一拍动一次筷；鱼的热气、凉透、鱼眼发白三个状态分给不同拍位承担。"
    ]),
    source: "OS-310 真跑主编单（jia-yan，deepseek-v4.1-flash，2033 字，2026-12-15）"
  }),
  Object.freeze({
    id: "fu-zhen",
    title: "现言·旧情对峙（复诊）",
    styleId: "style-nianshang-yinshi",
    keywords: Object.freeze(["复诊","分手","旧情","前任","专家号","缴费单","诊室"]),
    rubric: Object.freeze([
      "她每次开口前都先动一件东西（信封、缴费单、号单）——物证先亮、话后到，全篇不给她一句解释性台词。",
      "程砚的每一次松动都只落在手上和身体上（鼠标、笔尖、白大褂口袋、喉咙），不给他一句辩白、一句「当年我是为你好」，他的自欺全靠自己收不住的手暴露。",
      "账目一条条能对上：三万、住院缴费单、银行卡、旧信封，谁欠谁、凭证是什么、今天要办什么，读者合上眼能复述；同一张缴费单第二次出场只写她的手和脸，不重抄日期与面额。"
    ]),
    source: "OS-310 真跑主编单（fu-zhen，deepseek-v4.1-flash，1668 字，2026-12-15）"
  }),
  Object.freeze({
    id: "ding-hun",
    title: "婚恋·撤离式清算（订婚宴退场）",
    styleId: "style-wangbuliao-baiyue",
    keywords: Object.freeze(["订婚","退婚","婚前房","婆婆","购房合同","彩礼"]),
    rubric: Object.freeze([
      "婆婆每一次说「一家人」的甜话，都要配一个手上占取的动作（转盘、公筷夹菜、把复印件推向某人），甜话和占取同时成立",
      "三样物证只换位置不换说法：房产证复印件先上转盘，购房合同摊开，三年流水转到婆婆面前，戒指压在合同上，读者凭物件位置就知道账算到哪一步",
      "苏晚全程不辩解、不出声、没有一句狠话：每一拍只用一件具体动作回应，全篇她反驳的话为零"
    ]),
    source: "OS-310 真跑主编单（ding-hun，deepseek-v4.1-flash，1852 字，2026-12-15）"
  }),
  Object.freeze({
    id: "tuan-gou",
    title: "末世·社区清算（团购接龙）",
    styleId: "style-moshi-danmu",
    keywords: Object.freeze(["团购","封控","小区","接龙","超市小票","末世","物资"]),
    rubric: Object.freeze([
      "每个价格都两两并排：团购价与小票原价用同一品名、同一数量对齐出现、具体到角，从不笼统比价。",
      "沈棠全篇不说一句抗议或声明，她每次开口只报品名和数字；两边的分量全靠纸贴在栏上的位置来体现。",
      "群里的字与栏上的纸反向对位：每有一句群消息被撤回或刷掉，公告栏上就多一张纸，到末拍两张纸压住二维码，群里就没有人再说话。"
    ]),
    source: "OS-310 真跑主编单（tuan-gou，deepseek-v4.1-flash，974 字，2026-12-15）"
  }),
  Object.freeze({
    id: "jing-pin",
    title: "体制·记录清算（岗位竞聘）",
    styleId: "style-shangan-guanchang",
    keywords: Object.freeze(["竞聘","公示","评审","值班记录","体制","编制","评审会"]),
    rubric: Object.freeze([
      "三年值班这笔账只在评审会长桌中央被摊开一次，此前每一次出现都只增加一个平台时代的细节（装订线、签字栏的笔迹、封面边角磨白），从不提前清点内容。",
      "每一次对抗都不拍桌：她的话都短到一句，配一个手上动作（把袋子放进资料架、推到桌中央、指尖压住一页），声音轻、动作慢。",
      "每一个人的态度转弯都有一个当场看得见的触发：小赵从「下次还有机会」到答不上业务，中间必须有被追问到某一笔具体班次的那一刻，不许原地掉头。"
    ]),
    source: "OS-310 真跑主编单（jing-pin，deepseek-v4.1-flash，2204 字，2026-12-15）"
  }),
  Object.freeze({
    id: "fen-jia",
    title: "年代·嫁妆清算（分家账）",
    styleId: "style-huanqin-baofu",
    keywords: Object.freeze(["分家","陪嫁","嫁妆","缝纫机","嫂子","年代"]),
    rubric: Object.freeze([
      "每件公中家什都由大哥报一次价、落一次桌，报数只报一次，不许重复，也不许把价钱抹平成一团「一些东西」。",
      "嫂子每次施压时，都要带一个手上的动作——按机头、掀桌角、把纸扫到地上——嘴上只说一两句，狠处落在手上。",
      "桌上只出现两张纸（陪嫁单、借条）：每张纸摊开时先写纸上的位置和手，再写人；同一张纸第二次出现，只写它在哪儿和谁在看，不重抄面额、日期和内容。"
    ]),
    source: "OS-310 真跑主编单（fen-jia，deepseek-v4.1-flash，2242 字，2026-12-15）"
  }),
  Object.freeze({
    id: "lao-wu",
    title: "惊悚·旧日回响（老屋夹墙）",
    styleId: "style-yishou-micheng",
    keywords: Object.freeze(["老屋","夹墙","拆迁","作业本","惊悚","旧日"]),
    rubric: Object.freeze([
      "每拍只让一个感官当家（光的白／石灰粉的颗粒／纸的硬度／手电晃的那一下），情绪一律由动作和物象承担，全篇不出现一句直接解释心理的句子。",
      "石灰粉三变：第1拍是“这屋不该有人来过”的异物，第2拍沾上她的手套变成她自己留下的痕迹，第5拍从作业本缝里抖出来，变成父亲这三年的指纹——每一次都不复述上一次的含义。",
      "父亲的台词不超过四句，每句都配一个手上动作（扶墙／挪砖／不作声地把本子按平），他从不辩解“我没有”，也从不写“他很慌”。",
      "结尾不给总结、不给升华、不给父亲的解释；最后一笔停在两个人看着同一页字迹，把结论留给读者。"
    ]),
    source: "OS-310 真跑主编单（lao-wu，deepseek-v4.1-flash，1933 字，2026-12-15）"
  }),
  Object.freeze({
    id: "nian-hui",
    title: "职场·当众清算（年会投屏）",
    styleId: "style-wangbuliao-baiyue",
    keywords: Object.freeze(["年会","职场","投屏","排期","抢功"]),
    rubric: Object.freeze([
      "凡是抢来的东西，都只通过一个可核对的具体物证呈现（名单上的署名、排期表的日期、凌晨的提交时间），不靠人物互相指责；每一次出现都只写物证在谁手上、被放到哪里，不重抄内容。",
      "主角每次被要求「下去」「会后再聊」时，手上都还有一个没放下的动作（按杯脚、插 U 盘、把纸放到箱子上），嘴上不辩一句；她所有的话加起来不超过三句，且每句都是平叙，不带问号和火气。",
      "全篇每一次喝彩都来自别人：鼓掌的人、举杯的人、说「祝贺」的人；主角这边始终是声音的反面（没人看她、没人应她），以这一冷一热的对照取代心理描写。"
    ]),
    source: "OS-310 真跑主编单（nian-hui，deepseek-v4.1-flash，966 字，2026-12-15）"
  })
])

/**
 * 按题材/风格匹配一条体裁 rubric 参考。
 * 规则：关键词至少命中 1 个（idea＋genre＋title 里找），命中多数者胜；
 * styleId 相同只作加权（+0.5），不单独作为命中依据（多体裁共用同一文风包，单凭 style 会错配）。
 * 无命中返回 null——主编单照旧按本文写 3 条，不硬塞。
 */
export function rubricLibraryFor({ idea = '', genre = '', title = '', styleId = '' } = {}) {
  const hay = [idea, genre, title].map((v) => String(v ?? '')).join(' ').toLowerCase()
  let best = null
  let bestScore = 0
  for (const entry of GENRE_RUBRIC_LIBRARY) {
    let score = 0
    for (const keyword of entry.keywords) {
      if (hay.includes(String(keyword).toLowerCase())) score += 1
    }
    if (score === 0) continue
    if (styleId && entry.styleId === String(styleId)) score += 0.5
    if (score > bestScore) { best = entry; bestScore = score }
  }
  return best
}

/** 把一条体裁 rubric 参考压成给主编/写手/点评看的几行文字（不改原话）。 */
export function rubricLibraryDigest(entry) {
  if (!entry) return ''
  const lines = [
    '同体裁 rubric 库参考 · ' + entry.title + '（' + entry.source + '）',
    ...entry.rubric.map((item, index) => (index + 1) + ') ' + item),
    '只是启发，不是模板：请按本文写出 3 条可被正文兑现、可自查的专属标准，不照抄。'
  ]
  return lines.join('\n')
}
