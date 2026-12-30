import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { normalizeReport } from '../plugins/dev-flow/scripts/normalize.mjs'

const first = {id:'R1',status:'covered',evidence:'test  one'}
const second = {id:'R2',status:'alternative',evidence:'inspection'}
const finding = {location:'a:1',basis:'request',condition:'retry',impact:'loss'}
const risk = {location:'b:2',category:'authorization',reason:'new role'}
const clean = {coverage:[first,second],findings:[],questions:[],risks:[]}
const ids = ['R1','R2']

test('provider schema requires complete, closed high-risk evidence', () => {
  const schema = JSON.parse(readFileSync(new URL('../plugins/dev-flow/references/review.schema.json',import.meta.url)))
  assert.ok(schema.required.includes('risks'))
  const {items,type} = schema.properties.risks
  assert.equal(type,'array')
  assert.equal(items.additionalProperties,false)
  assert.deepEqual(items.required.toSorted(),['category','location','reason'])
  for (const field of items.required) assert.equal(items.properties[field].type,'string')
})

test('restores plan order and trims fields without leaking text into corrections', () => {
  const value = {...clean,coverage:[second,{id:' R1 ',status:' covered',evidence:'test  one '}],
    questions:[' ',' secret? ',''],risks:[{...risk,reason:' new role'}]}
  const original = structuredClone(value)
  const {report,corrections} = normalizeReport(value,ids)
  assert.deepEqual(report,{...clean,questions:['secret?'],risks:[risk]})
  assert.deepEqual(value,original)
  assert.equal(corrections.length,3)
  assert.deepEqual(corrections.find(c => c.type === 'reordered'),{type:'reordered',count:2,ids})
  assert.deepEqual(corrections.find(c => c.type === 'trimmed'),{type:'trimmed',count:6,ids:['R1']})
  assert.deepEqual(corrections.find(c => c.type === 'emptyQuestions'),{type:'emptyQuestions',count:2,ids:[]})
})

test('blank evidence is missing for every status', () => {
  for (const status of ['covered','alternative','partial','missing']) {
    const {report,corrections} = normalizeReport({...clean,coverage:[first,{...second,status,evidence:''}]},ids)
    assert.deepEqual(report.coverage,[first,{id:'R2',status:'missing',evidence:''}])
    assert.deepEqual(corrections,[{type:'missingEvidence',count:1,ids:['R2']}])
  }
})

test('retains and flags findings with any blank field', () => {
  for (const field of Object.keys(finding)) {
    const {report,corrections} = normalizeReport({...clean,findings:[finding,{...finding,[field]:'  '}]},ids)
    assert.deepEqual(report.findings,[finding,{...finding,[field]:'',incomplete:true}])
    assert.deepEqual(corrections.find(c => c.type === 'incompleteFindings'),{type:'incompleteFindings',count:1,ids:[]})
  }
})

test('only explicit legacy input can omit risks and its shape is preserved', () => {
  const legacy = {coverage:[first,second],questions:[],findings:[]}
  assert.throws(() => normalizeReport(legacy,ids),/Invalid/)
  assert.deepEqual(normalizeReport(legacy,ids,{legacy:true}),{report:legacy,corrections:[]})
  assert.deepEqual(normalizeReport(clean,ids,{legacy:true}),{report:clean,corrections:[]})
})

test('malformed objects and IDs fail without exposing provider data even in legacy mode', () => {
  for (const value of [null,'secret',[],{...clean,secret:1},{...clean,questions:[null]},
    {coverage:[first,second],findings:[],risks:[]},{...clean,risks:null},
    {...clean,risks:[{...risk,category:'  '}]},{...clean,risks:[{...risk,reason:1}]},
    {...clean,risks:[{location:'secret',reason:'secret'}]},{...clean,risks:[{...risk,secret:1}]},
    {...clean,findings:[{...finding,incomplete:true}]},{...clean,findings:[{location:'secret'}]},
    {...clean,findings:[{...finding,basis:false}]},{...clean,coverage:[first]},
    {...clean,coverage:[first,{...first,id:' R1 '}]},{...clean,coverage:[first,{...second,id:'secret'}]},
    {...clean,coverage:[first,{...second,status:'secret',evidence:''}]},
    {...clean,coverage:[first,{...second,evidence:null}]}]) {
    assert.throws(() => normalizeReport(value,ids,{legacy:true}), error =>
      /Invalid|Coverage IDs/.test(error.message) && !error.message.includes('secret'))
  }
})
