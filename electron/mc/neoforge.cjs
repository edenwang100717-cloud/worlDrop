const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { download } = require('./download.cjs')
const { findJava } = require('./java.cjs')
const { runJava } = require('./forge.cjs')

const MAVEN = 'https://maven.neoforged.net/releases'
const UA = 'worlddrop/0.3.0'

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return res.text()
}

const cmpVer = (a, b) => {
  const pa = a.split(/[.-]/).map(Number)
  const pb = b.split(/[.-]/).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x - y
  }
  return 0
}

/**
 * NeoForge 有两套坐标：
 *  1.20.1        → net.neoforged:forge:1.20.1-47.1.x      （那时还是 Forge 分支）
 *  1.20.2 及以后 → net.neoforged:neoforge:21.1.268 这类   （版本号 = MC 的次版本号）
 */
async function resolveNeoForge(mcVersion) {
  const parts = mcVersion.replace(/^1\./, '').split('.')
  const prefix = `${parts[0]}.${parts[1] || '0'}`

  const useLegacy = cmpVer(mcVersion, '1.20.2') < 0
  const artifact = useLegacy ? 'forge' : 'neoforge'
  const metaUrl = `${MAVEN}/net/neoforged/${artifact}/maven-metadata.xml`
  const xml = await fetchText(metaUrl)
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1])

  const pool = useLegacy
    ? all.filter((v) => v.startsWith(`${mcVersion}-`))
    : all.filter((v) => v.startsWith(`${prefix}.`))

  if (pool.length === 0) throw new Error(`NeoForge 没有 ${mcVersion} 的版本`)

  const version = pool.sort(cmpVer).at(-1)
  const installerUrl = useLegacy
    ? `${MAVEN}/net/neoforged/forge/${version}/forge-${version}-installer.jar`
    : `${MAVEN}/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`

  return { artifact, version, installerUrl }
}

async function ensureLauncherProfile(mcRoot) {
  const file = path.join(mcRoot, 'launcher_profiles.json')
  if (fs.existsSync(file)) return
  await fsp.writeFile(file, JSON.stringify({
    profiles: {},
    settings: { enableSnapshots: false, keepLauncherOpen: false },
    version: 3,
  }, null, 2))
}

/** 安装前先记下有哪些版本目录，装完比对出新增的那个——比自己拼版本 id 靠谱 */
async function snapshotVersions(mcRoot) {
  try { return new Set(await fsp.readdir(path.join(mcRoot, 'versions'))) } catch { return new Set() }
}

async function installNeoForge(mcRoot, mcVersion, onProgress = () => {}) {
  const resolved = await resolveNeoForge(mcVersion)
  const { version, installerUrl } = resolved

  const before = await snapshotVersions(mcRoot)
  // 已经装过就直接认出来
  for (const dir of before) {
    if (!/neoforge/i.test(dir)) continue
    const json = path.join(mcRoot, 'versions', dir, `${dir}.json`)
    if (!fs.existsSync(json)) continue
    try {
      const parsed = JSON.parse(await fsp.readFile(json, 'utf8'))
      if (parsed.inheritsFrom === mcVersion && dir.includes(version)) {
        return { id: dir, version, cached: true }
      }
    } catch {}
  }

  if (!fs.existsSync(path.join(mcRoot, 'versions', mcVersion, `${mcVersion}.json`))) {
    throw new Error(`装 NeoForge 前要先有原版 ${mcVersion}`)
  }

  const fileName = path.basename(installerUrl)
  const installer = path.join(mcRoot, 'cache', fileName)
  onProgress({ phase: 'neoforge', message: '下载 NeoForge {0} 安装器', messageArgs: [String(version)] })
  await download(installerUrl, installer)
  await ensureLauncherProfile(mcRoot)

  onProgress({ phase: 'neoforge', message: '运行 NeoForge 安装器，需要执行大量 processor，较慢' })
  let lastTick = 0
  await runJava(findJava(17), ['-jar', installer, '--installClient', mcRoot], {
    onLine: (line) => {
      const now = Date.now()
      if (now - lastTick < 400) return
      lastTick = now
      const clean = line.replace(/\s+/g, ' ').slice(0, 90)
      if (/download|extract|process|install|complete|error/i.test(clean)) {
        onProgress({ phase: 'neoforge', message: clean })
      }
    },
  })

  const after = await snapshotVersions(mcRoot)
  const created = [...after].filter((d) => !before.has(d))
  const id = created.find((d) => /neoforge/i.test(d))
    || created.find((d) => fs.existsSync(path.join(mcRoot, 'versions', d, `${d}.json`)))

  if (!id) throw new Error('NeoForge 安装器跑完了，但没找到新生成的版本目录')

  await fsp.writeFile(path.join(mcRoot, 'versions', id, '.wd-complete'), new Date().toISOString())
  return { id, version, cached: false }
}

module.exports = { installNeoForge, resolveNeoForge }
