/**
 * 内容形态识别（2026-12-02 作者裁定「剧本也写正文/」）。
 *
 * 剧本不再是独立 carrier，也不靠目录区分——同一个 `正文/` 里可以同时放小说和剧本。
 * 所以渲染器由**文件内容**决定：
 *   · 有 `# 第N幕` / `# 第N场` 这类幕场标题，或有多行 `**角色**：台词` → 剧本
 *   · 其余 → 小说／短故事（同一套 markdown 渲染）
 *
 * 判据保守：宁可把剧本当小说渲染，也不把小说误判成剧本（后者会用错版式）。
 * 纯函数：入参文本，出口 `'script' | 'prose'`，不读磁盘不碰 DOM。
 */

const ACT_RE = /^\s*#{1,3}\s*第?\s*[一二三四五六七八九十百\d]+\s*[幕场]/mu
const LINE_RE = /^\s*\*\*[^*\n]{1,12}\*\*\s*(?:[（(][^）)\n]*[）)])?\s*[:：]/mu

/** 一行里像不像剧本台词（`**角色**：…`）。 */
export function isScriptDialogueLine(line) {
  return LINE_RE.test(String(line ?? ''))
}

/** 文本形态：'script' 或 'prose'。 */
export function detectTextForm(source) {
  const text = String(source ?? '')
  if (!text.trim()) return 'prose'
  if (ACT_RE.test(text)) return 'script'
  // 台词行数 ≥2 才判剧本：单句可能是引语摘录，不足以换版式
  const dialogueHits = text.split('\n').filter((line) => isScriptDialogueLine(line)).length
  return dialogueHits >= 2 ? 'script' : 'prose'
}

/** 文件名形态（只看扩展名与常见命名，不读内容）——列表排序/图标用。 */
export function detectPathForm(file) {
  const name = String(file ?? '')
  if (/剧本\//u.test(name)) return 'script'
  if (/短故事\//u.test(name)) return 'short'
  return 'novel'
}
