import { spawn } from 'node:child_process'
import { closeSync, ftruncateSync, openSync, rmSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// All rounds of one run share a private directory. Even a partial marker
// (e.g. SIGKILL during launch) blocks resumption until manually reconciled.
export function reserveRun(reportPath) {
  const path = join(dirname(reportPath),'.review-active.json')
  const fd = openSync(path,'wx',0o600)
  let pending = false
  return {
    record(company,groupId) {
      pending = true
      const data = JSON.stringify({adapterPid:process.pid,groupId,company})
      const written = writeSync(fd,data,0)
      if (written !== data.length) throw Error('Incomplete reviewer identity')
      ftruncateSync(fd,written)
    },
    stopped() { pending = false },
    get pending() { return pending },
    release() {
      closeSync(fd)
      if (!pending) rmSync(path)
    }
  }
}

// A wrapper can exit and close all pipes while its workload is still active.
// A successful kill request alone also does not establish group termination.
export function groupGone(pid) {
  if (!pid) return true
  try { process.kill(-pid,0) }
  catch (error) { return error.code === 'ESRCH' }
  return false
}

export async function waitForGroup(pid, interrupted = () => false) {
  const deadline = performance.now() + 1000
  while (!groupGone(pid)) {
    if (interrupted() || performance.now() >= deadline) return false
    await wait(25)
  }
  return true
}

export function runReviewer(company,args,{cwd,env,input,timeout,reservation}) {
  return new Promise((resolve,reject) => {
    const child = spawn(company,args,{cwd,env,detached:true})
    let stdout = '', stderr = '', failure, cancelled, closed, poll, deadline, finished
    const signals = ['SIGINT','SIGTERM','SIGHUP']
    const timer = setTimeout(() => stop('ETIMEDOUT'),timeout)
    function finish(confirmed) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      clearTimeout(deadline)
      clearInterval(poll)
      for (const signal of signals) process.off(signal,cancel)
      if (!confirmed) {
        child.unref()
        for (const stream of child.stdio) stream.destroy()
        return reject(new DOMException('Reviewer stop unconfirmed. Resend withheld.','AbortError'))
      }
      reservation?.stopped()
      if (cancelled) return reject(new DOMException(cancelled,'AbortError'))
      if (failure) return reject(Error(failure))
      resolve({...closed,stdout,stderr})
    }
    function stop(reason) {
      if (finished) return
      failure ??= reason
      if (deadline || !child.pid) return
      try { process.kill(-child.pid,'SIGKILL') }
      catch { /* Only the subsequent group probe can confirm termination. */ }
      poll = setInterval(() => {
        if (closed && groupGone(child.pid)) finish(true)
      },25)
      deadline = setTimeout(() => finish(false),1000)
    }
    function cancel() {
      cancelled = 'Review cancelled'
      stop(cancelled)
    }
    for (const signal of signals) process.on(signal,cancel)
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (stdout.length + chunk.length > 8*1024*1024) stop('Output too large')
      else stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr = (stderr + chunk).slice(-8192)
    })
    child.on('error', error => stop(error.code || 'Failed to launch CLI'))
    // A descendant may keep the pipes open, so start the grace period at exit.
    child.once('exit', async code => {
      if (failure || groupGone(child.pid)) return
      // Stop descendants immediately but let invoke classify the CLI's own failure.
      if (code !== 0) return stop()
      if (await waitForGroup(child.pid, () => failure || finished)) {
        if (closed) finish(true)
      } else stop('Reviewer group outlived CLI')
    })
    child.once('close', (code,signal) => {
      closed = {code,signal}
      if (groupGone(child.pid)) finish(true)
    })
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') stop(error.code) })
    if (!child.pid) return
    try { reservation?.record(company,child.pid) }
    catch {
      cancelled = 'Cannot record reviewer identity'
      return stop(cancelled)
    }
    child.stdin.end(input)
  })
}
