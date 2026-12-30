import test from 'node:test'
import assert from 'node:assert/strict'
import Ajv2020 from 'ajv/dist/2020.js'
import { assertObjectJsonSchema, assertSupportedJsonSchema } from '@deepseek-ai/dsh-tools'
import * as plugin from '../lib/index.js'
import { createStarkProofTool, OUTPUT_SCHEMA } from '../lib/dsh/plugin.js'
import { createEmptyReport } from '../lib/core/report.js'

const ajv = new Ajv2020({ strict: false })
const validateResult = ajv.compile(OUTPUT_SCHEMA)

const request = {
  repoPath: '/repo',
  baseCommit: 'a'.repeat(40),
  candidateCommit: 'b'.repeat(40),
  tests: [{ file: 'test/regression.test.mjs', id: 'regression is fixed' }],
}

function makeReport(verdict = 'verified') {
  const report = createEmptyReport(new Date('2026-12-30T10:00:00.000Z'), verdict)
  report.reasons = [{ code: verdict === 'verified' ? 'fail-to-pass' : 'approval-rejected', message: 'ok' }]
  report.tests = [
    {
      file: 'test/regression.test.mjs',
      id: 'regression is fixed',
      rawId: 'regression is fixed',
      base: { status: 'failed', failureKind: 'assertion' },
      candidate: { status: 'passed' },
      transition: 'fail-to-pass',
    },
  ]
  report.runs = {
    base: {
      adapter: { id: 'node-test-reporter-v2', version: 1 },
      status: 'completed',
      exitCode: 1,
      signal: null,
      durationMs: 5,
      conditions: [],
      summary: { tests: 1, passed: 0, failed: 1, errored: 0, skipped: 0, notRun: 0 },
      log: { truncated: false, path: null },
    },
    candidate: null,
  }
  return report
}

test('package root exports the Cordis plugin contract without a default export', () => {
  assert.equal(plugin.name, 'stark-solution')
  assert.deepEqual([...plugin.inject], ['tools', 'approval'])
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(Object.hasOwn(plugin, 'default'), false)
  let registered
  const dispose = () => {}
  plugin.apply({
    tools: {
      register: (tool) => {
        registered = tool
        return dispose
      },
    },
    approval: { request: async () => 'allowed-once' },
  })
  assert.equal(registered.name, 'stark_proof')
  assert.equal(registered.parameters.type, 'object')
})

test('tool schemas stay inside the DSH JSON Schema subset', () => {
  const tool = createStarkProofTool({ approval: { request: async () => 'allowed-once' } })
  assert.match(tool.description, /StarkProof/)
  assert.doesNotThrow(() => assertSupportedJsonSchema(tool.parameters))
  assert.doesNotThrow(() => assertObjectJsonSchema(tool.parameters))
  assert.doesNotThrow(() => assertSupportedJsonSchema(tool.output.schema))
  assert.equal(typeof tool.timeoutMs, 'number')
  assert.equal(Object.hasOwn(plugin, 'default'), false)
})

test('requires one-shot approval with self-contained reason, then returns a structured result', async () => {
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
      return makeReport('verified')
    },
    reportWriter: async () => '/reports/proof.json',
  })
  const agent = { id: 'agent-1' }
  const signal = new AbortController().signal
  const result = await tool.execute(request, { agent, callId: 'call-1', signal })

  assert.equal(proofStarted, true)
  assert.equal(approvalRequest.agent, agent)
  assert.equal(approvalRequest.toolName, 'stark_proof')
  assert.equal(approvalRequest.callId, 'call-1')
  assert.equal(approvalRequest.signal, signal)
  assert.match(approvalRequest.reason, /test\/regression\.test\.mjs#regression is fixed/)
  assert.match(approvalRequest.reason, new RegExp(request.baseCommit))
  assert.match(approvalRequest.reason, new RegExp(request.candidateCommit))
  assert.match(approvalRequest.reason, /--test/)
  assert.match(approvalRequest.reason, /TZ/)
  assert.match(approvalRequest.reason, /Dependency policy: none/)
  assert.match(approvalRequest.reason, /operating-system permissions/)
  assert.match(approvalRequest.reason, /not a sandbox/)
  assert.match(approvalRequest.displayReason.en, /Allow StarkProof/)
  assert.equal(result.verdict, 'verified')
  assert.equal(result.reportPath, '/reports/proof.json')
  assert.equal(result.transitions[0].transition, 'fail-to-pass')
  assert.equal(validateResult(result), true, JSON.stringify(validateResult.errors))
  const rendered = tool.output.render(request, result)
  assert.match(rendered[0].text, /StarkProof verdict: verified/)
  assert.match(rendered[0].text, /not whole-patch correctness/)
})

test('all non-grant approval outcomes become structured blocked results, never thrown text', async () => {
  for (const [outcome, expectedCode] of [
    ['rejected', 'approval-rejected'],
    ['cancelled', 'approval-cancelled'],
    ['unavailable', 'approval-unavailable'],
  ]) {
    let proofStarted = false
    const tool = createStarkProofTool({
      approval: { request: async () => outcome },
      proofRunner: async () => {
        proofStarted = true
        return makeReport()
      },
    })
    const result = await tool.execute(request, { agent: {}, signal: new AbortController().signal })
    assert.equal(proofStarted, false)
    assert.equal(result.verdict, 'blocked')
    assert.equal(result.reasons[0].code, expectedCode)
    assert.equal(result.reportPath, null)
    assert.equal(validateResult(result), true, JSON.stringify(validateResult.errors))
  }
})

test('missing active agent and invalid input return structured blocked results without requesting approval', async () => {
  let approvalCalled = false
  const tool = createStarkProofTool({
    approval: {
      request: async () => {
        approvalCalled = true
        return 'allowed-once'
      },
    },
    proofRunner: async () => makeReport(),
  })
  const noAgent = await tool.execute(request, {})
  assert.equal(noAgent.verdict, 'blocked')
  assert.equal(noAgent.reasons[0].code, 'approval-unavailable')
  assert.equal(approvalCalled, false)

  const invalid = await tool.execute({ ...request, tests: [{ file: '../escape.test.mjs' }] }, { agent: {} })
  assert.equal(invalid.verdict, 'blocked')
  assert.equal(invalid.reasons[0].code, 'invalid-input')
  assert.equal(approvalCalled, false)
  assert.equal(validateResult(invalid), true)
})

test('approval service failure fails closed as unavailable', async () => {
  const tool = createStarkProofTool({
    approval: {
      request: async () => {
        throw new Error('no open turn')
      },
    },
    proofRunner: async () => makeReport(),
  })
  const result = await tool.execute(request, { agent: {} })
  assert.equal(result.verdict, 'blocked')
  assert.equal(result.reasons[0].code, 'approval-unavailable')
})

test('honours exec.signal and reports internal errors as error results', async () => {
  const tool = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    proofRunner: async (_input, options) => {
      assert.equal(options.signal.aborted, true)
      return makeReport('blocked')
    },
  })
  const controller = new AbortController()
  controller.abort()
  const cancelled = await tool.execute(request, { agent: {}, signal: controller.signal })
  assert.equal(cancelled.verdict, 'blocked')

  const failing = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    proofRunner: async () => {
      throw new Error('boom')
    },
  })
  const failed = await failing.execute(request, { agent: {} })
  assert.equal(failed.verdict, 'error')
  assert.equal(failed.reasons[0].code, 'internal-error')
  assert.equal(validateResult(failed), true)
})

test('background mode starts a host job, reports progress, and settles with the result', async () => {
  let spec
  const progress = []
  const tool = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    getJobs: () => ({
      start: (value) => {
        spec = value
        return 'job-42'
      },
    }),
    proofRunner: async (_input, options) => {
      options.progress('base done')
      return makeReport('verified')
    },
    reportWriter: async () => '/reports/bg.json',
  })
  const result = await tool.execute({ ...request, background: true }, { agent: {}, callId: 'c1' })
  assert.deepEqual(result, { kind: 'background', jobId: 'job-42' })
  assert.equal(validateResult(result), true, JSON.stringify(validateResult.errors))
  const rendered = tool.output.render(request, result)
  assert.match(rendered[0].text, /background/)
  const hooks = spec.run({ updateProgress: (line) => progress.push(line) })
  const outcome = await hooks.done
  assert.equal(outcome.status, 'completed')
  assert.equal(progress.includes('base done'), true)
  const parsed = JSON.parse(outcome.result)
  assert.equal(parsed.verdict, 'verified')
  assert.equal(parsed.reportPath, '/reports/bg.json')
})

test('background cancellation forwards abort to the proof runner', async () => {
  let spec
  let observedSignal
  const tool = createStarkProofTool({
    approval: { request: async () => 'allowed-once' },
    getJobs: () => ({
      start: (value) => {
        spec = value
        return 'job-7'
      },
    }),
    proofRunner: async (_input, options) => {
      observedSignal = options.signal
      await new Promise((resolve) => {
        options.signal.addEventListener('abort', resolve, { once: true })
      })
      return makeReport('blocked')
    },
  })
  await tool.execute({ ...request, background: true }, { agent: {} })
  const hooks = spec.run({ updateProgress() {} })
  hooks.cancel('user stopped')
  const outcome = await hooks.done
  assert.equal(observedSignal.aborted, true)
  assert.equal(outcome.status, 'completed')
})

test('render never throws on malformed values', () => {
  const tool = createStarkProofTool({ approval: { request: async () => 'allowed-once' } })
  for (const value of [null, undefined, 42, 'text', {}, { verdict: 'verified' }]) {
    const blocks = tool.output.render({}, value)
    assert.equal(Array.isArray(blocks), true)
    assert.equal(blocks[0].type, 'text')
  }
})
