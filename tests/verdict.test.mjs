import test from 'node:test'
import assert from 'node:assert/strict'
import { decideVerdict, transitionFor } from '../lib/core/verdict.js'

function makeRun(tests, conditions = []) {
  return {
    adapter: { id: 'stub', version: 1 },
    status: 'completed',
    exitCode: 1,
    signal: null,
    durationMs: 1,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    conditions,
    tests,
    summary: { tests: tests.length, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    stdout: '',
    stderr: '',
    reportText: '',
    logTruncated: false,
  }
}

const testObs = (status, failureKind, id = 't') => ({
  file: 'test/a.test.mjs',
  id,
  rawId: id,
  status,
  ...(failureKind ? { failureKind } : {}),
})

const change = { production: ['src/x.js'], tests: [], testInfrastructure: [], documentation: [] }
const noProd = { production: [], tests: ['test/a.test.mjs'], testInfrastructure: [], documentation: [] }

function decide(baseTests, candidateTests, overrides = {}) {
  return decideVerdict({
    base: makeRun(baseTests, overrides.baseConditions ?? []),
    candidate: makeRun(candidateTests, overrides.candidateConditions ?? []),
    change: overrides.change ?? change,
    strictAssertions: overrides.strictAssertions ?? false,
    repeats: overrides.repeats ?? 1,
    strictAssertions: overrides.strictAssertions ?? false,
    ...overrides.extra,
  })
}

const codesOf = (decision) => decision.reasons.map((reason) => reason.code)

test('verified requires fail-to-pass with assertion or exception; strict mode allows only assertion', () => {
  assert.equal(decide([testObs('failed', 'assertion')], [testObs('passed')]).verdict, 'verified')
  assert.equal(decide([testObs('failed', 'exception')], [testObs('passed')]).verdict, 'verified')
  const strict = decide([testObs('failed', 'exception')], [testObs('passed')], { strictAssertions: true })
  assert.equal(strict.verdict, 'inconclusive')
  assert.ok(codesOf(strict).includes('non-assertion-failure'))
})

test('not_verified for pass/pass, fail/fail, regression, skip, missing ID, and no production change', () => {
  assert.equal(decide([testObs('passed')], [testObs('passed')]).verdict, 'not_verified')
  const failFail = decide([testObs('failed', 'assertion')], [testObs('failed', 'assertion')])
  assert.equal(failFail.verdict, 'not_verified')
  assert.ok(codesOf(failFail).includes('candidate-still-fails'))
  const regression = decide([testObs('passed')], [testObs('failed', 'assertion')])
  assert.equal(regression.verdict, 'not_verified')
  assert.ok(codesOf(regression).includes('candidate-regression'))
  const skipped = decide([testObs('failed', 'assertion')], [testObs('skipped')])
  assert.equal(skipped.verdict, 'not_verified')
  assert.ok(codesOf(skipped).includes('candidate-skipped'))
  const missing = decide([testObs('failed', 'assertion')], [testObs('not-run')])
  assert.equal(missing.verdict, 'not_verified')
  assert.ok(codesOf(missing).includes('test-missing-in-candidate'))
  const noProdDec = decide([testObs('passed')], [testObs('passed')], { change: noProd })
  assert.equal(noProdDec.verdict, 'not_verified')
  assert.ok(codesOf(noProdDec).includes('no-production-change'))
  assert.ok(codesOf(noProdDec).includes('no-fail-to-pass'))
})

test('inconclusive for hooks, collection, timeout, output limit, crash, mismatch, retry, unclassified, and malformed conditions', () => {
  const cases = [
    [['setup-error'], [], 'base-setup-error'],
    [[], ['setup-error'], 'candidate-setup-error'],
    [['collection-error'], [], 'base-collection-error'],
    [[], ['collection-error'], 'candidate-collection-error'],
    [['timeout'], [], 'timeout'],
    [['output-limit'], [], 'output-limit'],
    [['runner-crash'], [], 'runner-crash'],
    [['exit-code-mismatch'], [], 'exit-code-mismatch'],
    [['in-run-retry'], [], 'in-run-retry'],
    [['unclassified'], [], 'unclassified'],
    [['ambiguous-test-id'], [], 'ambiguous-test-id'],
  ]
  for (const [baseConditions, candidateConditions, expectedCode] of cases) {
    const decision = decide([testObs('failed', 'assertion')], [testObs('passed')], { baseConditions, candidateConditions })
    assert.equal(decision.verdict, 'inconclusive', expectedCode)
    assert.ok(codesOf(decision).includes(expectedCode), `${expectedCode}: ${codesOf(decision)}`)
  }
  const hookError = decide([testObs('errored', 'assertion')], [testObs('passed')], { baseConditions: ['setup-error'] })
  assert.equal(hookError.verdict, 'inconclusive')
  const unclassifiedWithPass = decide([testObs('passed')], [testObs('passed')], { baseConditions: ['unclassified'] })
  assert.equal(unclassifiedWithPass.verdict, 'inconclusive')
})

test('blocked and error gates take precedence in the severity lattice', () => {
  const blocked = decide([testObs('failed', 'assertion')], [testObs('passed')], {
    extra: { gates: [{ code: 'approval-rejected' }] },
  })
  assert.equal(blocked.verdict, 'blocked')
  assert.deepEqual(codesOf(blocked), ['approval-rejected'])

  const dependency = decide([testObs('passed')], [testObs('passed')], {
    baseConditions: ['collection-error', 'dependency-missing'],
    candidateConditions: ['collection-error', 'dependency-missing'],
  })
  assert.equal(dependency.verdict, 'blocked')
  assert.ok(codesOf(dependency).includes('dependency-missing'))

  const cancelled = decide([], [], { baseConditions: ['cancelled'] })
  assert.equal(cancelled.verdict, 'blocked')
  assert.ok(codesOf(cancelled).includes('cancelled'))

  const noneDiscovered = decide([testObs('not-run')], [testObs('not-run')])
  assert.equal(noneDiscovered.verdict, 'blocked')
  assert.ok(codesOf(noneDiscovered).includes('no-tests-discovered'))

  const missingOnBase = decide([testObs('not-run')], [testObs('passed')])
  assert.equal(missingOnBase.verdict, 'inconclusive')
  assert.ok(codesOf(missingOnBase).includes('test-missing-on-base'))

  const error = decide([], [], { extra: { cleanupError: 'cannot remove' } })
  assert.equal(error.verdict, 'error')
  assert.deepEqual(codesOf(error), ['cleanup-failed'])
  const internal = decide([], [], { extra: { internalError: 'boom' } })
  assert.equal(internal.verdict, 'error')
  assert.deepEqual(codesOf(internal), ['internal-error'])
})

test('flaky repeats, control, order dependence, and gateway conditions are inconclusive', () => {
  const flaky = decide([testObs('failed', 'assertion')], [testObs('passed')], {
    repeats: 3,
    extra: {
      attempts: {
        base: new Map([['test/a.test.mjs\u0000t', ['failed', 'passed', 'failed']]]),
        candidate: new Map([['test/a.test.mjs\u0000t', ['passed', 'passed', 'failed']]]),
      },
    },
  })
  assert.equal(flaky.verdict, 'inconclusive')
  assert.ok(codesOf(flaky).includes('flaky'))

  const stable = decide([testObs('failed', 'assertion')], [testObs('passed')], {
    repeats: 3,
    extra: {
      attempts: {
        base: new Map([['test/a.test.mjs\u0000t', ['failed', 'failed', 'failed']]]),
        candidate: new Map([['test/a.test.mjs\u0000t', ['passed', 'passed', 'passed']]]),
      },
    },
  })
  assert.equal(stable.verdict, 'verified')

  const control = decide([testObs('failed', 'assertion')], [testObs('passed')], { extra: { controlDiverged: true } })
  assert.equal(control.verdict, 'inconclusive')
  assert.ok(codesOf(control).includes('control-diverged'))
  const order = decide([testObs('failed', 'assertion')], [testObs('passed')], { extra: { orderDependent: true } })
  assert.equal(order.verdict, 'inconclusive')
  assert.ok(codesOf(order).includes('order-dependent'))
  const infra = decide([], [], {
    extra: { gateInconclusive: [{ code: 'test-infrastructure-differs' }], skipDiscoveryCheck: true },
  })
  assert.equal(infra.verdict, 'inconclusive')
  assert.ok(codesOf(infra).includes('test-infrastructure-differs'))
})

test('pass-to-pass context tests are allowed beside one fail-to-pass but never verify alone', () => {
  const verified = decide(
    [testObs('failed', 'assertion', 'target'), testObs('passed', 'undefined', 'context')],
    [testObs('passed', undefined, 'target'), testObs('passed', undefined, 'context')],
  )
  assert.equal(verified.verdict, 'verified')
  assert.equal(verified.transitions.find((entry) => entry.id === 'context').transition, 'pass-to-pass')
  const alone = decide([testObs('passed')], [testObs('passed')])
  assert.equal(alone.verdict, 'not_verified')
})

test('transition mapping covers all enum values', () => {
  const side = (status) => ({ status })
  assert.equal(transitionFor(side('passed'), side('passed')), 'pass-to-pass')
  assert.equal(transitionFor(side('passed'), side('failed')), 'pass-to-fail')
  assert.equal(transitionFor(side('failed'), side('passed')), 'fail-to-pass')
  assert.equal(transitionFor(side('timeout'), side('failed')), 'fail-to-fail')
  assert.equal(transitionFor(side('passed'), side('skipped')), 'skipped')
  assert.equal(transitionFor(side('not-run'), side('passed')), 'not-run')
  assert.equal(transitionFor(side('skipped'), side('passed')), 'other')
})
