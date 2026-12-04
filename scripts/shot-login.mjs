import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 30000 })
await win.waitForTimeout(700)
await win.evaluate(() => window.wd.auth.start().catch(() => {}))
await win.waitForTimeout(7000)
const shot = await app.evaluate(async ({ BrowserWindow }) => {
  const target = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('file:'))
  if (!target) return null
  const img = await target.webContents.capturePage()
  return { png: img.toPNG().toString('base64'), url: target.webContents.getURL().slice(0, 90) }
})
if (shot) {
  const fs = await import('node:fs')
  fs.writeFileSync('shots/embedded-login.png', Buffer.from(shot.png, 'base64'))
  console.log('窗口 URL:', shot.url)
  console.log('已截图')
}
await app.close()
