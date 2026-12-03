import { _electron as electron } from 'playwright'
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

const out = await win.evaluate(async () => {
  const log = {}
  const versions = await window.wd.meta.versions()
  log.versionsHas1201 = versions.includes('1.20.1')
  log.versionsHead = versions.slice(0, 5)

  // 1. 未定加载器的世界 + 从搜索拖入（addProject）
  const w = await window.wd.worlds.create({ name: 'T1', mcVersion: '1.20.1', loader: 'auto' })
  const hits = await window.wd.modrinth.search({ query: 'sodium', mcVersion: '1.20.1', loader: null, type: 'mod' })
  const hit = hits.find((h) => h.slug === 'sodium') || hits[0]
  const r = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  log.addProject = { loader: r.world.loader, mods: r.world.mods.map((m) => m.title), warnings: r.warnings.length }

  // 2. 27.0 这种没人做模组的版本
  const w2 = await window.wd.worlds.create({ name: 'T2', mcVersion: '26.3', loader: 'auto' })
  try {
    await window.wd.worlds.addProject({ worldId: w2.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
    log.freshVersion = 'unexpected success'
  } catch (e) {
    log.freshVersion = String(e.message).slice(-70)
  }
  return log
})
console.log(JSON.stringify(out, null, 1))
await app.close()
