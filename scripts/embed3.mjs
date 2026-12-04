import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 30000 })
await win.waitForTimeout(700)
await win.evaluate(() => window.wd.auth.start().catch(() => {}))
await win.waitForTimeout(6000)
const info = await app.evaluate(async ({ BrowserWindow }) => {
  const out = []
  for (const w of BrowserWindow.getAllWindows()) {
    const url = w.webContents.getURL()
    if (url.startsWith('file:')) continue
    const text = await w.webContents.executeJavaScript('document.body.innerText').catch(() => '')
    out.push({ url: url.slice(0, 60), text: text.replace(/\s+/g, ' ').slice(0, 180) })
  }
  return out
})
console.log(JSON.stringify(info, null, 1))
await app.close()
