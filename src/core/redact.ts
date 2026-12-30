const STD_PATTERNS: Array<[RegExp, string]> = [
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED]'],
  [/github_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED]'],
  [/AKIA[0-9A-Z]{16}/g, '[REDACTED]'],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  [/(\/\/)[^\s/:@]+:[^\s/@]+@/g, '$1[REDACTED]@'],
  [
    /\b([A-Za-z0-9_.-]*(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|access[_-]?key|authorization)[A-Za-z0-9_.-]*)\s*([:=])\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,;]+)/gi,
    '$1$2[REDACTED]',
  ],
  [
    /\b(AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|AWS_SESSION_TOKEN)\s*=\s*\S+/g,
    '$1=[REDACTED]',
  ],
]

export function redactText(text: string): string {
  let result = text
  for (const [pattern, replacement] of STD_PATTERNS) {
    result = result.replace(pattern, replacement)
  }
  return result
}

export function boundUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  const buffer = Buffer.from(text, 'utf8')
  if (buffer.length <= maxBytes) return text
  const suffix = '...[truncated]'
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix))
  let end = budget
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) end -= 1
  return `${buffer.subarray(0, end).toString('utf8')}${suffix}`
}

export function redactExcerpt(text: string | undefined, maxBytes = 2048): string | undefined {
  if (text === undefined || text === '') return undefined
  return boundUtf8(redactText(text), maxBytes)
}

export function redactUrl(value: string | null | undefined): string | null {
  if (!value) return null
  const redacted = value.replace(/(\/\/)[^\s/:@]+:[^\s/@]+@/g, '$1[REDACTED]@')
  return redactText(redacted)
}

export function redactDeep(value: unknown): unknown {
  if (typeof value === 'string') return redactText(value)
  if (Array.isArray(value)) return value.map((item) => redactDeep(item))
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (/(secret|token|password|api[_-]?key|private[_-]?key)/i.test(key) && typeof entry === 'string') {
        result[key] = '[REDACTED]'
      } else {
        result[key] = redactDeep(entry)
      }
    }
    return result
  }
  return value
}
