#!/usr/bin/env node
import { cp, mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(import.meta.dirname, '..')
const work = await mkdtemp(join(tmpdir(), 'stark-cli-smoke-'))
try {
  const packDir = join(work, 'pack')
  const installDir = join(work, 'install')
  await mkdir(packDir, { recursive: true })
  await mkdir(installDir, { recursive: true })
  const { stdout: packStdout } = await exec('npm', ['pack', '--json', '--pack-destination', packDir], { cwd: root })
  const packed = JSON.parse(packStdout)
  const tarball = join(packDir, packed[0].filename)
  await exec('npm', ['install', '--prefix', installDir, '--ignore-scripts', '--no-audit', '--no-fund', tarball])
  const cli = join(installDir, 'node_modules', 'dsh-stark-solution', 'bin', 'stark-proof.mjs')
  const { stdout: helpStdout } = await exec(process.execPath, [cli, '--help'])
  if (!helpStdout.includes('prove')) throw new Error('CLI help is missing the prove command')

  const repo = join(work, 'repo')
  await cp(join(root, 'examples', 'buggy-calculator'), repo, { recursive: true })
  const git = (args) => exec('git', ['-C', repo, ...args])
  await git(['init', '-q', '-b', 'main'])
  await git(['config', 'user.name', 'StarkProof Smoke'])
  await git(['config', 'user.email', 'smoke@example.invalid'])
  await git(['add', '-A'])
  await git(['commit', '-qm', 'base: buggy add'])
  const base = (await git(['rev-parse', 'HEAD'])).stdout.trim()
  const source = await readFile(join(repo, 'src', 'calculator.mjs'), 'utf8')
  await writeFile(join(repo, 'src', 'calculator.mjs'), source.replace('return a - b', 'return a + b'))
  await git(['add', '-A'])
  await git(['commit', '-qm', 'candidate: fix add'])
  const candidate = (await git(['rev-parse', 'HEAD'])).stdout.trim()
  const { stdout: reportStdout } = await exec(process.execPath, [
    cli,
    'prove',
    '--repo',
    repo,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    'test/calculator.test.mjs#add returns the sum',
  ])
  const report = JSON.parse(reportStdout)
  if (report.verdict !== 'verified') throw new Error(`Expected verified, got ${report.verdict}`)
  process.stdout.write(`cli-smoke: ${report.verdict}\n`)
} finally {
  await rm(work, { recursive: true, force: true })
}
