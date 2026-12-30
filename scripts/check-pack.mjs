#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const exec = promisify(execFile)
const work = await mkdtemp(join(tmpdir(), 'stark-pack-'))
try {
  const { stdout } = await exec('npm', ['pack', '--json', '--pack-destination', work], { cwd: process.cwd() })
  const packed = JSON.parse(stdout)[0]
  const files = packed.files.map((file) => file.path)
  for (const required of [
    'package.json',
    'cordis.patch.yml',
    'lib/index.js',
    'lib/dsh/plugin.js',
    'lib/core/proof.js',
    'lib/cli/main.js',
    'bin/stark-proof.mjs',
    'schema/stark-proof-v2.json',
    'README.md',
    'LICENSE',
  ]) {
    assert.ok(files.includes(required), `missing packed file: ${required}`)
  }
  assert.equal(files.includes('package-lock.json'), false)
  assert.equal(
    files.some((file) => file.startsWith('tests/')),
    false,
  )
  assert.equal(
    files.some((file) => file.startsWith('src/')),
    false,
  )

  const tarball = join(work, packed.filename)
  await exec('tar', ['-xzf', tarball, '-C', work])
  const pkg = JSON.parse(await readFile(join(work, 'package', 'package.json'), 'utf8'))
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [])
  const entry = pkg.exports['.']
  const mod = await import(pathToFileURL(join(work, 'package', entry)).href)
  assert.equal(typeof mod.apply, 'function')
  assert.equal(mod.name, 'stark-solution')
  assert.equal(Object.hasOwn(mod, 'default'), false)
  await writeFile(join(work, 'ok'), 'ok')
  process.stdout.write(`pack check passed: ${packed.filename} (${packed.files.length} files)\n`)
} finally {
  await rm(work, { recursive: true, force: true })
}
