import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })
const userData = await app.evaluate(({ app }) => app.getPath('userData'))

const step = async (label, id) => {
  const files = await fs.readdir(path.join(userData, 'worlds', id, 'mods')).catch(() => [])
  console.log(`${label}:`, JSON.stringify(files))
}

const r = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: '丢文件测试', mcVersion: '1.20.1', loader: 'auto' })
  const hits = await window.wd.modrinth.search({ query: 'thermal-expansion', mcVersion: '1.20.1', loader: null, type: 'mod' })
  const hit = hits[0]
  const res = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  return { id: w.id, mods: res.world.mods.map((m) => m.filename), warnings: res.warnings }
})
console.log('返回值:', JSON.stringify(r, null, 1))
await step('addProject 之后', r.id)
await win.waitForTimeout(3000)
await step('等 3 秒后', r.id)
await app.close()
