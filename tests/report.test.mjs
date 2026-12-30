import test from 'node:test'
import assert from 'node:assert/strict'
import Ajv2020 from 'ajv/dist/2020.js'
import {
  createEmptyReport,
  renderCtrf,
  renderJunit,
  renderReportJson,
  renderReportMarkdown,
} from '../lib/core/report.js'
import { readSchema } from '../lib/core/schema.js'
import { redactExcerpt, redactText, boundUtf8 } from '../lib/core/redact.js'

const schema = await readSchema()
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

function sampleReport() {
  const report = createEmptyReport(new Date('2026-12-30T10:00:00.000Z'), 'verified')
  report.reasons = [
    { code: 'fail-to-pass', message: 'At least one selected test failed on base and passed on candidate.' },
  ]
  report.warnings = ['candidate-modifies-existing-test']
  report.repository = { root: '/repo', remote: 'https://example.invalid/owner/repo.git' }
  report.revisions = {
    base: { commit: 'a'.repeat(40), tree: 'c'.repeat(40) },
    candidate: { commit: 'b'.repeat(40), tree: 'd'.repeat(40) },
  }
  report.change = { production: ['src/x.mjs'], tests: ['test/a.test.mjs'], testInfrastructure: [], documentation: [] }
  report.selection = { tests: [{ file: 'test/a.test.mjs', id: 't' }], provenance: 'explicit' }
  report.testOverlay = {
    mode: 'candidate-to-base',
    files: [
      { path: 'test/a.test.mjs', baseHash: null, candidateHash: `sha256:${'e'.repeat(64)}`, overlayApplied: true },
    ],
  }
  report.commandProfile = {
    id: 'node-test',
    executable: '/usr/bin/node',
    argv: ['--test'],
    cwd: '<worktree>',
    envPolicy: { allowed: ['PATH'], set: { TZ: 'UTC' } },
  }
  report.runs = {
    base: {
      adapter: { id: 'node-test-reporter-v2', version: 1 },
      status: 'completed',
      exitCode: 1,
      signal: null,
      durationMs: 12,
      conditions: [],
      summary: { tests: 1, passed: 0, failed: 1, errored: 0, skipped: 0, notRun: 0 },
      log: { truncated: false, path: null },
    },
    candidate: {
      adapter: { id: 'node-test-reporter-v2', version: 1 },
      status: 'completed',
      exitCode: 0,
      signal: null,
      durationMs: 10,
      conditions: [],
      summary: { tests: 1, passed: 1, failed: 0, errored: 0, skipped: 0, notRun: 0 },
      log: { truncated: false, path: null },
    },
  }
  report.tests = [
    {
      file: 'test/a.test.mjs',
      id: 't',
      rawId: 't',
      base: { status: 'failed', failureKind: 'assertion', durationMs: 3, excerpt: 'AssertionError' },
      candidate: { status: 'passed', durationMs: 2 },
      transition: 'fail-to-pass',
    },
  ]
  report.determinism = { repeats: 1, controlRun: false, attempts: [] }
  report.environment.runner = { name: 'node:test', version: '>=24.22.3 <25' }
  report.environment.git = '2.43.0'
  report.cleanup = { worktreesRemoved: true, errors: [] }
  return report
}

test('report v2 validates against schema/stark-proof-v2.json', () => {
  const report = sampleReport()
  assert.equal(validate(report), true, JSON.stringify(validate.errors, null, 2))
})

test('minimal blocked and error reports also validate against the schema', () => {
  for (const verdict of ['blocked', 'error', 'inconclusive', 'not_verified']) {
    const report = createEmptyReport(new Date(), verdict)
    report.reasons = [
      {
        code: verdict === 'blocked' ? 'approval-rejected' : verdict === 'error' ? 'internal-error' : 'timeout',
        message: 'x',
      },
    ]
    assert.equal(validate(report), true, JSON.stringify(validate.errors, null, 2))
  }
})

test('invalid reports fail schema validation', () => {
  const report = sampleReport()
  report.verdict = 'maybe'
  assert.equal(validate(report), false)
})

test('JSON and Markdown reports contain verdict, reasons, hints, transitions, overlay, and environment', () => {
  const report = sampleReport()
  const json = JSON.parse(renderReportJson(report))
  assert.equal(json.schemaVersion, 2)
  assert.equal(json.verdict, 'verified')
  const markdown = renderReportMarkdown(report)
  assert.match(markdown, /# StarkProof result/)
  assert.match(markdown, /\*\*Verdict:\*\* verified/)
  assert.match(markdown, /fail-to-pass/)
  assert.match(markdown, /How to fix/)
  assert.match(markdown, /test\/a\.test\.mjs/)
  assert.match(markdown, /overlaid/i)
  assert.match(markdown, /node:test/)
  assert.match(markdown, /not proof|does not prove/i)
})

test('CTRF and JUnit renderers produce machine-readable output', () => {
  const report = sampleReport()
  const ctrf = renderCtrf(report)
  assert.equal(ctrf.results.summary.tests, 1)
  assert.equal(ctrf.results.summary.passed, 1)
  assert.equal(ctrf.results.tests[0].name, 't')
  const junit = renderJunit(report)
  assert.match(junit, /<testsuites/)
  assert.match(junit, /<testcase name="test\/a\.test\.mjs#t"/)
})

test('redaction masks secrets and bounds excerpts', () => {
  const text = [
    'AWS_SECRET_ACCESS_KEY=supersecretvalue',
    'Authorization: Bearer abcdefghijklmnop',
    'password="hunter2"',
    'token=ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'url=https://user:pass@example.com/repo.git',
  ].join('\n')
  const redacted = redactText(text)
  assert.equal(redacted.includes('supersecretvalue'), false)
  assert.equal(redacted.includes('abcdefghijklmnop'), false)
  assert.equal(redacted.includes('hunter2'), false)
  assert.equal(redacted.includes('ghp_abcdef'), false)
  assert.equal(redacted.includes('user:pass'), false)
  assert.match(redacted, /\[REDACTED\]/)
  const excerpt = redactExcerpt(`${'secret=abc123 '.repeat(400)}`)
  assert.ok(Buffer.byteLength(excerpt) <= 2048 + 32)
  assert.equal(excerpt.includes('abc123'), false)
  assert.ok(boundUtf8('héllo wörld', 8).length > 0)
})
