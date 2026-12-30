import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createEmptyReport, renderSarif } from '../lib/core/report.js'
import { presentationMeta } from '../lib/dsh/presentation-meta.js'
import * as plugin from '../lib/dsh/plugin.js'

test('SARIF 2.1.0 export contains tool metadata, rules, locations, and verdict properties', () => {
  const report = createEmptyReport(new Date('2026-12-30T00:00:00.000Z'), 'verified')
  report.reasons = [{ code: 'fail-to-pass', message: 'Selected test failed on base and passed on candidate.' }]
  report.tests = [
    {
      file: 'test/regression.test.mjs',
      id: 'regression',
      rawId: 'regression',
      base: { status: 'failed', failureKind: 'assertion' },
      candidate: { status: 'passed' },
      transition: 'fail-to-pass',
    },
  ]
  const sarif = JSON.parse(renderSarif(report))
  assert.equal(sarif.version, '2.1.0')
  assert.equal(sarif.runs[0].tool.driver.name, 'StarkProof')
  assert.equal(sarif.runs[0].results.length, 1)
  assert.equal(sarif.runs[0].results[0].ruleId, 'test-fail-to-pass')
  assert.equal(sarif.runs[0].results[0].level, 'note')
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'test/regression.test.mjs')
  assert.equal(sarif.runs[0].properties.verdict, 'verified')
})

test('report schema v2 is frozen with a matching hash', async () => {
  const schema = await readFile(new URL('../schema/stark-proof-v2.json', import.meta.url))
  const freeze = JSON.parse(await readFile(new URL('../schema/stark-proof-v2.freeze.json', import.meta.url), 'utf8'))
  assert.equal(freeze.schemaVersion, 2)
  assert.equal(createHash('sha256').update(schema).digest('hex'), freeze.hash)
})

test('DSH presentation meta toolCard is exported from the plugin and stays under 8 KiB', () => {
  assert.equal(typeof plugin.presentationMeta.toolCard, 'function')
  assert.equal(plugin.presentationMeta.maxToolCardBytes, 8192)
  const huge = {
    verdict: 'inconclusive',
    reasons: Array.from({ length: 200 }, () => ({ code: 'unclassified', message: 'x'.repeat(200) })),
    transitions: Array.from({ length: 100 }, () => ({
      file: 'test/a.test.mjs',
      id: 't',
      base: 'failed',
      candidate: 'passed',
      transition: 'fail-to-pass',
    })),
  }
  const card = presentationMeta.toolCard(huge)
  assert.ok(Buffer.byteLength(card, 'utf8') <= 8192)
  assert.match(card, /^\uFEFF?StarkProof: inconclusive/)
  assert.ok(Buffer.byteLength(card, 'utf8') <= 8192)
  assert.match(card, /truncated/)
  assert.equal(presentationMeta.toolCard(null), 'StarkProof result unavailable.')
  assert.equal(presentationMeta.toolCard({ kind: 'background', jobId: 'job-1' }), 'StarkProof: background job job-1')
})
