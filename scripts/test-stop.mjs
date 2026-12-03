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
const log = (...a) => console.log('[test]', ...a)
await win.waitForSelector('.world', { timeout: 20000 })

const card = win.locator('.world', { hasText: '暮色农场' }).first()
await card.hover()
await card.locator('.icon-btn').first().click()
log('点击启动')

// 抓一张下载/准备阶段的图
await win.waitForTimeout(900)
await win.screenshot({ path: path.join(shots, 'launch-01-progress.png') })

let running = false
const deadline = Date.now() + 150000
while (Date.now() < deadline) {
  if ((await win.locator('.live').count()) > 0) { running = true; break }
  await win.waitForTimeout(800)
}
log(running ? '运行中 ✓' : '超时 ✗')
await card.hover()
await win.waitForTimeout(400)
await win.screenshot({ path: path.join(shots, 'launch-02-running.png') })

// 点停止
await card.locator('.icon-btn').first().click({ timeout: 15000 })
log('点击停止')
const gone = await win.locator('.live').count() === 0
log(gone ? '已退出 ✓' : '仍在运行 ✗')
await win.waitForTimeout(800)
await win.screenshot({ path: path.join(shots, 'launch-03-stopped.png') })
await app.close()
