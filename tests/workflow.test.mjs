import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, statSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as policy from '../plugins/dev-flow/scripts/workflow.mjs'

const low = {difficulty:'low',risk:'low',clear:true}
const flow = {route:'simple',difficulty:'low',risk:'low',review:'low',resolve:'low',
  round:'initial',scope:'full',switched:false,verified:true}
const result = {
  attempts:[{company:'claude',requested:{model:'claude-opus-5-6',effort:'medium'}}],
  corrections:[],
  report:{coverage:[{id:'R1',status:'covered',evidence:'private value'}],findings:[],risks:[],questions:[]}
}
const evaluate = (fields={}, values={})=>policy.assess('codex',{...flow,...fields},{...result,...values})
test('simple planning requires clear low difficulty and low risk, never downgrades a normal plan',()=>{
  assert.equal(policy.route(low).route,'simple')
  for(const override of [{risk:'unknown'},{risk:'high'},{difficulty:'medium'},{clear:false},{normal:true}])
    assert.equal(policy.route({...low,...override}).route,'normal')
  assert.throws(()=>policy.route({...low,normla:true}))
  assert.throws(()=>policy.route({...low,risk:'unknown-risk'}))
})
test('risk raises review and resolution floors independently of implementation',()=>{
  assert.deepEqual(policy.route({...low,risk:'high'}),
    {route:'normal',difficulty:'low',risk:'high',review:'high',resolve:'high'})
  assert.deepEqual(policy.route({...low,normal:true,review:'high',resolve:'medium'}),
    {route:'normal',difficulty:'low',risk:'low',review:'high',resolve:'medium'})
  assert.throws(()=>evaluate({risk:'high'}))
  assert.throws(()=>evaluate({scope:'fixes'}))
})
test('eligibility requires complete coverage without findings, questions, risk signals or switches',()=>{
  assert.equal(evaluate().candidate,true)
  for (const fields of [{switched:true},{route:'normal',risk:'unknown'}, {route:'normal',difficulty:'medium'}])
    assert.equal(evaluate(fields).candidate,false)
  for (const change of [{coverage:[{status:'alternative'}]},{coverage:[{status:'partial'}]},
    {coverage:[{status:'missing'}]}, {risks:[{}]},{findings:[{incomplete:true}]},{questions:['q']}])
    assert.equal(evaluate({}, {report:{...result.report,...change}}).candidate,false)
  assert.equal(evaluate({}, {attempts:[...result.attempts,...result.attempts]}).candidate,false)
  assert.throws(()=>evaluate({verified:false}))
})
test('late discovery keeps pre-triage candidate and forces one full high follow-up even without a fix',()=>{
  for (const events of [['raise'],['raise','fix','id']]) {
    const assessment=evaluate()
    const decision=policy.finish(assessment,events)
    assert.equal(assessment.candidate,true)
    assert.equal(decision.outcome,'changed')
    assert.equal(decision.next,'followup')
    assert.equal(decision.scope,'full')
    assert.equal(decision.review,'high')
    assert.equal(decision.resolve,'high')
    assert.equal(decision.route,'normal')
    assert.equal(decision.risk,'high')
  }
})
test('ID-only change triggers one limited follow-up and no third review is possible',()=>{
  for(const event of ['id','fix']) {
    const decision=policy.finish(evaluate(),[event])
    assert.equal(decision.next,'followup')
    assert.equal(decision.scope,'fixes')
    assert.equal(decision.outcome,'changed')
  }
  for(const event of ['raise','id','fix','defer','unresolved','unavailable'])
    assert.equal(policy.finish(evaluate({round:'followup'}),[event]).next,'incomplete')
  assert.equal(policy.finish(evaluate(),['unavailable']).outcome,'unassessed')
  assert.equal(policy.finish(evaluate(),['downgrade']).outcome,'changed')
  assert.equal(policy.finish(evaluate(),[]).next,'complete')
  assert.throws(()=>policy.finish(evaluate(),['typo']))
})
test('private evaluation uses a closed set of metadata, no report, untrusted model or free text',t=>{
  const home=mkdtempSync(join(tmpdir(),'flow-record-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const entry=fileURLToPath(new URL('../plugins/dev-flow/scripts/workflow.mjs',import.meta.url))
  const run=input=>spawnSync(process.execPath,[entry,'finish'],{encoding:'utf8',env:{HOME:home},input:JSON.stringify(input)})
  const assessment=evaluate()
  assert.ok(!JSON.stringify(assessment).includes('private value'))
  const input={assessment:{...assessment,elapsedMs:99},events:['raise']}
  const res=run(input)
  assert.equal(res.status,0,res.stderr)
  assert.equal(JSON.parse(res.stdout).scope,'full')
  const file=join(home,'.local','state','llm-toolkit','dev-flow.jsonl')
  assert.equal(statSync(file).mode & 0o077,0)
  const row=JSON.parse(readFileSync(file))
  assert.equal(row.outcome,'changed')
  assert.equal(row.candidate,true)
  assert.equal(row.elapsedMs,99)
  assert.equal(row.costUSD,null)
  const manifest=new URL('../plugins/dev-flow/.claude-plugin/plugin.json',import.meta.url)
  assert.equal(row.version,JSON.parse(readFileSync(manifest)).version)
  assert.equal(row.model,'claude-opus-5-6')
  for(const change of [{model:'private text'},{risk:'secret'},{model:{text:'secret'}},{costUSD:'private'}])
    assert.notEqual(run({...input,assessment:{...assessment,...change}}).status,0)
  assert.equal(readFileSync(file,'utf8').trim().split('\n').length,1)
  rmSync(file)
  const target=join(home,'other')
  writeFileSync(target,'keep')
  symlinkSync(target,file)
  assert.equal(JSON.parse(run(input).stdout).recorded,false)
  assert.equal(readFileSync(target,'utf8'),'keep')
})

test('repeated confirmation of known high risk alone does not consume another round',()=>{
  for (const round of ['initial','followup']) {
    const known=evaluate({round,risk:'high',route:'normal',review:'high',resolve:'high'})
    const decision=policy.finish(known,['raise'])
    assert.equal(decision.next,'complete')
    assert.equal(decision.outcome,'unchanged')
    assert.equal(policy.finish(known,['raise','fix']).next,round==='initial'?'followup':'incomplete')
  }
})

test('do not create evaluation files or directories inside a different Git checkout',t=>{
  const home=mkdtempSync(join(tmpdir(),'flow-home-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  assert.equal(spawnSync('git',['init','-q'],{cwd:home}).status,0)
  const entry=fileURLToPath(new URL('../plugins/dev-flow/scripts/workflow.mjs',import.meta.url))
  const result=spawnSync(process.execPath,[entry,'finish'],{encoding:'utf8',env:{HOME:home},
    input:JSON.stringify({assessment:evaluate(),events:[]})})
  assert.equal(JSON.parse(result.stdout).recorded,false)
  assert.equal(statSync(join(home,'.local'),{throwIfNoEntry:false}),undefined)
})

test('record events exactly once and omit a previously known high risk',t=>{
  const home=mkdtempSync(join(tmpdir(),'flow-normalize-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const assessment=evaluate({risk:'high',route:'normal',review:'high',resolve:'high'})
  const entry=fileURLToPath(new URL('../plugins/dev-flow/scripts/workflow.mjs',import.meta.url))
  const child=spawnSync(process.execPath,[entry,'finish'],{encoding:'utf8',env:{HOME:home},
    input:JSON.stringify({assessment,events:['raise','fix','fix']})})
  assert.equal(child.status,0)
  const row=JSON.parse(readFileSync(join(home,'.local/state/llm-toolkit/dev-flow.jsonl')))
  assert.deepEqual(row.events,['fix'])
})

test('an empty sandbox .git mount does not mask an otherwise valid private state path',t=>{
  const home=mkdtempSync(join(tmpdir(),'flow-mount-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  mkdirSync(join(home,'.git'))
  const entry=fileURLToPath(new URL('../plugins/dev-flow/scripts/workflow.mjs',import.meta.url))
  const result=spawnSync(process.execPath,[entry,'finish'],{encoding:'utf8',env:{HOME:home},
    input:JSON.stringify({assessment:evaluate(),events:[]})})
  assert.equal(JSON.parse(result.stdout).recorded,true)
})
