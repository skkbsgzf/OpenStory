/**
 * 正文 → 剧本 一次性转换器 v2（按应用原生剧本格式产出）。
 *
 * v2 相对 v1 的三处修正（作者 2026-11-29 指出）：
 *   ① 格式：输出 App 原生标记（`# 幕` / `*〔场景：…〕*` / `**角色**（提示）：台词`），
 *      不再用 Fountain——Fountain 的中文支持弱（无大小写、靠缩进），App 也解析不了。
 *   ② 颗粒度：长段落按句拆成多个动作行（一句一行，符合剧本「一个动作一个节拍」）。
 *   ③ 间接引语转直接引语：正文「真人道：天师性好清高……」→ `**真人**：天师性好清高……`，
 *      这才是能让剧本有对白的关键——原样本 10 回只有 9 处直接引号。
 *
 * 一次性单向：产出后作者自由改写，不回写正文。
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/* ---------- 词汇表（全部取自正文与 fact 既名词汇，不臆造）---------- */

const PLACES = [
  { re: /紫宸殿|禁院|殿上|殿门|早朝/g, name: '紫宸殿', int: true },
  { re: /东岳庙|庙里|庙前|庙中/g, name: '东岳庙', int: true },
  { re: /上清宫|伏魔殿|后殿|殿宇/g, name: '上清宫', int: true },
  { re: /白虎节堂|节堂/g, name: '白虎节堂', int: true },
  { re: /文殊院|山门|寺中|五台山/g, name: '五台山文殊院', int: true },
  { re: /郓城|县衙|阎婆家|楼上|地窖/g, name: '郓城县', int: true },
  { re: /史家村|庄上|庄院|庄前/g, name: '史家村', int: false },
  { re: /大相国寺|菜园/g, name: '大相国寺菜园', int: false },
  { re: /野猪林/g, name: '野猪林', int: false },
  { re: /草料场|山神庙/g, name: '山神庙', int: false },
  { re: /黄泥冈|松林/g, name: '黄泥冈', int: false },
  { re: /梁山泊|梁山|寨中/g, name: '梁山泊', int: false },
  { re: /桃花庄/g, name: '桃花庄', int: false },
  { re: /茶坊|酒楼|肉案|街上|市井|东京|东溪村/g, name: '东京街市', int: false },
  { re: /龙虎山|山路|上山|松石/g, name: '龙虎山', int: false },
  { re: /渭州|延安|华阴|沧州|信州|道路|途中|一路/g, name: '道路', int: false }
]

const TIMES = [
  { re: /五更|次日|早朝|天明|清晨/, name: '晨' },
  { re: /夜|连夜|三更|雪夜|昏夜/, name: '夜' },
  { re: /昏|暮|惨白|天色昏黄/, name: '昏' },
  { re: /大雪|雪/, name: '雪' }
]

const SAY_VERBS = '道|喝道|奏道|问道|说道|叹道|叫道|骂道|答道|禀道|劝道|笑道|哭道|念道|唱道|回说'

/** 已知人物／称谓（取自 fact character 条目 + 正文既称）。最长匹配。 */
const KNOWN_SPEAKERS = [
  '殿头官', '赵哲', '文彦博', '仁宗', '范仲淹', '洪信', '洪太尉', '太尉',
  '张天师', '天师', '住持真人', '真人', '王进', '高俅', '史进', '朱武', '陈达', '杨春',
  '鲁达', '鲁智深', '智深', '郑屠', '金老汉', '翠莲', '赵员外', '智真长老', '长老', '周通', '刘太公',
  '林冲', '林教头', '高衙内', '陆谦', '陆虞候', '董超', '薛霸', '锦儿', '张氏', '富安', '差拨',
  '杨志', '吴用', '晁盖', '公孙胜', '刘唐', '阮小二', '阮小五', '阮小七', '王伦', '柴进',
  '宋江', '阎婆惜', '阎婆', '张文远', '朱仝', '雷横', '何涛', '曹正', '李忠', '李吉', '梁中书',
  '内侍', '众人', '从人', '智清禅师'
].sort((a, b) => b.length - a.length)

/** 称谓归一。 */
const CANON = new Map([
  ['洪太尉', '洪信'], ['太尉', '洪信'], ['天师', '张天师'], ['住持真人', '真人'],
  ['林教头', '林冲'], ['鲁达', '鲁智深'], ['智深', '鲁智深'], ['陆虞候', '陆谦'],
  ['长老', '智真长老'], ['智清禅师', '智清禅师']
])

const canon = (name) => CANON.get(name) ?? name

function speakerFrom(before) {
  const tail = before.replace(/[，。！？、；：\s「」]/gu, '').slice(-14)
  let best = ''
  let bestEnd = -1
  for (const name of KNOWN_SPEAKERS) {
    const at = tail.lastIndexOf(name)
    if (at < 0) continue
    const end = at + name.length
    if (end > bestEnd) { bestEnd = end; best = name }
  }
  return best
}

/* ---------- 句级切分（颗粒度的关键）---------- */

/** 按句号切句，保留句末标点。引号内的句号不切（含嵌套层数）。 */
function splitSentences(para) {
  const out = []
  let buf = ''
  let depth = 0
  for (const ch of para) {
    if (ch === '「') depth += 1
    buf += ch
    if (ch === '」') { depth = Math.max(0, depth - 1); continue }
    // 只有引号外、且不在引号内的句末标点才切
    if (depth === 0 && /[。！？]/u.test(ch)) { out.push(buf.trim()); buf = '' }
  }
  if (buf.trim()) out.push(buf.trim())
  return out.filter(Boolean)
}

/** 句子是否属于「XX道：……」的说话引导（会被转成台词，不作为动作行）。 */
const LEAD_IN = new RegExp(`^([^，。！？]{0,14}?)(?:${SAY_VERBS})[：:]\\s*$`, 'u')

/** 从引导语里推断台词状态（括注）：情绪/动作/语气。取自原文措辞，不臆造。 */
const HINTS = [
  { re: /跌足/u, hint: '跌足' },
  { re: /沉吟/u, hint: '沉吟' },
  { re: /扶额|声音低/u, hint: '低声' },
  { re: /拱手|欠身|作揖/u, hint: '拱手' },
  { re: /喝(?:道|令)/u, hint: '厉声' },
  { re: /叹(?:道|息)/u, hint: '长叹' },
  { re: /哭(?:道|泣)/u, hint: '哽咽' },
  { re: /笑(?:道|着说)/u, hint: '含笑' },
  { re: /慌|急(?:道|忙)/u, hint: '慌张' },
  { re: /跪/u, hint: '跪下' },
  { re: /低声|小声/u, hint: '低声' },
  { re: /大怒|怒(?:道|喝)/u, hint: '怒' }
]

function hintFrom(lead) {
  for (const h of HINTS) if (h.re.test(lead)) return h.hint
  return ''
}

/** 把「……XX道：「……」」或「……XX道：……」拆成 {who, said, hint}；否则返回 null。 */
function asSpokenLine(sentence) {
  const verbRe = new RegExp(`(?:${SAY_VERBS})[：:]\\s*「`, 'u')
  const verbOnly = new RegExp(`(?:${SAY_VERBS})[：:]\\s*`, 'gu')

  // 形态一：带引号——以「最后一个说话动词 + 冒号 + 引号」为锚，前面整段都是引导语
  const quoteOpen = sentence.indexOf('「')
  if (quoteOpen >= 0) {
    const head = sentence.slice(0, quoteOpen)
    const m = new RegExp(`(?:${SAY_VERBS})[：:]\\s*$`, 'u').exec(head)
    if (!m) return null
    const lead = head.slice(0, m.index)
    const who = speakerFrom(lead)
    const closeAt = sentence.lastIndexOf('」')
    if (!who || closeAt < quoteOpen) return null
    const said = sentence.slice(quoteOpen + 1, closeAt).trim()
    if (!said) return null
    return { who: canon(who), said, hint: hintFrom(lead) }
  }

  // 形态二：间接引语——「……真人道：天师性好清高……」整句是转述
  const matches = [...sentence.matchAll(verbOnly)]
  if (!matches.length) return null
  const last = matches[matches.length - 1]
  const lead = sentence.slice(0, last.index)
  const said = sentence.slice(last.index + last[0].length).trim()
  const who = speakerFrom(lead)
  // 引导语里必须有明确说话人，转述内容足够长且像完整话
  if (!who || said.length < 10) return null
  if (!/[。！？，]/u.test(said)) return null
  return { who: canon(who), said, hint: hintFrom(lead) }
}

/* ---------- 场景标题 ---------- */

function sceneHeading(scopeText, chapterTitle) {
  let loc = ''
  let isInt = true
  let best = 0
  for (const place of PLACES) {
    place.re.lastIndex = 0
    const hits = (scopeText.match(place.re) || []).length
    if (hits > best) { best = hits; loc = place.name; isInt = place.int }
  }
  if (!loc) {
    const fromTitle = PLACES.find((p) => { p.re.lastIndex = 0; return p.re.test(chapterTitle) })
    if (fromTitle) { loc = fromTitle.name; isInt = fromTitle.int }
    else { loc = '场景'; isInt = true }
  }
  let time = '日'
  for (const t of TIMES) { if (t.re.test(scopeText)) { time = t.name; break } }
  return `*〔场景：${loc}${isInt ? '·内' : '·外'}／${time}〕*`
}

/* ---------- 主转换 ---------- */

export function convertChapter({ markdown, actIndex }) {
  const raw = String(markdown ?? '').replace(/\r\n?/gu, '\n')
  const blocks = raw.split(/\n{2,}/u).map((s) => s.trim()).filter(Boolean)
  const h1 = blocks.find((b) => /^#\s+/u.test(b)) || ''
  const title = h1.replace(/^#\s*/u, '').trim()

  // 按 `---` 切场景
  const scenes = []
  let cur = []
  for (const b of blocks) {
    if (/^#\s+/u.test(b)) continue
    if (b === '---') { if (cur.length) { scenes.push(cur); cur = [] } continue }
    cur.push(b)
  }
  if (cur.length) scenes.push(cur)

  const out = [`# 第 ${actIndex} 幕　${title}`, '']
  const cast = new Set()

  scenes.forEach((scene, si) => {
    const scope = scene.join('')
    if (si > 0) {
      out.push('')
      out.push('**切至：下一场**')
      out.push('')
    }
    out.push(sceneHeading(scope, title))
    out.push('')

    for (const para of scene) {
      // 引诗/回末对句：转成旁白（画外音），保留原文
      if (/^>/u.test(para)) {
        out.push(`**旁白**：${para.replace(/^>\s*/u, '')}`)
        out.push('')
        cast.add('旁白')
        continue
      }
      const sentences = splitSentences(para)
      for (const s of sentences) {
        // 回末套语不出现在剧本里
        if (/^毕竟|且听下回分解|正是[：:]?$/u.test(s)) continue
        const spoken = asSpokenLine(s)
        if (spoken) {
          const hint = spoken.hint ? `（${spoken.hint}）` : ''
          out.push(`**${spoken.who}**${hint}：${spoken.said}`)
          out.push('')
          cast.add(spoken.who)
          continue
        }
        // 纯引导语（「真人道：」后面没内容）丢弃
        if (LEAD_IN.test(s)) continue
        out.push(s)
        out.push('')
      }
    }
  })

  out.push('*〔幕落〕*')
  out.push('')
  return { text: out.join('\n'), cast: [...cast], scenes: scenes.length }
}

/* ---------- CLI ---------- */

const REPO = process.cwd()
const CHAPTER_DIR = join(REPO, 'samples', '水浒传', '正文')
const OUT_DIR = join(REPO, '..', 'os-script-out')

const files = readdirSync(CHAPTER_DIR).filter((n) => n.endsWith('.md')).sort()
const parts = []
const allCast = new Set()
let totalScenes = 0
files.forEach((name, i) => {
  const res = convertChapter({ markdown: readFileSync(join(CHAPTER_DIR, name), 'utf8'), actIndex: i + 1 })
  res.cast.forEach((c) => allCast.add(c))
  totalScenes += res.scenes
  parts.push(res.text)
})

mkdirSync(OUT_DIR, { recursive: true })
const outFile = join(OUT_DIR, '水浒传-前10章.md')
writeFileSync(outFile, parts.join('\n'), 'utf8')

const joined = parts.join('')
console.log(JSON.stringify({
  ok: true,
  file: outFile,
  acts: files.length,
  scenes: totalScenes,
  chars: joined.replace(/\s/gu, '').length,
  dialogueLines: (joined.match(/^\*\*[^*]+\*\*[：:]/gmu) || []).length,
  cast: [...allCast]
}, null, 2))
