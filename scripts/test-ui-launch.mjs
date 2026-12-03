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
const log = (...a) => console.log('[ui]', ...a)
win.on('pageerror', (e) => log('pageerror', e.message))

await win.waitForSelector('.app', { timeout: 20000 })

// 重建一个带模组的世界（之前的演示数据丢了）
const world = await win.evaluate(() => window.wd.worlds.create({ name: '暮色农场', mcVersion: '1.20.1', loader: 'fabric' }))
log('world created', world.id)

for (const slug of ['fabric-api', 'sodium', 'lithium', 'iris']) {
  const t0 = Date.now()
  const r = await win.evaluate(async ({ id, slug }) => {
    const hits = await window.wd.modrinth.search({ query: slug, mcVersion: '1.20.1', loader: 'fabric', type: 'mod' })
    const hit = hits.find((h) => h.slug === slug) || hits[0]
    const res = await window.wd.worlds.addProject({ worldId: id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
    return { mods: res.world.mods.length, title: hit.title }
  }, { id: world.id, slug })
  log(`+ ${r.title} → ${r.mods} mods (${Date.now() - t0}ms)`)
}

await win.reload()
await win.waitForSelector('.world', { timeout: 15000 })
await win.waitForTimeout(600)

const card = win.locator('.world', { hasText: '暮色农场' }).first()
await card.hover()
await card.locator('.icon-btn').first().click()
log('clicked launch')

await win.waitForTimeout(600)
await win.screenshot({ path: path.join(shots, 'launch-01-progress.png') })

const deadline = Date.now() + 150000
let running = false
while (Date.now() < deadline) {
  if ((await win.locator('.live').count()) > 0) { running = true; break }
  await win.waitForTimeout(800)
}
log(running ? '进入运行状态 ✓' : '超时，未进入运行状态')
await win.waitForTimeout(2500)
await win.screenshot({ path: path.join(shots, 'launch-02-running.png') })

const userData = await app.evaluate(({ app }) => app.getPath('userData'))
try {
  const text = await fs.readFile(path.join(userData, 'worlds', world.id, 'logs', 'latest.log'), 'utf8')
  const m = /Loading (\d+) mods?:/.exec(text)
  log('游戏日志:', m ? `Loading ${m[1]} mods` : '(没有 mods 行)')
  const block = text.slice(m.index, m.index + 700).split('\n').slice(1, 9).map((s) => s.trim()).filter(Boolean)
  console.log(block.join('\n'))
} catch (e) {
  log('读日志失败', e.message)
}

await card.hover()
await card.locator('.icon-btn').first().click()
await win.waitForTimeout(2000)
await app.close()
