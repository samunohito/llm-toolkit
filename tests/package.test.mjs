import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
const json = file => JSON.parse(read(file))
const base = 'plugins/dev-flow'
const codexCatalog = '.agents/plugins/marketplace.json'

test('catalogs resolve one shared plugin and release', () => {
  const claude = json('.claude-plugin/marketplace.json')
  const manifest = json(base + '/.claude-plugin/plugin.json')
  const codex = json(base + '/.codex-plugin/plugin.json')
  assert.equal(claude.name, 'llm-toolkit')
  assert.equal(claude.plugins.find(p => p.name === 'dev-flow').source, './' + base)
  assert.equal(codex.name, 'dev-flow')
  assert.equal(codex.name, manifest.name)
  assert.equal(codex.version, manifest.version)
  assert.equal(codex.skills, './skills/')
  const market = json(codexCatalog)
  assert.equal(market.name, claude.name)
  const entry = market.plugins.find(p => p.name === codex.name)
  assert.equal(entry.policy.installation, 'AVAILABLE')
  assert.equal(entry.source.path, './' + base)
})

test('every packaged entrypoint can be discovered by name and description', () => {
  for (const name of ['run','plan-change','tdd-change','review-change','resolve-review']) {
    const source = read(base + '/skills/' + name + '/SKILL.md')
    const meta = source.split('---')[1]
    assert.equal(/^name: (.+)$/m.exec(meta)?.[1], name)
    assert.match(meta, /^description: .+/m)
  }
})
