const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const { resolveVersion } = require('../electron/mc/version.cjs')

const mcRoot = path.join(os.homedir(), 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(os.homedir(), 'Library/Application Support/worlddrop/worlds',
  '0c5f9e59-ad5d-449a-ae9f-ff99cc1504e7')
const versionId = fs.readdirSync(path.join(mcRoot, 'versions')).find((v) => v.startsWith('fabric-loader'))
const javaPath = findJava(17)
console.log('version:', versionId, '\njava:', javaPath)

const { proc } = launch({ mcRoot, gameDir, versionId, javaPath, memoryMB: 2048, playerName: 'Player' })
let seen = false
const onData = (b) => {
  const t = b.toString()
  if (!seen && /Loading \d+ mods:/.test(t)) {
    seen = true
    const block = t.slice(t.indexOf('Loading')).split('\n').slice(0, 12).join('\n')
    console.log('--- mods block ---\n' + block)
  }
}
proc.stdout.on('data', onData)
proc.stderr.on('data', onData)
proc.on('exit', (c) => {
  console.log('exit', c)
  const log = path.join(gameDir, 'logs', 'latest.log')
  const text = fs.readFileSync(log, 'utf8')
  console.log('--- thermal 相关行 ---')
  text.split('\n').filter((l) => /thermal|Ignoring|does not|invalid|skipp/i.test(l)).slice(0, 8).forEach((l) => console.log('  ' + l.slice(0, 180)))
  console.log('--- 是否有 mods 计数 ---')
  const m = /Loading (\d+) mods:/.exec(text)
  console.log(m ? m[0] : 'no match')
  process.exit(0)
})
setTimeout(() => { console.log('timeout, killing'); proc.kill() }, 60000)
