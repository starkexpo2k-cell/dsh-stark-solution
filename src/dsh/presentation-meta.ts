const MAX_TOOL_CARD_BYTES = 8192

function truncateBytes(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8')
  if (buffer.length <= maxBytes) return text
  const suffix = '\n…[truncated]'
  const suffixBytes = Buffer.byteLength(suffix, 'utf8')
  if (maxBytes <= suffixBytes) return buffer.subarray(0, maxBytes).toString('utf8')
  return `${buffer.subarray(0, maxBytes - suffixBytes).toString('utf8')}${suffix}`
}

export function toolCard(value: unknown): string {
  try {
    if (!value || typeof value !== 'object') return 'StarkProof result unavailable.'
    const record = value as Record<string, unknown>
    if (record.kind === 'background' && typeof record.jobId === 'string') {
      return `StarkProof: background job ${record.jobId}`
    }
    const lines: string[] = [`StarkProof: ${String(record.verdict ?? 'unknown')}`]
    const reasons = Array.isArray(record.reasons) ? record.reasons as Array<Record<string, unknown>> : []
    for (const reason of reasons) lines.push(`- ${String(reason.code ?? '')}: ${String(reason.message ?? '')}`)
    const transitions = Array.isArray(record.transitions) ? record.transitions as Array<Record<string, unknown>> : []
    for (const entry of transitions) {
      lines.push(`- ${String(entry.file ?? '')}#${String(entry.id ?? '')}: ${String(entry.base ?? '')} -> ${String(entry.candidate ?? '')} (${String(entry.transition ?? '')})`)
    }
    if (typeof record.reportPath === 'string') lines.push(`Report: ${record.reportPath}`)
    lines.push('Only the selected tests are covered, not whole-patch correctness.')
    return truncateBytes(lines.join('\n'), MAX_TOOL_CARD_BYTES)
  } catch {
    return 'StarkProof result unavailable.'
  }
}

export const presentationMeta = Object.freeze({ toolCard, maxToolCardBytes: MAX_TOOL_CARD_BYTES })
