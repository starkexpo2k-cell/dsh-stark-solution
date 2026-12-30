import { reasonMessage, type ReasonCode } from './reasons.js'
import type {
  ChangeSummary,
  FailureKind,
  RunResult,
  TestObservation,
  TestStatus,
  Transition,
  Verdict,
  WarningCode,
} from './types.js'

export interface Reason {
  code: ReasonCode
  message: string
}

export interface GateBlock {
  code: ReasonCode
  detail?: string
}

export interface GateInconclusive {
  code: ReasonCode
  detail?: string
}

export interface SideObservation {
  status: TestStatus
  failureKind?: FailureKind
  durationMs?: number
  excerpt?: string
  attemptStatuses?: TestStatus[]
}

export interface TestTransition {
  file: string
  id: string
  rawId: string
  suite?: string
  base: SideObservation
  candidate: SideObservation
  transition: Transition
}

export interface VerdictInput {
  internalError?: string
  cleanupError?: string
  gates?: readonly GateBlock[]
  gateInconclusive?: readonly GateInconclusive[]
  base: RunResult
  candidate: RunResult
  change: ChangeSummary
  strictAssertions: boolean
  repeats: number
  controlDiverged?: boolean
  orderDependent?: boolean
  warnings?: readonly WarningCode[]
  skipDiscoveryCheck?: boolean
  attempts?: {
    base?: Map<string, TestStatus[]>
    candidate?: Map<string, TestStatus[]>
  }
}

export interface VerdictDecision {
  verdict: Verdict
  reasons: Reason[]
  warnings: WarningCode[]
  transitions: TestTransition[]
}

const FAILURE_STATUSES: readonly TestStatus[] = ['failed', 'errored', 'timeout', 'aborted']

function isFailureStatus(status: TestStatus): boolean {
  return FAILURE_STATUSES.includes(status)
}

export function transitionFor(base: SideObservation, candidate: SideObservation): Transition {
  if (base.status === 'passed' && candidate.status === 'passed') return 'pass-to-pass'
  if (base.status === 'passed' && isFailureStatus(candidate.status)) return 'pass-to-fail'
  if (isFailureStatus(base.status) && candidate.status === 'passed') return 'fail-to-pass'
  if (isFailureStatus(base.status) && isFailureStatus(candidate.status)) return 'fail-to-fail'
  if (candidate.status === 'skipped') return 'skipped'
  if (base.status === 'not-run' || candidate.status === 'not-run') return 'not-run'
  return 'other'
}

function testKey(file: string, id: string): string {
  return `${file}\u0000${id}`
}

function toSideObservation(test: TestObservation | undefined, attempts?: readonly TestStatus[]): SideObservation {
  if (!test) return { status: 'not-run' }
  const observation: SideObservation = { status: test.status }
  if (test.failureKind !== undefined) observation.failureKind = test.failureKind
  if (test.durationMs !== undefined) observation.durationMs = test.durationMs
  if (test.excerpt !== undefined) observation.excerpt = test.excerpt
  if (attempts && attempts.length > 0) observation.attemptStatuses = [...attempts]
  return observation
}

export function buildTransitions(
  base: RunResult,
  candidate: RunResult,
  attempts?: {
    base?: Map<string, TestStatus[]>
    candidate?: Map<string, TestStatus[]>
  },
): TestTransition[] {
  const baseMap = new Map<string, TestObservation>()
  for (const test of base.tests) baseMap.set(testKey(test.file, test.id), test)
  const candidateMap = new Map<string, TestObservation>()
  for (const test of candidate.tests) candidateMap.set(testKey(test.file, test.id), test)
  const keys = new Set([...baseMap.keys(), ...candidateMap.keys()])
  const transitions: TestTransition[] = []
  for (const key of [...keys].sort()) {
    const baseTest = baseMap.get(key)
    const candidateTest = candidateMap.get(key)
    const source = (baseTest ?? candidateTest) as TestObservation
    const baseObs = toSideObservation(baseTest, attempts?.base?.get(key))
    const candidateObs = toSideObservation(candidateTest, attempts?.candidate?.get(key))
    const entry: TestTransition = {
      file: source.file,
      id: source.id,
      rawId: source.rawId,
      base: baseObs,
      candidate: candidateObs,
      transition: transitionFor(baseObs, candidateObs),
    }
    if (source.suite !== undefined) entry.suite = source.suite
    transitions.push(entry)
  }
  return transitions
}

function addReason(reasons: Reason[], code: ReasonCode, detail?: string): void {
  if (reasons.some((reason) => reason.code === code)) return
  reasons.push({ code, message: reasonMessage(code, detail) })
}

function sideHas(base: RunResult, candidate: RunResult, condition: string): Array<'base' | 'candidate'> {
  const sides: Array<'base' | 'candidate'> = []
  if (base.conditions.includes(condition as never)) sides.push('base')
  if (candidate.conditions.includes(condition as never)) sides.push('candidate')
  return sides
}

export function decideVerdict(input: VerdictInput): VerdictDecision {
  const warnings = [...(input.warnings ?? [])]
  const transitions = buildTransitions(input.base, input.candidate, input.attempts)
  const { base, candidate } = input

  // 1. error
  if (input.internalError !== undefined || input.cleanupError !== undefined) {
    const reasons: Reason[] = []
    if (input.internalError !== undefined) addReason(reasons, 'internal-error', input.internalError)
    if (input.cleanupError !== undefined) addReason(reasons, 'cleanup-failed', input.cleanupError)
    return { verdict: 'error', reasons, warnings, transitions }
  }

  // 2. blocked
  const blockedReasons: Reason[] = []
  for (const gate of input.gates ?? []) addReason(blockedReasons, gate.code, gate.detail)
  if (base.conditions.includes('cancelled') || candidate.conditions.includes('cancelled')) {
    addReason(blockedReasons, 'cancelled')
  }
  const dependencySides = sideHas(base, candidate, 'dependency-missing')
  if (dependencySides.length > 0) {
    addReason(blockedReasons, 'dependency-missing', `Detected on: ${dependencySides.join(', ')}.`)
  }
  const baseDiscovered = base.tests.some((test) => test.status !== 'not-run')
  const candidateDiscovered = candidate.tests.some((test) => test.status !== 'not-run')
  const explanatoryConditions = [
    'collection-error',
    'setup-error',
    'timeout',
    'output-limit',
    'runner-crash',
    'exit-code-mismatch',
    'in-run-retry',
    'unclassified',
    'ambiguous-test-id',
  ] as const
  const hasExplanatoryCondition = explanatoryConditions.some(
    (condition) => sideHas(base, candidate, condition).length > 0,
  )
  if (!input.skipDiscoveryCheck && !baseDiscovered && !candidateDiscovered && !hasExplanatoryCondition) {
    addReason(blockedReasons, 'no-tests-discovered')
  }
  if (blockedReasons.length > 0) {
    return { verdict: 'blocked', reasons: blockedReasons, warnings, transitions }
  }

  // 3. inconclusive
  const inconclusiveReasons: Reason[] = []
  const conditionReasons: Array<[string, ReasonCode, ReasonCode]> = [
    ['collection-error', 'base-collection-error', 'candidate-collection-error'],
    ['setup-error', 'base-setup-error', 'candidate-setup-error'],
    ['timeout', 'timeout', 'timeout'],
    ['output-limit', 'output-limit', 'output-limit'],
    ['runner-crash', 'runner-crash', 'runner-crash'],
    ['exit-code-mismatch', 'exit-code-mismatch', 'exit-code-mismatch'],
    ['in-run-retry', 'in-run-retry', 'in-run-retry'],
    ['unclassified', 'unclassified', 'unclassified'],
    ['ambiguous-test-id', 'ambiguous-test-id', 'ambiguous-test-id'],
  ]
  for (const [condition, baseCode, candidateCode] of conditionReasons) {
    const sides = sideHas(base, candidate, condition)
    if (sides.includes('base')) addReason(inconclusiveReasons, baseCode)
    if (sides.includes('candidate')) addReason(inconclusiveReasons, candidateCode)
  }
  for (const gate of input.gateInconclusive ?? []) addReason(inconclusiveReasons, gate.code, gate.detail)

  if (input.repeats > 1) {
    for (const transition of transitions) {
      const baseAttempts = transition.base.attemptStatuses
      const candidateAttempts = transition.candidate.attemptStatuses
      if (baseAttempts && new Set(baseAttempts).size > 1)
        addReason(inconclusiveReasons, 'flaky', `${transition.file}#${transition.id} on base.`)
      if (candidateAttempts && new Set(candidateAttempts).size > 1)
        addReason(inconclusiveReasons, 'flaky', `${transition.file}#${transition.id} on candidate.`)
    }
  }
  if (input.controlDiverged) addReason(inconclusiveReasons, 'control-diverged')
  if (input.orderDependent) addReason(inconclusiveReasons, 'order-dependent')

  for (const transition of transitions) {
    if (transition.base.status === 'not-run') {
      addReason(inconclusiveReasons, 'test-missing-on-base', `${transition.file}#${transition.id}`)
    }
  }
  if (input.strictAssertions && inconclusiveReasons.length === 0) {
    const exceptionF2P = transitions.filter(
      (transition) => transition.transition === 'fail-to-pass' && transition.base.failureKind === 'exception',
    )
    const assertionF2P = transitions.filter(
      (transition) => transition.transition === 'fail-to-pass' && transition.base.failureKind === 'assertion',
    )
    if (exceptionF2P.length > 0 && assertionF2P.length === 0) {
      addReason(inconclusiveReasons, 'non-assertion-failure', `${exceptionF2P[0]?.file}#${exceptionF2P[0]?.id}`)
    }
  }
  if (inconclusiveReasons.length > 0) {
    return { verdict: 'inconclusive', reasons: inconclusiveReasons, warnings, transitions }
  }

  // 4. not_verified
  const notVerifiedReasons: Reason[] = []
  for (const transition of transitions) {
    if (transition.transition === 'pass-to-fail') {
      addReason(notVerifiedReasons, 'candidate-regression', `${transition.file}#${transition.id}`)
    }
    if (transition.transition === 'fail-to-fail') {
      addReason(notVerifiedReasons, 'candidate-still-fails', `${transition.file}#${transition.id}`)
    }
    if (transition.candidate.status === 'not-run' && transition.base.status !== 'not-run') {
      addReason(notVerifiedReasons, 'test-missing-in-candidate', `${transition.file}#${transition.id}`)
    }
    if (transition.candidate.status === 'skipped') {
      addReason(notVerifiedReasons, 'candidate-skipped', `${transition.file}#${transition.id}`)
    }
  }
  if (input.change.production.length === 0) {
    addReason(notVerifiedReasons, 'no-production-change')
  }
  const qualifying = transitions.filter((transition) => {
    if (transition.transition !== 'fail-to-pass' || transition.base.status !== 'failed') return false
    if (input.strictAssertions) return transition.base.failureKind === 'assertion'
    return transition.base.failureKind === 'assertion' || transition.base.failureKind === 'exception'
  })
  if (qualifying.length === 0) {
    addReason(notVerifiedReasons, 'no-fail-to-pass')
  }
  if (notVerifiedReasons.length > 0) {
    return { verdict: 'not_verified', reasons: notVerifiedReasons, warnings, transitions }
  }

  // 5. verified
  const verifiedReasons: Reason[] = []
  addReason(
    verifiedReasons,
    'fail-to-pass',
    qualifying.map((transition) => `${transition.file}#${transition.id}`).join(', '),
  )
  return { verdict: 'verified', reasons: verifiedReasons, warnings, transitions }
}
