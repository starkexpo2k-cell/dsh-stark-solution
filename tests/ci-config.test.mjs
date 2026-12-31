import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = new URL('..', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('workflows are SHA-pinned and cover the required CI, DSH, release, and hygiene jobs', async () => {
  const workflowDirectory = new URL('.github/workflows/', root)
  const names = (await readdir(workflowDirectory)).filter((name) => name.endsWith('.yml'))
  for (const required of [
    'ci.yml',
    'dsh.yml',
    'dependency-review.yml',
    'secrets.yml',
    'workflows-lint.yml',
    'nightly.yml',
    'release.yml',
    'pages.yml',
    'pr-hygiene.yml',
    'scorecard.yml',
  ]) {
    assert.ok(names.includes(required), required)
  }
  assert.equal(names.includes('publish.yml'), false)
  assert.equal(names.includes('release-please.yml'), false)
  for (const removed of ['release-please-config.json', '.release-please-manifest.json', '.github/dependabot.yml']) {
    await assert.rejects(access(new URL(removed, root)))
  }
  for (const name of names) {
    const source = await readFile(join(fileURLToPath(workflowDirectory), name), 'utf8')
    assert.equal(/NPM_TOKEN/.test(source), false, `${name} uses NPM_TOKEN`)
    for (const line of source.split('\n')) {
      const match = line.match(/^\s*-?\s*uses:\s+([^#\s]+)/)
      if (!match) continue
      assert.match(match[1], /@[0-9a-f]{40}$/, `${name}: unpinned action ${match[1]}`)
    }
  }
  const ci = await read('.github/workflows/ci.yml')
  assert.match(ci, /merge_group:/)
  for (const job of [
    'lint:',
    'typecheck:',
    'format:',
    'build:',
    'docs:',
    'test:',
    'coverage:',
    'pack:',
    'cli-smoke:',
    'invariants:',
    'eval:',
    'report:',
  ]) {
    assert.ok(ci.includes(job), job)
  }
  for (const os of ['ubuntu-latest', 'windows-latest', 'macos-latest']) assert.ok(ci.includes(os), os)
  assert.match(ci, /node:\s*\[24,\s*26\]/)
  const release = await read('.github/workflows/release.yml')
  for (const token of [
    'npm publish',
    '--provenance',
    'attest',
    'sbom',
    'sha256sum',
    'gh release create',
    'environment: release',
  ]) {
    assert.ok(release.includes(token), token)
  }
})

test('repository tracks no executable files or PRD file', () => {
  const output = execFileSync('git', ['ls-files', '-s'], { encoding: 'utf8' })
  const lines = output.split('\n').filter(Boolean)
  assert.deepEqual(
    lines.filter((line) => line.startsWith('100755')),
    [],
  )
  const files = lines.map((line) => line.split('\t')[1])
  assert.equal(files.includes('PRD.md'), false)
})

test('repository automation config, docs site, and package scripts exist', async () => {
  for (const path of [
    'eslint.config.js',
    '.prettierrc.json',
    '.prettierignore',
    'lefthook.yml',
    'commitlint.config.mjs',
    '.lintstagedrc.json',
    '.nvmrc',
    '.all-contributorsrc',
    'stryker.conf.mjs',
    'docs/.vitepress/config.mjs',
    'docs/index.md',
    'docs/getting-started.md',
    'docs/cli.md',
    'docs/dsh.md',
    'docs/schema.md',
    'docs/threat-model.md',
    'docs/troubleshooting.md',
    'docs/contributing.md',
    'docs/compatibility-matrix.md',
    'docs/assets/demo.gif',
    'templates/adapter/adapter.ts.tmpl',
    'templates/adapter/generator.mjs.tmpl',
    '.github/ISSUE_TEMPLATE/bug.yml',
    '.github/ISSUE_TEMPLATE/feature.yml',
    '.github/ISSUE_TEMPLATE/adapter-request.yml',
    '.github/ISSUE_TEMPLATE/config.yml',
    '.github/VULNERABILITY_REPORT.yml',
    '.github/labeler.yml',
    '.github/release.yml',
    'examples/hooks/stop-hook.mjs',
    'examples/hooks/stop-hook.sh',
    'examples/hooks/pre-commit.sh',
  ]) {
    await access(new URL(path, root))
  }
  const issueForms = await readdir(new URL('.github/ISSUE_TEMPLATE/', root))
  assert.equal(
    issueForms.some((name) => name.endsWith('.md')),
    false,
  )
  const pkg = JSON.parse(await read('package.json'))
  for (const script of [
    'lint',
    'format',
    'format:check',
    'coverage',
    'new-adapter',
    'mutate:core',
    'compat:matrix',
    'docs:build',
    'docs:dev',
    'check',
  ]) {
    assert.equal(typeof pkg.scripts[script], 'string', script)
  }
  assert.equal(pkg.scripts.prepare, 'npm run build')
  assert.equal(pkg.exports['.'], './lib/index.js')
  assert.equal(pkg.devDependencies.typescript.startsWith('^6'), true)
})
