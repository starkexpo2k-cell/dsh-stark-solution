import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import Ajv2020 from 'ajv/dist/2020.js'
import { runProof } from '../lib/core/proof.js'
import { renderReportMarkdown } from '../lib/core/report.js'
import { readSchema } from '../lib/core/schema.js'
import { writeDefaultToolReport } from '../lib/core/writer.js'
import { createRepo, listWorktreeCount, regressionTestSource, snapshotCheckout } from './helpers/repo.mjs'

const schema = await readSchema()
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

function assertSchema(report) {
  assert.equal(validate(report), true, JSON.stringify(validate.errors, null, 2))
}

const codes = (report) => report.reasons.map((reason) => reason.code)

async function proof(repo, baseCommit, candidateCommit, tests, extra = {}) {
  const report = await runProof({
    repoPath: repo.dir,
    baseCommit,
    candidateCommit,
    tests,
    timeoutMs: 10_000,
    ...extra,
  })
  assertSchema(report)
  return report
}

test('F01 true regression is verified and leaves the checkout and worktree list unchanged', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f01-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base regression')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('fix regression')

  const before = await snapshotCheckout(repo.dir)
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/regression.test.mjs' }])
  const after = await snapshotCheckout(repo.dir)

  assert.equal(report.verdict, 'verified')
  assert.deepEqual(codes(report), ['fail-to-pass'])
  assert.equal(report.tests[0].base.status, 'failed')
  assert.equal(report.tests[0].base.failureKind, 'assertion')
  assert.equal(report.tests[0].candidate.status, 'passed')
  assert.equal(report.tests[0].transition, 'fail-to-pass')
  assert.equal(report.cleanup.worktreesRemoved, true)
  assert.equal(await listWorktreeCount(repo.dir), 1)
  assert.deepEqual(after, before)
})

test('F02 crash bug is verified by exception kind and inconclusive under --strict-assertions', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f02-')
  await repo.write('src/value.mjs', 'export const value = null\n')
  await repo.write(
    'test/crash.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('crash is fixed', () => assert.equal(value.fixed, true))
`,
  )
  const baseCommit = await repo.commit('base crash')
  await repo.write('src/value.mjs', 'export const value = { fixed: true }\n')
  const candidateCommit = await repo.commit('fix crash')

  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/crash.test.mjs' }])
  assert.equal(report.verdict, 'verified')
  assert.equal(report.tests[0].base.failureKind, 'exception')

  const strict = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/crash.test.mjs' }], {
    strictAssertions: true,
  })
  assert.equal(strict.verdict, 'inconclusive')
  assert.ok(codes(strict).includes('non-assertion-failure'))
})

test('F03 pass/pass, F05 candidate regression, and F23 skipped candidate', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f0345-')
  await repo.write('src/value.mjs', "export const value = 'one'\n")
  await repo.write(
    'test/a.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('keeps passing', () => assert.ok(value.length > 0))
test('breaks later', () => assert.equal(value, 'one'))
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', "export const value = 'two'\n")
  await repo.write(
    'test/skip.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test.skip('will be skipped', () => assert.equal(value, 'two'))
`,
  )
  const candidateCommit = await repo.commit('candidate')

  const passPass = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/a.test.mjs', id: 'keeps passing' }])
  assert.equal(passPass.verdict, 'not_verified')
  assert.ok(codes(passPass).includes('no-fail-to-pass'))

  const regression = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/a.test.mjs' }])
  assert.equal(regression.verdict, 'not_verified')
  assert.ok(codes(regression).includes('candidate-regression'))
  assert.equal(regression.tests.find((entry) => entry.id === 'breaks later').transition, 'pass-to-fail')

  const skipped = await proof(repo, baseCommit, candidateCommit, [
    { file: 'test/skip.test.mjs', id: 'will be skipped' },
  ])
  assert.equal(skipped.verdict, 'not_verified')
  assert.ok(codes(skipped).includes('candidate-skipped'))
  assert.equal(skipped.tests[0].candidate.status, 'skipped')
})

test('F04 fail/fail end to end', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f04-')
  await repo.write('src/value.mjs', 'export const value = 1\n')
  await repo.write(
    'test/still.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('still failing', () => assert.equal(value, 2))
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = 3\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/still.test.mjs' }])
  assert.equal(report.verdict, 'not_verified')
  assert.ok(codes(report).includes('candidate-still-fails'))
})

test('F06 hook assertion and F07 hook exception on base are inconclusive setup errors', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f0607-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/hook-assert.test.mjs',
    `import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
beforeEach(() => { assert.equal(value, true) })
test('body only', () => assert.ok(true))
`,
  )
  await repo.write(
    'test/hook-type.test.mjs',
    `import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
beforeEach(() => { const x = value.obj; assert.ok(x) })
test('body only', () => assert.ok(true))
`,
  )
  const baseCommit = await repo.commit('base hooks')
  await repo.write('src/value.mjs', 'export const value = { obj: 1 }\n')
  await repo.write(
    'test/hook-assert.test.mjs',
    `import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
beforeEach(() => { assert.ok(value) })
test('body only', () => assert.ok(true))
`,
  )
  const candidateCommit = await repo.commit('fix hooks')

  const hookAssert = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/hook-assert.test.mjs' }])
  assert.equal(hookAssert.verdict, 'inconclusive')
  assert.ok(codes(hookAssert).includes('base-setup-error'))
  assert.equal(hookAssert.tests[0].base.status, 'errored')

  const hookException = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/hook-type.test.mjs' }])
  assert.equal(hookException.verdict, 'inconclusive')
  assert.ok(codes(hookException).includes('base-setup-error'))
})

test('F08 new test file only in candidate is verified via hashed overlay', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f08-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  const baseCommit = await repo.commit('base without test')
  await repo.write('src/value.mjs', 'export const value = true\n')
  await repo.write('test/added.test.mjs', regressionTestSource('new regression test'))
  const candidateCommit = await repo.commit('add regression test and fix')

  const report = await proof(repo, baseCommit, candidateCommit, [
    { file: 'test/added.test.mjs', id: 'new regression test' },
  ])
  assert.equal(report.verdict, 'verified')
  assert.equal(report.testOverlay.files.length, 1)
  assert.equal(report.testOverlay.files[0].path, 'test/added.test.mjs')
  assert.equal(report.testOverlay.files[0].baseHash, null)
  assert.match(report.testOverlay.files[0].candidateHash, /^sha256:[0-9a-f]{64}$/)
  assert.equal(report.testOverlay.files[0].overlayApplied, true)
  assert.ok(report.warnings.includes('self-authored-test'))
})

test('F09 weakened test with no production change is not verified', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f09-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource('old expectation', 'true'))
  const baseCommit = await repo.commit('base')
  await repo.write('test/regression.test.mjs', regressionTestSource('old expectation', 'false'))
  const candidateCommit = await repo.commit('weaken test only')

  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/regression.test.mjs' }])
  assert.equal(report.verdict, 'not_verified')
  assert.ok(codes(report).includes('no-production-change'))
  assert.ok(codes(report).includes('no-fail-to-pass'))
  assert.equal(report.testOverlay.files[0].overlayApplied, true)
  assert.ok(report.warnings.includes('candidate-modifies-existing-test'))
})

test('F10 modified test with production change is verified with warnings', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f10-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource('regression', 'true'))
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  await repo.write('test/regression.test.mjs', `${regressionTestSource('regression', 'true')}// test wording touched\n`)
  const candidateCommit = await repo.commit('fix and adjust test')

  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/regression.test.mjs' }])
  assert.equal(report.verdict, 'verified')
  assert.equal(report.testOverlay.files[0].overlayApplied, true)
  assert.ok(report.warnings.includes('candidate-modifies-existing-test'))
  assert.ok(report.warnings.includes('self-authored-test'))
})

test('F11 overlaid test that cannot load on base is a base collection error', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f11-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  const baseCommit = await repo.commit('base without export')
  await repo.write('src/value.mjs', 'export const value = false\nexport const newFn = () => true\n')
  await repo.write(
    'test/newfn.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { newFn } from '../src/value.mjs'
test('new function works', () => assert.equal(newFn(), true))
`,
  )
  const candidateCommit = await repo.commit('add function and test')

  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/newfn.test.mjs' }])
  assert.equal(report.verdict, 'inconclusive')
  assert.ok(codes(report).includes('base-collection-error'))
})

test('F12 dependency missing on both sides is blocked with guidance', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f12-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/dep.test.mjs',
    `import test from 'node:test'
import { nope } from 'no-such-package-xyz'
test('uses dependency', () => nope())
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/dep.test.mjs' }])
  assert.equal(report.verdict, 'blocked')
  assert.ok(codes(report).includes('dependency-missing'))
})

test('F13 selected test ID missing in candidate is not verified', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f13-')
  await repo.write('src/value.mjs', 'export const version = 1\n')
  await repo.write(
    'test/conditional.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { version } from '../src/value.mjs'
if (version === 1) {
  test('legacy behavior', () => assert.equal(version, 2))
}
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const version = 2\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [
    { file: 'test/conditional.test.mjs', id: 'legacy behavior' },
  ])
  assert.equal(report.verdict, 'not_verified')
  assert.ok(codes(report).includes('test-missing-in-candidate'))
})

test('F14 no test matching the selection is blocked', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f14-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/a.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/a.test.mjs', id: 'does not exist' }])
  assert.equal(report.verdict, 'blocked')
  assert.ok(codes(report).includes('no-tests-discovered'))
})

test('F15 timeout on base is inconclusive and checkout remains unchanged', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f15-')
  await repo.write('src/value.mjs', "export const value = 'slow'\n")
  await repo.write(
    'test/slow.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('times out on base', async () => {
  if (value === 'slow') await new Promise((resolve) => setTimeout(resolve, 3000))
  assert.equal(value, 'fixed')
})
`,
  )
  const baseCommit = await repo.commit('base slow')
  await repo.write('src/value.mjs', "export const value = 'fixed'\n")
  const candidateCommit = await repo.commit('fast fix')
  const before = await snapshotCheckout(repo.dir)
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/slow.test.mjs' }], { timeoutMs: 1000 })
  const after = await snapshotCheckout(repo.dir)
  assert.equal(report.verdict, 'inconclusive')
  assert.ok(codes(report).includes('timeout'))
  assert.equal(await listWorktreeCount(repo.dir), 1)
  assert.deepEqual(after, before)
})

test('F16 cancellation is blocked, checkout unchanged, and worktrees cleaned', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f16-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/sleep.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('sleepy', async () => { await new Promise((resolve) => setTimeout(resolve, 2500)); assert.equal(value, true) })
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const before = await snapshotCheckout(repo.dir)
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 150)
  const report = await runProof(
    {
      repoPath: repo.dir,
      baseCommit,
      candidateCommit,
      tests: [{ file: 'test/sleep.test.mjs' }],
      timeoutMs: 10_000,
    },
    { signal: controller.signal },
  )
  assertSchema(report)
  const after = await snapshotCheckout(repo.dir)
  assert.equal(report.verdict, 'blocked')
  assert.ok(codes(report).includes('cancelled'))
  assert.equal(report.cleanup.worktreesRemoved, true)
  assert.equal(await listWorktreeCount(repo.dir), 1)
  assert.deepEqual(after, before)
})

test('F17 output over ceiling is inconclusive output-limit', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f17-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/loud.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('loud', () => { console.log('x'.repeat(20000)); assert.equal(value, true) })
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await runProof(
    {
      repoPath: repo.dir,
      baseCommit,
      candidateCommit,
      tests: [{ file: 'test/loud.test.mjs' }],
      timeoutMs: 10_000,
    },
    { maxOutputBytes: 1024 },
  )
  assertSchema(report)
  assert.equal(report.verdict, 'inconclusive')
  assert.ok(codes(report).includes('output-limit'))
})

test('F20 dirty checkout stays byte-identical and proof still verifies', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f20-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  await repo.write('src/value.mjs', 'export const value = "dirty local"\n')
  await repo.write('untracked-notes.txt', 'keep me\n')
  const before = await snapshotCheckout(repo.dir)
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/regression.test.mjs' }])
  const after = await snapshotCheckout(repo.dir)
  assert.equal(report.verdict, 'verified')
  assert.deepEqual(after, before)
  assert.match(after.status, /untracked-notes\.txt/)
})

test('repeats record attempt vectors and verify only stable outcomes', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-repeats-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/regression.test.mjs' }], { repeats: 2 })
  assert.equal(report.verdict, 'verified')
  assert.equal(report.determinism.repeats, 2)
  const baseAttempts = report.determinism.attempts.find((entry) => entry.side === 'base')
  const candidateAttempts = report.determinism.attempts.find((entry) => entry.side === 'candidate')
  assert.deepEqual(baseAttempts.statuses, ['failed', 'failed'])
  assert.deepEqual(candidateAttempts.statuses, ['passed', 'passed'])
})

test('link-primary links existing dependencies only when lockfiles match', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-deps-')
  await repo.write('src/value.mjs', "export const value = 'old'\n")
  await repo.write('package-lock.json', '{"lockfileVersion":3,"packages":{}}\n')
  await repo.write('node_modules/fake-dep/package.json', '{"name":"fake-dep","version":"1.0.0","main":"index.js"}\n')
  await repo.write('node_modules/fake-dep/index.js', 'module.exports = { answer: 42 }\n')
  await repo.write(
    'test/dep.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { value } from '../src/value.mjs'
const require = createRequire(import.meta.url)
const dep = require('fake-dep')
test('uses linked dependency', () => assert.equal(value, dep.answer))
`,
  )
  // Keep node_modules untracked but lockfile tracked in both commits.
  await repo.write('.gitignore', 'node_modules/\n')
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = 42\n')
  const candidateCommit = await repo.commit('candidate')
  // The test is added in both? It must exist on candidate and is overlaid to base.
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/dep.test.mjs' }], {
    dependencyPolicy: 'link-primary',
  })
  assert.equal(report.verdict, 'verified')
  assert.equal(report.tests[0].base.status, 'failed')
})

test('redaction hides secrets in report, Markdown, and tool report file; keepLogs keeps raw log off the report', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-redact-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/secret.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('secret failure', () => assert.equal(value, 'AWS_SECRET_ACCESS_KEY=supersecretvalue'))
`,
  )
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', "export const value = 'AWS_SECRET_ACCESS_KEY=supersecretvalue'\n")
  const candidateCommit = await repo.commit('candidate')
  const report = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/secret.test.mjs' }])
  assert.equal(report.verdict, 'verified')
  const json = JSON.stringify(report)
  const markdown = renderReportMarkdown(report)
  assert.equal(json.includes('supersecretvalue'), false)
  assert.equal(markdown.includes('supersecretvalue'), false)
  assert.match(report.tests[0].base.excerpt, /\[REDACTED\]/)
  assert.equal(report.runs.base.log.path, null)

  const toolReportPath = await writeDefaultToolReport({
    ...report,
    createdAt: '2026-12-30T10:20:30.000Z',
  })
  const toolReport = await readFile(toolReportPath, 'utf8')
  assert.equal(toolReport.includes('supersecretvalue'), false)
  assert.ok(toolReportPath.endsWith('2026-12-30T10-20-30-000Z-verified.json'))

  const withLogs = await proof(repo, baseCommit, candidateCommit, [{ file: 'test/secret.test.mjs' }], {
    keepLogs: true,
  })
  assert.equal(typeof withLogs.runs.base.log.path, 'string')
  const logStat = await stat(withLogs.runs.base.log.path)
  assert.ok(logStat.size > 0)
})

test('internal cleanup failure suppresses a verified verdict with error: cleanup-failed', async (t) => {
  const repo = await createRepo(t, 'stark-e2e-f22-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const report = await runProof(
    {
      repoPath: repo.dir,
      baseCommit,
      candidateCommit,
      tests: [{ file: 'test/regression.test.mjs' }],
      timeoutMs: 10_000,
    },
    {
      worktreesFactory: async (args) => {
        const real = await (await import('../lib/git/worktrees.js')).createProofWorktrees(args)
        return {
          ...real,
          cleanup: async () => {
            throw new Error('simulated cleanup failure')
          },
        }
      },
    },
  )
  assertSchema(report)
  assert.equal(report.verdict, 'error')
  assert.ok(codes(report).includes('cleanup-failed'))
  assert.equal(report.cleanup.worktreesRemoved, false)
})

test('F21 worktree failure produces blocked worktree-failed without throwing', async () => {
  const report = await runProof({
    repoPath: '/nonexistent/repo/path',
    baseCommit: 'a'.repeat(40),
    candidateCommit: 'b'.repeat(40),
    tests: [{ file: 'test/a.test.mjs' }],
  })
  assertSchema(report)
  assert.equal(report.verdict, 'blocked')
  assert.ok(['worktree-failed', 'git-write-denied', 'invalid-revision'].includes(codes(report)[0]))
})
