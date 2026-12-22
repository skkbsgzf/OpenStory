/**
 * OS-335：流水线事实 → 世界书归档区（世界书/方案/<bookId>/…）。
 * 纯映射：输入阶段产物，输出 [{ path, title, text }]；写入由 worldbook 适配器走规范写通道。
 * 规则：只写 世界书/方案/<bookId>/ 子树，绝不覆盖作者手写笔记；树内再按 人物/设定 分目录。
 */
import { namingEntry } from '../protocol/naming.mjs'

const WB_DIR = namingEntry('worldbook')?.dir || '世界书'
const t = (v) => String(v ?? '').trim()
const safeName = (s) => t(s).replace(/[\\/:*?"<>|]/gu, '').replace(/^\.+/u, '').slice(0, 60) || '未命名'

function frontmatter({ title, kind, bookId, runId, extraTags = [] }) {
  const tags = [kind, '方案归档', ...extraTags.filter(Boolean)]
  return ['---', `title: ${JSON.stringify(title)}`, `tags: [${tags.join(', ')}]`, 'firstChapter: 0', `origin: workflow`, `bookId: ${JSON.stringify(bookId)}`, ...(runId ? [`runId: ${JSON.stringify(runId)}`] : []), '---', ''].join('\n')
}

function section(label, value) {
  const v = t(value)
  return v ? `## ${label}\n\n${v}\n` : ''
}

function personNote({ bookId, runId, kind, person, isAntagonist }) {
  const name = safeName(person?.name)
  const body = [
    `# ${t(person?.name)}`,
    t(person?.alias) ? `> 别称：${t(person.alias)}` : '',
    section('自欺', person?.selfLie),
    section('他为什么觉得自己没错', person?.hisLogic),
    section('身份地位', person?.standing),
    section('声口（只作用于台词与人物内心，不作用于叙述句）', person?.voice),
    section('动作与习惯', person?.actionHabit),
    section('此刻状态', person?.state),
    ''
  ].filter(Boolean).join('\n')
  return {
    path: `${WB_DIR}/方案/${safeName(bookId)}/人物/${name}.md`,
    title: t(person?.name),
    text: frontmatter({ title: t(person?.name), kind: '人物', bookId, runId, extraTags: isAntagonist ? ['对手'] : ['主角'] }) + body
  }
}

export function buildWorldbookArchive({ bookId = '', runId = '', stageId = '', outputs = null } = {}) {
  if (!outputs || typeof outputs !== 'object') return []
  const base = `${WB_DIR}/方案/${safeName(bookId)}`
  const notes = []
  if (stageId === 'S0.5') {
    // S0.5 的产物形状是 { topic: parsed }，而 parsed 里还有一层 topic（内层才是 title/angle/setting）；
    // 旧形状（直接是 topic 字段）也兼容。取内层，别把整包当 topic。
    const outer = outputs.topic && typeof outputs.topic === 'object' ? outputs.topic : null
    const topic = outer?.topic && typeof outer.topic === 'object' ? outer.topic : outer
    const setting = topic?.setting && typeof topic.setting === 'object' ? topic.setting : null
    if (topic) {
      const rows = [
        setting?.place ? `- 地点：${t(setting.place)}` : '',
        setting?.year ? `- 年头：${t(setting.year)}` : '',
        setting?.era ? `- 世道：${t(setting.era)}` : '',
        topic.title ? `- 题名：${t(topic.title)}` : '',
        topic.angle ? `- 切口：${t(topic.angle)}` : ''
      ].filter(Boolean)
      if (rows.length) notes.push({
        path: `${base}/设定/背景.md`, title: '背景',
        text: frontmatter({ title: '背景', kind: '设定', bookId, runId }) + `# 背景\n\n${rows.join('\n')}\n`
      })
    }
  }
  if (stageId === 'S3') {
    for (const person of Array.isArray(outputs.cast) ? outputs.cast : []) {
      if (t(person?.name)) notes.push(personNote({ bookId, runId, kind: '人物', person, isAntagonist: false }))
    }
    const ant = outputs.antagonist && typeof outputs.antagonist === 'object' ? outputs.antagonist : null
    if (ant && t(ant.name)) notes.push(personNote({ bookId, runId, kind: '人物', person: ant, isAntagonist: true }))
    const rels = Array.isArray(outputs.relations) ? outputs.relations : []
    if (rels.length) {
      const rows = rels.map((r) => `- ${t(r?.from)} → ${t(r?.to)}：${t(r?.type)}`).filter((l) => l.length > 4)
      if (rows.length) notes.push({
        path: `${base}/人物/关系.md`, title: '关系',
        text: frontmatter({ title: '关系', kind: '人物', bookId, runId }) + `# 关系\n\n${rows.join('\n')}\n`
      })
    }
  }
  if (stageId === 'S3.5') {
    const pov = outputs.pov && typeof outputs.pov === 'object' ? outputs.pov : null
    const addressMap = outputs.addressMap && typeof outputs.addressMap === 'object' ? outputs.addressMap : {}
    const infoGap = Array.isArray(outputs.infoGap) ? outputs.infoGap : []
    const tricks = Array.isArray(outputs.tricks) ? outputs.tricks : []
    const addrLines = Object.entries(addressMap).map(([name, aliases]) => `- ${name}：${(Array.isArray(aliases) ? aliases : [aliases]).map(t).filter(Boolean).join('、')}`).filter((l) => l.length > 2)
    const gapLines = infoGap.map((g) => `- 拍 ${g?.beat ?? '—'}｜${t(g?.who)}：${t(g?.what)}`).filter((l) => l.length > 4)
    const trickLines = tricks.map((tr) => `- ${t(tr?.name)}：埋于拍 ${tr?.setupBeat ?? '—'}，兑现在拍 ${tr?.payBeat ?? '—'}`).filter((l) => l.length > 4)
    const rows = [
      pov ? section('主视角', [t(pov.who) && `- 谁：${t(pov.who)}`, t(pov.position) && `- 位置：${t(pov.position)}`, t(pov.blindSpot) && `- 看不见：${t(pov.blindSpot)}`].filter(Boolean).join('\n')) : '',
      addrLines.length ? section('称呼映射', addrLines.join('\n')) : '',
      gapLines.length ? section('信息差账本', gapLines.join('\n')) : '',
      trickLines.length ? section('诡计', trickLines.join('\n')) : ''
    ].filter(Boolean).join('\n')
    if (rows) notes.push({
      path: `${base}/设定/视角与信息差.md`, title: '视角与信息差',
      text: frontmatter({ title: '视角与信息差', kind: '设定', bookId, runId }) + `# 视角与信息差\n\n${rows}\n`
    })
    const steps = Array.isArray(outputs.planSteps) ? outputs.planSteps : []
    if (steps.length) {
      const rows2 = steps.map((s) => `- ${t(s?.when)}｜${t(s?.what)}｜凭证：${t(s?.evidence)}｜落点：${t(s?.landedAt)}`).filter((l) => l.length > 8)
      if (rows2.length) notes.push({
        path: `${base}/设定/计划表.md`, title: '计划表',
        text: frontmatter({ title: '计划表', kind: '设定', bookId, runId }) + `# 计划表（主角提前做完的事）\n\n${rows2.join('\n')}\n`
      })
    }
  }
  if (stageId === 'S4.8') {
    const rhythm = outputs.rhythm && typeof outputs.rhythm === 'object' ? outputs.rhythm : outputs
    const concepts = Array.isArray(rhythm?.concepts) ? rhythm.concepts.filter((c) => c && t(c.term)) : []
    if (concepts.length) {
      const rows = concepts.map((c) => `- **${t(c.term)}**（拍 ${c?.beat ?? '—'}）：${t(c.impression)}\n  - 讲法：${t(c.method)}`).join('\n')
      notes.push({
        path: `${base}/设定/新概念.md`, title: '新概念',
        text: frontmatter({ title: '新概念', kind: '设定', bookId, runId }) + `# 新概念首现\n\n${rows}\n`
      })
    }
  }
  return notes
}

/** 阶段提示用的世界书摘要：只给索引/短摘要（归档区优先，其次标题命中作者输入的词条）。 */
export function worldbookBriefFromIndex(index, { bookId = '', characters = [] } = {}) {
  const notes = Array.isArray(index?.notes) ? index.notes.filter((n) => !n.isTagNote && !String(n.path || '').includes('/.')) : []
  if (!notes.length) return ''
  const names = (Array.isArray(characters) ? characters : []).map(t).filter(Boolean)
  const archivePrefix = `${WB_DIR}/方案/${safeName(bookId)}/`
  const chosen = notes.filter((n) => {
    const path = String(n.path || '')
    if (path.startsWith(archivePrefix)) return true
    const hay = `${n.title || ''} ${(n.tags || []).join(' ')} ${path}`
    return names.some((name) => hay.includes(name))
  }).slice(0, 12)
  if (!chosen.length) return ''
  const lines = chosen.map((n) => `- ${n.path}｜「${n.title}」${Array.isArray(n.tags) && n.tags.length ? '（#' + n.tags.join(' #') + '）' : ''}：${t(n.excerpt).slice(0, 80)}`)
  return ['【世界书（事实与设定档案；需要全文用 read_worldbook 按路径/标签查）】', ...lines].join('\n')
}
