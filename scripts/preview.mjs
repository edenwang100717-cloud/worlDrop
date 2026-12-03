// 只看当前数据长什么样，不改数据
import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs/promises'

const root = path.resolve(import.meta.dirname, '..')
const shots = path.join(root, 'shots')
await fs.mkdir(shots, { recursive: true })
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({ args: ['.'], cwd: root, env })
const win = await app.firstWindow()
win.on('pageerror', (e) => console.log('[pageerror]', e.message))
await win.waitForSelector('.app', { timeout: 20000 })
await win.mouse.move(16, 980)
await win.waitForTimeout(900)
await win.screenshot({ path: path.join(shots, 'light-01-grid.png') })

await win.click('.omni')
await win.waitForSelector('.panel.open')
await win.fill('.field input', 'sodium')
await win.waitForTimeout(1500)
await win.screenshot({ path: path.join(shots, 'light-02-search.png') })

await win.keyboard.press('Escape')
await win.waitForTimeout(500)
await win.click('.world.new')
await win.waitForSelector('.dialog')
await win.fill('.dialog input', '周末生存')
await win.waitForTimeout(300)
await win.screenshot({ path: path.join(shots, 'light-03-dialog.png') })
await win.keyboard.press('Escape')
await win.waitForTimeout(400)
// 拖拽悬停态：派发真实 DragEvent 看"松手加入"长什么样
await win.evaluate(() => {
  const card = document.querySelectorAll('.world')[1]
  const dt = new DataTransfer()
  dt.items.add(new File(['x'], 'sodium.jar', { type: 'application/java-archive' }))
  for (const type of ['dragenter', 'dragover']) {
    card.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
  }
})
await win.waitForTimeout(400)
await win.screenshot({ path: path.join(shots, 'light-04-drop.png') })

await app.close()
console.log('shots written')
