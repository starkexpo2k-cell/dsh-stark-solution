import { createHash } from 'node:crypto'
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export class LockError extends Error {
  readonly code = 'LOCK_FAILED'
  constructor(message: string) {
    super(message)
    this.name = 'LockError'
  }
}

async function lockDirectory(): Promise<string> {
  const directory = join(tmpdir(), 'stark-proof-locks')
  await mkdir(directory, { recursive: true })
  return directory
}

function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

export interface RepoLock {
  path: string
  release(): Promise<void>
}

export async function acquireRepoLock(
  key: string,
  options: { timeoutMs?: number; signal?: AbortSignal; pollMs?: number } = {},
): Promise<RepoLock> {
  const timeoutMs = options.timeoutMs ?? 30_000
  const pollMs = options.pollMs ?? 50
  const directory = await lockDirectory()
  const digest = createHash('sha256').update(resolve(key)).digest('hex').slice(0, 24)
  const path = join(directory, `${digest}.lock`)
  const deadline = Date.now() + Math.max(0, timeoutMs)
  for (;;) {
    if (options.signal?.aborted) throw new LockError('Cancelled while waiting for the repository lock.')
    try {
      const handle = await open(path, 'wx')
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }))
      await handle.close()
      let released = false
      return {
        path,
        async release() {
          if (released) return
          released = true
          try {
            await unlink(path)
          } catch {
            /* another process pruned the lock */
          }
        },
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
      try {
        const text = await readFile(path, 'utf8')
        const info = JSON.parse(text) as { pid?: number }
        if (info.pid !== undefined && !isAlive(info.pid)) {
          await unlink(path).catch(() => {})
          continue
        }
      } catch {
        /* lock is being written; retry */
      }
      if (Date.now() > deadline) {
        throw new LockError('Timed out waiting for another StarkProof run on the same repository.')
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, pollMs))
    }
  }
}
