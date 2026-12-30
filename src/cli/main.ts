import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { listAdapters } from '../adapters/index.js'
import { exitCodeForVerdict, InputError, validateProofInput } from '../core/contract.js'
import { runProof } from '../core/proof.js'
import { renderMutationMarkdown, runMutate } from '../core/mutate.js'
import {
  renderCtrf,
  renderJunit,
  renderReportJson,
  renderReportMarkdown,
  renderSarif,
  type ProofReport,
} from '../core/report.js'
import { runMcpServer } from '../mcp/server.js'
import { readFileSync } from 'node:fs'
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
                    [--out FILE] [--out-dir DIR] [--format json|markdown|ctrf|junit|sarif]
  stark-proof schema [--version 2]
  stark-proof explain REPORT.json
  stark-proof adapters
  stark-proof mutate --repo PATH --base FULL_HASH --candidate FULL_HASH --test PATH[#ID] ...
                     [--max-mutants N] [--time-budget-ms MS] [--format json|markdown]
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
                    [--out FILE] [--out-dir DIR] [--format json|markdown|ctrf|junit|sarif]

--test accepts "file.test.mjs" or "file.test.mjs#test name". --also-run adds pass-to-pass context selections.
Built-in profiles: node-test, pytest, vitest, jest, go-test (JUnit XML adapters).
Profiles are built-in adapter ids or a JSON file with { "adapter": "node-test", ... }.
Test code runs with your OS permissions; worktrees are not a sandbox.
`

export function renderReport(report: ProofReport, format: 'json' | 'markdown' | 'ctrf' | 'junit' | 'sarif'): string {
  if (format === 'markdown') return renderReportMarkdown(report)
  if (format === 'ctrf') return `${JSON.stringify(renderCtrf(report), null, 2)}\n`
  if (format === 'junit') return renderJunit(report)
  if (format === 'sarif') return renderSarif(report)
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
  process.stdout.write(
    renderReportMarkdown({
      ...report,
      warnings: Array.isArray(report.warnings) ? report.warnings : [],
      tests: Array.isArray(report.tests) ? report.tests : [],
      testOverlay:
        report.testOverlay && Array.isArray(report.testOverlay.files)
          ? report.testOverlay
          : { mode: 'candidate-to-base', files: [] },
      cleanup:
        report.cleanup && Array.isArray(report.cleanup.errors)
          ? report.cleanup
          : { worktreesRemoved: false, errors: [] },
    }),
  )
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

export function renderMutationReport(
  report: import('../core/mutate.js').MutationReport,
  format: 'json' | 'markdown',
): string {
  if (format === 'markdown') return renderMutationMarkdown(report)
  return `${JSON.stringify(report, null, 2)}\n`
}

async function mutate(args: readonly string[]): Promise<void> {
  let repoPath
  let baseCommit
  let candidateCommit
  const tests = []
  let maxMutants
  let timeBudgetMs
  let format = 'json'
  let profile
  let timeoutMs
  let repeats
  let dependencyPolicy
  let strictAssertions
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index]
    const next = () => {
      const value = args[index + 1]
      if (value === undefined) throw new UsageError(`Missing value for ${option}`)
      index += 1
      return value
    }
    switch (option) {
      case '--repo':
        repoPath = next()
        break
      case '--base':
        baseCommit = next()
        break
      case '--candidate':
        candidateCommit = next()
        break
      case '--test':
      case '--also-run': {
        const value = next()
        const hash = value.indexOf('#')
        if (hash === -1) tests.push({ file: value })
        else tests.push({ file: value.slice(0, hash), id: value.slice(hash + 1).trim() })
        break
      }
      case '--max-mutants':
        maxMutants = Number(next())
        break
      case '--time-budget-ms':
        timeBudgetMs = Number(next())
        break
      case '--format':
        format = next()
        break
      case '--profile':
        profile = next()
        break
      case '--timeout-ms':
        timeoutMs = Number(next())
        break
      case '--repeats':
        repeats = Number(next())
        break
      case '--dependency-policy':
        dependencyPolicy = next()
        break
      case '--strict-assertions':
        strictAssertions = true
        break
      default:
        throw new UsageError(`Unknown option for mutate: ${option}`)
    }
  }
  if (!repoPath || !baseCommit || !candidateCommit || tests.length === 0) {
    throw new UsageError('mutate requires --repo, --base, --candidate, and at least one --test.')
  }
  if (format !== 'json' && format !== 'markdown') throw new UsageError('mutate --format must be json or markdown.')
  const report = await runMutate(
    {
      repoPath,
      baseCommit,
      candidateCommit,
      tests,
      ...(profile !== undefined ? { profile } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(repeats !== undefined ? { repeats } : {}),
      ...(dependencyPolicy !== undefined ? { dependencyPolicy } : {}),
      ...(strictAssertions !== undefined ? { strictAssertions } : {}),
    },
    { maxMutants, timeBudgetMs },
  )
  process.stdout.write(renderMutationReport(report, format))
  if (report.cleanup.errors.length > 0) process.exitCode = 4
  else if (report.summary.survived > 0 || report.weakTests.length > 0) process.exitCode = 1
  else process.exitCode = 0
}

async function mcp(args: readonly string[]): Promise<void> {
  if (!args.includes('--allow-unattended')) {
    throw new UsageError('mcp requires --allow-unattended to confirm unattended execution without DSH approval.')
  }
  let version = '1.0.0'
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
    if (typeof pkg.version === 'string') version = pkg.version
  } catch {
    // Keep the fallback version when package.json is unavailable.
  }
  await runMcpServer({ version })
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
    if (first === 'mutate') {
      await mutate(argv.slice(1))
      return
    }
    if (first === 'mcp') {
      await mcp(argv.slice(1))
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
