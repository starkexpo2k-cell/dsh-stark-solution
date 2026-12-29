import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, createStarkProofTool, inject, name } from '../src/plugin.mjs'

const request = {
  repoPath: '/repo',
  baseCommit: 'a'.repeat(40),
  candidateCommit: 'b'.repeat(40),
  testFiles: ['test/regression.test.mjs'],
}

test('declares DSH host services and registers the StarkProof tool', () => {
  let registered
  apply({
    tools: { register: (tool) => { registered = tool } },
    approval: { request: async () => 'allowed-once' },
  })

  assert.equal(name, 'stark-solution')
  assert.deepEqual(inject, ['tools', 'approval'])
  assert.equal(registered.name, 'stark_proof')
})

test('requires a one-shot approval before starting a proof', async () => {
  let proofStarted = false
  let approvalRequest
  const tool = createStarkProofTool({
    approval: {
      request: async (value) => {
        approvalRequest = value
        return 'allowed-once'
      },
    },
    proofRunner: async () => {
      proofStarted = true
      return { verdict: 'verified' }
    },
  })
  const agent = { id: 'agent' }
  const signal = new AbortController().signal
  const result = await tool.execute(request, { agent, callId: 'call', signal })

  assert.equal(proofStarted, true)
  assert.equal(approvalRequest.agent, agent)
  assert.equal(approvalRequest.toolName, 'stark_proof')
  assert.equal(approvalRequest.callId, 'call')
  assert.equal(approvalRequest.signal, signal)
  assert.match(approvalRequest.reason, /selected tests: \["test\/regression\.test\.mjs"\]/)
  assert.match(approvalRequest.reason, /operating-system permissions/)
  assert.deepEqual(JSON.parse(result), { verdict: 'verified' })
})

test('fails closed on a denied approval and on a missing active agent', async () => {
  let proofStarted = false
  const tool = createStarkProofTool({
    approval: { request: async () => 'rejected' },
    proofRunner: async () => {
      proofStarted = true
      return {}
    },
  })

  await assert.rejects(tool.execute(request, { agent: {}, signal: new AbortController().signal }), /not authorized/)
  await assert.rejects(tool.execute(request, {}), /active DSH agent/)
  assert.equal(proofStarted, false)
})
