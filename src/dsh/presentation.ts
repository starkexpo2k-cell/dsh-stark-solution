import { redactText } from '../core/redact.js'
import { reasonMessage, type ReasonCode } from '../core/reasons.js'
import type { ProofReport, SideReport } from '../core/report.js'
import type { Verdict } from '../core/types.js'

export interface ToolTransitionResult {
  file: string
  id: string
  base: string
  candidate: string
  transition: string
  failureKind?: string
}

export interface ToolProofResult {
  verdict: Verdict
  reasons: Array<{ code: string; message: string }>
  transitions: ToolTransitionResult[]
  reportPath: string | null
  durationMs: number
  warnings: string[]
}

export interface BackgroundResult {
  kind: 'background'
  jobId: string
}

export type StarkToolResult = ToolProofResult | BackgroundResult

export const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'reasons', 'transitions', 'reportPath', 'durationMs', 'warnings'],
  properties: {
    verdict: {
      type: 'string',
      enum: ['verified', 'not_verified', 'inconclusive', 'blocked', 'error'],
      description: 'Fail-closed verdict for the selected tests only.',
    },
    reasons: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'message'],
        properties: {
          code: { type: 'string' },
          message: { type: 'string' },
        },
      },
    },
    transitions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file', 'id', 'base', 'candidate', 'transition'],
        properties: {
          file: { type: 'string' },
          id: { type: 'string' },
          base: { type: 'string' },
          candidate: { type: 'string' },
          transition: { type: 'string' },
          failureKind: { type: 'string' },
        },
      },
    },
    reportPath: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    durationMs: { type: 'number' },
    warnings: { type: 'array', items: { type: 'string' } },
  },
} as const

export const BACKGROUND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'jobId'],
  properties: {
    kind: { type: 'string', enum: ['background'], description: 'Result kind for a background job start.' },
    jobId: { type: 'string' },
  },
} as const

export const OUTPUT_SCHEMA = {
  oneOf: [RESULT_SCHEMA, BACKGROUND_SCHEMA],
} as const

function describeSide(side: SideReport): string {
  if (side.failureKind) return `${side.status} (${side.failureKind})`
  return side.status
}

export function toToolResult(
  report: ProofReport,
  reportPath: string | null,
  durationMs?: number,
): ToolProofResult {
  const computedDuration = durationMs
    ?? ((report.runs.base?.durationMs ?? 0) + (report.runs.candidate?.durationMs ?? 0))
  return {
    verdict: report.verdict,
    reasons: report.reasons.map((reason) => ({
      code: reason.code,
      message: redactText(reason.message),
    })),
    transitions: report.tests.map((test) => {
      const transition: ToolTransitionResult = {
        file: test.file,
        id: test.id,
        base: describeSide(test.base),
        candidate: describeSide(test.candidate),
        transition: test.transition,
      }
      if (test.base.failureKind) transition.failureKind = test.base.failureKind
      return transition
    }),
    reportPath,
    durationMs: Math.max(0, Math.round(computedDuration)),
    warnings: [...report.warnings],
  }
}

export function blockedToolResult(
  code: ReasonCode,
  detail?: string,
  durationMs = 0,
): ToolProofResult {
  return {
    verdict: 'blocked',
    reasons: [{ code, message: redactText(reasonMessage(code, detail)) }],
    transitions: [],
    reportPath: null,
    durationMs: Math.max(0, Math.round(durationMs)),
    warnings: [],
  }
}

export function errorToolResult(detail?: string, durationMs = 0): ToolProofResult {
  return {
    verdict: 'error',
    reasons: [{ code: 'internal-error', message: redactText(reasonMessage('internal-error', detail)) }],
    transitions: [],
    reportPath: null,
    durationMs: Math.max(0, Math.round(durationMs)),
    warnings: [],
  }
}

export function renderToolResult(_args: unknown, value: unknown): Array<{ type: 'text'; text: string }> {
  try {
    if (!value || typeof value !== 'object') {
      return [{ type: 'text', text: 'StarkProof result unavailable.' }]
    }
    const record = value as Record<string, unknown>
    if (record.kind === 'background' && typeof record.jobId === 'string') {
      return [{ type: 'text', text: `StarkProof started in background (job ${record.jobId}). Read the job result for the verdict.` }]
    }
    if (typeof record.verdict !== 'string') {
      return [{ type: 'text', text: 'StarkProof result unavailable.' }]
    }
    const lines: string[] = [`StarkProof verdict: ${record.verdict}`]
    const reasons = Array.isArray(record.reasons) ? record.reasons as Array<Record<string, unknown>> : []
    for (const reason of reasons) {
      lines.push(`- ${String(reason.code ?? '')}: ${String(reason.message ?? '')}`)
    }
    const transitions = Array.isArray(record.transitions) ? record.transitions as Array<Record<string, unknown>> : []
    if (transitions.length > 0) {
      lines.push('')
      lines.push('Selected tests:')
      for (const entry of transitions) {
        lines.push(`- ${String(entry.file ?? '')}#${String(entry.id ?? '')}: ${String(entry.base ?? '')} -> ${String(entry.candidate ?? '')} (${String(entry.transition ?? '')})`)
      }
    }
    const warnings = Array.isArray(record.warnings) ? record.warnings as unknown[] : []
    if (warnings.length > 0) {
      lines.push('')
      lines.push(`Warnings: ${warnings.map(String).join(', ')}`)
    }
    if (typeof record.reportPath === 'string') {
      lines.push('')
      lines.push(`Report: ${record.reportPath}`)
    }
    lines.push('')
    lines.push('This covers only the selected tests, not whole-patch correctness.')
    return [{ type: 'text', text: lines.join('\n') }]
  } catch {
    return [{ type: 'text', text: 'StarkProof result unavailable.' }]
  }
}
