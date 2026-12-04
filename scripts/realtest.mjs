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
  const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().startsWith('file:'))
  if (!w) return { url: '(没有登录窗口)' }
  const text = await w.webContents.executeJavaScript('document.body.innerText').catch(() => '')
  return { url: w.webContents.getURL().slice(0, 70), text: text.replace(/\s+/g, ' ').slice(0, 120) }
})
console.log(JSON.stringify(info, null, 1))
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => { if (!w.webContents.getURL().startsWith('file:')) w.close() }))
await app.close()
