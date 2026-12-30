import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { efforts, models } from './models.mjs'

const {version} = JSON.parse(readFileSync(new URL('../.codex-plugin/plugin.json',import.meta.url)))
const levels = ['low','medium','high']
const companies = Object.keys(models)
const flowFields = ['route','difficulty','risk','review','resolve','round','scope','verified','switched']
const events = ['fix','id','raise','defer','downgrade','unavailable','unresolved']

function requireValid(condition) {
  if (!condition) throw Error('Invalid workflow data')
}
function fields(input,keys) {
  requireValid(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key=>keys.includes(key)))
}

export function route(input) {
  fields(input,['difficulty','risk','clear','normal','review','resolve'])
  const {difficulty,risk,clear,normal=false,review=difficulty,resolve=difficulty} = input
  requireValid([difficulty,review,resolve].every(v=>levels.includes(v)) &&
    ['low','high','unknown'].includes(risk) && typeof clear === 'boolean' && typeof normal === 'boolean')
  const simple = clear && !normal && difficulty === 'low' && risk === 'low'
  return {route:simple?'simple':'normal',difficulty,risk,
    review:risk==='high'?'high':review,resolve:risk==='high'?'high':resolve}
}

export function validateFlow(flow) {
  fields(flow,flowFields)
  const {difficulty,risk,review,resolve,round,scope} = flow
  const expected = route({difficulty,risk,review,resolve,clear:true,normal:flow.route==='normal'})
  requireValid(Object.entries(expected).every(([k,v])=>flow[k]===v) &&
    ['initial','followup'].includes(round) && (scope==='full' || (round==='followup' && scope==='fixes')) &&
    flow.verified===true && typeof flow.switched === 'boolean')
}

// This projection goes only to the coordinator, never into the resolver's file.
export function assess(host,flow,{report,attempts,corrections,elapsedMs=null,costUSD=null}) {
  validateFlow(flow)
  const {company,requested} = attempts.at(-1)
  const switched = flow.switched || attempts.length > 1
  const candidate = flow.difficulty==='low' && flow.risk==='low' && !switched &&
    report.coverage.length>0 && report.coverage.every(row=>row.status==='covered') &&
    !report.findings.length && !report.questions.length && !report.risks.length
  return {...flow,switched,host,company,elapsedMs,costUSD,model:requested.model,effort:requested.effort,
    corrections:corrections.reduce((n,item)=>n+item.count,0),candidate}
}

export function finish(assessment,decisions) {
  fields(assessment,[...flowFields,'host','company','model','effort','corrections','candidate','elapsedMs','costUSD'])
  const {host,company,model,effort,corrections,candidate,elapsedMs,costUSD,...flow}=assessment
  validateFlow(flow)
  requireValid([elapsedMs,costUSD].every(v=>v===null || (Number.isFinite(v) && v>=0)))
  requireValid(companies.includes(host) && companies.includes(company) && models[company].includes(model) &&
    efforts.includes(effort) && Number.isSafeInteger(corrections) && corrections>=0 &&
    typeof candidate==='boolean' && Array.isArray(decisions) && decisions.every(event=>events.includes(event)))
  // Only a transition to high is an escalation. Rechecking a known risk is expected.
  const effective=events.filter(event=>decisions.includes(event) && (event!=='raise' || flow.risk!=='high'))
  const has=event=>effective.includes(event)
  const needsReview=has('fix') || has('id') || has('raise')
  const blocked=has('unavailable') || has('unresolved') || has('defer') ||
    (has('downgrade') && !needsReview) || (flow.round==='followup' && needsReview)
  const outcome=has('unavailable')?'unassessed':effective.length?'changed':'unchanged'
  if (blocked || !needsReview) return {events:effective,next:blocked?'incomplete':'complete',outcome}
  const raised=has('raise')
  return {events:effective,next:'followup',outcome,scope:raised?'full':'fixes',risk:raised?'high':flow.risk,
    route:raised?'normal':flow.route,review:raised?'high':flow.review,resolve:raised?'high':flow.resolve}
}

function record(row) {
  const dir=join(homedir(),'.local','state','llm-toolkit')
  // Check before creating anything. A dotfiles checkout may contain the state directory.
  let ancestor=dir
  while (!lstatSync(ancestor,{throwIfNoEntry:false})) {
    if (dirname(ancestor)===ancestor) return false
    ancestor=dirname(ancestor)
  }
  const cwd=realpathSync(process.cwd())
  for (let path=realpathSync(ancestor);;path=dirname(path)) {
    if (path===cwd) return false
    const git=join(path,'.git')
    const marker=lstatSync(git,{throwIfNoEntry:false})
    // Some sandboxes mount empty .git directories on writable roots.
    if (marker && (!marker.isDirectory() || readdirSync(git).length)) return false
    if (path===dirname(path)) break
  }
  mkdirSync(dir,{recursive:true,mode:0o700})
  const dest=realpathSync(dir)
  const fd=openSync(join(dest,'dev-flow.jsonl'),constants.O_CREAT|constants.O_APPEND|
    constants.O_WRONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600)
  try {
    const stat=fstatSync(fd)
    if (!stat.isFile() || stat.nlink!==1 || (stat.mode & 0o077)) return false
    writeFileSync(fd,JSON.stringify(row)+'\n')
    return true
  } finally { closeSync(fd) }
}

function complete(input) {
  fields(input,['assessment','events'])
  const {assessment,events:decisions}=input
  const result=finish(assessment,decisions)
  let recorded
  try {
    recorded=record({version,...assessment,events:result.events,outcome:result.outcome})
  } catch { recorded=false }
  return {...result,recorded}
}

if (import.meta.main ?? (process.argv[1] && import.meta.filename===realpathSync(process.argv[1]))) {
  try {
    const command=process.argv[2]
    requireValid(process.argv.length===3 && ['route','finish'].includes(command))
    const input=JSON.parse(readFileSync(0,'utf8'))
    console.log(JSON.stringify(command==='route'?route(input):complete(input)))
  } catch {
    console.error('Invalid workflow data or command. Expected route or finish and JSON on stdin.')
    process.exitCode=1
  }
}
