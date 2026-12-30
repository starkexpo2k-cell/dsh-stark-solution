import { InputError } from '../core/contract.js'
import type { DependencyPolicy, TestSelection } from '../core/types.js'
import type { CliConfig } from './config.js'

export class UsageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UsageError'
  }
}

export interface ProveArgs {
  help: boolean
  format?: 'json' | 'markdown' | 'ctrf' | 'junit' | 'sarif'
  out?: string
  outDir?: string
  repoPath?: string
  baseCommit?: string
  candidateCommit?: string
  tests: TestSelection[]
  profile?: string
  dependencyPolicy?: DependencyPolicy
  setupCommands?: string[][]
  repeats?: number
  timeoutMs?: number
  strictAssertions?: boolean
  keepLogs?: boolean
  controlRun?: boolean
  isolationCheck?: boolean
}

const VALUE_OPTIONS = new Set([
  '--repo',
  '--base',
  '--candidate',
  '--test',
  '--also-run',
  '--profile',
  '--dependency-policy',
  '--repeats',
  '--timeout-ms',
  '--out',
  '--out-dir',
  '--format',
])

const FLAG_OPTIONS = new Set([
  '--help',
  '-h',
  '--strict-assertions',
  '--keep-logs',
  '--control-run',
  '--isolation-check',
])

function parseTestSpec(value: string): TestSelection {
  const hashIndex = value.indexOf('#')
  if (hashIndex === -1) return { file: value }
  const file = value.slice(0, hashIndex)
  const id = value.slice(hashIndex + 1)
  if (file === '' || id.trim() === '') throw new UsageError('--test entries use <file> or <file>#<id>.')
  return { file, id: id.trim() }
}

export function parseProveArgs(args: readonly string[]): ProveArgs {
  const values: ProveArgs = { help: false, tests: [] }
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index]
    if (option === undefined) continue
    if (FLAG_OPTIONS.has(option)) {
      if (option === '--help' || option === '-h') values.help = true
      else if (option === '--strict-assertions') values.strictAssertions = true
      else if (option === '--keep-logs') values.keepLogs = true
      else if (option === '--control-run') values.controlRun = true
      else if (option === '--isolation-check') values.isolationCheck = true
      continue
    }
    if (!VALUE_OPTIONS.has(option)) {
      throw new UsageError(`Unknown option: ${option}`)
    }
    const value = args[index + 1]
    if (value === undefined || (value.startsWith('--') && !option.endsWith('='))) {
      if (value === undefined) throw new UsageError(`Missing value for ${option}`)
    }
    if (value === undefined) throw new UsageError(`Missing value for ${option}`)
    index += 1
    switch (option) {
      case '--repo':
        values.repoPath = value
        break
      case '--base':
        values.baseCommit = value
        break
      case '--candidate':
        values.candidateCommit = value
        break
      case '--test':
      case '--also-run':
        values.tests.push(parseTestSpec(value))
        break
      case '--profile':
        values.profile = value
        break
      case '--dependency-policy':
        if (value !== 'none' && value !== 'link-primary' && value !== 'approved-setup') {
          throw new UsageError('--dependency-policy must be none, link-primary, or approved-setup.')
        }
        values.dependencyPolicy = value
        break
      case '--repeats': {
        const parsed = Number(value)
        if (!Number.isInteger(parsed)) throw new UsageError('--repeats must be an integer.')
        values.repeats = parsed
        break
      }
      case '--timeout-ms': {
        const parsed = Number(value)
        if (!Number.isInteger(parsed)) throw new UsageError('--timeout-ms must be an integer.')
        values.timeoutMs = parsed
        break
      }
      case '--out':
        values.out = value
        break
      case '--out-dir':
        values.outDir = value
        break
      case '--format':
        if (value !== 'json' && value !== 'markdown' && value !== 'ctrf' && value !== 'junit' && value !== 'sarif') {
          throw new UsageError('--format must be json, markdown, ctrf, junit, or sarif.')
        }
        values.format = value
        break
      default:
        break
    }
  }
  return values
}

export function effectiveFormat(args: ProveArgs, config: CliConfig): 'json' | 'markdown' | 'ctrf' | 'junit' | 'sarif' {
  return args.format ?? config.format ?? 'json'
}

export function mergeProveArgsWithConfig(args: ProveArgs, config: CliConfig): Record<string, unknown> {
  const request: Record<string, unknown> = {
    repoPath: args.repoPath,
    baseCommit: args.baseCommit,
    candidateCommit: args.candidateCommit,
    tests: args.tests,
  }
  const profile = args.profile ?? config.profile
  if (profile !== undefined) request.profile = profile
  const dependencyPolicy = args.dependencyPolicy ?? config.dependencyPolicy
  if (dependencyPolicy !== undefined) request.dependencyPolicy = dependencyPolicy
  const repeats = args.repeats ?? config.repeats
  if (repeats !== undefined) request.repeats = repeats
  const timeoutMs = args.timeoutMs ?? config.timeoutMs
  if (timeoutMs !== undefined) request.timeoutMs = timeoutMs
  const strictAssertions = args.strictAssertions ?? config.strictAssertions
  if (strictAssertions !== undefined) request.strictAssertions = strictAssertions
  const keepLogs = args.keepLogs ?? config.keepLogs
  if (keepLogs !== undefined) request.keepLogs = keepLogs
  if (args.controlRun !== undefined) request.controlRun = args.controlRun
  if (args.isolationCheck !== undefined) request.isolationCheck = args.isolationCheck
  if (args.setupCommands !== undefined) request.setupCommands = args.setupCommands
  const outputPath = args.out
  if (outputPath !== undefined) request.outputPath = outputPath
  const outputDir = args.outDir ?? (args.out === undefined ? config.outDir : undefined)
  if (outputDir !== undefined) request.outputDir = outputDir
  return request
}

export function assertKnownCliInput(input: Record<string, unknown>): void {
  if (input.repoPath === undefined) throw new UsageError('Missing required option: --repo')
  if (input.baseCommit === undefined) throw new UsageError('Missing required option: --base')
  if (input.candidateCommit === undefined) throw new UsageError('Missing required option: --candidate')
  if (!Array.isArray(input.tests) || input.tests.length === 0) throw new UsageError('At least one --test is required.')
  try {
    // Validation of path and hash formats is owned by the core contract.
  } catch (error) {
    if (error instanceof InputError) throw new UsageError(error.message)
  }
}
