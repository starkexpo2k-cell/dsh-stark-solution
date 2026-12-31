import { appendFileSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'

interface ReporterError {
  failureType?: string | null
  errorName?: string | null
  errorCode?: string | null
  causeName?: string | null
  causeCode?: string | null
  message?: string | null
  stack?: string | null
}

function shorten(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  return value.length > limit ? `${value.slice(0, limit)}...[truncated]` : value
}

function serializeError(error: unknown): ReporterError {
  if (!error || typeof error !== 'object') return {}
  const record = error as Record<string, unknown>
  const cause = record.cause && typeof record.cause === 'object' ? (record.cause as Record<string, unknown>) : undefined
  const causeName = typeof cause?.name === 'string' ? cause.name : undefined
  const errorName = typeof record.name === 'string' ? record.name : undefined
  const causeCode = typeof cause?.code === 'string' ? cause.code : undefined
  const errorCode = typeof record.code === 'string' ? record.code : undefined
  const messageValue = cause?.message ?? record.message ?? record
  return {
    failureType: typeof record.failureType === 'string' ? record.failureType : null,
    errorName: errorName ?? null,
    errorCode: errorCode ?? null,
    causeName: causeName ?? null,
    causeCode: causeCode ?? null,
    message: shorten(String(messageValue ?? ''), 4096),
    stack: shorten(String(cause?.stack ?? record.stack ?? ''), 4096),
  }
}

function relativeFile(cwd: string, file: unknown): string {
  if (typeof file !== 'string' || file === '') return ''
  return relative(cwd, file).split(sep).join('/')
}

function normalizedTestName(cwd: string, name: string): string {
  const path = isAbsolute(name) ? relative(cwd, name) : name
  return path
    .split(sep)
    .join('/')
    .replace(/^(\.\/)+/, '')
}

// eslint-disable-next-line require-yield
export default async function* reporter(source: AsyncIterable<unknown>): AsyncGenerator<void> {
  const target = process.env.STARK_NODE_TEST_REPORT
  if (!target) return
  const cwd = process.cwd()
  const write = (payload: Record<string, unknown>): void => {
    try {
      appendFileSync(target, `${JSON.stringify(payload)}\n`)
    } catch {
      // Reporter failures must never crash the test run.
    }
  }

  for await (const rawEvent of source) {
    try {
      if (!rawEvent || typeof rawEvent !== 'object') continue
      const event = rawEvent as { type?: string; data?: Record<string, unknown> }
      const data = event.data ?? {}
      const type = event.type
      if (type === 'test:pass' || type === 'test:fail') {
        const details = (data.details ?? {}) as Record<string, unknown>
        const file = relativeFile(cwd, data.file)
        const name = typeof data.name === 'string' ? data.name : ''
        const status = type === 'test:fail' ? 'fail' : 'pass'
        const normalizedName = normalizedTestName(cwd, name)
        const fileLevel =
          type === 'test:fail' &&
          data.nesting === 0 &&
          file !== '' &&
          (normalizedName === file || normalizedName === file.replace(/\.[^.]+$/, ''))
        if (fileLevel) {
          write({
            event: 'collection-error',
            file,
            name,
            ...serializeError(details.error),
          })
          continue
        }
        if (details.type === 'suite') continue
        write({
          event: 'test',
          status,
          name,
          classname: typeof data.classname === 'string' ? data.classname : null,
          file,
          nesting: typeof data.nesting === 'number' ? data.nesting : 0,
          skip: data.skip === undefined ? null : data.skip,
          todo: data.todo === undefined ? null : data.todo,
          durationMs:
            typeof details.duration_ms === 'number'
              ? details.duration_ms
              : typeof details.duration === 'number'
                ? details.duration
                : null,
          ...serializeError(details.error),
        })
      } else if (type === 'test:stderr' || type === 'test:stdout') {
        if (typeof data.message === 'string' && data.message.length > 0) {
          write({
            event: 'output',
            file: relativeFile(cwd, data.file ?? data.entryFile),
            channel: type === 'test:stderr' ? 'stderr' : 'stdout',
            message: shorten(data.message, 8192),
          })
        }
      } else if (type === 'test:summary') {
        write({
          event: 'summary',
          file: relativeFile(cwd, data.file),
          counts: data.counts ?? null,
          success: data.success === true,
          durationMs: typeof data.duration_ms === 'number' ? data.duration_ms : null,
        })
      } else if (type === 'test:diagnostic') {
        if (typeof data.message === 'string') {
          write({ event: 'diagnostic', file: relativeFile(cwd, data.file), message: shorten(data.message, 4096) })
        }
      }
    } catch {
      // Ignore malformed events; the adapter treats missing evidence as inconclusive.
    }
  }
}
