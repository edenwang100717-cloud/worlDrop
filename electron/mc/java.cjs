const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')
const crypto = require('node:crypto')
const AdmZip = require('adm-zip')

// 启动器自己下的 JRE 放这里，扫描时优先用
const extraRoots = []

const CACHE = new Map()

function exists(p) {
  try { return fs.existsSync(p) } catch { return false }
}

/** 读 JDK 的 release 文件拿真实主版本（java_home 会返回比请求更高的版本） */
function actualMajor(javaBin) {
  const home = path.dirname(path.dirname(javaBin))
  try {
    const text = fs.readFileSync(path.join(home, 'release'), 'utf8')
    const m = /JAVA_VERSION="?(\d+)/.exec(text)
    return m ? Number(m[1]) : null
  } catch {
    return null
  }
}

/** macOS 的 /usr/libexec/java_home 最靠谱，但它会"就近"返回更高版本，要自己核对 */
function macCandidate(major) {
  try {
    const home = execFileSync('/usr/libexec/java_home', ['-v', String(major)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const bin = path.join(home, 'bin', 'java')
    if (!exists(bin)) return null
    return actualMajor(bin) === major ? bin : null
  } catch {
    return null
  }
}

/** 其他平台退化成扫目录 + PATH */
function scanCandidate(major) {
  const roots = process.platform === 'win32'
    ? [process.env['ProgramFiles'] || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || '']
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', path.join(process.env.HOME || '', '.jdks')]
  for (const root of roots.filter(Boolean)) {
    let entries = []
    try { entries = fs.readdirSync(root) } catch { continue }
    for (const name of entries) {
      if (!name.includes(String(major))) continue
      const candidates = process.platform === 'win32'
        ? [path.join(root, name, 'bin', 'java.exe')]
        : [
            path.join(root, name, 'bin', 'java'),
            path.join(root, name, 'Contents', 'Home', 'bin', 'java'),
            path.join(root, name, 'jre', 'bin', 'java'),
          ]
      for (const c of candidates) if (exists(c) && actualMajor(c) === major) return c
    }
  }
  return null
}

/**
 * 按版本要求的 Java 大版本找 JRE，找不到就放宽到 21 / 17。
 * 真的什么都没有时交回 "java"，让系统 PATH 决定（可能在启动时报错，但那比静默失败好）。
 */
function findJava(major) {
  if (process.env.MC_JAVA) return process.env.MC_JAVA
  const key = String(major || 'any')
  if (CACHE.has(key)) return CACHE.get(key)

  // 统一走 listJavas：它已经把"启动器自己下的 JRE"排在系统 Java 前面
  const all = listJavas()
  const order = [...new Set([major, 21, 17, 25, 8].filter(Boolean))]
  for (const m of order) {
    const hit = all.find((x) => x.major === m)
    if (hit) {
      CACHE.set(key, hit.path)
      return hit.path
    }
  }
  CACHE.set(key, 'java')
  return 'java'
}

/**
 * 真的跑一下 java -version。
 * 光看目录和 release 文件不够——文件在、但二进制坏了/被隔离/架构不对，启动时才会炸。
 */
const verified = new Map()
function verifyJava(bin) {
  if (verified.has(bin)) return verified.get(bin)
  let result = null
  try {
    const r = spawnSync(bin, ['-version'], { encoding: 'utf8', timeout: 5000 })
    const out = (r.stdout || '') + (r.stderr || '')
    const m = /version "(\d+)/.exec(out)
    if (r.status === 0 && m) result = { major: Number(m[1]), banner: out.split('\n')[0].trim() }
  } catch {}
  verified.set(bin, result)
  return result
}

function listJavas(verify = false) {
  let roots = process.platform === 'darwin'
    ? [
        '/Library/Java/JavaVirtualMachines',
        path.join(process.env.HOME || '', '.jdks'),
        '/opt/homebrew/opt',
      ]
    : process.platform === 'win32'
      ? [
          process.env['ProgramFiles'] || 'C:\\Program Files',
          process.env['ProgramFiles(x86)'] || '',
          path.join(process.env.LOCALAPPDATA || '', 'Programs'),
        ]
      : ['/usr/lib/jvm', '/usr/java', path.join(process.env.HOME || '', '.jdks')]
  roots = [...extraRoots, ...roots]

  const found = new Map()
  for (const root of roots.filter(Boolean)) {
    let entries = []
    try { entries = fs.readdirSync(root) } catch { continue }
    for (const name of entries) {
      const base = path.join(root, name)
      const candidates = process.platform === 'darwin'
        ? [path.join(base, 'Contents', 'Home', 'bin', 'java'), path.join(base, 'bin', 'java')]
        : process.platform === 'win32'
          ? [path.join(base, 'bin', 'java.exe')]
          : [path.join(base, 'bin', 'java')]

      let bin = candidates.find((c) => exists(c))
      // 我们自己解压出来的结构多一层（temurin-21/jdk-21.x-jre/Contents/Home），再深一层找
      if (!bin) bin = findJavaBin(base)
      if (!bin) continue

      let major = actualMajor(bin)
      if (verify) {
        const check = verifyJava(bin)
        major = check ? check.major : null
      }
      if (major && !found.has(major)) found.set(major, bin)
    }
  }
  // PATH 上的那种也认一下
  if (!found.size) {
    try {
      const which = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['java'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      }).trim().split('\n')[0]
      if (which && exists(which)) {
        const major = actualMajor(which)
        if (major) found.set(major, which)
      }
    } catch {}
  }
  return [...found.entries()]
    .map(([major, bin]) => ({ major, path: bin, verified: verified.has(bin) && Boolean(verified.get(bin)) }))
    .sort((a, b) => a.major - b.major)
}

function registerJavaRoot(dir) {
  if (dir && !extraRoots.includes(dir)) extraRoots.unshift(dir)
  CACHE.clear()
}

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256')
  const st = fs.createReadStream(file)
  st.on('data', (c) => h.update(c))
  st.on('error', reject)
  st.on('end', () => resolve(h.digest('hex')))
})

/** 在解压出来的目录里找 bin/java */
function findJavaBin(dir) {
  const stack = [{ d: dir, depth: 0 }]
  while (stack.length) {
    const { d, depth } = stack.shift()
    if (depth > 4) continue
    const candidates = process.platform === 'win32'
      ? [path.join(d, 'bin', 'java.exe')]
      : [path.join(d, 'bin', 'java')]
    for (const c of candidates) if (exists(c)) return c
    let entries = []
    try {
      entries = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory())
    } catch {}
    for (const e of entries) stack.push({ d: path.join(d, e.name), depth: depth + 1 })
  }
  return null
}

/**
 * 从 Adoptium 下最新一版 JRE 并解压到 targetRoot。
 * 只给"这台机器一个 Java 都没有"的情况用——用户点一下，剩下的交给这里。
 */
async function installJava(major, targetRoot, onProgress = () => {}) {
  const { download } = require('./download.cjs')
  const os = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux'
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64'

  onProgress({ message: '查询最新 Java 版本' })
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?os=${os}&architecture=${arch}&image_type=jre`
  const res = await fetch(url, { headers: { 'User-Agent': 'worlddrop/0.3.0' } })
  if (!res.ok) throw new Error(`Adoptium 返回 ${res.status}`)
  const assets = await res.json()
  const pkg = assets?.[0]?.binary?.package
  if (!pkg?.link) throw new Error('Adoptium 没有返回可用的安装包')

  const sizeMb = Math.round((pkg.size || 0) / 1024 / 1024)
  onProgress({ message: '下载 Java {0}（约 {1} MB）', messageArgs: [String(major), String(sizeMb)] })
  await fs.promises.mkdir(targetRoot, { recursive: true })
  const archive = path.join(targetRoot, pkg.name)
  await download(pkg.link, archive)

  if (pkg.checksum) {
    onProgress({ message: '校验文件完整性' })
    const got = await sha256(archive)
    if (got !== pkg.checksum) {
      await fs.promises.rm(archive, { force: true })
      throw new Error('下载的 Java 包校验失败')
    }
  }

  onProgress({ message: '解压中' })
  const outDir = path.join(targetRoot, `temurin-${major}`)
  await fs.promises.rm(outDir, { recursive: true, force: true })
  await fs.promises.mkdir(outDir, { recursive: true })

  if (pkg.name.endsWith('.zip')) {
    new AdmZip(archive).extractAllTo(outDir, true)
  } else {
    execFileSync('tar', ['-xzf', archive, '-C', outDir], { stdio: 'ignore' })
  }
  await fs.promises.rm(archive, { force: true })

  const bin = findJavaBin(outDir)
  if (!bin) throw new Error('解压完了但没找到 java 可执行文件')

  registerJavaRoot(targetRoot)
  onProgress({ message: 'Java {0} 装好了', messageArgs: [String(major)] })
  return bin
}

module.exports = { findJava, listJavas, installJava, registerJavaRoot }
