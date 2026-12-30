import { createHash } from "node:crypto"
import test from 'node:test'
import assert from 'node:assert/strict'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync, statSync } from 'node:fs'
import { execFileSync, spawnSync, spawn } from 'node:child_process'
import { review } from '../plugins/dev-flow/scripts/review.mjs'

const entry = fileURLToPath(new URL('../plugins/dev-flow/scripts/review.mjs',import.meta.url))
const request = {host:'codex',difficulty:'medium',context:'Preserve the list. node --test passed.',
  checks:[{id:'R1',check:'reject overflow'},{id:'R2',check:'keep items'}],
  patch:'-allow\n+reject; $(touch unexpected)'}
const coverage = [{id:'R1',status:'covered',evidence:'list.test.mjs:2 asserts false, passed'},
  {id:'R2',status:'missing',evidence:'No content assertion'}]
const report = {coverage,findings:[],questions:[]}
const stub = `#!/usr/bin/env node
const fs = require('node:fs')
const provider = require('node:path').basename(process.argv[1])
const args = process.argv.slice(2)
const stdin = fs.readFileSync(0,'utf8')
const schema = provider === 'codex' ? fs.readFileSync(args[args.indexOf('--output-schema')+1],'utf8') : args[args.indexOf('--json-schema')+1]
fs.appendFileSync('calls',JSON.stringify({provider,args,stdin,schema:JSON.parse(schema)})+'\\n')
const reply = JSON.parse(process.env.REPLIES)[provider]
if (reply === 'exit') process.exit(1)
if (reply === 'broken') console.log('not json')
else if (reply === 'error') console.log(JSON.stringify({is_error:true,structured_output:{}}))
else console.log(JSON.stringify(provider === 'claude' ? {is_error:false,total_cost_usd:0.125,structured_output:reply} : reply))`

function setup(t, replies = {claude:report,codex:report}) {
  const cwd = mkdtempSync(join(tmpdir(),'dev-flow-test-'))
  t.after(() => rmSync(cwd,{force:true,recursive:true}))
  execFileSync('git',['init','-q'],{cwd})
  for (const cli of Object.keys(replies))
    writeFileSync(join(cwd,cli),stub,{mode:0o700})
  const env = { HOME:cwd, PATH:cwd+':'+dirname(process.execPath)+':/usr/bin:/bin',REPLIES:JSON.stringify(replies) }
  function run(input) {
    const child = spawnSync(process.execPath,[entry],{cwd,env,input:JSON.stringify(input),encoding:'utf8'})
    const result = JSON.parse(child.stdout)
    const calls = readFileSync(join(cwd,'calls'),'utf8').trim().split('\n').map(line => JSON.parse(line))
    return {result,calls,status:child.status}
  }
  return {run,cwd,env}
}

for (const script of ['models','review']) test(script + ' executes through a symlinked installation',t => {
  const {cwd,env} = setup(t)
  const link = join(cwd,'installed scripts')
  symlinkSync(dirname(entry),link,'dir')
  const child = spawnSync(process.execPath,[join(link,script+'.mjs')],{cwd,env,input:'{}',encoding:'utf8'})
  if (script === 'review') {
    assert.equal(child.status,1)
    assert.match(child.stderr,/Invalid review request/)
  } else {
    assert.equal(child.status,0,child.stderr)
    assert.equal(JSON.parse(child.stdout).codex.plan.effort,'high')
  }
})

test('missing Codex CLI falls back once to an independent Claude',t => {
  const {cwd,env,run} = setup(t,{claude:report})
  // Only the test double and the two required executables can be resolved.
  symlinkSync(process.execPath,join(cwd,'node'))
  symlinkSync(execFileSync('sh',['-c','command -v git'],{encoding:'utf8'}).trim(),join(cwd,'git'))
  env.PATH = cwd
  const {result,calls,status} = run({...request,host:'claude'})
  assert.equal(status,0)
  assert.equal(result.attempts[0].error,'ENOENT')
  assert.deepEqual(result.attempts.map(a=>a.company),['codex','claude'])
  assert.deepEqual(calls.map(c=>c.provider),['claude'])
  assert.deepEqual(result.report,report)
})

test('Codex sends only review data via stdin to restricted Claude and retains missing coverage',t => {
  const {result,calls,status} = setup(t).run(request)
  assert.equal(status,0)
  assert.deepEqual(result.gaps,['R2'])
  assert.deepEqual(result.report,report)
  assert.equal(calls.length,1)
  const [{args,stdin,provider,schema}] = calls
  assert.equal(provider,'claude')
  assert.equal(args[args.indexOf('--tools')+1],'Read,Glob,Grep')
  for (const flag of ['--safe-mode','--strict-mcp-config','--no-session-persistence','dontAsk','claude-opus-5-6','medium'])
    assert.ok(args.includes(flag),flag)
  assert.ok(stdin.includes('reject overflow') && stdin.includes('$(touch unexpected)'))
  assert.ok(!args.join(' ').includes('$(touch unexpected)'))
  assert.ok(schema.required.includes('coverage'))
})

test('Claude uses read-only ephemeral Codex with explicit override',t => {
  const {calls,status} = setup(t).run({...request,host:'claude',overrides:{codex:{review:{medium:{effort:'xhigh'}}}}})
  assert.equal(status,0)
  const [{args,provider}] = calls
  assert.equal(provider,'codex')
  for (const flag of ['exec','read-only','approval_policy="never"','--ephemeral','--ignore-user-config',
    'hooks','multi_agent','plugins','apps','gpt-6.3-astra','model_reasoning_effort="xhigh"'])
    assert.ok(args.includes(flag),flag)
})

test('same-company selection never contacts another provider',t => {
  const {calls,result} = setup(t).run({...request,reviewer:'same'})
  assert.deepEqual(calls.map(c=>c.provider),['codex'])
  assert.equal(result.attempts.length,1)
})

test('coordinator receives counts and gaps while the resolver can read the private report', t => {
  const full = {...report, questions:['private question'], findings:[
    {location:'list:3',basis:'R2',condition:'overflow',impact:'private finding'}
  ]}
  const {cwd,env} = setup(t,{claude:'exit',codex:full})
  const file = join(cwd,'resolution input.json')
  writeFileSync(join(cwd,'patch file'),request.patch)
  const child = spawnSync(process.execPath,[entry,'--patch-file','patch file','--report-file',file],
    {cwd,env,input:JSON.stringify({...request,patch:undefined}),encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const saved = JSON.parse(readFileSync(file))
  assert.deepEqual(saved.report,full)
  assert.equal(saved.attempts.length,2)
  assert.deepEqual(JSON.parse(child.stdout),{attempts:saved.attempts,gaps:['R2'],findings:1,questions:1})
  assert.equal(statSync(file).mode & 0o077,0)
})

for (const flag of ['--patch-file','--report-file']) test(flag + ' rejects duplicate paths before review', t => {
  const {cwd,env} = setup(t)
  if (flag === '--patch-file') {
    writeFileSync(join(cwd,'first'),'first change')
    writeFileSync(join(cwd,'second'),'second change')
  }
  const child = spawnSync(process.execPath,[entry,flag,'first',flag+'=second'],
    {cwd,env,input:JSON.stringify(request),encoding:'utf8'})
  assert.equal(child.status,1)
  assert.match(child.stderr,new RegExp('Duplicate option: ' + flag))
  assert.throws(()=>statSync(join(cwd,'calls')),{code:'ENOENT'})
  if (flag === '--report-file') {
    for (const file of ['first','second'])
      assert.throws(()=>statSync(join(cwd,file)),{code:'ENOENT'})
  }
})

test('private report handoff refuses reused paths before contacting a reviewer',t => {
  const {cwd,env} = setup(t)
  writeFileSync(join(cwd,'existing'),'original')
  const child = spawnSync(process.execPath,[entry,'--report-file','existing'],
    {cwd,env,input:JSON.stringify(request),encoding:'utf8'})
  assert.equal(child.status,1)
  assert.match(child.stderr,/EEXIST/)
  assert.equal(readFileSync(join(cwd,'existing'),'utf8'),'original')
  assert.throws(()=>statSync(join(cwd,'calls')),{code:'ENOENT'})
})

test('no private report survives two failed attempts', t => {
  const {cwd,env} = setup(t,{claude:'broken',codex:'exit'})
  const child = spawnSync(process.execPath,[entry,'--report-file','empty'],
    {cwd,env,input:JSON.stringify(request),encoding:'utf8'})
  assert.equal(child.status,2)
  assert.equal(JSON.parse(child.stdout).report,null)
  assert.throws(()=>statSync(join(cwd,'empty')),{code:'ENOENT'})
})

for (const [name,bad] of Object.entries({
  exit:'exit',invalid:'broken',api:'error',omitted:{...report,coverage:coverage.slice(1)},
  duplicate:{...report,coverage:[coverage[0],coverage[0]]},
  invented:{...report,coverage:[...coverage,{...coverage[0],id:'R3'}]},
  unsupported:{...report,findings:[{impact:'maybe'}]}
})) test(name + ' triggers a single same-company review with a reason', t => {
  const {calls,result,status} = setup(t,{claude:bad,codex:report}).run(request)
  assert.equal(status,0)
  assert.deepEqual(calls.map(c=>c.provider),['claude','codex'])
  assert.ok(result.attempts[0].error)
  assert.deepEqual(result.report,report)
})

test('two failures cannot be treated as a clean review', t => {
  const {result,status} = setup(t,{claude:'exit',codex:'broken'}).run(request)
  assert.equal(status,2)
  assert.equal(result.report,null)
  assert.equal(result.attempts.length,2)
})
test('invalid requests fail before execution', async () => {
  for(const change of [{checks:[]},{checks:[request.checks[0],request.checks[0]]},
    {host:'other'},{reviewer:'other'},{difficulty:'max'},{patch:' '}])
    await assert.rejects(async ()=>review({...request,...change}),/Invalid|Expected/)
})
test('timeout is bounded and reported', async t => {
  const options = setup(t)
  writeFileSync(join(options.cwd,'claude'),'#!/bin/sh\nexec sleep 3\n')
  const result = await review({...request,host:'claude',reviewer:'same'},{...options,timeout:100})
  assert.match(result.attempts[0].error,/ETIMEDOUT/)
  assert.equal(result.report,null)
})

test('typos cannot opt in to data sharing or discard limits', async t => {
  const options = setup(t)
  for (const unexpected of [{reviewers:'same'},{override:{}},{checks:[{...request.checks[0],secret:'oops'}]}])
    await assert.rejects(async () => review({...request,...unexpected}, options),/Invalid/)
})

test('timeout stops child workloads behind a wrapper',async t => {
  const opts = setup(t)
  writeFileSync(join(opts.cwd,'claude'),"#!/bin/sh\n(sleep 0.5 && echo leaked > late) >/dev/null 2>&1 &\nwait\n")
  await review({...request,host:'claude',reviewer:'same'},{...opts,timeout:150})
  await new Promise(resolve => setTimeout(resolve,550))
  assert.throws(()=>readFileSync(join(opts.cwd,'late')),{code:'ENOENT'})
})

test('applies user settings to a patch file request and permits explicit Luna for restricted accounts',t => {
  const {cwd,env} = setup(t)
  const path = join(cwd,'.config','llm-toolkit')
  mkdirSync(path,{recursive:true})
  writeFileSync(join(path,'dev-flow.json'),JSON.stringify({codex:{review:{medium:{model:'gpt-5.6-luna',effort:'medium'}}}}))
  writeFileSync(join(cwd,'patch file'),'selected change')
  const child = spawnSync(process.execPath,[entry,'--patch-file','patch file'],{cwd,env,
    input:JSON.stringify({...request,patch:undefined,host:'claude'}),encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const call = JSON.parse(readFileSync(join(cwd,'calls')))
  assert.ok(call.args.includes('gpt-5.6-luna'))
  assert.ok(call.stdin.includes('selected change'))
})

test('a rejected model is diagnosed without forwarding raw CLI logs', t => {
  const {run,cwd} = setup(t)
  writeFileSync(join(cwd,'codex'),"#!/bin/sh\necho 'secret model_not_found' >&2\nexit 1\n")
  const {result} = run({...request,host:'claude'})
  assert.match(result.attempts[0].error,/model_not_found/)
  assert.ok(!JSON.stringify(result).includes('secret'))
})

test('reports Claude HTTP quota exhaustion without leaking the message', t => {
  const {run,cwd} = setup(t)
  writeFileSync(join(cwd,'claude'),`#!/bin/sh
echo '{"is_error":true,"api_error_status":429,"result":"private"}'
exit 1
`)
  const {result} = run(request)
  assert.match(result.attempts[0].error,/429/)
  assert.ok(!JSON.stringify(result).includes('private'))
  assert.ok(result.report)
})

test('cancellation terminates the reviewer group and never switches provider', async t => {
  const {cwd,env} = setup(t)
  writeFileSync(join(cwd,'claude'),`#!/bin/sh
echo active > started
(sleep 0.5 && echo leaked > late) >/dev/null 2>&1 &
wait
`)
  const worker = spawn(process.execPath,[entry],{cwd,env,timeout:5000})
  const done = new Promise(resolve => worker.once('exit',resolve))
  worker.stdin.end(JSON.stringify(request))
  const {existsSync} = await import('node:fs')
  for (let i=0;i<100 && !existsSync(join(cwd,'started'));i++)
    await new Promise(resolve => setTimeout(resolve,20))
  assert.ok(existsSync(join(cwd,'started')))
  worker.kill('SIGTERM')
  await done
  await new Promise(resolve=>setTimeout(resolve,600))
  assert.ok(!existsSync(join(cwd,'late')))
  assert.ok(!existsSync(join(cwd,'calls')))
})

const flow = {route:'simple',difficulty:'low',risk:'low',review:'low',resolve:'low',
  round:'initial',scope:'full',switched:false,verified:true}
const modern = {...report,risks:[],questions:[' '],coverage:[
  {...coverage[1],status:'covered',evidence:'independent verification'},coverage[0]
]}
function round(t, response=modern, changes={}) {
  const {cwd,env}=setup(t,{claude:response,codex:response})
  const data={...request,difficulty:'low',flow,original:'Respect limits.',edited:false,
    digest:createHash('sha256').update(request.patch).digest('hex'),...changes}
  const child=spawnSync(process.execPath,[entry,'--report-file','report.json'],
    {cwd,env,input:JSON.stringify(data),encoding:'utf8'})
  const read=name=>JSON.parse(readFileSync(join(cwd,name),'utf8'))
  return {cwd,env,child,read}
}

test('non-UTF-8 patch files stop before review with an encoding error',t=>{
  const {cwd,env}=setup(t)
  const bytes=Buffer.from([0x2b,0x82,0xa0,0x0a])
  writeFileSync(join(cwd,'bad.patch'),bytes)
  const data={...request,patch:undefined,difficulty:'low',flow,original:'Respect limits.',edited:false,
    digest:createHash('sha256').update(bytes).digest('hex')}
  const child=spawnSync(process.execPath,[entry,'--patch-file','bad.patch','--report-file','report.json'],
    {cwd,env,input:JSON.stringify(data),encoding:'utf8'})
  assert.equal(child.status,1)
  assert.match(child.stderr,/UTF-8/)
  for (const file of ['calls','report.json']) assert.equal(statSync(join(cwd,file),{throwIfNoEntry:false}),undefined)
})

test('normalized coverage reaches the private resolver, only the parent receives candidacy',t=>{
  const {cwd,env,child,read}=round(t)
  assert.equal(child.status,0,child.stderr)
  const summary=JSON.parse(child.stdout)
  assert.equal(summary.assessment.candidate,true)
  assert.ok(Number.isFinite(summary.assessment.elapsedMs) && summary.assessment.elapsedMs>0)
  assert.equal(summary.assessment.costUSD,0.125)
  const saved=read('report.json')
  assert.deepEqual(saved.report.coverage.map(row=>row.id),['R1','R2'])
  assert.deepEqual(saved.corrections.map(item=>item.type).sort(),['emptyQuestions','reordered','trimmed'])
  assert.ok(!JSON.stringify(saved).includes('candidate'))
  assert.ok(!child.stdout.includes('independent verification'))
  const call=read('calls')
  const sent=JSON.parse(call.stdin.trim().split('\n').at(-1))
  assert.equal(sent.original,'Respect limits.')
  assert.equal(sent.edited,false)
  assert.ok(!Object.hasOwn(sent,'flow'))
  assert.ok(call.schema.required.includes('risks'))
  const finish=spawnSync(process.execPath,[join(dirname(entry),'workflow.mjs'),'finish'],
    {cwd,env:{...env,HOME:join(cwd,'host')},input:JSON.stringify({assessment:summary.assessment,events:['raise']}),encoding:'utf8'})
  assert.equal(finish.status,0,finish.stderr)
  assert.equal(JSON.parse(finish.stdout).scope,'full')
})

test('full high follow-up carries scope and risk evidence without leaking it in summary',t=>{
  const {child,read}=round(t,{...modern,risks:[{category:'authorization',location:'file:1',reason:'sensitive reason'}]},
    {difficulty:'high',flow:{...flow,route:'normal',review:'high',resolve:'high',risk:'high',round:'followup'}})
  assert.equal(child.status,0,child.stderr)
  const summary=JSON.parse(child.stdout)
  assert.equal(summary.assessment.candidate,false)
  assert.equal(summary.risks,1)
  assert.ok(!child.stdout.includes('sensitive reason'))
  assert.equal(read('report.json').report.risks[0].reason,'sensitive reason')
  const call=read('calls')
  assert.ok(call.args.includes('high'))
  const sent=JSON.parse(call.stdin.trim().split('\n').at(-1))
  assert.equal(sent.scope,'full')
  assert.equal(sent.round,'followup')
})

test('unsafe inputs stop before sharing and modern results must include risk assessment',t=>{
  for (const changes of [{patch:'tampered'},{original:''},{edited:undefined},{difficulty:'high'},
      {flow:{...flow,verified:false}},{flow:{...flow,risk:'high'}}]) {
    const {child,cwd}=round(t,modern,changes)
    assert.equal(child.status,1)
    assert.throws(()=>statSync(join(cwd,'calls')),{code:'ENOENT'})
  }
  const {child}=round(t,report)
  assert.equal(child.status,2)
})
