const path = require('node:path')
const fs = require('node:fs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const { resolveVersion } = require('../electron/mc/version.cjs')

const mcRoot = path.join(process.env.HOME, 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(mcRoot, '../worlds/forge-test')
const versionId = fs.readdirSync(path.join(mcRoot, 'versions')).find((v) => v.includes('forge-'))
fs.mkdirSync(path.join(gameDir, 'mods'), { recursive: true })

const major = resolveVersion(mcRoot, versionId).javaVersion?.majorVersion
const javaPath = findJava(major)
console.log('version:', versionId, '| java:', major, javaPath)

const { proc, argv } = launch({ mcRoot, gameDir, versionId, javaPath, memoryMB: 3072, playerName: 'Player' })
console.log('args:', argv.length, '| 含 module path:', argv.includes('-p'))
let ok = false
const onData = (b) => {
  const t = b.toString()
  if (!ok && /Sound engine started/.test(t)) { ok = true; console.log('>>> 启动成功') }
  if (/Exception|Error|Caused by/.test(t)) console.log('  ' + t.split('\n')[0].slice(0, 160))
}
proc.stdout.on('data', onData)
proc.stderr.on('data', onData)
proc.on('exit', (c) => { console.log('exit', c, ok ? '' : '（失败）'); process.exit(0) })
setTimeout(() => { console.log(ok ? 'OK' : 'TIMEOUT'); proc.kill() }, 90000)
