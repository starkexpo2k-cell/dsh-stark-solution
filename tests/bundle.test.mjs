import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import * as rootPlugin from '../src/index.mjs'
import { name as pluginName } from '../src/plugin.mjs'

const root = new URL('../', import.meta.url)

test('declares a public, market-discoverable DSH bundle with a resolvable patch', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  const bundle = manifest.dsh?.bundle

  assert.equal(manifest.private, undefined)
  assert.equal(typeof manifest.author, 'string')
  assert.ok(manifest.description)
  assert.match(manifest.homepage, /^https:\/\//)
  assert.match(manifest.repository.url, /^https:\/\//)
  assert.ok(manifest.engines?.dsh)
  assert.equal(bundle?.listedByDefault, true)
  assert.equal(typeof bundle?.patch, 'string')
  await access(new URL(bundle.patch, root))

  const patch = await readFile(new URL(bundle.patch, root), 'utf8')
  assert.match(patch, new RegExp(`name:\\s*${manifest.name}\\s*$`, 'm'))
  assert.match(patch, new RegExp(`id:\\s*${pluginName}\\s*$`, 'm'))
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [])
  assert.equal(rootPlugin.name, pluginName)
  assert.deepEqual(rootPlugin.inject, ['tools', 'approval'])
  assert.equal(typeof rootPlugin.apply, 'function')
  assert.equal(Object.hasOwn(rootPlugin, 'default'), false)
})
