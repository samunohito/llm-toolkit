// Real local installs, no model invocation or user configuration.
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('../', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'dev-flow-'))
const id = 'dev-flow@llm-toolkit'
const names = ['run','plan-change','tdd-change','review-change','resolve-review']
const env = { PATH: process.env.PATH, HOME: home, CODEX_HOME: join(home,'codex'),
  CLAUDE_CONFIG_DIR: join(home,'claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',
  XDG_CONFIG_HOME: join(home,'config'), XDG_CACHE_HOME: join(home,'cache') }
mkdirSync(env.CODEX_HOME)
function run(cli, ...args) {
  return execFileSync(cli, ['plugin', ...args], {cwd: home, env, encoding:'utf8',timeout:30000})
}
async function checkCodexSkills() {
  const server = spawn('codex',['app-server'],{cwd:home,env,timeout:15000,stdio:['pipe','pipe','ignore']})
  const send = message => server.stdin.write(JSON.stringify(message)+'\n')
  try {
    send({method:'initialize',id:1,params:{clientInfo:{name:'llm_toolkit_tests',version:'0.1.0'}}})
    for await (const line of createInterface({input:server.stdout})) {
      const message = JSON.parse(line)
      if (message.id === 1) {
        send({method:'initialized',params:{}})
        send({method:'skills/list',id:2,params:{cwds:[home],forceReload:true}})
      } else if (message.id === 2) {
        const enabled = message.result.data[0].skills.filter(s=>s.enabled).map(s=>s.name)
        for (const name of names) assert.ok(enabled.includes('dev-flow:'+name),enabled.join(', '))
        return
      }
    }
    assert.fail('Codex closed before reporting installed skills')
  } finally {
    server.stdin.end()
    server.kill()
  }
}
try {
  run('claude','validate','--strict',join(root,'.claude-plugin/marketplace.json'))
  run('claude','validate','--strict',join(root,'plugins/dev-flow'))
  for (const cli of ['claude','codex']) {
    run(cli, 'marketplace','add', root)
    const added = cli === 'claude' ? run(cli, 'install', id) : JSON.parse(run(cli, 'add', id, '--json'))
    const list = JSON.parse(run(cli, 'list','--json'))
    const installed = cli === 'claude' ? list : list.installed
    const plugin = installed.find(p => (p.pluginId ?? p.id) === id)
    assert.ok(plugin?.enabled, JSON.stringify(list))
    const dir = plugin.installPath ?? plugin.installedPath ?? added.installedPath
    assert.ok(dir.startsWith(home))
    for (const name of names)
      assert.ok(existsSync(join(dir,'skills',name,'SKILL.md')), name)
    const workflow=join(dir,'scripts','workflow.mjs')
    const plan=JSON.parse(execFileSync(process.execPath,[workflow,'route'],{
      cwd:home,env,input:JSON.stringify({difficulty:'low',risk:'high',clear:true})
    }))
    assert.equal(plan.route,'normal')
    assert.equal(plan.review,'high')
    assert.equal(plan.resolve,'high')
    for (const name of ['review','normalize','lifecycle','verify'])
      assert.ok(existsSync(join(dir,'scripts',name+'.mjs')),name)
    const routes = JSON.parse(execFileSync(process.execPath,[join(dir,'scripts','models.mjs')],{cwd:home,env}))
    assert.ok(routes[cli].plan.model)
    if (cli === 'codex') await checkCodexSkills()
    console.log(cli, id, readdirSync(join(dir,'skills')))
  }
} finally {
  rmSync(home, {force:true,recursive:true})
}
