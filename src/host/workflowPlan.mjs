/**
 * 方案交付件内容构造（纯函数）：把主编单 rhythm 拆成「总方案＋逐节方案」。
 * 方案只写怎么写（意图/节奏/逐拍拍单/写法），不内嵌人物设定与事实；事实在世界书归档区。
 */
const t = (v) => String(v ?? '').trim()

function beatLine(beat, planBeat) {
  const i = Number(beat?.i) || 0
  const head = `#### 拍 ${i}${beat?.treatment ? `｜${t(beat.treatment)}` : ''}${planBeat?.mood ? `｜情绪：${t(planBeat.mood)}` : ''}`
  const rows = [head]
  if (planBeat) {
    if (t(planBeat.share)) rows.push(`- 占比：${t(planBeat.share)}`)
    if (t(planBeat.transition)) rows.push(`- 进出：${t(planBeat.transition)}`)
    if (t(planBeat.close)) rows.push(`- 收束：${t(planBeat.close)}`)
    if (t(planBeat.blank)) rows.push(`- 留白：${t(planBeat.blank)}`)
  }
  const fields = [
    ['塑造意义', beat?.purpose], ['读者感受', beat?.feel], ['写法', beat?.note],
    ['上下文', beat?.context], ['场面', beat?.stage], ['心里', beat?.inner],
    ['背景锚', beat?.anchor], ['人物亮相', beat?.appearance], ['铺垫衔接', beat?.bridge]
  ]
  const shot = beat?.shot && typeof beat.shot === 'object' ? beat.shot : null
  if (shot) {
    const parts = [t(shot.size) && '景别 ' + t(shot.size), t(shot.subject) && '镜头 ' + t(shot.subject), t(shot.focus) && '焦点 ' + t(shot.focus)].filter(Boolean)
    if (parts.length) rows.push('- 镜头：' + parts.join('｜'))
  }
  const reveal = beat?.reveal && typeof beat.reveal === 'object' ? beat.reveal : null
  if (reveal) {
    const parts = [t(reveal.question) && '读者问题 ' + t(reveal.question), t(reveal.gives) && '本拍给 ' + t(reveal.gives)].filter(Boolean)
    if (parts.length) rows.push('- 揭示：' + parts.join('｜'))
  }
  const cut = beat?.cut && typeof beat.cut === 'object' ? beat.cut : null
  if (cut && t(cut.type) && t(cut.type) !== '顺序') {
    const parts = [t(cut.type), t(cut.anchor) && '锚点 ' + t(cut.anchor), t(cut.back) && '回归 ' + t(cut.back)].filter(Boolean)
    rows.push('- 时空切换：' + parts.join('｜'))
  }
  for (const [label, value] of fields) if (t(value)) rows.push(`- ${label}：${t(value)}`)
  return rows.join('\n')
}

function renderOverview({ title, bookId, topic, intent, rhythm, explore }) {
  const lines = [`# 总方案 · ${title || bookId || '未命名'}`, '']
  if (topic && typeof topic === 'object' && Object.keys(topic).length) {
    if (t(topic.title)) lines.push(`- 题名：${t(topic.title)}`)
    if (t(topic.angle)) lines.push(`- 切口：${t(topic.angle)}`)
    if (t(topic.promise)) lines.push(`- 承诺：${t(topic.promise)}`)
  }
  if (intent && typeof intent === 'object') {
    if (t(intent.why)) lines.push(`- 为什么写这一篇：${t(intent.why)}`)
    if (t(intent.thesis)) lines.push(`- 这一篇真正想说的：${t(intent.thesis)}`)
    const cuts = Array.isArray(intent.cuts) ? intent.cuts.map(t).filter(Boolean) : []
    cuts.forEach((cut, idx) => lines.push(`- 取舍 ${idx + 1}：${cut}`))
  }
  // OS-339：旧透明件「剧情灵感大纲」的核心回到总方案：背景设定、选题分岔、人格怎么改的、查书依据。
  const setting = topic?.setting && typeof topic.setting === 'object' ? topic.setting : null
  if (setting && (t(setting.place) || t(setting.year) || t(setting.era))) {
    // OS-345：事实只保留世界书一处——方案只给引用，不复述地点/年头/世道。
    lines.push('', '## 背景设定', '', `- 事实只存世界书：\`世界书/设定/背景.md\`（地点／年头／世道由流水线归档；方案不复述，只引用）。`)
  }
  const ex = explore && typeof explore === 'object' ? explore : null
  const exCandidates = Array.isArray(ex?.explore) ? ex.explore : (Array.isArray(ex?.candidates) ? ex.candidates : [])
  const exPick = ex?.pick && typeof ex.pick === 'object' ? ex.pick : null
  const exSeed = t(ex?.seed)
  const exUser = (ex?.user && typeof ex.user === 'object') ? ex.user : (ex?.parsed?.pick && typeof ex.parsed.pick === 'object' ? null : null)
  if (exSeed || exCandidates.length || exPick) {
    lines.push('', '## 选题前的分岔（先摆开再选）', '')
    if (exSeed) lines.push(`- 种子：${exSeed}`)
    if (exUser && (t(exUser.label) || t(exUser.direction))) lines.push(`- 作者参与分岔：${[t(exUser.label) && '「' + t(exUser.label) + '」', t(exUser.direction)].filter(Boolean).join(' ')}`)
    const chosenId = t(exPick?.chosen)
    exCandidates.slice(0, 8).forEach((c, i) => {
      if (!c || typeof c !== 'object') return
      const id = t(c.id) || String.fromCharCode(65 + i)
      lines.push(`- 走向 ${id}${chosenId && id === chosenId ? '（选中）' : ''}｜${t(c.move)}`)
      if (t(c.take)) lines.push(`  - 走法：${t(c.take)}`)
      if (t(c.spark)) lines.push(`  - 最亮一下：${t(c.spark)}`)
    })
    if (t(exPick?.why)) lines.push(`- 为什么选它：${t(exPick.why)}`)
  }
  if (t(rhythm?.personaNote)) lines.push('', '## 人格怎样改了这张单', '', `- ${t(rhythm.personaNote)}`)
  const known = Array.isArray(rhythm?.knowledge) ? rhythm.knowledge.filter((k) => k && (t(k.title) || Array.isArray(k.points))) : []
  if (known.length) {
    lines.push('', '## 查书依据（主编备好、写手照此写；出处见世界书/附卷）', '')
    for (const k of known) {
      lines.push(`- **${t(k.title || k.documentRef || '资料')}**${k.libraryId ? `（${t(k.libraryId)}${k.documentRef ? '›' + t(k.documentRef) : ''}）` : ''}`)
      for (const pt of Array.isArray(k.points) ? k.points : []) if (t(pt)) lines.push(`  - ${t(pt)}`)
    }
  }
  if (t(rhythm?.arc)) lines.push(`- 节奏骨架：${t(rhythm.arc)}`)
  if (t(rhythm?.voice)) lines.push(`- 叙述基调：${t(rhythm.voice)}`)
  if (t(rhythm?.plan?.shape)) lines.push(`- 谋篇：${t(rhythm.plan.shape)}`)
  if (t(rhythm?.plan?.exit)) lines.push(`- 退场与收束：${t(rhythm.plan.exit)}`)
  const rubric = Array.isArray(rhythm?.rubric) ? rhythm.rubric.map(t).filter(Boolean) : []
  if (rubric.length) {
    lines.push('', '## 本文好看标准（rubric）', '')
    rubric.forEach((item) => lines.push(`- ${item}`))
  }
  const motifs = Array.isArray(rhythm?.motifs) ? rhythm.motifs : []
  const motifLines = motifs.map((m) => (m && typeof m === 'object') ? `- ${t(m.item)}：${t(m.turn)}` : `- ${t(m)}`).filter((l) => l.length > 2)
  if (motifLines.length) lines.push('', '## 要回响的物象', '', ...motifLines)
  const concepts = Array.isArray(rhythm?.concepts) ? rhythm.concepts.filter((c) => c && t(c.term)) : []
  if (concepts.length) {
    lines.push('', '## 新概念首现（讲法；词条设定见世界书归档）', '')
    for (const c of concepts) lines.push(`- **${t(c.term)}**｜拍 ${c.beat ?? '—'}｜${t(c.impression)}｜手法：${t(c.method)}`)
  }
  const parts = Array.isArray(rhythm?.plan?.parts) ? rhythm.plan.parts : []
  if (parts.length) {
    lines.push('', '## 分节编排（plan.parts）', '')
    parts.forEach((part, idx) => {
      lines.push(`### 第 ${idx + 1} 节（拍 ${part?.from ?? '—'}–${part?.to ?? '—'}）`)
      if (t(part?.function)) lines.push(`- 功能：${t(part.function)}`)
      if (t(part?.turn)) lines.push(`- 情绪走向：${t(part.turn)}`)
      if (t(part?.handoff)) lines.push(`- 交接：${t(part.handoff)}`)
      lines.push('')
    })
  }
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}

function renderSection({ part, from, to, rhythm, title }) {
  const planBeats = new Map((Array.isArray(rhythm?.plan?.beats) ? rhythm.plan.beats : []).map((b) => [Number(b?.i), b]))
  const beats = (Array.isArray(rhythm?.beats) ? rhythm.beats : [])
    .filter((b) => Number(b?.i) >= from && Number(b?.i) <= to)
    .sort((a, b) => Number(a.i) - Number(b.i))
  const parts = Array.isArray(rhythm?.plan?.parts) ? rhythm.plan.parts : []
  const planPart = parts[part - 1] || parts.find((p) => Number(p?.from) <= from && Number(p?.to) >= to) || null
  const head = `# 第 ${part} 节｜拍 ${from}–${to}${title ? ` · ${t(title)}` : ''}`
  const lines = [head, '']
  if (planPart) {
    if (t(planPart.function)) lines.push(`- 本节功能：${t(planPart.function)}`)
    if (t(planPart.turn)) lines.push(`- 情绪走向：${t(planPart.turn)}`)
    if (t(planPart.handoff)) lines.push(`- 交给下一节：${t(planPart.handoff)}`)
    lines.push('')
  }
  if (!beats.length) lines.push('（本节没有拍单区间，按总方案与上下文衔接。）')
  else lines.push(beats.map((beat) => beatLine(beat, planBeats.get(Number(beat.i)))).join('\n\n'))
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}

/**
 * 生成 planWrite 的 sections[]（第 0 节＝总方案；其余按实际写手分节区间）。
 */
export function buildPlanSections({ bookId = '', title = '', rhythm = null, writerSections = [], totalSections = 0, input = null, explore = null } = {}) {
  if (!rhythm || typeof rhythm !== 'object') return []
  const topic = (input && input.topic) || rhythm.topic || null
  const intent = rhythm.intent && typeof rhythm.intent === 'object' ? rhythm.intent : null
  const sections = [{
    no: 0,
    title: '总方案',
    markdown: renderOverview({ title, bookId, topic, intent, rhythm, explore })
  }]
  const beats = Array.isArray(rhythm.beats) ? rhythm.beats : []
  const sectionsData = Array.isArray(writerSections) && writerSections.length
    ? writerSections.map((s) => ({ part: Number(s.part) || 0, from: Number(s.from) || 1, to: Number(s.to) || beats.length || 1 }))
    : []
  const total = sectionsData.length || Math.max(1, Number(totalSections) || 1)
  const use = sectionsData.length
    ? sectionsData
    : Array.from({ length: total }, (_, i) => {
      const from = Math.floor((i * beats.length) / total) + 1
      const to = Math.max(from, Math.floor(((i + 1) * beats.length) / total))
      return { part: i + 1, from, to }
    })
  for (const sec of use.sort((a, b) => a.part - b.part)) {
    const part = sec.part || (sections.length)
    sections.push({
      no: part,
      title: `第 ${part} 节`,
      markdown: renderSection({ part, from: sec.from, to: sec.to, rhythm, title: '' })
    })
  }
  return sections
}
