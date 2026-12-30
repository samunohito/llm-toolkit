import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const defaults = JSON.parse(readFileSync(new URL('../config/models.json', import.meta.url)))
export const models = {
  codex: ['gpt-5.6-luna','gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra'],
  claude: ['claude-sonnet-5-6','claude-opus-5-6']
}
export const efforts = ['low','medium','high','xhigh']

function apply(target, patch, company) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch))
    throw Error('Expected a settings object')
  for (const [key,value] of Object.entries(patch)) {
    if (!Object.hasOwn(target,key)) throw Error('Unknown setting: ' + key)
    if (typeof target[key] === 'object') {
      apply(target[key], value, company ?? key)
    } else {
      const values = key === 'model' ? models[company] : efforts
      if (!values.includes(value)) throw Error('Unsupported ' + company + ' ' + key + ': ' + value)
      target[key] = value
    }
  }
}

export function settings(...layers) {
  const table = structuredClone(defaults)
  for (const layer of layers) {
    const before = structuredClone(table)
    apply(table,layer)
    for (const [company,{limit}] of Object.entries(table)) {
      const cap = before[company].limit
      const order = models[company]
      if (order.indexOf(limit.model) > order.indexOf(cap.model) ||
          efforts.indexOf(limit.effort) > efforts.indexOf(cap.effort))
        throw Error('Cannot raise ' + company + ' limit')
    }
  }
  for (const [company,phases] of Object.entries(table)) {
    const {limit} = phases
    const order = models[company]
    for (const phase of Object.values(phases)) {
      for (const route of phase.model ? [phase] : Object.values(phase)) {
        if (order.indexOf(route.model) > order.indexOf(limit.model)) route.model = limit.model
        if (efforts.indexOf(route.effort) > efforts.indexOf(limit.effort)) route.effort = limit.effort
      }
    }
  }
  return table
}

export function select(table, company, phase, difficulty) {
  if (!Object.hasOwn(models,company) || !['run','plan','tdd','review','resolve'].includes(phase))
    throw Error('Unknown company or phase')
  const route = table[company][phase]
  if (route.model) return route
  if (!['low','medium','high'].includes(difficulty)) throw Error('Expected low, medium or high')
  return route[difficulty]
}

export function loadSettings(overrides = {}) {
  let user = {}
  try {
    user = JSON.parse(readFileSync(join(homedir(),'.config','llm-toolkit','dev-flow.json'),'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return settings(user, overrides)
}

if (import.meta.main ?? (process.argv[1] && import.meta.filename === realpathSync(process.argv[1]))) {
  const table = loadSettings(process.argv.includes('--stdin') ? JSON.parse(readFileSync(0,'utf8')) : {})
  console.log(JSON.stringify(table,null,2))
}
