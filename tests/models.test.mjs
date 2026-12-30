import test from 'node:test'
import assert from 'node:assert/strict'
import { settings, select } from '../plugins/dev-flow/scripts/models.mjs'

const matrix = {
  codex: ['astra medium','astra high','sol medium','sol medium','sol high',
    'astra medium','astra high','astra high','sol medium','sol high','astra high'],
  claude: ['opus medium','opus high','sonnet medium','opus low','opus medium',
    'opus medium','opus medium','opus high','sonnet medium','opus medium','opus high']
}
const ids = {astra:'gpt-6.3-astra', sol:'gpt-6.2-sol', opus:'claude-opus-5-6', sonnet:'claude-sonnet-5-6'}
for (const [company, rows] of Object.entries(matrix)) {
  test(company + ' routes all phases, including fixes via tdd', () => {
    const routes = [['run'],['plan'],...['tdd','review','resolve'].flatMap(
      phase => ['low','medium','high'].map(level => [phase,level]))]
    rows.forEach((row,i) => {
      const [id,effort] = row.split(' ')
      assert.deepEqual(select(settings(),company,...routes[i]),{model:ids[id],effort})
    })
  })
}
test('runtime overrides only the requested fields, leaving neighboring tiers untouched', () => {
  const config = settings({codex:{tdd:{low:{model:'gpt-6.1-sol',effort:'high'}}}},
    {codex:{tdd:{low:{effort:'low'}}}})
  assert.deepEqual(select(config,'codex','tdd','low'),{model:'gpt-6.1-sol',effort:'low'})
  assert.deepEqual(select(config,'codex','tdd','medium'),{model:ids.sol,effort:'medium'})
})
test('a local ceiling cannot be raised by a request, and caps all phases', () => {
  for (const [company,model,higher] of [['codex',ids.sol,ids.astra],['claude',ids.sonnet,ids.opus]]) {
    const limit = {model,effort:'low'}
    const user = {[company]:{limit}}
    const config = settings(user,{[company]:{review:{high:{effort:'xhigh'}}}})
    for (const phase of ['run','plan','tdd','review','resolve']) {
      for (const level of ['low','medium','high'])
        assert.deepEqual(select(config,company,phase,level),limit)
    }
    assert.throws(() => settings(user,{[company]:{limit:{model:higher}}}))
    assert.throws(() => settings(user,{[company]:{limit:{effort:'high'}}}))
  }
})
test('unknown config, phase, model, unsupported effort or missing difficulty fail closed', () => {
  for (const value of [{typo:{}},{codex:{run:{model:ids.opus}}},{codex:{run:{effort:'max'}}},
    {claude:{review:{middle:{effort:'low'}}}}, {codex:{plan:null}}, {claude:[]},
    JSON.parse('{"__proto__":{}}')]) assert.throws(() => settings(value))
  assert.throws(() => select(settings(),'codex','review'))
  assert.throws(() => select(settings(),'codex','unknown'))
})
