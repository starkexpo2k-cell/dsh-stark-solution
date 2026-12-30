#!/usr/bin/env node
import { spawnSync } from 'node:child_process'

function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  return result.status ?? 1
}

const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' })
if ((build.status ?? 1) !== 0) process.exit(1)

const overall = run([
  '--test',
  '--experimental-test-coverage',
  '--test-coverage-include=lib/**',
  '--test-coverage-lines=90',
  '--test-coverage-functions=90',
  '--test-coverage-branches=80',
  'tests/**/*.test.mjs',
])
if (overall !== 0) process.exit(overall)

const verdict = run([
  '--test',
  '--experimental-test-coverage',
  '--test-coverage-include=lib/core/verdict.js',
  '--test-coverage-branches=100',
  'tests/verdict.test.mjs',
  'tests/verdict-branches.test.mjs',
  'tests/property.test.mjs',
])
process.exit(verdict)
