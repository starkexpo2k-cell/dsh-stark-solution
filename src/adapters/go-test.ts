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

const ASSERTION_PATTERN = /assert|expected|want|not equal|Error Trace|FAIL:/i
const DEPENDENCY_PATTERN =
  /no required module provides package|cannot find package|missing go\.sum entry|go: module .* not found/i

interface GoEvent {
  Action?: string
  Package?: string
  Test?: string
  Output?: string
}

function normalizePath(value: string): string {
  return value
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '')
}

function packageMatches(pkg: string, file: string): boolean {
  const normalizedPkg = normalizePath(pkg)
  const normalizedFile = normalizePath(file)
  return (
    normalizedPkg === normalizedFile ||
    normalizedPkg.endsWith(`/${normalizedFile}`) ||
    (normalizedFile === '.' && normalizedPkg !== '')
  )
}

export function parseGoTestOutput(raw: RawRun, _plan: InvocationPlan, selection: readonly TestSelection[]): RunResult {
  const adapter = { id: 'go-test-json-v1', version: 1 }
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

  const events: GoEvent[] = []
  let malformed = 0
  for (const line of raw.stdout.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed) as GoEvent
      if (parsed && typeof parsed === 'object') events.push(parsed)
      else malformed += 1
    } catch {
      malformed += 1
    }
  }
  if (malformed > 0) conditions.push('unclassified')
  if (events.length === 0) {
    conditions.push('runner-crash')
    if (raw.exitCode !== 0) conditions.push('unclassified')
    return {
      ...base,
      status: 'completed',
      conditions: [...new Set(conditions)],
      tests: selection.map((entry) => ({
        file: entry.file,
        id: entry.id ?? entry.file,
        rawId: entry.id ?? entry.file,
        status: 'not-run' as const,
      })),
      summary: { tests: selection.length, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: selection.length },
    }
  }

  const buildFailed = events.some((event) => event.Action === 'build-fail')
  const outputText = events
    .filter((event) => event.Action === 'output' || event.Action === 'build-output')
    .map((event) => event.Output ?? '')
    .join('')
  if (buildFailed || /FailedBuild/i.test(raw.stdout)) conditions.push('collection-error')
  if (DEPENDENCY_PATTERN.test(outputText) || DEPENDENCY_PATTERN.test(raw.stderr)) conditions.push('dependency-missing')
  if (/\[no tests to run\]/i.test(outputText)) conditions.push('no-tests-discovered')
  if (/flakyFailure|rerunFailure|# RETRY|Retry #\d/i.test(`${raw.stdout}\n${raw.stderr}`))
    conditions.push('in-run-retry')

  const byTest = new Map<string, { pkg: string; name: string; action: string; output: string; elapsedMs?: number }>()
  for (const event of events) {
    if (!event.Test || !event.Package) continue
    const key = `${event.Package}\u0000${event.Test}`
    const entry = byTest.get(key) ?? { pkg: event.Package, name: event.Test, action: 'run', output: '' }
    if (event.Action === 'output') entry.output += event.Output ?? ''
    else if (event.Action === 'pass' || event.Action === 'fail' || event.Action === 'skip') entry.action = event.Action
    if (event.Action === 'pass' || event.Action === 'fail' || event.Action === 'skip') {
      const elapsed = Number((event as GoEvent & { Elapsed?: number }).Elapsed)
      if (Number.isFinite(elapsed)) entry.elapsedMs = elapsed * 1000
    }
    byTest.set(key, entry)
  }

  const tests: TestObservation[] = []
  const seen = new Set<string>()
  for (const entry of selection) {
    const candidates = [...byTest.values()].filter((test) => packageMatches(test.pkg, entry.file))
    if (candidates.length === 0) {
      tests.push({ file: entry.file, id: entry.id ?? entry.file, rawId: entry.id ?? entry.file, status: 'not-run' })
      continue
    }
    let matchedForId = false
    for (const test of candidates) {
      if (test.name.includes('/')) continue // subtests: top-level test covers the selection unless selected explicitly
      if (
        entry.id !== undefined &&
        test.name !== entry.id &&
        !(test.name.endsWith('/' + entry.id) && test.name === entry.id)
      )
        continue
      if (entry.id !== undefined) matchedForId = true
      const id = entry.id ?? test.name
      const key = `${entry.file}\u0000${id}`
      if (seen.has(key)) continue
      seen.add(key)
      const observation: TestObservation = { file: entry.file, id, rawId: test.name, status: 'passed' }
      if (test.action === 'fail' && /beforeEach|beforeAll|afterEach|afterAll|hook failed/i.test(test.output)) {
        observation.status = 'errored'
      } else if (test.action === 'fail') {
        observation.status = 'failed'
        const kind: FailureKind = ASSERTION_PATTERN.test(test.output) ? 'assertion' : 'exception'
        observation.failureKind = kind
      } else if (test.action === 'skip') {
        observation.status = 'skipped'
      }
      if (test.elapsedMs !== undefined) observation.durationMs = test.elapsedMs
      if (test.output.trim() !== '') observation.excerpt = test.output
      tests.push(observation)
    }
    if (entry.id !== undefined && !matchedForId) {
      tests.push({ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' })
    }
  }

  if (tests.some((test) => test.status === 'errored')) conditions.push('setup-error')
  const failedCount = tests.filter((test) => test.status === 'failed').length
  if (raw.exitCode !== null && tests.length > 0 && !conditions.includes('collection-error')) {
    if (failedCount === 0 && raw.exitCode !== 0) conditions.push('exit-code-mismatch')
    if (failedCount > 0 && raw.exitCode === 0) conditions.push('exit-code-mismatch')
  }
  if (
    tests.length > 0 &&
    tests.every((test) => test.status === 'not-run') &&
    !conditions.includes('collection-error')
  ) {
    conditions.push('no-tests-discovered')
  }
  return {
    ...base,
    status: 'completed',
    conditions: [...new Set(conditions)],
    tests,
    summary: {
      tests: tests.length,
      passed: tests.filter((test) => test.status === 'passed').length,
      failed: failedCount,
      errored: 0,
      skipped: tests.filter((test) => test.status === 'skipped').length,
      notRun: tests.filter((test) => test.status === 'not-run').length,
    },
  }
}

export const goTestAdapter: RunnerAdapter = {
  id: 'go-test-json-v1',
  version: 1,
  runner: { name: 'go test -json', ranges: ['go >=1.21'] },
  builtInProfiles: ['go-test'],
  infrastructureFiles() {
    return ['go.mod', 'go.sum']
  },
  buildPlan(selection, profile) {
    const files = [...new Set(selection.map((entry) => entry.file))].sort()
    const argv = profile.argv ?? ['test', '-json', ...files]
    return [
      {
        id: `${profile.id}-json`,
        adapterId: 'go-test-json-v1',
        files,
        executable: profile.executable ?? 'go',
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
            'HOME',
            'GOPATH',
            'GOCACHE',
            ...(profile.envPolicy?.allowed ?? []),
          ]),
        ],
        setEnv: { TZ: 'UTC', ...(profile.envPolicy?.set ?? {}) },
        needsReportFile: false,
      },
    ]
  },
  parse(raw, plan, selection) {
    return parseGoTestOutput(raw, plan, selection)
  },
}
