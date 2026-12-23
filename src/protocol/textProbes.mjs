/**
 * OS-312（AQL Phase 3）：质感读数（texture probes）与 rubric 粗覆盖的共享真源。
 *
 * 为什么住在 `src/protocol/`：同一套 probes/rubric 要同时给三处用——
 * ① 创作工作流（写手改稿回执/主编单/透明包，经 `src/host/workflowAgents.mjs` 转供）；
 * ② 文本分析引擎与编辑点评面板（`src/modules/text/analysis.mjs` → `public/analysisModules.mjs`）；
 * ③ chapter-rewrite 技能（改稿前后自检口径）。
 * 三处必须同一份算法，否则「工作流里判过的稿，点评面板看到的是另一套数」。
 * 纯函数、零 I/O、零状态；本文件不许 import 任何 `node:` 模块。
 *
 * 读数口径（来自 OS-309，只观察不设闸）：
 *   · EQ-Bench CW v3 的 Imagery & Descriptive / Emotionally Engaging / Elegant Prose，
 *     以及负向项 Tell-Don't-Show、Purple Prose、Overwrought；
 *   · Antislop 的 AI 套词/套喻密度；
 *   · Humanizer 2.1.1 的 soulless 症状（句长整齐、没有态度）与直陈情绪。
 * 读数全部是中性描述（对话占比、感官通道、句长波动、套词/直陈命中），
 * 不返回「通过/失败」——上一轮 lint 把段均从 22 撑到 51 的教训：指标一旦当闸就会被凑。
 */

function str(value) {
  return value === undefined || value === null ? '' : String(value)
}

/** 一段正文的落笔形态：总字数、段落数、各段字数（去空白）、段均。 */
export function paragraphStats(input) {
  const body = str(input).replace(/^\s*\d+、\s*/u, '').trim()
  const paras = body ? body.split(/\n{2,}/).map((p) => p.replace(/\s/gu, '')).filter(Boolean) : []
  const chars = body.replace(/\s/gu, '').length
  return { chars, paras: paras.map((p) => p.length), avgPara: paras.length ? Math.round((chars / paras.length) * 10) / 10 : 0 }
}

export const TEXTURE_LEXICON = Object.freeze({
  visual: '看见|看到|望见|盯着|瞥|瞪|眯|瞧|扫了一眼|目光|眼神|光亮|亮|暗|影子|颜色|白气|热气|红色|白色|灰色|黑色|蓝色|绿色|黄色|发白|发红|发青|灯光|阳光|月光|白|红|黄|蓝|绿|灰|黑',
  auditory: '听见|听到|声响|声音|响声|响|安静|静得|喊|叫道|问|答|说|嘟囔|叹气|咳|脚步|敲门|拍|摔|啪|咚|嘶|嗡|铃|声',
  tactile: '凉|冷|烫|热|温|暖|硬|软|湿|干|粗糙|黏|滑|麻|疼|痛|酸|沉|重|轻|攥|捏|握|摸|擦|推|压|拍|蹭|靠|端|拨|按|拉|扯|扶|碰|抓|拎|提|递|接|放|搁|停|停住',
  smell: '气味|味道|香|腥|臭|烟味|酒气|霉|酸味|焦味|泥土味|油烟',
  taste: '咸|甜|苦|辣|涩|鲜|酸|嚼|咽|尝|喝茶|喝酒|入口'
})

export const SLOP_PHRASES = Object.freeze([
  '仿佛', '似乎', '宛如', '犹如', '不禁', '命运的齿轮', '空气仿佛凝固', '空气中弥漫', '涌上心头',
  '嘴角勾起', '一抹', '深邃', '眸光', '下意识', '小心翼翼地', '内心深处', '心底最柔软',
  '仿佛在诉说着', '诉说着', '见证了', '诠释了', '在这一刻', '与此同时', '综上所述', '总而言之',
  '赋能', '闭环', '维度', '底层逻辑', '救赎', '治愈', '烟火气', '岁月的痕迹', '时间仿佛静止'
])

export const TELL_PHRASES = Object.freeze([
  '心里一松', '心里一紧', '心中一紧', '心中一暖', '感到', '觉得', '意识到', '明白过来',
  '心里想', '心中暗想', '暗想', '心想', '不禁感到', '只觉得', '心里清楚', '她知道', '他知道', '她明白', '他明白'
])

function countOccurrences(haystack, needle) {
  if (!needle) return 0
  let count = 0
  let from = 0
  while (true) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    count += 1
    from = at + needle.length
  }
  return count
}

export function textureProbes(input) {
  const body = str(input).replace(/^\s*\d+、\s*/u, '').trim()
  const plain = body.replace(/\s/gu, '')
  const chars = plain.length
  const para = paragraphStats(body)
  const channels = {}
  const matched = {}
  for (const [key, source] of Object.entries(TEXTURE_LEXICON)) {
    const re = new RegExp(source, 'gu')
    const hits = body.match(re) || []
    matched[key] = hits.length
    if (hits.length > 0) channels[key] = hits.length
  }
  const sensoryTotal = Object.values(matched).reduce((sum, n) => sum + n, 0)
  const quoteBlocks = [...body.matchAll(/[“"]([^”"]*)[”"]|「([^」]*)」/gu)]
  const quoteChars = quoteBlocks.reduce((sum, m) => sum + (m[1] || m[2] || '').replace(/\s/gu, '').length, 0)
  const dialogueCharRatio = chars ? +(quoteChars / chars).toFixed(3) : 0
  const sentences = body.split(/[。！？!?…]+/u).map((s) => s.replace(/[\s“”"'「」]/gu, '')).filter(Boolean)
  const lengths = sentences.map((s) => s.length)
  const mean = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0
  const variance = lengths.length ? lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length : 0
  const shortRatio = lengths.length ? +(lengths.filter((n) => n <= 15).length / lengths.length).toFixed(3) : 0
  const slopHits = SLOP_PHRASES.map((word) => ({ word, count: countOccurrences(body, word) })).filter((row) => row.count > 0)
  const slopTotal = slopHits.reduce((sum, row) => sum + row.count, 0)
  const tellHits = TELL_PHRASES.map((word) => ({ word, count: countOccurrences(body, word) })).filter((row) => row.count > 0)
  const tellTotal = tellHits.reduce((sum, row) => sum + row.count, 0)
  const per1000 = (n) => (chars ? +((n / chars) * 1000).toFixed(1) : 0)
  const observations = []
  const channelCount = Object.keys(channels).length
  if (chars >= 120 && dialogueCharRatio < 0.04) {
    observations.push('对白几乎缺席（引号内文字占比 ' + Math.round(dialogueCharRatio * 100) + '%）——若此拍有人物开口，检查是否把话写成了转述')
  }
  if (chars >= 200 && channelCount <= 1) {
    observations.push('感官只落在' + (channelCount ? '「' + Object.keys(channels).map((k) => ({ visual: '视觉', auditory: '听觉', tactile: '触觉', smell: '嗅觉', taste: '味觉' }[k])).join('、') + '」' : '无') + '一途——若此拍需要读者在场，可给关键物象补一层触觉/气味/温度')
  }
  if (slopTotal > 0) {
    observations.push('套词/套喻命中 ' + slopTotal + ' 次：' + slopHits.slice(0, 5).map((r) => r.word + '×' + r.count).join('、'))
  }
  if (tellTotal >= 2) {
    observations.push('直陈心理/判断句 ' + tellTotal + ' 处：' + tellHits.slice(0, 5).map((r) => r.word + '×' + r.count).join('、') + '——若能落到动作/物象更有余味')
  }
  if (lengths.length >= 8 && Math.sqrt(variance) < 3.5) {
    observations.push('句长波动偏小（句长标准差 ' + Math.sqrt(variance).toFixed(1) + '）——检查是否整节一个速度')
  }
  return {
    chars,
    paras: para.paras.length,
    avgPara: para.avgPara,
    dialogueCharRatio,
    sensory: { total: sensoryTotal, per1000: per1000(sensoryTotal), channels, counts: matched },
    sentence: { count: lengths.length, mean: +mean.toFixed(1), std: +Math.sqrt(variance).toFixed(1), shortRatio },
    slop: { total: slopTotal, per1000: per1000(slopTotal), hits: slopHits },
    telling: { total: tellTotal, per1000: per1000(tellTotal), hits: tellHits },
    observations
  }
}

/** 透明包/record 里留的紧凑质感读数（不含 observations 之外的大数组）。 */
export function compactTexture(texture) {
  if (!texture) return null
  return {
    dialogueCharRatio: texture.dialogueCharRatio,
    sensoryChannels: Object.keys(texture.sensory?.channels || {}),
    sensoryTotal: texture.sensory?.total ?? 0,
    sensoryPer1000: texture.sensory?.per1000 ?? 0,
    slopTotal: texture.slop?.total ?? 0,
    tellingTotal: texture.telling?.total ?? 0,
    tellPer1000: texture.telling?.per1000 ?? 0,
    sentenceStd: texture.sentence?.std ?? 0,
    avgPara: texture.avgPara ?? 0,
    observations: texture.observations || []
  }
}

/** 质感读数一句话（给改稿回执、透明包、编辑点评用；只是读数，不是评分）。 */
export function textureSummary(texture) {
  if (!texture) return '—'
  const names = { visual: '视觉', auditory: '听觉', tactile: '触觉', smell: '嗅觉', taste: '味觉' }
  const channelKeys = texture.sensory?.channels ? Object.keys(texture.sensory.channels) : (texture.sensoryChannels || [])
  const channels = channelKeys.map((k) => names[k] || k)
  const sensoryTotal = texture.sensory?.total ?? texture.sensoryTotal ?? 0
  const tellTotal = texture.telling?.total ?? texture.tellingTotal ?? 0
  return [
    `引号对话 ${Math.round((texture.dialogueCharRatio || 0) * 100)}%`,
    `感官通道 ${channels.join('、') || '无'}（${sensoryTotal} 处）`,
    `套词 ${texture.slop?.total ?? texture.slopTotal ?? 0}`,
    `直陈心理 ${tellTotal}`,
    `句长σ ${texture.sentence?.std ?? texture.sentenceStd ?? 0}`
  ].join('；')
}

/* ── OS-315：重复/复读探针（纯确定性、只观察不判定）────────────────────────────
 * 真跑两例暴露：改稿轮把「情绪落到具体动作」执行成「再加一句动作」，结果同一句
 * 「妈伸出去夹菜的手停在半路」在第 1、2 节各写一遍，第 2 节里「鱼眼」「牛奶」打卡式复读，
 * 而 check_draft 的 lint / texture / rubric 都看不见这类复读。
 * 这里只做一件事：把「近乎原样再出现的小句（≥6 汉字）」数出来，交给写手/主编判断改不改。
 *   · crossSection：与 priorText（前文）4-gram 覆盖 ≥ 0.6 的小句；
 *   · inSection：本节内两处 4-gram 覆盖 ≥ 0.75 的小句（后者记为 of 前者）；
 *   · hotBigrams：本节出现 ≥ 4 次的二字词（剔除常用虚词/高频搭配），提示物象被反复点名。
 * 不返回 ok/pass：指标一旦当闸就会被凑（上一轮 lint 段均 22→51 的教训）。
 */
const REPEAT_HOT_STOP = new Set([
  '一个', '一下', '一声', '一眼', '一点', '一只', '一样', '一边', '一半', '一句', '一层', '一阵', '一把', '一条', '一片', '一头',
  '没有', '什么', '自己', '起来', '出来', '下来', '上来', '过来', '过去', '时候', '知道', '看见', '听见', '不是', '就是',
  '还是', '只是', '已经', '可以', '不得', '不了', '那个', '这个', '那一', '这一', '了一', '也没', '都没', '也不', '都不',
  '还不', '又没', '似的', '两个', '两下', '三下', '上面', '下面', '里面', '外面', '前面', '后面', '一边', '会儿'
])

function hanOnly(value) {
  return str(value).replace(/[^\u4e00-\u9fa5]/gu, '')
}

function ngramSet(han, n) {
  const set = new Set()
  for (let i = 0; i + n <= han.length; i += 1) set.add(han.slice(i, i + n))
  return set
}

function clauseList(input) {
  return str(input)
    .replace(/^\s*\d+、\s*/gmu, '')
    .split(/[\n\r。！？!?…，,；;：:]+/u)
    .map((raw) => raw.replace(/^[\s“”"'「」]+|[\s“”"'「」]+$/gu, '').trim())
    .map((raw) => ({ raw, han: hanOnly(raw) }))
    .filter((item) => item.han.length >= 6)
}

function clipClause(raw, max = 32) {
  return raw.length > max ? raw.slice(0, max) + '…' : raw
}

export function repetitionProbe(input, priorText = '') {
  const body = str(input)
  const clauses = clauseList(body)
  const priorHan = hanOnly(priorText)
  const priorGrams = ngramSet(priorHan, 4)

  const crossSection = []
  const seenCross = new Set()
  if (priorGrams.size) {
    for (const clause of clauses) {
      if (clause.han.length < 6) continue
      const grams = ngramSet(clause.han, 4)
      let hit = 0
      for (const gram of grams) if (priorGrams.has(gram)) hit += 1
      const ratio = grams.size ? hit / grams.size : 0
      if (ratio < 0.6) continue
      const key = clause.han.slice(0, 8)
      if (seenCross.has(key)) continue
      seenCross.add(key)
      crossSection.push({ text: clipClause(clause.raw), ratio: +ratio.toFixed(2) })
      if (crossSection.length >= 8) break
    }
  }

  const inSection = []
  const clauseGrams = clauses.map((clause) => ngramSet(clause.han, 4))
  for (let j = 1; j < clauses.length; j += 1) {
    const b = clauseGrams[j]
    if (!b.size) continue
    for (let i = 0; i < j; i += 1) {
      const a = clauseGrams[i]
      if (!a.size) continue
      let shared = 0
      for (const gram of b) if (a.has(gram)) shared += 1
      const ratio = shared / Math.min(a.size, b.size)
      if (ratio < 0.75) continue
      inSection.push({ text: clipClause(clauses[j].raw), of: clipClause(clauses[i].raw), ratio: +ratio.toFixed(2) })
      break
    }
    if (inSection.length >= 8) break
  }

  const han = hanOnly(body.replace(/^\s*\d+、\s*/gmu, ''))
  const counts = new Map()
  for (let i = 0; i + 2 <= han.length; i += 1) {
    const word = han.slice(i, i + 2)
    counts.set(word, (counts.get(word) || 0) + 1)
  }
  const hotBigrams = [...counts.entries()]
    .filter(([word, count]) => count >= 4 && !REPEAT_HOT_STOP.has(word))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([word, count]) => ({ word, count }))

  return { crossSection, inSection, hotBigrams }
}

/** 本文专属 rubric 的粗覆盖读数（仅供参考，最终由写手/主编判断）。 */
export function rubricCheck(input, rubric = []) {
  const body = str(input).replace(/\s+/gu, '')
  const items = (Array.isArray(rubric) ? rubric : [])
    .map((criterion) => str(criterion).trim())
    .filter(Boolean)
    .map((criterion) => {
      const clean = criterion.replace(/[\s，。、；：！？,.;:!?“”"'「」（）()]/gu, '')
      const grams = []
      for (let i = 0; i + 1 < clean.length; i += 1) {
        const gram = clean.slice(i, i + 2)
        if (/^[\u4e00-\u9fa5]{2}$/u.test(gram)) grams.push(gram)
      }
      const unique = [...new Set(grams)]
      const matched = unique.filter((gram) => body.includes(gram))
      const coverage = unique.length ? +(matched.length / unique.length).toFixed(2) : 0
      return { criterion, coverage, hit: coverage >= 0.3, matched: matched.slice(0, 6) }
    })
  return { total: items.length, hits: items.filter((item) => item.hit).length, items }
}

/* ── OS-328：句式读数（sentence probes，只观察、点名原句、不判死）──────────────────
 * 作者 2026-12-21 指出成稿的句式硬伤：非人独立动词（抽象名词/身体部位当主语＋动作动词）、
 * 省略主谓宾（无主语短句）、短句拼接（一串碎句）。这三类以前 check_draft 没有任何确定性读数，
 * 改稿回执只能靠模型自评。这里把三类做成语数得清、能点名原句的读数：
 *   · subjectless：句首直接上谓语（动词起句），叙述句里没有主语；
 *   · abstractAgent：小句以抽象名词/身体部位起头，紧接有生动作动词（拟人化的「独立动词」）；
 *   · chopChain：一句里连着≥4个≤6字的碎小句，或一段里连着≥3个≤8字的短句。
 * 只返回读数与原句，不返回 ok/pass：改不改、改哪句归写手与主编。
 */
const SENTENCE_VERBS = Object.freeze([
  '蹲下', '站起', '站住', '坐下', '停住', '抬手', '抬头', '低头', '回头', '转身', '伸手', '摊开', '翻开',
  '合上', '提起来', '放下', '搁下', '扔下', '递过去', '接过去', '走过去', '跑过去', '张了嘴', '张了张口',
  '落得', '落回', '落在', '落', '砸', '压住', '压', '撞', '割', '烫', '涌', '爬', '攀', '缠', '裹', '揪',
  '攥', '扯', '推', '拉', '逼', '刺', '戳', '盖', '吞', '啃', '咬', '烧', '顶', '挤', '劈', '撕', '滚',
  '伸', '探', '挪', '抵', '踩', '拧', '抖', '缩', '躲', '抓', '握', '拎', '提', '放', '搁', '递', '接',
  '拍', '敲', '摸', '擦', '抹', '端', '盛', '夹', '挑', '剔', '舀', '添', '吃', '喝', '笑', '哭', '骂',
  '喊', '叫', '说', '问', '答', '看', '望', '盯', '瞥', '瞧', '听', '停', '退', '滑', '掉', '举', '抬',
  '弯', '张', '闭', '睁', '咽', '喘', '咳', '叹', '翻', '拨', '按', '压', '扣', '撑', '扶', '靠', '坐',
  '站', '蹲', '跪', '躺', '趴', '侧', '闪', '避', '挡', '拦', '堵', '追', '赶', '扑', '跳', '冲', '闯',
  '钻', '逃', '溜', '撩', '抬了', '抬着', '递着', '举着', '看着', '等着', '靠着', '按着', '捏着', '攥着'
])
const SENTENCE_LEAD_ADVERBS = /^(?:再|又|才|就|便|先|也|还|只|已|刚|跟着|于是|然后|随后|接着|最后|忽然|突然|猛地|慢慢|轻轻|低声|轻声|小声|大声|一边|一面)+/u
const SENTENCE_DIRECTIONAL = /^(?:往|朝|向)[^，,。；;！？!?]{1,6}?(?:走|去|来|退|进|冲|跑|挪|伸|探|看|望|递|送|压|按|靠|坐|站|躺|半步|一寸|一尺)/u
const VERB_NOUN_PREFIX = /^(?:抹布|落日|落叶|落地|落雪|落雨|说法|看法|想法|笑话|笑声|哭声|喊声|叫声|听筒|拍子|挑子|镜头|笑脸|把手|抬头纹)/u
const CONNECTIVE_OPENING = /^(?:说完|说着|说完就|说完又|说着又|听完|想完|说到这里|说到这儿|想到这儿|说到这|又说|又问|又答|又喊|又补|又加|接话|接着说|跟着说)/u
const PRONOUNS = /[我你他她它咱您]/u
const ABSTRACT_SUBJECTS = Object.freeze([
  '沉默', '安静', '寂静', '空气', '气氛', '夜色', '时间', '声音', '声响', '回声', '话音', '语气', '那句话',
  '这句话', '这一句', '那一句', '这一眼', '那一眼', '目光', '眼神', '视线', '眼睛', '指甲', '脚步',
  '纸声', '接缝', '断口', '一句话', '两个字', '几个字', '一个字', '膝盖', '嘴角', '眉毛',
  '笑声', '掌声', '喊声', '哭声', '人声', '锣声'
])
// OS-337：具体器物/衣物做施事（签筒「递到」、鞋底「踩下」、册子「翻开」）——东西不会替人做动作。
// 只用「明显属于人的动作」动词，避免把「炭条搁在桌上」「台角旗子响了一声」这类正常状态句误报。
const OBJECT_SUBJECTS = Object.freeze([
  '签筒', '竹筒', '名册', '验剑册', '承剑录', '册子', '折扇', '木匣', '条子', '炭条', '旗子', '鞋底', '袖口', '袖子', '前襟', '衣襟'
])
// OS-341：处所顶主语位＋事件动词（「石阶上先笑出一声」「青石根上落了四滴血」）；存现句「台角坐着人」不算。
const LOCATIVE_EVENT = /^((?:(?![他她它我你在从向往朝对把被了着的地得])[\u4e00-\u9fa5]){1,4}(?:上|里|中|边|口|前|旁|内|外|下))(?:先|又|也|还|就|便|已|正|跟着|一片)?((?:笑出|笑成|落满|落了|落|挂满|挂|堆|挤|涌|漫|铺|压|响|飘|冲|传来|传进|传|闪|滚|淌))/u
// OS-346：身体部位当处所（「颈上挂一块木牌」「肩上搭着布」）是自然汉语，不算处所顶主语；
// 存现/状态动词（「台面上那罐药摆着」）也不算事件句。
const BODY_LOCATIVE = /^(?:颈|肩|腰|头|背|胸|脚|腕|手|臂|腿|腹|心口|肋|颈窝|发间)(?:上|里|口)$/u
const STATE_ONLY_VERB = /^(?:摆着|放着|挂着|留着|堆着|压着|躺着|卧着|坐着|站着一?)/u
const OBJECT_AGENT_VERBS = Object.freeze([
  '递到', '递过', '递给', '递来', '递', '收', '抽', '抽出', '翻开', '摊开', '捏', '攥', '擦', '抹', '掀', '扯', '撕', '塞', '捧', '端', '提', '拿', '踩', '踏'
])
const LOCATIVE_PREFIX = /^(?:心里|心底|喉咙里|嗓子里|脑子里|胸口|嘴里|眼里|耳边)/u
const AGENTIVE_VERBS = Object.freeze([
  '落得', '落回', '落在', '落', '砸', '压住', '压', '撞', '割', '烫', '涌', '上来', '爬', '缠', '裹', '揪', '攥',
  '扯', '推', '拉', '逼', '刺', '戳', '盖', '吞', '啃', '咬', '烧', '顶', '翘', '抖', '颤', '抵', '伸',
  '探', '挪', '缩', '劈', '撕', '滚', '踩', '拧', '张', '闭', '睁', '咽', '抬', '低', '弯', '转', '扭',
  '偏', '点', '摇', '停', '退', '滑', '掉', '翻', '掀', '抓', '握', '捏', '拎', '提', '放', '搁', '递',
  '接', '拍', '敲', '摸', '擦', '抹', '撑', '扶', '喊', '说', '问', '答', '叫', '骂', '笑', '哭', '看',
  '盯', '望', '瞥', '听'
])
const SUBJECT_GAP_OK = /^[一又先就才也还正便已跟然猛慢轻地着那么样自一二三四五六七八九十忽突微缓重用劲很最更]{0,4}/u

function startsWithAny(text, words) {
  for (const word of words) if (text.startsWith(word)) return word
  return ''
}

function isDialogueSentence(raw) {
  return /^[“"「『]/.test(raw)
}

function stripLeadAdverbs(text) {
  let out = text
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(SENTENCE_LEAD_ADVERBS, '')
    if (next === out) break
    out = next
  }
  return out
}

function isVerbOpening(clause) {
  const head = stripLeadAdverbs(clause.replace(/^[\s“”"'「」『』]+/gu, ''))
  if (!head) return false
  if (VERB_NOUN_PREFIX.test(head)) return false
  if (CONNECTIVE_OPENING.test(head)) return false
  return Boolean(startsWithAny(head, SENTENCE_VERBS)) || SENTENCE_DIRECTIONAL.test(head) || /^连人带/u.test(head)
}

/** 按句末标点切句，但不切进引号里；右引号紧跟句末标点时在右引号后断句。 */
function splitSentences(para) {
  const out = []
  let buf = ''
  let depth = 0
  const opens = new Set(['“', '「', '『', '‘', '"'])
  const closes = new Set(['”', '」', '』', '’', '"'])
  const terminal = new Set(['。', '！', '？', '!', '?', '…'])
  for (let i = 0; i < para.length; i += 1) {
    const ch = para[i]
    buf += ch
    if (opens.has(ch) && !(ch === '"' && depth > 0)) depth += 1
    else if (closes.has(ch) && depth > 0) {
      depth -= 1
      if (depth === 0 && terminal.has(buf[buf.length - 2] || '')) {
        out.push(buf.trim())
        buf = ''
      }
    } else if (terminal.has(ch) && depth === 0) {
      // 连续句末标点（……／！？）并进同一句
      while (i + 1 < para.length && terminal.has(para[i + 1])) {
        i += 1
        buf += para[i]
      }
      if (i + 1 < para.length && closes.has(para[i + 1])) continue
      out.push(buf.trim())
      buf = ''
    }
  }
  if (buf.trim()) out.push(buf.trim())
  return out.filter(Boolean)
}

function sentenceUnits(input) {
  const units = []
  const paragraphs = str(input).replace(/^\s*\d+、\s*/gmu, '').split(/\n{2,}/u)
  for (const para of paragraphs) {
    const rawUnits = splitSentences(para).map((s) => s.trim()).filter(Boolean)
    for (const raw of rawUnits) {
      const text = raw.replace(/\s+/gu, '')
      const han = hanOnly(text)
      if (!han) continue
      units.push({ raw, text, han, dialogue: isDialogueSentence(text), para })
    }
  }
  return units
}

function clauseListOfSentence(text) {
  return text.split(/[，,；;：:]+/u).map((part) => part.replace(/^[\s“”"'「」『』]+|[\s“”"'「」『』]+$/gu, '').trim()).filter(Boolean)
}

export function sentenceProbe(input) {
  const units = sentenceUnits(input)
  const subjectless = []
  const abstractAgent = []
  const chopChain = []
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i]
    if (unit.dialogue) continue
    const clauses = clauseListOfSentence(unit.text)
    const first = stripLeadAdverbs((clauses[0] || unit.text).replace(/^[\s“”"'「」『』]+/gu, ''))
    // ① 无主语短句：整句≤18字、首小句≤8字、句首直接是谓语（或「往/朝…」方向短语、「连人带…」），
    //    且首小句里没有代词（有「我/她…」就是有主语）。
    const firstHan = hanOnly(first)
    const verb = startsWithAny(first, SENTENCE_VERBS) && !VERB_NOUN_PREFIX.test(first) && !CONNECTIVE_OPENING.test(first)
    const directional = SENTENCE_DIRECTIONAL.test(first)
    const bundled = /^连人带/u.test(first)
    const nominal = /^[^，。]{0,6}(?:的是|的人|的事|的话|的)/u.test(first)
    if (unit.han.length <= 18 && firstHan.length <= 8 && !nominal && !PRONOUNS.test(first)
      && !PRONOUNS.test(unit.text.slice(0, 12))
      && (verb || directional || bundled)) {
      subjectless.push({ text: clipClause(unit.raw.replace(/\s+/gu, '')) })
    }
    // ② 非人主语＋动作动词：小句以抽象名词/身体部位/器物起头，紧接有生动作动词（可带短修饰或处所前缀）
    for (const clause of clauses) {
      const rawHead = clause.replace(/^[\s“”"'「」『』]+/gu, '')
      const locative = rawHead.match(LOCATIVE_PREFIX)
      const head = locative ? rawHead.slice(locative[0].length) : rawHead
      // ②a 抽象名词/身体部位
      const subject = startsWithAny(head, ABSTRACT_SUBJECTS)
      if (subject) {
        const rest = head.slice(subject.length)
        const gap = (rest.match(SUBJECT_GAP_OK) || [''])[0]
        const after = rest.slice(gap.length)
        const agentVerb = startsWithAny(after, AGENTIVE_VERBS)
        // 「声音压得很低」是常用说法，不算拟人独立动词
        // 「笑声落下去/笑声停了」是自然说法，不算拟人；「笑声涌上来/压过」才算
        const benign = agentVerb && /^(?:笑声|掌声|喊声|哭声|人声)$/u.test(subject) && /^(?:落|停|散|起|响)/u.test(agentVerb)
        if (!(agentVerb && /^(?:声音|声响|话音|语气)$/u.test(subject) && /^压/u.test(agentVerb)) && !benign && agentVerb) {
          abstractAgent.push({ text: clipClause(unit.raw.replace(/\s+/gu, '')), subject: (locative ? locative[0] : '') + subject, verb: agentVerb })
          break
        }
      }
      // ②b 器物/衣物做人的动作（被字句不算：册子被风掀开，施事是风）
      const objectSubject = startsWithAny(head, OBJECT_SUBJECTS)
      if (objectSubject) {
        const rest = head.slice(objectSubject.length)
        const gap = (rest.match(SUBJECT_GAP_OK) || [''])[0]
        const after = rest.slice(gap.length)
        if (/^被|^给/u.test(after)) continue
        // 「翻开/摊开着」是状态，「收在/收进」是位置，不算器物替人做事
        if (/^(?:翻开|摊开)着/u.test(after) || /^收(?:在|进|到)/u.test(after)) continue
        const agentVerb = startsWithAny(after, OBJECT_AGENT_VERBS)
        if (agentVerb) {
          abstractAgent.push({ text: clipClause(unit.raw.replace(/\s+/gu, '')), subject: objectSubject, verb: agentVerb, object: true })
          break
        }
      }
      // ②c 处所主语＋事件动词：处所只是状语，事件得由人/物发出
      const locMatch = head.match(LOCATIVE_EVENT)
      if (locMatch && !BODY_LOCATIVE.test(locMatch[1]) && !STATE_ONLY_VERB.test(locMatch[2])) {
        abstractAgent.push({ text: clipClause(unit.raw.replace(/\s+/gu, '')), subject: locMatch[1], verb: locMatch[2], locative: true })
        break
      }
    }
    // ③ 短句拼接：一句里连着≥4个≤6字的碎小句，且其中≥3句是谓语起头（没有主语）
    const short = []
    const flushShort = () => {
      if (short.length >= 4 && short.filter((c) => isVerbOpening(c)).length >= 3) {
        chopChain.push({ text: clipClause(unit.raw.replace(/\s+/gu, '')), sentences: 1, clauses: short.length })
      }
      short.length = 0
    }
    for (const clause of clauses) {
      const h = hanOnly(clause)
      if (h.length > 0 && h.length <= 6) short.push(clause)
      else flushShort()
    }
    flushShort()
  }
  // ③b 一段里连着≥3个≤8字的短句
  const paras = str(input).replace(/^\s*\d+、\s*/gmu, '').split(/\n{2,}/u)
  for (const para of paras) {
    const list = splitSentences(para).map((s) => s.trim()).filter(Boolean)
    let run = []
    const flush = () => {
      if (run.length >= 3) chopChain.push({ text: clipClause(run.join(''), 40), sentences: run.length, clauses: 0 })
      run = []
    }
    for (const raw of list) {
      const text = raw.replace(/\s+/gu, '')
      const h = hanOnly(text)
      if (!h) continue
      if (!isDialogueSentence(text) && h.length <= 8) run.push(raw)
      else flush()
    }
    flush()
  }
  // ③c 跨段短句口令：连着≥3个独立段，每段只有一句≤8汉字（叙述），像口令一样一句一顿
  //    （OS-337：真跑出现「第二剑带风。」「第三剑出。」「这一剑出得慢。」各成一拍）
  {
    let run = []
    const flushPara = () => {
      if (run.length >= 3) chopChain.push({ text: clipClause(run.join(''), 40), sentences: run.length, clauses: 0, crossPara: true })
      run = []
    }
    for (const para of paras) {
      const text = para.replace(/\s+/gu, '').trim()
      if (!text || /^\d+、$/u.test(text)) { flushPara(); continue }
      const list = splitSentences(text).map((s) => s.replace(/\s+/gu, '')).filter(Boolean)
      const h = hanOnly(text)
      if (list.length === 1 && !isDialogueSentence(text) && h.length > 0 && h.length <= 8) run.push(list[0])
      else flushPara()
    }
    flushPara()
  }
  return {
    counts: { subjectless: subjectless.length, abstractAgent: abstractAgent.length, chopChain: chopChain.length },
    subjectless: subjectless.slice(0, 6),
    abstractAgent: abstractAgent.slice(0, 6),
    chopChain: chopChain.slice(0, 6)
  }
}

/**
 * OS-337：主编单原句搬用读数（只观察）——把 note 里 ≥8 个汉字的连续片段与草稿逐窗比对。
 * 命中说明写手把 note 的成句几乎原样搬进了正文（OS-336 真跑开头就是这么丢的）。
 * 只数不改稿：写手看到后按 prose-craft 的「指令优先级」改写法、不改事实与意图。
 */
export function noteCopyProbe(input, notes = []) {
  const draft = hanOnly(str(input).replace(/^\s*\d+、\s*/gmu, ''))
  const hits = []
  const seen = new Set()
  const list = Array.isArray(notes) ? notes : []
  for (let index = 0; index < list.length; index += 1) {
    const clean = hanOnly(str(list[index]))
    if (clean.length < 8 || !draft) continue
    let start = -1
    let end = -1
    const flush = () => {
      if (start >= 0 && end - start >= 8) {
        const snippet = clean.slice(start, Math.min(end, start + 28))
        if (!seen.has(snippet)) { seen.add(snippet); hits.push({ note: index + 1, text: snippet }) }
      }
      start = -1
      end = -1
    }
    for (let i = 0; i + 8 <= clean.length; i += 1) {
      if (draft.includes(clean.slice(i, i + 8))) {
        if (start < 0) start = i
        else if (i > end) flush(), start = i
        end = i + 8
      }
    }
    flush()
  }
  return { count: hits.length, hits: hits.slice(0, 6) }
}

/**
 * OS-344：叙述视角与主语读数（只作观察）——三人称叙述里的三类表达毛刺：
 *   1) pronounOpen：段落直接以「他/她/它」开头（换人/转场/另起一段后没重锚，读者要找先行词）；
 *   2) frontedState：状态/静物短语顶在句首、后面才是人物动作（「剑在手里，他抬右手」是静态帧）；
 *   3) ambiguous：一段里出现两个以上人物名、之后又出现代词（「他/她」指谁容易混）。
 * 读数只供写手与主编参考：同一人连续动作可以用代词，不是禁代词。
 */
export function namingProbe(input, { cast = [] } = {}) {
  const body = str(input).replace(/^\s*\d+、\s*/gmu, '').trim()
  const paras = body ? body.split(/\n+/u).map((x) => x.replace(/\s+/gu, '')).filter(Boolean) : []
  const names = [...new Set((Array.isArray(cast) ? cast : []).map((n) => str(n).trim()).filter((n) => n.length >= 2 && !/^[他她它你我]/u.test(n)))]
  const pronounOpen = []
  const frontedState = []
  const ambiguous = []
  const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const subjectAlt = ['他', '她', '它', ...names.map(escapeRe)].join('|')
  const frontedRe = new RegExp('^([^，。！？]{1,10}?(?:在|搁|放|挂|摆|贴|压|盖|握|攥|拿|端|提|夹)[^，。！？]{0,6})[，,]\\s*(?:' + subjectAlt + ')([\\u4e00-\\u9fa5]{1,4})', 'u')
  paras.forEach((para, idx) => {
    if (/^[」』”]/u.test(para)) return
    if (/^[他她它]/u.test(para)) pronounOpen.push({ index: idx + 1, text: para.slice(0, 26) })
    const found = []
    for (const name of names) { const at = para.indexOf(name); if (at >= 0) found.push({ name, at }) }
    found.sort((a, b) => a.at - b.at)
    const firsts = []
    for (const hit of found) if (!firsts.some((x) => x.name === hit.name)) { firsts.push(hit); if (firsts.length >= 2) break }
    if (firsts.length >= 2) {
      const rest = para.slice(firsts[1].at + firsts[1].name.length)
      const m = rest.match(/(他|她|它)/u)
      if (m) ambiguous.push({ index: idx + 1, text: para.slice(0, 30), pronoun: m[1] })
    }
    for (const sent of para.split(/[。！？!?]/u).map((x) => x.trim()).filter(Boolean)) {
      const m = sent.match(frontedRe)
      if (!m) continue
      if (/^[他她它]/u.test(m[1])) continue
      if (names.some((n) => m[1].startsWith(n))) continue
      frontedState.push({ index: idx + 1, text: sent.slice(0, 34), state: m[1], subject: m[0].slice(m[1].length).replace(/^[，,\s]+/u, '') })
    }
  })
  return {
    paragraphs: paras.length,
    pronounOpen: { count: pronounOpen.length, samples: pronounOpen.slice(0, 5) },
    frontedState: { count: frontedState.length, samples: frontedState.slice(0, 5) },
    ambiguous: { count: ambiguous.length, samples: ambiguous.slice(0, 4) }
  }
}

/**
 * OS-345：否定动作读数（只作观察）——用否定句代替了行为（「他没拿那罐药」「她没有说话」）。
 * 事实/能力层面的否定（没有药了、他不是掌门、说不得）不算；只点名人物动作被否定掉的地方，
 * 提示改法是侧写（眼神停在哪、手指怎么动、话怎么咽回去）。
 */
const NEG_ACTION_VERBS = [
  '拿', '动', '看', '说', '应', '理', '回', '抬头', '低头', '接', '收', '退', '躲',
  '喊', '笑', '吭声', '作声', '动身', '回答', '伸手', '回头', '松手', '起身', '碰', '拦', '追', '转身', '迈步', '吭'
]
const NEG_ACTION_EXCLUDE = [
  '不动声色', '不用说', '说不得', '不得不', '说不出', '说不清', '说不好', '看不见', '看不清', '听不懂', '没奈何', '没出息', '不由分说', '不说', '不理'
]

export function negativeActionProbe(input) {
  const body = str(input).replace(/^\s*\d+、\s*/gmu, '').trim()
  const hits = []
  if (!body) return { count: 0, hits: [] }
  const sentences = body.split(/(?<=[。！？!?])|\n+/u).map((x) => x.trim()).filter(Boolean)
  for (const sentence of sentences) {
    const clean = sentence.replace(/\s+/gu, '')
    if (/^[「“"'『]/.test(clean)) continue
    if (NEG_ACTION_EXCLUDE.some((word) => clean.includes(word))) continue
    const re = new RegExp('(没|没有|并未|未曾|不曾|未|不)(' + NEG_ACTION_VERBS.join('|') + ')', 'u')
    const m = clean.match(re)
    if (!m) continue
    hits.push({ text: clean.slice(0, 30), verb: m[2] })
  }
  return { count: hits.length, hits: hits.slice(0, 6) }
}

/**
 * OS-347：时空与分镜读数（只作观察）——三类编排毛刺：
 *   1) flashbackNoReturn：插叙（往回跳的时间）之后没有回到现场；
 *   2) reactionGap：冲击点之后没有把反应写开（群众／权力层／对手至少缺两层，直接进主角）；
 *   3) spaceJump：相邻段落换了地点却没有过渡动作，读者找不到人在哪儿。
 * 只报读数与样本，不判文学质量：层次顺序、留白比例归主编判断。
 */
const FLASHBACK_MARKERS = /(半年前|三年前|半日前|三日前|半月前|半个月前|年前|小时候|当年|那一年|那日|当日|从前|以前|那阵子|前些天|前几天|一刻钟前|两刻钟前|半个时辰前|昨夜|昨晚|七年前|六年前|五年前|八年前|九年前|十年前|十二年前)/u
const RETURN_MARKERS = /(一刻钟后|两刻钟后|半个时辰后|时辰后|回到|重回到|转回|又回到|再回到|当下|此刻|而今|话音未落|尚未|天亮|第二天|第三天|次日)/u
const IMPACT_MARKERS = /(碎成|碎开|断了|断成|断落|断口|崩开|崩了|裂开|炸开|轰然|巨响|一声脆|哗然|死寂|鸦雀无声|四下安静)/u
const CROWD_MARKERS = /(众人|全场|满场|人群|看台|底下|四面|周围|哗然|惊呼|惊呼声|议论|骚动|抽气|噤声|眼睛都|一屋子|一街|人影)/u
const POWER_MARKERS = /(长老|首座|掌门|宗主|堂主|掌门人|席上|评委|座上|上面的人|观主|门主|掌门座)/u
const PLACE_ANCHOR = /(灶间|灶沿|水缸|看台|台侧|台角|台上|台下|院子|廊下|屋檐|铺上|铺边|门口|屋里|墙根|石阶|铜炉边|木牌|架上|案上|台上|正厅|偏厅|后院|前院|试剑台|祠堂|书院)/u

export function sceneProbe(input, { cast = [] } = {}) {
  const body = str(input).replace(/^\s*\d+、\s*/gmu, '').trim()
  const paras = body ? body.split(/\n{2,}/u).map((x) => x.replace(/\s+/gu, '').trim()).filter(Boolean) : []
  const names = (Array.isArray(cast) ? cast : []).map((n) => str(n).trim()).filter((n) => n.length >= 2)
  const flashbackNoReturn = []
  const reactionGap = []
  const bareJump = []
  let flashbacks = 0
  let returns = 0
  for (let i = 0; i < paras.length; i += 1) {
    const para = paras[i]
    const paraOpen = para.slice(0, 10)
    const isQuote = /^[「『“"']/u.test(para)
    if (!isQuote && FLASHBACK_MARKERS.test(paraOpen)) {
      flashbacks += 1
      const after = paras.slice(i + 1, i + 3).map((x) => x.slice(0, 10)).join('\u0001')
      if (!RETURN_MARKERS.test(after)) flashbackNoReturn.push({ index: i + 1, text: para.slice(0, 30) })
    }
    if (RETURN_MARKERS.test(para.slice(0, 10))) returns += 1
    // 叠跳：相邻两段都往回跳、且都没有地点锚——读者分不清此刻人在何处
    const open = para.slice(0, 24)
    if (FLASHBACK_MARKERS.test(open) && !PLACE_ANCHOR.test(para)) {
      const prevOpen = i > 0 ? paras[i - 1].slice(0, 24) : ''
      if (prevOpen && FLASHBACK_MARKERS.test(prevOpen) && !PLACE_ANCHOR.test(paras[i - 1])) bareJump.push({ index: i, text: paras[i - 1].slice(0, 24) + ' / ' + para.slice(0, 20) })
    }
    if (!IMPACT_MARKERS.test(para)) continue
    // 冲击点之后 4 段内看反应链：群众／权力层／对手三层是否写开
    const window = paras.slice(i + 1, i + 5).join('\u0001')
    if (!window) continue
    const crowd = CROWD_MARKERS.test(window)
    const power = POWER_MARKERS.test(window)
    const foe = names.filter((n) => window.includes(n)).length > 0
    const layers = [crowd, power, foe].filter(Boolean).length
    if (layers <= 1) reactionGap.push({ index: i + 1, text: para.slice(0, 26), layers, crowd, power, foe })
  }
  return {
    paragraphs: paras.length,
    flashbacks,
    returns,
    flashbackNoReturn: { count: flashbackNoReturn.length, samples: flashbackNoReturn.slice(0, 4) },
    reactionGap: { count: reactionGap.length, samples: reactionGap.slice(0, 4) },
    bareJump: { count: bareJump.length, samples: bareJump.slice(0, 4) }
  }
}
