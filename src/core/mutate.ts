import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildProofPlan } from './proof.js'
import { classifyChange } from './change.js'
import { TOOL_VERSION, validateProofInput } from './contract.js'
import { ProfileError, RunnerMissingError } from './errors.js'
import { executeSide } from './execution.js'
import { listChangedFiles, readBlobAtCommit } from '../git/revisions.js'
import { createProofWorktrees } from '../git/worktrees.js'
import { runProcess } from '../git/process.js'
import { redactText } from './redact.js'
import type { ResolvedProofInput, RunResult, TestSelection } from './types.js'

export type MutantStatus =
  'Killed' | 'Survived' | 'NoCoverage' | 'Timeout' | 'CompileError' | 'Invalid' | 'RuntimeError' | 'Ignored'

export interface MutantOperator {
  id: string
  pattern: RegExp
  replacement: string | ((match: string, ...groups: string[]) => string)
}

export const JS_OPERATORS: readonly MutantOperator[] = [
  { id: 'equality-negate-strict', pattern: /===/g, replacement: '!==' },
  { id: 'equality-negate-strict-reverse', pattern: /!==/g, replacement: '===' },
  { id: 'equality-negate', pattern: /==(?!=)/g, replacement: '!=' },
  { id: 'inequality-negate', pattern: /!=(?!=)/g, replacement: '==' },
  { id: 'boundary-inclusive', pattern: /<=/g, replacement: '<' },
  { id: 'boundary-inclusive-reverse', pattern: />=/g, replacement: '>' },
  { id: 'boundary-less', pattern: /<(?![=<])/g, replacement: '<=' },
  { id: 'boundary-greater', pattern: />(?![=>])/g, replacement: '>=' },
  { id: 'arithmetic-add', pattern: / \+ /g, replacement: ' - ' },
  { id: 'arithmetic-subtract', pattern: / - /g, replacement: ' + ' },
  { id: 'boolean-flip-true', pattern: /\btrue\b/g, replacement: 'false' },
  { id: 'boolean-flip-false', pattern: /\bfalse\b/g, replacement: 'true' },
  {
    id: 'return-value-boolean',
    pattern: /\breturn\s+(true|false)\b/g,
    replacement: (_match, value) => `return ${value === 'true' ? 'false' : 'true'}`,
  },
  {
    id: 'string-literal',
    pattern: /(['"])([^'"\n]{1,40})\1/g,
    replacement: (_match, quote, body) => `${quote}${body}_mutant${quote}`,
  },
  {
    id: 'drop-call',
    pattern: /^(\s*)([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\([^;{}\n]*\))\s*;?\s*$/g,
    replacement: (_match, indent) => `${indent}void 0;`,
  },
]

export const PYTHON_OPERATORS: readonly MutantOperator[] = [
  { id: 'equality-negate', pattern: /==/g, replacement: '!=' },
  { id: 'equality-negate-reverse', pattern: /!=/g, replacement: '==' },
  { id: 'boundary-inclusive', pattern: /<=/g, replacement: '<' },
  { id: 'boundary-inclusive-reverse', pattern: />=/g, replacement: '>' },
  { id: 'boundary-less', pattern: /<(?![=<])/g, replacement: '<=' },
  { id: 'boundary-greater', pattern: />(?![=>])/g, replacement: '>=' },
  { id: 'arithmetic-add', pattern: / \+ /g, replacement: ' - ' },
  { id: 'arithmetic-subtract', pattern: / - /g, replacement: ' + ' },
  { id: 'boolean-flip-true', pattern: /\bTrue\b/g, replacement: 'False' },
  { id: 'boolean-flip-false', pattern: /\bFalse\b/g, replacement: 'True' },
  { id: 'return-value', pattern: /^(\s*)return\s+.+$/g, replacement: (_match, indent) => `${indent}return None` },
  {
    id: 'string-literal',
    pattern: /(['"])([^'"\n]{1,40})\1/g,
    replacement: (_match, quote, body) => `${quote}${body}_mutant${quote}`,
  },
  {
    id: 'drop-call',
    pattern: /^(\s*)([A-Za-z_][\w.]*\([^)\n]*\))\s*$/g,
    replacement: (_match, indent) => `${indent}pass`,
  },
]

const JS_FILE = /\.(mjs|cjs|js|jsx|ts|tsx)$/i
const PYTHON_FILE = /\.py$/i

export function operatorsForFile(file: string): readonly MutantOperator[] | null {
  if (JS_FILE.test(file)) return JS_OPERATORS
  if (PYTHON_FILE.test(file)) return PYTHON_OPERATORS
  return null
}

export interface MutantRow {
  id: string
  file: string
  line: number
  operator: string
  before: string
  after: string
  status: MutantStatus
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

interface MutantSpec {
  file: string
  line: number
  operator: string
  before: string
  after: string
  patch?: string
}

function candidateLines(content: string): string[] {
  return content.split('\n')
}

function applyOperatorLine(line: string, operator: MutantOperator): string | null {
  operator.pattern.lastIndex = 0
  if (!operator.pattern.test(line)) return null
  operator.pattern.lastIndex = 0
  const mutated =
    typeof operator.replacement === 'function'
      ? line.replace(operator.pattern, operator.replacement)
      : line.replace(operator.pattern, operator.replacement)
  return mutated === line ? null : mutated
}

export function buildMutants(file: string, content: string, maxMutants: number): MutantSpec[] {
  const operators = operatorsForFile(file)
  if (!operators) return []
  const lines = candidateLines(content)
  const rows: MutantSpec[] = []
  const seen = new Set<string>()
  for (let index = 0; index < lines.length && rows.length < maxMutants; index += 1) {
    const original = lines[index] ?? ''
    const trimmed = original.trim()
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('#')) continue
    for (const operator of operators) {
      const mutated = applyOperatorLine(original, operator)
      if (mutated === null) continue
      const key = `${index}\u0000${operator.id}\u0000${mutated}`
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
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

export async function buildHunkMutants(
  repoRoot: string,
  baseCommit: string,
  candidateCommit: string,
  files: readonly string[],
  maxMutants: number,
  signal?: AbortSignal,
): Promise<MutantSpec[]> {
  const rows: MutantSpec[] = []
  for (const file of files) {
    if (rows.length >= maxMutants) break
    if (!operatorsForFile(file)) continue
    const diff = await runProcess(
      'git',
      [
        '-C',
        repoRoot,
        'diff',
        '--unified=0',
        '--no-color',
        '--no-ext-diff',
        `${baseCommit}..${candidateCommit}`,
        '--',
        file,
      ],
      { signal, timeoutMs: 30_000, maxOutputBytes: 4 * 1024 * 1024 },
    )
    if (diff.exitCode !== 0 || diff.stdout.trim() === '') continue
    const header: string[] = []
    let hunkLines: string[] = []
    let newStart = 1
    let before = ''
    const flush = () => {
      if (hunkLines.length === 0) return
      rows.push({
        file,
        line: newStart,
        operator: 'hunk-revert',
        before: before.slice(0, 200),
        after: 'revert hunk to base',
        patch: `${header.join('\n')}\n${hunkLines.join('\n')}\n`,
      })
      hunkLines = []
      before = ''
    }
    for (const line of diff.stdout.split('\n')) {
      if (line.startsWith('@@')) {
        flush()
        const match = /\+(\d+)/.exec(line)
        newStart = match ? Number(match[1]) : 1
        hunkLines = [line]
        continue
      }
      if (hunkLines.length > 0) {
        hunkLines.push(line)
        if (before === '' && line.startsWith('+')) before = line.slice(1).trim()
        continue
      }
      if (
        line.startsWith('diff --git') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('index ')
      ) {
        if (!line.startsWith('index ')) header.push(line)
      }
    }
    flush()
  }
  return rows.slice(0, maxMutants)
}

export function classifyMutantRun(run: RunResult): { status: MutantStatus; detail?: string } {
  const conditions = run.conditions
  if (run.cancelled || conditions.includes('cancelled')) return { status: 'Ignored', detail: 'cancelled' }
  if (run.timedOut || conditions.includes('timeout')) return { status: 'Timeout' }
  if (run.tests.some((test) => test.status === 'timeout')) return { status: 'Timeout' }
  if (conditions.includes('collection-error')) return { status: 'CompileError', detail: 'collection-error' }
  if (conditions.includes('output-limit')) return { status: 'RuntimeError', detail: 'output-limit' }
  const runtimeCondition = conditions.find((condition) =>
    [
      'unclassified',
      'runner-crash',
      'exit-code-mismatch',
      'in-run-retry',
      'setup-error',
      'dependency-missing',
    ].includes(condition),
  )
  if (runtimeCondition) return { status: 'RuntimeError', detail: runtimeCondition }
  if (run.tests.some((test) => test.status === 'failed' || test.status === 'errored')) return { status: 'Killed' }
  if (run.tests.some((test) => test.status === 'aborted')) return { status: 'RuntimeError', detail: 'aborted' }
  if (run.tests.length > 0 && run.tests.every((test) => test.status === 'passed')) return { status: 'Survived' }
  if (run.tests.length === 0 || run.tests.every((test) => test.status === 'not-run' || test.status === 'skipped')) {
    return { status: 'NoCoverage' }
  }
  return { status: 'Invalid' }
}

export async function runMutate(input: unknown, options: MutateOptions = {}): Promise<MutationReport> {
  const request: ResolvedProofInput = validateProofInput(input)
  const now = options.now ?? (() => new Date())
  const maxMutants = Math.max(1, Math.min(50, options.maxMutants ?? 10))
  const timeBudgetMs = Math.max(1000, Math.min(600_000, options.timeBudgetMs ?? 60_000))
  const started = Date.now()
  const report: MutationReport = {
    schemaVersion: 1,
    tool: { name: 'starkproof', version: options.version ?? TOOL_VERSION, component: 'mutate' },
    createdAt: now().toISOString(),
    repository: { root: request.repoPath },
    baseCommit: request.baseCommit,
    candidateCommit: request.candidateCommit,
    tests: request.tests.map((entry) =>
      entry.id === undefined ? { file: entry.file } : { file: entry.file, id: entry.id },
    ),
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
    const changed = await listChangedFiles(worktrees.repoRoot, worktrees.baseCommit, worktrees.candidateCommit, {
      signal: options.signal,
    })
    const change = classifyChange(changed, request.tests)
    const specs: MutantSpec[] = []
    if (change.production.length === 0) report.warnings.push('No production file changed; nothing to mutate.')
    const hunkRows = await buildHunkMutants(
      worktrees.repoRoot,
      worktrees.baseCommit,
      worktrees.candidateCommit,
      change.production,
      maxMutants,
      options.signal,
    )
    specs.push(...hunkRows)
    for (const file of change.production) {
      if (specs.length >= maxMutants) break
      if (!operatorsForFile(file)) continue
      const blob = await readBlobAtCommit(worktrees.repoRoot, worktrees.candidateCommit, file, {
        signal: options.signal,
      })
      if (blob === null) continue
      const rows = buildMutants(file, blob.toString('utf8'), maxMutants - specs.length)
      specs.push(...rows)
      if (rows.length === 0) report.warnings.push(`No supported mutation operator applied to ${file}.`)
    }
    const candidates = specs.slice(0, maxMutants).map((spec, index) => ({
      ...spec,
      id: `M${String(index + 1).padStart(2, '0')}`,
    }))

    const fullPath = (file: string) => join(worktrees.candidatePath, file)
    await mkdir(worktrees.logsDir, { recursive: true })
    for (const candidate of candidates) {
      if (options.signal?.aborted) {
        report.mutants.push({
          ...candidate,
          status: 'Ignored',
          detail: 'cancelled',
          durationMs: 0,
          patch: undefined,
        } as MutantRow)
        continue
      }
      if (Date.now() - started > timeBudgetMs) {
        report.mutants.push({
          ...candidate,
          status: 'Ignored',
          detail: 'time budget exceeded',
          durationMs: 0,
          patch: undefined,
        } as MutantRow)
        continue
      }
      const path = fullPath(candidate.file)
      const original = await readFile(path, 'utf8')
      const mutantStarted = Date.now()
      let row: MutantRow
      try {
        if (candidate.operator === 'hunk-revert' && candidate.patch) {
          const patchPath = join(worktrees.logsDir, `mutant-${candidate.id}.patch`)
          await writeFile(patchPath, candidate.patch, 'utf8')
          const applied = await runProcess(
            'git',
            ['-C', worktrees.candidatePath, 'apply', '-R', '--unidiff-zero', '--whitespace=nowarn', patchPath],
            {
              signal: options.signal,
              timeoutMs: 30_000,
            },
          )
          if (applied.exitCode !== 0) {
            report.mutants.push({
              file: candidate.file,
              line: candidate.line,
              operator: candidate.operator,
              before: candidate.before,
              after: candidate.after,
              id: candidate.id,
              status: 'Invalid',
              detail: redactText(applied.stderr.trim() || 'patch did not apply'),
              durationMs: Date.now() - mutantStarted,
            })
            continue
          }
        } else {
          const operator = operatorsForFile(candidate.file)?.find((entry) => entry.id === candidate.operator)
          if (!operator) {
            row = {
              ...candidate,
              patch: undefined,
              status: 'Invalid',
              detail: 'unknown operator',
              durationMs: 0,
            } as MutantRow
            report.mutants.push(row)
            continue
          }
          const lines = candidateLines(original)
          const lineIndex = candidate.line - 1
          const mutatedLine = applyOperatorLine(lines[lineIndex] ?? '', operator)
          if (mutatedLine === null) {
            row = {
              ...candidate,
              patch: undefined,
              status: 'Invalid',
              detail: 'operator no longer applies',
              durationMs: 0,
            } as MutantRow
            report.mutants.push(row)
            continue
          }
          lines[lineIndex] = mutatedLine
          await writeFile(path, lines.join('\n'))
        }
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
        const classified = classifyMutantRun(run)
        row = {
          ...candidate,
          patch: undefined,
          status: classified.status,
          durationMs: Date.now() - mutantStarted,
        } as MutantRow
        if (classified.detail !== undefined) row.detail = classified.detail
        if (classified.status === 'Survived') {
          for (const test of run.tests) {
            if (!report.weakTests.some((entry) => entry.file === test.file && entry.id === test.id)) {
              report.weakTests.push({ file: test.file, id: test.id })
            }
          }
        }
      } catch (error) {
        const detail =
          error instanceof RunnerMissingError ? error.message : error instanceof Error ? error.message : String(error)
        row = {
          ...candidate,
          patch: undefined,
          status: 'RuntimeError',
          detail: redactText(detail),
          durationMs: Date.now() - mutantStarted,
        } as MutantRow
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
  report.summary.killed = report.mutants.filter((row) => row.status === 'Killed').length
  report.summary.survived = report.mutants.filter((row) => row.status === 'Survived').length
  report.summary.inconclusive = report.mutants.filter(
    (row) => row.status !== 'Killed' && row.status !== 'Survived',
  ).length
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
    lines.push(
      `| ${row.id} | \`${row.file}\` | ${row.line} | \`${row.operator}\` | ${row.status}${row.detail ? ` (${row.detail})` : ''} |`,
    )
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
