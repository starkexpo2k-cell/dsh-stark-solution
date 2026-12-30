import { buildProofPlan, previewProof } from '../core/proof.js'
import { InputError, validateProofInput, exitCodeForVerdict } from '../core/contract.js'
import { ProfileError } from '../core/errors.js'
import { redactText } from '../core/redact.js'
import { runProof, type ProofOptions } from '../core/proof.js'
import type { ProofReport } from '../core/report.js'
import type { ResolvedProofInput } from '../core/types.js'
import { writeDefaultToolReport } from '../core/writer.js'
import { buildApprovalRequest, outcomeToReasonCode } from './approval.js'
import { locale } from './locale.js'
import {
  BACKGROUND_SCHEMA,
  blockedToolResult,
  errorToolResult,
  OUTPUT_SCHEMA,
  renderToolResult,
  RESULT_SCHEMA,
  toToolResult,
  type StarkToolResult,
  type ToolProofResult,
} from './presentation.js'

export const name = 'stark-solution'
export const inject = ['tools', 'approval'] as const

export const TOOL_NAME = 'stark_proof'

export interface ApprovalServiceLike {
  request(request: {
    agent: unknown
    toolName: string
    callId?: unknown
    reason: string
    displayReason?: { en: string; [locale: string]: string }
    signal?: AbortSignal
  }): Promise<string>
}

export interface JobsServiceLike {
  start(spec: unknown): unknown
}

export interface PluginContextLike {
  tools: { register(tool: unknown): (() => void) | void }
  approval: ApprovalServiceLike
  jobs?: JobsServiceLike
  get?: (name: string) => unknown
  effect?: (execute: () => (() => void) | void) => unknown
}

export interface ToolExecutionLike {
  agent?: unknown
  callId?: unknown
  signal?: AbortSignal
}

export interface CreateStarkProofToolOptions {
  approval: ApprovalServiceLike
  proofRunner?: (input: unknown, options: ProofOptions) => Promise<ProofReport>
  reportWriter?: (report: ProofReport) => Promise<string>
  getJobs?: () => JobsServiceLike | undefined
  now?: () => Date
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

export const STARK_PROOF_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['repoPath', 'baseCommit', 'candidateCommit', 'tests'],
  properties: {
    repoPath: { type: 'string', description: 'Path to the local Git repository (absolute or cwd-relative).' },
    baseCommit: { type: 'string', description: 'Full 40- or 64-character base commit SHA.' },
    candidateCommit: { type: 'string', description: 'Full 40- or 64-character candidate commit SHA.' },
    tests: {
      type: 'array',
      description: 'Explicit selected tests: { file, id? }. Use the exact test name as the runner reports it.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file'],
        properties: {
          file: { type: 'string', description: 'Relative POSIX path to the test file.' },
          id: { type: 'string', description: 'Optional test name or "suite > name" identifier.' },
        },
      },
    },
    profile: {
      type: 'string',
      description: 'Built-in profile id (default "node-test") or path to a profile JSON file.',
    },
    dependencyPolicy: {
      type: 'string',
      enum: ['none', 'link-primary', 'approved-setup'],
      description: 'How dependencies are provided to the disposable worktrees. Default "none".',
    },
    setupCommands: {
      type: 'array',
      description: 'Explicit setup argv arrays run in each worktree when dependencyPolicy is approved-setup.',
      items: { type: 'array', items: { type: 'string' } },
    },
    repeats: { type: 'integer', description: 'Repeat each side 1-5 times; verified needs consistent outcomes.' },
    timeoutMs: { type: 'integer', description: 'Per-run timeout in milliseconds (1000-600000).' },
    strictAssertions: { type: 'boolean', description: 'Restrict verified to explicit assertion failures on base.' },
    background: { type: 'boolean', description: 'Start the proof as a background job when the host provides jobs.' },
  },
} as const

export function apply(ctx: PluginContextLike): void {
  const tool = createStarkProofTool({
    approval: ctx.approval,
    getJobs: () =>
      ctx.jobs ?? (typeof ctx.get === 'function' ? (ctx.get('jobs') as JobsServiceLike | undefined) : undefined),
  })
  const dispose = ctx.tools.register(tool)
  if (typeof ctx.effect === 'function' && typeof dispose === 'function') {
    ctx.effect(() => dispose)
  }
}

export function createStarkProofTool(options: CreateStarkProofToolOptions): Record<string, unknown> {
  const proofRunner = options.proofRunner ?? runProof
  const reportWriter = options.reportWriter ?? writeDefaultToolReport

  return {
    name: TOOL_NAME,
    description:
      locale.toolDescription ??
      'StarkProof compares an explicitly selected regression test on two immutable Git commits in disposable worktrees. Returns verified only when the selected test fails on base and passes on candidate with no invalidating setup, collection, timeout, or classification error. It never proves whole-patch correctness, never installs dependencies silently, and requires one-shot user approval before running repository code.',
    parameters: STARK_PROOF_PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: renderToolResult,
    },
    timeoutMs: 1_200_000,
    async execute(args: unknown, exec?: ToolExecutionLike): Promise<StarkToolResult> {
      const startedAt = Date.now()
      const backgroundRequested = Boolean(
        args &&
        typeof args === 'object' &&
        !Array.isArray(args) &&
        (args as Record<string, unknown>).background === true,
      )
      let coreArgs = args
      if (
        args &&
        typeof args === 'object' &&
        !Array.isArray(args) &&
        'background' in (args as Record<string, unknown>)
      ) {
        coreArgs = { ...(args as Record<string, unknown>) }
        delete (coreArgs as Record<string, unknown>).background
      }
      let request: ResolvedProofInput
      try {
        request = validateProofInput(coreArgs)
      } catch (error) {
        if (error instanceof InputError)
          return blockedToolResult('invalid-input', error.message, Date.now() - startedAt)
        throw error
      }

      let planInfo
      try {
        planInfo = await buildProofPlan(request)
      } catch (error) {
        if (error instanceof ProfileError || error instanceof InputError) {
          return blockedToolResult('invalid-input', error.message, Date.now() - startedAt)
        }
        throw error
      }

      if (backgroundRequested) {
        const jobs = options.getJobs?.()
        if (jobs) {
          const jobId = startBackgroundJob({ jobs, request, planInfo, proofRunner, reportWriter, exec, startedAt })
          return { kind: 'background', jobId }
        }
      }

      if (!exec?.agent) {
        return blockedToolResult(
          'approval-unavailable',
          'StarkProof requires an active DSH agent turn for one-shot approval.',
          Date.now() - startedAt,
        )
      }
      const approvalRequest = buildApprovalRequest({
        request,
        planInfo,
        agent: exec.agent,
        callId: exec.callId,
        signal: exec.signal,
      })
      let outcome: string
      try {
        outcome = await options.approval.request(approvalRequest)
      } catch (error) {
        return blockedToolResult('approval-unavailable', messageOf(error), Date.now() - startedAt)
      }
      if (outcome !== 'allowed-once') {
        return blockedToolResult(outcomeToReasonCode(outcome), `Approval outcome: ${outcome}.`, Date.now() - startedAt)
      }

      let report: ProofReport
      try {
        report = await proofRunner(request, { signal: exec.signal })
      } catch (error) {
        return errorToolResult(messageOf(error), Date.now() - startedAt)
      }
      let reportPath: string | null = null
      try {
        reportPath = await reportWriter(report)
      } catch {
        reportPath = null
      }
      return toToolResult(report, reportPath, Date.now() - startedAt)
    },
  }
}

function startBackgroundJob({
  jobs,
  request,
  planInfo: _planInfo,
  proofRunner,
  reportWriter,
  exec,
  startedAt,
}: {
  jobs: JobsServiceLike
  request: ResolvedProofInput
  planInfo: unknown
  proofRunner: (input: unknown, options: ProofOptions) => Promise<ProofReport>
  reportWriter: (report: ProofReport) => Promise<string>
  exec?: ToolExecutionLike
  startedAt: number
}): string {
  const controller = new AbortController()
  const combinedSignal = exec?.signal ? AbortSignal.any([exec.signal, controller.signal]) : controller.signal
  const label = `StarkProof ${request.baseCommit.slice(0, 8)}..${request.candidateCommit.slice(0, 8)} (${request.tests.length} test selection${request.tests.length === 1 ? '' : 's'})`
  const spec = {
    kind: 'stark-proof',
    label,
    description: label,
    ...(exec?.callId !== undefined ? { toolCall: { callId: exec.callId, rootCallId: exec.callId } } : {}),
    run(job: { updateProgress?(line: string): void }) {
      job.updateProgress?.('Starting StarkProof')
      const done = (async () => {
        try {
          const report = await proofRunner(request, {
            signal: combinedSignal,
            progress: (line) => job.updateProgress?.(line),
          })
          let reportPath: string | null = null
          try {
            reportPath = await reportWriter(report)
          } catch {
            reportPath = null
          }
          const result = toToolResult(report, reportPath, Date.now() - startedAt)
          return {
            status: 'completed',
            exitCode: exitCodeForVerdict(report.verdict),
            result: JSON.stringify(result),
          }
        } catch (error) {
          return { status: 'failed', detail: redactText(messageOf(error)) }
        }
      })()
      return {
        cancel() {
          controller.abort()
        },
        done,
      }
    },
  }
  return String(jobs.start(spec))
}

import { presentationMeta as meta } from './presentation-meta.js'
export { RESULT_SCHEMA, BACKGROUND_SCHEMA, OUTPUT_SCHEMA, previewProof, meta as presentationMeta }
export type { ToolProofResult }
