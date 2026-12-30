#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import { readSchema } from '../lib/core/schema.js'

const args = new Set(process.argv.slice(2))
const jsonOnly = args.has('--json')
const filter = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length)
const schema = await readSchema()
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

const fixtureRoot = join('tests', 'fixtures', 'node-test')
const directories = (await readdir(fixtureRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .filter((name) => filter === undefined || name.startsWith(`${filter}-`))

const rows = []
let falseVerified = 0
let mismatches = 0
let invalid = 0

for (const directory of directories) {
  const full = join(fixtureRoot, directory)
  const expected = JSON.parse(await readFile(join(full, 'expected.json'), 'utf8'))
  const started = Date.now()
  let report
  let error
  try {
    const module = await import(pathToFileURL(join(process.cwd(), full, 'generator.mjs')).href)
    report = await module.run()
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  }
  const verdict = report?.verdict ?? 'error'
  const schemaOk = !report?.$schema || validate(report) !== false
  const neverViolated = Array.isArray(expected.never) && expected.never.includes(verdict)
  const ok = !error && verdict === expected.verdict && schemaOk && !neverViolated
  const isFalseVerified = verdict === 'verified' && expected.verdict !== 'verified'
  if (isFalseVerified) falseVerified += 1
  if (!error && verdict !== expected.verdict) mismatches += 1
  if (report && report.schemaVersion !== undefined && !validate(report)) invalid += 1
  rows.push({
    id: directory.split('-')[0],
    title: directory,
    expected: expected.verdict,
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
    process.stdout.write(
      `${row.pass ? 'PASS' : 'FAIL'} ${row.id} expected=${row.expected} got=${row.verdict} [${row.reasonCodes.join(',')}] ${row.title}\n`,
    )
    if (row.error) process.stdout.write(`  error: ${row.error}\n`)
  }
  process.stdout.write(
    `\nfixtures=${summary.fixtures} passed=${summary.passed} failed=${summary.failed} false-verified=${summary.falseVerified} schema-invalid=${summary.schemaInvalid}\n`,
  )
}

if (falseVerified > 0 || mismatches > 0 || invalid > 0 || summary.failed > 0) process.exit(1)
