import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

const out = await win.evaluate(async () => {
  const log = {}
  const w = await window.wd.worlds.create({ name: '光影测试', mcVersion: '1.20.1', loader: 'auto' })
  const hits = await window.wd.modrinth.search({ query: 'complementary', mcVersion: '1.20.1', loader: null, type: 'shader' })
  log.候选 = hits.slice(0, 3).map((h) => h.title)
  const hit = hits[0]
  const r = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
  const final = (await window.wd.worlds.list()).find((x) => x.id === w.id)
  return {
    世界加载器: final.loader,
    光影加载器: final.shaderLoader || null,
    模组: final.mods.map((m) => m.title),
    光影: final.shaderpacks.map((s) => s.filename),
    警告: r.warnings,
  }
})
console.log(JSON.stringify(out, null, 1))
await app.close()
