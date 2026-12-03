import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.world', { timeout: 20000 })
const userData = await app.evaluate(({ app }) => app.getPath('userData'))
const packPath = path.join(process.cwd(), '.cache/pack.zip')

const out = await win.evaluate(async ({ packPath }) => {
  const w = await window.wd.worlds.create({ name: '资源包测试', mcVersion: '1.20.1', loader: 'auto' })
  const items = await window.wd.sniff([packPath])
  const res = await window.wd.worlds.install({ worldId: w.id, items })
  return { id: w.id, kinds: items.map(i => i.kind), packs: res.world.resourcepacks.map(p => p.filename), warnings: res.warnings }
}, { packPath })
console.log(JSON.stringify(out, null, 1))

const opt = await fs.readFile(path.join(userData, 'worlds', out.id, 'options.txt'), 'utf8').catch(() => '(no options.txt)')
console.log('options.txt:', JSON.stringify(opt))
await app.close()
