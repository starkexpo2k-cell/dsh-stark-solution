import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { runProcess } from './process.mjs'

const HASH_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

export class GitOperationError extends Error {
  constructor(operation, result) {
    const detail = result.stderr.trim() || result.stdout.trim()
    super(`Git ${operation} failed${detail ? `: ${detail}` : '.'}`)
    this.name = 'GitOperationError'
    this.code = 'GIT_OPERATION_FAILED'
    this.exitCode = result.exitCode
    this.timedOut = result.timedOut
    this.cancelled = result.cancelled
  }
}

export async function resolveRepository(repoPath, { signal } = {}) {
  if (typeof repoPath !== 'string' || repoPath.trim() === '') {
    throw new TypeError('repoPath must be a non-empty path.')
  }
  const realPath = await realpath(resolve(repoPath))
  const result = await runGit(realPath, ['rev-parse', '--show-toplevel'], { signal })
  return realpath(result.stdout.trim())
}

export async function resolveCommit(repoRoot, commit, { signal } = {}) {
  if (typeof commit !== 'string' || !HASH_PATTERN.test(commit)) {
    throw new TypeError('A full 40- or 64-character commit hash is required.')
  }
  const result = await runGit(
    repoRoot,
    ['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`],
    { signal },
  )
  const resolved = result.stdout.trim().toLowerCase()
  if (resolved !== commit.toLowerCase()) {
    throw new TypeError(`The resolved commit does not match the requested full hash: ${commit}`)
  }
  return resolved
}

export async function createProofWorktrees({
  repoPath,
  baseCommit,
  candidateCommit,
  signal,
}) {
  const repoRoot = await resolveRepository(repoPath, { signal })
  const base = await resolveCommit(repoRoot, baseCommit, { signal })
  const candidate = await resolveCommit(repoRoot, candidateCommit, { signal })
  if (base === candidate) throw new TypeError('Base and candidate commits must be different.')

  const root = await mkdtemp(join(tmpdir(), 'stark-proof-'))
  const worktrees = []
  let closed = false
  const basePath = join(root, 'base')
  const candidatePath = join(root, 'candidate')

  try {
    await addWorktree(repoRoot, basePath, base, signal)
    worktrees.push({ path: basePath, active: true })
    await addWorktree(repoRoot, candidatePath, candidate, signal)
    worktrees.push({ path: candidatePath, active: true })
  } catch (error) {
    try {
      await cleanup()
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Worktree setup failed and cleanup was incomplete.')
    }
    throw error
  }

  return Object.freeze({
    repoRoot,
    baseCommit: base,
    candidateCommit: candidate,
    basePath,
    candidatePath,
    cleanup,
  })

  async function cleanup() {
    if (closed) return
    const failures = []
    for (const worktree of [...worktrees].reverse()) {
      if (!worktree.active) continue
      try {
        await runGit(repoRoot, ['worktree', 'remove', '--force', worktree.path])
        worktree.active = false
      } catch (error) {
        failures.push(error)
      }
    }

    if (failures.length > 0) {
      throw new AggregateError(failures, 'One or more StarkProof worktrees could not be removed.')
    }

    const resolvedRoot = await realpath(root)
    if (
      dirname(resolvedRoot) !== await realpath(tmpdir())
      || !basename(resolvedRoot).startsWith('stark-proof-')
    ) {
      throw new Error('Refusing to remove a worktree directory outside the StarkProof temporary root.')
    }
    await rm(resolvedRoot, { recursive: true, force: false })
    closed = true
  }
}

async function addWorktree(repoRoot, path, commit, signal) {
  await runGit(repoRoot, ['worktree', 'add', '--detach', path, commit], { signal })
}

async function runGit(repoRoot, args, { signal } = {}) {
  const result = await runProcess('git', ['-C', repoRoot, ...args], {
    signal,
    timeoutMs: 30_000,
    maxOutputBytes: 256 * 1024,
  })
  if (result.exitCode !== 0 || result.cancelled || result.timedOut || result.outputLimited) {
    throw new GitOperationError(args[0] ?? 'command', result)
  }
  return result
}
