#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const args = process.argv.slice(2)
const nameIndex = args.indexOf('--name')
const name = nameIndex >= 0 ? args[nameIndex + 1] : undefined
const dirIndex = args.indexOf('--dir')
const targetRoot = dirIndex >= 0 ? args[dirIndex + 1] : process.cwd()
if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) {
  process.stderr.write('Usage: npm run new-adapter -- --name <kebab-case-name> [--dir <root>]\n')
  process.exit(64)
}
const camel = name
  .split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join('')
const adapterId = `${name}-v1`
const templateDir = join(process.cwd(), 'templates', 'adapter')
const adapterTemplate = await readFile(join(templateDir, 'adapter.ts.tmpl'), 'utf8')
const generatorTemplate = await readFile(join(templateDir, 'generator.mjs.tmpl'), 'utf8')
const replace = (text) =>
  text.replaceAll('{{NAME}}', name).replaceAll('{{CAMEL}}', camel).replaceAll('{{ADAPTER_ID}}', adapterId)

await mkdir(join(targetRoot, 'src', 'adapters'), { recursive: true })
const adapterPath = join(targetRoot, 'src', 'adapters', `${name}.ts`)
await writeFile(adapterPath, replace(adapterTemplate))
const fixtureDirectory = join(targetRoot, 'tests', 'fixtures', name, 'F01-template-fixture')
await mkdir(fixtureDirectory, { recursive: true })
await writeFile(join(fixtureDirectory, 'generator.mjs'), replace(generatorTemplate))
await writeFile(
  join(fixtureDirectory, 'selection.json'),
  `${JSON.stringify({ tests: [{ file: 'test/example.test.mjs' }] }, null, 2)}\n`,
)
await writeFile(
  join(fixtureDirectory, 'expected.json'),
  `${JSON.stringify({ verdict: 'not_verified', codes: [], never: ['verified'] }, null, 2)}\n`,
)
process.stdout.write(
  `Created ${adapterPath} and ${fixtureDirectory}. Implement parse/buildPlan, register the adapter in src/adapters/index.ts, and add at least 17 fixtures under tests/fixtures/${name}/.\n`,
)
