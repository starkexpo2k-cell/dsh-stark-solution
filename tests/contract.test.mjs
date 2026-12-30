import test from 'node:test'
import assert from 'node:assert/strict'
import { exitCodeForVerdict, InputError, validateProofInput } from '../lib/core/contract.js'

const hash = (digit) => digit.repeat(40)
const baseRequest = {
  repoPath: '/work/repo',
  baseCommit: hash('a'),
  candidateCommit: hash('b'),
  tests: [{ file: 'test/fix.test.mjs', id: 'works' }],
}

test('validates, normalises, sorts, and freezes a proof request', () => {
  const input = validateProofInput({
    ...baseRequest,
    tests: [{ file: 'test/z.test.mjs' }, { file: 'test/a.test.mjs', id: '  named  ' }],
  })
  assert.equal(input.timeoutMs, 120_000)
  assert.equal(input.repeats, 1)
  assert.equal(input.profile, 'node-test')
  assert.equal(input.dependencyPolicy, 'none')
  assert.equal(input.strictAssertions, false)
  assert.deepEqual(input.tests, [{ file: 'test/a.test.mjs', id: 'named' }, { file: 'test/z.test.mjs' }])
  assert.equal(Object.isFrozen(input), true)
  assert.equal(Object.isFrozen(input.tests), true)
  assert.equal(Object.isFrozen(input.tests[0]), true)
})

test('rejects mutable refs, identical commits, wrong fields, and unsafe paths', () => {
  assert.throws(() => validateProofInput({ ...baseRequest, baseCommit: 'main' }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, candidateCommit: hash('a') }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, extra: true }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: '../x.test.mjs' }] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: '/x.test.mjs' }] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: 'a\\b.test.mjs' }] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: 'a\0b' }] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: 'x'.repeat(513) }] }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, tests: [{ file: 'a.test.mjs', id: '' }] }), InputError)
  assert.throws(
    () => validateProofInput({ ...baseRequest, tests: [{ file: 'a.test.mjs' }, { file: 'a.test.mjs' }] }),
    InputError,
  )
  assert.throws(() => validateProofInput({ ...baseRequest, repeats: 0 }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, repeats: 6 }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, timeoutMs: 999 }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, timeoutMs: 600_001 }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, dependencyPolicy: 'auto' }), InputError)
  assert.throws(() => validateProofInput({ ...baseRequest, dependencyPolicy: 'approved-setup' }), InputError)
  assert.throws(
    () =>
      validateProofInput({
        ...baseRequest,
        setupCommands: [
          ['npm', 'x'],
          ['a', 1],
        ],
      }),
    InputError,
  )
  assert.throws(() => validateProofInput({ ...baseRequest, strictAssertions: 'yes' }), InputError)
  assert.throws(
    () =>
      validateProofInput({ ...baseRequest, tests: Array.from({ length: 21 }, (_, i) => ({ file: `t${i}.test.mjs` })) }),
    InputError,
  )
})

test('accepts approved-setup with explicit argv and 64-character commit hashes', () => {
  const input = validateProofInput({
    ...baseRequest,
    baseCommit: 'a'.repeat(64),
    candidateCommit: 'b'.repeat(64),
    dependencyPolicy: 'approved-setup',
    setupCommands: [['npm', 'ci']],
  })
  assert.equal(input.dependencyPolicy, 'approved-setup')
  assert.deepEqual(input.setupCommands, [['npm', 'ci']])
})

test('validation is fail-closed over generated hostile inputs', () => {
  const payloads = [
    null,
    undefined,
    1,
    'text',
    [],
    {},
    { ...baseRequest, repoPath: '' },
    { ...baseRequest, repoPath: 'x'.repeat(4097) },
    { ...baseRequest, baseCommit: 'g'.repeat(40) },
    { ...baseRequest, tests: [{ file: './a.test.mjs' }] },
    { ...baseRequest, tests: [{ file: 'a//b.test.mjs' }] },
    { ...baseRequest, tests: [{ file: 'a.test.mjs', bogus: 1 }] },
    { ...baseRequest, profile: '' },
    { ...baseRequest, outputPath: '' },
    { ...baseRequest, setupCommands: 'npm ci' },
    { ...baseRequest, setupCommands: [[]] },
  ]
  const alphabet = ['a', 'b', '/', '\\', '.', '..', '#', '\0', ' ']
  for (let index = 0; index < 200; index += 1) {
    let value = ''
    const length = index % 12
    for (let i = 0; i < length; i += 1) {
      value += alphabet[(index * 7 + i * 3) % alphabet.length]
    }
    payloads.push({ ...baseRequest, tests: [{ file: value }] })
  }
  for (const payload of payloads) {
    try {
      const resolved = validateProofInput(payload)
      for (const entry of resolved.tests) {
        assert.equal(entry.file.startsWith('/'), false)
        assert.equal(
          entry.file.split('/').some((part) => part === '..' || part === '.' || part === ''),
          false,
        )
        assert.equal(entry.file.includes('\\'), false)
        assert.equal(entry.file.includes('\0'), false)
      }
    } catch (error) {
      assert.ok(error instanceof InputError, `unexpected error for ${JSON.stringify(payload)}: ${error}`)
    }
  }
})

test('verdict exit codes follow DEC-04', () => {
  assert.equal(exitCodeForVerdict('verified'), 0)
  assert.equal(exitCodeForVerdict('not_verified'), 1)
  assert.equal(exitCodeForVerdict('inconclusive'), 2)
  assert.equal(exitCodeForVerdict('blocked'), 3)
  assert.equal(exitCodeForVerdict('error'), 4)
})
