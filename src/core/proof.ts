import { cp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { lstat, symlink } from 'node:fs/promises'
import { buildAdapterPlans, getAdapterOrThrow, loadProfile } from '../adapters/index.js'
import {
  classifyGitFailure,
  GitOperationError,
  gitVersion,
  listChangedFiles,
  readBlobAtCommit,
  remoteUrl,
  treeHash,
} from '../git/revisions.js'
import { createProofWorktrees, type ProofWorktrees } from '../git/worktrees.js'
import { InputError, formatSelection, validateProofInput } from './contract.js'
import { acquireRepoLock } from './lock.js'
import { ProfileError, RunnerMissingError } from './errors.js'
import { executeSide } from './execution.js'
import { applyTestOverlay, OverlayError, sha256Content } from './overlay.js'
import { classifyChange } from './change.js'
import { redactReasons, createEmptyReport, sideReport, summarizeRun } from './report.js'
import { redactText, redactUrl } from './redact.js'
import { reasonMessage, type ReasonCode } from './reasons.js'
import { decideVerdict, type GateBlock, type GateInconclusive, type VerdictDecision } from './verdict.js'
import type {
  CommandProfile,
  DependencyPolicy,
  InvocationPlan,
  ResolvedProofInput,
  RunResult,
  RunnerAdapter,
  TestObservation,
  TestSelection,
  TestStatus,
  WarningCode,
} from './types.js'
import type { CommandProfileReport, ProofReport } from './report.js'

export interface ProofPlanInfo {
  adapter: RunnerAdapter
  profile: CommandProfile
  plans: InvocationPlan[]
}

export interface ProofOptions {
  signal?: AbortSignal
  now?: () => Date
  maxOutputBytes?: number
  progress?: (line: string) => void
  worktreesFactory?: typeof createProofWorktrees
  sideRunner?: typeof executeSide
}

export function describePlan(plan: InvocationPlan): string {
  return [plan.executable, ...plan.argv].join(' ')
}

export function describeProfile(
  plans: readonly InvocationPlan[],
  profile: CommandProfile,
): CommandProfileReport | null {
  const plan = plans[0]
  if (!plan) return null
  return {
    id: profile.id,
    executable: plan.executable,
    argv: [...plan.argv],
    cwd: '<worktree>',
    envPolicy: {
      allowed: [...plan.allowedEnvKeys],
      set: { ...plan.setEnv },
    },
  }
}

export async function buildProofPlan(request: ResolvedProofInput): Promise<ProofPlanInfo> {
  const profile = await loadProfile(request.profile)
  const adapter = getAdapterOrThrow(profile)
  const plans = buildAdapterPlans(adapter, profile, request.tests)
  return { adapter, profile, plans }
}

export async function previewProof(input: unknown): Promise<{ request: ResolvedProofInput; planInfo: ProofPlanInfo }> {
  const request = validateProofInput(input)
  const planInfo = await buildProofPlan(request)
  return { request, planInfo }
}

function emptyRun(adapter: RunnerAdapter): RunResult {
  return {
    adapter: { id: adapter.id, version: adapter.version },
    status: 'completed',
    exitCode: null,
    signal: null,
    durationMs: 0,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    conditions: [],
    tests: [],
    summary: { tests: 0, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    stdout: '',
    stderr: '',
    reportText: '',
    logTruncated: false,
  }
}

function decisionForBlocked(code: ReasonCode, detail?: string): VerdictDecision {
  return {
    verdict: code === 'internal-error' || code === 'cleanup-failed' ? 'error' : 'blocked',
    reasons: [{ code, message: reasonMessage(code, detail) }],
    warnings: [],
    transitions: [],
  }
}

function messageOf(error: unknown): string {
  if (error instanceof AggregateError) {
    return error.errors.map((entry) => messageOf(entry)).join('; ')
  }
  if (error instanceof Error) return error.message
  return String(error)
}

function defaultBlockedReport(report: ProofReport, code: ReasonCode, detail?: string): ProofReport {
  report.verdict = code === 'internal-error' || code === 'cleanup-failed' ? 'error' : 'blocked'
  report.reasons = [{ code, message: redactText(reasonMessage(code, detail)) }]
  return report
}

async function testStatusMap(run: RunResult): Promise<Map<string, TestStatus>> {
  const map = new Map<string, TestStatus>()
  for (const test of run.tests) map.set(`${test.file}\u0000${test.id}`, test.status)
  return map
}

function sameStatuses(left: Map<string, TestStatus>, right: Map<string, TestStatus>): boolean {
  if (left.size !== right.size) return false
  for (const [key, value] of left) {
    if (right.get(key) !== value) return false
  }
  return true
}

function recordAttempts(map: Map<string, TestStatus[]>, run: RunResult): void {
  for (const test of run.tests) {
    if (test.status === 'not-run') continue
    const key = `${test.file}\u0000${test.id}`
    const list = map.get(key) ?? []
    list.push(test.status)
    map.set(key, list)
  }
}

function mergeAttemptRun(primary: RunResult, other: RunResult): RunResult {
  const conditions = [...primary.conditions]
  for (const condition of other.conditions) {
    if (!conditions.includes(condition)) conditions.push(condition)
  }
  return {
    ...primary,
    timedOut: primary.timedOut || other.timedOut,
    cancelled: primary.cancelled || other.cancelled,
    outputLimited: primary.outputLimited || other.outputLimited,
    status: primary.status !== 'completed' ? primary.status : other.status,
    conditions,
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

async function linkPrimaryDependencies(
  primaryRepo: string,
  worktreePaths: readonly string[],
  _lockfiles: readonly string[],
): Promise<{ linked: string[]; error?: string }> {
  const linked: string[] = []
  for (const name of ['node_modules', '.venv', 'venv']) {
    const source = join(primaryRepo, name)
    if (!(await pathExists(source))) continue
    for (const worktreePath of worktreePaths) {
      const target = join(worktreePath, name)
      if (await pathExists(target)) continue
      try {
        await symlink(source, target, 'dir')
      } catch (error) {
        return { linked, error: `Could not link ${name}: ${messageOf(error)}` }
      }
    }
    linked.push(name)
  }
  if (linked.length === 0) {
    return {
      linked,
      error: `No dependency directory (${['node_modules', '.venv', 'venv'].join(', ')}) found in the primary checkout ${primaryRepo}.`,
    }
  }
  return { linked }
}

async function runSetupCommands(
  commands: readonly (readonly string[])[],
  worktreePaths: readonly string[],
  signal?: AbortSignal,
): Promise<string | undefined> {
  const { runProcess } = await import('../git/process.js')
  for (const worktreePath of worktreePaths) {
    for (const command of commands) {
      const executable = command[0]
      if (!executable) return 'Setup command is empty.'
      try {
        const result = await runProcess(executable, command.slice(1), {
          cwd: worktreePath,
          env: { ...process.env, CI: '1', TZ: 'UTC' },
          signal,
          timeoutMs: 120_000,
          maxOutputBytes: 1_048_576,
        })
        if (result.exitCode !== 0 || result.timedOut || result.cancelled) {
          return `Setup command failed in ${worktreePath}: ${redactText(result.stderr || result.stdout).slice(0, 500)}`
        }
      } catch (error) {
        return `Setup command could not start in ${worktreePath}: ${messageOf(error)}`
      }
    }
  }
  return undefined
}

export async function runProof(input: unknown, options: ProofOptions = {}): Promise<ProofReport> {
  const now = options.now ?? (() => new Date())
  const request = validateProofInput(input)
  const report = createEmptyReport(now())
  report.selection = {
    tests: request.tests.map((entry) =>
      entry.id === undefined ? { file: entry.file } : { file: entry.file, id: entry.id },
    ),
    provenance: 'explicit',
  }
  report.dependencyPolicy = request.dependencyPolicy
  report.determinism.repeats = request.repeats
  report.determinism.controlRun = request.controlRun

  let planInfo: ProofPlanInfo
  try {
    planInfo = await buildProofPlan(request)
  } catch (error) {
    if (error instanceof ProfileError || error instanceof InputError) {
      return defaultBlockedReport(report, 'invalid-input', error.message)
    }
    throw error
  }
  const { adapter, profile, plans } = planInfo
  report.tool.adapter = { id: adapter.id, version: adapter.version }
  report.environment.runner = { name: adapter.runner.name, version: adapter.runner.ranges.join(', ') }
  report.commandProfile = describeProfile(plans, profile)

  let releaseLock: (() => Promise<void>) | undefined
  try {
    const lock = await acquireRepoLock(request.repoPath, {
      timeoutMs: Math.min(request.timeoutMs, 60_000),
      signal: options.signal,
    })
    releaseLock = lock.release
  } catch (error) {
    if (options.signal?.aborted) {
      report.cleanup = { worktreesRemoved: true, errors: [] }
      return defaultBlockedReport(report, 'cancelled', messageOf(error))
    }
    return defaultBlockedReport(report, 'worktree-failed', messageOf(error))
  }

  let worktrees: ProofWorktrees
  const worktreeFactory = options.worktreesFactory ?? createProofWorktrees
  try {
    worktrees = await worktreeFactory({
      repoPath: request.repoPath,
      baseCommit: request.baseCommit,
      candidateCommit: request.candidateCommit,
      signal: options.signal,
    })
  } catch (error) {
    await releaseLock?.()
    if (error instanceof AggregateError) {
      report.verdict = 'error'
      report.reasons = [{ code: 'cleanup-failed', message: reasonMessage('cleanup-failed', messageOf(error)) }]
      report.cleanup = { worktreesRemoved: false, errors: error.errors.map((entry) => redactText(messageOf(entry))) }
      return report
    }
    report.cleanup = { worktreesRemoved: true, errors: [] }
    if (options.signal?.aborted || (error instanceof GitOperationError && error.cancelled)) {
      return defaultBlockedReport(report, 'cancelled', messageOf(error))
    }
    const code = classifyGitFailure(error)
    return defaultBlockedReport(report, code, messageOf(error))
  }

  let baseRun: RunResult | undefined
  let candidateRun: RunResult | undefined
  let decision: VerdictDecision | undefined
  let cleanupFailed: string | undefined
  const attemptMaps = {
    base: new Map<string, TestStatus[]>(),
    candidate: new Map<string, TestStatus[]>(),
  }
  const attemptRows: ProofReport['determinism']['attempts'] = []
  const warnings: WarningCode[] = []
  const sideRunner = options.sideRunner ?? executeSide
  const progress = options.progress ?? (() => {})

  try {
    const [baseTree, candidateTree, changedFiles, remote, gitVer] = await Promise.all([
      treeHash(worktrees.repoRoot, worktrees.baseCommit, { signal: options.signal }),
      treeHash(worktrees.repoRoot, worktrees.candidateCommit, { signal: options.signal }),
      listChangedFiles(worktrees.repoRoot, worktrees.baseCommit, worktrees.candidateCommit, { signal: options.signal }),
      remoteUrl(worktrees.repoRoot, { signal: options.signal }),
      gitVersion({ signal: options.signal }),
    ])
    report.revisions = {
      base: { commit: worktrees.baseCommit, tree: baseTree },
      candidate: { commit: worktrees.candidateCommit, tree: candidateTree },
    }
    report.repository = { root: worktrees.repoRoot, remote: redactUrl(remote) }
    report.environment.git = gitVer
    const change = classifyChange(changedFiles, request.tests)
    report.change = change

    const gateInconclusive: GateInconclusive[] = []
    const gates: GateBlock[] = []

    const infraChanged: string[] = []
    for (const infraPath of adapter.infrastructureFiles(request.tests)) {
      const baseBlob = await readBlobAtCommit(worktrees.repoRoot, worktrees.baseCommit, infraPath, {
        signal: options.signal,
      })
      const candidateBlob = await readBlobAtCommit(worktrees.repoRoot, worktrees.candidateCommit, infraPath, {
        signal: options.signal,
      })
      const baseHash = baseBlob === null ? null : sha256Content(baseBlob)
      const candidateHash = candidateBlob === null ? null : sha256Content(candidateBlob)
      if (baseHash !== candidateHash) infraChanged.push(infraPath)
    }
    if (infraChanged.length > 0) {
      gateInconclusive.push({ code: 'test-infrastructure-differs', detail: infraChanged.join(', ') })
    }

    const lockfileNames = [
      'package-lock.json',
      'pnpm-lock.yaml',
      'yarn.lock',
      'requirements.txt',
      'poetry.lock',
      'go.sum',
    ]
    const lockfiles: Record<string, string | null> = {}
    const lockfileParity: Record<string, { base: string | null; candidate: string | null }> = {}
    for (const lockfile of lockfileNames) {
      const baseBlob = await readBlobAtCommit(worktrees.repoRoot, worktrees.baseCommit, lockfile, {
        signal: options.signal,
      })
      const candidateBlob = await readBlobAtCommit(worktrees.repoRoot, worktrees.candidateCommit, lockfile, {
        signal: options.signal,
      })
      const baseHash = baseBlob === null ? null : sha256Content(baseBlob)
      const candidateHash = candidateBlob === null ? null : sha256Content(candidateBlob)
      lockfileParity[lockfile] = { base: baseHash, candidate: candidateHash }
      if (baseHash !== null || candidateHash !== null) lockfiles[lockfile] = candidateHash
    }
    report.environment.lockfiles = lockfiles

    if (request.dependencyPolicy === 'link-primary') {
      const mismatched = Object.entries(lockfileParity)
        .filter(([, value]) => value.base !== value.candidate)
        .map(([name]) => name)
      if (mismatched.length > 0) {
        gateInconclusive.push({
          code: 'environment-mismatch',
          detail: `Lockfiles differ between revisions: ${mismatched.join(', ')}`,
        })
      }
      for (const lockfile of lockfileNames) {
        const candidateBlob = await readBlobAtCommit(worktrees.repoRoot, worktrees.candidateCommit, lockfile, {
          signal: options.signal,
        })
        if (candidateBlob === null) continue
        const primaryPath = join(worktrees.repoRoot, lockfile)
        let primaryBlob: Buffer | null = null
        try {
          const { readFile } = await import('node:fs/promises')
          primaryBlob = await readFile(primaryPath)
        } catch {
          primaryBlob = null
        }
        if (primaryBlob === null || sha256Content(primaryBlob) !== sha256Content(candidateBlob)) {
          gateInconclusive.push({
            code: 'environment-mismatch',
            detail: `Primary checkout ${lockfile} does not match the candidate commit.`,
          })
        }
        break
      }
    }

    if (gateInconclusive.length === 0) {
      let overlay
      try {
        overlay = await applyTestOverlay({
          repoRoot: worktrees.repoRoot,
          baseCommit: worktrees.baseCommit,
          candidateCommit: worktrees.candidateCommit,
          basePath: worktrees.basePath,
          candidatePath: worktrees.candidatePath,
          selection: request.tests,
          changedFiles,
          signal: options.signal,
        })
      } catch (error) {
        if (error instanceof InputError) {
          decision = decisionForBlocked('invalid-input', error.message)
        } else if (error instanceof OverlayError) {
          decision = decisionForBlocked('overlay-inapplicable', error.message)
        } else {
          throw error
        }
      }
      if (overlay) {
        report.testOverlay.files = overlay.files
        for (const warning of overlay.warnings) if (!warnings.includes(warning)) warnings.push(warning)

        if (request.dependencyPolicy === 'link-primary') {
          const linked = await linkPrimaryDependencies(
            worktrees.repoRoot,
            [worktrees.basePath, worktrees.candidatePath],
            lockfileNames,
          )
          if (linked.error) gates.push({ code: 'dependency-missing', detail: linked.error })
        }
        if (request.dependencyPolicy === 'approved-setup' && gates.length === 0) {
          const setupError = await runSetupCommands(
            request.setupCommands,
            [worktrees.basePath, worktrees.candidatePath],
            options.signal,
          )
          if (setupError) gates.push({ code: 'dependency-missing', detail: setupError })
        }

        if (gateInconclusive.length === 0 && gates.length === 0) {
          progress('Running base revision')
          for (let attempt = 0; attempt < request.repeats; attempt += 1) {
            const baseAttempt = await sideRunner({
              worktreePath: worktrees.basePath,
              selection: request.tests,
              adapter,
              profile,
              plans,
              logsDir: worktrees.logsDir,
              side: 'base',
              signal: options.signal,
              timeoutMs: request.timeoutMs,
              maxOutputBytes: options.maxOutputBytes,
            })
            recordAttempts(attemptMaps.base, baseAttempt)
            if (attempt === 0) {
              baseRun = baseAttempt
              if (request.controlRun) {
                const control = await sideRunner({
                  worktreePath: worktrees.basePath,
                  selection: request.tests,
                  adapter,
                  profile,
                  plans,
                  logsDir: worktrees.logsDir,
                  side: 'base',
                  signal: options.signal,
                  timeoutMs: request.timeoutMs,
                  maxOutputBytes: options.maxOutputBytes,
                })
                const firstStatuses = await testStatusMap(baseAttempt)
                const controlStatuses = await testStatusMap(control)
                if (!sameStatuses(firstStatuses, controlStatuses)) {
                  decision = decideVerdict({
                    base: baseAttempt,
                    candidate: emptyRun(adapter),
                    change,
                    strictAssertions: request.strictAssertions,
                    repeats: 1,
                    gateInconclusive: [{ code: 'control-diverged' }],
                    skipDiscoveryCheck: true,
                    warnings,
                  })
                  break
                }
              }
            } else if (baseRun) {
              baseRun = mergeAttemptRun(baseRun, baseAttempt)
            }
            progress('Running candidate revision')
            const candidateAttempt = await sideRunner({
              worktreePath: worktrees.candidatePath,
              selection: request.tests,
              adapter,
              profile,
              plans,
              logsDir: worktrees.logsDir,
              side: 'candidate',
              signal: options.signal,
              timeoutMs: request.timeoutMs,
              maxOutputBytes: options.maxOutputBytes,
            })
            recordAttempts(attemptMaps.candidate, candidateAttempt)
            if (attempt === 0) {
              candidateRun = candidateAttempt
            } else if (candidateRun) {
              candidateRun = mergeAttemptRun(candidateRun, candidateAttempt)
            }
          }

          if (
            baseRun &&
            candidateRun &&
            decision === undefined &&
            request.tests.some((entry) => entry.id !== undefined)
          ) {
            let widened = false
            const fileSelection: TestSelection[] = [...new Set(request.tests.map((entry) => entry.file))]
              .sort()
              .map((file) => ({ file }))
            const filePlans = buildAdapterPlans(adapter, profile, fileSelection)
            const blockingConditions = new Set([
              'collection-error',
              'setup-error',
              'timeout',
              'output-limit',
              'runner-crash',
              'exit-code-mismatch',
              'in-run-retry',
              'unclassified',
              'cancelled',
              'dependency-missing',
            ])
            const widenSide = async (
              run: RunResult,
              side: 'base' | 'candidate',
              worktreePath: string,
            ): Promise<RunResult> => {
              if (run.conditions.some((condition) => blockingConditions.has(condition))) return run
              const missingId = request.tests.some(
                (entry) =>
                  entry.id !== undefined &&
                  run.tests.some(
                    (test) => test.file === entry.file && test.id === entry.id && test.status === 'not-run',
                  ),
              )
              if (!missingId) return run
              widened = true
              const wide = await sideRunner({
                worktreePath,
                selection: fileSelection,
                adapter,
                profile,
                plans: filePlans,
                logsDir: worktrees.logsDir,
                side,
                signal: options.signal,
                timeoutMs: request.timeoutMs,
                maxOutputBytes: options.maxOutputBytes,
              })
              const mapped: TestObservation[] = []
              for (const entry of request.tests) {
                if (entry.id === undefined) {
                  const fileTests = wide.tests.filter((test) => test.file === entry.file && test.status !== 'not-run')
                  if (fileTests.length === 0)
                    mapped.push({ file: entry.file, id: entry.file, rawId: entry.file, status: 'not-run' })
                  else mapped.push(...fileTests)
                  continue
                }
                const match = wide.tests.find(
                  (test) =>
                    test.file === entry.file &&
                    (test.id === entry.id ||
                      test.rawId === entry.id ||
                      (test.id.split(' > ').pop() ?? '') === entry.id),
                )
                if (match) mapped.push({ ...match, id: entry.id })
                else mapped.push({ file: entry.file, id: entry.id, rawId: entry.id, status: 'not-run' })
              }
              return { ...wide, tests: mapped }
            }
            baseRun = await widenSide(baseRun, 'base', worktrees.basePath)
            candidateRun = await widenSide(candidateRun, 'candidate', worktrees.candidatePath)
            if (widened) report.selection.provenance = 'widened'
          }
          if (baseRun && candidateRun && decision === undefined) {
            for (const transition of [...baseRun.tests, ...candidateRun.tests]) {
              if (transition.durationMs !== undefined && transition.durationMs > request.timeoutMs / 2) {
                if (!warnings.includes('slow-test')) warnings.push('slow-test')
              }
            }
          }
          if (baseRun && candidateRun && decision === undefined) {
            let orderDependent = false
            if (request.isolationCheck) {
              const target = request.tests.find((entry) => entry.id !== undefined)
              if (target) {
                const fileLevelSelection: TestSelection[] = [{ file: target.file }]
                const filePlans = buildAdapterPlans(adapter, profile, fileLevelSelection)
                const fileBase = await sideRunner({
                  worktreePath: worktrees.basePath,
                  selection: fileLevelSelection,
                  adapter,
                  profile,
                  plans: filePlans,
                  logsDir: worktrees.logsDir,
                  side: 'base',
                  signal: options.signal,
                  timeoutMs: request.timeoutMs,
                  maxOutputBytes: options.maxOutputBytes,
                })
                const aloneStatus = baseRun.tests.find(
                  (test) => test.file === target.file && test.id === target.id,
                )?.status
                const inFileStatus = fileBase.tests.find(
                  (test) => test.file === target.file && (test.id === target.id || test.rawId === target.id),
                )?.status
                if (aloneStatus !== undefined && inFileStatus !== undefined && aloneStatus !== inFileStatus) {
                  orderDependent = true
                }
              }
            }
            decision = decideVerdict({
              base: baseRun,
              candidate: candidateRun,
              change,
              strictAssertions: request.strictAssertions,
              repeats: request.repeats,
              gateInconclusive,
              controlDiverged: false,
              orderDependent,
              warnings,
              attempts: request.repeats > 1 ? attemptMaps : undefined,
            })
          }
        }
      }
    }

    if (decision === undefined) {
      const base = baseRun ?? emptyRun(adapter)
      const candidate = candidateRun ?? emptyRun(adapter)
      decision = decideVerdict({
        base,
        candidate,
        change,
        strictAssertions: request.strictAssertions,
        repeats: request.repeats,
        gates,
        gateInconclusive,
        warnings,
        skipDiscoveryCheck: gateInconclusive.length > 0 || gates.length > 0,
      })
    }

    if (baseRun) {
      const logPath = join(worktrees.logsDir, 'base.log')
      await writeFile(logPath, `${baseRun.stdout}\n${baseRun.stderr}`)
      report.runs.base = summarizeRun(baseRun)
      report.runs.base.log.path = logPath
    }
    if (candidateRun) {
      const logPath = join(worktrees.logsDir, 'candidate.log')
      await writeFile(logPath, `${candidateRun.stdout}\n${candidateRun.stderr}`)
      report.runs.candidate = summarizeRun(candidateRun)
      report.runs.candidate.log.path = logPath
    }
    report.determinism.attempts = [...attemptRows]
    for (const [key, statuses] of attemptMaps.base) {
      const [file, id] = key.split('\u0000')
      if (file && id) attemptRows.push({ file, id, side: 'base', statuses })
    }
    for (const [key, statuses] of attemptMaps.candidate) {
      const [file, id] = key.split('\u0000')
      if (file && id) attemptRows.push({ file, id, side: 'candidate', statuses })
    }
    report.determinism.attempts = attemptRows
  } catch (error) {
    if (options.signal?.aborted || (error instanceof GitOperationError && error.cancelled)) {
      decision = decisionForBlocked('cancelled', error instanceof Error ? error.message : undefined)
    } else if (error instanceof RunnerMissingError) {
      decision = decisionForBlocked('runner-missing', error.message)
    } else if (error instanceof InputError) {
      decision = decisionForBlocked('invalid-input', error.message)
    } else if (error instanceof OverlayError) {
      decision = decisionForBlocked('overlay-inapplicable', error.message)
    } else if (error instanceof GitOperationError) {
      decision = decisionForBlocked(classifyGitFailure(error), error.message)
    } else {
      decision = decisionForBlocked('internal-error', messageOf(error))
    }
  } finally {
    try {
      if (request.keepLogs) {
        const dest = join(tmpdir(), 'stark-proof-logs', basename(worktrees.tempRoot))
        await mkdir(dest, { recursive: true })
        await cp(worktrees.logsDir, dest, { recursive: true })
        for (const side of ['base', 'candidate'] as const) {
          const run = report.runs[side]
          if (run?.log.path) run.log.path = join(dest, basename(run.log.path))
        }
      }
      await worktrees.cleanup()
      report.cleanup.worktreesRemoved = true
    } catch (error) {
      cleanupFailed = messageOf(error)
      report.cleanup = { worktreesRemoved: false, errors: [redactText(cleanupFailed)] }
    } finally {
      await releaseLock?.()
    }
  }

  if (cleanupFailed !== undefined) {
    const existing = decision?.reasons.map((reason) => ({ ...reason })) ?? []
    existing.push({ code: 'cleanup-failed', message: reasonMessage('cleanup-failed', cleanupFailed) })
    decision = { verdict: 'error', reasons: existing, warnings: warnings, transitions: decision?.transitions ?? [] }
  }
  if (!decision) decision = decisionForBlocked('internal-error', 'No verdict was computed.')

  report.verdict = decision.verdict
  report.reasons = redactReasons(decision.reasons)
  report.warnings = decision.warnings
  report.tests = decision.transitions.map((transition) => ({
    file: transition.file,
    id: transition.id,
    rawId: transition.rawId,
    ...(transition.suite ? { suite: transition.suite } : {}),
    base: sideReport(transition.base),
    candidate: sideReport(transition.candidate),
    transition: transition.transition,
  }))
  report.environment.envPolicy = report.commandProfile?.envPolicy ?? { allowed: [], set: {} }
  if (!request.keepLogs) {
    if (report.runs.base) report.runs.base.log.path = null
    if (report.runs.candidate) report.runs.candidate.log.path = null
  }
  return report
}

export function proofSelectionLabel(selection: readonly TestSelection[]): string[] {
  return formatSelection(selection)
}

export type { DependencyPolicy }
