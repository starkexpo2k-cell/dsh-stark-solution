import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runMutate, renderMutationMarkdown } from '../lib/core/mutate.js'
import { createRepo, git } from './helpers/repo.mjs'

const regressionTest = `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('regression', () => assert.equal(value, true))
`
const weakTest = `import test from 'node:test'
import assert from 'node:assert/strict'
test('always passes', () => assert.ok(true))
`

test('mutate kills a mutant when the selected test fails on it and never emits a P0 verdict', async (t) => {
  const repo = await createRepo(t, 'stark-mutate-kill-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/a.test.mjs', regressionTest)
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')

  const report = await runMutate(
    {
      repoPath: repo.dir,
      baseCommit,
      candidateCommit,
      tests: [{ file: 'test/a.test.mjs' }],
      timeoutMs: 8000,
    },
    { maxMutants: 3, now: () => new Date('2026-12-30T00:00:00.000Z') },
  )
  assert.equal(report.summary.total, 2)
  assert.equal(report.summary.killed, 2)
  assert.equal(report.summary.survived, 0)
  assert.ok(report.mutants.some((row) => row.status === 'Killed'))
  assert.ok(report.mutants.some((row) => row.operator === 'hunk-revert'))
  assert.equal(report.summary.killed >= 1, true)
  assert.equal(report.tool.component, 'mutate')
  assert.equal(Object.hasOwn(report, 'verdict'), false)
  assert.equal(report.weakTests.length, 0)
  assert.equal(report.cleanup.worktreesRemoved, true)
  assert.match(report.note, /never change the P0/)
  assert.match(renderMutationMarkdown(report), /# StarkProof mutation report/)
  const worktrees = (await git(repo.dir, ['worktree', 'list', '--porcelain'])).stdout.trim().split('\n\n')
  assert.equal(worktrees.length, 1)
})

test('mutate marks surviving mutants and weak tests without changing the checked-out candidate', async (t) => {
  const repo = await createRepo(t, 'stark-mutate-weak-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/a.test.mjs', weakTest)
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')

  const report = await runMutate(
    {
      repoPath: repo.dir,
      baseCommit,
      candidateCommit,
      tests: [{ file: 'test/a.test.mjs' }],
      timeoutMs: 8000,
    },
    { maxMutants: 3 },
  )
  assert.equal(report.summary.survived >= 1, true)
  assert.ok(report.mutants.some((row) => row.status === 'Survived'))
  assert.deepEqual(report.weakTests, [{ file: 'test/a.test.mjs', id: 'always passes' }])
  assert.equal(report.summary.killed, 0)
  assert.equal(report.tool.version, '1.0.0')
  const content = await import('node:fs/promises').then((fs) => fs.readFile(join(repo.dir, 'src', 'value.mjs'), 'utf8'))
  assert.equal(content, 'export const value = true\n')
})

test('mutate CLI supports markdown output and exits 1 for weak tests', async (t) => {
  const repo = await createRepo(t, 'stark-mutate-cli-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/a.test.mjs', weakTest)
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const { runProcess } = await import('../lib/git/process.js')
  const cli = fileURLToPath(new URL('../bin/stark-proof.mjs', import.meta.url))
  const result = await runProcess(
    process.execPath,
    [
      cli,
      'mutate',
      '--repo',
      repo.dir,
      '--base',
      baseCommit,
      '--candidate',
      candidateCommit,
      '--test',
      'test/a.test.mjs',
      '--format',
      'markdown',
      '--max-mutants',
      '2',
    ],
    { timeoutMs: 30_000, maxOutputBytes: 2 * 1024 * 1024 },
  )
  assert.equal(result.exitCode, 1, result.stderr)
  assert.match(result.stdout, /# StarkProof mutation report/)
  assert.match(result.stdout, /Weak tests/)
})
