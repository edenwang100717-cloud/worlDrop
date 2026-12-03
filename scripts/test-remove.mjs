import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
win.on('pageerror', (e) => console.log('[pageerror]', e.message))
await win.waitForSelector('.app', { timeout: 20000 })

const world = await win.evaluate(async () => {
  const w = await window.wd.worlds.create({ name: '移除测试', mcVersion: '1.20.1', loader: 'auto' })
  for (const slug of ['sodium', 'lithium']) {
    const hits = await window.wd.modrinth.search({ query: slug, mcVersion: '1.20.1', loader: null, type: 'mod' })
    const hit = hits.find((h) => h.slug === slug) || hits[0]
    await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  }
  return w.id
})
await win.reload()
await win.waitForSelector('.world', { timeout: 15000 })

const card = win.locator('.world', { hasText: '移除测试' }).first()
await card.hover()
await win.waitForTimeout(300)
const chips = card.locator('.chips')
await chips.hover()
await win.waitForTimeout(400)
console.log('托盘条目:', await win.locator('.tray-item').count())
await win.screenshot({ path: 'shots/tray.png' })

// 触发 dragstart，看垃圾桶出不出来
await win.evaluate(() => {
  const item = document.querySelector('.tray-item')
  const dt = new DataTransfer()
  item.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
})
await win.waitForTimeout(400)
console.log('垃圾桶:', await win.locator('.trash-zone').count())
await win.screenshot({ path: 'shots/trash.png' })

// 拖进去
const before = await win.evaluate((id) => window.wd.worlds.list().then((ws) => ws.find((w) => w.id === id).mods.length), world)
await win.evaluate(() => {
  const trash = document.querySelector('.trash-zone')
  const dt = new DataTransfer()
  trash.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
  trash.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
})
await win.waitForTimeout(1500)
const after = await win.evaluate((id) => window.wd.worlds.list().then((ws) => ws.find((w) => w.id === id).mods.length), world)
console.log(`模组数: ${before} → ${after}`)
console.log('提示:', await win.locator('.toast').last().innerText().catch(() => '(无)'))
await win.screenshot({ path: 'shots/trash-after.png' })
await app.close()
