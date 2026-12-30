import type { InvocationPlan, RawRun, RunResult, RunnerAdapter, TestSelection } from '../core/types.js'
import { parseJUnitOutput } from './junit.js'

function pytestPlan(
  selection: readonly TestSelection[],
  profile: import('../core/types.js').CommandProfile,
): InvocationPlan[] {
  const files = [...new Set(selection.map((entry) => entry.file))].sort()
  const argv = profile.argv ?? ['-q', '--junitxml={REPORT_FILE}', ...files]
  const setEnv = { TZ: 'UTC', ...(profile.envPolicy?.set ?? {}) }
  return [
    {
      id: `${profile.id}-junit`,
      adapterId: 'pytest-junit-v1',
      files,
      executable: profile.executable ?? 'pytest',
      argv,
      env: {},
      allowedEnvKeys: [
        ...new Set([
          'PATH',
          'SystemRoot',
          'WINDIR',
          'TEMP',
          'TMP',
          'LANG',
          'LC_ALL',
          'HOME',
          'PYTHONPATH',
          ...(profile.envPolicy?.allowed ?? []),
        ]),
      ],
      setEnv,
      needsReportFile: true,
    },
  ]
}

export function parsePytestOutput(raw: RawRun, plan: InvocationPlan, selection: readonly TestSelection[]): RunResult {
  if (raw.exitCode === 5 && raw.reportText.trim() === '') {
    const tests = selection.map((entry) => ({
      file: entry.file,
      id: entry.id ?? entry.file,
      rawId: entry.id ?? entry.file,
      status: 'not-run' as const,
    }))
    return {
      adapter: { id: 'pytest-junit-v1', version: 1 },
      status: 'completed',
      exitCode: raw.exitCode,
      signal: raw.signal,
      durationMs: raw.durationMs,
      timedOut: false,
      cancelled: false,
      outputLimited: false,
      conditions: ['no-tests-discovered'],
      tests,
      summary: { tests: tests.length, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: tests.length },
      stdout: raw.stdout,
      stderr: raw.stderr,
      reportText: raw.reportText,
      logTruncated: raw.outputLimited,
    }
  }
  const parsed = parseJUnitOutput(raw, plan, selection)
  if (raw.exitCode === 2) {
    const conditions = parsed.conditions.filter((condition) => condition !== 'setup-error')
    if (!conditions.includes('collection-error')) conditions.push('collection-error')
    return { ...parsed, adapter: { id: 'pytest-junit-v1', version: 1 }, conditions }
  }
  return { ...parsed, adapter: { id: 'pytest-junit-v1', version: 1 } }
}

export const pytestAdapter: RunnerAdapter = {
  id: 'pytest-junit-v1',
  version: 1,
  runner: { name: 'pytest', ranges: ['>=7'] },
  builtInProfiles: ['pytest'],
  infrastructureFiles() {
    return ['pytest.ini', 'pyproject.toml', 'conftest.py', 'tox.ini', 'setup.cfg']
  },
  buildPlan(selection, profile) {
    return pytestPlan(selection, profile)
  },
  parse(raw, plan, selection) {
    return parsePytestOutput(raw, plan, selection)
  },
}
