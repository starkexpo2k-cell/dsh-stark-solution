import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile, stat } from 'node:fs/promises'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'

const indexUrl = 'https://starkexpo2k-cell.github.io/dsh-stark-solution/market/index.json'

test('market/index.json validates with parseMarketIndex and matches package metadata', async () => {
  const raw = JSON.parse(await readFile(new URL('../market/index.json', import.meta.url), 'utf8'))
  const parsed = parseMarketIndex(raw, indexUrl)
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(parsed.format, 1)
  assert.equal(parsed.plugins.length, 1)
  const plugin = parsed.plugins[0]
  assert.equal(plugin.name, pkg.name)
  assert.equal(plugin.versions[0].version, pkg.version)
  assert.equal(plugin.versions[0].engines.dsh, pkg.engines.dsh)
  assert.equal(plugin.versions[0].source.type, 'npm')
  assert.equal(plugin.icon, 'https://starkexpo2k-cell.github.io/dsh-stark-solution/market/icons/dsh-stark-solution.svg')
  assert.equal(plugin.description.en, pkg.description)
  assert.equal(plugin.repository.url, pkg.repository.url.replace(/\.git$/, ''))

  const icon = await stat(new URL('../market/icons/dsh-stark-solution.svg', import.meta.url))
  assert.ok(icon.size > 0 && icon.size <= 256 * 1024)
  await access(new URL('../icon.svg', import.meta.url))
})

test('locale files expose market display metadata', async () => {
  for (const language of ['en', 'zh-Hans']) {
    const locale = JSON.parse(await readFile(new URL(`../locale/${language}.json`, import.meta.url), 'utf8'))
    assert.equal(typeof locale.meta.title, 'string')
    assert.ok(locale.meta.title.length > 0)
    assert.equal(typeof locale.meta.description, 'string')
    assert.ok(locale.meta.description.length > 0)
  }
})
