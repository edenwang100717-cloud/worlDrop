/**
 * 模块 zip：根目录 module.json / 单层文件夹 module.json 都能识别并安装
 */
const { _electron: electron } = require('playwright')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.join(__dirname, '..')
const MODULE = path.join(ROOT, 'skindrop', 'module')

;(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-modzip-'))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    onboarded: true, lang: 'zh', playerName: 'ZipTest', memoryMB: 4096,
  }))
  const zipRoot = path.join(data, 'module-root.zip')
  const zipNested = path.join(data, 'module-nested.zip')
  execFileSync('zip', ['-qr', zipRoot, '.'], { cwd: MODULE })
  execFileSync('zip', ['-qr', zipNested, 'module'], { cwd: path.dirname(MODULE) })
  assert.ok(fs.statSync(zipRoot).size > 1000)
  assert.ok(fs.statSync(zipNested).size > 1000)

  const env = { ...process.env, WORLDROP_USER_DATA: data }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: [ROOT], env })
  const page = await app.firstWindow()
  await page.waitForSelector('.app', { timeout: 30000 })

  const out = await page.evaluate(async ({ zipRoot, zipNested }) => {
    const sniffed = await window.wd.sniff([zipRoot, zipNested])
    const installed = []
    for (const p of [zipRoot, zipNested]) {
      installed.push(await window.wd.modules.install({ path: p }))
    }
    const list = await window.wd.modules.list()
    return {
      kinds: sniffed.map((x) => x.kind),
      titles: sniffed.map((x) => x.title),
      installed: installed.map((x) => ({ id: x.id, version: x.version })),
      list: list.map((x) => x.id),
    }
  }, { zipRoot, zipNested })

  assert.deepStrictEqual(out.kinds, ['module', 'module'], '两个 zip 都应识别为模块')
  assert.deepStrictEqual(out.installed.map((x) => x.id), ['skindrop', 'skindrop'], '两个 zip 都应安装成功')
  assert.deepStrictEqual(out.list, ['skindrop'], '最终只保留一个 skindrop 模块')
  console.log('✓ 模块 zip：根目录 module.json / 单层文件夹 module.json 均能识别并安装')
  await app.close()
  console.log('\n全部通过')
})().catch((e) => { console.error('失败:', e); process.exit(1) })
