import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { ENDPOINTS } from '../src/api/contracts.mjs'
import { MODULE_MANIFESTS } from '../src/protocol/modules.mjs'
import { countPhysicalLines } from '../tools/arch-stats.mjs'
import {
  APP_JS_LINE_CEILINGS,
  APP_JS_MAX_LINES,
  HOST_DOMAIN_MODULE_IDS,
  NUMBER_ANCHORS_SCHEMA,
  collectStaticAnchors,
  documentAnchorChecks
} from '../tools/number-anchors.mjs'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf-8')

test('物理行口径：CRLF/LF 归一，空行与注释计入，末尾换行不另计', () => {
  assert.equal(countPhysicalLines(''), 0)
  assert.equal(countPhysicalLines('a\nb'), 2)
  assert.equal(countPhysicalLines('a\r\n\r\n// 注释\r\n'), 3)
  assert.equal(countPhysicalLines('a\rb\r'), 2)
})

test('静态数字锚直接取契约键、manifest 与物理行实测', () => {
  const anchors = collectStaticAnchors()
  const hostDomainIds = [...new Set(MODULE_MANIFESTS
    .filter((manifest) => HOST_DOMAIN_MODULE_IDS.includes(manifest.id))
    .flatMap((manifest) => manifest.endpoints))].sort()
  assert.equal(anchors.schema, NUMBER_ANCHORS_SCHEMA)
  assert.equal(anchors.endpoints.total, Object.keys(ENDPOINTS).length)
  assert.deepEqual(anchors.endpoints.hostDomainIds, hostDomainIds)
  assert.equal(anchors.endpoints.hostDomain, hostDomainIds.length)
  assert.equal(anchors.appJs.lines, countPhysicalLines(read('public/app.js')))
  assert.equal(anchors.testFiles, readdirSync(new URL('../test/', import.meta.url)).filter((name) => name.endsWith('.test.mjs')).length)
})

test('app.js 上限锚保留 11,886 初始值且只许下调', () => {
  assert.equal(APP_JS_LINE_CEILINGS[0], 11886)
  assert.equal(APP_JS_MAX_LINES, 10500)
  assert.equal(APP_JS_MAX_LINES, APP_JS_LINE_CEILINGS.at(-1))
  for (let index = 1; index < APP_JS_LINE_CEILINGS.length; index++) {
    assert.ok(APP_JS_LINE_CEILINGS[index] <= APP_JS_LINE_CEILINGS[index - 1])
  }
})

test('机器锚与静态实测、当前文档互相一致', () => {
  const persisted = JSON.parse(read('docs/number-anchors.json'))
  const actual = collectStaticAnchors()
  // docs/number-anchors.json 已是阶段 C 当前事实快照；逐字段与实测核对，
  // 任何源码/文档漂移都会红。
  assert.deepEqual({
    schema: actual.schema,
    appJs: actual.appJs,
    modules: actual.modules,
    endpoints: actual.endpoints,
    testFiles: actual.testFiles
  }, {
    schema: persisted.schema,
    appJs: persisted.appJs,
    modules: persisted.modules,
    endpoints: persisted.endpoints,
    testFiles: persisted.testFiles
  })
  assert.equal(actual.appJs.lines, countPhysicalLines(read('public/app.js')))
  // OS-143：app.js 只许减不许增。基线 10047 → 10051（OS-233 本地 RAG）→ 10060（OS-234 能力
  // provider）→ 10022（OS-251 右栏：容器投影/吸顶/头部/收起整段搬进 views/workbenchRail.mjs，
  // 壳只留接线与开合判据；净减 38 行）。
  assert.ok(actual.appJs.lines <= 10022, `app.js ${actual.appJs.lines} 行超过冻结基线 10022`)
  assert.deepEqual(actual.modules, { total: 25, workbench: 13, kernel: 10, hostComposition: 2 })
  assert.deepEqual(actual.endpoints, {
    // OS-265：composeGet 让端点 142 → 143（模块独占 62）。
    // OS-266：factGraphGet 让端点 143 → 144（宿主共享读，模块独占仍 62）。
    // OS-268：deduceDraft 让端点 144 → 145（宿主白名单新增，模块独占仍 62）。
    // OS-271：factHypothesisResolve 让端点 148 → 149（宿主白名单新增，模块独占仍 62）。
    // OS-272：factDesignWrite 让端点 149 → 150（宿主写路径白名单新增，模块独占仍 62）。
    // OS-280：factDebtGet 让端点 150 → 151（伏笔负债账本共享只读通道，模块独占仍 62）。
    // OS-282：knowledgePackInstall 让端点 151 → 152（知识库模块第 14 个独占端点：按题材装产品知识包）。
    // OS-2xx：proseRender 让端点 152 → 153（chapters 第 11 个独占端点：文学渲染契约，第 ② 层）。
    // OS-291/G7：factPlan 让端点 153 → 154（宿主共享读白名单新增：拍表→plot 条目的纯投影，模块独占仍 64）。
    // OS-292/ADR 0004：workflow 三端点（start/get/cancel）归宿主白名单 → 157（宿主 93）。
    // OS-301：workflowDefinition（读全文）＋workflowDefinitionSave（存定义）让 158 → 160（宿主 96）。
    // OS-297：workflowDefinitions 让端点 157 → 158（定义装载读通道归宿主白名单，宿主 94；
    //          模块独占仍 64——定义落点由宿主裁决，不归任何工作台）。
    // OS-304：人机协同三原语七端点（问卡建/读/答、批注读/写/改稿、冻结）让 160 → 167（宿主 103；
    //          过程数据落库内 .openstory/collab/，不进故事源，跨工作面共用）。
    // OS-319d：作家书桌两个端点（persona/desk 读、persona/note 写）让 167 → 169（知识库模块独占 64 → 66；
    //          写口经 persona.store 句柄，不新增宿主端点）。
    total: 171, moduleOwned: 68, hostOwned: 103, hostDomain: 0, hostDomainIds: []
  })
  assert.equal(actual.endpoints.total, Object.keys(ENDPOINTS).length)
  assert.equal(actual.endpoints.moduleOwned + actual.endpoints.hostOwned, actual.endpoints.total)
  assert.equal(actual.testFiles, readdirSync(new URL('../test/', import.meta.url)).filter((name) => name.endsWith('.test.mjs')).length)
  // 测试汇总由 S2.8 在真实复跑后核对；单测自身只验证静态字段与文档格式，
  // 不根据上一次并行运行的 pass/fail 自指，避免锚点回写与测试互相追逐。
  const missing = documentAnchorChecks({ ...persisted, tests: { total: persisted.tests.total, pass: Math.max(0, persisted.tests.total - persisted.tests.skipped), skipped: persisted.tests.skipped, fail: 0 } })
    .filter((item) => item.label !== '测试汇总')
    .filter((item) => !item.found)
  assert.deepEqual(missing, [])
  assert.ok(persisted.appJs.lines <= persisted.appJs.maxLines)
})
