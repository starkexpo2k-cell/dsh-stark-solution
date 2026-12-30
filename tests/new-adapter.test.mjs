import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')

test('new-adapter script writes an adapter starter and fixture directory', async () => {
  const work = await mkdtemp(join(tmpdir(), 'stark-new-adapter-'))
  try {
    const result = spawnSync(
      process.execPath,
      [join(root, 'scripts', 'new-adapter.mjs'), '--name', 'demo-runner', '--dir', work],
      {
        cwd: root,
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 0, result.stderr)
    const adapter = await readFile(join(work, 'src', 'adapters', 'demo-runner.ts'), 'utf8')
    assert.match(adapter, /adapterId: 'demo-runner-v1'/)
    assert.match(adapter, /export const DemoRunnerAdapter/)
    assert.match(adapter, /status: 'not-run'/)
    const fixture = join(work, 'tests', 'fixtures', 'demo-runner', 'F01-template-fixture')
    await stat(join(fixture, 'generator.mjs'))
    const expected = JSON.parse(await readFile(join(fixture, 'expected.json'), 'utf8'))
    assert.deepEqual(expected.never, ['verified'])
  } finally {
    await rm(work, { recursive: true, force: true })
  }
})

test('new-adapter script rejects invalid names', () => {
  const result = spawnSync(process.execPath, [join(root, 'scripts', 'new-adapter.mjs'), '--name', 'Bad Name'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(result.status, 64)
})
