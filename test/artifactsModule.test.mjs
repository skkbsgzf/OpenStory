/**
 * OS-161 子件三：产物中心（artifacts）模块插件——独占 artifactsGet，停用回 MODULE_DISABLED，
 * 纯视图迁出。夹具一律临时目录。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import zlib from 'node:zlib'
import { startDaemon } from '../src/host/daemon.mjs'
import { moduleManifest, moduleOfEndpoint, isModuleDisabledFor, MODULE_MANIFESTS, slotProjection } from '../src/protocol/modules.mjs'
import { ENDPOINTS } from '../src/api/contracts.mjs'
import { allHandlers } from '../src/host/handlerTable.mjs'
import { projectedTabDefs, BUILTIN_PAGE_IDS } from '../public/views/registry.mjs'
import { artifactsHtml } from '../public/views/workbenchViews.mjs'

function esc(value) {
  return String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;').replace(/'/gu, '&#39;')
}

test('manifest：artifacts 非核心，独占 artifactsGet，契约登记 MODULE_DISABLED', async () => {
  const manifest = moduleManifest('artifacts')
  assert.ok(manifest)
  assert.equal(Object.prototype.hasOwnProperty.call(manifest, 'core'), false)
  assert.deepEqual(manifest.endpoints, ['artifactsGet', 'artifactsFile', 'artifactsRecent'])
  assert.equal(moduleOfEndpoint('artifactsGet'), 'artifacts')
  assert.ok(ENDPOINTS.artifactsGet.errors.includes('MODULE_DISABLED'))
  assert.ok((await allHandlers()).artifactsGet)
  assert.ok(manifest.settingsHint.trim())
})

test('daemon：停用后 /api/artifacts 409 MODULE_DISABLED，启用恢复', async () => {
  const base = await mkdtemp(join(tmpdir(), 'os161-artifacts-'))
  const root = join(base, '夹具库')
  await mkdir(join(root, '.openstory'), { recursive: true })
  await mkdir(join(root, '正文'), { recursive: true })
  await writeFile(join(root, '正文', 'ch1.md'), '正文', 'utf-8')
  const preferencesPath = join(base, 'libraries.json')
  await writeFile(preferencesPath, JSON.stringify({ schemaVersion: 1, libraries: [{ path: root, name: '夹具库' }] }), 'utf-8')
  const writeState = (enabled) => writeFile(join(root, '.openstory', 'ui-state.json'),
    JSON.stringify({ modules: { enabled: { artifacts: enabled } } }), 'utf-8')
  await writeState(false)
  assert.equal(await isModuleDisabledFor('artifactsGet', root), 'artifacts')
  const env = { LOCALAPPDATA: base, APPDATA: base }
  const daemon = await startDaemon({ port: 0, preferencesPath, env, logger: { log() {} } })
  const origin = `http://127.0.0.1:${daemon.port}`
  const q = `root=${encodeURIComponent(root)}`
  try {
    const got = await fetch(`${origin}/api/artifacts?${q}`)
    assert.equal(got.status, 409)
    assert.equal((await got.json()).error.code, 'MODULE_DISABLED')
    await writeState(true)
    const ok = await (await fetch(`${origin}/api/artifacts?${q}`)).json()
    assert.equal(ok.ok, true)
    assert.ok(Array.isArray(ok.groups))
  } finally {
    await daemon.close()
    await rm(base, { recursive: true, force: true })
  }
})

test('页签归属：artifacts 停用后产物页签消失', () => {
  const ctx = { current: { path: '/lib' }, libDirs: [], brief: null, briefGenre: null, settingsOpen: false }
  const slots = (enabled) => slotProjection(MODULE_MANIFESTS, enabled, { builtinPages: new Set(BUILTIN_PAGE_IDS) }).slots
  assert.ok(projectedTabDefs({ slots: slots(), ctx }).some((def) => def.view === 'artifacts'))
  const disabled = projectedTabDefs({ slots: slots({ artifacts: false }), ctx }).map((def) => def.view)
  assert.ok(!disabled.includes('artifacts'))
  assert.ok(disabled.includes('chapters'), '其他页签不受影响')
})

test('artifactsHtml 金样：纯函数固定夹具 → 稳定 HTML，无副作用', () => {
  const inventory = {
    loading: false, previewFile: '正文/ch1.md', previewText: '正文内容', previewLoading: false,
    recent: [{ file: '正文/ch1.md', name: 'ch1.md', size: 6, chars: 4, mtime: '2026-11-24T00:00:00Z', at: '2026-11-24T00:00:00Z', delta: 2 }],
    versions: [{ source: 'log', at: '2026-11-24T00:00:00Z', op: 'update', beforeChars: 1, afterChars: 2, diff: '@@ -1 +1 @@\n-旧\n+新' }],
    versionFile: '正文/ch1.md', versionInfo: { file: '正文/ch1.md', preview: { kind: 'markdown', text: '# 标题\n\n正文' } },
    diffAt: '2026-11-24T00:00:00Z', versionLoading: false, versionError: '',
    groups: [{ dir: '正文', files: [{ file: '正文/ch1.md', name: 'ch1.md', size: 6, chars: 4, mtime: '2026-11-24T00:00:00Z' }], history: [] }],
    totals: { files: 1, bytes: 6, histories: 0 }, error: ''
  }
  const tools = {
    groupLabel: (dir) => dir, formatBytes: (n) => `${n}B`,
    formatAt: (t) => String(t), flowError: (m) => (m ? `<div class="error-box">${esc(m)}</div>` : ''), esc
  }
  const props = { recent: inventory.recent, versions: inventory.versions, versionFile: inventory.versionFile, versionInfo: inventory.versionInfo, diffAt: inventory.diffAt, versionLoading: false, versionError: '' }
  const html = artifactsHtml({ current: { name: '夹具库' }, inventory, ...props, ...tools })
  assert.match(html, /<h1>产物与版本<\/h1>/u)
  assert.match(html, /data-action="artifact-preview"/u)
  assert.match(html, /class="md-preview"/u, 'markdown 要原生渲染')
  assert.match(html, /ch1\.md/u)
  assert.equal(html, artifactsHtml({ current: { name: '夹具库' }, inventory, ...props, ...tools }))
  assert.match(artifactsHtml({ current: null, inventory, ...tools }), /先选一个库/u)
})

/** 极简 ZIP（store）——只为造一个真 docx 样本，不引依赖。 */
function zipStore(files) {
  const chunks = [], central = []
  let offset = 0
  for (const [name, content] of files) {
    const data = Buffer.from(content)
    const nameBuf = Buffer.from(name)
    const crc = zlib.crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 21)
    local.writeUInt16LE(nameBuf.length, 26)
    chunks.push(local, nameBuf, data)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6)
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt32LE(offset, 42)
    central.push(dir, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cd = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, cd, eocd])
}

test('docText：docx 解包取段落、rtf 剥控制字、doc 粗略提取、pdf 不解析', async () => {
  const { extractDocumentText } = await import('../src/modules/artifacts/docText.mjs')
  const xml = '<?xml version="1.0"?><w:document xmlns:w="w"><w:body>'
    + '<w:p><w:r><w:t>第一段：提纲</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>第二段：结构</w:t></w:r></w:p>'
    + '</w:body></w:document>'
  const docx = extractDocumentText(zipStore([['word/document.xml', xml]]), 'docx')
  assert.equal(docx.approximate, false)
  assert.match(docx.text, /第一段：提纲/u)
  assert.match(docx.text, /\n/u, '段落要换行')
  const odt = extractDocumentText(zipStore([['content.xml', '<text:p>方法论文本</text:p>']]), 'odt')
  assert.match(odt.text, /方法论文本/u)
  const rtf = extractDocumentText(Buffer.from('{\\rtf1\\ansi only some text\\par second line}'), 'rtf')
  assert.match(rtf.text, /only some text/u)
  const doc = extractDocumentText(Buffer.from('旧版 DOC 说明正文内容', 'utf16le'), 'doc')
  assert.equal(doc.approximate, true)
  assert.match(doc.text, /旧版 DOC 说明正文内容/u)
  assert.equal(extractDocumentText(Buffer.from('%PDF-1.7 ...'), 'pdf'), null)
})
