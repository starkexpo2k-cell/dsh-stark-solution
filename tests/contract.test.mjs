import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyComparison, InputError, validateProofInput } from '../src/contract.mjs'

const hash = (digit) => digit.repeat(40)

test('validates and freezes a well-formed proof request', () => {
  const input = validateProofInput({
    repoPath: '/work/repo',
    baseCommit: hash('a'),
    candidateCommit: hash('b'),
    testFiles: ['test/fix.test.mjs'],
  })

  assert.equal(input.timeoutMs, 120_000)
  assert.equal(Object.isFrozen(input), true)
  assert.equal(Object.isFrozen(input.testFiles), true)
})

test('rejects mutable refs, identical commits, and unsafe test paths', () => {
  const valid = {
    repoPath: '/work/repo',
    baseCommit: hash('a'),
    candidateCommit: hash('b'),
    testFiles: ['test/fix.test.mjs'],
  }

  assert.throws(() => validateProofInput({ ...valid, baseCommit: 'main' }), InputError)
  assert.throws(() => validateProofInput({ ...valid, candidateCommit: hash('a') }), InputError)
  assert.throws(() => validateProofInput({ ...valid, extra: true }), InputError)
  assert.throws(() => validateProofInput({ ...valid, testFiles: ['x'.repeat(513)] }), InputError)
  assert.throws(() => validateProofInput({ ...valid, testFiles: ['../outside.test.mjs'] }), InputError)
  assert.throws(() => validateProofInput({ ...valid, testFiles: ['/outside.test.mjs'] }), InputError)
  assert.throws(() => validateProofInput({ ...valid, testFiles: ['test\\outside.test.mjs'] }), InputError)
})

test('only an assertion failure on base followed by a pass is verified', () => {
  const passed = { discovered: true, outcome: 'passed' }
  const assertionFailure = { discovered: true, outcome: 'assertion-failure' }

  assert.equal(classifyComparison(assertionFailure, passed), 'verified')
  assert.equal(classifyComparison(passed, passed), 'not_verified')
  assert.equal(classifyComparison(assertionFailure, assertionFailure), 'not_verified')
  assert.equal(classifyComparison({ discovered: true, outcome: 'setup-error' }, passed), 'inconclusive')
  assert.equal(classifyComparison({ discovered: false, outcome: 'passed' }, passed), 'inconclusive')
})
