#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(import.meta.dirname, '..')
const binDir = join(root, 'node_modules', '.bin')
const dsh = join(binDir, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
try {
  await access(dsh)
} catch {
  process.stdout.write('dsh smoke skipped: @deepseek-ai/dsh is not installed in node_modules\n')
  process.exit(0)
}

const work = await mkdtemp(join(tmpdir(), 'stark-dsh-smoke-'))
try {
  const { stdout: packOut } = await exec('npm', ['pack', '--json', '--pack-destination', work], { cwd: root })
  const tarball = join(work, JSON.parse(packOut)[0].filename)
  const env = {
    ...process.env,
    DSH_HOME: join(work, 'dsh-home'),
    PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
  }
  const added = await exec(dsh, ['plugin', '--profile', 'ci', 'add', tarball], { cwd: root, env, timeout: 120_000 })
  const dump = await exec(dsh, ['--profile', 'ci', '--dump-config'], { cwd: root, env, timeout: 60_000 })
  const config = `${added.stdout}\n${dump.stdout}`
  assert.match(config, /# == dsh-stark-solution/)
  assert.match(config, /name:\s*dsh-stark-solution/)
  assert.match(config, /id:\s*stark-solution/)
  process.stdout.write(
    'dsh smoke passed: tarball added to profile ci and dump-config contains the stark-solution bundle\n',
  )
} finally {
  await rm(work, { recursive: true, force: true })
}
