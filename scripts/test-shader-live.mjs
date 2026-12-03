import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import path from 'node:path'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.world', { timeout: 20000 })
await win.evaluate(() => { window.__m = []; window.wd.onProgress((p) => window.__m.push(p)) })

const card = win.locator('.world', { hasText: '光影测试' }).first()
await card.hover()
await card.locator('.icon-btn').first().click()

const deadline = Date.now() + 180000
let state = 'timeout'
while (Date.now() < deadline) {
  const m = await win.evaluate(() => window.__m.slice())
  if (m.some((x) => x.phase === 'running')) { state = 'running'; break }
  if (m.some((x) => x.phase === 'error')) { state = 'error'; console.log(m.at(-1).message); break }
  await win.waitForTimeout(800)
}
console.log('启动结果:', state)

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
const worlds = await fs.readdir(path.join(userData, 'worlds'))
for (const d of worlds) {
  try {
    const text = await fs.readFile(path.join(userData, 'worlds', d, 'logs', 'latest.log'), 'utf8')
    if (!text.includes('Iris')) continue
    const lines = text.split('\n').filter((l) => /iris|shader|Complementary/i.test(l)).slice(0, 8)
    console.log(`--- ${d.slice(0, 8)} ---\n` + lines.join('\n'))
    const props = await fs.readFile(path.join(userData, 'worlds', d, 'config', 'iris.properties'), 'utf8').catch(() => '(no file)')
    console.log('iris.properties:', JSON.stringify(props))
  } catch {}
}

await card.hover()
await card.locator('.icon-btn').first().click().catch(() => {})
await win.waitForTimeout(1200)
await app.close()
