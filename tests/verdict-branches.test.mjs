import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTransitions, decideVerdict } from '../lib/core/verdict.js'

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

const testObs = (status, failureKind, extra = {}) => ({
  file: 'test/a.test.mjs',
  id: 't',
  rawId: 't',
  status,
  ...(failureKind ? { failureKind } : {}),
  ...extra,
})

const change = { production: ['src/x.js'], tests: [], testInfrastructure: [], documentation: [] }

function decide(base, candidate, overrides = {}) {
  return decideVerdict({
    base,
    candidate,
    change: overrides.change ?? change,
    strictAssertions: overrides.strictAssertions ?? false,
    repeats: overrides.repeats ?? 1,
    ...overrides.extra,
  })
}

test('transition observations cover missing sides and optional fields', () => {
  const rich = testObs('passed', undefined, { durationMs: 12, excerpt: 'out', suite: 'Suite' })
  const empty = makeRun([])
  assert.deepEqual(buildTransitions(empty, empty), [])
  const candidateOnly = buildTransitions(empty, makeRun([rich]))
  assert.equal(candidateOnly.length, 1)
  assert.equal(candidateOnly[0].base.status, 'not-run')
  assert.equal(candidateOnly[0].candidate.durationMs, 12)
  assert.equal(candidateOnly[0].candidate.excerpt, 'out')
  assert.equal(candidateOnly[0].suite, 'Suite')

  const baseOnly = buildTransitions(makeRun([rich]), empty, { base: new Map(), candidate: new Map() })
  assert.equal(baseOnly.length, 1)
  assert.equal(baseOnly[0].candidate.status, 'not-run')
  assert.equal(baseOnly[0].base.attemptStatuses, undefined)

  const withAttempts = buildTransitions(makeRun([rich]), makeRun([rich]), {
    base: new Map([['test/a.test.mjs\u0000t', ['passed', 'passed']]]),
    candidate: new Map([['test/a.test.mjs\u0000t', ['passed', 'passed']]]),
  })
  assert.deepEqual(withAttempts[0].base.attemptStatuses, ['passed', 'passed'])
  assert.deepEqual(withAttempts[0].candidate.attemptStatuses, ['passed', 'passed'])

  const baseMapOnly = buildTransitions(makeRun([rich]), makeRun([rich]), {
    base: new Map([['test/a.test.mjs\u0000t', ['passed']]]),
  })
  assert.deepEqual(baseMapOnly[0].candidate.attemptStatuses, undefined)
  const candidateMapOnly = buildTransitions(makeRun([rich]), makeRun([rich]), {
    candidate: new Map([['test/a.test.mjs\u0000t', ['passed']]]),
  })
  assert.deepEqual(candidateMapOnly[0].base.attemptStatuses, undefined)
})

test('candidate cancellation and single-side dependency missing are blocked', () => {
  const cancelled = decide(makeRun([testObs('failed', 'assertion')]), makeRun([testObs('passed')], ['cancelled']))
  assert.equal(cancelled.verdict, 'blocked')
  assert.ok(cancelled.reasons.some((reason) => reason.code === 'cancelled'))

  const dependency = decide(
    makeRun([testObs('failed', 'assertion')], ['dependency-missing']),
    makeRun([testObs('passed')]),
  )
  assert.equal(dependency.verdict, 'blocked')
  assert.ok(
    dependency.reasons.some(
      (reason) => reason.code === 'dependency-missing' && /Detected on: base/.test(reason.message),
    ),
  )
})

test('strict assertions accept assertion fail-to-pass and repeats without attempts do not crash', () => {
  const strict = decide(makeRun([testObs('failed', 'assertion')]), makeRun([testObs('passed')]), {
    strictAssertions: true,
  })
  assert.equal(strict.verdict, 'verified')
  const repeated = decide(makeRun([testObs('failed', 'assertion')]), makeRun([testObs('passed')]), { repeats: 3 })
  assert.equal(repeated.verdict, 'verified')
})

test('error reports both codes and explicit empty gate lists are accepted', () => {
  const both = decide(makeRun([testObs('failed', 'assertion')]), makeRun([testObs('passed')]), {
    extra: { internalError: 'io', cleanupError: 'rm', gates: [], gateInconclusive: [] },
  })
  assert.equal(both.verdict, 'error')
  assert.deepEqual(
    both.reasons.map((reason) => reason.code),
    ['internal-error', 'cleanup-failed'],
  )
})

test('missing selected test on base and no production change branches are reachable', () => {
  const missingBase = decide(makeRun([]), makeRun([testObs('passed')]))
  assert.equal(missingBase.verdict, 'inconclusive')
  assert.ok(missingBase.reasons.some((reason) => reason.code === 'test-missing-on-base'))
  const noProd = decide(makeRun([testObs('passed')]), makeRun([testObs('passed')]), {
    change: { production: [], tests: ['test/a.test.mjs'], testInfrastructure: [], documentation: [] },
  })
  assert.equal(noProd.verdict, 'not_verified')
  assert.ok(noProd.reasons.some((reason) => reason.code === 'no-production-change'))
})
