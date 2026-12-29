import { runProof } from './proof.mjs'
import { validateProofInput } from './contract.mjs'

export const name = 'stark-solution'
export const inject = ['tools', 'approval']

const TOOL_NAME = 'stark_proof'

export function apply(ctx) {
  ctx.tools.register(createStarkProofTool({ approval: ctx.approval }))
}

export function createStarkProofTool({ approval, proofRunner = runProof }) {
  return {
    name: TOOL_NAME,
    description: 'Compare an explicit regression test on two immutable Git commits.',
    parameters: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', maxLength: 4096, description: 'Path to the local Git repository.' },
        baseCommit: { type: 'string', description: 'Full base commit hash.' },
        candidateCommit: { type: 'string', description: 'Full candidate commit hash.' },
        testFiles: {
          type: 'array',
          description: 'Explicit relative POSIX paths to Node.js test files.',
          minItems: 1,
          maxItems: 20,
          uniqueItems: true,
          items: { type: 'string', maxLength: 512 },
        },
        timeoutMs: {
          type: 'integer',
          minimum: 1_000,
          maximum: 600_000,
          description: 'Per-revision test timeout in milliseconds.',
        },
      },
      required: ['repoPath', 'baseCommit', 'candidateCommit', 'testFiles'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const request = validateProofInput(args)
      if (!exec?.agent) {
        throw new Error('StarkProof requires an active DSH agent to request one-shot approval.')
      }
      const outcome = await approval.request({
        agent: exec.agent,
        toolName: TOOL_NAME,
        callId: exec.callId,
        reason: [
          `Compare ${request.baseCommit} with ${request.candidateCommit} in repository ${JSON.stringify(request.repoPath)}.`,
          `Run selected tests: ${JSON.stringify(request.testFiles)}.`,
          "Test code runs with this account's operating-system permissions.",
        ].join(' '),
        signal: exec.signal,
      })
      if (outcome !== 'allowed-once') {
        throw new Error(`StarkProof was not authorized: ${outcome}.`)
      }
      exec.signal?.throwIfAborted()
      return JSON.stringify(await proofRunner(request, { signal: exec.signal }))
    },
  }
}
