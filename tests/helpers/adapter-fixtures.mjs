import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runProcess } from '../../lib/git/process.js'
import { runProof } from '../../lib/core/proof.js'

export const ADAPTERS = {
  pytest: { adapterId: 'pytest-junit-v1', selectionId: 'regression' },
  vitest: { adapterId: 'vitest-json-v1', selectionId: 'regression' },
  jest: { adapterId: 'jest-json-v1', selectionId: 'regression' },
  'go-test': { adapterId: 'go-test-json-v1', selectionId: 'TestRegression' },
}

export const ADAPTER_SCENARIOS = [
  {
    id: 'F01',
    title: 'true regression assertion fails on base',
    base: 'assertion',
    candidate: 'pass',
    expected: 'verified',
    changeProduction: true,
  },
  {
    id: 'F02',
    title: 'crash bug exception fails on base',
    base: 'exception',
    candidate: 'pass',
    expected: 'verified',
    changeProduction: true,
  },
  {
    id: 'F03',
    title: 'pass/pass is not verified',
    base: 'pass',
    candidate: 'pass',
    expected: 'not_verified',
    changeProduction: true,
  },
  {
    id: 'F04',
    title: 'fail/fail is not verified',
    base: 'assertion',
    candidate: 'assertion',
    expected: 'not_verified',
    changeProduction: true,
  },
  {
    id: 'F05',
    title: 'candidate regression is not verified',
    base: 'pass',
    candidate: 'assertion',
    expected: 'not_verified',
    changeProduction: true,
  },
  {
    id: 'F06',
    title: 'hook assertion failure on base is setup-error',
    base: 'hook',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
  },
  {
    id: 'F07',
    title: 'hook exception on base is setup-error',
    base: 'hook',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
  },
  {
    id: 'F08',
    title: 'new candidate test is overlaid and verified',
    base: 'assertion',
    candidate: 'pass',
    expected: 'verified',
    changeProduction: true,
    newTestFile: true,
  },
  {
    id: 'F09',
    title: 'weakened test with no production change is not verified',
    base: 'pass',
    candidate: 'pass',
    expected: 'not_verified',
    changeProduction: false,
    modifyTest: true,
  },
  {
    id: 'F10',
    title: 'modified test plus production fix verifies with warnings',
    base: 'assertion',
    candidate: 'pass',
    expected: 'verified',
    changeProduction: true,
    modifyTest: true,
  },
  {
    id: 'F11',
    title: 'collection error on base is inconclusive',
    base: 'collection',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
  },
  {
    id: 'F12',
    title: 'missing dependency blocks on both sides',
    base: 'dependency',
    candidate: 'dependency',
    expected: 'blocked',
    changeProduction: true,
  },
  {
    id: 'F13',
    title: 'selected test ID missing in candidate is not verified',
    base: 'assertion',
    candidate: 'other-pass',
    expected: 'not_verified',
    changeProduction: true,
    useId: true,
  },
  {
    id: 'F14',
    title: 'no test matches selection is blocked',
    base: 'other-pass',
    candidate: 'other-pass',
    expected: 'blocked',
    changeProduction: true,
    useId: true,
    missingId: true,
  },
  {
    id: 'F15',
    title: 'timeout on base is inconclusive',
    base: 'timeout',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
    timeout: true,
  },
  {
    id: 'F23',
    title: 'skipped candidate test is not verified',
    base: 'assertion',
    candidate: 'skip',
    expected: 'not_verified',
    changeProduction: true,
  },
  {
    id: 'F24',
    title: 'exit-code mismatch is inconclusive',
    base: 'mismatch',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
  },
  {
    id: 'F25',
    title: 'in-run retry is inconclusive',
    base: 'retry',
    candidate: 'pass',
    expected: 'inconclusive',
    changeProduction: true,
  },
]

function runnerSource(kind, scenario) {
  return `import { appendFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
const KIND = ${JSON.stringify(kind)}
const BASE = ${JSON.stringify(scenario.base)}
const CANDIDATE = ${JSON.stringify(scenario.candidate)}
const SELECTED = ${JSON.stringify(ADAPTERS[kind].selectionId)}
const side = basename(process.cwd()) === 'candidate' ? 'candidate' : 'base'
const outcome = side === 'base' ? BASE : CANDIDATE
const reportArg = process.argv[2]
if (outcome === 'timeout') {
  await new Promise((resolve) => setTimeout(resolve, 2500))
}
const testName = (value) => KIND === 'go-test' ? (value === 'other' ? 'TestOther' : (SELECTED === 'TestMissing' ? 'TestOther' : 'TestRegression')) : (value === 'other' ? 'other' : 'regression')
function writeReport(text) {
  if (KIND === 'go-test') process.stdout.write(text)
  else if (reportArg && reportArg !== 'undefined') writeFileSync(reportArg, text)
}
function marker() {
  if (outcome === 'retry') process.stderr.write('flakyFailure: retried once\\n')
}
function emitPytest() {
  const wrap = (inner, attrs = '') => '<?xml version="1.0" encoding="utf-8"?>\\n<testsuites><testsuite name="pytest" tests="1" ' + attrs + '>' + inner + '</testsuite></testsuites>'
  const caseOf = (name, body = '') => '<testcase classname="test/a.test.mjs" name="' + name + '" file="test/a.test.mjs">' + body + '</testcase>'
  if (outcome === 'pass') { writeReport(wrap(caseOf(testName('')))); return 0 }
  if (outcome === 'other-pass') { writeReport(wrap(caseOf(testName('other')))); return 0 }
  if (outcome === 'assertion') { writeReport(wrap(caseOf('regression', '<failure message="assert 1 == 2" type="AssertionError">assert 1 == 2</failure>'), 'failures="1"')); return 1 }
  if (outcome === 'exception') { writeReport(wrap(caseOf('regression', '<failure message="TypeError: boom" type="TypeError">TypeError: boom</failure>'), 'failures="1"')); return 1 }
  if (outcome === 'hook') { writeReport(wrap(caseOf('regression', '<error message="beforeEach hook failed" type="Error">beforeEach hook failed</error>'), 'errors="1"')); return 1 }
  if (outcome === 'skip') { writeReport(wrap(caseOf('regression', '<skipped/>'), 'skipped="1"')); return 0 }
  if (outcome === 'mismatch' || outcome === 'retry') { writeReport(wrap(caseOf('regression'))); marker(); return outcome === 'mismatch' ? 1 : 0 }
  if (outcome === 'collection') { writeReport(wrap(caseOf('regression', '<error message="SyntaxError: unexpected token" type="SyntaxError">collection failed</error>'), 'errors="1"')); return 2 }
  if (outcome === 'dependency') { writeReport(wrap(caseOf('regression', '<error message="ModuleNotFoundError: No module named no_such_package" type="ModuleNotFoundError">No module named no_such_package</error>'), 'errors="1"')); return 2 }
  if (outcome === 'no-tests') { writeReport(''); return 5 }
  return 0
}
function emitJson() {
  const file = join(process.cwd(), 'test', 'a.test.mjs')
  const assertion = (name, status, failureMessages = []) => ({ ancestorTitles: [], fullName: name, title: name, status, duration: 3, failureMessages })
  const emit = (value) => {
    writeReport(JSON.stringify({ numTotalTests: 1, success: outcome === 'pass', testResults: [{ name: file, status: outcome === 'pass' ? 'passed' : 'failed', message: '', assertionResults: [value] }] }))
  }
  if (outcome === 'pass') { emit(assertion(testName(''), 'passed')); return 0 }
  if (outcome === 'other-pass') { emit(assertion(testName('other'), 'passed')); return 0 }
  if (outcome === 'assertion') { emit(assertion('regression', 'failed', ['AssertionError: expected 1 to equal 2'])); return 1 }
  if (outcome === 'exception') { emit(assertion('regression', 'failed', ['TypeError: boom'])); return 1 }
  if (outcome === 'hook') { emit(assertion('regression', 'failed', ['Error: beforeEach hook failed'])); return 1 }
  if (outcome === 'skip') { emit(assertion('regression', 'pending')); return 0 }
  if (outcome === 'mismatch') { emit(assertion('regression', 'passed')); return 1 }
  if (outcome === 'retry') { emit(assertion('regression', 'passed')); marker(); return 0 }
  if (outcome === 'collection') { writeReport(JSON.stringify({ success: false, testResults: [{ name: file, status: 'failed', message: 'SyntaxError: Unexpected token', assertionResults: [] }] })); return 1 }
  if (outcome === 'dependency') { writeReport(JSON.stringify({ success: false, testResults: [{ name: file, status: 'failed', message: "Cannot find module 'no-such-package-xyz'", testExecError: { message: "Cannot find module 'no-such-package-xyz'" }, assertionResults: [] }] })); return 1 }
  if (outcome === 'no-tests') { writeReport(JSON.stringify({ success: true, testResults: [] })); return 0 }
  return 0
}
function emitGo() {
  const pkg = 'test/a.test.mjs'
  const events = []
  const send = (event) => events.push(JSON.stringify({ Time: '2026-12-30T00:00:00Z', Package: pkg, ...event }) + '\\n')
  if (outcome === 'pass') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'pass', Test: 'TestRegression' }); writeReport(events.join('')); return 0 }
  if (outcome === 'other-pass') { send({ Action: 'run', Test: 'TestOther' }); send({ Action: 'pass', Test: 'TestOther' }); writeReport(events.join('')); return 0 }
  if (outcome === 'assertion') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'output', Test: 'TestRegression', Output: 'expected 2 want 1\\n' }); send({ Action: 'fail', Test: 'TestRegression' }); writeReport(events.join('')); return 1 }
  if (outcome === 'exception') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'output', Test: 'TestRegression', Output: 'panic: runtime error\\n' }); send({ Action: 'fail', Test: 'TestRegression' }); writeReport(events.join('')); return 1 }
  if (outcome === 'hook') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'output', Test: 'TestRegression', Output: 'beforeEach hook failed: boom\\n' }); send({ Action: 'fail', Test: 'TestRegression' }); writeReport(events.join('')); return 1 }
  if (outcome === 'skip') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'skip', Test: 'TestRegression' }); writeReport(events.join('')); return 0 }
  if (outcome === 'mismatch') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'pass', Test: 'TestRegression' }); writeReport(events.join('')); return 1 }
  if (outcome === 'retry') { send({ Action: 'run', Test: 'TestRegression' }); send({ Action: 'output', Test: 'TestRegression', Output: 'flakyFailure: retried\\n' }); send({ Action: 'pass', Test: 'TestRegression' }); writeReport(events.join('')); return 0 }
  if (outcome === 'collection') { send({ Action: 'build-output', Output: 'syntax error\\n' }); send({ Action: 'build-fail' }); writeReport(events.join('')); return 1 }
  if (outcome === 'dependency') { send({ Action: 'build-output', Output: 'no required module provides package no-such-package-xyz\\n' }); send({ Action: 'build-fail' }); writeReport(events.join('')); return 1 }
  if (outcome === 'no-tests') { send({ Action: 'start' }); send({ Action: 'output', Output: '[no tests to run]\\n' }); send({ Action: 'pass' }); writeReport(events.join('')); return 0 }
  return 0
}
const exitCode = KIND === 'pytest' ? emitPytest() : KIND === 'go-test' ? emitGo() : emitJson()
process.exitCode = exitCode
`
}

export async function runAdapterFixture(kind, scenarioId) {
  const scenario = ADAPTER_SCENARIOS.find((entry) => entry.id === scenarioId)
  if (!scenario) throw new Error(`Unknown adapter fixture: ${scenarioId}`)
  const adapter = ADAPTERS[kind]
  const parent = await mkdtemp(join(tmpdir(), `stark-fixture-${kind}-${scenarioId}-`))
  const dir = join(parent, 'repo')
  const git = async (args) => {
    const result = await runProcess('git', ['-C', dir, ...args], { timeoutMs: 15_000 })
    if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
    return result.stdout.trim()
  }
  const write = async (rel, content) => {
    const target = join(dir, rel)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
  try {
    await mkdir(dir, { recursive: true })
    await git(['init', '-q', '-b', 'main'])
    await git(['config', 'user.name', 'StarkProof Fixture'])
    await git(['config', 'user.email', 'fixture@example.invalid'])
    const testSource =
      "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('regression', () => assert.ok(true))\n"
    await write(
      'src/value.mjs',
      scenario.changeProduction ? 'export const value = false\n' : 'export const value = false\n',
    )
    await write('test/a.test.mjs', scenario.newTestFile ? 'export const placeholder = 1\n' : testSource)
    await write('runner.mjs', runnerSource(kind, scenario))
    await git(['add', '-A'])
    await git(['commit', '-qm', 'base'])
    const baseCommit = await git(['rev-parse', 'HEAD'])
    if (scenario.changeProduction) await write('src/value.mjs', 'export const value = true\n')
    if (scenario.modifyTest) await write('test/a.test.mjs', `${testSource}// modified in candidate\n`)
    if (scenario.newTestFile) await write('test/a.test.mjs', testSource)
    await git(['add', '-A'])
    await git(['commit', '-qm', 'candidate'])
    const candidateCommit = await git(['rev-parse', 'HEAD'])
    const profilePath = join(parent, 'profile.json')
    const argv = kind === 'go-test' ? ['runner.mjs'] : ['runner.mjs', '{REPORT_FILE}']
    await writeFile(
      profilePath,
      JSON.stringify({
        id: kind,
        adapter: adapter.adapterId,
        executable: process.execPath,
        argv,
      }),
    )
    const selection = scenario.useId
      ? { file: 'test/a.test.mjs', id: scenario.missingId ? 'does-not-exist' : adapter.selectionId }
      : { file: 'test/a.test.mjs' }
    const report = await runProof({
      repoPath: dir,
      baseCommit,
      candidateCommit,
      tests: [selection],
      profile: profilePath,
      timeoutMs: scenario.timeout ? 1000 : 8000,
    })
    return report
  } finally {
    await rm(parent, { recursive: true, force: true })
  }
}
