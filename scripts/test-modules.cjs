/**
 * 模块系统：安装皮肤模块 → 出现在模块条 → iframe 加载 → 删除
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
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-mod-'))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    onboarded: true, lang: 'zh', playerName: 'ModTest', memoryMB: 4096,
  }))
  fs.writeFileSync(path.join(data, 'worlds.json'), JSON.stringify({
    worlds: [{
      id: 'w-mod', name: '模块测试世界', mcVersion: '1.20.1', loader: 'vanilla',
      hue: 148, createdAt: new Date().toISOString(), mods: [], shaderpacks: [], resourcepacks: [],
    }],
  }))
  const env = { ...process.env, WORLDROP_USER_DATA: data }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: [ROOT], env })
  const page = await app.firstWindow()
  await page.waitForSelector('.world.new', { timeout: 30000 })

  const sniffed = await page.evaluate((p) => window.wd.sniff([p]), MODULE)
  assert.strictEqual(sniffed[0].kind, 'module', '模块文件夹应被识别为 module')
  assert.strictEqual(sniffed[0].meta.moduleId, 'skindrop')
  console.log('✓ 文件夹 sniff 识别为模块')

  const installed = await page.evaluate((p) => window.wd.modules.install({ path: p }), MODULE)
  assert.strictEqual(installed.id, 'skindrop')
  const list = await page.evaluate(() => window.wd.modules.list())
  assert.ok(list.some((m) => m.id === 'skindrop'), '安装后应出现在模块列表')
  console.log('✓ 模块安装 / 列表')

  await page.reload()
  await page.waitForSelector('.module-switcher', { timeout: 30000 })
  assert.match(await page.locator('.module-switcher').innerText(), /skinDrop/)
  await page.locator('.brand').click()
  await page.waitForSelector('.module-menu')
  assert.match(await page.locator('.module-menu').innerText(), /skinDrop/)
  const iconOk = await page.locator('.module-icon img').first().evaluate((el) => el.complete && el.naturalWidth > 0).catch(() => false)
  assert.strictEqual(iconOk, true, '模块管理器里图标应能加载')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-modules.png') })
  await page.locator('.brand').click()
  // 触控板/鼠标横向滚动 → 从「世界」滑到 skinDrop
  await page.mouse.move(700, 500)
  await page.mouse.wheel(140, 0)
  await page.waitForSelector('.module-frame')
  await sleep(1500)
  const frame = page.frameLocator('.module-frame')
  await frame.locator('text=skinDrop').first().waitFor({ timeout: 15000 })
  const inner = await page.frames().find((f) => f.url().startsWith('wdmod://'))
  assert.ok(inner, 'iframe 应使用 wdmod:// 协议')
  const hasSd = await inner.evaluate(() => Boolean(window.sd && window.sd.skins))
  assert.strictEqual(hasSd, true, '模块内应有 skinDrop 宿主桥')
  const created = await inner.evaluate(() => window.sd.skins.create({ name: '模块皮肤', model: 'classic' }))
  assert.strictEqual(created.name, '模块皮肤')
  const again = await inner.evaluate(() => window.sd.skins.list())
  assert.strictEqual(again.length, 1)
  assert.strictEqual(await page.locator('.pack-fab').isVisible(), false, '模块视图不应露出世界的全选按钮')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-skindrop-module.png') })
  console.log('✓ 横向滑动切到 skinDrop 模块，iframe 数据可用')

  // 模块里导出 → 选择 worlDrop 世界 → 直接写进该世界的 CustomSkinLoader
  await inner.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64
    const ctx = c.getContext('2d'); ctx.fillStyle = '#2b7fff'; ctx.fillRect(0, 0, 64, 64)
    const skin = await window.sd.skins.create({ name: '导入测试', model: 'classic' })
    const dataUrl = c.toDataURL('image/png')
    await window.sd.skins.saveTexture({ id: skin.id, dataUrl })
    await window.sd.skins.importToWorld({ dataUrl, fileName: 'ModTest.png' })
  })
  await page.waitForSelector('.module-import', { timeout: 10000 })
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-skin-import.png') })
  await page.locator('.module-world').first().click()
  await page.waitForSelector('.module-import', { state: 'detached', timeout: 15000 })
  const skinFile = path.join(data, 'worlds', 'w-mod', 'CustomSkinLoader', 'LocalSkin', 'skins', 'ModTest.png')
  assert.ok(fs.existsSync(skinFile), '皮肤应写进选中世界的 LocalSkin')
  assert.strictEqual(await page.locator('.module-import').count(), 0, '导入后选择框应关闭')
  console.log('✓ 模块导出可直接选择 worlDrop 世界并写入皮肤')

  page.on('dialog', (d) => d.accept())
  await page.locator('.brand').click()
  await page.waitForSelector('.module-menu')
  await page.locator('.module-remove').click()
  await sleep(800)
  const after = await page.evaluate(() => window.wd.modules.list())
  assert.strictEqual(after.length, 0, '删除后模块列表应为空')
  assert.strictEqual(await page.locator('.module-switcher').count(), 0, '删除最后一个模块后模块条应消失')
  console.log('✓ 模块管理器删除')

  await app.close()
  console.log('\n全部通过')
  process.exit(0)
})().catch((e) => { console.error('失败:', e); process.exit(1) })
