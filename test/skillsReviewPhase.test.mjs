/**
 * 第 ③ 层：审稿阶段技能可达性。
 *
 * 背景（作者 2026-12-11 三层）：③ 精修与后验证＝去 AI 味／一致性／OOC。
 * 这些技能在 skills/ 里都齐（`humanizer` 是 transform、`continuity-check` 是 review），
 * 但注入只取 category==='craft'，于是它们**结构上到不了任何一段**。
 *
 * 本文件钉两件事：
 *   ① 纯函数：reviewSkillsForPrompt 只取 review/transform，剔除 craft 与 style-*；
 *   ② 真注入：systemPromptFor(phase:'review') 的提示词里含去 AI 规矩，phase:'write' 不含。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reviewSkillsForPrompt, craftSkillsForPrompt, loadSkills } from '../src/services/skills.mjs'
import { systemPromptFor } from '../src/services/systemPrompt.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = join(REPO, 'skills')
const GENRES_DIR = join(REPO, 'genres')

const FAKE = [
  { name: 'de-ai-writing', category: 'craft', genres: ['*'] },
  { name: 'style-wangbuliao-baiyue', category: 'craft', genres: ['*'] },
  { name: 'humanizer', category: 'transform', genres: ['*'] },
  { name: 'scene-expand', category: 'transform', genres: ['*'] },
  { name: 'continuity-check', category: 'review', genres: ['*'] },
  { name: 'shuangwen-chapter-check', category: 'review', genres: ['*'] },
  { name: 'fact-extract', category: 'extract', genres: ['*'] }
]

test('reviewSkillsForPrompt：只取 review＋transform，剔除 craft／extract／style-*', () => {
  const got = reviewSkillsForPrompt(FAKE, null).map((skill) => skill.name).sort()
  assert.deepEqual(got, ['continuity-check', 'humanizer', 'scene-expand', 'shuangwen-chapter-check'])
})

test('reviewSkillsForPrompt：显式 picks 里没点审稿技能时退回全量（审稿目的不该因为没勾选就没规矩）', () => {
  const picks = { style: '', methods: ['de-ai-writing'] }
  const got = reviewSkillsForPrompt(FAKE, picks).map((skill) => skill.name).sort()
  assert.deepEqual(got, ['continuity-check', 'humanizer', 'scene-expand', 'shuangwen-chapter-check'])
})

test('reviewSkillsForPrompt：显式 picks 点了审稿技能时只给点中的（多选）', () => {
  const picks = { style: '', methods: ['humanizer', 'continuity-check'] }
  const got = reviewSkillsForPrompt(FAKE, picks).map((skill) => skill.name).sort()
  assert.deepEqual(got, ['continuity-check', 'humanizer'])
})

test('写稿阶段口径不变：craftSkillsForPrompt 仍不返回 review/transform', () => {
  const got = craftSkillsForPrompt(FAKE, 'short-story', null).map((skill) => skill.name)
  assert.ok(!got.includes('humanizer'))
  assert.ok(!got.includes('continuity-check'))
})

async function withBriefLibrary(run) {
  const base = await mkdtemp(join(tmpdir(), 'os-review-phase-'))
  const root = join(base, '审稿库')
  try {
    await mkdir(join(root, '.openstory'), { recursive: true })
    await mkdir(join(root, '正文'), { recursive: true })
    // readBrief 走库内项目标记；缺 project.json 时简报读不到、技能注入整段不跑。
    await writeFile(join(root, '.openstory', 'project.json'), JSON.stringify({
      spec: 'openstory-project@4', schemaVersion: 4, projectId: 'proj_review_phase', name: '审稿库',
      kind: 'novel', createdAt: '2026-12-11T00:00:00.000Z', updatedAt: '2026-12-11T00:00:00.000Z',
      carriers: { primary: 'novel', enabled: ['novel'], revision: 1 }
    }), 'utf-8')
    await writeFile(join(root, '.openstory', 'brief.json'), JSON.stringify({
      schemaVersion: 'openstory-brief@1',
      genre: 'short-story',
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z'
    }), 'utf-8')
    await run({ base, root })
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

test('真注入：phase=review 的提示词含去 AI 规矩，phase=write 不含', async () => {
  await withBriefLibrary(async ({ base, root }) => {
    const common = { skillsDirs: [SKILLS_DIR], env: { ...process.env, LOCALAPPDATA: base } }
    const write = await systemPromptFor(root, [], [GENRES_DIR], [SKILLS_DIR], { ...common, phase: 'write' })
    const review = await systemPromptFor(root, [], [GENRES_DIR], [SKILLS_DIR], { ...common, phase: 'review' })

    assert.match(review.prompt, /这是审稿阶段|本轮是审稿阶段/u, 'review 阶段要有明确段头')
    // 去 AI 味的招牌条文（de-ai-writing / humanizer 的共有内容）
    assert.match(review.prompt, /不是…而是|不是……而是|机器指纹|三项以上/u, 'review 要带出去 AI 的具体条文')
    // 生效清单要如实回报，界面据此标注
    assert.ok(Array.isArray(review.applied.reviewSkills) && review.applied.reviewSkills.length > 0)
    assert.ok(review.applied.reviewSkills.every((skill) => ['review', 'transform'].includes(skill.category)))

    // 写稿阶段不得注入这些段
    assert.doesNotMatch(write.prompt, /本轮是审稿阶段/u)
    assert.equal(write.applied.reviewSkills, undefined)
  })
})
