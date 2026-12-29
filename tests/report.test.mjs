import test from 'node:test'
import assert from 'node:assert/strict'
import { renderReportJson, renderReportMarkdown } from '../src/report.mjs'

const report = {
  schemaVersion: 1,
  createdAt: '2025-01-02T03:04:05.000Z',
  baseCommit: 'a'.repeat(40),
  candidateCommit: 'b'.repeat(40),
  testFiles: ['test/path|with-pipe.mjs'],
  verdict: 'verified',
  runs: {
    base: { outcome: 'assertion-failure' },
    candidate: { outcome: 'passed' },
  },
}

test('renders complete versioned JSON evidence', () => {
  assert.deepEqual(JSON.parse(renderReportJson(report)), report)
})

test('escapes report values in the Markdown table', () => {
  const markdown = renderReportMarkdown(report)

  assert.match(markdown, /\| Verdict \| verified \|/)
  assert.match(markdown, /test\/path\\\|with-pipe\.mjs/)
  assert.match(markdown, /\| Base outcome \| assertion-failure \|/)
})
