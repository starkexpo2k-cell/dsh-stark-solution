import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNodeTestPlans, parseNodeTestOutput } from '../lib/adapters/node-test.js'

const selection = [{ file: 'test/a.test.mjs' }]
const profile = { id: 'node-test', adapter: 'node-test-reporter-v2' }
const plan = buildNodeTestPlans(selection, profile)[0]

function raw(overrides = {}) {
  return {
    exitCode: 1,
    signal: null,
    stdout: '',
    stderr: '',
    durationMs: 5,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    reportText: '',
    cwd: '/tmp/worktree',
    ...overrides,
  }
}

function line(event) {
  return `${JSON.stringify(event)}\n`
}

test('builds argv-only plans without a shell and records environment policy', () => {
  assert.equal(plan.executable, process.execPath)
  assert.deepEqual(plan.argv.slice(0, 1), ['--test'])
  assert.ok(plan.argv.some((arg) => arg.startsWith('--test-reporter=')))
  assert.equal(plan.argv[plan.argv.indexOf('--') + 1], 'test/a.test.mjs')
  assert.deepEqual(plan.setEnv, { TZ: 'UTC' })
  assert.equal(plan.allowedEnvKeys.includes('PATH'), true)
  assert.equal(plan.allowedEnvKeys.includes('CI'), false)

  const named = buildNodeTestPlans([{ file: 'test/a.test.mjs', id: 'works (fast)' }], profile)[0]
  assert.ok(named.argv.some((arg) => arg === '--test-name-pattern=^works \\(fast\\)$'))
})

test('parses structured events with assertion and exception kinds, hooks, skips, and nested ids', () => {
  const reportText = [
    line({
      event: 'summary',
      file: 'test/a.test.mjs',
      counts: { tests: 4, failed: 2, passed: 1, skipped: 1 },
      success: false,
    }),
    line({
      event: 'test',
      status: 'fail',
      name: 'assertion',
      file: 'test/a.test.mjs',
      failureType: 'testCodeFailure',
      causeName: 'AssertionError',
      causeCode: 'ERR_ASSERTION',
      message: 'Expected 1 to equal 2',
    }),
    line({
      event: 'test',
      status: 'fail',
      name: 'crash',
      file: 'test/a.test.mjs',
      failureType: 'testCodeFailure',
      causeName: 'TypeError',
      message: 'Cannot read properties',
    }),
    line({ event: 'test', status: 'pass', name: 'skipped', file: 'test/a.test.mjs', skip: 'later' }),
    line({ event: 'test', status: 'pass', name: 'child', classname: 'parent', file: 'test/a.test.mjs' }),
  ].join('')
  const result = parseNodeTestOutput(raw({ reportText }), plan, selection)
  assert.equal(result.conditions.includes('unclassified'), false)
  const byId = new Map(result.tests.map((entry) => [entry.id, entry]))
  assert.equal(byId.get('assertion').status, 'failed')
  assert.equal(byId.get('assertion').failureKind, 'assertion')
  assert.equal(byId.get('crash').failureKind, 'exception')
  assert.equal(byId.get('skipped').status, 'skipped')
  assert.equal(byId.get('parent > child').status, 'passed')
  assert.equal(byId.get('parent > child').suite, 'parent')

  const hookText =
    line({
      event: 'test',
      status: 'fail',
      name: 'body',
      file: 'test/a.test.mjs',
      failureType: 'hookFailed',
      causeName: 'AssertionError',
    }) + line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 1 } })
  const hook = parseNodeTestOutput(raw({ reportText: hookText }), plan, selection)
  assert.equal(hook.tests[0].status, 'errored')
  assert.ok(hook.conditions.includes('setup-error'))

  const idPlan = buildNodeTestPlans([{ file: 'test/a.test.mjs', id: 'parent > child' }], profile)[0]
  const nested = parseNodeTestOutput(raw({ reportText }), idPlan, [{ file: 'test/a.test.mjs', id: 'parent > child' }])
  assert.equal(nested.tests[0].status, 'passed')
  assert.equal(nested.tests[0].id, 'parent > child')
})

test('classifies collection errors, dependency-missing, and malformed output fail-closed', () => {
  const collectionText =
    line({
      event: 'collection-error',
      file: 'test/a.test.mjs',
      name: 'test/a.test.mjs',
      failureType: 'testCodeFailure',
      message: 'SyntaxError: Unexpected end of input',
    }) + line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 1 } })
  const collection = parseNodeTestOutput(raw({ reportText: collectionText }), plan, selection)
  assert.ok(collection.conditions.includes('collection-error'))
  assert.equal(collection.tests.length, 0)

  const dependencyText =
    line({
      event: 'collection-error',
      file: 'test/a.test.mjs',
      name: 'test/a.test.mjs',
      failureType: 'testCodeFailure',
      message: 'ERR_MODULE_NOT_FOUND',
    }) + line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 1 } })
  const dependency = parseNodeTestOutput(raw({ reportText: dependencyText }), plan, selection)
  assert.ok(dependency.conditions.includes('collection-error'))
  assert.ok(dependency.conditions.includes('dependency-missing'))

  const malformed = parseNodeTestOutput(raw({ reportText: 'not json at all\n{broken\n' }), plan, selection)
  assert.ok(malformed.conditions.includes('unclassified'))
  assert.ok(malformed.conditions.includes('runner-crash'))
})

test('F24 exit-code mismatch and F25 in-run retry and F28 exit-code-only success', () => {
  const passSummary =
    line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 0, passed: 1, cancelled: 0 } }) +
    line({ event: 'test', status: 'pass', name: 't', file: 'test/a.test.mjs' })
  const mismatch = parseNodeTestOutput(raw({ exitCode: 1, reportText: passSummary }), plan, selection)
  assert.ok(mismatch.conditions.includes('exit-code-mismatch'))
  const reverse = parseNodeTestOutput(
    raw({
      exitCode: 0,
      reportText:
        line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 1 } }) +
        line({
          event: 'test',
          status: 'fail',
          name: 't',
          file: 'test/a.test.mjs',
          failureType: 'testCodeFailure',
          causeName: 'AssertionError',
        }),
    }),
    plan,
    selection,
  )
  assert.ok(reverse.conditions.includes('exit-code-mismatch'))

  const retry = parseNodeTestOutput(
    raw({ exitCode: 0, stdout: 'flakyFailure: test passed on retry', reportText: passSummary }),
    plan,
    selection,
  )
  assert.ok(retry.conditions.includes('in-run-retry'))

  const exitOnly = parseNodeTestOutput(raw({ exitCode: 0, stdout: 'OK\n', reportText: '' }), plan, selection)
  assert.ok(exitOnly.conditions.includes('runner-crash'))
})

test('F14 no matching test produces no-tests-discovered and not-run observations', () => {
  const idPlan = buildNodeTestPlans([{ file: 'test/a.test.mjs', id: 'missing' }], profile)[0]
  const reportText = line({
    event: 'summary',
    file: 'test/a.test.mjs',
    counts: { tests: 0, failed: 0, passed: 0, skipped: 0, cancelled: 0 },
  })
  const result = parseNodeTestOutput(raw({ exitCode: 0, reportText }), idPlan, [
    { file: 'test/a.test.mjs', id: 'missing' },
  ])
  assert.ok(result.conditions.includes('no-tests-discovered'))
  assert.equal(result.tests[0].status, 'not-run')
})

test('timeout, cancellation, and output limit short-circuit classification', () => {
  const timeout = parseNodeTestOutput(raw({ timedOut: true }), plan, selection)
  assert.equal(timeout.status, 'timeout')
  assert.ok(timeout.conditions.includes('timeout'))
  const cancelled = parseNodeTestOutput(raw({ cancelled: true }), plan, selection)
  assert.ok(cancelled.conditions.includes('cancelled'))
  const limited = parseNodeTestOutput(raw({ outputLimited: true }), plan, selection)
  assert.ok(limited.conditions.includes('output-limit'))
})

test('ambiguous test IDs are flagged instead of guessed', () => {
  const reportText =
    line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 2, failed: 0 } }) +
    line({ event: 'test', status: 'pass', name: 'same', classname: 'first', file: 'test/a.test.mjs' }) +
    line({ event: 'test', status: 'pass', name: 'same', classname: 'second', file: 'test/a.test.mjs' })
  const result = parseNodeTestOutput(raw({ exitCode: 0, reportText }), plan, [{ file: 'test/a.test.mjs', id: 'same' }])
  assert.ok(result.conditions.includes('ambiguous-test-id'))
  assert.equal(result.tests[0].status, 'not-run')
})
