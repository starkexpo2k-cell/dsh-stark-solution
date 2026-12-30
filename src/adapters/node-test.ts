import { fileURLToPath } from 'node:url'
import type {
  ConditionCode,
  FailureKind,
  InvocationPlan,
  RawRun,
  RunResult,
  RunnerAdapter,
  TestObservation,
  TestSelection,
  TestStatus,
  CommandProfile,
} from '../core/types.js'

interface ReporterEvent {
  event?: string
  status?: string
  name?: string
  classname?: string | null
  file?: string
  nesting?: number
  skip?: unknown
  todo?: unknown
  durationMs?: number | null
  failureType?: string | null
  errorName?: string | null
  errorCode?: string | null
  causeName?: string | null
  causeCode?: string | null
  message?: string
  stack?: string | null
  channel?: string
  counts?: {
    tests?: number
    passed?: number
    failed?: number
    cancelled?: number
    skipped?: number
    todo?: number
  } | null
  success?: boolean
}

const NODE_ENV_KEYS = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL']
const DEPENDENCY_PATTERN =
  /ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module|ModuleNotFoundError|ERR_PACKAGE_PATH_NOT_EXPORTED/i
const RETRY_PATTERN = /rerunFailure|flakyFailure|# RETRY|Retry #\d|<rerunFailure>/i

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function reporterPath(): string {
  return fileURLToPath(new URL('./node-test-reporter.js', import.meta.url))
}

function leafOf(id: string): string {
  const parts = id.split(' > ')
  return parts[parts.length - 1] ?? id
}

export function buildNodeTestPlans(selection: readonly TestSelection[], profile: CommandProfile): InvocationPlan[] {
  const reporter = reporterPath()
  const executable = profile.executable ?? process.execPath
  const baseArgs = profile.argv ?? ['--test']
  const allowedEnvKeys = [...new Set([...NODE_ENV_KEYS, ...(profile.envPolicy?.allowed ?? [])])]
  const setEnv: Record<string, string> = { TZ: 'UTC', ...(profile.envPolicy?.set ?? {}) }
  const plans: InvocationPlan[] = []

  const groups = new Map<string, { pattern?: string; files: Set<string> }>()
  for (const entry of selection) {
    const key = entry.id ? `id:${entry.id}` : 'file'
    const group =
      groups.get(key) ??
      (entry.id
        ? { pattern: `^${escapeRegExp(leafOf(entry.id))}$`, files: new Set<string>() }
        : { files: new Set<string>() })
    group.files.add(entry.file)
    groups.set(key, group)
  }

  for (const [key, group] of groups) {
    const argv: string[] = [...baseArgs]
    argv.push(`--test-reporter=${reporter}`)
    if (group.pattern) argv.push(`--test-name-pattern=${group.pattern}`)
    argv.push('--', ...[...group.files].sort())
    plans.push({
      id: key,
      adapterId: 'node-test-reporter-v2',
      files: [...group.files].sort(),
      ...(group.pattern ? { pattern: group.pattern } : {}),
      executable,
      argv,
      env: {},
      allowedEnvKeys,
      setEnv: { ...setEnv },
      needsReportFile: true,
    })
  }
  return plans
}

function emptySummary(notRun: number): RunResult['summary'] {
  return { tests: notRun, passed: 0, failed: 0, errored: 0, skipped: 0, notRun }
}

function observationFromEvent(event: ReporterEvent, file: string, id: string, rawId: string): TestObservation {
  const observation: TestObservation = { file, id, rawId, status: 'failed' }
  if (event.classname) observation.suite = event.classname
  if (typeof event.durationMs === 'number') observation.durationMs = event.durationMs
  const excerptSource = event.message || event.stack || undefined
  if (excerptSource) observation.excerpt = excerptSource
  if (event.event === 'test' && event.status === 'pass') {
    const skipped = (event.skip !== null && event.skip !== undefined && event.skip !== false) || event.todo === true
    observation.status = skipped ? 'skipped' : 'passed'
    return observation
  }
  const failureType = event.failureType ?? ''
  if (failureType === 'hookFailed') {
    observation.status = 'errored'
    return observation
  }
  if (failureType === 'testTimeoutFailure') {
    observation.status = 'timeout'
    return observation
  }
  observation.status = 'failed'
  const names = [event.errorName, event.causeName]
  const codes = [event.errorCode, event.causeCode]
  const isAssertion =
    names.includes('AssertionError') || codes.includes('ERR_ASSERTION') || failureType === 'hookFailed'
  const kind: FailureKind = isAssertion ? 'assertion' : 'exception'
  observation.failureKind = kind
  return observation
}

function dedupe<T>(values: readonly T[]): T[] {
  return [...new Set(values)]
}

export function parseNodeTestOutput(raw: RawRun, plan: InvocationPlan, selection: readonly TestSelection[]): RunResult {
  const conditions: ConditionCode[] = []
  const adapter = { id: 'node-test-reporter-v2', version: 1 }

  if (raw.timedOut || raw.cancelled || raw.outputLimited) {
    if (raw.timedOut) conditions.push('timeout')
    if (raw.cancelled) conditions.push('cancelled')
    if (raw.outputLimited) conditions.push('output-limit')
    return {
      adapter,
      status: raw.timedOut ? 'timeout' : raw.cancelled ? 'cancelled' : 'output-limit',
      exitCode: raw.exitCode,
      signal: raw.signal,
      durationMs: raw.durationMs,
      timedOut: raw.timedOut,
      cancelled: raw.cancelled,
      outputLimited: raw.outputLimited,
      conditions: dedupe(conditions),
      tests: [],
      summary: emptySummary(0),
      stdout: raw.stdout,
      stderr: raw.stderr,
      reportText: raw.reportText,
      logTruncated: raw.outputLimited,
    }
  }

  const lines = raw.reportText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const events: ReporterEvent[] = []
  let malformed = 0
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as ReporterEvent
      if (parsed && typeof parsed === 'object') events.push(parsed)
      else malformed += 1
    } catch {
      malformed += 1
    }
  }
  if (malformed > 0) conditions.push('unclassified')

  const testEvents = events.filter((event) => event.event === 'test' && typeof event.file === 'string')
  const collectionEvents = events.filter((event) => event.event === 'collection-error')
  const summaryEvents = events.filter((event) => event.event === 'summary')
  const outputEvents = events.filter((event) => event.event === 'output')
  const stderrByFile = new Map<string, string>()
  for (const output of outputEvents) {
    if (output.channel !== 'stderr' || !output.file) continue
    stderrByFile.set(output.file, `${stderrByFile.get(output.file) ?? ''}${output.message ?? ''}`.slice(0, 16_384))
  }

  if (summaryEvents.length === 0) {
    conditions.push('runner-crash')
  }

  if (collectionEvents.length > 0) {
    conditions.push('collection-error')
    for (const event of collectionEvents) {
      const text = `${event.message ?? ''}\n${stderrByFile.get(event.file ?? '') ?? ''}`
      if (DEPENDENCY_PATTERN.test(text)) {
        conditions.push('dependency-missing')
        break
      }
    }
  }

  const rawRetryText = `${raw.stdout}\n${raw.stderr}\n${events
    .filter((event) => event.event === 'diagnostic')
    .map((event) => event.message ?? '')
    .join('\n')}`
  if (RETRY_PATTERN.test(rawRetryText)) conditions.push('in-run-retry')

  const pending: TestObservation[] = []
  for (const entry of selection) {
    if (!plan.files.includes(entry.file)) continue
    const fileEvents = testEvents.filter((event) => event.file === entry.file)
    if (entry.id !== undefined) {
      const matches = fileEvents.filter((event) => {
        const fullId = event.classname ? `${event.classname} > ${event.name ?? ''}` : (event.name ?? '')
        return fullId === entry.id || event.name === entry.id
      })
      const distinct = new Set(
        matches.map((event) => (event.classname ? `${event.classname} > ${event.name ?? ''}` : (event.name ?? ''))),
      )
      if (distinct.size > 1) {
        conditions.push('ambiguous-test-id')
        pending.push({ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' })
      } else if (matches.length === 0) {
        pending.push({ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' })
        if (summaryEvents.some((summary) => summary.counts?.tests === 0)) conditions.push('no-tests-discovered')
      } else {
        const match = matches[0]
        pending.push(observationFromEvent(match, entry.file, entry.id, match?.name ?? entry.id))
      }
    } else {
      for (const event of fileEvents) {
        const fullId = event.classname ? `${event.classname} > ${event.name ?? ''}` : (event.name ?? '')
        pending.push(observationFromEvent(event, entry.file, fullId, event.name ?? fullId))
      }
      if (fileEvents.length === 0 && summaryEvents.every((summary) => summary.counts?.tests === 0)) {
        conditions.push('no-tests-discovered')
      }
    }
  }

  const conditionTests = pending.filter((test) => test.status === 'timeout')
  if (conditionTests.length > 0) conditions.push('timeout')
  if (pending.some((test) => test.status === 'errored')) conditions.push('setup-error')

  if (summaryEvents.length > 0 && collectionEvents.length === 0) {
    let failed = 0
    let cancelled = 0
    let anyTests = false
    for (const summary of summaryEvents) {
      const counts = summary.counts
      if (!counts) continue
      if (typeof counts.tests === 'number' && counts.tests > 0) anyTests = true
      failed += counts.failed ?? 0
      cancelled += counts.cancelled ?? 0
    }
    if (!anyTests) conditions.push('no-tests-discovered')
    if (raw.exitCode !== null) {
      if (failed === 0 && cancelled === 0 && raw.exitCode !== 0) conditions.push('exit-code-mismatch')
      if (failed > 0 && raw.exitCode === 0) conditions.push('exit-code-mismatch')
    }
  }

  const summary = {
    tests: pending.length,
    passed: pending.filter((test) => test.status === 'passed').length,
    failed: pending.filter((test) => test.status === 'failed').length,
    errored: pending.filter((test) => test.status === 'errored').length,
    skipped: pending.filter((test) => test.status === 'skipped').length,
    notRun: pending.filter((test) => test.status === 'not-run').length,
  }

  return {
    adapter,
    status: 'completed',
    exitCode: raw.exitCode,
    signal: raw.signal,
    durationMs: raw.durationMs,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    conditions: dedupe(conditions),
    tests: pending,
    summary,
    stdout: raw.stdout,
    stderr: raw.stderr,
    reportText: raw.reportText,
    logTruncated: raw.outputLimited,
  }
}

export const nodeTestAdapter: RunnerAdapter = {
  id: 'node-test-reporter-v2',
  version: 1,
  runner: { name: 'node:test', ranges: ['>=24.22.3 <25', '>=26.13.1'] },
  builtInProfiles: ['node-test'],
  infrastructureFiles() {
    return []
  },
  buildPlan(selection, profile) {
    return buildNodeTestPlans(selection, profile)
  },
  parse(raw, plan, selection) {
    return parseNodeTestOutput(raw, plan, selection)
  },
}

export function createStatusForTests(status: TestStatus): TestStatus {
  return status
}
