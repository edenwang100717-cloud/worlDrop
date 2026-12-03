const path = require('node:path')
const fs = require('node:fs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const mcRoot = path.join(process.env.HOME, 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(process.env.HOME, 'Library/Application Support/worlddrop/worlds/064d3880-caac-453c-b1b9-dcb7d6e0ca08')
const { proc } = launch({ mcRoot, gameDir, versionId: '1.20.1', javaPath: findJava(17), memoryMB: 2048, playerName: 'Player' })
let ok = false
const buf = []
const onData = (b) => {
  const t = b.toString(); buf.push(t)
  if (!ok && /Sound engine started/.test(t)) ok = true
}
proc.stdout.on('data', onData); proc.stderr.on('data', onData)
proc.on('exit', () => {
  const text = buf.join('')
  console.log(ok ? '启动成功' : '启动失败')
  const rm = text.split('\n').filter(l => /ResourceManager|resource pack|pack\.zip/i.test(l))
  console.log(rm.slice(0, 4).join('\n') || '(日志里没有资源包相关行)')
  process.exit(0)
})
setTimeout(() => { proc.kill() }, 70000)
