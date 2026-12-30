import type {
  ConditionCode,
  FailureKind,
  InvocationPlan,
  RawRun,
  RunResult,
  RunnerAdapter,
  TestObservation,
  TestSelection,
} from '../core/types.js'

const DEPENDENCY_PATTERN =
  /ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module|ModuleNotFoundError|ERR_PACKAGE_PATH_NOT_EXPORTED/i
const RETRY_PATTERN = /flakyFailure|rerunFailure|# RETRY|Retry #\d|"retryRealtime":true/i
const ASSERTION_PATTERN = /AssertionError|expect\(|assert|toBe|toEqual|toStrictEqual|toThrow|assert\./i

interface JsonAssertion {
  ancestorTitles?: string[]
  fullName?: string
  title?: string
  status?: string
  duration?: number | null
  failureMessages?: string[]
}

interface JsonTestResult {
  name?: string
  status?: string
  message?: string
  testExecError?: unknown
  assertionResults?: JsonAssertion[]
}

interface JsonReport {
  testResults?: JsonTestResult[]
  success?: boolean
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '')
}

function fileMatches(suiteName: string, file: string): boolean {
  const normalized = normalizePath(suiteName)
  return normalized === file || normalized.endsWith(`/${file}`)
}

function fullIdOf(assertion: JsonAssertion): string {
  if (assertion.fullName && assertion.fullName.trim() !== '') return assertion.fullName.trim()
  const ancestors = Array.isArray(assertion.ancestorTitles) ? assertion.ancestorTitles : []
  const title = assertion.title ?? ''
  return [...ancestors, title].filter((part) => part !== '').join(' > ') || title
}

function statusOf(assertion: JsonAssertion): {
  status: TestObservation['status']
  failureKind?: FailureKind
  excerpt?: string
} {
  const raw = (assertion.status ?? '').toLowerCase()
  const messages = Array.isArray(assertion.failureMessages) ? assertion.failureMessages.join('\n') : ''
  if (raw === 'passed') return { status: 'passed' }
  if (raw === 'pending' || raw === 'skipped' || raw === 'todo' || raw === 'disabled' || raw === 'focused') {
    return { status: raw === 'focused' ? 'passed' : 'skipped' }
  }
  if (raw === 'failed' || raw === 'error') {
    if (/beforeEach|beforeAll|afterEach|afterAll|hook failed|hook error/i.test(messages)) {
      return messages === '' ? { status: 'errored' } : { status: 'errored', excerpt: messages }
    }
    const kind: FailureKind = ASSERTION_PATTERN.test(messages) ? 'assertion' : 'exception'
    return messages === ''
      ? { status: 'failed', failureKind: kind }
      : { status: 'failed', failureKind: kind, excerpt: messages }
  }
  return { status: 'failed', failureKind: 'exception' }
}

export function parseJsJsonOutput(
  raw: RawRun,
  _plan: InvocationPlan,
  selection: readonly TestSelection[],
  adapterId: string,
): RunResult {
  const adapter = { id: adapterId, version: 1 }
  const conditions: ConditionCode[] = []
  const base = {
    adapter,
    exitCode: raw.exitCode,
    signal: raw.signal,
    durationMs: raw.durationMs,
    timedOut: raw.timedOut,
    cancelled: raw.cancelled,
    outputLimited: raw.outputLimited,
    stdout: raw.stdout,
    stderr: raw.stderr,
    reportText: raw.reportText,
    logTruncated: raw.outputLimited,
  }
  if (raw.timedOut || raw.cancelled || raw.outputLimited) {
    if (raw.timedOut) conditions.push('timeout')
    if (raw.cancelled) conditions.push('cancelled')
    if (raw.outputLimited) conditions.push('output-limit')
    return {
      ...base,
      status: raw.timedOut ? 'timeout' : raw.cancelled ? 'cancelled' : 'output-limit',
      conditions,
      tests: [],
      summary: { tests: 0, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    }
  }

  let report: JsonReport | null = null
  try {
    const parsed: unknown = JSON.parse(raw.reportText)
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as JsonReport).testResults)) {
      report = parsed as JsonReport
    }
  } catch {
    report = null
  }
  if (!report) {
    conditions.push('unclassified')
    if (raw.reportText.trim() === '' || raw.exitCode !== 0) conditions.push('runner-crash')
    return {
      ...base,
      status: 'completed',
      conditions,
      tests: selection.map((entry) => ({
        file: entry.file,
        id: entry.id ?? entry.file,
        rawId: entry.id ?? entry.file,
        status: 'not-run' as const,
      })),
      summary: { tests: selection.length, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: selection.length },
    }
  }

  const suites = report.testResults ?? []
  const suiteFailedToLoad = (suite: JsonTestResult): boolean =>
    (suite.assertionResults?.length ?? 0) === 0 &&
    (suite.testExecError !== undefined || suite.status === 'failed' || (suite.message ?? '').trim() !== '')
  const loadFailures = suites.filter(suiteFailedToLoad)
  if (loadFailures.length > 0) {
    conditions.push('collection-error')
    const text = loadFailures
      .map(
        (suite) =>
          `${suite.name ?? ''}\n${suite.message ?? ''}\n${suite.testExecError ? JSON.stringify(suite.testExecError) : ''}`,
      )
      .join('\n')
    if (DEPENDENCY_PATTERN.test(text)) conditions.push('dependency-missing')
  }
  if (RETRY_PATTERN.test(`${raw.stdout}\n${raw.stderr}\n${raw.reportText}`)) conditions.push('in-run-retry')

  const tests: TestObservation[] = []
  const seen = new Set<string>()
  for (const entry of selection) {
    const matchingSuites = suites.filter((suite) => fileMatches(suite.name ?? '', entry.file))
    if (matchingSuites.length === 0) {
      tests.push({ file: entry.file, id: entry.id ?? entry.file, rawId: entry.id ?? entry.file, status: 'not-run' })
      continue
    }
    for (const suite of matchingSuites) {
      const assertions = suite.assertionResults ?? []
      for (const assertion of assertions) {
        const fullId = fullIdOf(assertion)
        if (entry.id !== undefined) {
          const leaf = fullId.split(' > ').pop() ?? fullId
          if (fullId !== entry.id && leaf !== entry.id && assertion.title !== entry.id) continue
        } else if (seen.has(`${entry.file}\u0000${fullId}`)) {
          continue
        }
        const id = entry.id ?? fullId
        const key = `${entry.file}\u0000${id}`
        if (seen.has(key)) continue
        seen.add(key)
        const mapped = statusOf(assertion)
        const observation: TestObservation = {
          file: entry.file,
          id,
          rawId: assertion.title ?? fullId,
          status: mapped.status,
        }
        if (assertion.ancestorTitles && assertion.ancestorTitles.length > 0)
          observation.suite = assertion.ancestorTitles.join(' > ')
        if (typeof assertion.duration === 'number') observation.durationMs = assertion.duration
        if (mapped.failureKind !== undefined) observation.failureKind = mapped.failureKind
        if (mapped.excerpt !== undefined) observation.excerpt = mapped.excerpt
        tests.push(observation)
      }
      if (entry.id !== undefined && !tests.some((test) => test.file === entry.file && test.id === entry.id)) {
        tests.push({ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' })
      }
    }
  }

  const failedCount = tests.filter((test) => test.status === 'failed').length
  const erroredCount = tests.filter((test) => test.status === 'errored').length
  if (raw.exitCode !== null && tests.length > 0 && !conditions.includes('collection-error')) {
    if (failedCount + erroredCount === 0 && raw.exitCode !== 0) conditions.push('exit-code-mismatch')
    if (failedCount + erroredCount > 0 && raw.exitCode === 0) conditions.push('exit-code-mismatch')
  }
  if (tests.some((test) => test.status === 'errored')) conditions.push('setup-error')
  if (tests.length > 0 && tests.every((test) => test.status === 'not-run')) conditions.push('no-tests-discovered')
  return {
    ...base,
    status: 'completed',
    conditions: [...new Set(conditions)],
    tests,
    summary: {
      tests: tests.length,
      passed: tests.filter((test) => test.status === 'passed').length,
      failed: failedCount,
      errored: erroredCount,
      skipped: tests.filter((test) => test.status === 'skipped').length,
      notRun: tests.filter((test) => test.status === 'not-run').length,
    },
  }
}

export function jsJsonAdapter(options: {
  id: string
  runnerName: string
  ranges: string[]
  builtInProfiles: string[]
  infrastructureFiles: string[]
  executable: string
  argv: (files: readonly string[]) => string[]
}): RunnerAdapter {
  return {
    id: options.id,
    version: 1,
    runner: { name: options.runnerName, ranges: options.ranges },
    builtInProfiles: options.builtInProfiles,
    infrastructureFiles() {
      return options.infrastructureFiles
    },
    buildPlan(selection, profile) {
      const files = [...new Set(selection.map((entry) => entry.file))].sort()
      const argv = profile.argv ?? options.argv(files)
      return [
        {
          id: `${profile.id}-json`,
          adapterId: options.id,
          files,
          executable: profile.executable ?? options.executable,
          argv,
          env: {},
          allowedEnvKeys: [
            ...new Set([
              'PATH',
              'SystemRoot',
              'WINDIR',
              'TEMP',
              'TMP',
              'LANG',
              'LC_ALL',
              ...(profile.envPolicy?.allowed ?? []),
            ]),
          ],
          setEnv: { TZ: 'UTC', ...(profile.envPolicy?.set ?? {}) },
          needsReportFile: true,
        },
      ]
    },
    parse(raw, plan, selection) {
      return parseJsJsonOutput(raw, plan, selection, options.id)
    },
  }
}
