import type { DependencyPolicy, ResolvedProofInput, TestSelection } from './types.js'

export const REPORT_SCHEMA_VERSION = 2
export const SCHEMA_URL = 'https://starkexpo2k-cell.github.io/dsh-stark-solution/schema/stark-proof-v2.json'
export const TOOL_NAME = 'starkproof'
export const TOOL_VERSION = '1.0.0'

const COMMIT_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
export const MAX_TEST_FILES = 20
export const MAX_TIMEOUT_MS = 10 * 60 * 1000
export const MIN_TIMEOUT_MS = 1_000
export const MAX_REPEATS = 5
export const DEFAULT_TIMEOUT_MS = 120_000
export const MAX_OUTPUT_BYTES = 1_048_576

const DEPENDENCY_POLICIES: readonly DependencyPolicy[] = ['none', 'link-primary', 'approved-setup']

const ALLOWED_FIELDS = new Set([
  'repoPath',
  'baseCommit',
  'candidateCommit',
  'tests',
  'profile',
  'dependencyPolicy',
  'setupCommands',
  'repeats',
  'timeoutMs',
  'strictAssertions',
  'controlRun',
  'isolationCheck',
  'keepLogs',
  'outputPath',
  'outputDir',
])

export class InputError extends Error {
  readonly code = 'INVALID_INPUT'
  constructor(message: string) {
    super(message)
    this.name = 'InputError'
  }
}

function validateRelativePath(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    value.length > 512 ||
    value.includes('\0') ||
    value.includes('\\')
  ) {
    throw new InputError(`${label} must be a non-empty relative POSIX path of at most 512 characters.`)
  }
  if (value.startsWith('/') || value.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    throw new InputError(`Unsafe test path: ${value}`)
  }
  return value
}

function validateTests(value: unknown): TestSelection[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TEST_FILES) {
    throw new InputError(`tests must contain between 1 and ${MAX_TEST_FILES} entries.`)
  }
  const seen = new Set<string>()
  const normalized: TestSelection[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new InputError('Every tests entry must be an object with a file path and an optional id.')
    }
    const record = entry as Record<string, unknown>
    const unknownKeys = Object.keys(record).filter((key) => key !== 'file' && key !== 'id')
    if (unknownKeys.length > 0) {
      throw new InputError(`tests entry contains an unsupported field: ${unknownKeys[0]}`)
    }
    const file = validateRelativePath(record.file, 'Every test path')
    let id: string | undefined
    if (record.id !== undefined) {
      if (
        typeof record.id !== 'string' ||
        record.id.trim() === '' ||
        record.id.length > 512 ||
        record.id.includes('\0')
      ) {
        throw new InputError('Every test id must be a non-empty string of at most 512 characters.')
      }
      id = record.id.trim()
    }
    const key = `${file}\u0000${id ?? ''}`
    if (seen.has(key)) {
      throw new InputError(`Duplicate test selection: ${file}${id ? `#${id}` : ''}`)
    }
    seen.add(key)
    normalized.push(id === undefined ? { file } : { file, id })
  }
  normalized.sort((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1
    return (a.id ?? '') < (b.id ?? '') ? -1 : (a.id ?? '') > (b.id ?? '') ? 1 : 0
  })
  return normalized
}

function validateOutputPath(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim() === '' || value.length > 4096 || value.includes('\0')) {
    throw new InputError(`${label} must be a non-empty path no longer than 4096 characters.`)
  }
  return value
}

export function validateProofInput(input: unknown): ResolvedProofInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new InputError('Input must be an object.')
  }
  const record = input as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new InputError(`Input contains an unsupported field: ${key}`)
    }
  }

  const {
    repoPath,
    baseCommit,
    candidateCommit,
    tests,
    profile = 'node-test',
    dependencyPolicy = 'none',
    setupCommands = [],
    repeats = 1,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    strictAssertions = false,
    controlRun = false,
    isolationCheck = false,
    keepLogs = false,
    outputPath,
    outputDir,
  } = record

  if (typeof repoPath !== 'string' || repoPath.trim() === '' || repoPath.length > 4096 || repoPath.includes('\0')) {
    throw new InputError('repoPath must be a non-empty path no longer than 4096 characters.')
  }
  if (typeof baseCommit !== 'string' || !COMMIT_PATTERN.test(baseCommit)) {
    throw new InputError('baseCommit must be a full Git commit hash.')
  }
  if (typeof candidateCommit !== 'string' || !COMMIT_PATTERN.test(candidateCommit)) {
    throw new InputError('candidateCommit must be a full Git commit hash.')
  }
  if (baseCommit.toLowerCase() === candidateCommit.toLowerCase()) {
    throw new InputError('baseCommit and candidateCommit must be different commits.')
  }
  if (typeof profile !== 'string' || profile.trim() === '' || profile.length > 4096 || profile.includes('\0')) {
    throw new InputError('profile must be a built-in profile id or a path to a profile JSON file.')
  }
  if (typeof dependencyPolicy !== 'string' || !DEPENDENCY_POLICIES.includes(dependencyPolicy as DependencyPolicy)) {
    throw new InputError(`dependencyPolicy must be one of: ${DEPENDENCY_POLICIES.join(', ')}.`)
  }
  if (!Number.isInteger(repeats) || (repeats as number) < 1 || (repeats as number) > MAX_REPEATS) {
    throw new InputError(`repeats must be an integer from 1 to ${MAX_REPEATS}.`)
  }
  if (
    !Number.isInteger(timeoutMs) ||
    (timeoutMs as number) < MIN_TIMEOUT_MS ||
    (timeoutMs as number) > MAX_TIMEOUT_MS
  ) {
    throw new InputError(`timeoutMs must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS}.`)
  }
  if (typeof strictAssertions !== 'boolean') throw new InputError('strictAssertions must be a boolean.')
  if (typeof controlRun !== 'boolean') throw new InputError('controlRun must be a boolean.')
  if (typeof isolationCheck !== 'boolean') throw new InputError('isolationCheck must be a boolean.')
  if (typeof keepLogs !== 'boolean') throw new InputError('keepLogs must be a boolean.')

  if (!Array.isArray(setupCommands) || setupCommands.length > 5) {
    throw new InputError('setupCommands must be an array of at most 5 argv arrays.')
  }
  const normalizedSetup: string[][] = []
  for (const command of setupCommands) {
    if (!Array.isArray(command) || command.length === 0 || command.length > 20) {
      throw new InputError('Every setup command must be a non-empty argv array of at most 20 strings.')
    }
    const argv: string[] = []
    for (const part of command) {
      if (typeof part !== 'string' || part.length === 0 || part.length > 4096 || part.includes('\0')) {
        throw new InputError('Every setup command argument must be a non-empty string without NUL bytes.')
      }
      argv.push(part)
    }
    normalizedSetup.push(argv)
  }
  if (dependencyPolicy === 'approved-setup' && normalizedSetup.length === 0) {
    throw new InputError('dependencyPolicy approved-setup requires at least one explicit setupCommands argv.')
  }

  const resolved: ResolvedProofInput = {
    repoPath,
    baseCommit: baseCommit.toLowerCase(),
    candidateCommit: candidateCommit.toLowerCase(),
    tests: Object.freeze(validateTests(tests).map((test) => Object.freeze(test))),
    profile: profile.trim(),
    dependencyPolicy: dependencyPolicy as DependencyPolicy,
    setupCommands: Object.freeze(normalizedSetup.map((command) => Object.freeze(command))),
    repeats: repeats as number,
    timeoutMs: timeoutMs as number,
    strictAssertions: strictAssertions as boolean,
    controlRun: controlRun as boolean,
    isolationCheck: isolationCheck as boolean,
    keepLogs: keepLogs as boolean,
  }
  const resolvedOutputPath = validateOutputPath(outputPath, 'outputPath')
  const resolvedOutputDir = validateOutputPath(outputDir, 'outputDir')
  return Object.freeze({
    ...resolved,
    ...(resolvedOutputPath === undefined ? {} : { outputPath: resolvedOutputPath }),
    ...(resolvedOutputDir === undefined ? {} : { outputDir: resolvedOutputDir }),
  })
}

export function formatSelection(selection: readonly TestSelection[]): string[] {
  return selection.map((entry) => (entry.id ? `${entry.file}#${entry.id}` : entry.file))
}

export function exitCodeForVerdict(verdict: string): number {
  if (verdict === 'verified') return 0
  if (verdict === 'not_verified') return 1
  if (verdict === 'inconclusive') return 2
  if (verdict === 'blocked') return 3
  return 4
}
