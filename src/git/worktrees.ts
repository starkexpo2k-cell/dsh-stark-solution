import { lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { runGit, resolveCommit, resolveRepository, type GitOperationError } from './revisions.js'

export interface ProofWorktrees {
  repoRoot: string
  baseCommit: string
  candidateCommit: string
  basePath: string
  candidatePath: string
  tempRoot: string
  logsDir: string
  cleanup(): Promise<void>
}

export async function createProofWorktrees({
  repoPath,
  baseCommit,
  candidateCommit,
  signal,
}: {
  repoPath: string
  baseCommit: string
  candidateCommit: string
  signal?: AbortSignal
}): Promise<ProofWorktrees> {
  const repoRoot = await resolveRepository(repoPath, { signal })
  const base = await resolveCommit(repoRoot, baseCommit, { signal })
  const candidate = await resolveCommit(repoRoot, candidateCommit, { signal })
  if (base === candidate) throw new TypeError('Base and candidate commits must be different.')

  const root = await mkdtemp(join(await realpath(tmpdir()), 'stark-proof-'))
  const logsDir = join(root, 'logs')
  await mkdir(logsDir, { recursive: true })
  const worktrees: Array<{ path: string; active: boolean }> = []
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

  return {
    repoRoot,
    baseCommit: base,
    candidateCommit: candidate,
    basePath,
    candidatePath,
    tempRoot: root,
    logsDir,
    cleanup,
  }

  async function cleanup(): Promise<void> {
    if (closed) return
    const failures: unknown[] = []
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
    const tempRoot = await realpath(tmpdir())
    const rootInfo = await lstat(resolvedRoot)
    if (
      rootInfo.isSymbolicLink()
      || !rootInfo.isDirectory()
      || dirname(resolvedRoot) !== tempRoot
      || !basename(resolvedRoot).startsWith('stark-proof-')
    ) {
      throw new Error('Refusing to remove a worktree directory outside the StarkProof temporary root.')
    }
    await rm(resolvedRoot, { recursive: true, force: false })
    closed = true
  }
}

async function addWorktree(repoRoot: string, path: string, commit: string, signal?: AbortSignal): Promise<void> {
  await runGit(repoRoot, ['worktree', 'add', '--detach', path, commit], { signal })
}

export type { GitOperationError }
