import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { renderReasonCodes } from '../scripts/gen-reason-codes.mjs'

test('docs/reason-codes.md matches the compiled reason catalogue', async () => {
  const expected = renderReasonCodes()
  const actual = await readFile(new URL('../docs/reason-codes.md', import.meta.url), 'utf8')
  assert.equal(actual, expected)
  assert.match(actual, /`fail-to-pass` \| `verified`/)
  assert.match(actual, /`cleanup-failed` \| `error`/)
})

test('locale/en.json contains the required English presentation strings', async () => {
  const locale = JSON.parse(await readFile(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.equal(locale.locale, 'en')
  assert.equal(locale.toolName, 'stark_proof')
  assert.match(locale.displayReason, /Allow StarkProof/)
  assert.match(locale.backgroundStarted, /\{\{jobId\}\}/)
  assert.match(locale.scopeReminder, /not whole-patch correctness/)
  for (const verdict of ['verified', 'not_verified', 'inconclusive', 'blocked', 'error']) {
    assert.equal(typeof locale.verdicts[verdict], 'string')
  }
  assert.equal(locale.meta.title, 'Stark Solution')
  assert.match(locale.meta.description, /StarkProof/)
  assert.match(locale.toolDescription, /StarkProof/)
})
