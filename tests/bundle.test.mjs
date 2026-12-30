import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import * as rootModule from '../lib/index.js'

const root = new URL('../', import.meta.url)

test('package declares DSH bundle metadata, root plugin export, and zero runtime dependencies', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  assert.equal(manifest.private, undefined)
  assert.equal(manifest.license, 'Apache-2.0')
  assert.equal(typeof manifest.author, 'string')
  assert.ok(manifest.description)
  assert.match(manifest.homepage, /^https:\/\//)
  assert.match(manifest.repository.url, /^https:\/\//)
  assert.equal(manifest.engines.node, '^24.22.3 || >=26.13.1')
  assert.equal(manifest.engines.dsh, '>=0.4.0-rc.2 <0.5.0-0')
  assert.deepEqual(manifest.dsh.verified, ['0.4.0-rc.2', '0.4.1-alpha.1'])
  assert.equal(manifest.dsh.bundle.listedByDefault, true)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.exports['.'], './lib/index.js')
  assert.equal(manifest.exports['./plugin'], './lib/dsh/plugin.js')
  assert.equal(manifest.exports['./core'], './lib/core/index.js')
  assert.equal(manifest.exports['./schema.json'], './schema/stark-proof-v2.json')
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [])
  assert.ok(manifest.files.includes('lib/'))
  assert.ok(manifest.files.includes('schema/'))
  assert.equal(typeof manifest.scripts.prepare, 'string')
  await access(new URL('schema/stark-proof-v2.json', root))
  await access(new URL('lib/dsh/plugin.js', root))
  await access(new URL('lib/index.js', root))

  const patch = await readFile(new URL('cordis.patch.yml', root), 'utf8')
  assert.match(patch, new RegExp(`name:\\s*${manifest.name}\\s*$`, 'm'))
  assert.match(patch, /id:\s*stark-solution\s*$/m)

  assert.equal(rootModule.name, 'stark-solution')
  assert.deepEqual([...rootModule.inject], ['tools', 'approval'])
  assert.equal(typeof rootModule.apply, 'function')
  assert.equal(Object.hasOwn(rootModule, 'default'), false)
})
