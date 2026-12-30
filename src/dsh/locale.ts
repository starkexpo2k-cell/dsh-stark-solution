import { readFileSync } from 'node:fs'

export interface LocaleStrings {
  locale: string
  toolName: string
  toolDescription?: string
  displayReason: string
  backgroundStarted: string
  resultUnavailable: string
  verdictLabel: string
  scopeReminder: string
  meta?: { title?: string; description?: string; detail?: string }
  verdicts?: Record<string, string>
}

const FALLBACK: LocaleStrings = {
  locale: 'en',
  toolName: 'stark_proof',
  displayReason: 'Allow StarkProof to run the selected tests in two temporary worktrees?',
  backgroundStarted: 'StarkProof started in background (job {{jobId}}). Read the job result for the verdict.',
  resultUnavailable: 'StarkProof result unavailable.',
  verdictLabel: 'StarkProof verdict: {{verdict}}',
  scopeReminder: 'This covers only the selected tests, not whole-patch correctness.',
}

function loadLocale(): LocaleStrings {
  try {
    const url = new URL('../../locale/en.json', import.meta.url)
    const parsed = JSON.parse(readFileSync(url, 'utf8')) as Partial<LocaleStrings>
    return { ...FALLBACK, ...parsed }
  } catch {
    return FALLBACK
  }
}

export const locale: LocaleStrings = loadLocale()

export function formatLocale(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)
}
