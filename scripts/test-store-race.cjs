/**
 * worlds.json 覆盖事故 · 最小复现
 * 并发新建 5 个世界，检查磁盘清单是否 6 个都在
 * 数据目录隔离到 /tmp，绝不碰用户真实世界
 */
const { _electron: electron } = require('playwright')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const ROOT = path.join(__dirname, '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-race-'))
  const env = {
    ...process.env,
    WORLDROP_USER_DATA: dataDir,
    WD_ALLOW_MULTI: '1',
  }
  delete env.ELECTRON_RUN_AS_NODE

  const app = await electron.launch({ args: [ROOT], env })
  const page = await app.firstWindow()
  await page.waitForFunction(() => Boolean(window.wd), null, { timeout: 15000 })

  const base = await page.evaluate(() => window.wd.worlds.create({
    name: '基线世界', mcVersion: '1.21.4', loader: 'vanilla',
  }))
  console.log('基线世界:', base.id)

  const made = await page.evaluate(async () => {
    return Promise.all(Array.from({ length: 5 }, (_, i) => window.wd.worlds.create({
      name: `并发世界 ${i + 1}`, mcVersion: '1.21.4', loader: 'vanilla',
    }).then((w) => w.id).catch((e) => `ERR:${e.message}`)))
  })
  await sleep(800)

  const listed = await page.evaluate(() => window.wd.worlds.list())
  const disk = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds.json'), 'utf8'))

  console.log('并发返回:', made)
  console.log('API 列表:', listed.length, listed.map((w) => w.name))
  console.log('磁盘清单:', disk.worlds.length, disk.worlds.map((w) => w.name))

  assert.strictEqual(listed.length, 6, `并发新建后应有 6 个世界，实际 ${listed.length}`)
  assert.strictEqual(disk.worlds.length, 6, `磁盘应有 6 个世界，实际 ${disk.worlds.length}`)
  console.log('✓ 并发新建 5 个：磁盘 6 个世界，全部保留')

  // 并发删除全部：最后一个写入者不一定看到空表，也必须允许清空
  const removed = await page.evaluate(async (ids) => {
    return Promise.all(ids.map((id) => window.wd.worlds.remove(id).catch((e) => ({ error: e.message }))))
  }, listed.map((w) => w.id))
  await sleep(800)
  const emptyList = await page.evaluate(() => window.wd.worlds.list())
  const emptyDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds.json'), 'utf8'))
  assert.strictEqual(emptyList.length, 0, `并发删除后应为 0，实际 ${emptyList.length}`)
  assert.strictEqual(emptyDisk.worlds.length, 0, `磁盘应为 0，实际 ${emptyDisk.worlds.length}`)
  assert.ok(fs.readdirSync(dataDir).some((f) => f.includes('.cleared-')), '清空前应留档')
  console.log('✓ 并发删除全部：磁盘清空，旧文件已留档')

  // 撤回：墓碑要一起撤掉，世界必须能回来
  const saved = removed.find((r) => r && r.world && r.trashPath)
  assert.ok(saved, '删除结果里要能拿到 world 和 trashPath')
  await page.evaluate(({ world, trashPath }) => window.wd.worlds.restore({ world, trashPath }), saved)
  await sleep(400)
  const restoredList = await page.evaluate(() => window.wd.worlds.list())
  assert.strictEqual(restoredList.length, 1, '撤回后应恢复 1 个世界')
  assert.strictEqual(restoredList[0].id, saved.world.id)
  console.log('✓ 撤回删除：世界恢复，墓碑已撤销')

  await app.close()
  console.log('通过')
  process.exit(0)
})().catch((e) => {
  console.error('失败:', e.message)
  process.exit(1)
})
