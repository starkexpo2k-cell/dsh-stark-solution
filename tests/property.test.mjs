import test from 'node:test'
import assert from 'node:assert/strict'
import { InputError, validateProofInput } from '../lib/core/contract.js'
import { decideVerdict, transitionFor } from '../lib/core/verdict.js'
import { redactText } from '../lib/core/redact.js'
import { createEmptyReport } from '../lib/core/report.js'

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (rand, values) => values[Math.floor(rand() * values.length)]

test('generated hostile inputs either validate safely or throw InputError', () => {
  const rand = mulberry32(0x57a4c)
  const commits = ['a'.repeat(40), 'b'.repeat(40), 'main', 'HEAD~1', '', 'g'.repeat(40), 'a'.repeat(41), 'c'.repeat(64)]
  const paths = [
    'test/a.test.mjs',
    '../escape.test.mjs',
    '/etc/passwd',
    'a\\b',
    'test/../x',
    'test/./x',
    '',
    'test//x',
    'test/a.test.mjs\0',
  ]
  const ids = [undefined, '', 'suite > name', 'x'.repeat(300), 'ok']
  for (let iteration = 0; iteration < 400; iteration += 1) {
    const input = {
      repoPath: pick(rand, ['/work/repo', '/tmp/x', 'relative/repo', '', null, 42]),
      baseCommit: pick(rand, commits),
      candidateCommit: pick(rand, commits),
      tests: Array.from({ length: Math.floor(rand() * 3) }, () => {
        const selection = { file: pick(rand, paths) }
        const id = pick(rand, ids)
        if (id !== undefined) selection.id = id
        return selection
      }),
      strictAssertions: rand() > 0.7 ? pick(rand, [true, false, 'yes']) : undefined,
      repeats: rand() > 0.8 ? pick(rand, [1, 2, 5, 0, 6, 1.5]) : undefined,
      timeoutMs: rand() > 0.8 ? pick(rand, [1000, 600000, 999, 600001, -1]) : undefined,
      dependencyPolicy: rand() > 0.8 ? pick(rand, ['none', 'link-primary', 'approved-setup', 'auto']) : undefined,
      extra: rand() > 0.9 ? 'unexpected' : undefined,
    }
    for (const key of Object.keys(input)) if (input[key] === undefined) delete input[key]
    try {
      const resolved = validateProofInput(input)
      assert.ok(resolved.baseCommit.length === 40 || resolved.baseCommit.length === 64)
      assert.ok(resolved.baseCommit !== resolved.candidateCommit)
      assert.ok(resolved.tests.length >= 1 && resolved.tests.length <= 20)
      for (const entry of resolved.tests) {
        assert.equal(entry.file.startsWith('/'), false)
        assert.equal(
          entry.file.split('/').some((part) => part === '..' || part === '.' || part === ''),
          false,
        )
        assert.equal(entry.file.includes('\\'), false)
      }
    } catch (error) {
      assert.ok(error instanceof InputError, `unexpected ${error?.name}: ${error?.message}`)
    }
  }
})

test('transition mapping is total and deterministic over every status pair', () => {
  const statuses = ['passed', 'failed', 'errored', 'skipped', 'not-run', 'timeout', 'aborted']
  const allowed = new Set([
    'pass-to-pass',
    'pass-to-fail',
    'fail-to-pass',
    'fail-to-fail',
    'skipped',
    'not-run',
    'other',
  ])
  for (const base of statuses) {
    for (const candidate of statuses) {
      const transition = transitionFor({ status: base }, { status: candidate })
      assert.ok(allowed.has(transition))
      assert.equal(transition, transitionFor({ status: base }, { status: candidate }))
    }
  }
})

test('verified is impossible when a blocking or inconclusive condition is present', () => {
  const rand = mulberry32(0xbeef)
  const statuses = ['passed', 'failed', 'errored', 'skipped', 'not-run']
  const kinds = [undefined, 'assertion', 'exception']
  const conditions = [
    'timeout',
    'output-limit',
    'runner-crash',
    'collection-error',
    'setup-error',
    'exit-code-mismatch',
    'in-run-retry',
    'unclassified',
  ]
  const emptyRun = () => ({
    adapter: { id: 'node-test-reporter-v2', version: 1 },
    status: 'completed',
    exitCode: 1,
    signal: null,
    durationMs: 1,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    conditions: [],
    tests: [],
    summary: { tests: 0, passed: 0, failed: 0, errored: 0, skipped: 0, notRun: 0 },
    stdout: '',
    stderr: '',
    reportText: '',
    logTruncated: false,
  })
  for (let iteration = 0; iteration < 500; iteration += 1) {
    const base = emptyRun()
    const candidate = emptyRun()
    const baseStatus = pick(rand, statuses)
    const candidateStatus = pick(rand, statuses)
    const baseKind = pick(rand, kinds)
    base.tests = [
      {
        file: 'test/a.test.mjs',
        id: 't',
        rawId: 't',
        status: baseStatus,
        ...(baseKind ? { failureKind: baseKind } : {}),
      },
    ]
    candidate.tests = [{ file: 'test/a.test.mjs', id: 't', rawId: 't', status: candidateStatus }]
    if (rand() > 0.5) base.conditions = [pick(rand, conditions)]
    if (rand() > 0.7) candidate.conditions = [pick(rand, conditions)]
    const gate = rand() > 0.9 ? [{ code: 'dependency-missing' }] : []
    const gateInconclusive = rand() > 0.9 ? [{ code: 'test-infrastructure-differs' }] : []
    const strictAssertions = rand() > 0.5
    const decision = decideVerdict({
      base,
      candidate,
      change: { production: ['src/a.mjs'], tests: [], other: [], totalFiles: 1 },
      strictAssertions,
      repeats: 1,
      gates: gate,
      gateInconclusive,
    })
    if (decision.verdict === 'verified') {
      assert.equal(gate.length + gateInconclusive.length + base.conditions.length + candidate.conditions.length, 0)
      assert.equal(baseStatus, 'failed')
      assert.equal(candidateStatus, 'passed')
      assert.ok(baseKind === 'assertion' || (baseKind === 'exception' && !strictAssertions))
      assert.ok(decision.reasons.some((reason) => reason.code === 'fail-to-pass'))
    }
    if (decision.verdict === 'verified') {
      const report = createEmptyReport(new Date('2026-12-30T00:00:00.000Z'), 'verified')
      report.reasons = decision.reasons
      const serialized = JSON.stringify(report)
      assert.ok(serialized.includes('"verdict":"verified"'))
    }
  }
})

test('redaction is idempotent and never grows shorter than its replacement', () => {
  const samples = [
    'plain text',
    'token=ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature',
    'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
    'postgres://user:supersecret@db.example.invalid:5432/app',
    'x'.repeat(500) + ' ghp_abcdefghijklmnopqrstuvwxyz0123456789',
  ]
  for (const sample of samples) {
    const once = redactText(sample)
    assert.equal(redactText(once), once)
    assert.ok(once.length <= sample.length)
  }
  assert.equal(redactText(samples[1]).includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), false)
  assert.equal(redactText(samples[2]).includes('eyJhbGciOiJIUzI1NiJ9'), false)
  assert.equal(redactText(samples[3]).includes('wJalrXUtnFEMI'), false)
  assert.equal(redactText(samples[5]).includes('supersecret'), false)
})
