import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../plugins/dev-flow/scripts/review.mjs',import.meta.url))
const input = JSON.stringify({host:'codex',difficulty:'medium',context:'private',patch:'private',
  checks:[{id:'A',check:'private'}]})

function fixture(t, script) {
  const cwd = mkdtempSync(join(tmpdir(),'dev-flow-run-'))
  t.after(() => rmSync(cwd,{recursive:true,force:true}))
  const file = name => join(cwd,name)
  const env = {HOME:cwd,PATH:cwd+':'+dirname(process.execPath)+':/usr/bin:/bin'}
  execFileSync('git',['init','-q'],{cwd})
  writeFileSync(file('claude'),'#!/bin/sh\ncat >/dev/null\necho $$ >> calls\n'+script,{mode:0o700})
  writeFileSync(file('codex'),'#!/bin/sh\necho fallback >> calls\nexit 1\n',{mode:0o700})
  const args = [entry,'--report-file','report']
  const run = (options=[],name='report') => spawnSync(process.execPath,[...options,entry,'--report-file',name],
    {cwd,env,input,encoding:'utf8',timeout:5000,killSignal:'SIGKILL'})
  const calls = () => readFileSync(file('calls'),'utf8').trim().split('\n')
  async function start() {
    const adapter = spawn(process.execPath,args,{cwd,env})
    const done = new Promise(resolve => adapter.once('close',resolve))
    adapter.stdin.end(input)
    for (let i=0;i<150 && !(existsSync(file('calls')) && calls()[0]);i++) await wait(20)
    const pid = Number(calls()[0])
    assert.ok(Number.isSafeInteger(pid) && pid > 1)
    t.after(() => {
      adapter.kill('SIGKILL')
      try { process.kill(-pid,'SIGKILL') } catch (e) { if (e.code !== 'ESRCH') throw e }
    })
    return {adapter,done,pid}
  }
  return {run,start,file,calls,marker:file('.review-active.json')}
}

const success = `echo '{"is_error":false,"structured_output":{"coverage":[{"id":"A","status":"covered","evidence":"tested"}],"findings":[],"questions":[]}}'`

test('successful review waits for brief cleanup after pipes close without fallback', t => {
  const {run,file,calls,marker} = fixture(t,success+'\n(sleep 0.3 && echo done > cleanup) </dev/null >/dev/null 2>&1 &\nexit 0')
  const child = run()
  assert.equal(child.status,0,child.stdout + child.stderr)
  assert.equal(calls().length,1)
  assert.equal(readFileSync(file('cleanup'),'utf8'),'done\n')
  assert.equal(JSON.parse(readFileSync(file('report'))).report.coverage[0].id,'A')
  assert.ok(!existsSync(marker))
})

test('review cleanup grace starts at wrapper exit even if descendants hold pipes open', t => {
  const {run,calls} = fixture(t,success+'\nsleep 3 &\nexit 0')
  const child = run()
  assert.equal(child.status,2,child.stdout + child.stderr)
  assert.match(JSON.parse(child.stdout).attempts[0].error,/outlived CLI/)
  assert.throws(()=>process.kill(-Number(calls()[0]),0),{code:'ESRCH'})
})

test('failed review retains HTTP 429 when a descendant holds the pipes', t => {
  const {run,calls} = fixture(t,`echo '{"api_error_status":429}'
    sleep 0.3 &
    exit 1`)
  const child = run()
  assert.equal(child.status,2,child.stderr)
  const result = JSON.parse(child.stdout)
  assert.match(result.attempts[0].error,/HTTP 429/)
  assert.equal(result.report,null)
  assert.deepEqual(calls().slice(1),['fallback'])
})

test('cancellation during review cleanup discards the report without fallback', async t => {
  const {start,marker,file,calls} = fixture(t,success+'\nsleep 3 </dev/null >/dev/null 2>&1 &\nexit 0')
  const {adapter,done,pid} = await start()
  // The wrapper must be gone while its process group still exists.
  for (let i=0; i<50; i++) {
    try { process.kill(pid,0) }
    catch (error) { if (error.code === 'ESRCH') break; throw error }
    await wait(10)
  }
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
  process.kill(-pid,0)
  adapter.kill('SIGTERM')
  assert.equal(await done,2)
  assert.throws(()=>process.kill(-pid,0),{code:'ESRCH'})
  assert.deepEqual(calls(),[String(pid)])
  for (const path of [marker,file('report')]) assert.ok(!existsSync(path))
})

test('adapter SIGKILL leaves private process identities and blocks a resumed run even with a fresh filename',async t => {
  const {start,marker,file,run,calls} = fixture(t,'exec sleep 10')
  const {adapter,done,pid} = await start()
  adapter.kill('SIGKILL')
  await done
  assert.equal(statSync(file('report')).size,0)
  assert.equal(statSync(marker).mode & 0o077,0)
  assert.deepEqual(JSON.parse(readFileSync(marker)),{adapterPid:adapter.pid,groupId:pid,company:'claude'})
  for (const name of ['report','fresh']) {
    const retry = run([],name)
    assert.equal(retry.status,1)
    assert.match(retry.stderr,/review-active/)
  }
  assert.ok(existsSync(marker))
  assert.deepEqual(calls(),[String(pid)])
})

test('confirmed cancellation removes both reservations without switching providers',async t => {
  const {start,marker,file,calls} = fixture(t,'exec sleep 10')
  const {adapter,done,pid} = await start()
  assert.ok(existsSync(marker))
  adapter.kill('SIGTERM')
  assert.equal(await done,2)
  assert.throws(()=>process.kill(-pid,0),{code:'ESRCH'})
  assert.deepEqual(calls(),[String(pid)])
  for (const path of [marker,file('report')]) assert.ok(!existsSync(path))
})

test('unverifiable group exit blocks fallback and cleanup even if the wrapper closed all pipes', t => {
  const {run,marker,file,calls} = fixture(t,'exit 1')
  writeFileSync(file('deny.cjs'),`
    const kill = process.kill
    process.kill = (pid,signal) => {
      if (pid < 0 && signal === 0) throw Object.assign(Error(),{code:'EPERM'})
      return kill(pid,signal)
    }
  `)
  const child = run(['--require','./deny.cjs'])
  assert.equal(child.status,2,child.stderr)
  const result = JSON.parse(child.stdout)
  assert.equal(result.report,null)
  assert.match(result.attempts[0].error,/stop unconfirmed/i)
  assert.equal(calls().length,1)
  for (const path of [marker,file('report')]) assert.ok(existsSync(path))
})

test('a wrapper cannot leave an active group writing after a failed attempt',async t => {
  const {run,file} = fixture(t,'(sleep 0.4 && echo late > leaked) </dev/null >/dev/null 2>&1 &\nexit 1')
  assert.equal(run().status,2)
  await wait(500)
  assert.ok(!existsSync(file('leaked')))
})
