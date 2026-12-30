import { groupGone } from './lifecycle.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { constants } from 'node:os'
import { basename, resolve } from 'node:path'

async function testCounts(log) {
  const { size } = await log.stat()
  const length = Math.min(size, 4096)
  const tail = Buffer.alloc(length)
  await log.read(tail, 0, length, size - length)
  const lines = tail.toString().replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split(/\r?\n/)
  const fields = ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo', 'duration_ms']
  const summary = lines.slice(-fields.length)
  if (summary.length !== fields.length) return null

  const prefix = summary[0].startsWith('# ') ? '# ' : 'ℹ '
  const counts = {}
  for (const [index, field] of fields.entries()) {
    const label = prefix + field + ' '
    const line = summary[index]
    if (!line.startsWith(label)) return null
    const value = line.slice(label.length)
    if (field === 'duration_ms') {
      if (!/^\d+(\.\d+)?$/.test(value)) return null
    } else {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return null
      if (field !== 'suites') counts[field] = Number(value)
    }
  }
  const { tests, pass, fail, cancelled, skipped, todo } = counts
  return tests === pass + fail + cancelled + skipped + todo ? counts : null
}

async function run(command, args, log) {
  const child = spawn(command, args, { detached: true, stdio: ['ignore', log.fd, log.fd] })
  let cancelled
  let timer
  function signalGroup(signal) {
    if (!child.pid) return
    try { process.kill(-child.pid, signal) }
    catch { /* A probe after close determines whether it stopped. */ }
  }
  function cancel(signal) {
    if (cancelled) return
    cancelled = signal
    signalGroup(signal)
    timer = setTimeout(() => signalGroup('SIGKILL'), 2000)
  }
  process.on('SIGHUP', cancel)
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  try {
    const [exitCode, signal] = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve([code, signal]))
    })
    if (!groupGone(child.pid)) {
      signalGroup('SIGKILL')
      for (let i=0; i<40 && !groupGone(child.pid); i++) await wait(25)
      if (!groupGone(child.pid)) throw Object.assign(new Error(), {code:'STOP_UNCONFIRMED'})
      if (!cancelled) throw Object.assign(new Error(), {code:'OUTLIVED_WRAPPER'})
    }
    if (cancelled) return { exitCode: null, signal: cancelled }
    return { exitCode, signal }
  } finally {
    clearTimeout(timer)
    process.off('SIGHUP', cancel)
    process.off('SIGINT', cancel)
    process.off('SIGTERM', cancel)
  }
}

const [flag, file, separator, command, ...args] = process.argv.slice(2)
const start = performance.now()
const result = { exitCode: null, signal: null, logPath: file ? resolve(file) : null, counts: null }
try {
  if (flag !== '--log' || !file || separator !== '--' || !command) {
    throw Object.assign(new Error('Invalid arguments'), { code: 'USAGE' })
  }
  const log = await open(result.logPath, 'wx+', 0o600)
  try {
    Object.assign(result, await run(command, args, log))
    if (result.exitCode !== null && basename(command) === 'node' && args.includes('--test')) {
      result.counts = await testCounts(log)
    }
  } finally {
    await log.close()
  }
  process.exitCode = result.exitCode ?? 128 + constants.signals[result.signal]
} catch (error) {
  result.error = error.code ?? 'VERIFY_FAILED'
  process.exitCode = 1
}
result.elapsedMs = Math.round(performance.now() - start)
console.log(JSON.stringify(result))
