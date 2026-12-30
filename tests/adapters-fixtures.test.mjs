import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ADAPTERS } from './helpers/adapter-fixtures.mjs'

const runners = Object.keys(ADAPTERS)

async function fixtureDirs(runner) {
  const root = join('tests', 'fixtures', runner)
  return (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

test('every runner adapter ships at least 17 fixture directories in the standard layout', async () => {
  for (const runner of runners) {
    const dirs = await fixtureDirs(runner)
    assert.ok(dirs.length >= 17, `${runner} has ${dirs.length} fixtures`)
    for (const dir of dirs) {
      const base = join('tests', 'fixtures', runner, dir)
      const expected = JSON.parse(await readFile(join(base, 'expected.json'), 'utf8'))
      const selection = JSON.parse(await readFile(join(base, 'selection.json'), 'utf8'))
      assert.equal(typeof expected.verdict, 'string')
      assert.ok(Array.isArray(expected.never))
      assert.ok(Array.isArray(selection.tests))
      const generator = await import(pathToFileURL(join(process.cwd(), base, 'generator.mjs')).href)
      assert.equal(typeof generator.run, 'function')
    }
  }
})

test('each runner adapter fixture produces the expected verdict and never yields a false verified', async () => {
  const tasks = []
  for (const runner of runners) {
    for (const dir of await fixtureDirs(runner)) {
      tasks.push({ runner, dir })
    }
  }
  const failures = []
  let cursor = 0
  const worker = async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      const task = tasks[index]
      if (!task) return
      const base = join('tests', 'fixtures', task.runner, task.dir)
      const expected = JSON.parse(await readFile(join(base, 'expected.json'), 'utf8'))
      const generator = await import(pathToFileURL(join(process.cwd(), base, 'generator.mjs')).href)
      const report = await generator.run()
      if (report.verdict !== expected.verdict) {
        failures.push(
          `${task.runner}/${task.dir}: expected ${expected.verdict}, got ${report.verdict} [${report.reasons.map((reason) => reason.code).join(',')}]`,
        )
      }
      if (expected.never?.includes(report.verdict)) {
        failures.push(`${task.runner}/${task.dir}: forbidden verdict ${report.verdict}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, () => worker()))
  assert.deepEqual(failures, [])
})
