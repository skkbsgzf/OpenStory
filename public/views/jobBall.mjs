/**
 * 全局任务球（OS-80 / 2026-12-02 重做）：右下角悬浮球 + 后台任务面板。
 *
 * 版式规格（固化，改样式只改这里）：
 *   · 球 44px，图标 18px / stroke 1.8；运行中描边 accent，角标 17px。
 *   · 面板 340px，圆角 14，头部 44px，行距 10/14，分组标题 10.5px 大写间距。
 *   · 行：状态图标 16px（stroke 1.9）＋标题 12.5/600 ＋类型 chip 10/500 ＋状态 11/600；
 *     次行 11/400 meta；失败原因 11.5 danger，最多两行。
 *   · 空态一行文字，不用斜体。
 */

const ICONS = {
  ball: '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5h14v9H3z"/><path d="M3 10h4l1.5 2h3L13 10h4"/></svg>',
  done: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M5.2 8.2 7.2 10l3.6-3.8"/></svg>',
  failed: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/></svg>',
  cancelled: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M5.4 8h5.2"/></svg>',
  running: '<span class="jb-spin" aria-hidden="true"></span>'
}

function clockOf(value) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function renderJobBallHtml({ jobs, active = 0, open = false, esc, kindLabel = {}, stateLabel = {} } = {}) {
  const list = Array.isArray(jobs?.list) ? jobs.list : (Array.isArray(jobs) ? jobs : [])
  const running = list.filter((job) => job.state === 'running' || job.state === 'queued')
  const settled = list.filter((job) => ['done', 'failed', 'cancelled'].includes(job.state))
  const idle = !list.length && !active
  const title = idle ? '后台任务（暂无）' : `后台任务（${active} 进行中 / ${list.length} 总计）`

  const row = (job) => {
    const icon = job.state === 'done' ? ICONS.done : job.state === 'failed' ? ICONS.failed : job.state === 'cancelled' ? ICONS.cancelled : ICONS.running
    const last = job.state === 'running' || job.state === 'queued'
      ? (job.progress?.length ? job.progress[job.progress.length - 1].message : '排队中')
      : clockOf(job.endedAt || job.startedAt)
    const kind = kindLabel[job.kind] || job.kind
    return `<div class="jb-row" data-job-id="${esc(job.id)}">
      <span class="jb-ic ${esc(job.state)}">${icon}</span>
      <div class="jb-main">
        <div class="jb-line">
          <span class="jb-label">${esc(job.label || kind)}</span>
          <span class="jb-kind">${esc(kind)}</span>
          <span class="jb-state ${esc(job.state)}">${esc(stateLabel[job.state] || job.state)}</span>
        </div>
        ${job.error ? `<div class="jb-err">${esc(job.error)}</div>` : (last ? `<div class="jb-meta">${esc(last)}</div>` : '')}
      </div>
      ${['running', 'queued'].includes(job.state) ? `<button class="jb-x" data-action="job-cancel" data-job-id="${esc(job.id)}" title="取消任务" aria-label="取消任务">×</button>` : ''}
    </div>`
  }

  return `<div class="job-ball-wrap${open ? ' open' : ''}">
    <button class="job-ball${active > 0 ? ' busy' : ''}${idle ? ' idle' : ''}" data-action="job-ball-toggle" title="${esc(title)}" aria-label="${esc(title)}">
      <span class="jb-ic-ball">${ICONS.ball}</span>${active > 0 ? `<span class="jb-count">${active}</span>` : ''}
    </button>
    ${open ? `<div class="job-panel" role="dialog" aria-label="后台任务">
      <header class="jb-head">
        <span class="jb-title">后台任务</span>
        <span class="jb-sub">${active} 进行中 · ${settled.length} 已结束</span>
        <button class="jb-clear" data-action="job-clear" title="清空已结束">清空已完成</button>
      </header>
      <div class="jb-list">
        ${running.length ? `<div class="jb-group">进行中</div>${running.map(row).join('')}` : ''}
        ${settled.length ? `<div class="jb-group">已结束</div>${settled.slice(0, 10).map(row).join('')}` : ''}
        ${!running.length && !settled.length ? '<div class="jb-empty">暂无后台任务：生图、识图、智能分析这类长任务会出现在这里。</div>' : ''}
        ${!running.length && settled.length ? '<div class="jb-empty">没有进行中的任务。</div>' : ''}
      </div>
    </div>` : ''}
  </div>`
}
