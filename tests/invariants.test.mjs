import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { acquireRepoLock, LockError } from '../lib/core/lock.js'
import { runProcess } from '../lib/git/process.js'

test('no runtime source file imports a network module or calls fetch', async () => {
  const root = 'lib'
  const files = []
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.name.endsWith('.js')) files.push(full)
    }
  }
  await walk(root)
  const forbidden = [
    /from\s+['"]node:(?:http|https|http2|net|tls|dgram|dns)['"]/,
    /\bfetch\s*\(/,
    /from\s+['"](?:undici|axios|got|node-fetch)['"]/,
  ]
  const offenders = []
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    for (const pattern of forbidden) {
      if (pattern.test(source)) offenders.push(`${file}: ${pattern}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('CLI runs under the Node permission model without network permission', async () => {
  const result = await runProcess(
    process.execPath,
    [
      '--permission',
      '--allow-fs-read=*',
      '--allow-fs-write=*',
      '--allow-child-process',
      'bin/stark-proof.mjs',
      '--help',
    ],
    { timeoutMs: 15_000 },
  )
  assert.equal(result.exitCode, 0, result.stderr)
  assert.match(result.stdout, /stark-proof - local regression proof CLI/)
})

test('repository lock serialises concurrent runs on the same repository and clears stale locks', async () => {
  const key = join('tmp', `stark-lock-test-${process.pid}-${Date.now()}`)
  const first = await acquireRepoLock(key, { timeoutMs: 500 })
  await assert.rejects(() => acquireRepoLock(key, { timeoutMs: 120, pollMs: 10 }), LockError)
  await first.release()
  const second = await acquireRepoLock(key, { timeoutMs: 500, pollMs: 10 })
  await second.release()

  const stale = await acquireRepoLock(key, { timeoutMs: 500, pollMs: 10 })
  await writeFile(stale.path, JSON.stringify({ pid: 2147483646, createdAt: new Date().toISOString() }))
  const recovered = await acquireRepoLock(key, { timeoutMs: 500, pollMs: 10, signal: new AbortController().signal })
  await recovered.release()
})

test('lock acquisition aborts when the signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(() => acquireRepoLock('aborted-key', { timeoutMs: 200, signal: controller.signal }), LockError)
})
