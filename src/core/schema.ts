import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export function schemaFilePath(): string {
  return fileURLToPath(new URL('../../schema/stark-proof-v2.json', import.meta.url))
}

export async function readSchemaText(): Promise<string> {
  return readFile(schemaFilePath(), 'utf8')
}

export async function readSchema(): Promise<Record<string, unknown>> {
  return JSON.parse(await readSchemaText()) as Record<string, unknown>
}
