import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

const created = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: 'Forge测试', mcVersion: '1.20.1', loader: 'auto' })
  const hits = await window.wd.modrinth.search({ query: 'thermal-expansion', mcVersion: '1.20.1', loader: null, type: 'mod' })
  const hit = hits[0]
  const r = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  return { id: w.id, loader: r.world.loader, mods: r.world.mods.map(m => m.title), warnings: r.warnings }
})
console.log('世界:', JSON.stringify(created))

await win.reload()
await win.waitForSelector('.world')
await win.evaluate(() => { window.__m = []; window.wd.onProgress((p) => window.__m.push(p)) })
const card = win.locator('.world', { hasText: 'Forge测试' }).first()
await card.hover()
await card.locator('.icon-btn').first().click()

const deadline = Date.now() + 240000
let state = 'timeout'
while (Date.now() < deadline) {
  const m = await win.evaluate(() => window.__m.slice())
  if (m.some((x) => x.phase === 'running')) { state = 'running'; break }
  if (m.some((x) => x.phase === 'error')) { state = 'error'; console.log('错误:', m.at(-1).message); break }
  await win.waitForTimeout(900)
}
console.log('启动:', state)

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
try {
  const text = await fs.readFile(path.join(userData, 'worlds', created.id, 'logs', 'latest.log'), 'utf8')
  const m = /Loading (\d+) mods?:/.exec(text)
  console.log('日志:', m ? m[0] : '(无)')
  console.log(text.split('\n').filter(l => /Forge|thermal/i.test(l)).slice(0, 4).join('\n'))
} catch (e) { console.log('读日志失败', e.message) }

await card.hover()
await card.locator('.icon-btn').first().click().catch(() => {})
await win.waitForTimeout(1500)
await app.close()
