import { _electron as electron } from 'playwright'
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
win.on('pageerror', e => console.log('[pageerror]', e.message))
await win.waitForSelector('.app', { timeout: 20000 })
await win.click('.omni')
await win.waitForTimeout(400)
await win.fill('.field input', 'sodium')
await win.waitForTimeout(1800)
console.log('锁定态:', await win.locator('.scope-note').innerText())
await win.screenshot({ path: 'shots/scope-locked.png' })

await win.locator('.scope-note button').click()
await win.waitForTimeout(1800)
console.log('全部态:', await win.locator('.scope-note').innerText())
await win.screenshot({ path: 'shots/scope-all.png' })
await app.close()
