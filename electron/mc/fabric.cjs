const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { fetchJson, download, pool, mavenRelPath } = require('./download.cjs')

const META = 'https://meta.fabricmc.net/v2'
const DEFAULT_MAVEN = 'https://maven.fabricmc.net/'

/**
 * 装 Fabric loader。meta.fabricmc.net 会直接给一份 profile json，
 * 里面 inheritsFrom 指回原版，所以这里只要把库下载齐 + 落一个版本 json。
 */
/**
 * 已装好的 fabric-loader 直接复用。
 * 之前每次启动都要重新查 meta、重新写 json、重新校验库，光这一项就 5 秒起步。
 */
function cachedInstall(mcRoot, gameVersion, loaderVersion) {
  const id = `fabric-loader-${loaderVersion}-${gameVersion}`
  const jsonPath = path.join(mcRoot, 'versions', id, `${id}.json`)
  if (!fs.existsSync(jsonPath)) return null
  try {
    const profile = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
    const complete = (profile.libraries || []).every((lib) => {
      const rel = lib.downloads?.artifact?.path || mavenRelPath(lib.name)
      return fs.existsSync(path.join(mcRoot, 'libraries', rel))
    })
    return complete ? { id, loaderVersion } : null
  } catch {
    return null
  }
}

/** 世界没记 loaderVersion 时，看看磁盘上有没有这个游戏版本的 fabric 安装 */
function findAnyCached(mcRoot, gameVersion) {
  try {
    const dirs = fs.readdirSync(path.join(mcRoot, 'versions'))
    for (const d of dirs) {
      const m = /^fabric-loader-(.+)-(.+)$/.exec(d)
      if (!m || m[2] !== gameVersion) continue
      const hit = cachedInstall(mcRoot, gameVersion, m[1])
      if (hit) return hit
    }
  } catch {}
  return null
}

async function installFabric(mcRoot, gameVersion, onProgress = () => {}, knownLoaderVersion = null) {
  const known = knownLoaderVersion ? cachedInstall(mcRoot, gameVersion, knownLoaderVersion) : null
  if (known) return known
  const any = findAnyCached(mcRoot, gameVersion)
  if (any) return any

  onProgress({ phase: 'fabric', message: '查询 Fabric 加载器版本' })
  const list = await fetchJson(`${META}/versions/loader/${gameVersion}`)
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`Fabric 还没有 ${gameVersion} 的加载器`)
  }
  const loaderVersion = list[0].loader?.version
  if (!loaderVersion) throw new Error('Fabric 返回的加载器列表格式不对')

  const profile = await fetchJson(`${META}/versions/loader/${gameVersion}/${loaderVersion}/profile/json`)
  const id = profile.id || `fabric-loader-${loaderVersion}-${gameVersion}`

  const vdir = path.join(mcRoot, 'versions', id)
  await fsp.mkdir(vdir, { recursive: true })
  await fsp.writeFile(path.join(vdir, `${id}.json`), JSON.stringify(profile, null, 2))

  const jobs = []
  for (const lib of profile.libraries || []) {
    if (lib.downloads?.artifact) {
      const art = lib.downloads.artifact
      jobs.push({
        url: art.url,
        dest: path.join(mcRoot, 'libraries', art.path),
        expected: { sha1: art.sha1, size: art.size },
      })
    } else {
      const rel = mavenRelPath(lib.name)
      const base = String(lib.url || DEFAULT_MAVEN).replace(/\/$/, '')
      jobs.push({ url: `${base}/${rel}`, dest: path.join(mcRoot, 'libraries', rel) })
    }
  }

  onProgress({ phase: 'fabric', done: 0, total: jobs.length, message: '下载 {0} 个加载器组件', messageArgs: [String(jobs.length)] })
  await pool(jobs, 8, (j) => download(j.url, j.dest, j.expected),
    (done, total) => onProgress({ phase: 'fabric', done, total }))

  return { id, loaderVersion }
}

module.exports = { installFabric }
