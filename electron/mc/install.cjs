const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const AdmZip = require('adm-zip')
const { fetchJson, download, pool } = require('./download.cjs')

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const CONCURRENCY = 16

const OS_NAME = process.platform === 'darwin' ? 'osx' : process.platform === 'win32' ? 'windows' : 'linux'
const OS_ARCH = process.arch === 'arm64' ? 'arm64' : 'x86'
const OS_VERSION = os.release()

function rulesAllow(rules, features = {}) {
  if (!rules || rules.length === 0) return true
  let allow = false
  for (const r of rules) {
    const o = r.os || {}
    let match = true
    if (o.name && o.name !== OS_NAME) match = false
    if (o.arch && o.arch !== OS_ARCH) match = false
    if (o.version) { try { if (!new RegExp(o.version).test(OS_VERSION)) match = false } catch {} }
    // features 条件必须逐项核对：--demo 就是靠 {"is_demo_user": true} 挂着的，
    // 不判断它就会把每个用户都当成试用用户，游戏直接进演示模式
    if (r.features) {
      for (const [key, value] of Object.entries(r.features)) {
        if (Boolean(features[key]) !== Boolean(value)) match = false
      }
    }
    if (match) allow = r.action === 'allow'
  }
  return allow
}

const markerPath = (mcRoot, id) => path.join(mcRoot, 'versions', id, '.wd-complete')

/**
 * 装一个原版版本：版本 json、client jar、libraries、natives、assets、log4j 配置。
 * 全是按内容寻址或按版本寻址的，可共享给所有世界。
 */
async function installVersion(mcRoot, versionId, onProgress = () => {}) {
  if (fs.existsSync(markerPath(mcRoot, versionId))) return { cached: true }

  onProgress({ phase: 'manifest', message: '读取版本清单' })
  const manifest = await fetchJson(MANIFEST)
  const entry = manifest.versions.find((v) => v.id === versionId)
  if (!entry) throw new Error(`Mojang 没有 ${versionId} 这个版本`)

  const vjson = await fetchJson(entry.url)
  const vdir = path.join(mcRoot, 'versions', versionId)
  await fsp.mkdir(vdir, { recursive: true })
  await fsp.writeFile(path.join(vdir, `${versionId}.json`), JSON.stringify(vjson, null, 2))

  onProgress({ phase: 'client', message: '下载游戏本体' })
  await download(vjson.downloads.client.url, path.join(vdir, `${versionId}.jar`), {
    sha1: vjson.downloads.client.sha1,
    size: vjson.downloads.client.size,
  })

  const libs = (vjson.libraries || []).filter((l) => rulesAllow(l.rules))
  const libJobs = []
  for (const lib of libs) {
    const art = lib.downloads?.artifact
    if (art) {
      libJobs.push({
        url: art.url,
        dest: path.join(mcRoot, 'libraries', art.path),
        expected: { sha1: art.sha1, size: art.size },
      })
    }
  }
  onProgress({ phase: 'libraries', done: 0, total: libJobs.length, message: '下载 {0} 个库', messageArgs: [String(libJobs.length)] })
  await pool(libJobs, CONCURRENCY, (j) => download(j.url, j.dest, j.expected),
    (done, total) => onProgress({ phase: 'libraries', done, total }))

  // 老版本（1.19 以前）的 natives 是分类器 jar，要解压到 natives 目录
  const nativesDir = path.join(mcRoot, 'natives', versionId)
  const nativeJobs = []
  for (const lib of libs) {
    const cls = lib.natives && lib.natives[OS_NAME]
    const c = cls && lib.downloads?.classifiers?.[cls]
    if (c) {
      nativeJobs.push({
        url: c.url,
        dest: path.join(nativesDir, path.basename(c.path)),
        expected: { sha1: c.sha1, size: c.size },
      })
    }
  }
  if (nativeJobs.length) {
    await fsp.mkdir(nativesDir, { recursive: true })
    await pool(nativeJobs, 8, (j) => download(j.url, j.dest, j.expected))
    for (const f of await fsp.readdir(nativesDir)) {
      if (!f.endsWith('.jar')) continue
      try { new AdmZip(path.join(nativesDir, f)).extractAllTo(nativesDir, true) } catch {}
      await fsp.rm(path.join(nativesDir, f), { force: true })
    }
  }

  const ai = vjson.assetIndex
  if (ai) {
    onProgress({ phase: 'assets-index', message: '读取素材索引' })
    const indexFile = path.join(mcRoot, 'assets', 'indexes', `${ai.id}.json`)
    await download(ai.url, indexFile, { sha1: ai.sha1, size: ai.size })
    const index = JSON.parse(await fsp.readFile(indexFile, 'utf8'))
    const jobs = Object.values(index.objects || {}).map((o) => ({
      url: `https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`,
      dest: path.join(mcRoot, 'assets', 'objects', o.hash.slice(0, 2), o.hash),
      expected: { sha1: o.hash, size: o.size },
    }))
    onProgress({ phase: 'assets', done: 0, total: jobs.length, message: '下载 {0} 个素材', messageArgs: [String(jobs.length)] })
    await pool(jobs, CONCURRENCY, (j) => download(j.url, j.dest, j.expected),
      (done, total) => onProgress({ phase: 'assets', done, total }))

    // 1.7 之前的 virtual assets
    if (ai.id === 'legacy' || index.virtual) {
      const vdirAssets = path.join(mcRoot, 'assets', 'virtual', ai.id)
      await fsp.mkdir(vdirAssets, { recursive: true })
      for (const [name, o] of Object.entries(index.objects || {})) {
        const src = path.join(mcRoot, 'assets', 'objects', o.hash.slice(0, 2), o.hash)
        const dest = path.join(vdirAssets, name)
        await fsp.mkdir(path.dirname(dest), { recursive: true })
        try { await fsp.copyFile(src, dest) } catch {}
      }
    }
  }

  const logFile = vjson.logging?.client?.file
  if (logFile) {
    await download(logFile.url, path.join(mcRoot, 'assets', 'log_configs', logFile.id), {
      sha1: logFile.sha1,
      size: logFile.size,
    })
  }

  await fsp.writeFile(markerPath(mcRoot, versionId), new Date().toISOString())
  return { cached: false }
}

module.exports = { installVersion, rulesAllow, OS_NAME, OS_ARCH, OS_VERSION }
