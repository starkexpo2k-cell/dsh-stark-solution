#!/usr/bin/env node
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(import.meta.dirname, '..')
const work = await mkdtemp(join(tmpdir(), 'stark-demo-'))
try {
  await cp(join(root, 'examples', 'buggy-calculator'), work, { recursive: true })
  const git = (args) => exec('git', ['-C', work, ...args])
  await git(['init', '-q', '-b', 'main'])
  await git(['config', 'user.name', 'StarkProof Demo'])
  await git(['config', 'user.email', 'demo@example.invalid'])
  await git(['add', '-A'])
  await git(['commit', '-qm', 'base: buggy add'])
  const base = (await git(['rev-parse', 'HEAD'])).stdout.trim()
  const source = await readFile(join(work, 'src', 'calculator.mjs'), 'utf8')
  await writeFile(join(work, 'src', 'calculator.mjs'), source.replace('return a - b', 'return a + b'))
  await git(['add', '-A'])
  await git(['commit', '-qm', 'candidate: fix add'])
  const candidate = (await git(['rev-parse', 'HEAD'])).stdout.trim()
  const cli = join(root, 'bin', 'stark-proof.mjs')
  const { stdout } = await exec(process.execPath, [
    cli,
    'prove',
    '--repo',
    work,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    'test/calculator.test.mjs#add returns the sum',
  ])
  const report = JSON.parse(stdout)
  process.stdout.write(`${report.verdict}: ${report.reasons.map((reason) => reason.code).join(', ')}\n`)
  process.exitCode = report.verdict === 'verified' ? 0 : 1
} finally {
  await rm(work, { recursive: true, force: true })
}
