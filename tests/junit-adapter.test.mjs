import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseJUnitXml, parseJUnitOutput, buildJUnitPlans, decodeXmlEntities } from '../lib/adapters/junit.js'
import { runProof } from '../lib/core/proof.js'
import { createRepo } from './helpers/repo.mjs'

const profile = { id: 'pytest', adapter: 'junit-xml-v1' }
const selection = [{ file: 'tests/test_math.py' }]
const plan = buildJUnitPlans(selection, profile)[0]

function raw(overrides = {}) {
  return {
    exitCode: 0,
    signal: null,
    stdout: '',
    stderr: '',
    durationMs: 5,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    reportText: '',
    cwd: '/tmp',
    ...overrides,
  }
}

const pytestXml = (status, message = 'assert 1 == 2') => `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
  <testsuite name="pytest" errors="0" failures="${status === 'fail' ? 1 : 0}" skipped="0" tests="2" time="0.12">
    <testcase classname="tests.test_math" name="test_add" file="tests/test_math.py" time="0.01">
      ${status === 'fail' ? `<failure message="${message}">${message}</failure>` : ''}
    </testcase>
    <testcase classname="tests.test_math" name="test_multiply" file="tests/test_math.py" time="0.01" />
  </testsuite>
</testsuites>`

test('XML entity decoding and JUnit parsing cover pytest, jest, vitest, and gotestsum shapes', () => {
  assert.equal(
    decodeXmlEntities('a &lt; b &amp;&amp; c &gt; &#65; &#x42; &quot;x&quot; &apos;y&apos;'),
    'a < b && c > A B "x" \'y\'',
  )
  const failed = parseJUnitXml(pytestXml('fail', 'assert 1 == 2 &amp; more'))
  assert.equal(failed.cases.length, 2)
  assert.equal(failed.cases[0].status, 'failed')
  assert.equal(failed.cases[0].failureKind, 'assertion')
  assert.match(failed.cases[0].message, /assert 1 == 2 & more/)
  assert.equal(failed.cases[1].status, 'passed')
  assert.equal(failed.suites[0].tests, 2)

  const jest = parseJUnitXml(
    `<testsuites name="jest tests"><testsuite name="suite" tests="1" failures="0" errors="1" skipped="0"><testcase classname="src/app.test.ts" name="works" file="src/app.test.ts"><error message="beforeEach hook failed" type="Error">boom</error></testcase></testsuite></testsuites>`,
  )
  assert.equal(jest.cases[0].status, 'errored')
  const skipped = parseJUnitXml(
    `<testsuite name="s" tests="1"><testcase classname="a" name="skip"><skipped/></testcase></testsuite>`,
  )
  assert.equal(skipped.cases[0].status, 'skipped')
  const selfClosed = parseJUnitXml(
    `<testsuite name="s" tests="1"><testcase classname="tests/test_math.py" name="ok" time="0.003" /></testsuite>`,
  )
  assert.equal(selfClosed.cases[0].status, 'passed')
  assert.equal(selfClosed.cases[0].timeMs, 3)
  const go = parseJUnitXml(
    `<testsuites><testsuite name="pkg"><testcase classname="pkg" name="TestAdd"><failure message="got 1 want 2: assertion failed" type="AssertionError" /></testcase></testsuite></testsuites>`,
  )
  assert.equal(go.cases[0].failureKind, 'assertion')
  assert.equal(parseJUnitXml('<testsuite><testcase></testsuite>'), null)
  assert.equal(parseJUnitXml('not xml'), null)
})

test('JUnit adapter classifies failures, errors, skips, missing IDs, mismatch, crash, and limits', () => {
  const failed = parseJUnitOutput(raw({ exitCode: 1, reportText: pytestXml('fail') }), plan, selection)
  assert.equal(failed.tests[0].status, 'failed')
  assert.equal(failed.tests[0].failureKind, 'assertion')
  assert.equal(failed.tests[1].status, 'passed')

  const passed = parseJUnitOutput(raw({ exitCode: 0, reportText: pytestXml('pass') }), plan, selection)
  assert.equal(
    passed.tests.every((entry) => entry.status === 'passed'),
    true,
  )

  const missing = parseJUnitOutput(raw({ exitCode: 0, reportText: pytestXml('pass') }), plan, [
    { file: 'tests/test_math.py', id: 'test_absent' },
  ])
  assert.equal(missing.tests[0].status, 'not-run')

  const errored = parseJUnitOutput(
    raw({
      exitCode: 1,
      reportText: `<testsuite name="s" tests="1" errors="1"><testcase classname="tests/test_math.py" name="t"><error message="fixture failed" type="RuntimeError"/></testcase></testsuite>`,
    }),
    plan,
    selection,
  )
  assert.equal(errored.tests[0].status, 'errored')
  assert.ok(errored.conditions.includes('setup-error'))

  const mismatch = parseJUnitOutput(raw({ exitCode: 1, reportText: pytestXml('pass') }), plan, selection)
  assert.ok(mismatch.conditions.includes('exit-code-mismatch'))

  const crash = parseJUnitOutput(raw({ exitCode: 2, reportText: '' }), plan, selection)
  assert.ok(crash.conditions.includes('runner-crash'))
  assert.ok(crash.conditions.includes('unclassified'))

  const timedOut = parseJUnitOutput(raw({ timedOut: true }), plan, selection)
  assert.equal(timedOut.status, 'timeout')
  assert.ok(timedOut.conditions.includes('timeout'))
})

test('built-in JUnit profiles build argv without a shell and read REPORT_FILE placeholders', () => {
  for (const id of ['pytest', 'vitest', 'jest', 'go-test']) {
    const built = buildJUnitPlans(selection, { id, adapter: 'junit-xml-v1' })[0]
    assert.equal(built.needsReportFile, true)
    assert.ok(
      [built.executable, ...built.argv].some((part) => part.includes('{REPORT_FILE}')) ||
        Object.values(built.setEnv).some((value) => value === '{REPORT_FILE}'),
    )
    assert.ok(built.files.includes('tests/test_math.py'))
  }
  const custom = buildJUnitPlans(selection, {
    id: 'my',
    adapter: 'junit-xml-v1',
    executable: 'runner',
    argv: ['--out', '{REPORT_FILE}', '{FILES}'],
  })[0]
  assert.deepEqual(custom.argv, ['--out', '{REPORT_FILE}', 'tests/test_math.py'])
})

test('proof end to end with a custom JUnit XML profile verifies a real fail-to-pass', async (t) => {
  const repo = await createRepo(t, 'stark-junit-e2e-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'runner.mjs',
    `import { writeFileSync } from 'node:fs'
import { value } from './src/value.mjs'
const reportFile = process.argv[2]
const failed = value !== true
const xml = \`<testsuites><testsuite name="fake" tests="1" failures="\${failed ? 1 : 0}" errors="0" skipped="0"><testcase classname="test/a.test.mjs" name="regression" file="test/a.test.mjs">\${failed ? '<failure message="assertion failed">expected true</failure>' : ''}</testcase></testsuite></testsuites>\`
writeFileSync(reportFile, xml)
process.exit(failed ? 1 : 0)
`,
  )
  await repo.write('test/a.test.mjs', '// selected test marker\n')
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')

  const dir = await mkdtemp(join(tmpdir(), 'stark-junit-profile-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const profilePath = join(dir, 'junit-profile.json')
  await writeFile(
    profilePath,
    JSON.stringify({
      id: 'fake-junit',
      adapter: 'junit-xml-v1',
      executable: process.execPath,
      argv: ['runner.mjs', '{REPORT_FILE}'],
    }),
  )
  const report = await runProof({
    repoPath: repo.dir,
    baseCommit,
    candidateCommit,
    tests: [{ file: 'test/a.test.mjs', id: 'regression' }],
    profile: profilePath,
    timeoutMs: 8000,
  })
  assert.equal(report.verdict, 'verified', JSON.stringify(report.reasons))
  assert.equal(report.tool.adapter.id, 'junit-xml-v1')
  assert.equal(report.tests[0].base.status, 'failed')
  assert.equal(report.tests[0].candidate.status, 'passed')
})
