// pnpm 默认不跑 postinstall，Electron 二进制可能缺席。缺了就从未解压的缓存恢复。
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const bin = path.join(root, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
const zip = path.join(root, '.cache/electron.zip')

if (fs.existsSync(bin)) process.exit(0)
if (!fs.existsSync(zip)) {
  console.error('[electron] 缺少 node_modules/electron/dist 和 .cache/electron.zip')
  console.error('[electron] 请运行: node node_modules/electron/install.js  或者手动解压对应平台包')
  process.exit(1)
}
fs.mkdirSync(path.join(root, 'node_modules/electron/dist'), { recursive: true })
execFileSync('ditto', ['-x', '-k', zip, path.join(root, 'node_modules/electron/dist')])
fs.writeFileSync(path.join(root, 'node_modules/electron/path.txt'), 'Electron.app/Contents/MacOS/Electron')
console.log('[electron] restored from cache')
