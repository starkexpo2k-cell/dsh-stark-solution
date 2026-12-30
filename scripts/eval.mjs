#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import Ajv2020 from 'ajv/dist/2020.js'
import { fixtures } from '../tests/fixtures/corpus.mjs'
import { readSchema } from '../lib/core/schema.js'

const args = new Set(process.argv.slice(2))
const jsonOnly = args.has('--json')
const filter = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length)
const schema = await readSchema()
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

const selected = filter ? fixtures.filter((fixture) => fixture.id === filter) : fixtures
const rows = []
let falseVerified = 0
let mismatches = 0
let invalid = 0

for (const fixture of selected) {
  const started = Date.now()
  let report
  let error
  try {
    report = await fixture.run()
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  }
  const verdict = report?.verdict ?? 'error'
  const ok = !error && verdict === fixture.expected && (!report?.$schema || validate(report) !== false)
  const isFalseVerified = verdict === 'verified' && fixture.expected !== 'verified'
  if (isFalseVerified) falseVerified += 1
  if (!error && verdict !== fixture.expected) mismatches += 1
  if (report && report.schemaVersion !== undefined && !validate(report)) invalid += 1
  rows.push({
    id: fixture.id,
    title: fixture.title,
    expected: fixture.expected,
    verdict,
    pass: ok,
    falseVerified: isFalseVerified,
    reasonCodes: Array.isArray(report?.reasons) ? report.reasons.map((reason) => reason.code) : [],
    durationMs: Date.now() - started,
    ...(error ? { error } : {}),
  })
}

const summary = {
  fixtures: rows.length,
  passed: rows.filter((row) => row.pass).length,
  failed: rows.filter((row) => !row.pass).length,
  falseVerified,
  verdictMismatches: mismatches,
  schemaInvalid: invalid,
  rows,
}

if (jsonOnly) {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
} else {
  for (const row of rows) {
    process.stdout.write(`${row.pass ? 'PASS' : 'FAIL'} ${row.id} expected=${row.expected} got=${row.verdict} [${row.reasonCodes.join(',')}] ${row.title}\n`)
    if (row.error) process.stdout.write(`  error: ${row.error}\n`)
  }
  process.stdout.write(`\nfixtures=${summary.fixtures} passed=${summary.passed} failed=${summary.failed} false-verified=${summary.falseVerified} schema-invalid=${summary.schemaInvalid}\n`)
}

if (falseVerified > 0 || mismatches > 0 || invalid > 0 || summary.failed > 0) process.exit(1)
