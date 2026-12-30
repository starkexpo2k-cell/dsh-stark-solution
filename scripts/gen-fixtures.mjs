#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixtures } from '../tests/fixtures/corpus.mjs'
import { ADAPTERS, ADAPTER_SCENARIOS } from '../tests/helpers/adapter-fixtures.mjs'

const slug = (value) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const nodeSelections = {
  F08: [{ file: 'test/regression.test.mjs', id: 'new regression' }],
  F10: [{ file: 'test/regression.test.mjs' }],
  F11: [{ file: 'test/regression.test.mjs', id: 'new regression' }],
  F13: [{ file: 'test/regression.test.mjs', id: 'legacy' }],
  F14: [{ file: 'test/regression.test.mjs', id: 'does not exist' }],
}

for (const fixture of fixtures) {
  const name = `${fixture.id}-${slug(fixture.title)}`
  const directory = join('tests', 'fixtures', 'node-test', name)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'selection.json'),
    `${JSON.stringify({ tests: nodeSelections[fixture.id] ?? [{ file: 'test/regression.test.mjs' }] }, null, 2)}\n`,
  )
  await writeFile(
    join(directory, 'expected.json'),
    `${JSON.stringify(
      {
        verdict: fixture.expected,
        codes: [],
        never: fixture.expected === 'verified' ? [] : ['verified'],
      },
      null,
      2,
    )}\n`,
  )
  await writeFile(
    join(directory, 'generator.mjs'),
    `import { fixtures } from '../../corpus.mjs'\n\nconst fixture = fixtures.find((entry) => entry.id === ${JSON.stringify(fixture.id)})\n\nexport async function run() {\n  return fixture.run()\n}\n`,
  )
}

for (const [runner, adapter] of Object.entries(ADAPTERS)) {
  for (const scenario of ADAPTER_SCENARIOS) {
    const name = `${scenario.id}-${slug(scenario.title)}`
    const directory = join('tests', 'fixtures', runner, name)
    await mkdir(directory, { recursive: true })
    const selection = scenario.useId
      ? [{ file: 'test/a.test.mjs', id: scenario.missingId ? 'does-not-exist' : adapter.selectionId }]
      : [{ file: 'test/a.test.mjs' }]
    await writeFile(join(directory, 'selection.json'), `${JSON.stringify({ tests: selection }, null, 2)}\n`)
    await writeFile(
      join(directory, 'expected.json'),
      `${JSON.stringify(
        {
          verdict: scenario.expected,
          codes: [],
          never: scenario.expected === 'verified' ? [] : ['verified'],
        },
        null,
        2,
      )}\n`,
    )
    await writeFile(
      join(directory, 'generator.mjs'),
      `import { runAdapterFixture } from '../../../helpers/adapter-fixtures.mjs'\n\nexport async function run() {\n  return runAdapterFixture(${JSON.stringify(runner)}, ${JSON.stringify(scenario.id)})\n}\n`,
    )
  }
}

process.stdout.write(
  `Generated ${fixtures.length} node-test fixtures and ${Object.keys(ADAPTERS).length * ADAPTER_SCENARIOS.length} adapter fixtures.\n`,
)
