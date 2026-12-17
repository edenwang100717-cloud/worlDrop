/**
 * 模块英文全量审计：正文 + title / aria-label / placeholder / alt
 * 覆盖首页、新建、编辑器、空白橡皮、底色、铺底色、完成部位、导出、重命名、删除、右键、批量选择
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
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-langfull-'))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    onboarded: true, lang: 'en', playerName: 'LangFull', memoryMB: 4096,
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

  const audit = async (label) => {
    const text = await frame.locator('body').innerText()
    const textZh = text.match(/[\u4e00-\u9fa5]+/g) || []
    const attrs = await frame.locator('body *').evaluateAll((els) => {
      const out = []
      for (const el of els) {
        for (const name of ['title', 'aria-label', 'placeholder', 'alt']) {
          const v = el.getAttribute(name)
          if (v && /[\u4e00-\u9fa5]/.test(v)) out.push(`${name}=${v}`)
        }
      }
      return out
    })
    assert.deepStrictEqual(textZh, [], `${label} 正文仍有中文: ${textZh.slice(0, 12).join(' / ')}`)
    assert.deepStrictEqual(attrs, [], `${label} 属性仍有中文: ${attrs.slice(0, 12).join(' / ')}`)
  }

  await audit('首页')
  console.log('✓ 首页：正文和属性')

  await frame.locator('.skin-tile.new').click()
  await sleep(250)
  await audit('新建皮肤')
  await frame.locator('.dialog input').fill('Full Audit')
  await frame.locator('.dialog .primary').click()
  await frame.waitForSelector('.part-stage')
  await sleep(600)
  await audit('部位编辑器')
  console.log('✓ 新建弹窗和编辑器：正文和属性')

  // 空白状态用橡皮：不应涂出底色，状态也不能漏中文
  await frame.getByRole('button', { name: /Eraser/ }).click()
  const face = frame.locator('.part-stage .face[data-part="head"][data-face="front"]')
  const b = await face.boundingBox()
  await face.click()
  await sleep(300)
  await audit('空白橡皮')
  console.log('✓ 空白橡皮状态')

  // 改底色，触发动态状态
  await frame.locator('.base-row input[type=color]').evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, '#3366cc')
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await sleep(400)
  await audit('改底色状态')
  console.log('✓ 改底色状态')

  // 空白皮肤的铺底色弹窗
  await frame.locator('.repaint-btn').click()
  await frame.locator('.dialog').waitFor()
  await sleep(250)
  await audit('铺底色弹窗')
  await frame.locator('.dialog .ghost').first().click()
  await sleep(400)
  console.log('✓ 铺底色弹窗')

  // 在头上画一笔，然后完成部位 / 镜像弹窗
  await frame.getByRole('button', { name: /Brush/ }).click()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 4 })
  await page.mouse.up()
  await sleep(400)
  await frame.locator('.finish-part-bottom').click()
  await sleep(250)
  await audit('完成部位弹窗')
  const keep = frame.getByRole('button', { name: /Keep drawing|keep drawing/ })
  if (await keep.count()) await keep.first().click()
  await sleep(300)
  console.log('✓ 完成部位弹窗')

  // 导出预览
  await frame.locator('.export-btn').click()
  await frame.locator('.export-preview').waitFor()
  await sleep(300)
  await audit('导出预览')
  await frame.getByRole('button', { name: 'Keep editing' }).click()
  await sleep(300)
  console.log('✓ 导出预览')

  // 返回首页，右键菜单 / 打包提示
  await frame.getByRole('button', { name: '← Back' }).click()
  await frame.locator('.skin-tile.new').waitFor()
  await sleep(300)
  await frame.locator('.skin-tile:not(.new)').first().click({ button: 'right' })
  await frame.locator('.ctx-menu').waitFor()
  await sleep(200)
  await audit('右键菜单')
  await frame.getByRole('button', { name: 'Pack', exact: true }).click()
  await sleep(250)
  await audit('打包提示')
  console.log('✓ 右键菜单和打包提示')

  // 重命名
  await frame.locator('.skin-tile:not(.new)').first().click({ button: 'right' })
  await frame.locator('.ctx-menu').waitFor()
  await frame.getByRole('button', { name: 'Rename', exact: true }).click()
  await frame.locator('.dialog').waitFor()
  await sleep(200)
  await audit('重命名弹窗')
  await frame.locator('.dialog .primary').click()
  await sleep(400)
  await audit('重命名状态')
  console.log('✓ 重命名')

  // 删除确认
  await frame.locator('.skin-tile:not(.new)').first().click({ button: 'right' })
  await frame.locator('.ctx-menu').waitFor()
  await frame.locator('.ctx-menu').getByRole('button', { name: 'Delete', exact: true }).click()
  await frame.locator('.dialog').waitFor()
  await sleep(200)
  await audit('删除确认')
  await frame.getByRole('button', { name: 'Cancel', exact: true }).click()
  await sleep(200)
  console.log('✓ 删除确认')

  // 批量选择
  await frame.getByRole('button', { name: 'Select all' }).click()
  await sleep(300)
  await audit('批量选择')
  await frame.getByRole('button', { name: 'Deselect all' }).click()
  await sleep(200)
  console.log('✓ 批量选择')

  // 运行时切换
  await frame.evaluate(() => window.postMessage({ type: 'worlDrop:lang', lang: 'zh' }, '*'))
  await sleep(400)
  assert.match(await frame.locator('body').innerText(), /我的皮肤|新建皮肤/)
  await frame.evaluate(() => window.postMessage({ type: 'worlDrop:lang', lang: 'en' }, '*'))
  await sleep(400)
  await audit('切回英文')
  console.log('✓ 运行时切换')

  await app.close()
  console.log('\n全部通过')
  process.exit(0)
})().catch((e) => { console.error('失败:', e); process.exit(1) })
