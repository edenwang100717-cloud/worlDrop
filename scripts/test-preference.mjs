import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

const out = await win.evaluate(async () => {
  const log = {}
  const mk = (name, mcVersion = '1.20.1') => window.wd.worlds.create({ name, mcVersion, loader: 'auto' })
  const find = async (slug) => {
    const hits = await window.wd.modrinth.search({ query: slug, mcVersion: '1.20.1', loader: null, type: 'mod' })
    return hits.find((h) => h.slug === slug) || hits[0]
  }
  const add = async (wid, slug) => {
    const hit = await find(slug)
    const r = await window.wd.worlds.addProject({ worldId: wid, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
    return r.world
  }

  // 1. Sodium 支持 Fabric/NeoForge/Quilt → 应该变 Fabric
  const w1 = await mk('优先级A')
  log.sodium = (await add(w1.id, 'sodium')).loader

  // 2. Forge-only 的 Thermal Expansion → 应该变 Forge
  const w2 = await mk('优先级B')
  log.thermal = (await add(w2.id, 'thermal-expansion')).loader

  // 3. Forge 世界加一个 Fabric 专属模组 → 报错里应该列出实际有什么
  const w3 = await mk('优先级C')
  const w3f = await add(w3.id, 'thermal-expansion')
  try {
    await add(w3.id, 'lithium')
    log.mismatch = 'unexpected success'
  } catch (e) {
    log.mismatch = String(e.message).slice(-80)
  }
  return log
})
console.log(JSON.stringify(out, null, 1))
await app.close()
