#!/usr/bin/env node
import { runProof } from '../src/proof.mjs'
import { renderReportJson, renderReportMarkdown } from '../src/report.mjs'

const HELP = `Usage:
  stark-proof --repo PATH --base FULL_HASH --candidate FULL_HASH --test PATH [--test PATH ...]
             [--timeout-ms MILLISECONDS] [--format json|markdown]

Runs the explicitly selected Node.js tests on both detached commits.
`

async function main(args) {
  const options = parseArguments(args)
  if (options.help) {
    process.stdout.write(HELP)
    return
  }

  const report = await runProof(options.request)
  process.stdout.write(
    options.format === 'markdown' ? renderReportMarkdown(report) : renderReportJson(report),
  )
  process.exitCode = exitCodeFor(report.verdict)
}

function parseArguments(args) {
  const values = {
    tests: [],
    format: 'json',
    timeoutMs: 120_000,
    help: false,
  }
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index]
    if (option === '--help' || option === '-h') {
      values.help = true
      continue
    }
    if (!['--repo', '--base', '--candidate', '--test', '--timeout-ms', '--format'].includes(option)) {
      throw new Error(`Unknown option: ${option}`)
    }
    const value = args[index + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Missing value for ${option}`)
    }
    index += 1
    if (option === '--test') values.tests.push(value)
    else if (option === '--timeout-ms') values.timeoutMs = Number(value)
    else if (option === '--format') values.format = value
    else if (option === '--repo') values.repoPath = value
    else if (option === '--base') values.baseCommit = value
    else values.candidateCommit = value
  }

  if (values.help) return { help: true }
  if (values.format !== 'json' && values.format !== 'markdown') {
    throw new Error('--format must be json or markdown.')
  }
  return {
    help: false,
    format: values.format,
    request: {
      repoPath: values.repoPath,
      baseCommit: values.baseCommit,
      candidateCommit: values.candidateCommit,
      testFiles: values.tests,
      timeoutMs: values.timeoutMs,
    },
  }
}

function exitCodeFor(verdict) {
  if (verdict === 'verified') return 0
  if (verdict === 'not_verified') return 1
  if (verdict === 'inconclusive') return 2
  return 3
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`stark-proof: ${error.message}\n`)
  process.exitCode = 3
})
