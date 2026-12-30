import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ProfileError } from '../core/errors.js'
import type { CommandProfile, RunnerAdapter, TestSelection, InvocationPlan } from '../core/types.js'
import { nodeTestAdapter } from './node-test.js'
import { junitAdapter } from './junit.js'
import { pytestAdapter } from './pytest.js'
import { vitestAdapter } from './vitest.js'
import { jestAdapter } from './jest.js'
import { goTestAdapter } from './go-test.js'

const ADAPTERS: readonly RunnerAdapter[] = [
  nodeTestAdapter,
  pytestAdapter,
  vitestAdapter,
  jestAdapter,
  goTestAdapter,
  junitAdapter,
]

export function listAdapters(): readonly RunnerAdapter[] {
  return ADAPTERS
}

export function getAdapter(id: string): RunnerAdapter | undefined {
  return ADAPTERS.find((adapter) => adapter.id === id || adapter.builtInProfiles.includes(id))
}

export function adapterIds(): string[] {
  return ADAPTERS.flatMap((adapter) => adapter.builtInProfiles)
}

export async function loadProfile(profileValue: string): Promise<CommandProfile> {
  const directAdapter = getAdapter(profileValue)
  if (directAdapter) {
    return { id: profileValue, adapter: directAdapter.id }
  }
  let raw: string
  try {
    raw = await readFile(resolve(profileValue), 'utf8')
  } catch (error) {
    throw new ProfileError(`Profile "${profileValue}" is not a built-in profile and could not be read as a file.`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ProfileError(`Profile file "${profileValue}" is not valid JSON.`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ProfileError('Profile file must contain a JSON object.')
  }
  const record = parsed as Record<string, unknown>
  const allowed = new Set(['id', 'adapter', 'executable', 'argv', 'cwd', 'envPolicy', 'timeoutMs'])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new ProfileError(`Profile contains an unsupported field: ${key}`)
  }
  const adapterId = typeof record.adapter === 'string' ? record.adapter : undefined
  if (!adapterId || !getAdapter(adapterId)) {
    throw new ProfileError('Profile must name a supported adapter (for example "node-test").')
  }
  const profile: CommandProfile = {
    id: typeof record.id === 'string' && record.id.trim() !== '' ? record.id.trim() : adapterId,
    adapter: adapterId,
  }
  if (record.executable !== undefined) {
    if (typeof record.executable !== 'string' || record.executable.trim() === '' || record.executable.includes('\0')) {
      throw new ProfileError('Profile executable must be a non-empty string.')
    }
    profile.executable = record.executable
  }
  if (record.argv !== undefined) {
    if (!Array.isArray(record.argv) || record.argv.some((part) => typeof part !== 'string' || part.includes('\0'))) {
      throw new ProfileError('Profile argv must be an array of strings without NUL bytes.')
    }
    profile.argv = [...record.argv] as string[]
  }
  if (record.cwd !== undefined) {
    if (typeof record.cwd !== 'string' || record.cwd.includes('\0'))
      throw new ProfileError('Profile cwd must be a string.')
    profile.cwd = record.cwd
  }
  if (record.envPolicy !== undefined) {
    if (!record.envPolicy || typeof record.envPolicy !== 'object' || Array.isArray(record.envPolicy)) {
      throw new ProfileError('Profile envPolicy must be an object.')
    }
    const envPolicy = record.envPolicy as Record<string, unknown>
    const result: { allowed?: string[]; set?: Record<string, string> } = {}
    if (envPolicy.allowed !== undefined) {
      if (
        !Array.isArray(envPolicy.allowed) ||
        envPolicy.allowed.some((key) => typeof key !== 'string' || key.includes('='))
      ) {
        throw new ProfileError('Profile envPolicy.allowed must be an array of environment variable names.')
      }
      result.allowed = [...envPolicy.allowed] as string[]
    }
    if (envPolicy.set !== undefined) {
      if (!envPolicy.set || typeof envPolicy.set !== 'object' || Array.isArray(envPolicy.set)) {
        throw new ProfileError('Profile envPolicy.set must be an object of string values.')
      }
      const set: Record<string, string> = {}
      for (const [key, value] of Object.entries(envPolicy.set as Record<string, unknown>)) {
        if (typeof value !== 'string' || value.includes('\0')) {
          throw new ProfileError(`Profile envPolicy.set.${key} must be a string.`)
        }
        set[key] = value
      }
      result.set = set
    }
    profile.envPolicy = result
  }
  if (record.timeoutMs !== undefined) {
    if (typeof record.timeoutMs !== 'number' || !Number.isInteger(record.timeoutMs) || record.timeoutMs < 1) {
      throw new ProfileError('Profile timeoutMs must be a positive integer.')
    }
    profile.timeoutMs = record.timeoutMs
  }
  return profile
}

export interface ProofPlan {
  adapter: RunnerAdapter
  profile: CommandProfile
  plans: InvocationPlan[]
}

export function buildAdapterPlans(
  adapter: RunnerAdapter,
  profile: CommandProfile,
  selection: readonly TestSelection[],
): InvocationPlan[] {
  return adapter.buildPlan(selection, profile, {})
}

export function getAdapterOrThrow(profile: CommandProfile): RunnerAdapter {
  const adapter = getAdapter(profile.adapter)
  if (!adapter) throw new ProfileError(`Unsupported adapter: ${profile.adapter}`)
  return adapter
}
