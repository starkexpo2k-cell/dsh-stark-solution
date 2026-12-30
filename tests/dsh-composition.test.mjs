import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import * as plugin from '../lib/dsh/plugin.js'

test('real Cordis composition registers the tool on load and unregisters it on fiber dispose', async () => {
  const ctx = new Context()
  const tools = new Map()
  ctx.provide('tools', {
    register(tool) {
      tools.set(tool.name, tool)
      return () => tools.delete(tool.name)
    },
  })
  ctx.provide('approval', {
    request: async () => 'allowed-once',
  })

  const fiber = ctx.plugin(plugin)
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(tools.has('stark_proof'), true)
  const registered = tools.get('stark_proof')
  assert.equal(registered.name, 'stark_proof')

  await fiber.dispose()
  assert.equal(tools.has('stark_proof'), false)
})

test('fresh context registers exactly one tool and disposes cleanly', async () => {
  const ctx = new Context()
  const registered = []
  ctx.provide('tools', {
    register(tool) {
      registered.push(tool)
      return () => {
        const index = registered.indexOf(tool)
        if (index >= 0) registered.splice(index, 1)
      }
    },
  })
  ctx.provide('approval', { request: async () => 'unavailable' })
  const fiber = ctx.plugin(plugin)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'stark_proof')
  await fiber.dispose()
  assert.equal(registered.length, 0)
})

test('registered tool execute runs the approval seam with all four DSH outcomes', async () => {
  for (const outcome of ['allowed-once', 'rejected', 'cancelled', 'unavailable']) {
    const ctx = new Context()
    let tool
    let sawRequest
    ctx.provide('tools', {
      register(value) {
        tool = value
        return () => {}
      },
    })
    ctx.provide('approval', {
      request: async (request) => {
        sawRequest = request
        return outcome
      },
    })
    const fiber = ctx.plugin(plugin)
    await new Promise((resolve) => setTimeout(resolve, 20))

    const base = {
      repoPath: '/repo',
      baseCommit: 'a'.repeat(40),
      candidateCommit: 'b'.repeat(40),
      tests: [{ file: 'test/a.test.mjs' }],
    }
    const result = await tool.execute(base, { agent: { id: 'a' }, callId: 'c', signal: new AbortController().signal })
    assert.equal(sawRequest.toolName, 'stark_proof')
    assert.equal(sawRequest.displayReason.en, 'Allow StarkProof to run the selected tests in two temporary worktrees?')
    if (outcome === 'allowed-once') {
      // No repository at /repo exists: the proof fails closed as blocked, never verified.
      assert.equal(result.verdict, 'blocked')
      assert.equal(result.reasons[0].code, 'worktree-failed')
    } else {
      assert.equal(result.verdict, 'blocked')
    }
    await fiber.dispose()
  }
})

test('plugin module does not import DSH packages at runtime', async () => {
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('../lib/dsh/plugin.js', import.meta.url), 'utf8'),
  )
  assert.equal(/from ['"]@deepseek-ai\//.test(source), false)
  const tmp = await mkdtemp(join(tmpdir(), 'stark-no-dsh-'))
  try {
    assert.ok(tmp.length > 0)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})
