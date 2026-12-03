import { _electron as electron } from 'playwright'
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

// 用一个未定加载器的世界当目标
const w = await win.evaluate(() => window.wd.worlds.create({ name: 'UI测试', mcVersion: '1.20.1', loader: 'auto' }))
await win.reload()
await win.waitForSelector('.world')

await win.click('.omni')
await win.waitForTimeout(500)
await win.fill('.field input', 'lithium')
await win.waitForTimeout(1800)
const target = await win.locator('.into select').inputValue()
await win.locator('.into select').selectOption(w.id)
await win.waitForTimeout(300)
await win.locator('.hit').first().hover()
await win.locator('.hit').first().locator('.add').click()
await win.waitForTimeout(2500)
const toast = await win.locator('.toast').last().innerText().catch(() => '(no toast)')
const loader = await win.evaluate((id) => window.wd.worlds.list().then(l => l.find(x => x.id === id)?.loader), w.id)
console.log(JSON.stringify({ toast, loader }, null, 1))
await win.screenshot({ path: 'shots/add-result.png' })
await app.close()
