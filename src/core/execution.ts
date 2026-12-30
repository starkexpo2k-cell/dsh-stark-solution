import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isMissingExecutableError, runProcess } from '../git/process.js'
import { RunnerMissingError } from './errors.js'
import { MAX_OUTPUT_BYTES } from './contract.js'
import type {
  ConditionCode,
  InvocationPlan,
  RawRun,
  RunResult,
  RunnerAdapter,
  TestObservation,
  TestSelection,
  TestStatus,
  CommandProfile,
} from './types.js'

function buildEnvironment(plan: InvocationPlan, reportFile: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of plan.allowedEnvKeys) {
    const value = process.env[key]
    if (typeof value === 'string') env[key] = value
  }
  for (const [key, value] of Object.entries(plan.setEnv)) {
    env[key] = value.replaceAll('{REPORT_FILE}', reportFile ?? '')
  }
  if (plan.needsReportFile && reportFile) {
    env.STARK_NODE_TEST_REPORT = reportFile
  }
  return env
}

export async function runPlan({
  worktreePath,
  plan,
  logsDir,
  side,
  index,
  signal,
  timeoutMs,
  maxOutputBytes = MAX_OUTPUT_BYTES,
}: {
  worktreePath: string
  plan: InvocationPlan
  logsDir: string
  side: 'base' | 'candidate'
  index: number
  signal?: AbortSignal
  timeoutMs: number
  maxOutputBytes?: number
}): Promise<{ raw: RawRun; ReportText: string }> {
  const reportFile = plan.needsReportFile
    ? join(logsDir, `${side}-${index}-${plan.id.replace(/[^a-z0-9_-]/gi, '_')}.ndjson`)
    : null
  const env = buildEnvironment(plan, reportFile)
  const argv = reportFile ? plan.argv.map((part) => part.replaceAll('{REPORT_FILE}', reportFile)) : [...plan.argv]
  let result
  try {
    result = await runProcess(plan.executable, argv, {
      cwd: worktreePath,
      env,
      signal,
      timeoutMs,
      maxOutputBytes,
    })
  } catch (error) {
    if (isMissingExecutableError(error)) throw new RunnerMissingError(plan.executable, error)
    throw error
  }
  let reportText = ''
  if (reportFile) {
    try {
      reportText = await readFile(reportFile, 'utf8')
    } catch {
      reportText = ''
    }
  }
  let outputLimited = result.outputLimited
  if (!outputLimited) {
    const captured =
      Buffer.byteLength(result.stdout, 'utf8') +
      Buffer.byteLength(result.stderr, 'utf8') +
      Buffer.byteLength(reportText, 'utf8')
    if (captured > maxOutputBytes) {
      outputLimited = true
      const room = Math.max(
        0,
        maxOutputBytes - Buffer.byteLength(result.stdout, 'utf8') - Buffer.byteLength(result.stderr, 'utf8'),
      )
      reportText = Buffer.from(reportText, 'utf8').subarray(0, room).toString('utf8')
    }
  }
  return {
    ReportText: reportText,
    raw: {
      exitCode: result.exitCode,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      cancelled: result.cancelled,
      outputLimited,
      reportText,
      cwd: worktreePath,
    },
  }
}

function mergeStatus(results: readonly RunResult[]): {
  status: RunResult['status']
  timedOut: boolean
  cancelled: boolean
  outputLimited: boolean
} {
  const timedOut = results.some((run) => run.timedOut)
  const cancelled = results.some((run) => run.cancelled)
  const outputLimited = results.some((run) => run.outputLimited)
  let status: RunResult['status'] = 'completed'
  if (timedOut) status = 'timeout'
  else if (cancelled) status = 'cancelled'
  else if (outputLimited) status = 'output-limit'
  else {
    const failed = results.find((run) => run.status === 'launch-failed')
    if (failed) status = 'launch-failed'
  }
  return { status, timedOut, cancelled, outputLimited }
}

function keyOf(file: string, id: string): string {
  return `${file}\u0000${id}`
}

export async function executeSide({
  worktreePath,
  selection,
  adapter,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  profile,
  plans,
  logsDir,
  side,
  signal,
  timeoutMs,
  maxOutputBytes = MAX_OUTPUT_BYTES,
}: {
  worktreePath: string
  selection: readonly TestSelection[]
  adapter: RunnerAdapter
  profile: CommandProfile
  plans: readonly InvocationPlan[]
  logsDir: string
  side: 'base' | 'candidate'
  signal?: AbortSignal
  timeoutMs: number
  maxOutputBytes?: number
}): Promise<RunResult> {
  const results: RunResult[] = []
  let totalDuration = 0
  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index]
    if (!plan) continue
    const { raw } = await runPlan({
      worktreePath,
      plan,
      logsDir,
      side,
      index,
      signal,
      timeoutMs,
      maxOutputBytes,
    })
    const parsed = adapter.parse(raw, plan, selection)
    results.push(parsed)
    totalDuration += parsed.durationMs
  }

  for (const entry of selection) {
    const covered = results.some((run) =>
      run.tests.some((test) => test.file === entry.file && (entry.id === undefined || test.id === entry.id)),
    )
    if (!covered && entry.id !== undefined) {
      const fallback: RunResult = {
        adapter: { id: adapter.id, version: adapter.version },
        status: 'completed',
        exitCode: null,
        signal: null,
        durationMs: 0,
        timedOut: false,
        cancelled: false,
        outputLimited: false,
        conditions: [],
        tests: [{ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' }],
        summary: { tests: 1, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 1 },
        stdout: '',
        stderr: '',
        reportText: '',
        logTruncated: false,
      }
      results.push(fallback)
    }
  }

  const tests: TestObservation[] = []
  const seen = new Set<string>()
  for (const run of results) {
    for (const test of run.tests) {
      const key = keyOf(test.file, test.id)
      if (seen.has(key)) continue
      seen.add(key)
      tests.push(test)
    }
  }
  const conditions: ConditionCode[] = []
  for (const run of results) {
    for (const condition of run.conditions) {
      if (!conditions.includes(condition)) conditions.push(condition)
    }
  }
  const merged = mergeStatus(results)
  const first = results[0]
  return {
    adapter: { id: adapter.id, version: adapter.version },
    status: merged.status,
    exitCode: first?.exitCode ?? null,
    signal: first?.signal ?? null,
    durationMs: totalDuration,
    timedOut: merged.timedOut,
    cancelled: merged.cancelled,
    outputLimited: merged.outputLimited,
    conditions,
    tests,
    summary: {
      tests: tests.length,
      passed: tests.filter((test) => test.status === 'passed').length,
      failed: tests.filter((test) => test.status === 'failed').length,
      errored: tests.filter((test) => test.status === 'errored').length,
      skipped: tests.filter((test) => test.status === 'skipped').length,
      notRun: tests.filter((test) => test.status === 'not-run').length,
    },
    stdout: results.map((run) => run.stdout).join(''),
    stderr: results.map((run) => run.stderr).join(''),
    reportText: results.map((run) => run.reportText).join(''),
    logTruncated: results.some((run) => run.logTruncated),
  }
}

export function statusOf(test: TestObservation): TestStatus {
  return test.status
}
