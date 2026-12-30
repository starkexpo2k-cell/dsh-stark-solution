import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { listAdapters } from '../adapters/index.js'
import { exitCodeForVerdict, InputError, validateProofInput } from '../core/contract.js'
import { runProof } from '../core/proof.js'
import { renderCtrf, renderJunit, renderReportJson, renderReportMarkdown, type ProofReport } from '../core/report.js'
import { readSchemaText } from '../core/schema.js'
import { writeReportToDirectory } from '../core/writer.js'
import { assertKnownCliInput, effectiveFormat, mergeProveArgsWithConfig, parseProveArgs, UsageError } from './args.js'
import { loadConfig } from './config.js'

export const HELP = `stark-proof - local regression proof CLI

Usage:
  stark-proof prove --repo PATH --base FULL_HASH --candidate FULL_HASH --test PATH[#ID] ...
                    [--profile ID|FILE] [--dependency-policy none|link-primary|approved-setup]
                    [--repeats 1-5] [--timeout-ms MILLISECONDS] [--strict-assertions]
                    [--control-run] [--isolation-check] [--keep-logs]
                    [--out FILE] [--out-dir DIR] [--format json|markdown|ctrf|junit]
  stark-proof schema [--version 2]
  stark-proof explain REPORT.json
  stark-proof adapters
  stark-proof mutate --repo PATH --base FULL_HASH --candidate FULL_HASH --test PATH[#ID] ...
                     [--max-mutants N] [--time-budget-ms MS] [--format json|markdown|sarif]
  stark-proof mcp --allow-unattended

The short form (without "prove") is accepted for compatibility.
Exit codes: 0 verified, 1 not_verified, 2 inconclusive, 3 blocked, 4 error, 64 usage.
Reports cover only the selected tests on the two listed commits, never whole-patch correctness.
`

const PROVE_HELP = `Usage:
  stark-proof prove --repo PATH --base FULL_HASH --candidate FULL_HASH --test PATH[#ID] ...
                    [--profile ID|FILE] [--dependency-policy none|link-primary|approved-setup]
                    [--repeats 1-5] [--timeout-ms MILLISECONDS] [--strict-assertions]
                    [--control-run] [--isolation-check] [--keep-logs]
                    [--out FILE] [--out-dir DIR] [--format json|markdown|ctrf|junit]

--test accepts "file.test.mjs" or "file.test.mjs#test name". --also-run adds pass-to-pass context selections.
Built-in profiles: node-test, pytest, vitest, jest, go-test (JUnit XML adapters).
Profiles are built-in adapter ids or a JSON file with { "adapter": "node-test", ... }.
Test code runs with your OS permissions; worktrees are not a sandbox.
`

export function renderReport(report: ProofReport, format: 'json' | 'markdown' | 'ctrf' | 'junit'): string {
  if (format === 'markdown') return renderReportMarkdown(report)
  if (format === 'ctrf') return `${JSON.stringify(renderCtrf(report), null, 2)}\n`
  if (format === 'junit') return renderJunit(report)
  return renderReportJson(report)
}

async function prove(args: readonly string[]): Promise<void> {
  const parsed = parseProveArgs(args)
  if (parsed.help) {
    process.stdout.write(PROVE_HELP)
    return
  }
  assertKnownCliInput({
    repoPath: parsed.repoPath,
    baseCommit: parsed.baseCommit,
    candidateCommit: parsed.candidateCommit,
    tests: parsed.tests,
  })
  const config = await loadConfig(parsed.repoPath)
  const request = mergeProveArgsWithConfig(parsed, config)
  const resolved = validateProofInput(request)
  const report = await runProof(resolved)
  const format = effectiveFormat(parsed, config)
  const rendered = renderReport(report, format)
  process.stdout.write(rendered)

  if (parsed.out !== undefined) {
    const target = resolve(parsed.out)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, rendered, 'utf8')
  }
  const outDir = parsed.outDir ?? (parsed.out === undefined ? config.outDir : undefined)
  if (outDir !== undefined && (format === 'json' || format === 'markdown')) {
    await writeReportToDirectory(report, resolve(outDir), format)
  }
  process.exitCode = exitCodeForVerdict(report.verdict)
}

async function explain(args: readonly string[]): Promise<void> {
  const target = args[0]
  if (!target || target.startsWith('-')) throw new UsageError('Usage: stark-proof explain <report.json>')
  let report: ProofReport
  try {
    report = JSON.parse(await readFile(resolve(target), 'utf8')) as ProofReport
  } catch (error) {
    throw new UsageError(`Could not read a JSON report at ${target}: ${(error as Error).message}`)
  }
  if (!report || typeof report !== 'object' || typeof report.verdict !== 'string' || !Array.isArray(report.reasons)) {
    throw new UsageError('The file does not look like a StarkProof report.')
  }
  process.stdout.write(renderReportMarkdown({
    ...report,
    warnings: Array.isArray(report.warnings) ? report.warnings : [],
    tests: Array.isArray(report.tests) ? report.tests : [],
    testOverlay: report.testOverlay && Array.isArray(report.testOverlay.files)
      ? report.testOverlay
      : { mode: 'candidate-to-base', files: [] },
    cleanup: report.cleanup && Array.isArray(report.cleanup.errors)
      ? report.cleanup
      : { worktreesRemoved: false, errors: [] },
  }))
}

async function schema(args: readonly string[]): Promise<void> {
  let version = '2'
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--version') {
      version = args[index + 1] ?? ''
      index += 1
    } else {
      throw new UsageError(`Unknown option for schema: ${args[index]}`)
    }
  }
  if (version !== '2') throw new UsageError('Only schema version 2 is available.')
  process.stdout.write(await readSchemaText())
}

function adapters(): void {
  const lines = ['Available adapters:']
  for (const adapter of listAdapters()) {
    lines.push(`- ${adapter.id} (profiles: ${adapter.builtInProfiles.join(', ')})`)
    lines.push(`  runner: ${adapter.runner.name}`)
    lines.push(`  validated ranges: ${adapter.runner.ranges.join(', ')}`)
  }
  process.stdout.write(`${lines.join('\n')}\n`)
}

export async function main(argv: readonly string[]): Promise<void> {
  try {
    const first = argv[0]
    if (first === undefined || first === '--help' || first === '-h') {
      process.stdout.write(HELP)
      return
    }
    if (first === 'prove') {
      await prove(argv.slice(1))
      return
    }
    if (first === 'schema') {
      await schema(argv.slice(1))
      return
    }
    if (first === 'explain') {
      await explain(argv.slice(1))
      return
    }
    if (first === 'adapters') {
      adapters()
      return
    }
    if (first.startsWith('-')) {
      await prove(argv)
      return
    }
    throw new UsageError(`Unknown command: ${first}`)
  } catch (error) {
    if (error instanceof UsageError || error instanceof InputError) {
      process.stderr.write(`stark-proof: ${error.message}\n`)
      process.exitCode = 64
      return
    }
    process.stderr.write(`stark-proof: ${(error as Error).message}\n`)
    process.exitCode = 4
  }
}
