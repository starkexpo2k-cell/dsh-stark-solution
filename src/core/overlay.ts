import { createHash } from 'node:crypto'
import { lstat, mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { InputError } from './contract.js'
import type { OverlayFile, TestSelection, WarningCode } from './types.js'
import { readBlobAtCommit } from '../git/revisions.js'

export class OverlayError extends Error {
  readonly code = 'OVERLAY_INAPPLICABLE'
  constructor(message: string) {
    super(message)
    this.name = 'OverlayError'
  }
}

export function sha256Content(content: Buffer): string {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

async function assertSafeTarget(root: string, filePath: string): Promise<string> {
  const absolute = resolve(root, ...filePath.split('/'))
  const pathFromRoot = relative(root, absolute)
  if (pathFromRoot === '' || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot)) {
    throw new InputError(`Test path escapes its worktree: ${filePath}`)
  }
  let current = root
  for (const part of filePath.split('/')) {
    current = resolve(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT' || (error as NodeJS.ErrnoException)?.code === 'ENOTDIR') {
        break
      }
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new InputError(`Symbolic links are not allowed in test paths: ${filePath}`)
    }
    if (current !== absolute && !info.isDirectory()) {
      throw new OverlayError(`Test path parent is not a directory: ${filePath}`)
    }
    if (current === absolute && !info.isFile()) {
      throw new OverlayError(`Test path is not a regular file: ${filePath}`)
    }
  }
  return absolute
}

export interface OverlayResult {
  files: OverlayFile[]
  warnings: WarningCode[]
}

export async function applyTestOverlay({
  repoRoot,
  baseCommit,
  candidateCommit,
  basePath,
  candidatePath,
  selection,
  changedFiles,
  signal,
}: {
  repoRoot: string
  baseCommit: string
  candidateCommit: string
  basePath: string
  candidatePath: string
  selection: readonly TestSelection[]
  changedFiles: readonly string[]
  signal?: AbortSignal
}): Promise<OverlayResult> {
  const files: OverlayFile[] = []
  const warnings: WarningCode[] = []
  const selectedFiles = [...new Set(selection.map((entry) => entry.file))].sort()
  const changed = new Set(changedFiles)

  for (const filePath of selectedFiles) {
    const candidateContent = await readBlobAtCommit(repoRoot, candidateCommit, filePath, { signal })
    if (candidateContent === null) {
      throw new OverlayError(`Selected test file does not exist in the candidate commit: ${filePath}`)
    }
    const baseContent = await readBlobAtCommit(repoRoot, baseCommit, filePath, { signal })
    const candidateHash = sha256Content(candidateContent)
    const baseHash = baseContent === null ? null : sha256Content(baseContent)

    const baseTarget = await assertSafeTarget(basePath, filePath)
    const candidateTarget = await assertSafeTarget(candidatePath, filePath)
    await mkdir(dirname(candidateTarget), { recursive: true })
    await writeFile(candidateTarget, candidateContent)

    const overlayApplied = baseHash !== candidateHash
    if (overlayApplied) {
      await mkdir(dirname(baseTarget), { recursive: true })
      await writeFile(baseTarget, candidateContent)
      if (baseContent !== null) {
        if (!warnings.includes('candidate-modifies-existing-test')) warnings.push('candidate-modifies-existing-test')
      }
    }
    if (changed.has(filePath) && !warnings.includes('self-authored-test')) {
      warnings.push('self-authored-test')
    }
    files.push({
      path: filePath,
      baseHash,
      candidateHash,
      overlayApplied,
    })
  }
  return { files, warnings }
}
