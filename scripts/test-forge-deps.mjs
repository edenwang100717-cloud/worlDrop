import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.world', { timeout: 20000 })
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
const mods = await win.evaluate(() => window.wd.worlds.list().then(ws => ws.find(w => w.name === 'Forge测试')?.mods.map(m => m.title)))
console.log('模组:', JSON.stringify(mods))
await card.hover()
await card.locator('.icon-btn').first().click().catch(() => {})
await win.waitForTimeout(1500)
await app.close()
