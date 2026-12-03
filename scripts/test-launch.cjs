// 脱离 Electron 单独验证：装原版 → 装 Fabric → 拼参数 → 起进程
const path = require('node:path')
const os = require('node:os')
const { installVersion } = require('../electron/mc/install.cjs')
const { installFabric } = require('../electron/mc/fabric.cjs')
const { launch } = require('../electron/mc/launch.cjs')
const { findJava } = require('../electron/mc/java.cjs')
const { resolveVersion } = require('../electron/mc/version.cjs')
const fs = require('node:fs')

const mcRoot = path.join(os.homedir(), 'Library/Application Support/worlddrop/mc')
const gameDir = path.join(os.homedir(), 'Library/Application Support/worlddrop/worlds', process.argv[3] || 'test-game')
const VERSION = process.argv[2] || '1.20.1'

const t0 = Date.now()
let last = 0
const tick = (p) => {
  const now = Date.now()
  if (p.done !== undefined && p.total) {
    if (now - last < 900 && p.done !== p.total) return
    last = now
    console.log(`  [${p.phase}] ${p.done}/${p.total} ${p.message || ''}`)
  } else if (p.message) {
    console.log(`  [${p.phase}] ${p.message} (+${((now - t0) / 1000).toFixed(1)}s)`)
  }
}

;(async () => {
  console.log('mcRoot:', mcRoot)
  await installVersion(mcRoot, VERSION, tick)
  console.log('vanilla ok', ((Date.now() - t0) / 1000).toFixed(1) + 's')

  const fabric = await installFabric(mcRoot, VERSION, tick)
  console.log('fabric ok:', fabric.id, ((Date.now() - t0) / 1000).toFixed(1) + 's')

  const resolved = resolveVersion(mcRoot, fabric.id)
  const javaPath = findJava(resolved.javaVersion?.majorVersion)
  console.log('java:', javaPath, 'needs', resolved.javaVersion?.majorVersion, 'libs', resolved.libraries.length)

  fs.mkdirSync(path.join(gameDir, 'mods'), { recursive: true })
  const { proc, argv } = launch({ mcRoot, gameDir, versionId: fabric.id, javaPath, memoryMB: 2048, playerName: 'Player' })
  console.log('spawned pid', proc.pid, 'args', argv.length)

  let hit = false
  const onData = (b) => {
    const t = b.toString()
    if (!hit && /Sound engine started/.test(t)) { hit = true; console.log('>>> SOUND ENGINE STARTED — 进到标题界面了') }
    if (/Setting user|Backend library|Exception|Error/.test(t)) process.stdout.write('  ' + t.split('\n')[0].slice(0, 160) + '\n')
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)
  proc.on('exit', (c) => { console.log('exit', c, 'after', ((Date.now() - t0) / 1000).toFixed(1) + 's'); process.exit(c ? 1 : 0) })

  setTimeout(() => { console.log(hit ? 'OK — reached menu' : 'TIMEOUT — no sound engine marker'); proc.kill() }, 90000)
})()
