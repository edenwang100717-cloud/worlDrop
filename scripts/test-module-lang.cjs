/**
 * 模块语言联动：worlDrop 英文 → skinDrop 模块英文
 */
const { _electron: electron } = require('playwright')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const ROOT = path.join(__dirname, '..')
const MODULE = path.join(ROOT, 'skindrop', 'module')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-lang-'))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    onboarded: true, lang: 'en', playerName: 'LangTest', memoryMB: 4096,
  }))
  const env = { ...process.env, WORLDROP_USER_DATA: data }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: [ROOT], env })
  const page = await app.firstWindow()
  await page.waitForSelector('.world.new', { timeout: 30000 })
  await page.evaluate((p) => window.wd.modules.install({ path: p }), MODULE)
  await page.reload()
  await page.waitForSelector('.app-logo.mod', { timeout: 30000 })
  await page.mouse.move(700, 500)
  await page.mouse.wheel(140, 0)
  await page.waitForSelector('.workspace.module-open')
  await sleep(1600)
  const frame = page.frames().find((f) => f.url().startsWith('wdmod://'))
  assert.ok(frame, '模块 iframe 应加载')
  const clean = async (label) => {
    const text = await frame.locator('body').innerText()
    const zh = text.match(/[\u4e00-\u9fa5]+/g) || []
    assert.strictEqual(zh.length, 0, `${label} 仍有中文: ${zh.slice(0, 20).join(' / ')}`)
  }
  await clean('模块首页')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-skindrop-en.png') })
  console.log('✓ 模块首页英文')

  await frame.locator('.skin-tile.new').click()
  await sleep(500)
  await clean('新建皮肤弹窗')
  console.log('✓ 新建皮肤弹窗英文')
  await frame.locator('.dialog input').fill('English Skin')
  await frame.locator('.dialog .primary').click()
  await frame.waitForSelector('.part-stage', { timeout: 15000 })
  await sleep(800)
  await clean('部位编辑器')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-skindrop-en-editor.png') })
  console.log('✓ 部位编辑器英文')

  await frame.locator('.export-btn').click()
  await frame.locator('.export-preview').waitFor({ timeout: 10000 })
  await sleep(400)
  await clean('导出预览')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-skindrop-en-export.png') })
  console.log('✓ 导出预览英文')
  await frame.getByRole('button', { name: 'Keep editing' }).click()

  await frame.locator('.finish-part-bottom').click()
  await sleep(300)
  await clean('完成部位弹窗')
  console.log('✓ 完成部位弹窗英文')
  await frame.getByRole('button', { name: 'Keep drawing' }).click()

  await frame.locator('.repaint-btn').click()
  await frame.locator('.dialog').waitFor({ timeout: 10000 })
  await sleep(300)
  await clean('铺底色弹窗')
  await frame.locator('.dialog .ghost').first().click()
  await sleep(700)
  await clean('铺底色后的编辑器')
  console.log('✓ 铺底色弹窗和状态英文')

  await frame.getByRole('button', { name: '← Back' }).click()
  await frame.locator('.skin-tile.new').waitFor()
  await sleep(400)
  await frame.locator('.skin-tile:not(.new)').first().click({ button: 'right' })
  await frame.locator('.ctx-menu').waitFor()
  await sleep(300)
  const menuText = await frame.locator('.ctx-menu').innerText()
  assert.strictEqual((menuText.match(/[\u4e00-\u9fa5]+/g) || []).length, 0, `右键菜单仍有中文: ${menuText}`)
  console.log('✓ 右键菜单英文')
  await frame.locator('.ctx-backdrop').click()
  await sleep(200)

  // 运行时切语言：模拟宿主下发 worlDrop:lang，验证已渲染页面也能中英切换
  await frame.evaluate(() => window.postMessage({ type: 'worlDrop:lang', lang: 'zh' }, '*'))
  await sleep(500)
  assert.match(await frame.locator('body').innerText(), /我的皮肤|新建皮肤/, '切回中文应恢复中文 UI')
  await frame.evaluate(() => window.postMessage({ type: 'worlDrop:lang', lang: 'en' }, '*'))
  await sleep(500)
  const enAgain = (await frame.locator('body').innerText()).match(/[\u4e00-\u9fa5]+/g) || []
  assert.strictEqual(enAgain.length, 0, `切回英文仍有中文: ${enAgain.slice(0, 10).join(' / ')}`)
  console.log('✓ 运行时中英切换生效')
  await app.close()
  console.log('\n全部通过')
  process.exit(0)
})().catch((e) => { console.error('失败:', e); process.exit(1) })
