/**
 * 3 个模块：第二个后面出现三点；点击展开剩余模块并隐藏搜索栏
 */
const { _electron: electron } = require('playwright')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const ROOT = path.join(__dirname, '..')
const SRC = path.join(ROOT, 'skindrop', 'module')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-more-'))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    onboarded: true, lang: 'zh', playerName: 'MoreTest', memoryMB: 4096,
  }))
  const mods = []
  for (const [id, name] of [['alpha', 'Alpha Module'], ['beta', 'Beta Module'], ['gamma', 'Gamma Module']]) {
    const dir = path.join(data, 'src-mods', id)
    fs.mkdirSync(path.dirname(dir), { recursive: true })
    fs.cpSync(SRC, dir, { recursive: true })
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8'))
    manifest.id = id
    manifest.name = name
    manifest.version = '1.0.0'
    fs.writeFileSync(path.join(dir, 'module.json'), JSON.stringify(manifest, null, 2))
    mods.push(dir)
  }
  const env = { ...process.env, WORLDROP_USER_DATA: data }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: [ROOT], env })
  const page = await app.firstWindow()
  await page.waitForSelector('.world.new', { timeout: 30000 })
  for (const p of mods) await page.evaluate((src) => window.wd.modules.install({ path: src }), p)
  await page.reload()
  await page.waitForSelector('.module-more', { timeout: 30000 })
  await sleep(600)

  assert.strictEqual(await page.locator('.app-logo.mod:not(.module-extra)').count(), 2, '折叠时只显示前两个模块')
  assert.strictEqual(await page.locator('.module-extra').count(), 0, '剩余模块默认隐藏')
  assert.ok(await page.locator('.omni').isVisible(), '折叠时搜索栏可见')
  const moreBox = await page.locator('.module-more').boundingBox()
  const secondBox = await page.locator('.app-logo.mod:not(.module-extra)').nth(1).boundingBox()
  assert.ok(moreBox.x > secondBox.x, '三点应在第二个模块之后')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-module-overflow.png') })

  await page.locator('.module-more').click()
  await page.waitForSelector('.module-extra')
  await sleep(600)
  assert.strictEqual(await page.locator('.app-logo.mod').count(), 3, '展开后显示全部模块')
  const omni = await page.locator('.omni').boundingBox()
  assert.ok(!omni || omni.width < 2, '展开后搜索栏应收起')
  assert.strictEqual(await page.locator('.module-more').getAttribute('aria-expanded'), 'true')
  await page.screenshot({ path: path.join(ROOT, 'shots', 'worldrop-module-overflow-open.png') })
  console.log('✓ 第二个模块后出现三点，点击展开剩余模块并隐藏搜索栏')

  await page.locator('.module-more').click()
  await sleep(600)
  assert.strictEqual(await page.locator('.module-extra').count(), 0, '再点收起剩余模块')
  const omni2 = await page.locator('.omni').boundingBox()
  assert.ok(omni2 && omni2.width > 20, '收起后搜索栏恢复')
  console.log('✓ 再点收起，搜索栏恢复')

  await app.close()
  console.log('\n全部通过')
  process.exit(0)
})().catch((e) => { console.error('失败:', e); process.exit(1) })
