export const REPORT_SCHEMA_VERSION = 1

export const VERDICTS = Object.freeze([
  'verified',
  'not_verified',
  'inconclusive',
  'blocked',
  'error',
])

const COMMIT_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const MAX_TEST_FILES = 20
const MAX_TIMEOUT_MS = 10 * 60 * 1000

export class InputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'InputError'
    this.code = 'INVALID_INPUT'
  }
}

export function validateProofInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new InputError('Input must be an object.')
  }
  const allowedFields = new Set([
    'repoPath',
    'baseCommit',
    'candidateCommit',
    'testFiles',
    'timeoutMs',
  ])
  if (Object.keys(input).some((key) => !allowedFields.has(key))) {
    throw new InputError('Input contains an unsupported field.')
  }

  const { repoPath, baseCommit, candidateCommit, testFiles, timeoutMs = 120_000 } = input
  if (typeof repoPath !== 'string' || repoPath.trim() === '' || repoPath.length > 4096) {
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
  if (!Array.isArray(testFiles) || testFiles.length === 0 || testFiles.length > MAX_TEST_FILES) {
    throw new InputError(`testFiles must contain between 1 and ${MAX_TEST_FILES} paths.`)
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new InputError(`timeoutMs must be an integer from 1000 to ${MAX_TIMEOUT_MS}.`)
  }

  const normalizedTests = testFiles.map((file) => {
    if (
      typeof file !== 'string'
      || file.trim() === ''
      || file.length > 512
      || file.includes('\0')
      || file.includes('\\')
    ) {
      throw new InputError('Every test path must be a non-empty relative POSIX path of at most 512 characters.')
    }
    if (file.startsWith('/') || file.split('/').some((part) => part === '' || part === '.' || part === '..')) {
      throw new InputError(`Unsafe test path: ${file}`)
    }
    return file
  })

  if (new Set(normalizedTests).size !== normalizedTests.length) {
    throw new InputError('testFiles must not contain duplicate paths.')
  }

  return Object.freeze({
    repoPath,
    baseCommit: baseCommit.toLowerCase(),
    candidateCommit: candidateCommit.toLowerCase(),
    testFiles: Object.freeze(normalizedTests),
    timeoutMs,
  })
}

export function classifyComparison(base, candidate) {
  if (!isComparableRun(base) || !isComparableRun(candidate)) {
    return 'inconclusive'
  }
  if (base.outcome === 'assertion-failure' && candidate.outcome === 'passed') {
    return 'verified'
  }
  return 'not_verified'
}

function isComparableRun(run) {
  return run
    && run.discovered === true
    && run.outcome !== 'timeout'
    && run.outcome !== 'cancelled'
    && run.outcome !== 'setup-error'
    && run.outcome !== 'unclassified'
    && (run.outcome === 'passed' || run.outcome === 'assertion-failure')
}
