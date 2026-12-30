export type Verdict = 'verified' | 'not_verified' | 'inconclusive' | 'blocked' | 'error'

export const VERDICTS: readonly Verdict[] = Object.freeze([
  'verified',
  'not_verified',
  'inconclusive',
  'blocked',
  'error',
])

export type DependencyPolicy = 'none' | 'link-primary' | 'approved-setup'

export interface TestSelection {
  readonly file: string
  readonly id?: string
}

export interface ResolvedProofInput {
  readonly repoPath: string
  readonly baseCommit: string
  readonly candidateCommit: string
  readonly tests: readonly TestSelection[]
  readonly profile: string
  readonly dependencyPolicy: DependencyPolicy
  readonly setupCommands: readonly (readonly string[])[]
  readonly repeats: number
  readonly timeoutMs: number
  readonly strictAssertions: boolean
  readonly controlRun: boolean
  readonly isolationCheck: boolean
  readonly keepLogs: boolean
  readonly outputPath?: string
  readonly outputDir?: string
}

export type TestStatus =
  | 'passed'
  | 'failed'
  | 'errored'
  | 'timeout'
  | 'skipped'
  | 'aborted'
  | 'not-run'

export type FailureKind = 'assertion' | 'exception'

export type ConditionCode =
  | 'collection-error'
  | 'setup-error'
  | 'runner-crash'
  | 'exit-code-mismatch'
  | 'timeout'
  | 'output-limit'
  | 'cancelled'
  | 'in-run-retry'
  | 'unclassified'
  | 'dependency-missing'
  | 'no-tests-discovered'
  | 'ambiguous-test-id'

export type WarningCode =
  | 'candidate-modifies-existing-test'
  | 'self-authored-test'
  | 'slow-test'
  | 'untested-diff'
  | 'in-run-retry-configured'

export type Transition =
  | 'fail-to-pass'
  | 'pass-to-pass'
  | 'fail-to-fail'
  | 'pass-to-fail'
  | 'skipped'
  | 'not-run'
  | 'other'

export interface TestObservation {
  file: string
  id: string
  rawId: string
  suite?: string
  status: TestStatus
  failureKind?: FailureKind
  durationMs?: number
  excerpt?: string
}

export interface RunSummary {
  tests: number
  passed: number
  failed: number
  errored: number
  skipped: number
  notRun: number
}

export type RunStatus = 'completed' | 'timeout' | 'cancelled' | 'output-limit' | 'launch-failed'

export interface RunResult {
  adapter: { id: string; version: number }
  status: RunStatus
  exitCode: number | null
  signal: string | null
  durationMs: number
  timedOut: boolean
  cancelled: boolean
  outputLimited: boolean
  conditions: ConditionCode[]
  tests: TestObservation[]
  summary: RunSummary
  stdout: string
  stderr: string
  reportText: string
  logTruncated: boolean
}

export interface ChangeSummary {
  production: string[]
  tests: string[]
  testInfrastructure: string[]
  documentation: string[]
}

export interface OverlayFile {
  path: string
  baseHash: string | null
  candidateHash: string
  overlayApplied: boolean
}

export interface CommandProfile {
  id: string
  adapter: string
  executable?: string
  argv?: string[]
  cwd?: string
  envPolicy?: {
    allowed?: string[]
    set?: Record<string, string>
  }
  timeoutMs?: number
}

export interface InvocationPlan {
  id: string
  adapterId: string
  files: string[]
  pattern?: string
  executable: string
  argv: string[]
  env: Record<string, string>
  allowedEnvKeys: string[]
  setEnv: Record<string, string>
  outputFiles?: string[]
  exerciseFiles?: string[]
  needsReportFile?: boolean
}

export interface RawRun {
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  cancelled: boolean
  outputLimited: boolean
  reportText: string
  cwd: string
}

export interface RunnerAdapter {
  readonly id: string
  readonly version: number
  readonly runner: { name: string; ranges: readonly string[] }
  readonly builtInProfiles: readonly string[]
  infrastructureFiles(selection: readonly TestSelection[]): string[]
  buildPlan(
    selection: readonly TestSelection[],
    profile: CommandProfile,
    context: { reporterPath?: string },
  ): InvocationPlan[]
  parse(raw: RawRun, plan: InvocationPlan, selection: readonly TestSelection[]): RunResult
}
