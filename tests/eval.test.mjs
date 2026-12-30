import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtures } from './fixtures/corpus.mjs'

test('fixture corpus defines F01 through F28 with unique IDs and valid expectations', () => {
  assert.equal(fixtures.length, 28)
  assert.deepEqual(
    fixtures.map((fixture) => fixture.id),
    Array.from({ length: 28 }, (_, index) => `F${String(index + 1).padStart(2, '0')}`),
  )
  const allowed = new Set(['verified', 'not_verified', 'inconclusive', 'blocked', 'error'])
  for (const fixture of fixtures) {
    assert.equal(typeof fixture.title, 'string')
    assert.equal(typeof fixture.run, 'function')
    assert.ok(allowed.has(fixture.expected), fixture.id)
  }
})

test('no fixture expects verified for a non-regression scenario', () => {
  const verified = fixtures.filter((fixture) => fixture.expected === 'verified').map((fixture) => fixture.id)
  assert.deepEqual(verified, ['F01', 'F02', 'F08', 'F10', 'F20'])
})
