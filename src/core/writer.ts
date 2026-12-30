import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { renderReportJson, renderReportMarkdown, type ProofReport } from './report.js'

export function timestampSlug(createdAt: string): string {
  return createdAt.replace(/[:.]/g, '-')
}

export function defaultReportFileName(report: ProofReport): string {
  return `${timestampSlug(report.createdAt)}-${report.verdict}.json`
}

export async function writeReportFile(report: ProofReport, targetPath: string): Promise<string> {
  const absolute = resolve(targetPath)
  await mkdir(dirname(absolute), { recursive: true })
  const content = absolute.endsWith('.md') ? renderReportMarkdown(report) : renderReportJson(report)
  await writeFile(absolute, content, 'utf8')
  return absolute
}

export async function writeDefaultToolReport(report: ProofReport): Promise<string> {
  const directory = join(homedir(), '.stark-solution', 'reports')
  return writeReportFile(report, join(directory, defaultReportFileName(report)))
}

export async function writeReportToDirectory(
  report: ProofReport,
  directory: string,
  format: 'json' | 'markdown' = 'json',
): Promise<string> {
  const fileName =
    format === 'markdown' ? defaultReportFileName(report).replace(/\.json$/, '.md') : defaultReportFileName(report)
  return writeReportFile(report, join(directory, fileName))
}
