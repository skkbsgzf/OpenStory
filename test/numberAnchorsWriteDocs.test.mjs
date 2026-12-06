/**
 * OS-278 收尾解耦：数字锚是生成物，文档数字由旧锚一键回写。
 * 冻结文档（历史快照）永不回写；旧串不在文档里就跳过，不硬插。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeDocAnchors } from '../tools/number-anchors.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')

test('--write-docs 只改范围内文档，冻结文档不动', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'os278-doc-anchors-'))
  try {
    await mkdir(join(dir, 'docs', 'plan'), { recursive: true })
    const persisted = JSON.parse(await readFile(join(REPO, 'docs', 'number-anchors.json'), 'utf8'))
    const before = persisted.tests.total
    const after = before + 1
    await writeFile(join(dir, 'README.md'), `当前实测：${before} 例单测\n`)
    await writeFile(join(dir, 'docs', 'ACCEPTANCE.md'), `# ① 单测门禁（${before} 例，0 失败\n`)
    await writeFile(join(dir, 'docs', 'plan', 'final-audit.md'), `${before} tests\n`)
    const anchors = { ...persisted, tests: { ...persisted.tests, total: after } }
    const changed = writeDocAnchors({ repo: dir, anchors, persisted })
    const files = changed.map((item) => item.file)
    assert.ok(files.includes('README.md'))
    assert.ok(files.includes('docs/ACCEPTANCE.md'))
    assert.equal(files.includes('docs/plan/final-audit.md'), false, '冻结文档不许回写')
    assert.match(await readFile(join(dir, 'README.md'), 'utf8'), new RegExp(`${after} 例单测`, 'u'))
    assert.match(await readFile(join(dir, 'docs', 'ACCEPTANCE.md'), 'utf8'), new RegExp(`单测门禁（${after} 例`, 'u'))
    assert.equal(await readFile(join(dir, 'docs', 'plan', 'final-audit.md'), 'utf8'), `${before} tests\n`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('旧锚串不在文档里时跳过，不硬插新数字', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'os278-doc-skip-'))
  try {
    await writeFile(join(dir, 'README.md'), '数字由生成物维护\n')
    const persisted = JSON.parse(await readFile(join(REPO, 'docs', 'number-anchors.json'), 'utf8'))
    const anchors = { ...persisted, tests: { ...persisted.tests, total: 1332 } }
    const changed = writeDocAnchors({ repo: dir, anchors, persisted })
    assert.equal(changed.some((item) => item.file === 'README.md'), false)
    assert.equal(await readFile(join(dir, 'README.md'), 'utf8'), '数字由生成物维护\n')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
