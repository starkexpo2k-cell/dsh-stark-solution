import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadProfile, getAdapterOrThrow, getAdapter, listAdapters, buildAdapterPlans } from '../lib/adapters/index.js'
import { pytestAdapter, parsePytestOutput } from '../lib/adapters/pytest.js'
import { describePlan, describeProfile, previewProof, runProof } from '../lib/core/proof.js'
import { InputError } from '../lib/core/contract.js'
import { ProfileError, RunnerMissingError } from '../lib/core/errors.js'
import { createEmptyReport } from '../lib/core/report.js'
import { GitOperationError } from '../lib/git/revisions.js'
import { runProcess, ProcessLaunchError } from '../lib/git/process.js'
import { blockedToolResult, errorToolResult, renderToolResult, toToolResult } from '../lib/dsh/presentation.js'
import { toolCard } from '../lib/dsh/presentation-meta.js'
import { formatLocale } from '../lib/dsh/locale.js'
import { apply, createStarkProofTool } from '../lib/dsh/plugin.js'
import { loadConfig } from '../lib/cli/config.js'
import { createRepo, regressionTestSource } from './helpers/repo.mjs'

const validInput = {
  repoPath: '/repo',
  baseCommit: 'a'.repeat(40),
  candidateCommit: 'b'.repeat(40),
  tests: [{ file: 'test/regression.test.mjs', id: 'regression is fixed' }],
}

test('profile loading covers validation errors, custom profiles, and adapter helpers', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'stark-profile-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const caseFile = async (name, content) => {
    const path = join(work, name)
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
    return path
  }
  await assert.rejects(loadProfile(join(work, 'missing.json')), ProfileError)
  await assert.rejects(loadProfile(await caseFile('bad.json', '{')), /not valid JSON/)
  await assert.rejects(loadProfile(await caseFile('array.json', [])), /JSON object/)
  await assert.rejects(
    loadProfile(await caseFile('unknown.json', { adapter: 'node-test', extra: 1 })),
    /unsupported field/,
  )
  await assert.rejects(loadProfile(await caseFile('adapter.json', { adapter: 'nope' })), /supported adapter/)
  await assert.rejects(loadProfile(await caseFile('exec.json', { adapter: 'node-test', executable: '' })), /executable/)
  await assert.rejects(loadProfile(await caseFile('argv.json', { adapter: 'node-test', argv: [1] })), /argv/)
  await assert.rejects(loadProfile(await caseFile('cwd.json', { adapter: 'node-test', cwd: 5 })), /cwd/)
  await assert.rejects(
    loadProfile(await caseFile('env.json', { adapter: 'node-test', envPolicy: [] })),
    /envPolicy must be an object/,
  )
  await assert.rejects(
    loadProfile(await caseFile('allowed.json', { adapter: 'node-test', envPolicy: { allowed: 'PATH' } })),
    /allowed/,
  )
  await assert.rejects(
    loadProfile(await caseFile('set.json', { adapter: 'node-test', envPolicy: { set: [] } })),
    /envPolicy.set/,
  )
  await assert.rejects(
    loadProfile(await caseFile('setval.json', { adapter: 'node-test', envPolicy: { set: { A: 1 } } })),
    /envPolicy.set.A/,
  )
  await assert.rejects(loadProfile(await caseFile('timeout.json', { adapter: 'node-test', timeoutMs: 0 })), /timeoutMs/)

  const full = await loadProfile(
    await caseFile('full.json', {
      id: ' custom ',
      adapter: 'node-test',
      executable: 'node',
      argv: ['--test'],
      cwd: 'sub',
      envPolicy: { allowed: ['HOME'], set: { CI: '1' } },
      timeoutMs: 1000,
    }),
  )
  assert.deepEqual(full, {
    id: 'custom',
    adapter: 'node-test',
    executable: 'node',
    argv: ['--test'],
    cwd: 'sub',
    envPolicy: { allowed: ['HOME'], set: { CI: '1' } },
    timeoutMs: 1000,
  })
  const defaulted = await loadProfile(await caseFile('defaults.json', { adapter: 'pytest', envPolicy: {} }))
  assert.equal(defaulted.id, 'pytest')
  assert.equal((await loadProfile('node-test')).adapter, 'node-test-reporter-v2')
  assert.ok(listAdapters().length >= 6)
  assert.equal(getAdapter('pytest-junit-v1')?.id, 'pytest-junit-v1')
  assert.equal(getAdapter('missing-adapter'), undefined)
  assert.throws(() => getAdapterOrThrow({ id: 'x', adapter: 'missing' }), ProfileError)
  assert.equal(describePlan({ executable: 'node', argv: ['--test', 'a.mjs'] }), 'node --test a.mjs')
  assert.equal(describeProfile([], { id: 'x', adapter: 'node-test' }), null)
  assert.equal(new RunnerMissingError('x').command, 'x')
  assert.equal(new RunnerMissingError('x', new Error('cause')).code, 'RUNNER_MISSING')
})

test('previewProof and describeProfile return a plan and reject invalid input', async () => {
  const preview = await previewProof(validInput)
  assert.equal(preview.planInfo.adapter.id, 'node-test-reporter-v2')
  const profile = describeProfile(preview.planInfo.plans, preview.planInfo.profile)
  assert.equal(profile?.id, 'node-test')
  assert.equal(profile?.cwd, '<worktree>')
  await assert.rejects(previewProof({ ...validInput, baseCommit: 'bad' }), InputError)
  assert.equal(
    buildAdapterPlans(pytestAdapter, { id: 'p', adapter: 'pytest' }, [{ file: 'a.py' }])[0]?.needsReportFile,
    true,
  )
})

test('pytest adapter handles exit code 5 and exit code 2 collection errors', () => {
  const plan = buildAdapterPlans(pytestAdapter, { id: 'pytest', adapter: 'pytest-junit-v1' }, [
    { file: 'test_a.py' },
  ])[0]
  assert.ok(plan)
  const raw = {
    exitCode: 5,
    signal: null,
    durationMs: 1,
    timedOut: false,
    cancelled: false,
    outputLimited: false,
    stdout: '',
    stderr: '',
    reportText: '',
  }
  const none = parsePytestOutput(raw, plan, [{ file: 'test_a.py' }])
  assert.equal(none.conditions.includes('no-tests-discovered'), true)
  assert.equal(none.tests[0]?.status, 'not-run')
  const collection = parsePytestOutput({ ...raw, exitCode: 2 }, plan, [{ file: 'test_a.py' }])
  assert.equal(collection.conditions.includes('collection-error'), true)
  assert.equal(collection.adapter.id, 'pytest-junit-v1')
})

test('presentation, tool card, and locale helpers cover long and malformed values', () => {
  const report = createEmptyReport(new Date('2026-12-30T10:00:00.000Z'), 'verified')
  report.reasons = [{ code: 'fail-to-pass', message: 'ok' }]
  report.warnings = ['slow-test']
  report.tests = [
    {
      file: 'test/a.test.mjs',
      id: 'works',
      rawId: 'works',
      base: { status: 'failed', failureKind: 'assertion' },
      candidate: { status: 'passed' },
      transition: 'fail-to-pass',
    },
  ]
  const result = toToolResult(report, '/r.json', 12.6)
  assert.equal(result.durationMs, 13)
  assert.equal(result.transitions[0]?.failureKind, 'assertion')
  const text = renderToolResult({}, result)[0]?.text ?? ''
  assert.match(text, /Selected tests:/)
  assert.match(text, /Warnings: slow-test/)
  assert.match(text, /Report: \/r.json/)
  assert.match(renderToolResult({}, { kind: 'background', jobId: 'j1' })[0]?.text ?? '', /j1/)
  assert.match(renderToolResult({}, null)[0]?.text ?? '', /unavailable/)
  assert.match(renderToolResult({}, { verdict: 5 })[0]?.text ?? '', /unavailable/)
  assert.match(renderToolResult({}, 'text')[0]?.text ?? '', /unavailable/)
  assert.equal(blockedToolResult('approval-rejected', 'x', 2).durationMs, 2)
  assert.equal(errorToolResult('boom', 1).reasons[0]?.code, 'internal-error')
  const noRuns = toToolResult(createEmptyReport(new Date('2026-12-30T10:00:00.000Z'), 'blocked'), null)
  assert.equal(noRuns.durationMs, 0)
  assert.match(toolCard(null), /unavailable/)
  assert.match(toolCard({ kind: 'background', jobId: 'job-9' }), /job-9/)
  const card = toolCard({
    verdict: 'verified',
    reasons: [{ code: 'fail-to-pass', message: 'ok' }],
    transitions: [{ file: 'a', id: 'b', base: 'failed', candidate: 'passed', transition: 'fail-to-pass' }],
    reportPath: '/r.json',
  })
  assert.match(card, /Selected|a#b|Report: \/r/)
  const long = toolCard({ verdict: 'verified', reasons: [{ code: 'x', message: 'y'.repeat(10000) }] })
  assert.match(long, /truncated/)
  assert.equal(formatLocale('{{missing}}', {}), '{{missing}}')
})

test('plugin apply registers effects and tool execute fails closed on each error path', async () => {
  let disposer
  let effectRun
  apply({
    tools: {
      register: () => () => {
        disposer = true
      },
    },
    approval: { request: async () => 'allowed-once' },
    effect: (fn) => {
      effectRun = fn()
    },
  })
  assert.equal(typeof effectRun, 'function')
  effectRun()
  assert.equal(disposer, true)

  const approval = { request: async () => 'rejected' }
  const tool = createStarkProofTool({ approval })
  const invalid = await tool.execute({ bad: true }, { agent: { id: 'a' } })
  assert.equal(invalid.verdict, 'blocked')
  assert.equal(invalid.reasons[0]?.code, 'invalid-input')
  const badProfile = await tool.execute({ ...validInput, profile: '/no/such/profile.json' }, { agent: { id: 'a' } })
  assert.equal(badProfile.reasons[0]?.code, 'invalid-input')
  const backgroundNoJobs = await tool.execute({ ...validInput, background: true })
  assert.equal(backgroundNoJobs.verdict, 'blocked')
  assert.equal(backgroundNoJobs.reasons[0]?.code, 'approval-unavailable')
  const rejected = await tool.execute({ ...validInput, background: false }, { agent: { id: 'a' } })
  assert.equal(rejected.reasons[0]?.code, 'approval-rejected')

  const throwingApproval = createStarkProofTool({
    approval: {
      request: async () => {
        throw new Error('approval down')
      },
    },
  })
  const unavailable = await throwingApproval.execute(validInput, { agent: { id: 'a' } })
  assert.equal(unavailable.reasons[0]?.code, 'approval-unavailable')

  const throwingProof = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    proofRunner: async () => {
      throw new Error('runner exploded')
    },
  })
  const errored = await throwingProof.execute(validInput, { agent: { id: 'a' } })
  assert.equal(errored.verdict, 'error')
  assert.equal(errored.reasons[0]?.code, 'internal-error')

  const throwingWriter = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    proofRunner: async () => createEmptyReport(new Date('2026-12-30T10:00:00.000Z'), 'not_verified'),
    reportWriter: async () => {
      throw new Error('disk full')
    },
  })
  const noReport = await throwingWriter.execute(validInput, { agent: { id: 'a' } })
  assert.equal(noReport.verdict, 'not_verified')
  assert.equal(noReport.reportPath, null)
})

test('CLI config covers validation branches and repo overrides', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'stark-config-'))
  const previousHome = process.env.HOME
  const previousProfile = process.env.USERPROFILE
  process.env.HOME = join(work, 'home')
  process.env.USERPROFILE = process.env.HOME
  await mkdir(process.env.HOME, { recursive: true })
  t.after(async () => {
    process.env.HOME = previousHome
    process.env.USERPROFILE = previousProfile
    await rm(work, { recursive: true, force: true })
  })
  const writeRepoConfig = async (name, content) => {
    const repo = join(work, name)
    await mkdir(join(repo, '.stark-solution'), { recursive: true })
    const path = join(repo, '.stark-solution', 'config.json')
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
    return repo
  }
  await assert.rejects(loadConfig(await writeRepoConfig('bad', '{')), /not valid JSON/)
  await assert.rejects(loadConfig(await writeRepoConfig('array', [])), /JSON object/)
  await assert.rejects(loadConfig(await writeRepoConfig('unknown', { unknown: 1 })), /unsupported field/)
  await assert.rejects(loadConfig(await writeRepoConfig('profile', { profile: '' })), /profile/)
  await assert.rejects(loadConfig(await writeRepoConfig('dep', { dependencyPolicy: 'x' })), /dependencyPolicy/)
  await assert.rejects(loadConfig(await writeRepoConfig('timeout', { timeoutMs: '1' })), /timeoutMs/)
  await assert.rejects(loadConfig(await writeRepoConfig('repeats', { repeats: 1.5 })), /repeats/)
  await assert.rejects(loadConfig(await writeRepoConfig('strict', { strictAssertions: 'yes' })), /strictAssertions/)
  await assert.rejects(loadConfig(await writeRepoConfig('keep', { keepLogs: 1 })), /keepLogs/)
  await assert.rejects(loadConfig(await writeRepoConfig('format', { format: 'xml' })), /format/)
  await assert.rejects(loadConfig(await writeRepoConfig('outdir', { outDir: '' })), /outDir/)
  const dirRepo = join(work, 'dir-repo')
  await mkdir(join(dirRepo, '.stark-solution', 'config.json'), { recursive: true })
  await assert.rejects(loadConfig(dirRepo), /Could not read config file/)
  const validRepo = await writeRepoConfig('valid', {
    profile: 'node-test',
    dependencyPolicy: 'none',
    timeoutMs: 5000,
    repeats: 2,
    strictAssertions: true,
    keepLogs: false,
    format: 'sarif',
    outDir: 'reports',
  })
  const loaded = await loadConfig(validRepo)
  assert.equal(loaded.format, 'sarif')
  assert.equal(loaded.timeoutMs, 5000)
  assert.deepEqual(await loadConfig(join(work, 'no-config')), {})
})

test('process runner covers invalid options, launch errors, timeout, abort, and output limit', async () => {
  await assert.rejects(runProcess('', []), TypeError)
  await assert.rejects(runProcess('node', [], { maxOutputBytes: -1 }), TypeError)
  await assert.rejects(runProcess('node', [], { timeoutMs: 0 }), TypeError)
  await assert.rejects(
    runProcess(join(tmpdir(), 'stark-missing-executable'), []),
    (error) => error instanceof ProcessLaunchError && error.errno === 'ENOENT',
  )
  const aborted = new AbortController()
  aborted.abort()
  assert.equal((await runProcess(process.execPath, ['-e', ''], { signal: aborted.signal })).cancelled, true)
  const echo = await runProcess(process.execPath, ['-e', 'process.stdout.write("hello")'])
  assert.equal(echo.stdout, 'hello')
  const limited = await runProcess(process.execPath, ['-e', 'process.stdout.write("x".repeat(5000))'], {
    maxOutputBytes: 10,
  })
  assert.equal(limited.outputLimited, true)
  const timed = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { timeoutMs: 50 })
  assert.equal(timed.timedOut, true)
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 50)
  const cancelled = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
    signal: controller.signal,
  })
  assert.equal(cancelled.cancelled, true)
})

test('runProof worktree factory failures, progress, link-primary, and approved-setup', async (t) => {
  const repo = await createRepo(t, 'stark-extra-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')
  const input = {
    repoPath: repo.dir,
    baseCommit,
    candidateCommit,
    tests: [{ file: 'test/regression.test.mjs', id: 'regression is fixed' }],
    timeoutMs: 8000,
  }

  const failed = await runProof(input, {
    worktreesFactory: async () => {
      throw new Error('disk full')
    },
  })
  assert.equal(failed.verdict, 'blocked')
  assert.equal(failed.reasons[0]?.code, 'worktree-failed')
  assert.equal(failed.cleanup.worktreesRemoved, true)

  const aggregate = await runProof(input, {
    worktreesFactory: async () => {
      throw new AggregateError([new Error('one'), new Error('two')], 'cleanup failed')
    },
  })
  assert.equal(aggregate.verdict, 'error')
  assert.equal(aggregate.reasons[0]?.code, 'cleanup-failed')
  assert.equal(aggregate.cleanup.errors.length, 2)

  const noDeps = await runProof({ ...input, dependencyPolicy: 'link-primary' })
  assert.equal(noDeps.verdict, 'blocked')
  assert.equal(noDeps.reasons[0]?.code, 'dependency-missing')

  await mkdir(join(repo.dir, 'node_modules'), { recursive: true })
  const progress = []
  const linked = await runProof(
    { ...input, dependencyPolicy: 'link-primary' },
    { progress: (line) => progress.push(line), now: () => new Date('2026-12-30T10:00:00.000Z') },
  )
  assert.equal(linked.verdict, 'verified')
  assert.equal(linked.createdAt, '2026-12-30T10:00:00.000Z')
  assert.ok(progress.includes('Running base revision'))

  const setupOk = await runProof({
    ...input,
    dependencyPolicy: 'approved-setup',
    setupCommands: [[process.execPath, '-e', 'process.exit(0)']],
  })
  assert.equal(setupOk.verdict, 'verified')
  const setupFail = await runProof({
    ...input,
    dependencyPolicy: 'approved-setup',
    setupCommands: [[process.execPath, '-e', 'process.exit(1)']],
  })
  assert.equal(setupFail.verdict, 'blocked')
  assert.equal(setupFail.reasons[0]?.code, 'dependency-missing')
  await assert.rejects(
    runProof({ ...input, dependencyPolicy: 'approved-setup', setupCommands: [[]] }),
    /non-empty argv/,
  )

  const cancelled = await runProof(input, {
    worktreesFactory: async () => {
      throw new GitOperationError('worktree', {
        exitCode: null,
        signal: null,
        stdout: '',
        stderr: '',
        durationMs: 0,
        timedOut: false,
        cancelled: true,
        outputLimited: false,
      })
    },
  })
  assert.equal(cancelled.verdict, 'blocked')
  assert.equal(cancelled.reasons[0]?.code, 'cancelled')
  assert.equal(cancelled.cleanup.worktreesRemoved, true)
})
