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
