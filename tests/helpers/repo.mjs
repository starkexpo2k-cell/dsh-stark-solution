import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runProcess } from '../../lib/git/process.js'

export async function git(cwd, args, options = {}) {
  const result = await runProcess('git', ['-C', cwd, ...args], { timeoutMs: 15_000, ...options })
  assert.equal(result.exitCode, 0, `git ${args.join(' ')} failed: ${result.stderr || result.stdout}`)
  return result
}

export async function createRepo(t, prefix = 'stark-test-') {
  const parent = await mkdtemp(join(tmpdir(), prefix))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const dir = join(parent, 'repo')
  await mkdir(dir, { recursive: true })
  await git(dir, ['init', '-q', '-b', 'main'])
  await git(dir, ['config', 'user.name', 'StarkProof Test'])
  await git(dir, ['config', 'user.email', 'stark-proof@example.invalid'])
  const write = async (relPath, content) => {
    const target = join(dir, relPath)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
  const commit = async (message) => {
    await git(dir, ['add', '-A'])
    await git(dir, ['commit', '-qm', message])
    return (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim()
  }
  return { parent, dir, write, commit }
}

export async function snapshotCheckout(dir) {
  return {
    status: (await git(dir, ['status', '--porcelain=v1', '-uall'])).stdout,
    head: (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim(),
    index: (await git(dir, ['ls-files', '--stage'])).stdout,
    stash: (await git(dir, ['stash', 'list'])).stdout,
    branches: (await git(dir, ['branch', '--list', '--format=%(refname) %(objectname)'])).stdout,
    worktrees: (await git(dir, ['worktree', 'list', '--porcelain'])).stdout,
  }
}

export async function listWorktreeCount(dir) {
  const output = (await git(dir, ['worktree', 'list', '--porcelain'])).stdout
  return output.trim().split('\n\n').length
}

export function regressionTestSource(testName = 'regression is fixed', expect = 'true') {
  return `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'

test('${testName}', () => assert.equal(value, ${expect}))
`
}
