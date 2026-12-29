import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyNodeTestResult,
  parseSummary,
  runNodeTests,
} from '../src/node-runner.mjs'

test('parses Node TAP summaries only when every required field is present', () => {
  assert.deepEqual(parseSummary('# tests 2\n# pass 1\n# fail 1\n# cancelled 0'), {
    tests: 2,
    pass: 1,
    fail: 1,
    cancelled: 0,
  })
  assert.equal(parseSummary('# tests 1\n# pass 1'), undefined)
  assert.equal(parseSummary('# tests 0\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0'), undefined)
})

test('classifies only assertion-coded failures as assertion failures', () => {
  const result = (overrides = {}) => ({
    stdout: '# tests 1\n# pass 0\n# fail 1\n# cancelled 0\n',
    exitCode: 1,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    ...overrides,
  })
  assert.equal(classifyNodeTestResult(result({
    stdout: `${result().stdout}not ok 1 - catches bug\n  error: AssertionError\n  code: 'ERR_ASSERTION'\n`,
  })), 'assertion-failure')
  assert.equal(classifyNodeTestResult(result({
    stdout: `${result().stdout}not ok 1 - setup failed\n  error: missing import\n`,
  })), 'unclassified')
  assert.equal(classifyNodeTestResult(result({
    stdout: `${result().stdout}# code: 'ERR_ASSERTION'\n`,
  })), 'unclassified')
  assert.equal(classifyNodeTestResult(result({ timedOut: true })), 'timeout')
  assert.equal(classifyNodeTestResult(result({ cancelled: true })), 'cancelled')
  assert.equal(classifyNodeTestResult(result({ outputLimited: true })), 'unclassified')
})

test('does not pass on zero discovered tests or missing TAP summaries', () => {
  assert.equal(classifyNodeTestResult({
    stdout: '# tests 0\n# pass 0\n# fail 0\n# cancelled 0\n',
    exitCode: 0,
  }), 'not-discovered')
  assert.equal(classifyNodeTestResult({ stdout: 'not TAP', exitCode: 0 }), 'unclassified')
})

test('rejects symlinks and traversal before invoking the runner', async () => {
  await assert.rejects(runNodeTests(process.cwd(), ['../README.md']), /Unsafe test path/)
})

test('runs an explicitly selected file with the built-in Node test runner', async () => {
  const result = await runNodeTests(process.cwd(), ['tests/contract.test.mjs'], {
    timeoutMs: 10_000,
  })

  assert.equal(result.adapter, 'node-test-tap-v1')
  assert.equal(result.discovered, true)
  assert.equal(result.outcome, 'passed')
})
