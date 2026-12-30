#!/usr/bin/env node
// Claude Code / agent hook example. Reads JSON from stdin, runs StarkProof, and
// prints a structured block decision when the proof is not verified.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
let input = ''
for await (const chunk of process.stdin) input += chunk
let event = {}
try {
  event = input.trim() ? JSON.parse(input) : {}
} catch {
  event = {}
}
const repo = event.cwd ?? process.cwd()
const base = process.env.STARK_PROOF_BASE ?? event.base
const test = process.env.STARK_PROOF_TEST ?? event.test
if (!base || !test) {
  process.stdout.write(JSON.stringify({ decision: 'allow', reason: 'StarkProof hook not configured' }) + '\n')
  process.exit(0)
}
try {
  const candidate = (await exec('git', ['-C', repo, 'rev-parse', 'HEAD'])).stdout.trim()
  const { stdout } = await exec('stark-proof', [
    'prove',
    '--repo',
    repo,
    '--base',
    base,
    '--candidate',
    candidate,
    '--test',
    test,
  ])
  const report = JSON.parse(stdout)
  if (report.verdict === 'verified') {
    process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n')
    process.exit(0)
  }
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `StarkProof verdict: ${report.verdict}` }) + '\n')
  process.exit(2)
} catch (error) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `StarkProof failed: ${error.message}` }) + '\n')
  process.exit(2)
}
