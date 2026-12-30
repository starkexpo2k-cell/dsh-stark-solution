import type {
  ConditionCode,
  InvocationPlan,
  RawRun,
  RunResult,
  RunnerAdapter,
  TestObservation,
  TestSelection,
} from '../core/types.js'

export interface JUnitTestCase {
  name: string
  classname: string
  file?: string
  timeMs?: number
  status: 'passed' | 'failed' | 'errored' | 'skipped'
  failureKind?: 'assertion' | 'exception'
  type?: string
  message: string
}

export interface JUnitSuite {
  name: string
  tests: number
  failures: number
  errors: number
  skipped: number
  timeMs?: number
}

export interface JUnitDocument {
  suites: JUnitSuite[]
  cases: JUnitTestCase[]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return ENTITIES[entity] ?? match
  })
}

function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    attrs[match[1] ?? ''] = decodeXmlEntities(match[3] ?? match[4] ?? '')
  }
  return attrs
}

function numberAttr(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const TIMEOUT_PATTERN = /timeout|timed out|exceeded.*time/i
const ASSERTION_PATTERN = /assert|expect|comparison|equality/i

export function parseJUnitXml(xml: string): JUnitDocument | null {
  if (xml.trim() === '' || !/<testsuites?\b/.test(xml)) return null
  const suites: JUnitSuite[] = []
  const cases: JUnitTestCase[] = []
  const stack: string[] = []
  const tagPattern = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g
  let current: JUnitTestCase | null = null
  let currentFailure: { kind: 'failure' | 'error' | 'skipped'; attrs: Record<string, string> } | null = null
  let malformed = false
  let match: RegExpExecArray | null
  let lastIndex = 0
  while ((match = tagPattern.exec(xml)) !== null) {
    if (
      match.index !== lastIndex &&
      xml.slice(lastIndex, match.index).trim() !== '' &&
      !xml.slice(lastIndex, match.index).trim().startsWith('<')
    ) {
      // Text outside tags is ignored (for example whitespace), non-whitespace text is tolerated inside failure bodies.
    }
    lastIndex = tagPattern.lastIndex
    const full = match[0]
    if (!full.startsWith('<') || full.startsWith('<?') || full.startsWith('<!--') || full.startsWith('<![CDATA['))
      continue
    const closing = match[1] === '/'
    const rawName = match[2] ?? ''
    const name = rawName.includes(':') ? (rawName.split(':').pop() ?? rawName) : rawName
    const attrs = parseAttributes(match[3] ?? '')
    const selfClosing = match[4] === '/'
    if (closing) {
      const open = stack.pop()
      if (open !== name) {
        malformed = true
        break
      }
      if (name === 'testcase' && current) {
        if (currentFailure) {
          const text = [currentFailure.attrs.message, currentFailure.attrs.type].filter(Boolean).join(' ')
          if (currentFailure.kind === 'skipped') {
            current.status = 'skipped'
          } else if (currentFailure.kind === 'error') {
            current.status = 'errored'
          } else {
            current.status = 'failed'
            current.failureKind = TIMEOUT_PATTERN.test(text)
              ? 'exception'
              : ASSERTION_PATTERN.test(text) || currentFailure.attrs.type === undefined
                ? 'assertion'
                : 'exception'
          }
          current.type = currentFailure.attrs.type
          current.message = (currentFailure.attrs.message ?? '').slice(0, 2000)
        }
        cases.push(current)
        current = null
        currentFailure = null
      }
      continue
    }
    if (name === 'testsuite' || name === 'testsuites') {
      if (!selfClosing) stack.push(name)
      if (name === 'testsuite') {
        suites.push({
          name: attrs.name ?? '',
          tests: numberAttr(attrs.tests) ?? 0,
          failures: numberAttr(attrs.failures) ?? 0,
          errors: numberAttr(attrs.errors) ?? 0,
          skipped: numberAttr(attrs.skipped) ?? numberAttr(attrs.disabled) ?? 0,
          timeMs: numberAttr(attrs.time) !== undefined ? (numberAttr(attrs.time) ?? 0) * 1000 : undefined,
        })
      }
      continue
    }
    if (name === 'testcase') {
      const testCase: JUnitTestCase = {
        name: attrs.name ?? '',
        classname: attrs.classname ?? attrs.class ?? '',
        status: 'passed',
        message: '',
      }
      if (attrs.file !== undefined) testCase.file = attrs.file
      if (attrs.time !== undefined && numberAttr(attrs.time) !== undefined)
        testCase.timeMs = (numberAttr(attrs.time) ?? 0) * 1000
      if (attrs.status === 'notrun' || attrs.status === 'not-run' || attrs.status === 'disabled')
        testCase.status = 'skipped'
      if (selfClosing) {
        cases.push(testCase)
      } else {
        stack.push(name)
        current = testCase
        currentFailure = null
      }
      continue
    }
    if (name === 'failure' || name === 'error' || name === 'skipped') {
      if (current) currentFailure = { kind: name, attrs }
      if (!selfClosing) stack.push(name)
      continue
    }
    if (
      name === 'system-out' ||
      name === 'system-err' ||
      name === 'properties' ||
      name === 'property' ||
      name === 'testsuites'
    ) {
      if (!selfClosing) stack.push(name)
      continue
    }
    if (stack.length > 0 && !selfClosing && name !== 'testsuites' && name !== 'testsuite') stack.push(name)
  }
  if (malformed || stack.length > 0) {
    // Unclosed tags in truncated reports are malformed; allow self-closed roots only.
    if (malformed || !suites.length) return null
  }
  return { suites, cases }
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '')
}

function fileForCase(testCase: JUnitTestCase): string {
  if (testCase.file) return normalizePath(testCase.file)
  if (testCase.classname) {
    const normalized = normalizePath(testCase.classname)
    if (
      /\.(test|spec)\.[cm]?[jt]sx?$/.test(normalized) ||
      /_test\.go$/.test(normalized) ||
      /^tests?\//.test(normalized) ||
      normalized.endsWith('.py')
    ) {
      return normalized
    }
    return normalized
  }
  return ''
}

function matchesSelection(file: string, id: string | undefined, testCase: JUnitTestCase): boolean {
  const caseFile = fileForCase(testCase)
  const classFile = normalizePath(testCase.classname)
  if (file !== caseFile && file !== classFile) return false
  if (id === undefined) return true
  return (
    testCase.name === id ||
    `${testCase.classname} > ${testCase.name}` === id ||
    `${testCase.classname}.${testCase.name}` === id
  )
}

export function parseJUnitOutput(raw: RawRun, _plan: InvocationPlan, selection: readonly TestSelection[]): RunResult {
  const adapter = { id: 'junit-xml-v1', version: 1 }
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

  const parsed = parseJUnitXml(raw.reportText)
  if (!parsed) {
    conditions.push('unclassified')
    if (raw.reportText.trim() === '' || raw.exitCode !== 0) conditions.push('runner-crash')
    return {
      ...base,
      status: 'completed',
      conditions,
      tests: [],
      summary: { tests: 0, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    }
  }

  const tests: TestObservation[] = []
  for (const entry of selection) {
    const matched = parsed.cases.filter((testCase) => matchesSelection(entry.file, entry.id, testCase))
    if (matched.length === 0) {
      tests.push({ file: entry.file, id: entry.id ?? entry.file, rawId: entry.id ?? entry.file, status: 'not-run' })
      continue
    }
    const seen = new Set<string>()
    for (const testCase of matched) {
      const fullId = testCase.classname ? `${testCase.classname} > ${testCase.name}` : testCase.name
      const id = entry.id ?? fullId
      const key = `${fileForCase(testCase)}\u0000${id}\u0000${fullId}`
      if (seen.has(key)) continue
      seen.add(key)
      const observation: TestObservation = {
        file: entry.file,
        id,
        rawId: testCase.name,
        status: testCase.status,
      }
      if (testCase.failureKind !== undefined) observation.failureKind = testCase.failureKind
      if (testCase.timeMs !== undefined) observation.durationMs = testCase.timeMs
      if (testCase.message !== '') observation.excerpt = testCase.message.slice(0, 500)
      tests.push(observation)
    }
  }

  if (tests.some((test) => test.status === 'errored')) conditions.push('setup-error')
  if (tests.some((test) => test.status === 'not-run')) conditions.push('no-tests-discovered')

  const suiteErrors = parsed.suites.reduce((sum, suite) => sum + suite.errors, 0)
  const failedCount = parsed.cases.filter((entry) => entry.status === 'failed').length
  const errorCount = parsed.cases.filter((entry) => entry.status === 'errored').length
  if (raw.exitCode !== null && parsed.cases.length > 0) {
    if (failedCount + errorCount === 0 && raw.exitCode !== 0) conditions.push('exit-code-mismatch')
    if (failedCount > 0 && raw.exitCode === 0) conditions.push('exit-code-mismatch')
  }
  if (suiteErrors > 0 && parsed.cases.length === errorCount) conditions.push('setup-error')
  if (/flakyFailure|rerunFailure|# RETRY/i.test(`${raw.stdout}\n${raw.stderr}`)) conditions.push('in-run-retry')
  if (
    /ERR_MODULE_NOT_FOUND|ModuleNotFoundError|Cannot find package|Cannot find module/i.test(
      `${raw.stdout}\n${raw.stderr}\n${raw.reportText}`,
    )
  )
    conditions.push('dependency-missing')

  const summary = {
    tests: tests.length,
    passed: tests.filter((test) => test.status === 'passed').length,
    failed: tests.filter((test) => test.status === 'failed').length,
    errored: tests.filter((test) => test.status === 'errored').length,
    skipped: tests.filter((test) => test.status === 'skipped').length,
    notRun: tests.filter((test) => test.status === 'not-run').length,
  }
  if (summary.notRun === summary.tests) conditions.push('no-tests-discovered')
  return {
    ...base,
    status: 'completed',
    conditions: [...new Set(conditions)],
    tests,
    summary,
  }
}

function defaultProfileCommand(
  profile: string,
  files: readonly string[],
): { executable: string; argv: string[]; env: Record<string, string> } {
  if (profile === 'pytest') {
    return { executable: 'pytest', argv: ['-q', '--junitxml={REPORT_FILE}', ...files], env: {} }
  }
  if (profile === 'vitest') {
    return { executable: 'vitest', argv: ['run', '--reporter=junit', '--outputFile={REPORT_FILE}', ...files], env: {} }
  }
  if (profile === 'jest') {
    return {
      executable: 'jest',
      argv: ['--ci', '--reporters=default', '--reporters=jest-junit', ...files],
      env: { JEST_JUNIT_OUTPUT_FILE: '{REPORT_FILE}' },
    }
  }
  if (profile === 'go-test') {
    return { executable: 'gotestsum', argv: ['--junitfile', '{REPORT_FILE}', '--', ...files], env: {} }
  }
  return { executable: profile, argv: ['--junitxml={REPORT_FILE}', ...files], env: {} }
}

export function buildJUnitPlans(
  selection: readonly TestSelection[],
  profile: import('../core/types.js').CommandProfile,
): InvocationPlan[] {
  const files = [...new Set(selection.map((entry) => entry.file))]
  const defaults = defaultProfileCommand(profile.id, files)
  const executable = profile.executable ?? defaults.executable
  const rawArgv = profile.argv ?? defaults.argv
  const argv = rawArgv.map((part) => part.replaceAll('{FILES}', files.join(' ')))
  const setEnv = { ...defaults.env, ...(profile.envPolicy?.set ?? {}) }
  const allowedEnvKeys = profile.envPolicy?.allowed ?? ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL']
  return [
    {
      id: `${profile.id}-junit`,
      adapterId: 'junit-xml-v1',
      files,
      executable,
      argv,
      env: Object.fromEntries(Object.entries(setEnv).filter(([, value]) => value === '{REPORT_FILE}')),
      allowedEnvKeys,
      setEnv,
      needsReportFile: true,
    },
  ]
}

export const junitAdapter: RunnerAdapter = {
  id: 'junit-xml-v1',
  version: 1,
  runner: { name: 'junit-xml', ranges: ['pytest >=7', 'vitest >=1', 'jest >=29', 'gotestsum >=1'] },
  builtInProfiles: [],
  infrastructureFiles() {
    return [
      'pytest.ini',
      'pyproject.toml',
      'conftest.py',
      'vitest.config.ts',
      'vitest.config.js',
      'jest.config.js',
      'jest.config.ts',
      'go.mod',
    ]
  },
  buildPlan(selection, profile) {
    return buildJUnitPlans(selection, profile)
  },
  parse(raw, plan, selection) {
    return parseJUnitOutput(raw, plan, selection)
  },
}
