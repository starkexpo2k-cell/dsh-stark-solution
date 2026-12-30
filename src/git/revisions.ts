import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, relative, resolve, sep } from 'node:path'
import { runProcess, type ProcessResult, type RunProcessOptions } from './process.js'

const HASH_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

export class GitOperationError extends Error {
  readonly code = 'GIT_OPERATION_FAILED'
  readonly operation: string
  readonly exitCode: number | null
  readonly timedOut: boolean
  readonly cancelled: boolean
  readonly stderrText: string

  constructor(operation: string, result: ProcessResult) {
    const detail = result.stderr.trim() || result.stdout.trim()
    super(`Git ${operation} failed${detail ? `: ${detail}` : '.'}`)
    this.name = 'GitOperationError'
    this.operation = operation
    this.exitCode = result.exitCode
    this.timedOut = result.timedOut
    this.cancelled = result.cancelled
    this.stderrText = result.stderr
  }
}

export async function runGit(
  repoRoot: string,
  args: readonly string[],
  options: { signal?: AbortSignal; timeoutMs?: number; maxOutputBytes?: number } = {},
): Promise<ProcessResult> {
  const result = await runProcess('git', ['-C', repoRoot, ...args], {
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? 30_000,
    maxOutputBytes: options.maxOutputBytes ?? 512 * 1024,
  })
  if (result.exitCode !== 0 || result.cancelled || result.timedOut || result.outputLimited) {
    throw new GitOperationError(args[0] ?? 'command', result)
  }
  return result
}

export function isInsideStarkTempRoot(root: string): boolean {
  const resolved = resolve(root)
  const temp = resolve(tmpdir())
  const rel = relative(temp, resolved)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return false
  const first = rel.split(sep)[0]
  return typeof first === 'string' && first.startsWith('stark-proof-')
}

export async function resolveRepository(repoPath: string, { signal }: { signal?: AbortSignal } = {}): Promise<string> {
  if (typeof repoPath !== 'string' || repoPath.trim() === '') {
    throw new TypeError('repoPath must be a non-empty path.')
  }
  const realPath = await realpath(resolve(repoPath))
  const result = await runGit(realPath, ['rev-parse', '--show-toplevel'], { signal })
  const root = await realpath(result.stdout.trim())
  if (isInsideStarkTempRoot(root)) {
    throw new Error('Refusing to run inside a StarkProof temporary worktree root.')
  }
  return root
}

export async function resolveCommit(
  repoRoot: string,
  commit: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string> {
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

export async function treeHash(
  repoRoot: string,
  commit: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string> {
  const result = await runGit(repoRoot, ['rev-parse', '--verify', `${commit}^{tree}`], { signal })
  return result.stdout.trim()
}

export async function listChangedFiles(
  repoRoot: string,
  base: string,
  candidate: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string[]> {
  const result = await runGit(
    repoRoot,
    ['diff', '--name-only', '--no-renames', '-z', `${base}..${candidate}`],
    { signal },
  )
  return result.stdout.split('\0').filter((entry) => entry.length > 0).map(normalizeGitPath)
}

export async function readBlobAtCommit(
  repoRoot: string,
  commit: string,
  filePath: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<Buffer | null> {
  const result = await runProcess(
    'git',
    ['-C', repoRoot, 'cat-file', '-p', `${commit}:${filePath}`],
    { signal, timeoutMs: 30_000, maxOutputBytes: 8 * 1024 * 1024 },
  )
  if (result.exitCode !== 0 || result.cancelled || result.timedOut || result.outputLimited) {
    if (result.exitCode === 128 || result.exitCode === 1) return null
    throw new GitOperationError('cat-file', result)
  }
  return Buffer.from(result.stdout, 'utf8')
}

export async function remoteUrl(
  repoRoot: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string | null> {
  const result = await runProcess('git', ['-C', repoRoot, 'config', '--get', 'remote.origin.url'], {
    signal,
    timeoutMs: 10_000,
    maxOutputBytes: 64 * 1024,
  })
  if (result.exitCode !== 0) return null
  const value = result.stdout.trim()
  return value === '' ? null : value
}

export async function gitVersion({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  const result = await runProcess('git', ['--version'], {
    signal,
    timeoutMs: 10_000,
    maxOutputBytes: 64 * 1024,
  })
  if (result.exitCode !== 0) return 'unknown'
  const match = result.stdout.match(/(\d+\.\d+(?:\.\d+)?)/)
  return match?.[1] ?? 'unknown'
}

function normalizeGitPath(path: string): string {
  return path.replaceAll('\\', '/')
}

export function classifyGitFailure(error: unknown): 'git-write-denied' | 'worktree-failed' | 'invalid-revision' {
  if (error instanceof GitOperationError) {
    const text = `${error.message}\n${error.stderrText}`.toLowerCase()
    if (
      text.includes('permission denied')
      || text.includes('operation not permitted')
      || text.includes('read-only file system')
      || text.includes('eacces')
      || text.includes('eperm')
    ) {
      return 'git-write-denied'
    }
    if (error.operation === 'rev-parse') return 'invalid-revision'
  }
  if (error instanceof TypeError && /commit/i.test(error.message)) return 'invalid-revision'
  return 'worktree-failed'
}

export function validateCommitFormat(commit: string): boolean {
  return HASH_PATTERN.test(commit)
}

export function basenameSafe(path: string): string {
  return basename(path)
}

export type { RunProcessOptions }
