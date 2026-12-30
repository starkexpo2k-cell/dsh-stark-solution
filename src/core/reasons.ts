import type { Verdict } from './types.js'

export interface ReasonInfo {
  readonly verdict: Verdict
  readonly summary: string
  readonly hint: string
}

export const REASONS = Object.freeze({
  'internal-error': {
    verdict: 'error',
    summary: 'StarkProof failed unexpectedly.',
    hint: 'Re-run with diagnostics and report the error with the stack trace.',
  },
  'cleanup-failed': {
    verdict: 'error',
    summary: 'Temporary StarkProof worktrees could not be removed.',
    hint: 'Check permissions and stale Git worktree registrations, then remove them with git worktree prune.',
  },
  'invalid-input': {
    verdict: 'blocked',
    summary: 'The proof request failed validation.',
    hint: 'Pass a repository path, full distinct commit SHAs, and 1-20 safe relative test paths with optional test IDs.',
  },
  'invalid-revision': {
    verdict: 'blocked',
    summary: 'A commit could not be resolved to the requested immutable full hash.',
    hint: 'Fetch the commits and pass complete 40- or 64-character SHAs that exist in the repository and differ.',
  },
  'approval-rejected': {
    verdict: 'blocked',
    summary: 'The user rejected the one-shot approval request.',
    hint: 'Ask the user whether they want to approve the proof; StarkProof never grants approval itself.',
  },
  'approval-cancelled': {
    verdict: 'blocked',
    summary: 'The approval request was cancelled before a decision.',
    hint: 'Re-run the tool when the user is ready to decide.',
  },
  'approval-unavailable': {
    verdict: 'blocked',
    summary: 'No approval answerer is available (idle turn, headless policy, or missing active agent).',
    hint: 'Run inside an active DSH agent turn with an approval answerer, or use the stark-proof CLI in CI.',
  },
  'runner-missing': {
    verdict: 'blocked',
    summary: 'The configured runner executable could not be started.',
    hint: 'Install the runner or choose a command profile whose executable exists on PATH.',
  },
  'dependency-missing': {
    verdict: 'blocked',
    summary: 'Test dependencies are missing in the disposable worktrees.',
    hint: 'Use dependencyPolicy "link-primary" with matching lockfiles, or "approved-setup" with explicit setup commands.',
  },
  'worktree-failed': {
    verdict: 'blocked',
    summary: 'Git could not create the disposable detached worktrees.',
    hint: 'Check the Git repository is healthy and the temporary directory is writable.',
  },
  'git-write-denied': {
    verdict: 'blocked',
    summary: 'Git was denied write access to worktree metadata (for example a sandbox policy).',
    hint: 'Allow Git administrative-directory writes for the repository or run the proof outside the restricted sandbox.',
  },
  'overlay-inapplicable': {
    verdict: 'blocked',
    summary: 'The candidate version of a selected test file could not be overlaid onto the base worktree.',
    hint: 'Ensure every selected test is a regular file present in the candidate commit and not a symbolic link.',
  },
  cancelled: {
    verdict: 'blocked',
    summary: 'The proof run was cancelled.',
    hint: 'Re-run the proof or increase the timeout for slower tests.',
  },
  'no-tests-discovered': {
    verdict: 'blocked',
    summary: 'No selected test was discovered on either revision.',
    hint: 'Check the test paths and test IDs; use exact test names as the runner reports them.',
  },
  'base-collection-error': {
    verdict: 'inconclusive',
    summary: 'A selected test file could not be loaded on the base revision.',
    hint: 'Check imports, syntax, and dependency policy on the base revision; only the selected test files are overlaid.',
  },
  'candidate-collection-error': {
    verdict: 'inconclusive',
    summary: 'A selected test file could not be loaded on the candidate revision.',
    hint: 'Fix the test file imports or syntax in the candidate commit.',
  },
  'base-setup-error': {
    verdict: 'inconclusive',
    summary: 'A setup, beforeEach, afterEach, or other hook failed on the base revision.',
    hint: 'Hook failures are not proof that the test body caught the bug; fix or isolate the hook failure.',
  },
  'candidate-setup-error': {
    verdict: 'inconclusive',
    summary: 'A setup, beforeEach, afterEach, or other hook failed on the candidate revision.',
    hint: 'Fix the failing hook on the candidate revision before proving the regression.',
  },
  timeout: {
    verdict: 'inconclusive',
    summary: 'A test run exceeded its time limit.',
    hint: 'Increase timeoutMs or select a narrower test ID so slow unrelated tests do not run.',
  },
  'output-limit': {
    verdict: 'inconclusive',
    summary: 'Runner output exceeded the capture ceiling.',
    hint: 'Reduce verbose logging in the selected tests or runner profile.',
  },
  'runner-crash': {
    verdict: 'inconclusive',
    summary: 'The runner exited without a parsable result summary.',
    hint: 'Run the runner command manually in the worktree and check the adapter matches the runner version.',
  },
  'exit-code-mismatch': {
    verdict: 'inconclusive',
    summary: 'The runner summary disagrees with the process exit code.',
    hint: 'Check for custom reporters, wrappers, or test code that overrides process exit codes.',
  },
  'in-run-retry': {
    verdict: 'inconclusive',
    summary: 'The runner retried a test inside a single run.',
    hint: 'Disable runner retries; StarkProof owns repeated runs through repeats.',
  },
  unclassified: {
    verdict: 'inconclusive',
    summary: 'The adapter could not classify the runner output.',
    hint: 'Check the adapter version matches the installed runner; malformed output is never treated as success.',
  },
  'test-infrastructure-differs': {
    verdict: 'inconclusive',
    summary: 'Test infrastructure files differ between the two revisions and were not overlaid.',
    hint: 'Keep test configuration identical between revisions or revert the configuration change.',
  },
  'environment-mismatch': {
    verdict: 'inconclusive',
    summary: 'The runtime or dependency environment is not comparable between revisions.',
    hint: 'Align lockfiles and runtime versions, or choose a dependency policy that keeps both worktrees identical.',
  },
  flaky: {
    verdict: 'inconclusive',
    summary: 'Repeated runs of the selected tests gave different outcomes.',
    hint: 'Investigate flakiness, ordering, time, randomness, or shared state in the test before trusting the proof.',
  },
  'test-missing-on-base': {
    verdict: 'inconclusive',
    summary: 'A selected test ID did not run on the base revision.',
    hint: 'Check the test ID exists on base, or let the overlay copy the candidate test file into base.',
  },
  'ambiguous-test-id': {
    verdict: 'inconclusive',
    summary: 'A selected test ID matched more than one test.',
    hint: 'Use the full "suite > name" identifier so the selected test is unique.',
  },
  'control-diverged': {
    verdict: 'inconclusive',
    summary: 'Repeated control runs of the base revision gave different outcomes.',
    hint: 'Stabilise the test before proving the regression.',
  },
  'order-dependent': {
    verdict: 'inconclusive',
    summary: 'The selected test outcome changed when run alone versus with its file.',
    hint: 'Tests that depend on other tests cannot provide a trustworthy proof until isolated.',
  },
  'non-assertion-failure': {
    verdict: 'inconclusive',
    summary: 'The base test failed with a non-assertion exception while --strict-assertions is enabled.',
    hint: 'Use an explicit assertion for the regression, or disable strict assertions to allow test-body exceptions.',
  },
  'no-production-change': {
    verdict: 'not_verified',
    summary: 'No production file changed between base and candidate.',
    hint: 'Include the production fix; test-only changes cannot prove a product regression is fixed.',
  },
  'no-fail-to-pass': {
    verdict: 'not_verified',
    summary: 'No selected test failed on base and passed on candidate.',
    hint: 'Make the selected test reproduce the bug on the base commit.',
  },
  'candidate-still-fails': {
    verdict: 'not_verified',
    summary: 'A selected test still fails on the candidate commit.',
    hint: 'Fix the remaining failure in the candidate commit.',
  },
  'candidate-regression': {
    verdict: 'not_verified',
    summary: 'A selected test passed on base and fails on candidate.',
    hint: 'Fix the regression introduced by the candidate commit.',
  },
  'test-missing-in-candidate': {
    verdict: 'not_verified',
    summary: 'A selected test ID did not run on the candidate commit.',
    hint: 'Keep the selected test present and enabled on the candidate revision.',
  },
  'candidate-skipped': {
    verdict: 'not_verified',
    summary: 'A selected test was skipped on the candidate commit.',
    hint: 'Remove the skip or select a test that actually runs on candidate.',
  },
  'fail-to-pass': {
    verdict: 'verified',
    summary: 'At least one selected test failed on base and passed on candidate.',
    hint: 'No action needed; this is proof against the selected tests only, not proof of whole-patch correctness.',
  },
} satisfies Record<string, ReasonInfo>)

export type ReasonCode = keyof typeof REASONS

export const REASON_CODES = Object.freeze(Object.keys(REASONS) as ReasonCode[])

export function reasonMessage(code: ReasonCode, detail?: string): string {
  const info = REASONS[code]
  return detail ? `${info.summary} ${detail}` : info.summary
}
