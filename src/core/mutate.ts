import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildProofPlan } from './proof.js'
import { classifyChange } from './change.js'
import { validateProofInput } from './contract.js'
import { ProfileError, RunnerMissingError } from './errors.js'
import { executeSide } from './execution.js'
import { listChangedFiles, readBlobAtCommit } from '../git/revisions.js'
import { createProofWorktrees } from '../git/worktrees.js'
import { redactText } from './redact.js'
import type { ResolvedProofInput, TestSelection } from './types.js'

export interface MutantOperator {
  id: string
  pattern: RegExp
  replacement: string | ((match: string, ...groups: string[]) => string)
}

const OPERATORS: readonly MutantOperator[] = [
  { id: 'strict-equality-negate', pattern: /===/g, replacement: '!==' },
  { id: 'strict-inequality-negate', pattern: /!==/g, replacement: '===' },
  { id: 'boolean-flip-true', pattern: /\btrue\b/g, replacement: 'false' },
  { id: 'boolean-flip-false', pattern: /\bfalse\b/g, replacement: 'true' },
  { id: 'return-boolean', pattern: /\breturn\s+(true|false)\b/g, replacement: (_match, value) => `return ${value === 'true' ? 'false' : 'true'}` },
]

export interface MutantRow {
  id: string
  file: string
  line: number
  operator: string
  before: string
  after: string
  status: 'killed' | 'survived' | 'inconclusive'
  detail?: string
  durationMs: number
}

export interface MutationReport {
  schemaVersion: 1
  tool: { name: 'starkproof'; version: string; component: 'mutate' }
  createdAt: string
  repository: { root: string }
  baseCommit: string
  candidateCommit: string
  tests: TestSelection[]
  mutants: MutantRow[]
  summary: { total: number; killed: number; survived: number; inconclusive: number }
  weakTests: Array<{ file: string; id: string }>
  warnings: string[]
  cleanup: { worktreesRemoved: boolean; errors: string[] }
  note: string
}

export interface MutateOptions {
  maxMutants?: number
  timeBudgetMs?: number
  signal?: AbortSignal
  now?: () => Date
  version?: string
}

const MUTABLE = /\.(mjs|cjs|js)$/i

function candidateLines(content: string): string[] {
  return content.split('\n')
}

function buildMutants(file: string, content: string, maxMutants: number): Array<Omit<MutantRow, 'status' | 'durationMs' | 'detail'>> {
  const lines = candidateLines(content)
  const rows: Array<Omit<MutantRow, 'status' | 'durationMs' | 'detail'>> = []
  const seen = new Set<string>()
  for (let index = 0; index < lines.length && rows.length < maxMutants; index += 1) {
    const original = lines[index] ?? ''
    if (original.trim() === '' || original.trim().startsWith('//')) continue
    for (const operator of OPERATORS) {
      operator.pattern.lastIndex = 0
      if (!operator.pattern.test(original)) continue
      operator.pattern.lastIndex = 0
      let mutated: string
      if (typeof operator.replacement === 'function') {
        mutated = original.replace(operator.pattern, operator.replacement as (match: string, ...groups: string[]) => string)
      } else {
        mutated = original.replace(operator.pattern, operator.replacement)
      }
      if (mutated === original) continue
      const key = `${index}\u0000${operator.id}\u0000${mutated}`
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
        id: `M${String(rows.length + 1).padStart(2, '0')}`,
        file,
        line: index + 1,
        operator: operator.id,
        before: original.trim().slice(0, 200),
        after: mutated.trim().slice(0, 200),
      })
      if (rows.length >= maxMutants) break
    }
  }
  return rows
}

export async function runMutate(input: unknown, options: MutateOptions = {}): Promise<MutationReport> {
  const request: ResolvedProofInput = validateProofInput(input)
  const now = options.now ?? (() => new Date())
  const maxMutants = Math.max(1, Math.min(50, options.maxMutants ?? 10))
  const timeBudgetMs = Math.max(1000, Math.min(600_000, options.timeBudgetMs ?? 60_000))
  const started = Date.now()
  const report: MutationReport = {
    schemaVersion: 1,
    tool: { name: 'starkproof', version: options.version ?? '0.5.0', component: 'mutate' },
    createdAt: now().toISOString(),
    repository: { root: request.repoPath },
    baseCommit: request.baseCommit,
    candidateCommit: request.candidateCommit,
    tests: request.tests.map((entry) => (entry.id === undefined ? { file: entry.file } : { file: entry.file, id: entry.id })),
    mutants: [],
    summary: { total: 0, killed: 0, survived: 0, inconclusive: 0 },
    weakTests: [],
    warnings: [],
    cleanup: { worktreesRemoved: false, errors: [] },
    note: 'Mutation results audit test strength only. They never change the P0 StarkProof verdict.',
  }

  let planInfo
  try {
    planInfo = await buildProofPlan(request)
  } catch (error) {
    if (error instanceof ProfileError) {
      report.warnings.push(redactText(error.message))
      return report
    }
    throw error
  }
  const { adapter, profile, plans } = planInfo
  report.repository.root = request.repoPath

  let worktrees
  try {
    worktrees = await createProofWorktrees({
      repoPath: request.repoPath,
      baseCommit: request.baseCommit,
      candidateCommit: request.candidateCommit,
      signal: options.signal,
    })
  } catch (error) {
    report.cleanup.errors.push(redactText(error instanceof Error ? error.message : String(error)))
    return report
  }

  try {
    const changed = await listChangedFiles(worktrees.repoRoot, worktrees.baseCommit, worktrees.candidateCommit, { signal: options.signal })
    const change = classifyChange(changed, request.tests)
    const candidates: Array<Omit<MutantRow, 'status' | 'durationMs' | 'detail'>> = []
    for (const file of change.production) {
      if (!MUTABLE.test(file) || candidates.length >= maxMutants) continue
      const blob = await readBlobAtCommit(worktrees.repoRoot, worktrees.candidateCommit, file, { signal: options.signal })
      if (blob === null) continue
      const remaining = maxMutants - candidates.length
      const rows = buildMutants(file, blob.toString('utf8'), remaining)
      for (const row of rows) candidates.push({ ...row, id: `M${String(candidates.length + 1).padStart(2, '0')}` })
      if (rows.length === 0) report.warnings.push(`No supported mutation operator applied to ${file}.`)
    }
    if (change.production.length === 0) report.warnings.push('No production file changed; nothing to mutate.')

    const fullPath = (file: string) => join(worktrees.candidatePath, file)
    for (const candidate of candidates) {
      if (options.signal?.aborted) {
        report.mutants.push({ ...candidate, status: 'inconclusive', detail: 'cancelled', durationMs: 0 })
        continue
      }
      if (Date.now() - started > timeBudgetMs) {
        report.mutants.push({ ...candidate, status: 'inconclusive', detail: 'time budget exceeded', durationMs: 0 })
        continue
      }
      const path = fullPath(candidate.file)
      const original = await readFile(path, 'utf8')
      const lines = candidateLines(original)
      const lineIndex = candidate.line - 1
      const currentLine = lines[lineIndex] ?? ''
      const operator = OPERATORS.find((entry) => entry.id === candidate.operator)
      if (!operator) {
        report.mutants.push({ ...candidate, status: 'inconclusive', detail: 'unknown operator', durationMs: 0 })
        continue
      }
      const mutatedLine = typeof operator.replacement === 'function'
        ? currentLine.replace(operator.pattern, operator.replacement as (match: string, ...groups: string[]) => string)
        : (operator.pattern.lastIndex = 0, currentLine.replace(operator.pattern, operator.replacement))
      lines[lineIndex] = mutatedLine
      const mutantStarted = Date.now()
      let row: MutantRow
      try {
        await writeFile(path, lines.join('\n'))
        const run = await executeSide({
          worktreePath: worktrees.candidatePath,
          selection: request.tests,
          adapter,
          profile,
          plans,
          logsDir: worktrees.logsDir,
          side: 'candidate',
          signal: options.signal,
          timeoutMs: request.timeoutMs,
        })
        const durationMs = Date.now() - mutantStarted
        if (run.conditions.length > 0 || run.timedOut || run.cancelled || run.outputLimited) {
          row = { ...candidate, status: 'inconclusive', detail: run.conditions.join(', ') || 'runner condition', durationMs }
        } else if (run.tests.some((test) => test.status === 'failed' || test.status === 'errored')) {
          row = { ...candidate, status: 'killed', durationMs }
        } else if (run.tests.length > 0 && run.tests.every((test) => test.status === 'passed')) {
          row = { ...candidate, status: 'survived', durationMs }
          for (const test of run.tests) {
            if (!report.weakTests.some((entry) => entry.file === test.file && entry.id === test.id)) {
              report.weakTests.push({ file: test.file, id: test.id })
            }
          }
        } else {
          row = { ...candidate, status: 'inconclusive', detail: 'selected tests did not all run', durationMs }
        }
      } catch (error) {
        const detail = error instanceof RunnerMissingError ? error.message : (error instanceof Error ? error.message : String(error))
        row = { ...candidate, status: 'inconclusive', detail: redactText(detail), durationMs: Date.now() - mutantStarted }
      } finally {
        await writeFile(path, original).catch(() => {})
      }
      report.mutants.push(row)
    }
  } finally {
    try {
      await worktrees.cleanup()
      report.cleanup.worktreesRemoved = true
    } catch (error) {
      report.cleanup.worktreesRemoved = false
      report.cleanup.errors.push(redactText(error instanceof Error ? error.message : String(error)))
    }
  }

  report.summary.total = report.mutants.length
  report.summary.killed = report.mutants.filter((row) => row.status === 'killed').length
  report.summary.survived = report.mutants.filter((row) => row.status === 'survived').length
  report.summary.inconclusive = report.mutants.filter((row) => row.status === 'inconclusive').length
  return report
}

export function renderMutationMarkdown(report: MutationReport): string {
  const lines = [
    '# StarkProof mutation report',
    '',
    `Base: \`${report.baseCommit}\``,
    `Candidate: \`${report.candidateCommit}\``,
    '',
    `Mutants: ${report.summary.total} total, ${report.summary.killed} killed, ${report.summary.survived} survived, ${report.summary.inconclusive} inconclusive.`,
    '',
    '| ID | File | Line | Operator | Status |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const row of report.mutants) {
    lines.push(`| ${row.id} | \`${row.file}\` | ${row.line} | \`${row.operator}\` | ${row.status}${row.detail ? ` (${row.detail})` : ''} |`)
  }
  if (report.weakTests.length > 0) {
    lines.push('', 'Weak tests (selected tests that still passed on a surviving mutant):')
    for (const test of report.weakTests) lines.push(`- \`${test.file}#${test.id}\``)
  }
  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:', ...report.warnings.map((warning) => `- ${warning}`))
  }
  lines.push('', report.note, '')
  return lines.join('\n')
}
