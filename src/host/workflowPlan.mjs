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
  for (const [label, value] of fields) if (t(value)) rows.push(`- ${label}：${t(value)}`)
  return rows.join('\n')
}

function renderOverview({ title, bookId, topic, intent, rhythm }) {
  const lines = [`# 总方案 · ${title || bookId || '未命名'}`, '']
  if (topic && typeof topic === 'object' && Object.keys(topic).length) {
    if (t(topic.title)) lines.push(`- 题名：${t(topic.title)}`)
    if (t(topic.angle)) lines.push(`- 切口：${t(topic.angle)}`)
    if (t(topic.promise)) lines.push(`- 承诺：${t(topic.promise)}`)
  }
  if (intent && typeof intent === 'object') {
    if (t(intent.thesis)) lines.push(`- 这一篇真正想说的：${t(intent.thesis)}`)
    const cuts = Array.isArray(intent.cuts) ? intent.cuts.map(t).filter(Boolean) : []
    cuts.forEach((cut, idx) => lines.push(`- 取舍 ${idx + 1}：${cut}`))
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
export function buildPlanSections({ bookId = '', title = '', rhythm = null, writerSections = [], totalSections = 0, input = null } = {}) {
  if (!rhythm || typeof rhythm !== 'object') return []
  const topic = (input && input.topic) || rhythm.topic || null
  const intent = rhythm.intent && typeof rhythm.intent === 'object' ? rhythm.intent : null
  const sections = [{
    no: 0,
    title: '总方案',
    markdown: renderOverview({ title, bookId, topic, intent, rhythm })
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
