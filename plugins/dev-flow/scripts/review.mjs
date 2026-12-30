import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { normalizeReport } from './normalize.mjs'
import { assess, validateFlow } from './workflow.mjs'
import { reserveRun, runReviewer } from './lifecycle.mjs'
import { loadSettings, select } from './models.mjs'

const schemaPath = fileURLToPath(new URL('../references/review.schema.json', import.meta.url))
const schema = JSON.parse(readFileSync(schemaPath))
const instructions = readFileSync(new URL('../references/reviewer.md', import.meta.url),'utf8')
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function args(company, {model,effort}) {
  if (company === 'claude') {
    return ['-p','--safe-mode','--no-session-persistence','--strict-mcp-config',
      '--permission-mode','dontAsk','--tools','Read,Glob,Grep',
      '--model',model,'--effort',effort,'--output-format','json','--json-schema',JSON.stringify(schema)]
  }
  return ['exec','--ephemeral','--ignore-user-config','--sandbox','read-only',
    '-c','approval_policy="never"','-c','web_search="disabled"','-c','mcp_servers={}',
    '--disable','hooks','--disable','apps','--disable','plugins','--disable','multi_agent',
    '-m',model,'-c','model_reasoning_effort="'+effort+'"','--output-schema',schemaPath,'-']
}

function httpError(stdout) {
  const status = /"api_error_status"\s*:\s*([45]\d\d)\b/.exec(stdout)?.[1]
  return status && 'HTTP ' + status
}

function decode(company, stdout, ids, legacy) {
  let value, costUSD = null
  try { value = JSON.parse(stdout) } catch { throw Error('Invalid JSON') }
  if (company === 'claude') {
    if (value?.is_error !== false || (value.subtype && value.subtype !== 'success'))
      throw Error(httpError(stdout) ?? 'Claude did not return a successful result')
    if (Number.isFinite(value.total_cost_usd) && value.total_cost_usd >= 0)
      costUSD = value.total_cost_usd
    value = value.structured_output
  }
  return {...normalizeReport(value,ids,{legacy}),costUSD}
}

async function invoke(company,requested,options) {
  const {stdout,stderr,code,signal} = await runReviewer(company,args(company,requested),options)
  if (code !== 0) {
    const category = /model_not_found|rate_limit_exceeded|authentication_error|invalid_api_key|unknown option|not logged in/i.exec(stderr + stdout)?.[0]
    throw Error('CLI failed: ' + (httpError(stdout) ?? category ?? signal ?? code))
  }
  return stdout
}

export async function review(request, {cwd=process.cwd(),env=process.env,timeout=600000,reservation} = {}) {
  const keys = ['host','reviewer','difficulty','checks','context','patch','overrides']
  const modern = object(request) && Object.hasOwn(request,'flow')
  if (modern) keys.push('flow','digest','original','edited')
  if (!object(request) || Object.keys(request).some(key => !keys.includes(key)))
    throw Error('Invalid review request keys')
  const {host,reviewer='cross',difficulty,context,patch,checks,overrides} = request
  if (!['claude','codex'].includes(host) || !['same','cross'].includes(reviewer) ||
      !nonempty(context) || !nonempty(patch) || !Array.isArray(checks) || !checks.length ||
      checks.some(c => !nonempty(c?.id) || c.id !== c.id.trim() || !nonempty(c.check) || Object.keys(c).length !== 2))
    throw Error('Invalid review request')
  const ids = checks.map(c => c.id)
  if (new Set(ids).size !== ids.length) throw Error('Invalid duplicate check ID')
  const source = {}
  if (modern) {
    const {flow,digest,original,edited} = request
    validateFlow(flow)
    if (difficulty !== flow.review || (flow.switched && reviewer !== 'same') ||
        !nonempty(original) || typeof edited !== 'boolean' ||
        createHash('sha256').update(patch).digest('hex') !== digest)
      throw Error('Invalid review routing, source or patch digest')
    Object.assign(source,{original,edited,round:flow.round,scope:flow.scope})
  }
  const table = loadSettings(overrides)
  const peer = host === 'codex' ? 'claude' : 'codex'
  const routes = (reviewer === 'cross' ? [peer,host] : [host]).map(company =>
    ({company,requested:select(table,company,'review',difficulty)}))
  const root = execFileSync('git',['rev-parse','--show-toplevel'],{cwd,env,encoding:'utf8'}).trimEnd()
  if (realpathSync(root) !== realpathSync(cwd)) throw Error('Run from the trusted Git repository root')
  const input = instructions + '\n' + JSON.stringify({...source,checks:checks.map(({id,check}) => ({id,check})),context,patch})
  const attempts = []
  const start = performance.now()
  for (const route of routes) {
    const {company,requested} = route
    attempts.push(route)
    try {
      if (company === 'claude' && env.CLAUDE_CODE_EFFORT_LEVEL && env.CLAUDE_CODE_EFFORT_LEVEL !== requested.effort)
        throw Error('Conflicting CLAUDE_CODE_EFFORT_LEVEL')
      const stdout = await invoke(company,requested,{cwd,env,input,timeout,reservation})
      const {report,corrections,costUSD} = decode(company,stdout,ids,!modern)
      const gaps = report.coverage.filter(c => ['partial','missing'].includes(c.status)).map(c => c.id)
      // Do not mistake the last provider's fee for the total after a switch.
      const metrics = modern ? {elapsedMs:Math.round(performance.now()-start),
        costUSD:attempts.length===1?costUSD:null} : {}
      return {attempts,report,gaps,corrections,...metrics}
    } catch (error) {
      // Never forward a failed provider's raw errors or prompt to the fallback.
      route.error = error.message
      if (error.name === 'AbortError') break
    }
  }
  return {attempts,report:null}
}

async function reviewToFile(request, path) {
  // Reserve before incurring any CLI usage. Only the resolver needs the full text.
  const reservation = reserveRun(path)
  let fd
  let saved = false
  try {
    fd = openSync(path,'wx',0o600)
    const result = await review(request,{reservation})
    if (!result.report) return result
    writeFileSync(fd, JSON.stringify(result,null,2))
    saved = true
    const {attempts,gaps,report} = result
    const summary = {attempts,gaps,findings:report.findings.length,questions:report.questions.length}
    if (request.flow) {
      summary.risks = report.risks.length
      summary.assessment = assess(request.host,request.flow,result)
    }
    return summary
  } finally {
    if (fd !== undefined) {
      closeSync(fd)
      if (!saved && !reservation.pending) rmSync(path,{force:true})
    }
    reservation.release()
  }
}

if (import.meta.main ?? (process.argv[1] && import.meta.filename === realpathSync(process.argv[1]))) {
  try {
    const fileOption = {type:'string',multiple:true}
    const {values} = parseArgs({options:{'patch-file':fileOption,'report-file':fileOption}})
    for (const [name,paths] of Object.entries(values))
      if (paths.length > 1) throw Error('Duplicate option: --' + name)
    const patch = values['patch-file']?.[0]
    const path = values['report-file']?.[0]
    const request = JSON.parse(readFileSync(0,'utf8'))
    if (patch !== undefined) {
      const bytes = readFileSync(patch)
      if (!isUtf8(bytes)) throw Error('Patch file must be valid UTF-8')
      request.patch = bytes.toString('utf8')
    }
    if (request?.flow && path === undefined) throw Error('Workflow requires --report-file')
    const result = path === undefined ? await review(request) : await reviewToFile(request,path)
    console.log(JSON.stringify(result,null,2))
    if (result.report === null) process.exitCode = 2
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid JSON in input or settings' : error.message)
    process.exitCode = 1
  }
}
