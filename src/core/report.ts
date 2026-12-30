import { REPORT_SCHEMA_VERSION, SCHEMA_URL, TOOL_NAME, TOOL_VERSION } from './contract.js'
import { redactExcerpt, redactText } from './redact.js'
import { REASONS, type ReasonCode } from './reasons.js'
import type {
  ChangeSummary,
  FailureKind,
  OverlayFile,
  RunResult,
  RunSummary,
  TestStatus,
  Transition,
  Verdict,
} from './types.js'

export interface ReportReason {
  code: string
  message: string
}

export interface SideReport {
  status: TestStatus
  failureKind?: FailureKind
  durationMs?: number
  excerpt?: string
}

export interface ReportTest {
  file: string
  id: string
  rawId: string
  suite?: string
  base: SideReport
  candidate: SideReport
  transition: Transition
}

export interface RunReport {
  adapter: { id: string; version: number }
  status: string
  exitCode: number | null
  signal: string | null
  durationMs: number
  conditions: string[]
  summary: RunSummary
  log: { truncated: boolean; path: string | null }
}

export interface CommandProfileReport {
  id: string
  executable: string
  argv: string[]
  cwd: string
  envPolicy: { allowed: string[]; set: Record<string, string> }
}

export interface EnvironmentReport {
  runtime: { name: string; version: string }
  runner: { name: string; version: string }
  os: string
  arch: string
  git: string
  lockfiles: Record<string, string | null>
  tz: string
  envPolicy: { allowed: string[]; set: Record<string, string> }
}

export interface ProofReport {
  $schema: string
  schemaVersion: number
  tool: { name: string; version: string; adapter: { id: string; version: number } }
  createdAt: string
  verdict: Verdict
  reasons: ReportReason[]
  warnings: string[]
  repository: { root: string | null; remote: string | null }
  revisions: {
    base: { commit: string | null; tree: string | null }
    candidate: { commit: string | null; tree: string | null }
  }
  change: ChangeSummary
  selection: { tests: Array<{ file: string; id?: string }>; provenance: 'explicit' | 'widened' }
  testOverlay: { mode: 'candidate-to-base'; files: OverlayFile[] }
  commandProfile: CommandProfileReport | null
  dependencyPolicy: string
  runs: { base: RunReport | null; candidate: RunReport | null }
  tests: ReportTest[]
  determinism: {
    repeats: number
    controlRun: boolean
    attempts: Array<{ file: string; id: string; side: 'base' | 'candidate'; statuses: string[] }>
  }
  environment: EnvironmentReport
  mutation: null | Record<string, unknown>
  cleanup: { worktreesRemoved: boolean; errors: string[] }
}

export function createEmptyReport(now: Date, verdict: Verdict = 'error'): ProofReport {
  return {
    $schema: SCHEMA_URL,
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, adapter: { id: 'none', version: 0 } },
    createdAt: now.toISOString(),
    verdict,
    reasons: [],
    warnings: [],
    repository: { root: null, remote: null },
    revisions: {
      base: { commit: null, tree: null },
      candidate: { commit: null, tree: null },
    },
    change: { production: [], tests: [], testInfrastructure: [], documentation: [] },
    selection: { tests: [], provenance: 'explicit' },
    testOverlay: { mode: 'candidate-to-base', files: [] },
    commandProfile: null,
    dependencyPolicy: 'none',
    runs: { base: null, candidate: null },
    tests: [],
    determinism: { repeats: 1, controlRun: false, attempts: [] },
    environment: {
      runtime: { name: 'node', version: process.version.replace(/^v/, '') },
      runner: { name: 'unknown', version: 'unknown' },
      os: process.platform,
      arch: process.arch,
      git: 'unknown',
      lockfiles: {},
      tz: 'UTC',
      envPolicy: { allowed: [], set: {} },
    },
    mutation: null,
    cleanup: { worktreesRemoved: false, errors: [] },
  }
}

export function summarizeRun(run: RunResult): RunReport {
  const summary: RunSummary = {
    tests: run.tests.length,
    passed: run.tests.filter((test) => test.status === 'passed').length,
    failed: run.tests.filter((test) => test.status === 'failed').length,
    errored: run.tests.filter((test) => test.status === 'errored').length,
    skipped: run.tests.filter((test) => test.status === 'skipped').length,
    notRun: run.tests.filter((test) => test.status === 'not-run').length,
  }
  return {
    adapter: { ...run.adapter },
    status: run.status,
    exitCode: run.exitCode,
    signal: run.signal,
    durationMs: run.durationMs,
    conditions: [...run.conditions],
    summary,
    log: { truncated: run.logTruncated, path: null },
  }
}

export function redactReasons(reasons: ReadonlyArray<{ code: string; message: string }>): ReportReason[] {
  return reasons.map((reason) => ({ code: reason.code, message: redactText(reason.message) }))
}

export function sideReport(observation: {
  status: TestStatus
  failureKind?: FailureKind
  durationMs?: number
  excerpt?: string
}): SideReport {
  const report: SideReport = { status: observation.status }
  if (observation.failureKind !== undefined) report.failureKind = observation.failureKind
  if (observation.durationMs !== undefined) report.durationMs = observation.durationMs
  const excerpt = redactExcerpt(observation.excerpt)
  if (excerpt !== undefined) report.excerpt = excerpt
  return report
}

export function renderReportJson(report: ProofReport): string {
  return `${JSON.stringify(report, null, 2)}\n`
}

function escapeCell(value: unknown): string {
  return String(value ?? '')
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replace(/[\r\n]/g, ' ')
}

function table(headers: string[], rows: unknown[][]): string {
  const head = `| ${headers.map(escapeCell).join(' | ')} |`
  const divider = `| ${headers.map(() => '---').join(' | ')} |`
  const body = rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`)
  return [head, divider, ...body].join('\n')
}

function hintFor(code: string): string {
  const info = (REASONS as Record<string, { hint?: string }>)[code]
  return info?.hint ?? ''
}

export function renderReportMarkdown(report: ProofReport): string {
  const lines: string[] = []
  lines.push('# StarkProof result')
  lines.push('')
  lines.push(`**Verdict:** ${report.verdict}`)
  lines.push('')
  lines.push(`Created at: ${report.createdAt}`)
  lines.push('')

  lines.push('## Reasons')
  lines.push('')
  if (report.reasons.length === 0) {
    lines.push('No reasons were recorded.')
  } else {
    lines.push(
      table(
        ['Code', 'Message', 'How to fix'],
        report.reasons.map((reason) => [reason.code, reason.message, hintFor(reason.code)]),
      ),
    )
  }
  lines.push('')

  if (report.warnings.length > 0) {
    lines.push('## Warnings')
    lines.push('')
    for (const warning of report.warnings) lines.push(`- ${warning}`)
    lines.push('')
  }

  lines.push('## Revisions')
  lines.push('')
  lines.push(
    table(
      ['Side', 'Commit', 'Tree'],
      [
        ['Base', report.revisions.base.commit ?? 'unknown', report.revisions.base.tree ?? 'unknown'],
        ['Candidate', report.revisions.candidate.commit ?? 'unknown', report.revisions.candidate.tree ?? 'unknown'],
      ],
    ),
  )
  lines.push('')

  lines.push('## Tests')
  lines.push('')
  if (report.tests.length === 0) {
    lines.push('No test transitions were recorded.')
  } else {
    lines.push(
      table(
        ['File', 'Test', 'Base', 'Candidate', 'Transition'],
        report.tests.map((test) => [
          test.file,
          test.id,
          test.base.failureKind ? `${test.base.status} (${test.base.failureKind})` : test.base.status,
          test.candidate.status,
          test.transition,
        ]),
      ),
    )
  }
  lines.push('')

  lines.push('## Test overlay')
  lines.push('')
  if (report.testOverlay.files.length === 0) {
    lines.push('No test files were overlaid.')
  } else {
    lines.push(
      table(
        ['Path', 'Base hash', 'Candidate hash', 'Overlaid'],
        report.testOverlay.files.map((file) => [
          file.path,
          file.baseHash ?? '(missing)',
          file.candidateHash,
          file.overlayApplied ? 'yes' : 'no',
        ]),
      ),
    )
  }
  lines.push('')

  lines.push('## Environment')
  lines.push('')
  lines.push(
    table(
      ['Field', 'Value'],
      [
        ['Runtime', `${report.environment.runtime.name} ${report.environment.runtime.version}`],
        ['Runner', `${report.environment.runner.name} ${report.environment.runner.version}`],
        ['OS', `${report.environment.os} ${report.environment.arch}`],
        ['Git', report.environment.git],
        ['TZ', report.environment.tz],
        ['Dependency policy', report.dependencyPolicy],
      ],
    ),
  )
  lines.push('')

  if (report.commandProfile) {
    lines.push('## Command profile')
    lines.push('')
    lines.push(`Profile: ${report.commandProfile.id}`)
    lines.push('')
    lines.push('```text')
    lines.push([report.commandProfile.executable, ...report.commandProfile.argv].join(' '))
    lines.push('```')
    lines.push('')
  }

  if (report.runs.base || report.runs.candidate) {
    lines.push('## Runs')
    lines.push('')
    const rows: unknown[][] = []
    for (const side of ['base', 'candidate'] as const) {
      const run = report.runs[side]
      if (!run) continue
      rows.push([
        side,
        run.status,
        run.exitCode === null ? 'null' : run.exitCode,
        run.durationMs,
        run.conditions.length > 0 ? run.conditions.join(', ') : 'none',
      ])
    }
    lines.push(table(['Side', 'Status', 'Exit code', 'Duration (ms)', 'Conditions'], rows))
    lines.push('')
  }

  lines.push('## Cleanup')
  lines.push('')
  lines.push(`Worktrees removed: ${report.cleanup.worktreesRemoved ? 'yes' : 'no'}`)
  if (report.cleanup.errors.length > 0) {
    lines.push('')
    lines.push('Cleanup errors:')
    for (const error of report.cleanup.errors) lines.push(`- ${error}`)
  }
  lines.push('')
  lines.push(
    'This report covers only the selected tests on the two listed commits. It does not prove the whole patch is correct.',
  )
  lines.push('')
  return lines.join('\n')
}

export function renderCtrf(report: ProofReport): Record<string, unknown> {
  const tests = report.tests.map((test) => {
    const status =
      test.candidate.status === 'passed'
        ? 'passed'
        : test.candidate.status === 'skipped'
          ? 'skipped'
          : test.candidate.status === 'not-run'
            ? 'other'
            : 'failed'
    const entry: Record<string, unknown> = {
      name: test.id,
      status,
      duration: test.candidate.durationMs ?? 0,
    }
    if (test.candidate.excerpt) entry.message = test.candidate.excerpt
    return entry
  })
  return {
    results: {
      tool: { name: TOOL_NAME, version: TOOL_VERSION },
      summary: {
        tests: tests.length,
        passed: tests.filter((test) => test.status === 'passed').length,
        failed: tests.filter((test) => test.status === 'failed').length,
        skipped: tests.filter((test) => test.status === 'skipped').length,
        pending: 0,
        other: tests.filter((test) => test.status === 'other').length,
        start: Date.parse(report.createdAt),
        stop: Date.parse(report.createdAt),
      },
      tests,
    },
  }
}

export function renderJunit(report: ProofReport): string {
  const failures = report.tests.filter(
    (test) => test.candidate.status !== 'passed' && test.candidate.status !== 'skipped',
  )
  const skipped = report.tests.filter((test) => test.candidate.status === 'skipped')
  const cases = report.tests.map((test) => {
    const name = escapeXml(`${test.file}#${test.id}`)
    const time = ((test.candidate.durationMs ?? 0) / 1000).toFixed(6)
    if (test.candidate.status === 'skipped') return `  <testcase name="${name}" time="${time}"><skipped/></testcase>`
    if (test.candidate.status !== 'passed') {
      const message = escapeXml(test.candidate.excerpt ?? `candidate status: ${test.candidate.status}`)
      return `  <testcase name="${name}" time="${time}"><failure message="${message}"/></testcase>`
    }
    return `  <testcase name="${name}" time="${time}"/>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${report.tests.length}" failures="${failures.length}" skipped="${skipped.length}">`,
    `  <testsuite name="starkproof" tests="${report.tests.length}" failures="${failures.length}" skipped="${skipped.length}">`,
    ...cases,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n')
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function describeReason(code: ReasonCode): string {
  return REASONS[code].summary
}

export function renderSarif(report: ProofReport): string {
  const ruleIds = [...new Set(report.reasons.map((reason) => reason.code))]
  for (const test of report.tests) ruleIds.push(`test-${test.transition}`)
  const rules = [...new Set(ruleIds)].map((id) => ({ id, name: id, shortDescription: { text: id } }))
  const level = report.verdict === 'verified' ? 'note' : report.verdict === 'not_verified' ? 'warning' : 'error'
  const results: Array<Record<string, unknown>> = report.tests.map((test) => ({
    ruleId: `test-${test.transition}`,
    level,
    message: {
      text: `${test.file}#${test.id}: base ${test.base.status}${test.base.failureKind ? ` (${test.base.failureKind})` : ''} -> candidate ${test.candidate.status} (${test.transition})`,
    },
    locations: [{ physicalLocation: { artifactLocation: { uri: test.file } } }],
    properties: { transition: test.transition, base: test.base.status, candidate: test.candidate.status },
  }))
  if (results.length === 0) {
    for (const reason of report.reasons) {
      results.push({
        ruleId: reason.code,
        level,
        message: { text: redactText(reason.message) },
        properties: { verdict: report.verdict },
      })
    }
  }
  return `${JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'StarkProof',
              version: report.tool.version,
              informationUri: 'https://github.com/starkexpo2k-cell/dsh-stark-solution',
              rules,
            },
          },
          results,
          properties: {
            verdict: report.verdict,
            baseCommit: report.revisions.base.commit,
            candidateCommit: report.revisions.candidate.commit,
          },
        },
      ],
    },
    null,
    2,
  )}\n`
}
