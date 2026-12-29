import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '../src/process.mjs'
import { createProofWorktrees, resolveCommit, resolveRepository } from '../src/worktrees.mjs'

test('prepares distinct revisions outside the source checkout and cleans them up', async (t) => {
  const fixture = await createGitFixture()
  t.after(() => rm(fixture.parent, { recursive: true, force: true }))

  const worktrees = await createProofWorktrees({
    repoPath: fixture.repo,
    baseCommit: fixture.base,
    candidateCommit: fixture.candidate,
  })

  assert.notEqual(worktrees.basePath, fixture.repo)
  assert.notEqual(worktrees.candidatePath, fixture.repo)
  assert.equal(await readFile(join(worktrees.basePath, 'value.txt'), 'utf8'), 'base\n')
  assert.equal(await readFile(join(worktrees.candidatePath, 'value.txt'), 'utf8'), 'candidate\n')
  assert.equal(await readFile(join(fixture.repo, 'value.txt'), 'utf8'), 'candidate\n')

  await worktrees.cleanup()
  await worktrees.cleanup()
  const listing = await git(fixture.repo, ['worktree', 'list', '--porcelain'])
  assert.equal(listing.stdout.trim().split('\n\n').length, 1)
})

test('resolves only full immutable commit hashes', async (t) => {
  const fixture = await createGitFixture()
  t.after(() => rm(fixture.parent, { recursive: true, force: true }))

  assert.equal(await resolveRepository(fixture.repo), fixture.repo)
  assert.equal(await resolveCommit(fixture.repo, fixture.base), fixture.base)
  await assert.rejects(resolveCommit(fixture.repo, 'main'), /full 40- or 64-character/)
})

async function createGitFixture() {
  const parent = await mkdtemp(join(tmpdir(), 'stark-test-repo-'))
  const repo = join(parent, 'repo')
  await mkdir(repo)
  await git(repo, ['init', '-b', 'main'])
  await git(repo, ['config', 'user.name', 'Fixture'])
  await git(repo, ['config', 'user.email', 'fixture@example.invalid'])
  await writeFile(join(repo, 'value.txt'), 'base\n')
  await git(repo, ['add', 'value.txt'])
  await git(repo, ['commit', '-m', 'base'])
  const base = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  await writeFile(join(repo, 'value.txt'), 'candidate\n')
  await git(repo, ['commit', '-am', 'candidate'])
  const candidate = (await git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  return { parent, repo, base, candidate }
}

async function git(repo, args) {
  const result = await runProcess('git', ['-C', repo, ...args], { timeoutMs: 10_000 })
  assert.equal(result.exitCode, 0, result.stderr)
  return result
}
