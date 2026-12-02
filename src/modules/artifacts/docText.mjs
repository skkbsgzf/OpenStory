/**
 * doc 类文件的「开头可读文本」提取（OS-257 追加：doc 也要能预览靠前部分）。
 *
 * 不引第三方依赖：
 *   · docx / odt 是 ZIP：自读 EOCD → 中央目录 → 只解 word/document.xml、content.xml，
 *     再剥标签（段落标签换行、实体解码）；
 *   · rtf：跳过控制字/组，取可读文本；
 *   · doc（OLE 复合文档）：无结构解析，按 UTF-16LE 抽可读片段，标注「粗略」；
 *   · pdf：不解析（压缩流与字体映射没有依赖做不了），返回 null 交给调用方说明。
 *
 * 只取开头 MAX_CHARS 个字符——预览够用，也不把整本书搬进页面。
 */
import { inflateRawSync } from 'node:zlib'

const MAX_CHARS = 4000

const RX_READABLE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffefA-Za-z0-9\s，。！？、：；""''（）《》…—,.!?:;'"()\-]/u

function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&')
    .replace(/&quot;/gu, '"').replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_all, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/giu, (_all, code) => String.fromCodePoint(Number.parseInt(code, 16)))
}

/** 剥 XML/HTML 标签：段与换行元素转成 \n，其余标签去掉。 */
function stripMarkup(xml) {
  return decodeEntities(String(xml)
    .replace(/<\/(?:w:p|text:p|text:h|w:tr|text:table-row)>/giu, '\n')
    .replace(/<w:br\s*\/?>/giu, '\n')
    .replace(/<[^>]+>/gu, ''))
    .replace(/[ \t\u00a0]+/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

/** 极简 ZIP 读取：只认存储(0)与 deflate(8)，够读 docx/odt。 */
function readZipEntries(buffer) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) return null
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = []
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.slice(offset + 46, offset + 46 + nameLength).toString('utf-8')
    entries.push({ name, method, compressedSize, localOffset })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function readZipEntry(buffer, entry) {
  const local = entry.localOffset
  if (buffer.readUInt32LE(local) !== 0x04034b50) return null
  const nameLength = buffer.readUInt16LE(local + 26)
  const extraLength = buffer.readUInt16LE(local + 28)
  const start = local + 30 + nameLength + extraLength
  const data = buffer.slice(start, start + entry.compressedSize)
  if (entry.method === 0) return data
  if (entry.method === 8) {
    try { return inflateRawSync(data) } catch { return null }
  }
  return null
}

function fromZip(buffer, names) {
  const entries = readZipEntries(buffer)
  if (!entries) return null
  for (const name of names) {
    const entry = entries.find((item) => item.name === name)
    if (!entry) continue
    const data = readZipEntry(buffer, entry)
    if (data) return stripMarkup(data.toString('utf-8'))
  }
  return null
}

function fromRtf(buffer) {
  const source = buffer.toString('latin1')
  const body = source.replace(/\\'([0-9a-f]{2})/giu, (_all, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
  const text = body
    .replace(/\\par[d]?/gu, '\n')
    .replace(/\{\\\*[^{}]*\}/gu, '')
    .replace(/\\[a-z]+-?\d* ?/giu, '')
    .replace(/[{}]/gu, '')
  return decodeEntities(text).trim()
}

function fromOle(buffer) {
  // 旧版 .doc：没有结构解析，按 UTF-16LE 扫一段仍可读的连续文本（粗略，只当预览）。
  const source = buffer.toString('utf16le')
  // RX_READABLE 的 source 自带字符类的方括号，直接复用，别再包一层。
  const runs = source.match(new RegExp(`${RX_READABLE.source}{6,}`, 'gu')) ?? []
  return runs.join('\n').trim()
}

/**
 * @param {Buffer} buffer
 * @param {string} ext 小写扩展名（docx/odt/rtf/doc/pdf…）
 * @returns {{text: string, approximate: boolean} | null}
 */
export function extractDocumentText(buffer, ext) {
  const kind = String(ext ?? '').toLowerCase()
  let text = null
  let approximate = false
  if (kind === 'docx') text = fromZip(buffer, ['word/document.xml'])
  else if (kind === 'odt') text = fromZip(buffer, ['content.xml'])
  else if (kind === 'rtf') text = fromRtf(buffer)
  else if (kind === 'doc') { text = fromOle(buffer); approximate = true }
  if (!text) return null
  const clipped = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text
  return { text: clipped, approximate }
}
