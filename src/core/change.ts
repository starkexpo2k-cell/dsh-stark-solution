import type { ChangeSummary, TestSelection } from './types.js'

const TEST_PATTERNS = [
  /(^|\/)tests?\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /(^|\/)test_[^/]+\.py$/,
  /_test\.py$/,
  /_test\.go$/,
]

const INFRA_PATTERNS = [
  /(^|\/)(vitest|vite|jest|playwright|cypress)\.config\.[cm]?[jt]s$/,
  /(^|\/)jest\.setup\.[cm]?[jt]s$/,
  /(^|\/)test\/setup\.[cm]?[jt]s$/,
  /(^|\/)conftest\.py$/,
  /(^|\/)pytest\.ini$/,
  /(^|\/)tox\.ini$/,
  /(^|\/)setup\.cfg$/,
  /(^|\/)pyproject\.toml$/,
  /(^|\/)go\.mod$/,
  /(^|\/)go\.sum$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)(pnpm-lock\.yaml|yarn\.lock|requirements\.txt|poetry\.lock)$/,
  /(^|\/)\.mocharc(\.[a-z]+)?$/,
]

const DOC_PATTERNS = [/\.(md|markdown|rst|txt)$/i, /(^|\/)LICENSE(\.|$)/i, /^docs\//, /^\.github\//]

function normalizePath(path: string): string {
  return path.replaceAll('\\', '/')
}

export function isDocumentationFile(path: string): boolean {
  const normalized = normalizePath(path)
  return DOC_PATTERNS.some((pattern) => pattern.test(normalized))
}

export function isTestInfrastructureFile(path: string): boolean {
  const normalized = normalizePath(path)
  return INFRA_PATTERNS.some((pattern) => pattern.test(normalized))
}

export function isTestFile(path: string, selection: readonly TestSelection[] = []): boolean {
  const normalized = normalizePath(path)
  if (selection.some((entry) => entry.file === normalized)) return true
  return TEST_PATTERNS.some((pattern) => pattern.test(normalized))
}

export function classifyChange(files: readonly string[], selection: readonly TestSelection[]): ChangeSummary {
  const selectedFiles = new Set(selection.map((entry) => entry.file))
  const production: string[] = []
  const tests: string[] = []
  const testInfrastructure: string[] = []
  const documentation: string[] = []

  for (const raw of [...files].sort()) {
    const file = normalizePath(raw)
    if (selectedFiles.has(file)) {
      tests.push(file)
    } else if (isTestInfrastructureFile(file)) {
      testInfrastructure.push(file)
    } else if (isTestFile(file)) {
      tests.push(file)
    } else if (isDocumentationFile(file)) {
      documentation.push(file)
    } else {
      production.push(file)
    }
  }
  return { production, tests, testInfrastructure, documentation }
}
