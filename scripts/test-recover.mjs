import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })
const userData = await app.evaluate(({ app }) => app.getPath('userData'))

const out = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: '回退测试', mcVersion: '1.20.1', loader: 'auto' })
  const hits = await window.wd.modrinth.search({ query: 'sodium', mcVersion: '1.20.1', loader: null, type: 'mod' })
  const hit = hits.find((h) => h.slug === 'sodium') || hits[0]
  const r = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  return { id: w.id, mods: r.world.mods.map((m) => m.filename), changesets: r.world.changesets?.length }
})
console.log('装完:', JSON.stringify(out))

const dir = path.join(userData, 'worlds', out.id, 'mods')
console.log('落盘:', await fs.readdir(dir))

const res = await win.evaluate(async (id) => {
  const w = (await window.wd.worlds.list()).find((x) => x.id === id)
  return window.wd.worlds.recover({ worldId: id, files: w.mods.map((m) => `mods/${m.filename}`) })
}, out.id)
console.log('禁用后文件:', await fs.readdir(dir))
console.log('记录 enabled:', res.world.mods.map((m) => `${m.filename}:${m.enabled}`))
await app.close()
