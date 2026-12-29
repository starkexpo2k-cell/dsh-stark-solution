export function renderReportJson(report) {
  return `${JSON.stringify(report, null, 2)}\n`
}

export function renderReportMarkdown(report) {
  const rows = [
    ['Verdict', report.verdict],
    ['Base commit', report.baseCommit],
    ['Candidate commit', report.candidateCommit],
    ['Created at', report.createdAt],
    ['Test files', report.testFiles.join(', ')],
    ['Base outcome', report.runs.base.outcome],
    ['Candidate outcome', report.runs.candidate.outcome],
  ]
  const table = rows
    .map(([label, value]) => `| ${escapeCell(label)} | ${escapeCell(value)} |`)
    .join('\n')
  return `# StarkProof result\n\n${table}\n`
}

function escapeCell(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replace(/[\r\n]/g, ' ')
}
