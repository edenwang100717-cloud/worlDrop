import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 30000 })
const wid = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: '托盘测试3', mcVersion: '26.3', loader: 'fabric' })
  const items = await window.wd.sniff(['/tmp/dummy.jar'])
  await window.wd.worlds.install({ worldId: w.id, items })
  return w.id
})
await win.reload(); await win.waitForSelector('.app', { timeout: 30000 }); await win.waitForTimeout(900)
const box = await win.locator('.world:not(.new)').first().boundingBox()
await win.mouse.move(box.x + box.width - 40, box.y + box.height - 26)
await win.waitForTimeout(600)
const rows = await win.locator('.tray-item').count()
const hasBtn = await win.locator('.tray-remove').count()
await win.evaluate(() => document.querySelector('.tray-remove')?.click())
await win.waitForTimeout(500)
const title = await win.locator('.dialog h3').innerText().catch(() => '(无)')
const body = await win.locator('.dialog').innerText().catch(() => '')
console.log(`行数=${rows} 移除按钮=${hasBtn} 弹窗=${title} 含崩溃提示=${body.includes('崩溃')}`)
console.log('弹窗正文:', body.replace(/\n+/g, ' ').slice(0, 90))
await win.evaluate(() => window.wd.worlds.remove(document.querySelector('.world:not(.new)') ? 'x' : 'x')).catch(() => {})
process.exit(0)
