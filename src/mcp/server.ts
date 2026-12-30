import { createInterface } from 'node:readline'
import { runProof } from '../core/proof.js'
import { InputError } from '../core/contract.js'
import { reasonMessage, type ReasonCode } from '../core/reasons.js'
import { redactText } from '../core/redact.js'
import { toToolResult } from '../dsh/presentation.js'
import { STARK_PROOF_PARAMETERS, TOOL_NAME } from '../dsh/plugin.js'

const PROTOCOL_VERSION = '2025-06-18'

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

function response(id: string | number | null | undefined, result: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result })
}

function errorResponse(id: string | number | null | undefined, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
}

export const MCP_TOOL_DEFINITION = {
  name: TOOL_NAME,
  description:
    'StarkProof compares an explicitly selected regression test on two immutable Git commits in disposable worktrees. ' +
    'Returns verified only when the selected test fails on base and passes on candidate. This MCP server is running with --allow-unattended, so approvals are not requested.',
  inputSchema: STARK_PROOF_PARAMETERS,
}

export async function handleMcpRequest(line: string, options: { version?: string } = {}): Promise<string | null> {
  let parsed: JsonRpcRequest
  try {
    parsed = JSON.parse(line) as JsonRpcRequest
  } catch {
    return errorResponse(null, -32700, 'Parse error')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return errorResponse(null, -32600, 'Invalid Request')
  const method = parsed.method
  if (typeof method !== 'string') return errorResponse(parsed.id, -32600, 'Invalid Request')
  const isNotification = parsed.id === undefined || method.startsWith('notifications/')
  if (isNotification) return null

  if (method === 'initialize') {
    return response(parsed.id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'stark-proof', version: options.version ?? '1.0.0' },
      instructions: 'Call stark_proof with two full commit SHAs and selected tests. Only selected tests are verified.',
    })
  }
  if (method === 'ping') return response(parsed.id, {})
  if (method === 'tools/list') {
    return response(parsed.id, { tools: [MCP_TOOL_DEFINITION] })
  }
  if (method === 'tools/call') {
    const params = parsed.params ?? {}
    if (params.name !== TOOL_NAME) return errorResponse(parsed.id, -32602, `Unknown tool: ${String(params.name)}`)
    const args = params.arguments
    try {
      const report = await runProof(args)
      const result = toToolResult(report, null)
      return response(parsed.id, {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
        isError: result.verdict === 'error',
      })
    } catch (error) {
      if (error instanceof InputError) {
        const result = {
          verdict: 'blocked',
          reasons: [{ code: 'invalid-input', message: redactText(reasonMessage('invalid-input', error.message)) }],
          transitions: [],
          reportPath: null,
          durationMs: 0,
          warnings: [],
        }
        return response(parsed.id, {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
          isError: false,
        })
      }
      const message = redactText(error instanceof Error ? error.message : String(error))
      const result = {
        verdict: 'error',
        reasons: [
          { code: 'internal-error' as ReasonCode, message: redactText(reasonMessage('internal-error', message)) },
        ],
        transitions: [],
        reportPath: null,
        durationMs: 0,
        warnings: [],
      }
      return response(parsed.id, {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
        isError: true,
      })
    }
  }
  return errorResponse(parsed.id, -32601, `Method not found: ${method}`)
}

export async function runMcpServer(
  options: { version?: string; input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream } = {},
): Promise<void> {
  const input = options.input ?? process.stdin
  const output = options.output ?? process.stdout
  const rl = createInterface({ input, crlfDelay: Infinity })
  for await (const line of rl) {
    if (line.trim() === '') continue
    const answer = await handleMcpRequest(line, options)
    if (answer !== null) output.write(`${answer}\n`)
  }
}
