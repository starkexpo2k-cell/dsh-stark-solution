import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import { runProcess } from '../lib/git/process.js'
import { readSchema } from '../lib/core/schema.js'
import { createRepo, regressionTestSource } from './helpers/repo.mjs'

const cliPath = fileURLToPath(new URL('../bin/stark-proof.mjs', import.meta.url))
const schema = await readSchema()
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

async function runCli(args, env = {}) {
  const created = env.HOME === undefined
  const home = env.HOME ?? (await mkdtemp(join(tmpdir(), 'stark-cli-home-')))
  try {
    return await runProcess(process.execPath, [cliPath, ...args], {
      env: { ...process.env, ...env, HOME: home, USERPROFILE: home },
      timeoutMs: 30_000,
      maxOutputBytes: 4 * 1024 * 1024,
    })
  } finally {
    if (created) await rm(home, { recursive: true, force: true })
  }
}

async function makeRegressionRepo(t, prefix) {
  const repo = await createRepo(t, prefix)
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base regression')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('fix regression')
  return { ...repo, baseCommit, candidateCommit }
}

test('CLI prove returns exit 0 JSON, validates against schema, and writes --out and --out-dir files', async (t) => {
  const repo = await makeRegressionRepo(t, 'stark-cli-e2e-')
  const outFile = join(repo.parent, 'report.json')
  const outDir = join(repo.parent, 'reports')
  const result = await runCli([
    'prove',
    '--repo',
    repo.dir,
    '--base',
    repo.baseCommit,
    '--candidate',
    repo.candidateCommit,
    '--test',
    'test/regression.test.mjs',
    '--out',
    outFile,
    '--out-dir',
    outDir,
  ])
  assert.equal(result.exitCode, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.verdict, 'verified')
  assert.equal(report.reasons[0].code, 'fail-to-pass')
  assert.equal(report.tests[0].transition, 'fail-to-pass')
  assert.equal(report.runs.base.summary.failed, 1)
  assert.equal(validate(report), true, JSON.stringify(validate.errors))
  const fileReport = JSON.parse(await readFile(outFile, 'utf8'))
  assert.equal(fileReport.verdict, 'verified')
  const dirEntries = await import('node:fs/promises').then((fs) => fs.readdir(outDir))
  assert.equal(
    dirEntries.some((name) => name.endsWith('-verified.json')),
    true,
  )
})

test('CLI supports markdown, ctrf, junit formats and explain/schema/adapters commands', async (t) => {
  const repo = await makeRegressionRepo(t, 'stark-cli-formats-')
  const args = [
    '--repo',
    repo.dir,
    '--base',
    repo.baseCommit,
    '--candidate',
    repo.candidateCommit,
    '--test',
    'test/regression.test.mjs',
  ]
  const markdown = await runCli([...args, '--format', 'markdown'])
  assert.equal(markdown.exitCode, 0, markdown.stderr)
  assert.match(markdown.stdout, /# StarkProof result/)
  assert.match(markdown.stdout, /\*\*Verdict:\*\* verified/)

  const ctrf = await runCli([...args, '--format', 'ctrf'])
  assert.equal(ctrf.exitCode, 0)
  assert.equal(JSON.parse(ctrf.stdout).results.summary.passed, 1)

  const junit = await runCli([...args, '--format', 'junit'])
  assert.equal(junit.exitCode, 0)
  assert.match(junit.stdout, /<testsuite/)

  const saved = join(repo.parent, 'saved.json')
  await writeFile(saved, markdown.stdout.replace('# StarkProof result', '# placeholder'))
  const outReport = await runCli([...args, '--out', saved])
  assert.equal(outReport.exitCode, 0)
  const explained = await runCli(['explain', saved])
  assert.equal(explained.exitCode, 0, explained.stderr)
  assert.match(explained.stdout, /# StarkProof result/)
  assert.match(explained.stdout, /verified/)

  const schemaResult = await runCli(['schema', '--version', '2'])
  assert.equal(schemaResult.exitCode, 0)
  assert.equal(JSON.parse(schemaResult.stdout).$schema, 'https://json-schema.org/draft/2020-12/schema')
  const badSchema = await runCli(['schema', '--version', '1'])
  assert.equal(badSchema.exitCode, 64)

  const adapters = await runCli(['adapters'])
  assert.equal(adapters.exitCode, 0)
  assert.match(adapters.stdout, /node-test-reporter-v2/)
  assert.match(adapters.stdout, /node-test/)
})

test('CLI exit codes and usage errors follow DEC-04', async (t) => {
  const usage = await runCli(['prove', '--repo', '.'])
  assert.equal(usage.exitCode, 64)
  assert.match(usage.stderr, /--base|--test/)

  const unknown = await runCli(['nonsense'])
  assert.equal(unknown.exitCode, 64)
  assert.match(unknown.stderr, /Unknown command/)

  const unsafe = await runCli([
    'prove',
    '--repo',
    '/tmp',
    '--base',
    'a'.repeat(40),
    '--candidate',
    'b'.repeat(40),
    '--test',
    '../escape.test.mjs',
  ])
  assert.equal(unsafe.exitCode, 64)
  assert.equal(unsafe.stdout, '')

  const repo = await createRepo(t, 'stark-cli-exit-')
  await repo.write('src/value.mjs', 'export const value = 1\n')
  await repo.write(
    'test/pass.test.mjs',
    "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { value } from '../src/value.mjs'\ntest('passes', () => assert.equal(value, 1))\n",
  )
  const base = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = 1\n// touched\n')
  const candidate = await repo.commit('candidate')
  const notVerified = await runCli([
    'prove',
    '--repo',
    repo.dir,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    'test/pass.test.mjs',
  ])
  assert.equal(notVerified.exitCode, 1)
  assert.equal(JSON.parse(notVerified.stdout).verdict, 'not_verified')

  await repo.write(
    'test/broken.test.mjs',
    "import { missing } from 'no-such-package-xyz'\nimport test from 'node:test'\ntest('x', () => missing())\n",
  )
  const dep = await runCli([
    'prove',
    '--repo',
    repo.dir,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    'test/broken.test.mjs',
  ])
  assert.equal(dep.exitCode, 3)
  assert.equal(JSON.parse(dep.stdout).verdict, 'blocked')
})

test('CLI config precedence: CLI > repo config > user config > built-in', async (t) => {
  const repo = await createRepo(t, 'stark-cli-config-')
  await repo.write('src/value.mjs', 'export const value = null\n')
  await repo.write(
    'test/crash.test.mjs',
    "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { value } from '../src/value.mjs'\ntest('crash', () => assert.equal(value.fixed, true))\n",
  )
  const base = await repo.commit('base crash')
  await repo.write('src/value.mjs', 'export const value = { fixed: true }\n')
  const candidate = await repo.commit('fix crash')
  const args = ['prove', '--repo', repo.dir, '--base', base, '--candidate', candidate, '--test', 'test/crash.test.mjs']

  const home = await mkdtemp(join(tmpdir(), 'stark-cli-home-cfg-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, '.config', 'stark-proof'), { recursive: true })
  await writeFile(
    join(home, '.config', 'stark-proof', 'config.json'),
    JSON.stringify({ strictAssertions: true, format: 'markdown' }),
  )

  const userApplied = await runCli(args, { HOME: home })
  assert.equal(userApplied.exitCode, 2, userApplied.stderr)
  assert.match(userApplied.stdout, /# StarkProof result/)
  assert.match(userApplied.stdout, /non-assertion-failure/)

  await mkdir(join(repo.dir, '.stark-solution'), { recursive: true })
  await writeFile(join(repo.dir, '.stark-solution', 'config.json'), JSON.stringify({ strictAssertions: false }))
  const repoOverridesUser = await runCli(args, { HOME: home })
  assert.equal(repoOverridesUser.exitCode, 0, repoOverridesUser.stderr)
  assert.match(repoOverridesUser.stdout, /# StarkProof result/)
  assert.match(repoOverridesUser.stdout, /\*\*Verdict:\*\* verified/)

  const cliOverridesRepo = await runCli([...args, '--strict-assertions', '--format', 'json'], { HOME: home })
  assert.equal(cliOverridesRepo.exitCode, 2)
  assert.equal(JSON.parse(cliOverridesRepo.stdout).verdict, 'inconclusive')
})

test('CLI --test file#id selects a narrow test and skips slow tests in the same file', async (t) => {
  const repo = await createRepo(t, 'stark-cli-id-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write(
    'test/mixed.test.mjs',
    `import test from 'node:test'
import assert from 'node:assert/strict'
import { value } from '../src/value.mjs'
test('fast target', () => assert.equal(value, true))
test('slow unrelated', async () => { await new Promise((resolve) => setTimeout(resolve, 2500)); assert.ok(true) })
`,
  )
  const base = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidate = await repo.commit('fix')
  const started = Date.now()
  const result = await runCli([
    'prove',
    '--repo',
    repo.dir,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    'test/mixed.test.mjs#fast target',
    '--timeout-ms',
    '1500',
  ])
  const elapsed = Date.now() - started
  assert.equal(result.exitCode, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.verdict, 'verified')
  assert.equal(report.tests.length, 1)
  assert.equal(report.tests[0].id, 'fast target')
  assert.ok(elapsed < 1500 + 2500, `expected fast selection, took ${elapsed}ms`)
})
