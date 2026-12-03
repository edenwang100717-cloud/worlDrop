import { _electron as electron } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

// 造两个测试世界，塞点文件
const created = await win.evaluate(async () => {
  const a = await window.wd.worlds.create({ name: '打包测试A', mcVersion: '1.20.1', loader: 'auto' })
  const b = await window.wd.worlds.create({ name: '打包测试B', mcVersion: '1.20.1', loader: 'auto' })
  return [a.id, b.id, await window.wd.worlds.list()]
})
const [idA, idB] = created
const userData = await app.evaluate(({ app }) => app.getPath('userData'))
for (const [id, tag] of [[idA, 'A'], [idB, 'B']]) {
  fs.mkdirSync(path.join(userData, 'worlds', id, 'mods'), { recursive: true })
  fs.writeFileSync(path.join(userData, 'worlds', id, 'mods', `demo-${tag}.jar`), 'x'.repeat(2048))
}
await win.reload()
await win.waitForSelector('.app', { timeout: 20000 })
await win.waitForTimeout(800)

// 1) 空选
await win.click('.pack-fab')
await win.waitForTimeout(700)
console.log('遮罩:', await win.locator('.pack-overlay').count())
await win.click('.pack-start')
await win.waitForTimeout(500)
console.log('空选提示:', await win.locator('.dialog h3').allInnerTexts())
await win.click('.dialog .primary')
await win.waitForTimeout(500)
console.log('关闭后还在打包模式:', await win.locator('.pack-overlay').count())

// 2) 选中两个世界
await win.click('.pack-fab')
await win.waitForTimeout(500)
const cards = win.locator('.world-slot .pack-veil')
console.log('可选卡片数:', await cards.count())
await cards.nth(0).click()
await cards.nth(1).click()
await win.waitForTimeout(300)
console.log('计数:', await win.locator('.pack-count').innerText())
await win.click('.pack-start')
await win.waitForTimeout(800)
console.log('命名弹窗:', await win.locator('.dialog h3').allInnerTexts())
console.log('默认文件名:', await win.locator('.dialog input').inputValue())
const outDir = await win.locator('.dialog-note').innerText()
console.log('保存位置提示:', outDir)
await win.locator('.dialog input').fill('我的整合世界')
await win.click('.dialog .primary')
await win.waitForTimeout(300)
console.log('进度条出现:', await win.locator('.pack-progress').count())
await win.waitForSelector('.pack-path', { timeout: 30000 })
const donePath = await win.locator('.pack-path').innerText()
console.log('完成弹窗路径:', donePath)
console.log('文件存在:', fs.existsSync(donePath), '| 大小:', fs.existsSync(donePath) ? fs.statSync(donePath).size : 0)
await win.screenshot({ path: 'shots/pack-done.png' })
await app.close()

// 检查 zip 内容
const { execSync } = await import('node:child_process')
console.log(execSync(`unzip -l "${donePath}" | head -12`).toString())
