import test from 'node:test'
import assert from 'node:assert/strict'
import { runProcess } from '../src/process.mjs'

test('runs an executable with separate arguments and captures output', async () => {
  const result = await runProcess(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', 'safe arg'])

  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, 'safe arg')
  assert.equal(result.timedOut, false)
  assert.equal(result.outputLimited, false)
})

test('terminates timed-out processes', async () => {
  const result = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
    timeoutMs: 50,
  })

  assert.equal(result.timedOut, true)
  assert.notEqual(result.exitCode, 0)
})

test('terminates processes that exceed the combined output limit', async () => {
  const result = await runProcess(process.execPath, ['-e', 'process.stdout.write("x".repeat(4096))'], {
    maxOutputBytes: 64,
  })

  assert.equal(result.outputLimited, true)
  assert.ok(Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) <= 64)
})

test('withdraws an aborted process', async () => {
  const controller = new AbortController()
  const processRun = runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
    signal: controller.signal,
    timeoutMs: 5000,
  })
  setTimeout(() => controller.abort(), 50)

  const result = await processRun
  assert.equal(result.cancelled, true)
})
