/**
 * 世界书词条模板（openstory.worldbook-entry@1）——类型、字段骨架与渲染。
 *
 * 为什么有它（作者 2026-12-23）：事实只保留世界书一处；词条要有基础信息与固定骨架，
 * 不能由写入方（流水线/工具）各写各的。本文件是**唯一真源**：模板定义、字段表与渲染。
 *
 * 边界：
 *   · 作者手写词条不受模板约束——模板只给缺省骨架与字段提示，不强制校验；
 *   · 只做纯函数（不碰磁盘、不 import node: 模块），供世界书模块、流水线与测试共用；
 *   · `kind: tag` 是标签笔记的保留值（referenceStore 用它识别标签定义），类型名不得与之冲突。
 */

export const ENTRY_SPEC = 'openstory.worldbook-entry@1'

/** 五类词条（沿用世界书页面按首标签的分组口径）。 */
export const ENTRY_KINDS = Object.freeze(['人物', '场景', '道具', '事件', '设定'])

/**
 * 字段表：`front` 进 frontmatter（可查询、可被 Agent 索引用），`body` 是正文小节。
 * required 只表示「建议有」，缺了不拦作者手写（作者手写优先）。
 */
export const ENTRY_TEMPLATES = Object.freeze({
  人物: Object.freeze({
    id: 'character',
    label: '人物',
    front: Object.freeze([
      { key: 'alias', label: '别称', list: true },
      { key: 'age', label: '年龄与性别' },
      { key: 'identity', label: '身份与势力' },
      { key: 'place', label: '所属地点' },
      { key: 'firstBeat', label: '首次出场（拍）' },
      { key: 'firstChapter', label: '首次出场（章）' }
    ]),
    body: Object.freeze([
      { key: 'identity', label: '身份与势力', hint: '他在宗门/世界里是什么位置；能决定他说多硬的话' },
      { key: 'appearance', label: '外貌体貌', hint: '2–3 样只属于这个人的；只给一次，后面能接住' },
      { key: 'belongings', label: '衣着与随身物', hint: '让读者凭物认人；磨损、缝补、缺角都是细节' },
      { key: 'voice', label: '声口', hint: '称谓／口癖≤2／句长与省字／回避方式；只作用于台词与人物内心，不作用于叙述句' },
      { key: 'habits', label: '动作与习惯', hint: '习惯动作、小动作、下意识反应；嘴上与手上可以不一致' },
      { key: 'state', label: '此刻状态', hint: '时间点／身体／情绪／想要什么／藏着什么' },
      { key: 'selfLie', label: '自欺', hint: '他深信不疑、却经不起对照的那句' },
      { key: 'hisLogic', label: '他为什么觉得自己没错', hint: '对手的道理要读者也读得懂' },
      { key: 'relations', label: '关系', hint: '谁 → 谁：什么关系' },
      { key: 'evidence', label: '关键物证与账目', hint: '能拿出来对账的东西' },
      { key: 'links', label: '相关条目', hint: '双链（如 [[试剑台]]、[[条目:xxx]]）' }
    ])
  }),
  场景: Object.freeze({
    id: 'place',
    label: '场景',
    front: Object.freeze([
      { key: 'place', label: '地点' },
      { key: 'firstBeat', label: '首次出场（拍）' },
      { key: 'firstChapter', label: '首次出场（章）' }
    ]),
    body: Object.freeze([
      { key: 'look', label: '可见的样子', hint: '读者第一眼看到什么：光线、声音、气味、几样标志物' },
      { key: 'rules', label: '这里的规矩', hint: '这地方怎么运转；能一句话说清最好' },
      { key: 'links', label: '相关条目', hint: '双链' }
    ])
  }),
  道具: Object.freeze({
    id: 'item',
    label: '道具',
    front: Object.freeze([
      { key: 'firstBeat', label: '首次出场（拍）' },
      { key: 'firstChapter', label: '首次出场（章）' }
    ]),
    body: Object.freeze([
      { key: 'look', label: '样子', hint: '什么样；旧了、缺了、被人用过的痕迹' },
      { key: 'use', label: '用途与来历', hint: '谁在用、从哪来、为什么重要' },
      { key: 'links', label: '相关条目', hint: '双链' }
    ])
  }),
  事件: Object.freeze({
    id: 'event',
    label: '事件',
    front: Object.freeze([
      { key: 'firstBeat', label: '首次出场（拍）' },
      { key: 'firstChapter', label: '首次出场（章）' }
    ]),
    body: Object.freeze([
      { key: 'when', label: '何时何地', hint: '时间点与地点' },
      { key: 'what', label: '发生了什么', hint: '谁做了什么、结果是什么' },
      { key: 'cost', label: '代价', hint: '不可逆的那一笔' },
      { key: 'links', label: '相关条目', hint: '双链' }
    ])
  }),
  设定: Object.freeze({
    id: 'setting',
    label: '设定',
    front: Object.freeze([
      { key: 'firstBeat', label: '首次出场（拍）' },
      { key: 'firstChapter', label: '首次出场（章）' }
    ]),
    body: Object.freeze([
      { key: 'rule', label: '规则', hint: '世界怎么运转；读者第一次见到就要懂' },
      { key: 'scope', label: '适用范围', hint: '对谁、在哪儿成立' },
      { key: 'links', label: '相关条目', hint: '双链' }
    ])
  })
})

/** 取模板（未知类型回落到「设定」，不抛错）。 */
export function entryTemplateOf(kind) {
  const key = String(kind ?? '').trim()
  return ENTRY_TEMPLATES[key] || ENTRY_TEMPLATES['设定']
}

/** 词条类型名（frontmatter `kind` 用；`tag` 是标签笔记保留值，不可用作类型）。 */
export function entryKindOf(value) {
  const key = String(value ?? '').trim()
  return key && key !== 'tag' && ENTRY_TEMPLATES[key] ? key : ''
}

const t = (v) => String(v ?? '').trim()

function yamlScalar(value) {
  const s = t(value)
  if (!s) return ''
  return /[:#\[\]{},&*!|>'"%@`]|^\s|\s$|^-$/u.test(s) ? JSON.stringify(s) : s
}

/** 序列化成最小 YAML（标量／flow 数组），与 referenceStore 的解析口径对齐。 */
export function serializeEntryFrontmatter(data) {
  const lines = ['---']
  for (const [key, value] of Object.entries(data || {})) {
    if (!/^[A-Za-z_][\w-]*$/u.test(key)) continue
    if (Array.isArray(value)) {
      const items = value.map((v) => t(v)).filter(Boolean)
      if (!items.length) continue
      if (items.every((x) => !/[,:[\]{}"']/u.test(x)) && items.join(', ').length < 60) {
        lines.push(`${key}: [${items.join(', ')}]`)
      } else {
        lines.push(`${key}:`)
        for (const item of items) lines.push(`  - ${item}`)
      }
      continue
    }
    if (value === null || value === undefined) continue
    const s2 = t(value)
    if (!s2) continue
    lines.push(`${key}: ${yamlScalar(s2)}`)
  }
  lines.push('---')
  return lines.join('\n')
}

/**
 * 渲染一篇词条。
 * @param {object} input
 * @param {string} input.kind 类型（人物/场景/道具/事件/设定）
 * @param {string} input.title 标题
 * @param {object} input.fields frontmatter 字段（键见模板 front）
 * @param {object} input.sections 正文小节（键见模板 body）
 * @param {string[]} input.tags 标签（第一个通常是类型）
 * @param {object} input.extra 额外 frontmatter（origin/bookId/runId 等）
 */
export function renderEntryNote({ kind = '设定', title = '', fields = {}, sections = {}, tags = [], extra = {} } = {}) {
  const template = entryTemplateOf(kind)
  const frontData = {}
  for (const spec of template.front) {
    const value = fields?.[spec.key]
    if (value === null || value === undefined) continue
    if (Array.isArray(value)) {
      const items = value.map((v) => t(v)).filter(Boolean)
      if (items.length) frontData[spec.key] = items
      continue
    }
    const s2 = t(value)
    if (s2) frontData[spec.key] = s2
  }
  const front = {
    title: t(title),
    kind: template.label,
    ...(Array.isArray(tags) && tags.length ? { tags } : {}),
    ...frontData,
    ...extra
  }
  const lines = [serializeEntryFrontmatter(front), '']
  const body = []
  for (const spec of template.body) {
    const value = t(sections?.[spec.key])
    if (!value) continue
    body.push(`## ${spec.label}\n\n${value}`)
  }
  if (body.length) lines.push(body.join('\n\n'), '')
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}

/** 模板里缺哪些必填（给作者看的提示，不拦写入）。 */
export function missingEntryFields(kind, fields = {}) {
  const template = entryTemplateOf(kind)
  const missing = []
  for (const spec of template.front) {
    if (!spec.required) continue
    const value = fields?.[spec.key]
    if (value === null || value === undefined || t(value) === '' || (Array.isArray(value) && !value.length)) missing.push(spec.label)
  }
  return missing
}
