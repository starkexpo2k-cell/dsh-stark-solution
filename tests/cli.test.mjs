import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runProcess } from '../src/process.mjs'

const cliPath = fileURLToPath(new URL('../bin/stark-proof.mjs', import.meta.url))

test('CLI proves a regression end to end against two real Git revisions', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'stark-cli-e2e-'))
  const repo = join(parent, 'repo')
  await mkdir(join(repo, 'src'), { recursive: true })
  await mkdir(join(repo, 'test'))
  t.after(() => rm(parent, { recursive: true, force: true }))

  await git(repo, ['init', '-b', 'main'])
  await git(repo, ['config', 'user.name', 'StarkProof CLI test'])
  await git(repo, ['config', 'user.email', 'stark-proof-cli@example.invalid'])
  await writeFile(join(repo, 'src', 'value.mjs'), 'export const value = false\n')
  await writeFile(
    join(repo, 'test', 'regression.test.mjs'),
    `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { value } from '../src/value.mjs'\n\ntest('regression is fixed', () => assert.equal(value, true))\n`,
  )
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'base regression'])
  const baseCommit = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()

  await writeFile(join(repo, 'src', 'value.mjs'), 'export const value = true\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'fix regression'])
  const candidateCommit = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()

  const result = await runProcess(process.execPath, [
    cliPath,
    '--repo', repo,
    '--base', baseCommit,
    '--candidate', candidateCommit,
    '--test', 'test/regression.test.mjs',
  ], {
    timeoutMs: 30_000,
    maxOutputBytes: 1_048_576,
  })

  assert.equal(result.exitCode, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.verdict, 'verified')
  assert.equal(report.runs.base.outcome, 'assertion-failure')
  assert.equal(report.runs.candidate.outcome, 'passed')
  assert.deepEqual(report.testFiles, ['test/regression.test.mjs'])
})

async function git(repo, args) {
  const result = await runProcess('git', ['-C', repo, ...args], { timeoutMs: 10_000 })
  assert.equal(result.exitCode, 0, result.stderr)
  return result
}
