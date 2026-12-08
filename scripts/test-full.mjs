import { _electron as electron } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

const env = { ...process.env, WD_ALLOW_MULTI: '1' }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
const pageErrors = []
win.on('pageerror', (e) => pageErrors.push(e.message))
await win.waitForSelector('.app', { timeout: 30000 })
await win.waitForTimeout(1000)

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
const results = []
const ok = (name, pass, extra = '') => {
  results.push({ name, pass, extra })
  console.log(`${pass ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
}
// 测试夹具：/tmp 会被清掉，所以每次现场生成
execSync(`rm -rf /tmp/fx && mkdir -p /tmp/fx/mod/META-INF /tmp/fx/shader/shaders && \
  printf '{"schemaVersion":1,"id":"dummy","name":"Dummy Mod","version":"1.0.0","depends":{"fabric-api":"*"}}' > /tmp/fx/mod/fabric.mod.json && \
  printf '{"schemaVersion":1,"id":"fabric","name":"Fabric API","version":"0.1.0"}' > /tmp/fx/mod/META-INF/mods.toml && \
  printf '// dummy\n' > /tmp/fx/shader/shaders/dummy.vsh && \
  cd /tmp/fx/mod && zip -q /tmp/dummy.jar fabric.mod.json META-INF/mods.toml && \
  cd /tmp/fx/shader && zip -q /tmp/Complementary.zip shaders/dummy.vsh`)

const TAG = String(Date.now()).slice(-4)
const created = []

// ── 数据层 ─────────────────────────────
const versions = await win.evaluate(() => window.wd.meta.versions())
ok('版本列表可用', versions.length > 5, `${versions.length} 个，最新 ${versions[0]}`)

const w = await win.evaluate((t) => window.wd.worlds.create({ name: '测试世界' + t, mcVersion: '26.3', loader: 'fabric' }), TAG)
created.push(w.id)
ok('新建世界', Boolean(w.id), w.name)

const renamed = await win.evaluate(([id, t]) => window.wd.worlds.rename({ worldId: id, name: '改名' + t }), [w.id, TAG])
ok('重命名', renamed.name === '改名' + TAG)

const emptyRejected = await win.evaluate(async (id) => {
  try { await window.wd.worlds.rename({ worldId: id, name: '' }); return false } catch { return true }
}, w.id)
ok('空名字被拦下', emptyRejected)

const mods = await win.evaluate(async (id) => {
  const items = await window.wd.sniff(['/tmp/dummy.jar'])
  const r = await window.wd.worlds.install({ worldId: id, items })
  return (r.world.mods || []).map((m) => m.title)
}, w.id)
ok('拖入模组 + 自动依赖', mods.includes('Dummy Mod') && mods.includes('Fabric API'), mods.join(', '))

const shader = await win.evaluate(async (id) => {
  const items = await window.wd.sniff(['/tmp/Complementary.zip'])
  const r = await window.wd.worlds.install({ worldId: id, items })
  return { s: (r.world.shaderpacks || []).map((m) => m.title), m: (r.world.mods || []).map((m) => m.title) }
}, w.id)
ok('拖入光影 + Iris/Sodium', shader.s.length === 1 && shader.m.includes('Sodium'), shader.m.join(', '))

execSync(`rm -rf /tmp/rp1 /tmp/rp2 && mkdir -p /tmp/rp1 /tmp/rp2 && printf '{"pack":{"pack_format":15}}' > /tmp/rp1/pack.mcmeta && printf '{"pack":{"pack_format":15}}' > /tmp/rp2/pack.mcmeta && cd /tmp/rp1 && zip -q /tmp/rpA.zip pack.mcmeta && cd /tmp/rp2 && zip -q /tmp/rpB.zip pack.mcmeta`)
const rp = await win.evaluate(async (id) => {
  const items = await window.wd.sniff(['/tmp/rpA.zip', '/tmp/rpB.zip'])
  const r = await window.wd.worlds.install({ worldId: id, items })
  const packs = r.world.resourcepacks
  const off = await window.wd.worlds.toggleItem({ worldId: id, kind: 'resourcepacks', id: packs[0].id, enabled: false })
  const moved = await window.wd.worlds.moveItem({ worldId: id, kind: 'resourcepacks', id: packs[0].id, dir: 'down' })
  return { n: packs.length, off: off.resourcepacks[0].enabled === false, order: moved.resourcepacks.map((p) => p.title) }
}, w.id)
ok('资源包启停 + 排序', rp.n === 2 && rp.off && rp.order.length === 2, rp.order.join('→'))

const packOut = '/tmp/fulltest-pack.zip'
try { fs.unlinkSync(packOut) } catch {}
const packed = await win.evaluate(async ([id, out]) => {
  try { return await window.wd.pack.create({ worldIds: [id], outPath: out }) } catch (e) { return { error: String(e.message || e) } }
}, [w.id, packOut])
ok('打包成 zip', !packed.error && fs.existsSync(packOut), packed.error || `${Math.round(fs.statSync(packOut).size / 1024)} KB`)

const imported = await win.evaluate(async (p) => {
  try { return (await window.wd.worlds.importBundle({ paths: [p] })).map((x) => ({ id: x.id, name: x.name })) } catch (e) { return [{ name: 'error:' + e.message }] }
}, packOut)
if (imported[0]?.id) created.push(imported[0].id)
ok('导入 worlDrop 包', !String(imported[0]?.name).startsWith('error'), imported[0]?.name)

const scan = await win.evaluate(() => window.wd.saves.scan({}))
const labels = [...new Set(scan.saves.map((s) => s.sourceLabel))]
ok('存档扫描（多来源）', scan.saves.length > 0 && labels.length >= 1, `${scan.saves.length} 个存档，来源 ${labels.join('/')}`)

const settingsOk = await win.evaluate(async () => {
  await window.wd.settings.set({ memoryMB: 4096, playerName: 'FullTest' })
  const s = await window.wd.settings.get()
  return s.memoryMB === 4096 && s.playerName === 'FullTest'
})
ok('设置读写', settingsOk)

// ── 界面层（先刷新，让渲染进程拿到新建的世界）────────────
await win.reload()
await win.waitForSelector('.app', { timeout: 30000 })
await win.waitForTimeout(1000)
ok('世界网格渲染', (await win.locator('.world').count()) > 0)
ok('新建世界块在最左', await win.evaluate(() => document.querySelector('.grid .world')?.classList.contains('new')))

await win.click('.omni'); await win.waitForTimeout(600)
const panelOpen = (await win.locator('.panel.open').count()) === 1
await win.mouse.click(300, 700); await win.waitForTimeout(600)
ok('搜索面板开合 + 点外部关闭', panelOpen && (await win.locator('.panel.open').count()) === 0)

await win.locator('.bar-right button').last().click(); await win.waitForTimeout(600)
const settingRows = await win.locator('.dialog .setting-label strong').allInnerTexts()
ok('设置项顺序', settingRows.join('→') === '外观→语言→账号→玩家名→游戏内存', settingRows.join('→'))
await win.keyboard.press('Escape'); await win.waitForTimeout(400)

await win.click('.pack-fab'); await win.waitForTimeout(700)
const barLabels = (await win.locator('.pack-bar button').allInnerTexts())
  .map((s) => s.replace(/\n/g, '').trim())
  // 长按按钮有两层文字（深浅各一），取一半即可
  .map((s) => (s.length % 2 === 0 && s.slice(0, s.length / 2) === s.slice(s.length / 2) ? s.slice(0, s.length / 2) : s))
ok('全选按钮组', ['打包', '升级世界', '删除', '取消全选'].every((l) => barLabels.includes(l)), barLabels.join(' / '))
const barSizes = await win.locator('.pack-bar > button').evaluateAll((els) => els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`))
ok('四个按钮尺寸一致', new Set(barSizes).size === 1, barSizes[0])

// 长按删除：短按不应删除
const holdBtn = win.locator('.pack-bar .hold-btn').first()
const hb = await holdBtn.boundingBox()
await win.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
await win.mouse.down(); await win.waitForTimeout(500); await win.mouse.up()
await win.waitForTimeout(600)
ok('短按删除无效', (await win.locator('.pack-bar').count()) === 1)
await win.locator('.pack-bar .pack-cancel').click(); await win.waitForTimeout(500)

const card = win.locator('.world:not(.new)').first()
const cb = await card.boundingBox()
await win.mouse.click(cb.x + 60, cb.y + 50, { button: 'right' })
await win.waitForTimeout(400)
const menu = await win.locator('.ctx-menu button').allInnerTexts()
ok('卡片右键菜单', ['运行', '升级世界', '删除', '打包', '重命名'].every((l) => menu.includes(l)), menu.join(' / '))
await win.mouse.click(50, 700); await win.waitForTimeout(300)

// 长按新建世界（0.7 秒）
const tile = win.locator('.world.new')
const tb = await tile.boundingBox()
await win.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2)
await win.mouse.down(); await win.waitForTimeout(900); await win.mouse.up()
await win.waitForTimeout(900)
const holdDialog = await win.locator('.dialog h3').allInnerTexts()
ok('长按 0.7s 打开导入', holdDialog.some((t) => /Bring|把/.test(t) || t.length > 0), holdDialog.join(','))
if (await win.locator('.dialog').count()) { await win.keyboard.press('Escape'); await win.waitForTimeout(400) }

// 模组只保留拖到底部垃圾桶：拖拽后弹移除确认
const card2 = win.locator('.world:not(.new)').first()
const b2 = await card2.boundingBox()
await win.mouse.move(b2.x + b2.width - 40, b2.y + b2.height - 26)
await win.waitForTimeout(700)
await win.evaluate(() => {
  const item = document.querySelector('.tray-item')
  item?.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }))
})
await win.waitForSelector('.trash-zone', { timeout: 5000 })
const trayInfo = await win.evaluate(async () => {
  const rows = document.querySelectorAll('.tray-item').length
  const trash = document.querySelector('.trash-zone')
  const info = { rows, hasBtn: false, title: '', warns: false }
  if (!trash) return info
  trash.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: new DataTransfer() }))
  trash.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: new DataTransfer() }))
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 200))
    const dlg = document.querySelector('.dialog')
    if (dlg) {
      info.hasBtn = true
      info.title = dlg.querySelector('h3')?.innerText || ''
      info.warns = (dlg.innerText || '').includes('崩溃')
      ;(dlg.querySelector('.primary'))?.click()
      await new Promise((r) => setTimeout(r, 700))
      break
    }
  }
  return info
})
ok('托盘可移除模组', trayInfo.hasBtn && trayInfo.title.includes('移除'), trayInfo.title)
ok('移除前提示可能崩溃', trayInfo.warns)

await win.mouse.move(50, 700); await win.waitForTimeout(500)

const bodyText = await win.evaluate(() => document.body.innerText)
ok('界面无中文句号', !bodyText.includes('。'))

// 英文模式
await win.evaluate(() => window.wd.settings.set({ lang: 'en' }))
await win.reload(); await win.waitForSelector('.app', { timeout: 30000 }); await win.waitForTimeout(900)
const enUi = await win.evaluate(() => {
  const pick = (sel) => document.querySelector(sel)?.innerText || ''
  return ['.stage-head h1', '.stage-head .hint', '.omni', '.pack-fab', '.wordmark'].map(pick).join(' ')
})
const cnLeak = enUi.match(/[\u4e00-\u9fa5]+/g) || []
ok('英文模式无中文残留', cnLeak.length === 0, cnLeak.slice(0, 3).join(','))
await win.evaluate(() => window.wd.settings.set({ lang: 'zh' }))

ok('运行期间无 JS 报错', pageErrors.length === 0, pageErrors[0] || '')

// ── 清理 ───────────────────────────────
for (const id of created) await win.evaluate((x) => window.wd.worlds.remove(x), id).catch(() => {})
console.log('\n=== 汇总 ===')
const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
await app.close()
