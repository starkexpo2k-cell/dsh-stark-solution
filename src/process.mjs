import { spawn } from 'node:child_process'

const TERMINATION_GRACE_MS = 1_000

export class ProcessLaunchError extends Error {
  constructor(command, cause) {
    super(`Could not start executable: ${command}`, { cause })
    this.name = 'ProcessLaunchError'
    this.code = 'PROCESS_LAUNCH_FAILED'
  }
}

export async function runProcess(command, args, {
  cwd,
  env = process.env,
  signal,
  timeoutMs = 120_000,
  maxOutputBytes = 1_048_576,
} = {}) {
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
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, {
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

    const stdout = []
    const stderr = []
    let outputBytes = 0
    let timedOut = false
    let cancelled = false
    let outputLimited = false
    let settled = false
    let killTimer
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

    const collect = (target, chunk) => {
      const available = Math.max(0, maxOutputBytes - outputBytes)
      const accepted = chunk.subarray(0, available)
      if (accepted.length > 0) target.push(accepted)
      outputBytes += accepted.length
      if (accepted.length < chunk.length && !outputLimited) {
        outputLimited = true
        terminate()
      }
    }

    child.stdout.on('data', (chunk) => collect(stdout, chunk))
    child.stderr.on('data', (chunk) => collect(stderr, chunk))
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

function stopProcessTree(child, signal) {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return
  try {
    if (process.platform !== 'win32') {
      process.kill(-child.pid, signal)
    } else {
      child.kill(signal)
    }
  } catch (error) {
    if (error?.code !== 'ESRCH') child.kill(signal)
  }
}

function emptyResult(overrides) {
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
