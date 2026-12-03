import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
win.on('pageerror', (e) => console.log('[pageerror]', e.message))
await win.waitForSelector('.app', { timeout: 20000 })

const out = await win.evaluate(async () => {
  const log = []
  const w = await window.wd.worlds.create({ name: '依赖测试', mcVersion: '1.20.1', loader: 'auto' })

  for (const [slug, label] of [['silk', 'Silk'], ['veinminer', 'Veinminer']]) {
    const hits = await window.wd.modrinth.search({ query: slug, mcVersion: '1.20.1', loader: null, type: 'mod' })
    const hit = hits.find((h) => h.slug === slug) || hits[0]
    const r = await window.wd.worlds.addProject({ worldId: w.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl })
    log.push(`${label}: 装完共 ${r.world.mods.length} 个，警告 ${JSON.stringify(r.warnings)}`)
  }
  const final = (await window.wd.worlds.list()).find((x) => x.id === w.id)
  return {
    log,
    loader: final.loader,
    mods: final.mods.map((m) => `${m.title}${m.required ? '(自动补)' : ''}`),
  }
})
console.log(JSON.stringify(out, null, 1))
await app.close()
