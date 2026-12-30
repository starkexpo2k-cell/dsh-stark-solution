import { spawn } from 'node:child_process'

const TERMINATION_GRACE_MS = 1_000

export class ProcessLaunchError extends Error {
  readonly code = 'PROCESS_LAUNCH_FAILED'
  readonly command: string
  readonly errno: string | undefined

  constructor(command: string, cause: unknown) {
    super(`Could not start executable: ${command}`, { cause })
    this.name = 'ProcessLaunchError'
    this.command = command
    const candidate = cause as { code?: string } | undefined
    this.errno = candidate?.code
  }
}

export interface ProcessResult {
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  cancelled: boolean
  outputLimited: boolean
}

export interface RunProcessOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  timeoutMs?: number
  maxOutputBytes?: number
}

function emptyResult(overrides: Partial<ProcessResult> = {}): ProcessResult {
  return {
    exitCode: null,
    signal: null,
    stdout: '',
    stderr: '',
    durationMs: 0,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    ...overrides,
  }
}

export async function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions = {},
): Promise<ProcessResult> {
  const { cwd, env = process.env, signal, timeoutMs = 120_000, maxOutputBytes = 1_048_576 } = options
  if (typeof command !== 'string' || command.length === 0 || !Array.isArray(args)) {
    throw new TypeError('runProcess requires an executable and an argument array.')
  }
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0) {
    throw new TypeError('maxOutputBytes must be a non-negative integer.')
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new TypeError('timeoutMs must be a positive integer.')
  }
  if (signal?.aborted) {
    return emptyResult({ cancelled: true })
  }

  const startedAt = Date.now()
  return new Promise<ProcessResult>((resolve, reject) => {
    let child
    try {
      child = spawn(command, [...args], {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      reject(new ProcessLaunchError(command, error))
      return
    }

    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let outputBytes = 0
    let timedOut = false
    let cancelled = false
    let outputLimited = false
    let settled = false
    let killTimer: NodeJS.Timeout | undefined

    const terminate = () => {
      stopProcessTree(child, 'SIGTERM')
      clearTimeout(killTimer)
      killTimer = setTimeout(() => stopProcessTree(child, 'SIGKILL'), TERMINATION_GRACE_MS)
      killTimer.unref?.()
    }
    const timeout = setTimeout(() => {
      timedOut = true
      terminate()
    }, timeoutMs)
    timeout.unref?.()

    const onAbort = () => {
      cancelled = true
      terminate()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()

    const collect = (target: Buffer[], chunk: Buffer) => {
      const available = Math.max(0, maxOutputBytes - outputBytes)
      const accepted = chunk.subarray(0, available)
      if (accepted.length > 0) target.push(accepted)
      outputBytes += accepted.length
      if (accepted.length < chunk.length && !outputLimited) {
        outputLimited = true
        terminate()
      }
    }

    child.stdout?.on('data', (chunk: Buffer) => collect(stdout, chunk))
    child.stderr?.on('data', (chunk: Buffer) => collect(stderr, chunk))
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      clearTimeout(killTimer)
      signal?.removeEventListener('abort', onAbort)
      reject(new ProcessLaunchError(command, error))
    })
    child.once('close', (exitCode, exitSignal) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      clearTimeout(killTimer)
      signal?.removeEventListener('abort', onAbort)
      resolve({
        exitCode,
        signal: exitSignal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        durationMs: Date.now() - startedAt,
        timedOut,
        cancelled,
        outputLimited,
      })
    })
  })
}

function stopProcessTree(child: ReturnType<typeof spawn>, signal: NodeJS.Signals): void {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return
  if (process.platform === 'win32') {
    if (signal === 'SIGKILL' || signal === 'SIGTERM') {
      try {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        })
        killer.once('error', () => {
          try {
            child.kill(signal)
          } catch {
            /* process already gone */
          }
        })
      } catch {
        try {
          child.kill(signal)
        } catch {
          /* process already gone */
        }
      }
    }
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ESRCH') {
      try {
        child.kill(signal)
      } catch {
        /* process already gone */
      }
    }
  }
}

export function isMissingExecutableError(error: unknown): boolean {
  return error instanceof ProcessLaunchError && (error.errno === 'ENOENT' || error.errno === 'EACCES')
}
