const path = require('node:path')
const fs = require('node:fs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const { resolveVersion } = require('../electron/mc/version.cjs')
const mcRoot = path.join(process.env.HOME, 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(process.env.HOME, 'Library/Application Support/worlddrop/worlds/ad78304a-87a7-42ce-9444-e2b8225ac73f')
const versionId = '1.20.1-forge-47.4.28'
const javaPath = findJava(resolveVersion(mcRoot, versionId).javaVersion?.majorVersion)
const { proc } = launch({ mcRoot, gameDir, versionId, javaPath, memoryMB: 3072, playerName: 'Player' })
let ok = false
const onData = (b) => {
  const t = b.toString()
  if (!ok && /Sound engine started/.test(t)) { ok = true; console.log('>>> 启动成功（含 Thermal 模组）') }
  if (/Missing or unsupported|Missing dependency|Mod loading|Exception|Failed to load/i.test(t)) console.log('  ' + t.split('\n')[0].slice(0, 170))
}
proc.stdout.on('data', onData)
proc.stderr.on('data', onData)
proc.on('exit', (c) => { console.log('exit', c, ok ? '' : '（失败）'); process.exit(0) })
setTimeout(() => { console.log(ok ? 'OK' : 'TIMEOUT'); proc.kill() }, 80000)
