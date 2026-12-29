import { classifyComparison, REPORT_SCHEMA_VERSION, validateProofInput } from './contract.mjs'
import { runNodeTests } from './node-runner.mjs'
import { createProofWorktrees } from './worktrees.mjs'

export async function runProof(input, {
  signal,
  createWorktrees = createProofWorktrees,
  runTests = runNodeTests,
  now = () => new Date(),
} = {}) {
  const request = validateProofInput(input)
  const worktrees = await createWorktrees({
    repoPath: request.repoPath,
    baseCommit: request.baseCommit,
    candidateCommit: request.candidateCommit,
    signal,
  })

  let baseRun
  let candidateRun
  let proofError
  let proofFailed = false
  try {
    baseRun = await runTests(worktrees.basePath, request.testFiles, {
      signal,
      timeoutMs: request.timeoutMs,
    })
    candidateRun = await runTests(worktrees.candidatePath, request.testFiles, {
      signal,
      timeoutMs: request.timeoutMs,
    })
  } catch (error) {
    proofError = error
    proofFailed = true
  }

  try {
    await worktrees.cleanup()
  } catch (cleanupError) {
    if (proofFailed) {
      throw new AggregateError(
        [proofError, cleanupError],
        'The proof run failed and temporary worktree cleanup was incomplete.',
      )
    }
    throw cleanupError
  }
  if (proofFailed) throw proofError

  return Object.freeze({
    schemaVersion: REPORT_SCHEMA_VERSION,
    createdAt: now().toISOString(),
    repoRoot: worktrees.repoRoot,
    baseCommit: worktrees.baseCommit,
    candidateCommit: worktrees.candidateCommit,
    testFiles: request.testFiles,
    timeoutMs: request.timeoutMs,
    verdict: classifyComparison(baseRun, candidateRun),
    runs: Object.freeze({
      base: summarizeRun(baseRun),
      candidate: summarizeRun(candidateRun),
    }),
  })
}

function summarizeRun(run) {
  return Object.freeze({
    adapter: run.adapter,
    outcome: run.outcome,
    discovered: run.discovered,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    timedOut: run.timedOut,
    cancelled: run.cancelled,
    outputLimited: run.outputLimited,
  })
}
