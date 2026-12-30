import { formatSelection } from '../core/contract.js'
import { describePlan, type ProofPlanInfo } from '../core/proof.js'
import type { ResolvedProofInput } from '../core/types.js'
import { locale } from './locale.js'

export interface ApprovalRequestPayload {
  agent: unknown
  toolName: string
  callId?: unknown
  reason: string
  displayReason: { en: string }
  signal?: AbortSignal
}

export function buildApprovalReason(request: ResolvedProofInput, planInfo: ProofPlanInfo): string {
  const testList = formatSelection(request.tests)
    .map((entry) => JSON.stringify(entry))
    .join(', ')
  const plans = planInfo.plans
  const commands = plans.map((plan) => describePlan(plan)).join(' ; ')
  const allowed = plans[0]?.allowedEnvKeys ?? []
  const setEnv = plans[0]?.setEnv ?? {}
  const resolvedTimeout = Math.min(request.timeoutMs, planInfo.profile.timeoutMs ?? request.timeoutMs)
  return [
    `stark_proof: run regression tests [${testList}] on ${request.baseCommit} -> ${request.candidateCommit} in repository ${JSON.stringify(request.repoPath)}.`,
    `Command profile ${JSON.stringify(planInfo.profile.id)} runs: ${commands}.`,
    `Environment policy: allow only [${allowed.join(', ')}], inject ${JSON.stringify(setEnv)}; CI is unset unless configured.`,
    `Dependency policy: ${request.dependencyPolicy}. Repeats: ${request.repeats}. Timeout per run: ${resolvedTimeout} ms.`,
    'Test code runs with your operating-system permissions; Git worktrees are not a sandbox.',
  ].join(' ')
}

export function buildApprovalRequest({
  request,
  planInfo,
  agent,
  callId,
  signal,
}: {
  request: ResolvedProofInput
  planInfo: ProofPlanInfo
  agent: unknown
  callId?: unknown
  signal?: AbortSignal
}): ApprovalRequestPayload {
  const payload: ApprovalRequestPayload = {
    agent,
    toolName: 'stark_proof',
    reason: buildApprovalReason(request, planInfo),
    displayReason: {
      en: locale.displayReason,
    },
  }
  if (callId !== undefined) payload.callId = callId
  if (signal !== undefined) payload.signal = signal
  return payload
}

export function outcomeToReasonCode(
  outcome: string,
): 'approval-rejected' | 'approval-cancelled' | 'approval-unavailable' {
  if (outcome === 'rejected') return 'approval-rejected'
  if (outcome === 'cancelled') return 'approval-cancelled'
  return 'approval-unavailable'
}
