/**
 * OS-277 · 水浒前 10 回「拍级事件」重抽（数据单）。
 *
 * 纪律（与工单逐条对齐）：
 *   · 抽取处理器、prompt 常量、写通道全部复用 OS-267 的交付——本文件**不实现第二套抽取**；
 *     `INCREMENT_EXTRACT_SYSTEM_PROMPT` 直接 import，`buildIncrementEntries` 直接调，
 *     写走 `writeFactIncrement`（内部 = writeFactFile + .history 备份 + recordChange）。
 *   · 条目一律来自真实模型单发调用（runTextOnce，显式 env）；模型不可用/抽取条数不达标直接停线，
 *     不手写、不半手写、不把建议当产物。
 *   · 先在临时副本上走完整写协议，最后只把干净产物（主档、wiki、.operations.jsonl）装回样本库；
 *     `.history` 与 changelog 是写协议真实产生的证据，留在临时副本里，不进样例门面（S3.6）。
 *
 * 跑法：
 *   node tools/samples/resample-shuihu-10ch.mjs                # 重抽并装回 samples/水浒传
 *   node tools/samples/resample-shuihu-10ch.mjs --out <dir>     # 只在 <dir> 构建，不动样本库
 */
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { runTextOnce } from '../../src/host/providerTasks.mjs'
import {
  buildIncrementEntries,
  INCREMENT_EXTRACT_SYSTEM_PROMPT
} from '../../src/modules/fact/fact/increment.mjs'
import { writeFactIncrement } from '../../src/modules/fact/fact/incrementWrite.mjs'
import { readFactWiki, writeFactFile } from '../../src/modules/fact/fact/factFileStore.mjs'
import { DRAMATIC_FUNCTIONS, validateFactEntry } from '../../src/modules/fact/fact/domain/index.mjs'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const SAMPLE = join(REPO, 'samples', '水浒传')
const FACT_DIR = '故事源'
const BOOK_ID = 'shuihu'
const DOMAIN = '水浒传'
const CHAPTERS = 10
const MIN_PER_CHAPTER = 4
const MAX_PER_CHAPTER = 8
const MAX_ATTEMPTS = 4
// reasoning 模型会先花掉一部分预算思考；给足预算，空内容由下面的重试兜底，不手写补齐。
const MAX_TOKENS = 16000

function text(value) { return String(value ?? '').trim() }
function list(value) { return Array.isArray(value) ? value : [] }

/** 与 factIncrement.mjs:parseExtraction 同款（只剥 JSON 栅栏/前后噪声，不重写抽取逻辑）。 */
function parseExtraction(raw) {
  const clean = String(raw || '').replace(/^\s*```(?:json)?\s*/u, '').replace(/\s*```\s*$/u, '').trim()
  const start = clean.search(/[{[]/u)
  const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'))
  if (start < 0 || end <= start) throw Object.assign(new Error('模型没有返回 JSON'), { code: 'AGENT_UPSTREAM_ERROR' })
  try { return JSON.parse(clean.slice(start, end + 1)) } catch (error) {
    throw Object.assign(new Error(`抽取结果不是合法 JSON：${error.message}`), { code: 'AGENT_UPSTREAM_ERROR' })
  }
}

/**
 * OS-277 复核返工：把模型给出的 causes 前置「事件名」解析成条目 id（确定性映射，不是改写抽取内容）。
 * 解析不到的引用保留原名，随后由 factGraph 的悬空引用机制如实报告，绝不手写补 id。
 */
export function resolveCauseNamesToIds(entries = []) {
  const byName = new Map()
  for (const entry of entries) {
    const name = text(entry?.name)
    if (name && entry?.id) byName.set(name, entry.id)
  }
  return entries.map((entry) => {
    if (!Array.isArray(entry?.causes) || !entry.causes.length) return entry
    const causes = entry.causes.map((ref) => {
      const key = text(ref)
      return byName.get(key) || key
    })
    return { ...entry, causes }
  })
}

async function chapterFile(root, chapter) {
  const dir = join(root, '正文')
  const names = (await readdir(dir)).filter((name) => name.startsWith(String(chapter).padStart(3, '0')) && name.endsWith('.md')).sort()
  if (!names.length) throw Object.assign(new Error(`找不到第 ${chapter} 回正文`), { code: 'NOT_FOUND' })
  return { name: names[0], path: join(dir, names[0]) }
}

/**
 * 与 factIncrementPreview 的模型路径同构：system = 267 的同一常量；user = 现有条目/enrich 旁证/本章正文，
 * 末尾只补「本章 4–8 条 + 拍级字段」的量化口径（不另起第二份 prompt 常量）。
 */
function buildPrompt({ chapterText, existing, wiki }) {
  const index = JSON.stringify(existing.slice(0, 20).map((entry) => ({ name: entry.name, layer: entry.layer, open: entry.open })))
  const hints = JSON.stringify((wiki?.foreshadows || []).slice(0, 20))
  return `${INCREMENT_EXTRACT_SYSTEM_PROMPT}

现有条目：
${index}
enrich 旁证：
${hints}

本章正文：
${chapterText.slice(0, 12000)}

本章口径（必须严格照此 JSON 输出）：events 抽 ${MIN_PER_CHAPTER}–${MAX_PER_CHAPTER} 条（按发生顺序），**每条必须同时给**
name、text、function、causes、index、who、motivation、content、stateChange 九个键，缺一不可。
其中 name 是事件短名，text 是原文事实句，function 只取：推进/转折/揭示/压制/缓冲/铺垫/人物，
causes 是前置事件 name 的数组（可空），index 是本章内序（1..N 整数），who 是行动者，motivation 是动机，
content 是做了什么，stateChange 是导致的状态变化。
characters 每条必须给 name，可给 knowledge（fromEntry/kind 取 event|setting/atSpan）与 relations（to/type/how）。
本单不新增世界观条目：entities 固定输出空数组 []；characters 只给本章真正出场/被提及的人物。
输出示例：{"entities":[],"characters":[],"events":[{"name":"误开伏魔殿","text":"洪信强开伏魔殿","function":"揭示","causes":["天师试探"],"index":1,"who":"洪信","motivation":"不信劝阻","content":"强开伏魔殿","stateChange":"一百单八魔君散作金光"}]}
只输出 JSON，不要解释，不要省略任何键，不要中途截断。`
}

function validateExtraction(extraction, chapter) {
  const events = list(extraction?.events)
  if (events.length < MIN_PER_CHAPTER || events.length > MAX_PER_CHAPTER) {
    return { ok: false, reason: `第 ${chapter} 回 events=${events.length}，要求 ${MIN_PER_CHAPTER}–${MAX_PER_CHAPTER}` }
  }
  for (const [i, row] of events.entries()) {
    if (!text(row?.name) && !text(row?.text)) return { ok: false, reason: `第 ${chapter} 回 events[${i}] 缺 name/text` }
    if (!DRAMATIC_FUNCTIONS.includes(text(row?.function))) return { ok: false, reason: `第 ${chapter} 回 events[${i}] function 非法：${text(row.function)}` }
    if (!list(row?.causes).every((item) => typeof item === 'string' && item.trim())) {
      return { ok: false, reason: `第 ${chapter} 回 events[${i}] causes 必须是非空字符串数组` }
    }
  }
  for (const [i, row] of list(extraction?.characters).entries()) {
    if (!text(row?.name)) return { ok: false, reason: `第 ${chapter} 回 characters[${i}] 缺 name` }
    for (const record of list(row?.knowledge)) {
      if (!text(record?.fromEntry) || !['event', 'setting'].includes(text(record?.kind))) {
        return { ok: false, reason: `第 ${chapter} 回 characters[${i}] knowledge 形状非法` }
      }
    }
    for (const relation of list(row?.relations)) {
      if (!text(relation?.to)) return { ok: false, reason: `第 ${chapter} 回 characters[${i}] relations 缺 to` }
    }
  }
  return { ok: true }
}

function shallowPick(row, keys) {
  const out = {}
  for (const key of keys) if (typeof row?.[key] === 'string' && row[key].trim()) out[key] = text(row[key])
  return out
}

/** 把模型给出的拍级明细字段贴回 267 处理器生成的条目（只搬运模型原话，不补写内容）。 */
function annotateEntries(entries, extraction, chapter) {
  const rawEvents = list(extraction.events)
  const byName = new Map(rawEvents.map((row) => [text(row.name || row.text), row]))
  const out = []
  for (const entry of entries) {
    const next = { ...entry, status: 'adopted' }
    if (next.readerCognition !== undefined && (typeof next.readerCognition !== 'object' || Array.isArray(next.readerCognition))) delete next.readerCognition
    if (next.aliases !== undefined && !Array.isArray(next.aliases)) delete next.aliases
    if (entry.layer === 'plot' && !entry.hypothesis) {
      const raw = byName.get(text(entry.name)) ?? rawEvents[out.filter((e) => e.layer === 'plot').length]
      if (raw) {
        const index = Number.isInteger(raw.index) && raw.index >= 1 ? raw.index : (out.filter((e) => e.layer === 'plot').length + 1)
        next.index = index
        next.chapter = chapter
        next.causes = list(raw.causes).map(text).filter(Boolean)
        Object.assign(next, shallowPick(raw, ['who', 'content', 'motivation', 'stateChange']))
        if (text(raw.text)) next.fact = text(raw.text)
      }
    }
    if (entry.layer === 'character') {
      const raw = list(extraction.characters).find((row) => text(row.name) === text(entry.name))
      // 信封级归一化：模型偶尔把 knowledge 写成对象/字符串；非数组就当没抽到，不替它编造内容。
      if (next.knowledge !== undefined && !Array.isArray(next.knowledge)) delete next.knowledge
      if (next.readerCognition !== undefined && (typeof next.readerCognition !== 'object' || Array.isArray(next.readerCognition))) delete next.readerCognition
      // 校验器要求 knowledge 每条都带 {from,to} 对象；模型没给或形状不对时，
      // 用本章章号补一个确定性的时点窗（只补结构锚点，不动 fromEntry/kind 等模型原话）。
      if (next.knowledge?.length) {
        next.knowledge = next.knowledge.map((record) => {
          const span = record?.atSpan
          const validSpan = span && typeof span === 'object' && !Array.isArray(span)
            && ['from', 'to'].every((key) => span[key] === undefined || span[key] === null || Number.isInteger(span[key]))
          return {
            fromEntry: text(record.fromEntry), kind: text(record.kind),
            atSpan: validSpan ? span : { from: chapter, to: chapter }
          }
        })
      }
      if (raw?.relations?.length) next.relations = list(raw.relations).map((relation) => ({
        to: text(relation.to),
        ...(text(relation.type) ? { type: text(relation.type) } : {}),
        ...(text(relation.how) ? { how: text(relation.how) } : {})
      }))
    }
    out.push(next)
  }
  return out
}

function mergeEntries(oldEntries, batches) {
  const merged = new Map(oldEntries.map((entry) => [entry.id, { ...entry }]))
  for (const { entries } of batches) {
    for (const entry of entries) {
      const prev = merged.get(entry.id)
      // 人物：保留旧样本已落盘的塑造字段（definition/identity/castRole），只叠加本次真实抽到的 relations/knowledge。
      if (entry.layer === 'character' && prev) {
        merged.set(entry.id, {
          ...prev, ...entry,
          ...(prev.definition ? { definition: prev.definition } : {}),
          ...(prev.identity ? { identity: prev.identity } : {}),
          ...(prev.castRole ? { castRole: prev.castRole } : {}),
          ...(prev.knowledge?.length && !entry.knowledge?.length ? { knowledge: prev.knowledge } : {})
        })
      } else merged.set(entry.id, entry)
    }
  }
  // 剧情层整批换成拍级条目；章级脉络留在 wiki.chapterSummaries 作旁证。
  for (const [id, entry] of [...merged]) if (entry.layer === 'plot' && !batches.some((b) => b.entries.some((e) => e.id === id))) merged.delete(id)
  const order = { worldview: 0, character: 1, plot: 2 }
  return [...merged.values()].sort((a, b) => (order[a.layer] ?? 9) - (order[b.layer] ?? 9) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

async function main() {
  const args = process.argv.slice(2)
  let outDir = ''
  let installFrom = ''
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--resolve-only') { /* causes 名字→id 归一化 */ }
    else if (args[i] === '--out' && args[i + 1]) outDir = resolve(args[++i])
    else if (args[i] === '--install-from' && args[i + 1]) installFrom = resolve(args[++i])
    else if (args[i] === '--help') { console.log('用法：node tools/samples/resample-shuihu-10ch.mjs [--out <dir> | --install-from <dir>]'); return }
    else throw new Error(`未知参数：${args[i]}`)
  }
  if (installFrom) {
    // 只装回已成功跑过的干净产物（不再调模型）；.history 与 changelog 不进样例门面。
    for (const name of [`${BOOK_ID}.json`, `${BOOK_ID}.wiki.json`, '.operations.jsonl']) {
      const source = join(installFrom, FACT_DIR, name)
      if (!existsSync(source)) throw new Error(`构建目录缺产物：${source}`)
      await writeFile(join(SAMPLE, FACT_DIR, name), await readFile(source))
    }
    const installed = JSON.parse(await readFile(join(SAMPLE, FACT_DIR, `${BOOK_ID}.json`), 'utf-8'))
    console.log(JSON.stringify({ ok: true, installedFrom: installFrom, revision: installed.revision, entries: installed.entries.length }, null, 2))
    return
  }
  if (!existsSync(join(SAMPLE, FACT_DIR, `${BOOK_ID}.json`))) throw new Error('样本库不存在，先安装水浒样本')
  const workRoot = outDir || await mkdtemp(join(tmpdir(), 'os277-shuihu-'))
  if (!outDir) await mkdir(workRoot, { recursive: true })
  await cp(join(SAMPLE, '.'), workRoot, { recursive: true, force: true })

  const factPath = join(workRoot, FACT_DIR, `${BOOK_ID}.json`)
  const original = JSON.parse(await readFile(factPath, 'utf-8'))
  const wikiView = readFactWiki({ root: workRoot, id: BOOK_ID, document: original })
  const wiki = { ...wikiView.wiki }
  const oldEntries = original.entries || []
  const batches = []
  const log = []

  if (process.argv.includes('--resolve-only')) {
    const resolved = resolveCauseNamesToIds(oldEntries)
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    const operationId = `os277-shuihu-resolve-${stamp}`
    const written = await writeFactIncrement({
      root: workRoot, bookId: BOOK_ID, entries: resolved, operationId,
      expectedRevision: Number(original.revision) || 0
    })
    if (!written.ok) throw new Error(`causes 归一化写回失败：${written.code} ${written.message}`)
    const mapped = resolved.reduce((n, e) => n + (Array.isArray(e.causes) ? e.causes.filter((x) => /^[0-9a-f]{12}$/u.test(String(x))).length : 0), 0)
    // 主档 revision 变了，兄弟 wiki 的 derivedFrom 必须同步（否则 OS-107 同源闸红）。
    const wikiOperationId = `os277-shuihu-resolve-wiki-${stamp}`
    const wikiWritten = await writeFactFile({
      root: workRoot, bookId: BOOK_ID,
      patch: { wiki: { ...wiki, factEntryCount: resolved.length } },
      operationId: wikiOperationId, expectedRevision: written.revision
    })
    if (!wikiWritten.ok) throw new Error(`causes 归一化同步 wiki 失败：${wikiWritten.code} ${wikiWritten.message}`)
    if (!outDir) {
      for (const name of [`${BOOK_ID}.json`, `${BOOK_ID}.wiki.json`, '.operations.jsonl']) {
        const source = join(workRoot, FACT_DIR, name)
        if (existsSync(source)) await writeFile(join(SAMPLE, FACT_DIR, name), await readFile(source))
      }
    }
    console.log(JSON.stringify({ ok: true, operationId, wikiOperationId, revision: { main: written.revision, wiki: wikiWritten.revision }, mappedCauses: mapped, installed: !outDir }, null, 2))
    return
  }

  try {
    for (let chapter = 1; chapter <= CHAPTERS; chapter += 1) {
      const { name: chapterName, path } = await chapterFile(workRoot, chapter)
      const chapterText = await readFile(path, 'utf-8')
      let extraction = null
      let lastReason = ''
      let model = ''
      let usage = null
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const prompt = buildPrompt({ chapterText, existing: oldEntries, wiki })
        try {
          const result = await runTextOnce({ prompt, maxTokens: MAX_TOKENS, temperature: 0.2 }, process.env)
          model = result.model
          usage = result.usage
          const parsed = parseExtraction(result.text)
          const checked = validateExtraction(parsed, chapter)
          if (checked.ok) { extraction = parsed; break }
          lastReason = checked.reason
          log.push({ chapter, attempt, status: 'retry', reason: lastReason, eventCount: list(parsed.events).length })
        } catch (error) {
          // 空内容/上游抖动都按真实调用失败重试；不因失败就手写样本。
          lastReason = `${error.code ?? 'UPSTREAM'}：${error.message}`
          log.push({ chapter, attempt, status: 'retry', reason: lastReason })
        }
      }
      if (!extraction) {
        // 停线：绝不手写/补齐冒充抽取产物。
        throw Object.assign(new Error(`第 ${chapter} 回 ${MAX_ATTEMPTS} 次真实抽取仍不达标：${lastReason}`), { code: 'OS277_EXTRACTION_STOP' })
      }
      // 只把本单范围的字段交给 267 处理器；hypotheses/resolved/revealed 属 267 旁证提升，本单不带。
      const scoped = {
        entities: list(extraction.entities),
        characters: list(extraction.characters),
        events: list(extraction.events)
      }
      const built = buildIncrementEntries({ extraction: scoped, existing: [], wiki: {}, domain: DOMAIN, chapter })
      const entries = annotateEntries(built.entries, scoped, chapter)
      for (const entry of entries) {
        const checked = validateFactEntry(entry)
        if (!checked.ok) {
          if (process.env.OS277_DEBUG) console.error('[OS-277 DEBUG]', JSON.stringify(entry).slice(0, 1500))
          throw new Error(`第 ${chapter} 回条目 ${entry.name} 未过校验：${JSON.stringify(checked.errors)}`)
        }
      }
      batches.push({ chapter, chapterName, extraction: scoped, entries, warnings: built.warnings })
      log.push({
        chapter, attempt: log.filter((item) => item.chapter === chapter && item.status === 'retry').length + 1,
        status: 'ok', model, eventCount: scoped.events.length,
        indexRange: [1, scoped.events.length]
      })
      console.error(`[OS-277] 第 ${chapter} 回：${scoped.events.length} 事件 / ${model}`)
    }

    const finalEntries = resolveCauseNamesToIds(mergeEntries(oldEntries, batches))
    for (const entry of finalEntries) {
      const checked = validateFactEntry(entry)
      if (!checked.ok) throw new Error(`合并后条目 ${entry.name} 未过校验：${JSON.stringify(checked.errors)}`)
    }
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    const operationId = `os277-shuihu-resample-${stamp}`
    const written = await writeFactIncrement({
      root: workRoot, bookId: BOOK_ID, entries: finalEntries, operationId,
      expectedRevision: Number(original.revision) || 0
    })
    if (!written.ok) throw new Error(`写回事实主档失败：${written.code} ${written.message}`)
    if (written.logError) throw new Error(`写日志失败：${written.logError}`)

    // wiki 的 chapterSummaries 等章级脉络原样保留；只更新事实条数，derivedFrom 由内核按写后 revision 落。
    const wikiOperationId = `os277-shuihu-wiki-${stamp}`
    const wikiWritten = await writeFactFile({
      root: workRoot, bookId: BOOK_ID,
      patch: { wiki: { ...wiki, factEntryCount: finalEntries.length } },
      operationId: wikiOperationId, expectedRevision: written.revision
    })
    if (!wikiWritten.ok) throw new Error(`同步 wiki 失败：${wikiWritten.code} ${wikiWritten.message}`)

    const report = {
      ok: true,
      operationId, wikiOperationId,
      revision: { before: original.revision, afterEntries: written.revision, afterWiki: wikiWritten.revision },
      backup: written.backup,
      entries: { before: oldEntries.length, after: finalEntries.length },
      events: finalEntries.filter((entry) => entry.layer === 'plot' && !entry.hypothesis).length,
      perChapter: batches.map((batch) => ({ chapter: batch.chapter, events: batch.entries.filter((entry) => entry.layer === 'plot').length, name: batch.chapterName })),
      relations: finalEntries.filter((entry) => entry.layer === 'character' && entry.relations?.length).length,
      knowledge: finalEntries.filter((entry) => entry.layer === 'character' && entry.knowledge?.length).length,
      model: batches[0]?.entries.length ? log.find((item) => item.status === 'ok')?.model : '',
      log
    }

    if (!outDir) {
      // S3.6：只装回干净产物；.history 与 .openstory/log 留在临时副本。
      for (const name of [`${BOOK_ID}.json`, `${BOOK_ID}.wiki.json`, '.operations.jsonl']) {
        const source = join(workRoot, FACT_DIR, name)
        if (existsSync(source)) await writeFile(join(SAMPLE, FACT_DIR, name), await readFile(source))
      }
    }
    console.log(JSON.stringify({ ...report, workRoot, installed: !outDir }, null, 2))
  } finally {
    if (!outDir) await rm(workRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(`[OS-277] 停线：${error.code ?? ''} ${error.message}`)
  process.exitCode = 1
})
