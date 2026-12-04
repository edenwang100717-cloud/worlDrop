import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
win.on('pageerror', (e) => console.log('[pageerror]', e.message))
await win.waitForSelector('.app', { timeout: 30000 })
const wid = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: '托盘测试', mcVersion: '26.3', loader: 'fabric' })
  const items = await window.wd.sniff(['/tmp/dummy.jar'])
  await window.wd.worlds.install({ worldId: w.id, items })
  return w.id
})
await win.reload(); await win.waitForSelector('.app', { timeout: 30000 }); await win.waitForTimeout(900)
const card = win.locator('.world:not(.new)').first()
const box = await card.boundingBox()
await win.mouse.move(box.x + box.width - 40, box.y + box.height - 26)
await win.waitForTimeout(700)
console.log('托盘条目数:', await win.locator('.tray-item').count())
// 悬停第一行，点 ✕
const row = win.locator('.tray-item').first()
await row.hover(); await win.waitForTimeout(300)
const rm = row.locator('.tray-remove')
console.log('移除按钮存在:', await rm.count())
await rm.click()
await win.waitForTimeout(500)
const dlg = win.locator('.dialog')
console.log('确认弹窗标题:', await dlg.locator('h3').innerText().catch(() => '(无)'))
console.log('是否含崩溃提示:', (await dlg.innerText().catch(() => '')).includes('崩溃'))
await dlg.locator('.primary').click()
await win.waitForTimeout(900)
console.log('移除后剩余条目:', await win.locator('.tray-item').count())
await win.evaluate((id) => window.wd.worlds.remove(id), wid)
await app.close()
