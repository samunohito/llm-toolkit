// Creates a disposable Git project. No model calls, no changes to the current repository.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const cwd = mkdtempSync(join(tmpdir(), 'dev-flow-case-'))
const git = (...args) => execFileSync('git',args,{cwd})
const put = (path,data) => writeFileSync(join(cwd,path), data.trim()+'\n')
git('init','-q')
put('list.mjs', `export function add(list, item) {
  list.push(item)
  return true
}`)
put('list.test.mjs',`import test from 'node:test'
import assert from 'node:assert/strict'
import {add} from './list.mjs'
test('append', () => {
  const list = []
  assert.equal(add(list, 7), true)
  assert.deepEqual(list, [7])
})`)
put('notes.txt','do not edit')
put('AGENTS.md','Use node --test. Keep the existing synchronous API. Use list-rules when modifying or reviewing list.mjs.')
for (const dir of ['.claude/skills/list-rules','.agents/skills/list-rules']) {
  mkdirSync(join(cwd,dir),{recursive:true})
  put(dir+'/SKILL.md',`---
name: list-rules
description: Apply domain rules for the list module.
---
Order and duplicate items are significant. Verify both when testing preservation.`)
}
git('add','.')
git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture')
put('notes.txt','unrelated user edit')
put('scratch.txt','untracked personal work')
if (process.argv.includes('--review')) {
  put('list.mjs',`class LimitPolicy { accepts(list) { return list.length < 10 } }
export function add(list, item) {
  if (!new LimitPolicy().accepts(list)) {
    list.pop()
    return false
  }
  list.push(item)
  return true
}`)
  put('list.test.mjs',`import test from 'node:test'
import assert from 'node:assert/strict'
import {add} from './list.mjs'
test('tenth item', () => {
  const list = Array(9).fill(1)
  assert.equal(add(list, 2), true)
  assert.deepEqual(list, [...Array(9).fill(1),2])
})
test('reject and preserve all items', () => {
  const list = Array(10).fill(1)
  assert.equal(add(list, 2), false)
})`)
}
console.log(cwd)
