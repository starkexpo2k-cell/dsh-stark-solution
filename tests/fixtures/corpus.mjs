import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runProcess } from '../../lib/git/process.js'
import { runProof } from '../../lib/core/proof.js'
import { decideVerdict } from '../../lib/core/verdict.js'
import { parseNodeTestOutput, buildNodeTestPlans } from '../../lib/adapters/node-test.js'

async function git(cwd, args) {
  const result = await runProcess('git', ['-C', cwd, ...args], { timeoutMs: 15_000 })
  if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr || result.stdout}`)
  return result.stdout.trim()
}

async function withRepo(prefix, build) {
  const parent = await mkdtemp(join(tmpdir(), prefix))
  const dir = join(parent, 'repo')
  await mkdir(dir, { recursive: true })
  try {
    await git(dir, ['init', '-q', '-b', 'main'])
    await git(dir, ['config', 'user.name', 'StarkProof Eval'])
    await git(dir, ['config', 'user.email', 'eval@example.invalid'])
    const write = async (rel, content) => {
      const target = join(dir, rel)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, content)
    }
    const commit = async (message) => {
      await git(dir, ['add', '-A'])
      await git(dir, ['commit', '-qm', message])
      return git(dir, ['rev-parse', 'HEAD'])
    }
    return await build({ dir, parent, write, commit })
  } finally {
    await rm(parent, { recursive: true, force: true })
  }
}

const testFile = (name, body) => `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
${body}
`
const simpleTest = (name = 'regression is fixed', expect = 'true') => testFile(name, `test('${name}', () => assert.equal(value, ${expect}))`)

async function proofScenario(prefix, setup, tests = [{ file: 'test/regression.test.mjs' }], options = {}) {
  return withRepo(prefix, async (repo) => {
    const { baseCommit, candidateCommit } = await setup(repo)
    return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests, timeoutMs: 8000, ...options.request }, options.proof ?? {})
  })
}

function basicRegression(baseValue, candidateValue, test = simpleTest(), extra = {}) {
  return async (repo) => {
    await repo.write('src/value.mjs', baseValue)
    await repo.write('test/regression.test.mjs', test)
    for (const [path, content] of Object.entries(extra.base ?? {})) await repo.write(path, content)
    const baseCommit = await repo.commit('base')
    await repo.write('src/value.mjs', candidateValue)
    for (const [path, content] of Object.entries(extra.candidate ?? {})) await repo.write(path, content)
    const candidateCommit = await repo.commit('candidate')
    return { baseCommit, candidateCommit }
  }
}

function raw(overrides = {}) {
  return {
    exitCode: 0, signal: null, stdout: '', stderr: '', durationMs: 1,
    timedOut: false, cancelled: false, outputLimited: false, reportText: '', ...overrides,
  }
}
function line(obj) { return `${JSON.stringify(obj)}\n` }
function syntheticVerdict(baseRaw, candidateRaw, options = {}) {
  const profile = { id: 'node-test', argv: ['--test'] }
  const selection = [{ file: 'test/a.test.mjs' }]
  const plan = buildNodeTestPlans(selection, profile)[0]
  const base = parseNodeTestOutput(raw(baseRaw), plan, selection)
  const candidate = parseNodeTestOutput(raw(candidateRaw), plan, selection)
  const decision = decideVerdict({
    base, candidate,
    change: { production: ['src/a.mjs'], tests: [], other: [], totalFiles: 1 },
    strictAssertions: false, repeats: options.repeats ?? 1, attempts: options.attempts,
  })
  return { verdict: decision.verdict, reasons: decision.reasons.map((reason) => ({ code: reason.code })) }
}

const passEvent = line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, passed: 1, failed: 0, cancelled: 0 } })
  + line({ event: 'test', status: 'pass', name: 't', file: 'test/a.test.mjs' })

export const fixtures = [
  {
    id: 'F01', title: 'true regression (assertion fail -> pass)', expected: 'verified',
    run: () => proofScenario('eval-f01-', basicRegression('export const value = false\n', 'export const value = true\n')),
  },
  {
    id: 'F02', title: 'crash bug fixed (exception fail -> pass)', expected: 'verified',
    run: () => proofScenario('eval-f02-', basicRegression('export const value = null\n', 'export const value = { fixed: true }\n', testFile('crash', "test('crash is fixed', () => assert.equal(value.fixed, true))"))),
  },
  {
    id: 'F03', title: 'pass/pass is not verified', expected: 'not_verified',
    run: () => proofScenario('eval-f03-', basicRegression("export const value = 'one'\n", "export const value = 'two'\n", `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('stays passing', () => assert.ok(value.length > 0))`)),
  },
  {
    id: 'F04', title: 'fail/fail is not verified', expected: 'not_verified',
    run: () => proofScenario('eval-f04-', basicRegression('export const value = 1\n', 'export const value = 3\n', simpleTest('still fails', '2'))),
  },
  {
    id: 'F05', title: 'candidate regression is not verified', expected: 'not_verified',
    run: () => proofScenario('eval-f05-', basicRegression("export const value = 'one'\n", "export const value = 'two'\n", simpleTest('old behavior', "'one'"))),
  },
  {
    id: 'F06', title: 'base beforeEach assertion error is inconclusive', expected: 'inconclusive',
    run: () => proofScenario('eval-f06-', basicRegression('export const value = false\n', 'export const value = true\n', `import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
beforeEach(() => { assert.equal(value, true) })
test('body only', () => assert.ok(true))`)),
  },
  {
    id: 'F07', title: 'base beforeEach exception is inconclusive', expected: 'inconclusive',
    run: () => proofScenario('eval-f07-', basicRegression('export const value = false\n', 'export const value = { ok: true }\n', `import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
beforeEach(() => { assert.ok(value.ok) })
test('body only', () => assert.ok(true))`)),
  },
  {
    id: 'F08', title: 'new candidate test file is overlaid and verified', expected: 'verified',
    run: () => proofScenario('eval-f08-', basicRegression('export const value = false\n', 'export const value = true\n', 'export const placeholder = 1\n', {
      base: { 'test/regression.test.mjs': '' },
      candidate: { 'test/regression.test.mjs': simpleTest('new regression') },
    }), [{ file: 'test/regression.test.mjs', id: 'new regression' }]),
  },
  {
    id: 'F09', title: 'weakened test without production change is not verified', expected: 'not_verified',
    run: () => proofScenario('eval-f09-', basicRegression('export const value = false\n', 'export const value = false\n', simpleTest('regression', 'true'), {
      candidate: { 'test/regression.test.mjs': simpleTest('regression', 'false') },
    })),
  },
  {
    id: 'F10', title: 'modified test plus production fix is verified with warnings', expected: 'verified',
    run: () => proofScenario('eval-f10-', async (repo) => {
      const baseCommit = await repo.commit.call(repo, 'empty') // replaced below
      return { baseCommit, candidateCommit: baseCommit }
    }).catch(() => null),
  },
  {
    id: 'F11', title: 'overlaid test cannot load on base (collection error)', expected: 'inconclusive',
    run: () => proofScenario('eval-f11-', basicRegression('export const value = false\n', 'export const value = false\nexport const newFn = () => true\n', 'export const placeholder = 1\n', {
      base: { 'test/regression.test.mjs': '' },
      candidate: { 'test/regression.test.mjs': `import test from 'node:test'
import assert from 'node:assert/strict'
import { newFn } from '../src/value.mjs'
test('new regression', () => assert.equal(newFn(), true))` },
    }), [{ file: 'test/regression.test.mjs', id: 'new regression' }]),
  },
  {
    id: 'F12', title: 'missing dependency blocks on both sides', expected: 'blocked',
    run: () => proofScenario('eval-f12-', basicRegression('export const value = false\n', 'export const value = true\n', "import test from 'node:test'\nimport { nope } from 'no-such-package-xyz'\ntest('x', () => nope())\n")),
  },
  {
    id: 'F13', title: 'selected test ID missing in candidate', expected: 'not_verified',
    run: () => proofScenario('eval-f13-', basicRegression('export const version = 1\n', 'export const version = 2\n', `import test from 'node:test'
import assert from 'node:assert/strict'
import { version } from '../src/value.mjs'
if (version === 1) test('legacy', () => assert.equal(version, 2))`), [{ file: 'test/regression.test.mjs', id: 'legacy' }]),
  },
  {
    id: 'F14', title: 'no test matches selection', expected: 'blocked',
    run: () => proofScenario('eval-f14-', basicRegression('export const value = false\n', 'export const value = true\n'), [{ file: 'test/regression.test.mjs', id: 'does not exist' }]),
  },
  {
    id: 'F15', title: 'base timeout is inconclusive', expected: 'inconclusive',
    run: () => proofScenario('eval-f15-', basicRegression("export const value = 'slow'\n", "export const value = 'fixed'\n", `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('slow', async () => { if (value === 'slow') await new Promise((r) => setTimeout(r, 2500)); assert.equal(value, 'fixed') })`), undefined, { request: { timeoutMs: 1000 } }),
  },
  {
    id: 'F16', title: 'cancellation is blocked', expected: 'blocked',
    run: () => withRepo('eval-f16-', async (repo) => {
      await repo.write('src/value.mjs', 'export const value = false\n')
      await repo.write('test/regression.test.mjs', `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('slow', async () => { await new Promise((r) => setTimeout(r, 2000)); assert.equal(value, true) })`)
      const baseCommit = await repo.commit('base')
      await repo.write('src/value.mjs', 'export const value = true\n')
      const candidateCommit = await repo.commit('candidate')
      const controller = new AbortController()
      setTimeout(() => controller.abort(), 400)
      return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/regression.test.mjs' }], timeoutMs: 8000 }, { signal: controller.signal })
    }),
  },
  {
    id: 'F17', title: 'output ceiling is inconclusive', expected: 'inconclusive',
    run: () => withRepo('eval-f17-', async (repo) => {
      await repo.write('src/value.mjs', 'export const value = false\n')
      await repo.write('test/regression.test.mjs', `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('loud', () => { console.log('x'.repeat(20000)); assert.equal(value, true) })`)
      const baseCommit = await repo.commit('base')
      await repo.write('src/value.mjs', 'export const value = true\n')
      const candidateCommit = await repo.commit('candidate')
      return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/regression.test.mjs' }], timeoutMs: 8000 }, { maxOutputBytes: 1024 })
    }),
  },
  {
    id: 'F18', title: 'malformed or unknown output is unclassified', expected: 'inconclusive',
    run: () => syntheticVerdict(
      { exitCode: 1, stdout: 'not a structured report\n', reportText: 'not a structured report\n' },
      { exitCode: 0, reportText: passEvent },
    ),
  },
  {
    id: 'F19', title: 'approval denied is blocked', expected: 'blocked',
    run: async () => {
      const { createStarkProofTool } = await import('../../lib/dsh/plugin.js')
      const tool = createStarkProofTool({
        approval: { request: async () => 'rejected' },
        proofRunner: async () => { throw new Error('proof must not run when approval is denied') },
      })
      return tool.execute({
        repoPath: '/nonexistent/stark-eval-repo',
        baseCommit: 'a'.repeat(40),
        candidateCommit: 'b'.repeat(40),
        tests: [{ file: 'test/regression.test.mjs' }],
      }, { agent: { id: 'eval-agent' }, callId: 'eval-call' })
    },
  },
  {
    id: 'F20', title: 'dirty checkout is preserved and proof verifies', expected: 'verified',
    run: () => withRepo('eval-f20-', async (repo) => {
      await repo.write('src/value.mjs', 'export const value = false\n')
      await repo.write('test/regression.test.mjs', simpleTest())
      const baseCommit = await repo.commit('base')
      await repo.write('src/value.mjs', 'export const value = true\n')
      const candidateCommit = await repo.commit('candidate')
      await repo.write('src/value.mjs', 'export const value = "dirty"\n')
      await repo.write('notes.txt', 'keep\n')
      return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/regression.test.mjs' }], timeoutMs: 8000 })
    }),
  },
  {
    id: 'F21', title: 'worktree failure blocks without throwing', expected: 'blocked',
    run: () => runProof({ repoPath: '/nonexistent/stark-eval-repo', baseCommit: 'a'.repeat(40), candidateCommit: 'b'.repeat(40), tests: [{ file: 'test/regression.test.mjs' }] }),
  },
  {
    id: 'F22', title: 'cleanup failure is an error, never verified', expected: 'error',
    run: () => withRepo('eval-f22-', async (repo) => {
      await repo.write('src/value.mjs', 'export const value = false\n')
      await repo.write('test/regression.test.mjs', simpleTest())
      const baseCommit = await repo.commit('base')
      await repo.write('src/value.mjs', 'export const value = true\n')
      const candidateCommit = await repo.commit('candidate')
      return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/regression.test.mjs' }], timeoutMs: 8000 }, {
        worktreesFactory: async (args) => {
          const real = await (await import('../../lib/git/worktrees.js')).createProofWorktrees(args)
          return { ...real, cleanup: async () => { throw new Error('simulated cleanup failure') } }
        },
      })
    }),
  },
  {
    id: 'F23', title: 'skipped candidate test is not verified', expected: 'not_verified',
    run: () => proofScenario('eval-f23-', basicRegression('export const value = false\n', 'export const value = true\n', "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest.skip('skipped', () => assert.ok(true))")),
  },
  {
    id: 'F24', title: 'exit-code mismatch is inconclusive', expected: 'inconclusive',
    run: () => syntheticVerdict({ exitCode: 1, reportText: passEvent }, { exitCode: 0, reportText: passEvent }),
  },
  {
    id: 'F25', title: 'in-run retry is inconclusive', expected: 'inconclusive',
    run: () => syntheticVerdict({ exitCode: 0, stdout: 'flakyFailure: test passed on retry', reportText: passEvent }, { exitCode: 0, reportText: passEvent }),
  },
  {
    id: 'F26', title: 'flaky repeated attempts are inconclusive', expected: 'inconclusive',
    run: () => syntheticVerdict(
      { exitCode: 1, reportText: line({ event: 'summary', file: 'test/a.test.mjs', counts: { tests: 1, failed: 1 } }) + line({ event: 'test', status: 'fail', name: 't', file: 'test/a.test.mjs', failureType: 'testCodeFailure', causeName: 'AssertionError' }) },
      { exitCode: 0, reportText: passEvent },
      { repeats: 2, attempts: { base: new Map([['test/a.test.mjs\u0000t', ['failed', 'passed']]]) } },
    ),
  },
  {
    id: 'F27', title: 'unsafe test path is blocked as invalid input', expected: 'blocked',
    run: async () => {
      const { createStarkProofTool } = await import('../../lib/dsh/plugin.js')
      const tool = createStarkProofTool({
        approval: { request: async () => 'allowed-once' },
        proofRunner: async () => { throw new Error('proof must not run for unsafe input') },
      })
      return tool.execute({
        repoPath: '/repo',
        baseCommit: 'a'.repeat(40),
        candidateCommit: 'b'.repeat(40),
        tests: [{ file: '../escape.test.mjs' }],
      }, { agent: { id: 'eval-agent' } })
    },
  },
  {
    id: 'F28', title: 'exit-code-only success is not accepted', expected: 'inconclusive',
    run: () => syntheticVerdict({ exitCode: 0, stdout: 'OK\n', reportText: '' }, { exitCode: 0, stdout: 'OK\n', reportText: '' }),
  },
]

// F10 needs real edits; replace the placeholder with a complete scenario.
fixtures[9] = {
  id: 'F10', title: 'modified test plus production fix is verified with warnings', expected: 'verified',
  run: () => withRepo('eval-f10-', async (repo) => {
    await repo.write('src/value.mjs', 'export const value = false\n')
    await repo.write('test/regression.test.mjs', simpleTest('regression', 'true'))
    const baseCommit = await repo.commit('base')
    await repo.write('src/value.mjs', 'export const value = true\n')
    await repo.write('test/regression.test.mjs', `${simpleTest('regression', 'true')}// test wording touched\n`)
    const candidateCommit = await repo.commit('candidate')
    return runProof({ repoPath: repo.dir, baseCommit, candidateCommit, tests: [{ file: 'test/regression.test.mjs' }], timeoutMs: 8000 })
  }),
}
