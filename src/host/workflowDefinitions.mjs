/**
 * 工作流定义的装载（OS-297／OS-298）——内置的从 `craft.workflow@1` 句柄取，库内的从磁盘读。
 *
 * 三层分工不许混：
 *   · 形状与白名单 → `src/protocol/workflowSpec.mjs`（纯）；
 *   · 内置定义内容 → `src/modules/craft/defaultWorkflow.mjs`（经能力句柄）；
 *   · 落盘位置 → `src/host/workflowStorage.mjs`（纯路径）；
 *   · 读盘与合并 → 本文件（唯一 I/O 点）。
 *
 * 读失败一律**如实报**，不静默回退到内置：作者以为跑的是自己的定义、实际跑的是默认，
 * 这类「静默降级」比直接报错危险得多（OS-290 的教训）。
 */
import { readFile, readdir, mkdir, copyFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { text } from '../protocol/rootPath.mjs'
import { validateWorkflowDefinition, validWorkflowId } from '../protocol/workflowSpec.mjs'
import { atomicWriteFile } from '../protocol/hostWrite.mjs'
import { recordChange } from '../protocol/changelog.mjs'
import { workflowStorage, definitionPath } from './workflowStorage.mjs'

/** OS-319b 收 B9：库内定义的 changelog 模块名（命名表 workflow 行无 logModule，取显示名作兜底）。 */
const WORKFLOW_LOG_MODULE = '创作流水线'

function builtinList(craft) {
  if (!craft) return []
  const rows = typeof craft.builtinWorkflows === 'function' ? craft.builtinWorkflows() : []
  return (Array.isArray(rows) ? rows : []).map((definition) => ({
    id: definition.id,
    name: definition.name,
    description: definition.description || '',
    version: definition.version,
    stages: (definition.stages || []).length,
    stageIds: (definition.stages || []).map((stage) => stage.id),
    builtin: true,
    source: 'builtin'
  }))
}

/**
 * 列举「内置＋库内」两路定义。坏文件不吞：单条带 `error` 返回，其余照列。
 * @returns {{ok:boolean, storage:object, definitions:Array}}
 */
export async function listWorkflowDefinitions({ root, craft = null, codeRoot = '', env = process.env } = {}) {
  const storage = workflowStorage({ root, codeRoot, env })
  const definitions = builtinList(craft)
  if (!storage.ok) return { ok: false, code: storage.code, message: storage.message, storage, definitions }

  let names = []
  try {
    names = await readdir(storage.definitions)
  } catch (error) {
    // 目录还不存在＝没放过自定义定义，不是错误
    if (error?.code !== 'ENOENT') {
      return { ok: false, code: 'INVALID_ENTRY', message: '工作流定义目录读不了：' + String(error?.message || error), storage, definitions }
    }
  }
  for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
    const id = name.slice(0, -5)
    const row = { id, name: id, description: '', version: null, stages: 0, stageIds: [], builtin: false, source: 'library' }
    try {
      const raw = JSON.parse(await readFile(join(storage.definitions, name), 'utf-8'))
      const checked = validateWorkflowDefinition(raw)
      if (!checked.ok) {
        row.error = checked.errors.join('；')
      } else {
        row.name = checked.definition.name
        row.description = checked.definition.description
        row.version = checked.definition.version
        row.stages = checked.definition.stages.length
        row.stageIds = checked.definition.stages.map((stage) => stage.id)
      }
    } catch (error) {
      row.error = String(error?.message || error)
    }
    definitions.push(row)
  }
  return { ok: true, storage, definitions }
}

/**
 * 读一份定义（内置优先；同 id 的库内定义不许覆盖内置——否则「默认」会被悄悄换掉）。
 * @returns {{ok:boolean, definition?:object, source?:string, code?:string, message?:string}}
 */
export async function readWorkflowDefinition({ root, id, craft = null, codeRoot = '', env = process.env } = {}) {
  const wanted = text(id).trim()
  if (!validWorkflowId(wanted)) {
    return { ok: false, code: 'INVALID_ENTRY', message: 'workflowId 不合法：' + (wanted || '空') }
  }
  const builtin = builtinList(craft).find((row) => row.id === wanted)
  if (builtin) {
    const definition = craft.defaultWorkflowId && craft.defaultWorkflowId() === wanted
      ? craft.defaultWorkflow()
      : (craft.builtinWorkflows() || []).find((row) => row.id === wanted)
    const checked = validateWorkflowDefinition(definition)
    if (!checked.ok) return { ok: false, code: 'INVALID_ENTRY', message: `内置定义 ${wanted} 自身不合法：${checked.errors.join('；')}` }
    return { ok: true, definition: checked.definition, source: 'builtin' }
  }

  const storage = workflowStorage({ root, codeRoot, env })
  if (!storage.ok) return { ok: false, code: storage.code, message: storage.message }

  const file = join(storage.definitions, `${wanted}.json`)
  let raw = null
  try {
    raw = JSON.parse(await readFile(file, 'utf-8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: false, code: 'NOT_FOUND', message: '没有这个工作流定义：' + wanted }
    return { ok: false, code: 'INVALID_ENTRY', message: `定义读不了（${file}）：` + String(error?.message || error) }
  }
  const checked = validateWorkflowDefinition(raw)
  if (!checked.ok) return { ok: false, code: 'INVALID_ENTRY', message: `定义 ${wanted} 不合法：${checked.errors.join('；')}` }
  if (checked.definition.id !== wanted) {
    return { ok: false, code: 'INVALID_ENTRY', message: `文件 ${wanted}.json 里的 id 是 ${checked.definition.id}——文件名与 id 必须一致` }
  }
  return { ok: true, definition: checked.definition, source: 'library', path: file }
}

/**
 * 写一份库内定义（OS-301：定义要能在界面上编辑，不再只能手放 JSON）。
 *
 * 四条硬规则：
 *   ① **不许覆盖内置**：同 id 的内置定义存在即拒——「默认」被悄悄换掉比报错危险；
 *      UI 的「拷一份内置当模板」走的是新 id，不碰这条；
 *   ② **文件名与 id 必须一致**：否则列表显示一个名字、跑起来另一个；
 *   ③ **形状先过 `validateWorkflowDefinition`**：坏定义不落盘，错误逐条带回；
 *   ④ **写前留 .history 备份**：覆盖作者手写定义不可逆，与既有写协议同语义。
 *
 * @returns {{ok:boolean, code?:string, id?:string, path?:string, replaced?:boolean, message?:string, errors?:string[]}}
 */
export async function writeWorkflowDefinition({ root, id, definition, craft = null, codeRoot = '', env = process.env } = {}) {
  const wanted = text(id ?? definition?.id).trim()
  if (!validWorkflowId(wanted)) {
    return { ok: false, code: 'INVALID_ENTRY', message: 'workflowId 不合法（只许小写字母/数字/短横线，2–40 位）：' + (wanted || '空') }
  }
  const builtin = builtinList(craft).find((row) => row.id === wanted)
  if (builtin) {
    return { ok: false, code: 'OVERRIDE_REJECTED', message: `内置定义 ${wanted} 不许覆盖：要改就换个 id 另存一份（内置定义随代码走，改它会静默改掉所有人的默认）` }
  }

  const checked = validateWorkflowDefinition(definition)
  if (!checked.ok) {
    return { ok: false, code: 'INVALID_ENTRY', message: `定义不合法：${checked.errors.join('；')}`, errors: checked.errors }
  }
  if (checked.definition.id !== wanted) {
    return { ok: false, code: 'INVALID_ENTRY', message: `id 与文件名必须一致：URL 给的是 ${wanted}，定义里写的是 ${checked.definition.id}` }
  }

  const storage = workflowStorage({ root, codeRoot, env })
  if (!storage.ok) return { ok: false, code: storage.code, message: storage.message }

  const file = definitionPath(storage, wanted)
  const rel = relative(root, file).split(sep).join('/')
  await mkdir(storage.definitions, { recursive: true })
  let replaced = false
  let before = ''
  let backup = ''
  try {
    // 覆盖作者手写定义不可逆：先确认旧文件读得到，再建 .history 并留一份再写。
    before = await readFile(file, 'utf-8')
    const historyDir = join(storage.definitions, '.history')
    await mkdir(historyDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    const bakRel = `${rel.split('/').slice(0, -1).join('/')}/.history/${wanted}.json.bak-${stamp}`
    await copyFile(file, join(root, ...bakRel.split('/')))
    backup = bakRel
    replaced = true
  } catch { /* 首次写入没有备份可留 */ }
  const after = JSON.stringify(checked.definition, null, 2) + '\n'
  await atomicWriteFile(file, after)
  // OS-319b 收 B9：备份之外补 diff 日志（写通道三件套的最后一件）。
  await recordChange({ root, module: WORKFLOW_LOG_MODULE, file: rel, op: before ? 'update' : 'create', before, after, actor: 'author', backup })
  return { ok: true, id: wanted, path: file, replaced, source: 'library' }
}
