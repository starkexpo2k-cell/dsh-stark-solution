import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { handleMcpRequest } from '../lib/mcp/server.js'
import { runProcess } from '../lib/git/process.js'
import { createRepo, regressionTestSource } from './helpers/repo.mjs'

const cli = fileURLToPath(new URL('../bin/stark-proof.mjs', import.meta.url))

function spawnMcp(lines, args = ['mcp', '--allow-unattended']) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }))
    child.stdin.end(`${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
  })
}

test('MCP handler serves initialize, tools/list, ping, errors, and invalid tools/call', async () => {
  const init = JSON.parse(
    await handleMcpRequest(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })),
  )
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.equal(init.result.serverInfo.name, 'stark-proof')
  assert.deepEqual(init.result.capabilities, { tools: {} })

  const notification = await handleMcpRequest(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
  assert.equal(notification, null)

  const list = JSON.parse(await handleMcpRequest(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })))
  assert.equal(list.result.tools[0].name, 'stark_proof')
  assert.equal(list.result.tools[0].inputSchema.type, 'object')

  const ping = JSON.parse(await handleMcpRequest(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' })))
  assert.deepEqual(ping.result, {})

  const unknown = JSON.parse(await handleMcpRequest(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'nope' })))
  assert.equal(unknown.error.code, -32601)
  const badTool = JSON.parse(
    await handleMcpRequest(
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'other', arguments: {} } }),
    ),
  )
  assert.equal(badTool.error.code, -32602)
  const parseError = JSON.parse(await handleMcpRequest('{not json'))
  assert.equal(parseError.error.code, -32700)

  const invalid = JSON.parse(
    await handleMcpRequest(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'stark_proof',
          arguments: { repoPath: '/repo', baseCommit: 'main', candidateCommit: 'dev', tests: [] },
        },
      }),
    ),
  )
  assert.equal(invalid.result.structuredContent.verdict, 'blocked')
  assert.equal(invalid.result.structuredContent.reasons[0].code, 'invalid-input')
})

test('MCP stdio server runs a real proof end to end and requires --allow-unattended', async (t) => {
  const repo = await createRepo(t, 'stark-mcp-e2e-')
  await repo.write('src/value.mjs', 'export const value = false\n')
  await repo.write('test/regression.test.mjs', regressionTestSource())
  const baseCommit = await repo.commit('base')
  await repo.write('src/value.mjs', 'export const value = true\n')
  const candidateCommit = await repo.commit('candidate')

  const denied = await runProcess(process.execPath, [cli, 'mcp'], { timeoutMs: 10_000 })
  assert.equal(denied.exitCode, 64)
  assert.match(denied.stderr, /--allow-unattended/)

  const result = await spawnMcp([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'stark_proof',
        arguments: {
          repoPath: repo.dir,
          baseCommit,
          candidateCommit,
          tests: [{ file: 'test/regression.test.mjs' }],
          timeoutMs: 8000,
        },
      },
    },
  ])
  assert.equal(result.exitCode, 0, result.stderr)
  const responses = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(responses.length, 3)
  assert.equal(responses[0].result.serverInfo.name, 'stark-proof')
  assert.equal(responses[1].result.tools[0].name, 'stark_proof')
  const payload = JSON.parse(responses[2].result.content[0].text)
  assert.equal(payload.verdict, 'verified')
  assert.equal(payload.reasons[0].code, 'fail-to-pass')
  assert.equal(payload.reportPath, null)
})
