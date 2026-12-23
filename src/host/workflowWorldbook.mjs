/**
 * OS-346：流水线事实 → 世界书词条（按世界书模板写，openstory.worldbook-entry@1）。
 *
 * 纯映射：输入阶段产物 → [{ path, title, text, kind }]；写入由 worldbook 适配器走规范写通道。
 * 规则：
 *   · 词条路径用世界书的类型目录（世界书/人物/<名>.md、设定/、事件/…），不再自造「方案归档」子树；
 *   · 字段与骨架一律走世界书模板（entryTemplates.mjs），流水线不自造小节名；
 *   · 首次出场按**拍**记（作者 2026-12-23 口径：出厂按拍）；
 *   · 只写本流水线生成的字段，不覆盖作者手写正文（同文跳过）。
 */
import { namingEntry } from '../protocol/naming.mjs'
import { renderEntryNote, entryTemplateOf } from '../protocol/worldbookEntryTemplate.mjs'

const WB_DIR = namingEntry('worldbook')?.dir || '世界书'
const t = (v) => String(v ?? '').trim()
const safeName = (s) => t(s).replace(/[\\/:*?"<>|]/gu, '').replace(/^\.+/u, '').slice(0, 60) || '未命名'

/** 流水线会写的类型目录（世界书自己的五类）。 */
const KIND_DIRS = Object.freeze(['人物', '场景', '道具', '事件', '设定'])

function extraFront(bookId, runId) {
  return {
    origin: 'workflow',
    bookId: t(bookId),
    ...(runId ? { runId: t(runId) } : {})
  }
}

function listOf(value) {
  if (Array.isArray(value)) return value.map((v) => t(v)).filter(Boolean)
  const s = t(value)
  if (!s) return []
  return s.split(/[、，,；;]/u).map((v) => t(v)).filter(Boolean)
}

/**
 * 首次出场拍：在主编单里找第一次提到这个人物的拍（按拍序）。
 * 没提到就落在第 1 拍（人物默认在开篇就在场）。
 */
export function firstBeatOf(name, rhythm) {
  const beats = Array.isArray(rhythm?.beats) ? rhythm.beats.slice().sort((a, b) => Number(a?.i) - Number(b?.i)) : []
  const who = t(name)
  if (!who || !beats.length) return 1
  for (const beat of beats) {
    const hay = [beat?.note, beat?.context, beat?.stage, beat?.inner, beat?.appearance, beat?.bridge, beat?.purpose]
      .map((v) => t(v)).join(' ')
    if (hay.includes(who)) return Number(beat?.i) || 1
  }
  return 1
}

/** 人物第一次出场那一拍里，主编给的亮相描写（写进人物词条的外貌体貌）。 */
function appearanceBeatOf(name, rhythm) {
  const beats = Array.isArray(rhythm?.beats) ? rhythm.beats.slice().sort((a, b) => Number(a?.i) - Number(b?.i)) : []
  const who = t(name)
  for (const beat of beats) {
    const text = t(beat?.appearance)
    if (text && (!who || text.includes(who))) return text
  }
  return ''
}

function personNote({ bookId, runId, person, isAntagonist, relations = [], rhythm = null }) {
  const name = safeName(person?.name)
  const alias = listOf(person?.alias)
  const firstBeat = firstBeatOf(person?.name, rhythm)
  const editorAppearance = appearanceBeatOf(person?.name, rhythm)
  const appearance = [t(person?.appearance), editorAppearance].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join('；')
  const relLines = relations
    .filter((r) => t(r?.from) === t(person?.name) || t(r?.to) === t(person?.name))
    .map((r) => `- ${t(r?.from)} → ${t(r?.to)}：${t(r?.type)}`)
  const others = relations
    .map((r) => (t(r?.from) === t(person?.name) ? t(r?.to) : t(r?.from)))
    .filter((n) => n && n !== t(person?.name))
  const fields = {
    alias,
    age: t(person?.age),
    identity: t(person?.standing),
    place: t(person?.place),
    firstBeat
  }
  const sections = {
    identity: t(person?.standing),
    appearance,
    belongings: t(person?.belongings),
    voice: t(person?.voice),
    habits: t(person?.actionHabit),
    state: t(person?.state),
    selfLie: t(person?.selfLie),
    hisLogic: t(person?.hisLogic),
    relations: relLines.join('\n'),
    evidence: t(person?.evidence),
    links: [...new Set(others)].map((n) => `[[${n}]]`).join(' ')
  }
  return {
    path: `${WB_DIR}/人物/${name}.md`,
    kind: '人物',
    title: t(person?.name),
    text: renderEntryNote({
      kind: '人物',
      title: t(person?.name),
      fields,
      sections,
      tags: ['人物', isAntagonist ? '对手' : '主角'],
      extra: extraFront(bookId, runId)
    })
  }
}

function settingNote({ bookId, runId, title, sections = {}, fields = {}, kind = '设定', tags = [] }) {
  return {
    path: `${WB_DIR}/${kind}/${safeName(title)}.md`,
    kind,
    title: t(title),
    text: renderEntryNote({
      kind,
      title: t(title),
      fields,
      sections,
      tags: [kind, ...tags],
      extra: extraFront(bookId, runId)
    })
  }
}

/**
 * 生成某一阶段要归档的世界书词条。
 * @param {object} input
 * @param {string} input.stageId 阶段 id（S0.5 / S3 / S3.5 / S4.8）
 * @param {object} input.outputs 该阶段产物
 * @param {object} input.context 其它阶段产物（{ S3, S4.8 }）——S4.8 归档人物词条时要用 S3 的人物表
 */
export function buildWorldbookArchive({ bookId = '', runId = '', stageId = '', outputs = null, context = {} } = {}) {
  if (!outputs || typeof outputs !== 'object') return []
  const notes = []
  const cast = Array.isArray(outputs.cast) ? outputs.cast : []
  const antagonist = outputs.antagonist && typeof outputs.antagonist === 'object' ? outputs.antagonist : null
  const relations = Array.isArray(outputs.relations) ? outputs.relations : []

  if (stageId === 'S0.5') {
    // S0.5 的产物形状是 { topic: parsed }，parsed 里还有一层 topic（内层才是 title/angle/setting）。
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
      if (rows.length) {
        notes.push(settingNote({
          bookId, runId, title: '背景', kind: '设定',
          sections: {
            rule: rows.join('\n'),
            scope: '全篇通用的世界规则与背景锚（地点／年头／世道）；细节词条各自成篇。'
          },
          fields: { place: t(setting?.place), year: t(setting?.year) }
        }))
      }
    }
  }

  if (stageId === 'S3') {
    for (const person of cast) if (t(person?.name)) notes.push(personNote({ bookId, runId, person, isAntagonist: false, relations }))
    if (antagonist && t(antagonist.name)) notes.push(personNote({ bookId, runId, person: antagonist, isAntagonist: true, relations }))
    if (relations.length) {
      const rows = relations.map((r) => `- ${t(r?.from)} → ${t(r?.to)}：${t(r?.type)}`).filter((l) => l.length > 4)
      if (rows.length) {
        notes.push(settingNote({
          bookId, runId, title: '人物关系', kind: '设定',
          sections: { rule: rows.join('\n'), scope: '人物之间的关系与利害；人物词条里各自也链回这里。' },
          tags: ['关系']
        }))
      }
    }
  }

  if (stageId === 'S3.5') {
    const pov = outputs.pov && typeof outputs.pov === 'object' ? outputs.pov : null
    const addressMap = outputs.addressMap && typeof outputs.addressMap === 'object' ? outputs.addressMap : {}
    const infoGap = Array.isArray(outputs.infoGap) ? outputs.infoGap : []
    const tricks = Array.isArray(outputs.tricks) ? outputs.tricks : []
    const addrLines = Object.entries(addressMap).map(([name, aliases]) => `- ${name}：${listOf(aliases).join('、')}`).filter((l) => l.length > 2)
    const gapLines = infoGap.map((g) => `- 拍 ${g?.beat ?? '—'}｜${t(g?.who)}：${t(g?.what)}`).filter((l) => l.length > 4)
    const trickLines = tricks.map((tr) => `- ${t(tr?.name)}：埋于拍 ${tr?.setupBeat ?? '—'}，兑现在拍 ${tr?.payBeat ?? '—'}`).filter((l) => l.length > 4)
    const rows = [
      pov ? [`- 谁：${t(pov.who)}`, `- 位置：${t(pov.position)}`, `- 看不见：${t(pov.blindSpot)}`].filter((l) => !l.endsWith('：')).join('\n') : '',
      addrLines.join('\n'),
      gapLines.join('\n'),
      trickLines.join('\n')
    ].filter(Boolean).join('\n')
    if (rows) {
      notes.push(settingNote({
        bookId, runId, title: '视角与信息差', kind: '设定',
        sections: {
          rule: rows,
          scope: '主视角与读者信息差账本：谁在第几拍还不知道什么，由谁在哪一拍补上。'
        },
        tags: ['信息差']
      }))
    }
    const steps = Array.isArray(outputs.planSteps) ? outputs.planSteps : []
    if (steps.length) {
      const rows2 = steps.map((s) => `- ${t(s?.when)}｜${t(s?.what)}｜凭证：${t(s?.evidence)}｜落点：${t(s?.landedAt)}`).filter((l) => l.length > 8)
      if (rows2.length) {
        notes.push(settingNote({
          bookId, runId, title: '计划表', kind: '事件',
          sections: { when: '主角提前做完的事（时间点见每行）', what: rows2, cost: '这些事是他为今天准备的代价。' },
          tags: ['计划']
        }))
      }
    }
  }

  if (stageId === 'S4.8') {
    const rhythm = outputs.rhythm && typeof outputs.rhythm === 'object' ? outputs.rhythm : outputs
    const concepts = Array.isArray(rhythm?.concepts) ? rhythm.concepts.filter((c) => c && t(c.term)) : []
    if (concepts.length) {
      const rows = concepts.map((c) => `- **${t(c.term)}**（拍 ${c?.beat ?? '—'}）：${t(c.impression)}\n  - 讲法：${t(c.method)}`).join('\n')
      notes.push(settingNote({
        bookId, runId, title: '新概念', kind: '设定',
        sections: { rule: rows, scope: '新概念首现的讲法：读者第一次见到它时该懂什么；词条释义另立。' },
        tags: ['概念']
      }))
    }
    // 人物词条在此再写一次：补上「首次出场（拍）」与主编给的亮相描写（作者口径：出厂按拍）。
    const s3 = context?.S3 && typeof context.S3 === 'object' ? context.S3 : null
    if (s3) {
      const s3Cast = Array.isArray(s3.cast) ? s3.cast : []
      const s3Ant = s3.antagonist && typeof s3.antagonist === 'object' ? s3.antagonist : null
      const s3Rels = Array.isArray(s3.relations) ? s3.relations : []
      for (const person of s3Cast) if (t(person?.name)) notes.push(personNote({ bookId, runId, person, isAntagonist: false, relations: s3Rels, rhythm }))
      if (s3Ant && t(s3Ant.name)) notes.push(personNote({ bookId, runId, person: s3Ant, isAntagonist: true, relations: s3Rels, rhythm }))
    }
  }

  return notes
}

/** 阶段提示用的世界书摘要：只给索引/短摘要（类型目录优先，其次标题命中作者输入的词条）。 */
export function worldbookBriefFromIndex(index, { bookId = '', characters = [] } = {}) {
  const notes = Array.isArray(index?.notes) ? index.notes.filter((n) => !n.isTagNote && !String(n.path || '').includes('/.')) : []
  if (!notes.length) return ''
  const names = (Array.isArray(characters) ? characters : []).map(t).filter(Boolean)
  const typePrefixes = KIND_DIRS.map((dir) => `${WB_DIR}/${dir}/`)
  const chosen = notes.filter((n) => {
    const path = String(n.path || '')
    if (typePrefixes.some((prefix) => path.startsWith(prefix))) return true
    const hay = `${n.title || ''} ${(n.tags || []).join(' ')} ${path}`
    return names.some((name) => hay.includes(name))
  }).slice(0, 12)
  if (!chosen.length) return ''
  const lines = chosen.map((n) => `- ${n.path}｜「${n.title}」${n.kind ? `［${n.kind}］` : ''}${Array.isArray(n.tags) && n.tags.length ? `（#${n.tags.join(' #')}）` : ''}：${t(n.excerpt).slice(0, 80)}`)
  return ['【世界书（事实与设定档案；需要全文用 read_worldbook 按路径/类型查）】', ...lines].join('\n')
}

export { entryTemplateOf }
