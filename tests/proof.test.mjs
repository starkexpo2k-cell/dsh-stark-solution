import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '../src/process.mjs'
import { runProof } from '../src/proof.mjs'

const request = {
  repoPath: '/repo',
  baseCommit: 'a'.repeat(40),
  candidateCommit: 'b'.repeat(40),
  testFiles: ['test/regression.test.mjs'],
}

function createWorktreeStub(overrides = {}) {
  return async () => ({
    repoRoot: '/repo',
    baseCommit: request.baseCommit,
    candidateCommit: request.candidateCommit,
    basePath: '/tmp/base',
    candidatePath: '/tmp/candidate',
    cleanup: async () => {},
    ...overrides,
  })
}

function testRun(outcome) {
  return {
    adapter: 'stub-v1',
    outcome,
    discovered: true,
    exitCode: outcome === 'passed' ? 0 : 1,
    durationMs: 5,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
  }
}

test('runs the same explicit tests on base and candidate and verifies only the expected transition', async () => {
  const calls = []
  const report = await runProof(request, {
    createWorktrees: createWorktreeStub(),
    runTests: async (path, files, options) => {
      calls.push({ path, files, options })
      return testRun(path === '/tmp/base' ? 'assertion-failure' : 'passed')
    },
    now: () => new Date('2025-01-02T03:04:05.000Z'),
  })

  assert.equal(report.verdict, 'verified')
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.createdAt, '2025-01-02T03:04:05.000Z')
  assert.deepEqual(calls.map(({ path }) => path), ['/tmp/base', '/tmp/candidate'])
  assert.deepEqual(calls[0].files, request.testFiles)
  assert.equal(calls[0].options.timeoutMs, 120_000)
})

test('proves a regression end to end using real Git worktrees and Node test runs', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'stark-proof-e2e-'))
  const repo = join(parent, 'repo')
  await mkdir(join(repo, 'src'), { recursive: true })
  await mkdir(join(repo, 'test'))
  t.after(() => rm(parent, { recursive: true, force: true }))

  await git(repo, ['init', '-b', 'main'])
  await git(repo, ['config', 'user.name', 'StarkProof test'])
  await git(repo, ['config', 'user.email', 'stark-proof@example.invalid'])
  await writeFile(join(repo, 'src', 'value.mjs'), 'export const value = false\n')
  await writeRegressionTest(repo)
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'base regression'])
  const baseCommit = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()

  await writeFile(join(repo, 'src', 'value.mjs'), 'export const value = true\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'fix regression'])
  const candidateCommit = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()

  const report = await runProof({
    repoPath: repo,
    baseCommit,
    candidateCommit,
    testFiles: ['test/regression.test.mjs'],
    timeoutMs: 10_000,
  })

  assert.equal(report.verdict, 'verified')
  assert.equal(report.runs.base.outcome, 'assertion-failure')
  assert.equal(report.runs.candidate.outcome, 'passed')
  assert.equal((await git(repo, ['worktree', 'list', '--porcelain'])).stdout.trim().split('\n\n').length, 1)
})

test('does not return a verdict when temporary worktree cleanup fails', async () => {
  await assert.rejects(runProof(request, {
    createWorktrees: createWorktreeStub({
      cleanup: async () => {
        throw new Error('cleanup failed')
      },
    }),
    runTests: async (path) => testRun(path === '/tmp/base' ? 'assertion-failure' : 'passed'),
  }), /cleanup failed/)
})

test('attempts cleanup when a test runner fails and preserves both failures', async () => {
  let cleaned = false
  await assert.rejects(runProof(request, {
    createWorktrees: createWorktreeStub({
      cleanup: async () => {
        cleaned = true
        throw new Error('cleanup failed')
      },
    }),
    runTests: async () => {
      throw new Error('runner failed')
    },
  }), (error) => {
    assert.ok(error instanceof AggregateError)
    assert.match(error.message, /cleanup was incomplete/)
    assert.equal(error.errors.length, 2)
    return true
  })
  assert.equal(cleaned, true)
})

async function writeRegressionTest(repo) {
  await writeFile(
    join(repo, 'test', 'regression.test.mjs'),
    `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { value } from '../src/value.mjs'\n\ntest('regression is fixed', () => assert.equal(value, true))\n`,
  )
}

async function git(repo, args) {
  const result = await runProcess('git', ['-C', repo, ...args], { timeoutMs: 10_000 })
  assert.equal(result.exitCode, 0, result.stderr)
  return result
}
