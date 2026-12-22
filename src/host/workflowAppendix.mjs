/**
 * OS-339：运行附卷（替代旧「透明交付件」的附录 A/B；方案交付件只留纯方案）。
 * 把 record.transparency 里已有、但无处可读的「宝藏」渲染成人能读的 markdown：
 * 选题分岔／作家人格本次怎么改／查书出处要点／工具归属／主编阶段轨迹／写手每节执行轨迹
 * （任务、工具调用、自检与改稿读数、主编回批）／流程遵循度审计。纯函数、零 I/O、不含正文全文。
 */
const t = (v) => String(v ?? '').trim()
const clip = (v, n = 160) => { const s = t(v).replace(/\s+/gu, ' '); return s.length > n ? s.slice(0, n) + '…' : s }
const oneLine = (v) => t(v).replace(/\n+/gu, ' ')
const fence = (body, lang = 'text') => '```' + lang + '\n' + String(body ?? '').trim() + '\n```'

function exploreSection(explore) {
  if (!explore || typeof explore !== 'object') return []
  const out = []
  const user = explore.user && typeof explore.user === 'object' ? explore.user : null
  const candidates = Array.isArray(explore.candidates) ? explore.candidates : []
  const pick = explore.pick && typeof explore.pick === 'object' ? explore.pick : null
  if (!t(explore.seed) && !user && !candidates.length && !pick) return []
  out.push('### 选题前的分岔')
  if (t(explore.seed)) out.push('- **种子**：' + oneLine(explore.seed))
  if (user && (t(user.label) || t(user.direction))) {
    out.push('- **作者参与分岔**：' + [t(user.label) && '「' + t(user.label) + '」', t(user.direction) && clip(user.direction, 220)].filter(Boolean).join(' '))
    if (t(user.notes)) out.push('  - 补充细节：' + clip(user.notes, 220))
  }
  if (candidates.length) {
    out.push('- **先摆开，再选**：')
    for (const c of candidates.slice(0, 8)) {
      if (!c || typeof c !== 'object') continue
      const chosen = pick && t(pick.chosen) && t(pick.chosen) === t(c.id) ? '（选中）' : ''
      out.push(`  - ${t(c.id) || '·'}${chosen}｜换法：${clip(c.move, 110)}｜最亮一下：${clip(c.spark, 110)}`)
      if (t(c.take)) out.push(`    - 走法：${clip(c.take, 140)}`)
    }
  }
  if (pick) {
    if (t(pick.why)) out.push('- **为什么选它**：' + clip(pick.why, 260))
    const merged = Array.isArray(pick.merged) ? pick.merged.map((m) => (typeof m === 'string' ? m : (m?.id || m?.what || ''))).filter(Boolean) : []
    const near = Array.isArray(pick.nearMiss) ? pick.nearMiss.map((m) => (typeof m === 'string' ? m : `${m?.id || ''}${m?.why ? '：' + m.why : ''}`)).filter(Boolean) : []
    if (merged.length) out.push('- 吸进来的亮点：' + merged.join('；'))
    if (near.length) out.push('- 最接近的落选：' + near.join('；'))
  }
  out.push('')
  return out
}

function personaSection(persona) {
  if (!persona || typeof persona !== 'object' || persona.available === false) return []
  const out = ['### 作家人格（本次怎么改的写法）']
  out.push('- **作家**：' + [t(persona.name), t(persona.id)].filter(Boolean).join('（') + (t(persona.id) ? '）' : ''))
  if (t(persona.note)) out.push('- **她怎么看这篇**：' + clip(persona.note, 500))
  const calls = Array.isArray(persona.calls) ? persona.calls : []
  if (calls.length) {
    const rows = calls.map((c) => {
      const tool = t(c.tool || c.from)
      if (tool === 'persona_stance') return `立场(「${clip(c.question, 40)}」→ ${(c.lens || []).join('、') || '无'})`
      if (tool === 'recall_persona') return `想起(「${clip(c.query, 30)}」→ ${(c.ids || []).join('、') || '没想起来'})`
      if (tool === 'read_memory') return `看记忆(${t(c.id)})`
      if (tool === 'read_persona') return `展开(${t(c.section)})`
      if (tool === 'write_study_note') return `记笔记(${t(c.title)})`
      return `${tool || '调用'}`
    })
    out.push('- **本次召回**：' + rows.join(' ｜ '))
  }
  out.push('')
  return out
}

function knowledgeSection(knowledge) {
  if (!knowledge || typeof knowledge !== 'object') return []
  const notes = Array.isArray(knowledge.notes) ? knowledge.notes : []
  const calls = Array.isArray(knowledge.calls) ? knowledge.calls : []
  if (!notes.length && !calls.length) return []
  const out = ['### 她翻过什么书（交给写手照此写）']
  if (calls.length) {
    out.push('- **查的过程**：' + calls.map((c) => {
      if (c.tool === 'recall_knowledge') return `翻书架(「${clip(c.query, 30)}」→ ${(c.ids || []).length ? (c.ids || []).join('、') : '没翻到'})`
      if (c.tool === 'read_knowledge') return `读《${t(c.title || c.documentRef)}》`
      return t(c.tool)
    }).join(' ｜ '))
  }
  if (notes.length) {
    for (const n of notes) {
      out.push(`- **${t(n.title || n.documentRef || '资料')}**（${t(n.libraryId)}›${t(n.documentRef)}）`)
      for (const p of Array.isArray(n.points) ? n.points : []) out.push('  > ' + clip(p, 200))
    }
  }
  out.push('')
  return out
}

function toolBelongingSection(tb) {
  if (!tb || typeof tb !== 'object') return []
  const lines = []
  for (const role of ['editor', 'writer']) for (const line of Array.isArray(tb[role]) ? tb[role] : []) lines.push(`- ${role === 'editor' ? '主编' : '写手'}：${line}`)
  return lines.length ? ['### 工具归属', ...lines, ''] : []
}

function editorTraceSection(editor) {
  if (!editor || typeof editor !== 'object') return []
  const out = ['## 二、主编阶段轨迹']
  out.push(`- 会话：持久单会话 · ${Number(editor.stages) || (editor.stageTraces || []).length} 段 · ${Number(editor.turns) || 0} 轮 · 工具 ${Number(editor.toolCalls) || 0} 次`)
  if (Array.isArray(editor.skills) && editor.skills.length) out.push('- 技能：' + editor.skills.join('、'))
  if (Array.isArray(editor.routedSkills) && editor.routedSkills.length) out.push('- 按需路由：' + editor.routedSkills.join('、'))
  if (t(editor.styleId)) out.push('- 文风参考：' + t(editor.styleId))
  if (Array.isArray(editor.toolManifest) && editor.toolManifest.length) out.push('- 工具：' + editor.toolManifest.join('、'))
  const traces = Array.isArray(editor.stageTraces) ? editor.stageTraces : []
  if (traces.length) {
    out.push('', '| 段 | 轮次 | 工具调用 | 产物摘要 |', '|---|---|---|---|')
    for (const row of traces) {
      out.push(`| ${t(row.stageId)} | ${Number(row.turns) || 0} | ${(row.toolNames || []).join('、') || '—'} | ${clip(row.outputPreview, 60).replace(/\|/gu, '\\|')} |`)
    }
  }
  out.push('')
  return out
}

function writerTrace(sections) {
  const out = ['## 三、写手每节执行轨迹']
  if (!Array.isArray(sections) || !sections.length) { out.push('（无写手节记录）', ''); return out }
  for (const sec of sections) {
    out.push(`### 第 ${sec.part}/${sec.total} 节（覆盖拍 ${sec.from}–${sec.to}）`, '')
    if (t(sec.delegation)) { out.push('实际收到的委派指令：', '', fence(sec.delegation), '') }
    const st = sec.stats || {}
    const dst = sec.draftStats || {}
    const line = [`本节目击：${Number(sec.turns) || 0} 轮，工具调用 ${Array.isArray(sec.toolCalls) ? sec.toolCalls.length : 0} 次，自检 ${Number(sec.checks) || 0} 次`]
    if (st.chars) line.push(`落笔 ${st.chars} 字／${(st.paras || []).length} 段（段均 ${st.avgPara || 0} 字）`)
    if (Number.isFinite(Number(sec.temperature))) line.push(`本节温度 ${sec.temperature}`)
    out.push('- ' + line.join('；'))
    const rev = sec.revise || {}
    if (rev.enabled) out.push(`- 改稿轮：${rev.rounds || 1} 轮 · ${rev.ok ? '已交稿' : '未完成'}${dst.chars ? `；草稿 ${dst.chars} 字 → 终稿 ${st.chars || 0} 字` : ''}${rev.revised ? '；**改稿后正文有变化**' : ''}`)
    const review = sec.review || {}
    const tex = review.texture
    if (tex) out.push(`- 草稿读数（只作观察）：引号对话 ${Math.round((tex.dialogueCharRatio || 0) * 100)}%；感官 ${tex.sensoryTotal || 0} 处；套词 ${tex.slopTotal || 0}；直陈心理 ${tex.tellingTotal || 0}；句长σ ${tex.sentenceStd || 0}${Array.isArray(tex.observations) && tex.observations.length ? '；观察：' + tex.observations.join('；') : ''}`)
    const lint = review.lint
    if (lint) out.push('- 可读性 lint：' + (lint.ok ? '通过' : (lint.warnings || []).map((w) => w.message).join('；')))
    const rep = sec.repeat || review.repeat
    if (rep) out.push(`- 重复读数：跨节 ${(rep.crossSection || []).length} 处；节内 ${(rep.inSection || []).length} 处${(rep.hotBigrams || []).length ? '；高频词 ' + rep.hotBigrams.slice(0, 5).map((x) => x.word + '×' + x.count).join('、') : ''}`)
    if (Array.isArray(review.rubric?.items) && review.rubric.items.length) out.push('- rubric 粗覆盖：' + review.rubric.items.map((it, i) => `${i + 1}) ${Math.round((it.coverage || 0) * 100)}%`).join(' '))
    const er = sec.editorReview || {}
    if (er.enabled || (er.notes || []).length) {
      out.push(`- 主编读稿回批：至多 ${er.annotations || 3} 条 · 实际 ${(er.notes || []).length} 条${er.fixes ? ' · 已按批注定点修改' : ''}`)
      for (const n of er.notes || []) {
        out.push(`  - 位置：${clip(n.where, 160)}`)
        if (t(n.issue)) out.push(`    - 问题：${clip(n.issue, 300)}`)
        if (t(n.fix)) out.push(`    - 改法：${clip(n.fix, 300)}`)
      }
    }
    const calls = Array.isArray(sec.toolCalls) ? sec.toolCalls : []
    if (calls.length) {
      out.push('', '| # | 工具 | 参数摘要 | 结果摘要 |', '|---|---|---|---|')
      calls.forEach((c, i) => out.push(`| ${i + 1} | ${t(c.name)} | ${clip(c.argsPreview, 70).replace(/\|/gu, '\\|')} | ${clip(c.resultPreview, 120).replace(/\|/gu, '\\|')} |`))
    }
    out.push('')
  }
  return out
}

/** 运行附卷 markdown。transparency＝record.transparency；其余为收尾时的引用信息。 */
export function buildRunAppendixMarkdown({
  bookId = '', title = '', runId = '', at = '', params = null, transparency = null,
  proseFile = '', plan = null, summary = null, worldbookFiles = []
} = {}) {
  const tr = transparency && typeof transparency === 'object' ? transparency : {}
  const lines = []
  lines.push('# 运行附卷 · ' + (title || bookId || '未命名'), '')
  lines.push(`- 作品：${t(bookId) || '—'}${proseFile ? ` · 正文 \`${t(proseFile)}\`` : ''}`)
  lines.push(`- 运行：\`${t(runId) || '—'}\` · 时间：${t(at) || '—'}`)
  if (params && typeof params === 'object' && Object.keys(params).length) lines.push('- 作者参数：' + JSON.stringify(params))
  if (summary && typeof summary === 'object') lines.push(`- 结果：${summary.done ? '完成' : '未完成'} · ${summary.passed ?? '—'}/${summary.total ?? '—'} 段通过${(summary.failedStages || []).length ? ' · 未过：' + summary.failedStages.join('、') : ''}`)
  if (plan && plan.batchId) lines.push(`- 方案批次：\`${t(plan.batchId)}\`${plan.file ? `（\`${t(plan.file)}\`）` : ''}`)
  if (Array.isArray(worldbookFiles) && worldbookFiles.length) lines.push('- 世界书归档：' + worldbookFiles.map((f) => '`' + f + '`').join('、'))
  lines.push('')
  const exp = exploreSection(tr.explore)
  const per = personaSection(tr.persona)
  const know = knowledgeSection(tr.knowledge)
  const tb = toolBelongingSection(tr.toolBelonging)
  if (exp.length || per.length || know.length || tb.length) {
    lines.push('## 一、灵感、人格与依据（旧透明件「剧情灵感大纲」的核心）', '')
    lines.push(...exp, ...per, ...know, ...tb)
  }
  lines.push(...editorTraceSection(tr.editor))
  lines.push(...writerTrace(tr.writer?.sections))
  lines.push('## 四、流程遵循度审计', '')
  const bp = tr.agents?.blueprint || {}
  if (Object.keys(bp).length) {
    lines.push(`- 主编：持久单会话 · ${bp.editorStageCalls ?? '—'} 段 · ${bp.editorTurns ?? '—'} 轮 · 工具 ${bp.editorToolCalls ?? '—'} 次`)
    lines.push(`- 写手：${bp.writerSubagentSections ?? '—'} 节 · 取上下文工具 ${bp.writerContextToolCalls ?? '—'} 次 · 自检 ${bp.writerSelfChecks ?? '—'} 次 · 改稿轮 ${bp.writerReviseRounds ?? '—'} · 主编回批 ${bp.writerEditorReviewNotes ?? '—'} 条／改 ${bp.writerEditorReviewFixes ?? '—'} 节`)
  }
  const art = tr.art && typeof tr.art === 'object' ? tr.art : {}
  if (art.judgment) {
    lines.push(`- 艺术读数：${t(art.judgment)}${Number.isFinite(Number(art.feelCoverage)) ? ` · feel 覆盖 ${Math.round(Number(art.feelCoverage) * 100)}%` : ''} · rubric ${Array.isArray(art.rubric) ? art.rubric.length : 0} 条 · motifs ${Array.isArray(art.motifs) ? art.motifs.length : 0} 个`)
  }
  lines.push('- 完整审计 JSON 见 `.openstory/workflow/<bookId>.json` 的 `transparency` 与 `process`。')
  lines.push('')
  return lines.join('\n').replace(/\s+$/u, '') + '\n'
}
