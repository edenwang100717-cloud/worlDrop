import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.setViewportSize({ width: 1440, height: 900 })
await win.waitForSelector('.app', { timeout: 20000 })

const made = await win.evaluate(async () => {
  const ids = []
  const add = async (slug, type = 'mod') => {
    const hits = await window.wd.modrinth.search({ query: slug, mcVersion: '1.20.1', loader: null, type })
    const hit = hits.find((h) => h.slug === slug) || hits[0]
    return hit
  }
  const w = await window.wd.worlds.create({ name: '暮色农场', mcVersion: '1.20.1', loader: 'auto' })
  for (const slug of ['sodium', 'lithium', 'fabric-api']) {
    const h = await add(slug)
    await window.wd.worlds.addProject({ worldId: w.id, projectId: h.projectId, title: h.title, iconUrl: h.iconUrl })
  }
  const s = await add('complementary-reunited', 'shader')
  if (s) await window.wd.worlds.addProject({ worldId: w.id, projectId: s.projectId, title: s.title, iconUrl: s.iconUrl })

  const w2 = await window.wd.worlds.create({ name: '红石实验室', mcVersion: '1.21.5', loader: 'auto' })
  const h2 = await add('sodium')
  await window.wd.worlds.addProject({ worldId: w2.id, projectId: h2.projectId, title: h2.title, iconUrl: h2.iconUrl })

  await window.wd.worlds.create({ name: '空世界', mcVersion: '1.20.1', loader: 'auto' })
  ids.push(w.id, w2.id)
  return ids
})
await win.reload()
await win.waitForSelector('.world')
await win.waitForTimeout(1500)
await win.mouse.move(20, 880)
await win.screenshot({ path: 'site/assets/grid.png' })

await win.click('.omni')
await win.waitForSelector('.panel.open')
await win.fill('.field input', 'sodium')
await win.waitForTimeout(1800)
await win.screenshot({ path: 'site/assets/search.png' })
console.log('截图完成，示例世界:', made.length)

// 收尾：删掉示例世界，不留垃圾
await app.close()
