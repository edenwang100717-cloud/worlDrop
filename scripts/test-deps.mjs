import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'

const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.world', { timeout: 20000 })
await win.evaluate(() => { window.__msgs = []; window.wd.onProgress((p) => window.__msgs.push(p)) })

const card = win.locator('.world', { hasText: '依赖测试' }).first()
await card.hover()
await card.locator('.icon-btn').first().click()

const deadline = Date.now() + 180000
let state = 'timeout'
while (Date.now() < deadline) {
  const m = await win.evaluate(() => window.__msgs.slice())
  if (m.some((x) => x.phase === 'running')) { state = 'running'; break }
  if (m.some((x) => x.phase === 'error')) { state = 'error'; break }
  await win.waitForTimeout(700)
}
const msgs = await win.evaluate(() => window.__msgs.map((m) => `${m.phase}: ${m.message || ''}`))
console.log('结果:', state)
console.log(msgs.filter((m) => !/^(libraries|assets):/.test(m)).slice(-10).join('\n'))

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
const worlds = await fs.readdir(path.join(userData, 'worlds'))
for (const d of worlds) {
  try {
    const text = await fs.readFile(path.join(userData, 'worlds', d, 'logs', 'latest.log'), 'utf8')
    const m = /Loading (\d+) mods?:/.exec(text)
    if (m) {
      console.log(`${d.slice(0, 8)} → ${m[1]} mods`)
      console.log(text.split('\n').filter((l) => /fabric-language-kotlin|Incompatible|Exception/.test(l)).slice(0, 3).join('\n'))
    }
  } catch {}
}

await card.hover()
await card.locator('.icon-btn').first().click().catch(() => {})
await win.waitForTimeout(1500)
await app.close()
