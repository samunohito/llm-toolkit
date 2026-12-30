import { spawn, execFileSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { loadSettings, select } from './models.mjs'

const schemaPath = fileURLToPath(new URL('../references/review.schema.json', import.meta.url))
const schema = JSON.parse(readFileSync(schemaPath))
const instructions = readFileSync(new URL('../references/reviewer.md', import.meta.url),'utf8')
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// Only the three node types used in the bundled closed schema are supported.
function matches(value, rule) {
  if (rule.type === 'string') return nonempty(value) && (!rule.enum || rule.enum.includes(value))
  if (rule.type === 'array') return Array.isArray(value) && value.every(item => matches(item,rule.items))
  return rule.type === 'object' && object(value) && Object.keys(value).length === rule.required.length &&
    rule.required.every(key => Object.hasOwn(value,key) && matches(value[key],rule.properties[key]))
}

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

function decode(company, stdout, ids) {
  let value
  try { value = JSON.parse(stdout) } catch { throw Error('Invalid JSON') }
  if (company === 'claude') {
    if (value?.is_error !== false || (value.subtype && value.subtype !== 'success'))
      throw Error(httpError(stdout) ?? 'Claude did not return a successful result')
    value = value.structured_output
  }
  if (!matches(value,schema)) throw Error('Invalid review result')
  if (value.coverage.length !== ids.length || value.coverage.some((row,i) => row.id !== ids[i]))
    throw Error('Coverage IDs do not match the plan in order')
  return value
}

// CLI launchers can be wrappers. Bound the entire process group, including
// the native client, before starting a fallback.
function invoke(company, requested, {cwd,env,input,timeout}) {
  return new Promise((resolve,reject) => {
    const child = spawn(company,args(company,requested),{cwd,env,detached:true})
    let stdout = '', stderr = '', failure, cancelled
    function stop(reason) {
      if (failure || !child.pid) return
      failure = reason
      try { process.kill(-child.pid,'SIGKILL') }
      catch (error) {
        if (error.code !== 'ESRCH') cancelled = 'Cannot stop reviewer group'
      }
    }
    const signals = ['SIGINT','SIGTERM','SIGHUP']
    function cancel() {
      cancelled = 'Review cancelled'
      stop(cancelled)
    }
    for (const signal of signals) process.on(signal,cancel)
    const timer = setTimeout(() => stop('ETIMEDOUT'),timeout)
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (stdout.length + chunk.length > 8*1024*1024) stop('Output too large')
      else stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr = (stderr + chunk).slice(-8192)
    })
    child.on('error', error => { failure = error.code || 'Failed to launch CLI' })
    child.on('close', (code,signal) => {
      clearTimeout(timer)
      for (const signal of signals) process.off(signal,cancel)
      if (cancelled) return reject(new DOMException(cancelled,'AbortError'))
      if (failure) return reject(Error(failure))
      if (code !== 0) {
        const category = /model_not_found|rate_limit_exceeded|authentication_error|invalid_api_key|unknown option|not logged in/i.exec(stderr + stdout)?.[0]
        return reject(Error('CLI failed: ' + (httpError(stdout) ?? category ?? signal ?? code)))
      }
      resolve(stdout)
    })
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') stop(error.code) })
    child.stdin.end(input)
  })
}

export async function review(request, {cwd=process.cwd(),env=process.env,timeout=600000} = {}) {
  const keys = ['host','reviewer','difficulty','checks','context','patch','overrides']
  if (!object(request) || Object.keys(request).some(key => !keys.includes(key)))
    throw Error('Invalid review request keys')
  const {host,reviewer='cross',difficulty,context,patch,checks,overrides} = request
  if (!['claude','codex'].includes(host) || !['same','cross'].includes(reviewer) ||
      !nonempty(context) || !nonempty(patch) || !Array.isArray(checks) || !checks.length ||
      checks.some(c => !nonempty(c?.id) || !nonempty(c.check) || Object.keys(c).length !== 2))
    throw Error('Invalid review request')
  const ids = checks.map(c => c.id)
  if (new Set(ids).size !== ids.length) throw Error('Invalid duplicate check ID')
  const table = loadSettings(overrides)
  const peer = host === 'codex' ? 'claude' : 'codex'
  const routes = (reviewer === 'cross' ? [peer,host] : [host]).map(company =>
    ({company,requested:select(table,company,'review',difficulty)}))
  const root = execFileSync('git',['rev-parse','--show-toplevel'],{cwd,env,encoding:'utf8'}).trimEnd()
  if (realpathSync(root) !== realpathSync(cwd)) throw Error('Run from the trusted Git repository root')
  const input = instructions + '\n' + JSON.stringify({checks:checks.map(({id,check}) => ({id,check})),context,patch})
  const attempts = []
  for (const route of routes) {
    const {company,requested} = route
    attempts.push(route)
    try {
      if (company === 'claude' && env.CLAUDE_CODE_EFFORT_LEVEL && env.CLAUDE_CODE_EFFORT_LEVEL !== requested.effort)
        throw Error('Conflicting CLAUDE_CODE_EFFORT_LEVEL')
      const stdout = await invoke(company,requested,{cwd,env,input,timeout})
      const report = decode(company,stdout,ids)
      const gaps = report.coverage.filter(c => ['partial','missing'].includes(c.status)).map(c => c.id)
      return {attempts,report,gaps}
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
  const fd = openSync(path,'wx',0o600)
  let saved = false
  try {
    const result = await review(request)
    if (!result.report) return result
    writeFileSync(fd, JSON.stringify(result,null,2))
    saved = true
    const {attempts,gaps,report} = result
    return {attempts,gaps,findings:report.findings.length,questions:report.questions.length}
  } finally {
    closeSync(fd)
    if (!saved) rmSync(path,{force:true})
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
    if (patch !== undefined) request.patch = readFileSync(patch,'utf8')
    const result = path === undefined ? await review(request) : await reviewToFile(request,path)
    console.log(JSON.stringify(result,null,2))
    if (result.report === null) process.exitCode = 2
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid JSON in input or settings' : error.message)
    process.exitCode = 1
  }
}
