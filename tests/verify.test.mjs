import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../plugins/dev-flow/scripts/verify.mjs', import.meta.url))

function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'dev-flow-verify-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const logPath = join(cwd, 'private log')
  // Run the child as an independent test runner, outside the outer runner's IPC protocol.
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  function run(...command) {
    const child = spawnSync(process.execPath, [entry, '--log', 'private log', '--', ...command], {
      cwd, env, encoding: 'utf8'
    })
    assert.ifError(child.error)
    assert.equal(child.stderr, '')
    assert.ok(child.stdout.length < 1024)
    const result = JSON.parse(child.stdout)
    assert.equal(result.logPath, logPath)
    assert.ok(Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0)
    return { status: child.status, result }
  }
  return { cwd, logPath, run }
}

test('runs literal arguments in the caller’s directory and captures both streams privately', t => {
  const { cwd, logPath, run } = setup(t)
  const args = ['$(touch unexpected)', 'a b', '', '--', '*']
  const { status, result } = run(process.execPath, '-e',
    'console.log(JSON.stringify([process.cwd(), ...process.argv.slice(1)])); console.error("secret")', ...args)
  assert.equal(status, 0)
  assert.equal(result.exitCode, 0)
  assert.equal(result.signal, null)
  assert.equal(result.counts, null)
  assert.equal(statSync(logPath).mode & 0o777, 0o600)
  assert.equal(readFileSync(logPath, 'utf8'), JSON.stringify([cwd, ...args]) + '\nsecret\n')
})

test('preserves a failing exit code and the full large log with a bounded summary', t => {
  const { logPath, run } = setup(t)
  const { status, result } = run(process.execPath, '-e',
    'process.stdout.write("x".repeat(2 ** 22)); console.error("failure"); process.exitCode = 17')
  assert.equal(status, 17)
  assert.equal(result.exitCode, 17)
  assert.equal(result.counts, null)
  assert.equal(readFileSync(logPath, 'utf8'), 'x'.repeat(2 ** 22) + 'failure\n')
})

test('successful verification waits for brief cleanup after wrapper exit', t => {
  const { cwd, run } = setup(t)
  const { status, result } = run('sh', '-c', '(sleep 0.3 && echo done > cleanup) & exit 0')
  assert.equal(status, 0, JSON.stringify(result))
  assert.equal(readFileSync(join(cwd, 'cleanup'), 'utf8'), 'done\n')
})

test('failed verification preserves exit code 3 after brief cleanup', t => {
  const { status, result } = setup(t).run('sh', '-c', 'sleep 0.3 & exit 3')
  assert.equal(status, 3, JSON.stringify(result))
  assert.equal(result.exitCode, 3)
})

test('failed Node tests retain their counts after brief cleanup', t => {
  const { cwd, run } = setup(t)
  writeFileSync(join(cwd, 'sample.test.mjs'), `
    import test from 'node:test'
    import { spawn } from 'node:child_process'
    test('fail', () => {
      spawn('sleep', ['0.5'], { stdio: 'ignore' }).unref()
      throw new Error('expected failure')
    })
  `)
  const { status, result } = run(process.execPath, '--test', 'sample.test.mjs')
  assert.equal(status, 1)
  assert.equal(result.exitCode, 1)
  assert.deepEqual(result.counts, { tests: 1, pass: 0, fail: 1, cancelled: 0, skipped: 0, todo: 0 })
})

for (const code of [0, 3]) test(`cancellation during verification cleanup overrides exit ${code}`, async t => {
  const { cwd, logPath } = setup(t)
  // In a POSIX subshell $$ still identifies the wrapper.
  const script = `(while kill -0 $$ 2>/dev/null; do sleep 0.01; done; echo $$; exec sleep 3) & exit ${code}`
  const worker = spawn(process.execPath, [entry, '--log', logPath, '--', 'sh', '-c', script], { cwd })
  const done = once(worker, 'close')
  let output = ''
  worker.stdout.on('data', data => { output += data })
  for (let i=0; i<150 && !statSync(logPath, { throwIfNoEntry: false })?.size; i++)
    await new Promise(resolve => setTimeout(resolve, 10))
  const pid = Number(readFileSync(logPath, 'utf8'))
  assert.ok(Number.isSafeInteger(pid) && pid > 1)
  worker.kill('SIGTERM')
  const [status] = await done
  assert.equal(status, 143)
  assert.equal(JSON.parse(output).signal, 'SIGTERM')
  assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' })
})

test('verification fails when a descendant outlives the cleanup grace', t => {
  const { status, result } = setup(t).run('sh', '-c', 'sleep 3 & exit 0')
  assert.equal(status, 1)
  assert.equal(result.error, 'OUTLIVED_WRAPPER')
})

test('reads Node spec counts before long failure details', t => {
  const { cwd, run } = setup(t)
  writeFileSync(join(cwd, 'sample.test.mjs'), `
    import test from 'node:test'
    test('pass', () => {})
    test('fail', () => { throw new Error('x'.repeat(12000)) })
  `)
  const { status, result } = run(process.execPath, '--test', '--test-reporter=spec', 'sample.test.mjs')
  assert.equal(status, 1)
  assert.equal(result.exitCode, 1)
  assert.deepEqual(result.counts, { tests: 2, pass: 1, fail: 1, cancelled: 0, skipped: 0, todo: 0 })
})

test('reports consistent Node test counts even when a test fails', t => {
  const { cwd, run } = setup(t)
  writeFileSync(join(cwd, 'sample.test.mjs'), `
    import test from 'node:test'
    test('pass', () => {})
    test('fail', () => { throw new Error('private') })
    test.skip('skip', () => {})
  `)
  const { status, result } = run(process.execPath, '--test', '--test-reporter=tap', 'sample.test.mjs')
  assert.equal(status, 1)
  assert.equal(result.exitCode, 1)
  assert.deepEqual(result.counts, { tests: 3, pass: 1, fail: 1, cancelled: 0, skipped: 1, todo: 0 })
})

test('reads default Node test counts and ignores similar output from other commands', t => {
  const { cwd, run } = setup(t)
  writeFileSync(join(cwd, 'sample.test.mjs'), "import test from 'node:test'; test('pass', () => {})")
  const { status, result } = run(process.execPath, '--test', 'sample.test.mjs')
  assert.equal(status, 0)
  assert.deepEqual(result.counts, { tests: 1, pass: 1, fail: 0, cancelled: 0, skipped: 0, todo: 0 })
  const output = readFileSync(result.logPath, 'utf8')
  assert.equal(setup(t).run(process.execPath, '-e', 'process.stdout.write(process.argv[1])', output).result.counts, null)
})

test('rejects an existing log before starting the command', t => {
  const { logPath, run } = setup(t)
  writeFileSync(logPath, 'previous')
  const { status, result } = run(process.execPath, '-e', 'console.log("new")')
  assert.equal(status, 1)
  assert.equal(result.error, 'EEXIST')
  assert.equal(result.exitCode, null)
  assert.equal(readFileSync(logPath, 'utf8'), 'previous')
})

test('reports launch errors and signal termination as failures', t => {
  const missing = setup(t).run('./missing')
  assert.equal(missing.status, 1)
  assert.equal(missing.result.error, 'ENOENT')
  assert.equal(missing.result.exitCode, null)
  const killed = setup(t).run(process.execPath, '-e', 'process.kill(process.pid, "SIGTERM")')
  assert.equal(killed.status, 143)
  assert.equal(killed.result.signal, 'SIGTERM')
  assert.equal(killed.result.exitCode, null)
})

test('forwards cancellation and reports failure even when the command exits cleanly', async t => {
  const { cwd, logPath } = setup(t)
  const fixture = `
    process.on('SIGTERM', () => { console.log('stopped'); process.exit(0) })
    console.log('ready')
    setInterval(() => {}, 1000)
  `
  const child = spawn(process.execPath, [entry, '--log', logPath, '--', process.execPath, '-e', fixture], { cwd })
  const closed = once(child, 'close')
  let output = ''
  child.stdout.on('data', data => { output += data })
  const timer = setTimeout(() => child.kill('SIGTERM'), 5000)
  t.after(() => clearTimeout(timer))
  while (child.exitCode === null && child.signalCode === null) {
    if (statSync(logPath, { throwIfNoEntry: false })?.size) {
      child.kill('SIGTERM')
      break
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  const [status] = await closed
  assert.equal(status, 143)
  assert.equal(JSON.parse(output).signal, 'SIGTERM')
  assert.equal(readFileSync(logPath, 'utf8'), 'ready\nstopped\n')
})

test('cancelling a shell wrapper stops its delayed child before returning',async t=>{
  const {cwd,logPath}=setup(t)
  const worker=spawn(process.execPath,[entry,'--log',logPath,'--','sh','-c',
    '(sleep 0.45 && echo written > late) & echo ready; wait'],{cwd})
  const done=once(worker,'close')
  for (let i=0;i<150 && !statSync(logPath,{throwIfNoEntry:false})?.size;i++)
    await new Promise(resolve=>setTimeout(resolve,10))
  assert.ok(statSync(logPath).size)
  worker.kill('SIGTERM')
  const [status]=await done
  assert.notEqual(status,0)
  await new Promise(resolve=>setTimeout(resolve,500))
  assert.equal(statSync(join(cwd,'late'),{throwIfNoEntry:false}),undefined)
})
