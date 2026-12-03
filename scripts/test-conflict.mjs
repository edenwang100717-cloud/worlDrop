import { _electron as electron } from 'playwright'
import path from 'node:path'
const root = path.resolve(import.meta.dirname, '..')
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: root, env })
const win = await app.firstWindow()
await win.waitForSelector('.app', { timeout: 20000 })

const fabricJar = path.join(root, '.cache/sodium.jar')
const forgeJar = path.join(root, '.cache/forge-mod.jar')

const out = await win.evaluate(async ({ fabricJar, forgeJar }) => {
  const mk = async (name) => window.wd.worlds.create({ name, mcVersion: '1.20.1', loader: 'auto' })
  const log = {}

  // 1. 空世界 + Fabric 模组 → 应该自动定为 Fabric
  const w1 = await mk('自动测试A')
  const items1 = await window.wd.sniff([fabricJar])
  const r1 = await window.wd.worlds.install({ worldId: w1.id, items: items1 })
  log.autoDecided = { loader: r1.world.loader, mods: r1.world.mods.length, conflicts: r1.conflicts.length }

  // 2. 同一个世界 + Forge 模组 → 应该拦截
  const items2 = await window.wd.sniff([forgeJar])
  const r2 = await window.wd.worlds.install({ worldId: w1.id, items: items2 })
  log.conflict = {
    installed: r2.world.mods.length,
    conflicts: r2.conflicts.map((c) => ({
      title: c.title, reason: c.reason, required: c.requiredLoaders, current: c.currentLoader,
      mcRange: c.mcRange, hasHash: Boolean(c.sha512),
    })),
  }

  // 3. 空世界 + Forge 模组 → 自动定为 Forge
  const w2 = await mk('自动测试B')
  const r3 = await window.wd.worlds.install({ worldId: w2.id, items: items2 })
  log.forgeDecided = { loader: r3.world.loader, mods: r3.world.mods.length, conflicts: r3.conflicts.length }

  // 4. 版本不匹配
  const w3 = await window.wd.worlds.create({ name: '自动测试C', mcVersion: '1.21.5', loader: 'auto' })
  const items4 = await window.wd.sniff([fabricJar])
  const r4 = await window.wd.worlds.install({ worldId: w3.id, items: items4 })
  log.versionConflict = r4.conflicts.map((c) => ({ reason: c.reason, need: c.requiredGame, cur: c.currentVersion }))

  return log
}, { fabricJar, forgeJar })

console.log(JSON.stringify(out, null, 1))
await app.close()
