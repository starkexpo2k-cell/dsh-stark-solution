import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { InputError } from './contract.mjs'
import { runProcess } from './process.mjs'

const ENVIRONMENT_KEYS = [
  'PATH',
  'SystemRoot',
  'WINDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'TZ',
]

export async function runNodeTests(worktreePath, testFiles, {
  signal,
  timeoutMs = 120_000,
  maxOutputBytes = 1_048_576,
} = {}) {
  if (!Array.isArray(testFiles) || testFiles.length === 0) {
    throw new InputError('At least one explicit test path is required.')
  }
  const cwd = await realpath(worktreePath)
  for (const testFile of testFiles) {
    await assertTestFile(cwd, testFile)
  }

  const result = await runProcess(
    process.execPath,
    ['--test', '--test-reporter=tap', '--', ...testFiles],
    {
      cwd,
      env: safeEnvironment(),
      signal,
      timeoutMs,
      maxOutputBytes,
    },
  )

  return {
    ...result,
    adapter: 'node-test-tap-v1',
    outcome: classifyNodeTestResult(result),
    discovered: hasDiscoveredTests(result.stdout),
  }
}

export function classifyNodeTestResult(result) {
  if (result.timedOut) return 'timeout'
  if (result.cancelled) return 'cancelled'
  if (result.outputLimited) return 'unclassified'

  const summary = parseSummary(result.stdout)
  if (!summary) return 'unclassified'
  if (summary.tests === 0) return summary.fail > 0 ? 'setup-error' : 'not-discovered'
  if (summary.cancelled > 0) return 'cancelled'

  if (result.exitCode === 0 && summary.fail === 0 && summary.pass > 0) {
    return 'passed'
  }
  if (summary.fail > 0 && countAssertionErrors(result.stdout) >= summary.fail) {
    return 'assertion-failure'
  }
  if (summary.fail > 0 && result.exitCode !== 0) return 'unclassified'
  return 'unclassified'
}

export function parseSummary(tap) {
  if (typeof tap !== 'string') return undefined
  const tests = readCount(tap, 'tests')
  const pass = readCount(tap, 'pass')
  const fail = readCount(tap, 'fail')
  const cancelled = readCount(tap, 'cancelled')
  if ([tests, pass, fail, cancelled].some((value) => value === undefined)) return undefined
  return { tests, pass, fail, cancelled }
}

async function assertTestFile(root, testFile) {
  if (typeof testFile !== 'string' || testFile.length === 0 || testFile.includes('\0') || testFile.includes('\\')) {
    throw new InputError('Test paths must be non-empty relative POSIX paths.')
  }
  if (isAbsolute(testFile) || testFile.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    throw new InputError(`Unsafe test path: ${testFile}`)
  }

  const absolute = resolve(root, ...testFile.split('/'))
  const pathFromRoot = relative(root, absolute)
  if (pathFromRoot === '' || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot)) {
    throw new InputError(`Test path escapes its worktree: ${testFile}`)
  }

  let current = root
  for (const part of testFile.split('/')) {
    current = resolve(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        throw new InputError(`Test path does not exist in this revision: ${testFile}`)
      }
      throw error
    }
    if (info.isSymbolicLink()) throw new InputError(`Symbolic links are not allowed in test paths: ${testFile}`)
  }
  const info = await lstat(absolute)
  if (!info.isFile()) throw new InputError(`Test path is not a regular file: ${testFile}`)
}

function safeEnvironment() {
  const environment = { CI: '1' }
  for (const key of ENVIRONMENT_KEYS) {
    const value = process.env[key]
    if (typeof value === 'string') environment[key] = value
  }
  return environment
}

function readCount(tap, key) {
  const expression = new RegExp(`^# ${key} (\\d+)\\s*$`, 'gm')
  const matches = [...tap.matchAll(expression)]
  return matches.length === 1 ? Number(matches[0][1]) : undefined
}

function countAssertionErrors(tap) {
  const matches = tap.match(/^\s+(?:code:\s*['"]ERR_ASSERTION['"]|name:\s*['"]AssertionError['"])\s*$/gm)
  return matches?.length ?? 0
}

function hasDiscoveredTests(tap) {
  const count = readCount(tap, 'tests')
  return count !== undefined && count > 0
}
