import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { InputError } from '../core/contract.js'
import type { DependencyPolicy } from '../core/types.js'

export interface CliConfig {
  profile?: string
  dependencyPolicy?: DependencyPolicy
  timeoutMs?: number
  repeats?: number
  strictAssertions?: boolean
  keepLogs?: boolean
  format?: 'json' | 'markdown' | 'ctrf' | 'junit' | 'sarif'
  outDir?: string
}

const CONFIG_KEYS = new Set([
  'profile',
  'dependencyPolicy',
  'timeoutMs',
  'repeats',
  'strictAssertions',
  'keepLogs',
  'format',
  'outDir',
])

export function userConfigPath(): string {
  return join(homedir(), '.config', 'stark-proof', 'config.json')
}

export function repoConfigPath(repoPath: string): string {
  return join(resolve(repoPath), '.stark-solution', 'config.json')
}

async function readConfigFile(path: string, required: boolean): Promise<CliConfig> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (!required && (error as NodeJS.ErrnoException)?.code === 'ENOENT') return {}
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return {}
    throw new InputError(`Could not read config file ${path}: ${(error as Error).message}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new InputError(`Config file ${path} is not valid JSON.`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InputError(`Config file ${path} must contain a JSON object.`)
  }
  const record = parsed as Record<string, unknown>
  const result: CliConfig = {}
  for (const [key, value] of Object.entries(record)) {
    if (!CONFIG_KEYS.has(key)) throw new InputError(`Config file ${path} contains an unsupported field: ${key}`)
    switch (key) {
      case 'profile':
        if (typeof value !== 'string' || value.trim() === '')
          throw new InputError(`Config ${key} must be a non-empty string.`)
        result.profile = value
        break
      case 'dependencyPolicy':
        if (value !== 'none' && value !== 'link-primary' && value !== 'approved-setup') {
          throw new InputError('Config dependencyPolicy must be none, link-primary, or approved-setup.')
        }
        result.dependencyPolicy = value
        break
      case 'timeoutMs':
        if (typeof value !== 'number' || !Number.isInteger(value))
          throw new InputError('Config timeoutMs must be an integer.')
        result.timeoutMs = value
        break
      case 'repeats':
        if (typeof value !== 'number' || !Number.isInteger(value))
          throw new InputError('Config repeats must be an integer.')
        result.repeats = value
        break
      case 'strictAssertions':
        if (typeof value !== 'boolean') throw new InputError('Config strictAssertions must be a boolean.')
        result.strictAssertions = value
        break
      case 'keepLogs':
        if (typeof value !== 'boolean') throw new InputError('Config keepLogs must be a boolean.')
        result.keepLogs = value
        break
      case 'format':
        if (value !== 'json' && value !== 'markdown' && value !== 'ctrf' && value !== 'junit' && value !== 'sarif') {
          throw new InputError('Config format must be json, markdown, ctrf, junit, or sarif.')
        }
        result.format = value
        break
      case 'outDir':
        if (typeof value !== 'string' || value.length === 0)
          throw new InputError('Config outDir must be a non-empty string.')
        result.outDir = value
        break
      default:
        break
    }
  }
  return result
}

export async function loadConfig(repoPath: string | undefined): Promise<CliConfig> {
  const user = await readConfigFile(userConfigPath(), false)
  const repo = repoPath ? await readConfigFile(repoConfigPath(repoPath), false) : {}
  return { ...user, ...repo }
}
