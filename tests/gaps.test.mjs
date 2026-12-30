import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runProof } from '../lib/core/proof.js'
import { buildMutants, classifyMutantRun, JS_OPERATORS, PYTHON_OPERATORS, runMutate } from '../lib/core/mutate.js'
import { TOOL_VERSION } from '../lib/core/contract.js'
import { locale, formatLocale } from '../lib/dsh/locale.js'
import { createRepo } from './helpers/repo.mjs'

test('tool version matches package version and locale metadata is available at runtime', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(TOOL_VERSION, pkg.version)
  assert.equal(locale.meta.title, 'Stark Solution')
  assert.match(locale.meta.description, /StarkProof/)
  assert.equal(formatLocale(locale.backgroundStarted, { jobId: 'j1' }).includes('j1'), true)
})

test('selection whose test ID is not found is widened at file level and recorded as widened', async (t) => {
  const repo = await createRepo(t, 'stark-widen-')
  await repo.write('src/value.mjs', 'export const version = 1\n')
  await repo.write(
    'test/regression.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { version } from '../src/value.mjs'
if (version === 1) test('legacy', () => assert.equal(version, 2))
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const version = 2\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await runProof({
    repoPath: repo.dir,
    baseCommit,
    candidateCommit,
    tests: [{ file: 'test/regression.test.mjs', id: 'legacy' }],
    timeoutMs: 8000,
  })
  assert.equal(report.verdict, 'not_verified')
  assert.equal(report.selection.provenance, 'widened')
  assert.ok(report.reasons.some((reason) => reason.code === 'test-missing-in-candidate'))
})

test('mutation operators cover JS/TS and Python categories required by the PRD', () => {
  const jsTypes = new Set(JS_OPERATORS.map((entry) => entry.id))
  for (const id of [
    'equality-negate-strict',
    'boundary-less',
    'arithmetic-add',
    'return-value-boolean',
    'string-literal',
    'drop-call',
  ]) {
    assert.ok(jsTypes.has(id), id)
  }
  const pyTypes = new Set(PYTHON_OPERATORS.map((entry) => entry.id))
  for (const id of [
    'equality-negate',
    'boundary-less',
    'arithmetic-add',
    'return-value',
    'string-literal',
    'drop-call',
  ]) {
    assert.ok(pyTypes.has(id), id)
  }
  for (const file of ['a.ts', 'a.tsx', 'a.jsx', 'a.py']) {
    const rows = buildMutants(
      file,
      file.endsWith('.py')
        ? 'def f(x):\n    if x < 3:\n        return True\n    print("hi")\n'
        : 'export function f(x) { if (x < 3) return true; console.log("hi") }\n',
      20,
    )
    assert.ok(rows.length > 0, file)
  }
  assert.deepEqual(buildMutants('a.rb', 'puts 1', 5), [])
})

test('mutant status vocabulary follows mutation-testing-report-schema names', () => {
  const run = (overrides = {}) => ({
    adapter: { id: 'stub', version: 1 },
    status: 'completed',
    exitCode: 0,
    signal: null,
    durationMs: 1,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    conditions: [],
    tests: [],
    summary: { tests: 0, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    stdout: '',
    stderr: '',
    reportText: '',
    logTruncated: false,
    ...overrides,
  })
  const obs = (status) => ({ file: 't', id: 't', rawId: 't', status })
  assert.equal(classifyMutantRun(run({ tests: [obs('failed')] })).status, 'Killed')
  assert.equal(classifyMutantRun(run({ tests: [obs('passed')] })).status, 'Survived')
  assert.equal(classifyMutantRun(run({ tests: [obs('skipped')] })).status, 'NoCoverage')
  assert.equal(classifyMutantRun(run({ timedOut: true, conditions: ['timeout'] })).status, 'Timeout')
  assert.equal(classifyMutantRun(run({ conditions: ['collection-error'] })).status, 'CompileError')
  assert.equal(classifyMutantRun(run({ conditions: ['unclassified'] })).status, 'RuntimeError')
  assert.equal(classifyMutantRun(run({ cancelled: true })).status, 'Ignored')
  assert.equal(classifyMutantRun(run()).status, 'NoCoverage')
})

test('hunk-revert mutation reports Survived with weak tests for a weak suite', async (t) => {
  const repo = await createRepo(t, 'stark-hunk-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/a.test.mjs',
    "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('always passes', () => assert.ok(true))\n",
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await runMutate(
    { repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/a.test.mjs' }], timeoutMs: 8000 },
    { maxMutants: 2 },
  )
  const hunk = report.mutants.find((row) => row.operator === 'hunk-revert')
  assert.ok(hunk)
  assert.equal(hunk.status, 'Survived')
  assert.ok(report.weakTests.length >= 1)
  assert.equal(Object.hasOwn(report, 'verdict'), false)
})
