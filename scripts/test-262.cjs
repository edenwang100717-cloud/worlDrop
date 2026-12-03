const path = require('node:path')
const fs = require('node:fs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const { resolveVersion } = require('../electron/mc/version.cjs')

const mcRoot = path.join(process.env.HOME, 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(process.env.HOME, 'Library/Application Support/worlddrop/worlds/fee81b36-b534-4168-b9c5-ec69d79f8171')
const versionId = fs.readdirSync(path.join(mcRoot, 'versions')).find((v) => v.startsWith('fabric-loader') && v.endsWith('26.2'))
const major = resolveVersion(mcRoot, versionId).javaVersion?.majorVersion
const javaPath = findJava(major)
console.log('version:', versionId, 'java:', javaPath, major)

const { proc } = launch({ mcRoot, gameDir, versionId, javaPath, memoryMB: 3072, quickPlayWorld: null, playerName: 'Player' })
let ok = false
const onData = (b) => {
  const t = b.toString()
  if (!ok && /Sound engine started|Backend library/.test(t)) { ok = true; console.log('>>> 启动成功（到达标题界面）') }
}
proc.stdout.on('data', onData)
proc.stderr.on('data', onData)
proc.on('exit', (c) => { console.log('exit', c, ok ? '' : '（失败）'); process.exit(0) })
setTimeout(() => { console.log(ok ? 'OK' : 'TIMEOUT'); proc.kill() }, 70000)
