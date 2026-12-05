/**
 * skinDrop — 皮肤编辑器
 * 现在只有骨架：窗口、设置、皮肤清单的读写。
 * 画布和导出后面再加。
 */
const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const crypto = require('node:crypto')

let win = null

function dataDir() {
  return app.getPath('userData')
}
function file(name) {
  return path.join(dataDir(), name)
}

async function readJson(name, fallback) {
  try { return JSON.parse(await fs.readFile(file(name), 'utf8')) } catch { return fallback }
}
async function writeJson(name, value) {
  await fs.mkdir(dataDir(), { recursive: true })
  await fs.writeFile(file(name), JSON.stringify(value, null, 2))
}

async function readSkins() {
  const s = await readJson('skins.json', { skins: [] })
  return Array.isArray(s.skins) ? s : { skins: [] }
}
async function writeSkins(store) {
  await writeJson('skins.json', store)
}

async function readSettings() {
  return readJson('settings.json', {})
}
async function writeSettings(next) {
  await writeJson('settings.json', next)
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    titleBarStyle: 'hiddenInset',
    // 和 worlDrop 用同一个红绿灯位置，两个应用的标题栏才对得齐
    trafficLightPosition: { x: 18, y: 22 },
    backgroundColor: '#fbf7f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: false,
    },
  })
  win.once('ready-to-show', () => win.show())
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  win.on('closed', () => { win = null })
}

ipcMain.handle('sd:skins:list', async () => {
  const store = await readSkins()
  return store.skins
})

ipcMain.handle('sd:skins:create', async (_e, { name, model }) => {
  const store = await readSkins()
  const norm = (v) => String(v || '').trim().toLowerCase()
  const taken = new Set(store.skins.map((s) => norm(s.name)))

  // 和 worlDrop 一致：留空就自动挑一个没被占用的默认名；自己填了重名才报错
  let finalName = String(name || '').trim()
  if (!finalName) {
    const base = '未命名皮肤'
    finalName = base
    for (let i = 2; taken.has(norm(finalName)); i++) finalName = `${base} ${i}`
  } else if (taken.has(norm(finalName))) {
    throw new Error('这个名字已经被别的皮肤用了')
  }

  const skin = {
    id: crypto.randomUUID(),
    name: finalName,
    model: model === 'slim' ? 'slim' : 'classic',
    createdAt: new Date().toISOString(),
    // 卡片底色：按黄金角递推，相邻两张皮肤的色相差得够开，不会糊在一起
    hue: Math.round((store.skins.length * 137.5) % 360),
  }
  store.skins.unshift(skin)
  await writeSkins(store)
  return skin
})

ipcMain.handle('sd:skins:rename', async (_e, { id, name }) => {
  const store = await readSkins()
  const clean = String(name || '').trim()
  if (!clean) throw new Error('名字不能为空')
  if (store.skins.some((s) => s.id !== id && s.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error('这个名字已经被别的皮肤用了')
  }
  const skin = store.skins.find((s) => s.id === id)
  if (!skin) throw new Error('找不到这张皮肤')
  skin.name = clean
  await writeSkins(store)
  return skin
})

/** #rrggbb → 色相角度 */
function hueOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return null
  let h
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return Math.round(((h * 60) % 360 + 360) % 360)
}

ipcMain.handle('sd:skins:update', async (_e, { id, patch }) => {
  const store = await readSkins()
  const skin = store.skins.find((s) => s.id === id)
  if (!skin) throw new Error('找不到这张皮肤')
  Object.assign(skin, patch || {})
  // 选了主色调就让卡片底色跟着走
  if (patch && patch.baseColor) {
    const h = hueOf(patch.baseColor)
    if (h !== null) skin.hue = h
  }
  await writeSkins(store)
  return skin
})

ipcMain.handle('sd:skins:remove', async (_e, id) => {
  const store = await readSkins()
  store.skins = store.skins.filter((s) => s.id !== id)
  await writeSkins(store)
  return true
})

ipcMain.handle('sd:settings:get', async () => {
  const s = await readSettings()
  return { theme: s.theme === 'dark' ? 'dark' : 'light' }
})

ipcMain.handle('sd:settings:set', async (_e, patch) => {
  const s = await readSettings()
  const next = { ...s, ...patch }
  await writeSettings(next)
  return { theme: next.theme === 'dark' ? 'dark' : 'light' }
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
