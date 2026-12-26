const { app, BrowserWindow, ipcMain, shell, clipboard, safeStorage, protocol, net } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { pathToFileURL } = require('node:url')
const crypto = require('node:crypto')
const AdmZip = require('adm-zip')
const { installVersion } = require('./mc/install.cjs')
const { installFabric } = require('./mc/fabric.cjs')
const { installForge } = require('./mc/forge.cjs')
const { installNeoForge } = require('./mc/neoforge.cjs')
const { launch: launchMc } = require('./mc/launch.cjs')
const { findJava, listJavas, installJava, registerJavaRoot } = require('./mc/java.cjs')
const { resolveVersion } = require('./mc/version.cjs')
const { readRequirements, loaderCompatible, satisfies } = require('./mc/jarmeta.cjs')
const { sha512File } = require('./mc/download.cjs')
const { scanMods, readJarMeta, detectLoader, setCacheFile, flushCache } = require('./mc/modscan.cjs')
const { setCancelled, isCancelled, throwIfCancelled } = require('./mc/download.cjs')
const { readLevelDat, readLevelDatBuffer } = require('./mc/nbt.cjs')
const auth = require('./mc/auth.cjs')

/** 内置 client_id 优先；没有才让用户在设置里填 */
function builtinClientId() {
  const fromEnv = String(process.env.WD_MS_CLIENT_ID || '').trim()
  if (fromEnv) return fromEnv
  try { return String(require('./ms-config.cjs').clientId || '').trim() } catch { return '' }
}
const fsSync = require('node:fs')
const os = require('node:os')

// 模块页面用自定义协议加载，避免把模块文件塞进 app 包，也避开 file:// 的跨源问题
protocol.registerSchemesAsPrivileged([
  { scheme: 'wdmod', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

// 测试用：把数据目录指到临时位置，绝不碰用户真实的世界清单
if (process.env.WORLDROP_USER_DATA) {
  app.setPath('userData', process.env.WORLDROP_USER_DATA)
}

const DEFAULT_MEMORY = 3072
/** 内存可调区间：物理内存的 20%–80%，按 512MB 对齐 */
function memoryBounds() {
  const totalMB = os.totalmem() / 1048576
  const min = Math.max(1024, Math.ceil((totalMB * 0.2) / 512) * 512)
  const max = Math.max(min + 512, Math.floor((totalMB * 0.8) / 512) * 512)
  return { min, max, totalMB: Math.round(totalMB) }
}
/** 没设置过时给物理内存的 75% */
function defaultMemoryMB() {
  const { min, max, totalMB } = memoryBounds()
  const want = Math.round((totalMB * 0.75) / 512) * 512
  return Math.min(max, Math.max(min, want))
}
function clampMemory(mb) {
  const { min, max } = memoryBounds()
  const n = Math.round((Number(mb) || defaultMemoryMB()) / 512) * 512
  return Math.min(max, Math.max(min, n))
}
const { analyzeCrash, readCrashSummary } = require('./mc/crash.cjs')
const ROOT = path.join(__dirname, '..')
const APP_VERSION = (() => { try { return require('../package.json').version } catch { return '0.0.0' } })()
const UA = `worlddrop/${APP_VERSION}`
const MODRINTH = 'https://api.modrinth.com/v2'
// 按顺序分配色相，头几个世界不会撞色
const HUES = [148, 198, 258, 28, 340, 172, 8, 224]
const LOADER_TEXT = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: '原版', auto: '未定', iris: 'Iris' }

const dataDir = () => app.getPath('userData')
const storeFile = () => path.join(dataDir(), 'worlds.json')
const settingsFile = () => path.join(dataDir(), 'settings.json')
const worldDir = (id) => path.join(dataDir(), 'worlds', id)
/* ────────────────────────── modules ────────────────────────── */

const modulesDir = () => path.join(dataDir(), 'modules')
const MODULE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/

function sanitizeModuleId(v) {
  const id = String(v || '').trim().toLowerCase()
  return MODULE_ID.test(id) ? id : null
}

function readModuleManifestSync(dir) {
  try {
    const raw = fsSync.readFileSync(path.join(dir, 'module.json'), 'utf8')
    const meta = JSON.parse(raw)
    const id = sanitizeModuleId(meta.id)
    if (!id) return null
    const entry = String(meta.entry || 'index.html').replace(/^[/\\]+/, '')
    if (!entry || entry.includes('..')) return null
    if (!fsSync.existsSync(path.join(dir, entry))) return null
    return {
      id,
      name: String(meta.name || id).slice(0, 60),
      version: String(meta.version || ''),
      entry,
      icon: meta.icon ? String(meta.icon) : null,
      logo: meta.logo ? String(meta.logo) : null,
      description: String(meta.description || '').slice(0, 200),
      path: dir,
    }
  } catch {
    return null
  }
}

/** 从 zip 里找 module.json（支持 module.json 在根目录或单层文件夹里） */
function readModuleZipMeta(zip, names) {
  const manifests = names
    .filter((n) => /(^|\/)module\.json$/i.test(n))
    .sort((a, b) => a.split('/').length - b.split('/').length)
  for (const manifestPath of manifests) {
    let meta
    try { meta = JSON.parse(zip.readAsText(manifestPath)) } catch { continue }
    const id = sanitizeModuleId(meta.id)
    if (!id) continue
    const dir = manifestPath.includes('/') ? manifestPath.slice(0, manifestPath.lastIndexOf('/')) : ''
    const entry = String(meta.entry || 'index.html').replace(/^[/\\]+/, '')
    if (!entry || entry.includes('..')) continue
    const entryPath = dir ? `${dir}/${entry}` : entry
    if (!names.includes(entryPath)) continue
    return {
      id,
      name: String(meta.name || id).slice(0, 60),
      version: String(meta.version || ''),
      entry,
      icon: meta.icon ? String(meta.icon) : null,
      logo: meta.logo ? String(meta.logo) : null,
      description: String(meta.description || '').slice(0, 200),
    }
  }
  return null
}

/** 拒绝 zip-slip 和符号链接 */
function validateModuleZip(zip) {
  for (const entry of zip.getEntries()) {
    const name = String(entry.entryName || '').replace(/\\/g, '/')
    if (!name) continue
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..')) {
      throw new Error('模块 zip 里有不安全的路径')
    }
    const mode = (entry.header?.attr >>> 16) & 0xffff
    if ((mode & 0o170000) === 0o120000) throw new Error('模块 zip 不能包含符号链接')
  }
}

/** 解压后的模块根目录：根目录、单层子目录；多个 module.json 则拒绝 */
async function findModuleRoot(dir) {
  const found = []
  const walk = async (d, depth) => {
    if (depth > 3) return
    if (fsSync.existsSync(path.join(d, 'module.json'))) {
      if (readModuleManifestSync(d)) found.push(d)
      return
    }
    let entries = []
    try { entries = await fs.readdir(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === '__MACOSX') continue
      await walk(path.join(d, e.name), depth + 1)
    }
  }
  await walk(dir, 0)
  if (found.length > 1) throw new Error('模块 zip 里有多个 module.json')
  return found[0] || null
}

async function copyModuleIntoPlace(src, meta) {
  const root = modulesDir()
  await fs.mkdir(root, { recursive: true })
  const target = path.join(root, meta.id)
  const tmp = path.join(root, `.install-${meta.id}-${process.pid}-${Date.now()}`)
  try {
    await fs.cp(src, tmp, { recursive: true, dereference: true })
    await fs.rm(target, { recursive: true, force: true })
    await fs.rename(tmp, target)
  } catch (err) {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw err
  }
  const installed = readModuleManifestSync(target)
  if (!installed) throw new Error('安装在复制后校验失败')
  return installed
}

async function listModules() {
  const root = modulesDir()
  let names = []
  try { names = await fs.readdir(root) } catch { return [] }
  const out = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const dir = path.join(root, name)
    try {
      if (!(await fs.stat(dir)).isDirectory()) continue
    } catch { continue }
    const meta = readModuleManifestSync(dir)
    if (meta) out.push(meta)
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  return out
}

async function installModule(src) {
  const stat = await fs.stat(src).catch(() => null)
  if (stat?.isDirectory()) {
    const meta = readModuleManifestSync(src)
    if (!meta) throw new Error('模块缺少 module.json，或 entry 文件不存在')
    return copyModuleIntoPlace(src, meta)
  }
  if (stat?.isFile() && path.extname(src).toLowerCase() === '.zip') {
    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'worlddrop-module-'))
    try {
      let zip
      try { zip = new AdmZip(src) } catch { throw new Error('模块 zip 打不开') }
      validateModuleZip(zip)
      zip.extractAllTo(work, true)
      const root = await findModuleRoot(work)
      if (!root) throw new Error('zip 里没有有效的 module.json，或 entry 文件不存在')
      const meta = readModuleManifestSync(root)
      if (!meta) throw new Error('模块缺少 module.json，或 entry 文件不存在')
      return await copyModuleIntoPlace(root, meta)
    } finally {
      await fs.rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }
  throw new Error('模块必须是文件夹或 zip')
}
async function removeModule(id) {
  const clean = sanitizeModuleId(id)
  if (!clean) throw new Error('模块 id 不对')
  await fs.rm(path.join(modulesDir(), clean), { recursive: true, force: true })
  return true
}



/* ────────────────────────── store ────────────────────────── */

/** 当前启动身份：优先正版账号，否则用离线名 */
async function currentIdentity() {
  const st = await readSettings()
  if (st.account && st.account.uuid && st.account.name) {
    return { type: 'premium', name: st.account.name, uuid: st.account.uuid }
  }
  const name = (st.playerName || 'Player').trim() || 'Player'
  return { type: 'offline', name, uuid: auth.offlineUuid(name) }
}

/** 老世界没有 accountMode，统一按离线世界迁移（幂等） */
async function migrateWorldModes(store, playerName) {
  let changed = false
  for (const w of store.worlds || []) {
    if (w.accountMode === 'offline' || w.accountMode === 'premium') continue
    w.accountMode = 'offline'
    w.offlineName = w.offlineName || playerName
    changed = true
  }
  if (changed) await writeStore(store)
  return store
}

async function readStore() {
  const file = storeFile()
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (e) {
    // 主文件读不出来时先退回备份，绝不要直接返回空表——
    // 空表一旦被后续写回，用户的世界清单就真的没了
    try {
      const bak = JSON.parse(await fs.readFile(`${file}.bak`, 'utf8'))
      console.warn('[store] 主文件读取失败，已从 .bak 恢复:', e.message)
      return bak
    } catch {
      console.error('[store] 主文件和备份都读不出来:', e.message)
      return { worlds: [] }
    }
  }
}

/**
 * 写入串行化 + 墓碑/合并保护：
 * 旧清单不能覆盖刚创建的世界，也不能复活刚删掉的世界
 */
let writeQueue = Promise.resolve()
let writeSeq = 0
/** 进程内墓碑：删除后，任何拿着旧清单的写入都不能把它复活 */
const removedTombstones = new Set()

/** 从调用栈里找第一个 main.cjs 帧，复现时能直接看到是谁写的 */
function storeCaller() {
  const frames = String(new Error().stack || '')
    .split('\n').slice(1).map((s) => s.trim()).filter(Boolean)
  let seenSelf = false
  for (const frame of frames) {
    if (!seenSelf) {
      if (frame.includes('writeStore')) seenSelf = true
      continue
    }
    if (frame.includes('main.cjs:')) return frame.replace(/^at\s+/, '')
  }
  return frames[1] ? frames[1].replace(/^at\s+/, '') : 'unknown'
}

/** 每条写入都留痕：时间、调用来源、写入条数、磁盘条数、补回/删除的 id */
function traceStore(entry) {
  const line = JSON.stringify(entry)
  console.log('[store]', line)
  try {
    fsSync.mkdirSync(dataDir(), { recursive: true })
    const traceFile = path.join(dataDir(), 'worlds-trace.log')
    // 日志只留最近 2MB，避免长期使用把磁盘写满
    try {
      if (fsSync.statSync(traceFile).size > 2 * 1024 * 1024) {
        fsSync.renameSync(traceFile, `${traceFile}.1`)
      }
    } catch {}
    fsSync.appendFileSync(traceFile, `${line}\n`)
  } catch {}
}

async function readStoreFile(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { return null }
}

/** 写入串行化：同一时刻只允许一个写事务，临时文件名也按序递增 */
async function writeStore(store, opts = {}) {
  const caller = storeCaller()
  const run = writeQueue.then(() => writeStoreLocked(store, { ...opts, caller }))
  writeQueue = run.catch(() => {})
  return run
}

async function writeStoreLocked(store, opts) {
  await fs.mkdir(dataDir(), { recursive: true })
  const file = storeFile()
  const caller = opts.caller || 'unknown'
  const prev = await readStoreFile(file)
  const before = Array.isArray(prev?.worlds) ? prev.worlds : []

  if (!Array.isArray(store.worlds)) store.worlds = []
  // 删除过的世界立刻失效，旧清单里即使还带着也不能写回来
  if (removedTombstones.size) {
    store.worlds = store.worlds.filter((w) => w && !removedTombstones.has(w.id))
  }

  // 乐观合并：这次写入可能基于一份旧清单。
  // 磁盘上还有、这次没带、又不是用户主动删掉的世界，按原位置补回来。
  const incoming = new Set(store.worlds.map((w) => w && w.id).filter(Boolean))
  const removed = new Set(opts.removedIds || [])
  let merged = 0
  for (let i = 0; i < before.length; i++) {
    const w = before[i]
    if (!w || !w.id || incoming.has(w.id) || removed.has(w.id) || removedTombstones.has(w.id)) continue
    const at = Math.min(i, store.worlds.length)
    store.worlds.splice(at, 0, w)
    incoming.add(w.id)
    merged++
  }

  const empty = store.worlds.length === 0
  // 并发删除时，最后一个写入者不一定就是看到空表的那个人；
  // 只要磁盘上剩下的世界都已经被墓碑/本次删除覆盖，就允许写空表
  const allRemoved = before.every((w) => !w?.id || removed.has(w.id) || removedTombstones.has(w.id))
  if (empty && opts.allowEmpty !== true && !allRemoved && before.length > 0) {
    traceStore({ t: new Date().toISOString(), caller, action: 'refuse-empty', before: before.length, merged })
    return
  }

  // 清空前留档：只有用户主动删掉最后一个世界才会走到这里
  if (empty && before.length > 0) {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      await fs.writeFile(`${file}.cleared-${stamp}`, JSON.stringify(prev, null, 2))
      console.warn('[store] 世界清单被清空，旧文件已留档:', stamp)
    } catch {}
  }

  const json = JSON.stringify(store, null, 2)
  const tmp = `${file}.${process.pid}.${++writeSeq}.tmp`
  await fs.writeFile(tmp, json)
  // 主文件解析失败时不要把损坏内容覆盖到 .bak，否则最后一份好备份也没了
  if (prev) { try { await fs.copyFile(file, `${file}.bak`) } catch {} }
  await fs.rename(tmp, file)

  traceStore({
    t: new Date().toISOString(),
    caller,
    action: 'write',
    before: before.length,
    incoming: store.worlds.length,
    merged: merged || undefined,
    removed: removed.size ? [...removed] : undefined,
    empty: empty || undefined,
    ids: store.worlds.map((w) => w.id).slice(0, 20),
  })
}

/* 账号令牌用系统钥匙串加密后再落盘（macOS 走 Keychain）。
   文件里只留密文 tokenBlob，磁盘上再也看不到 refreshToken 明文。 */
/**
 * 钥匙串访问很贵：macOS 每次解密都可能弹一次授权框。
 * 所以进程内缓存一份，只有 token 真变了才重新加密。
 */
let tokenCache = null      // { accessToken, refreshToken }
let tokenBlobCache = null  // 与之对应的密文

function sealAccount(account) {
  if (!account) return account
  const { accessToken, refreshToken, ...rest } = account
  if (!accessToken && !refreshToken) return rest
  try {
    if (!safeStorage.isEncryptionAvailable()) return { ...rest, accessToken, refreshToken }
    // token 没变就复用上一次的密文，避免重复碰钥匙串
    if (tokenBlobCache && tokenCache
      && tokenCache.accessToken === accessToken
      && tokenCache.refreshToken === refreshToken) {
      return { ...rest, tokenBlob: tokenBlobCache }
    }
    const blob = safeStorage.encryptString(JSON.stringify({ accessToken, refreshToken })).toString('base64')
    tokenCache = { accessToken, refreshToken }
    tokenBlobCache = blob
    return { ...rest, tokenBlob: blob }
  } catch {
    return { ...rest, accessToken, refreshToken }
  }
}

function hydrateAccount(account) {
  if (!account) return account
  if (!account.tokenBlob) return account
  // 同一个密文只解一次，之后直接用缓存
  if (tokenBlobCache === account.tokenBlob && tokenCache) {
    return { ...account, ...tokenCache }
  }
  try {
    const raw = safeStorage.decryptString(Buffer.from(account.tokenBlob, 'base64'))
    const { accessToken, refreshToken } = JSON.parse(raw)
    tokenCache = { accessToken, refreshToken }
    tokenBlobCache = account.tokenBlob
    return { ...account, accessToken, refreshToken }
  } catch {
    // 钥匙串解不开（换了机器或用户），当作未登录
    return { ...account, accessToken: null, refreshToken: null }
  }
}

async function readSettings() {
  try {
    const raw = JSON.parse(await fs.readFile(settingsFile(), 'utf8'))
    if (raw && raw.account) raw.account = hydrateAccount(raw.account)
    return raw
  } catch { return {} }
}

async function writeSettings(next) {
  await fs.mkdir(dataDir(), { recursive: true })
  const out = next && next.account ? { ...next, account: sealAccount(next.account) } : next
  await fs.writeFile(settingsFile(), JSON.stringify(out, null, 2))
}

// 老版本把 token 明文存在文件里，启动时顺手封存一次
async function sealLegacyAccount() {
  try {
    const raw = JSON.parse(await fs.readFile(settingsFile(), 'utf8'))
    if (raw?.account && (raw.account.refreshToken || raw.account.accessToken)) {
      await writeSettings(raw)
    }
  } catch {}
}

/* ────────────────────────── sniffer ────────────────────────── */

const ICON_EXT = /\.(png|jpe?g|webp)$/i

function iconFromZip(zip, names, candidates) {
  for (const c of candidates) {
    if (!c || !names.includes(c)) continue
    try {
      const entry = zip.getEntry(c)
      if (!entry || entry.header.size > 256 * 1024) continue
      const buf = zip.readFile(entry)
      if (!buf) continue
      const mime = c.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
      return `data:${mime};base64,${buf.toString('base64')}`
    } catch {}
  }
  return null
}

function sniffJar(zip, names, filename) {
  const has = (n) => names.includes(n)
  const tomlName = has('META-INF/neoforge.mods.toml') ? 'META-INF/neoforge.mods.toml'
    : has('META-INF/mods.toml') ? 'META-INF/mods.toml' : null
  let req = null
  try { req = readRequirements(zip, names, tomlName) } catch {}

  if (has('fabric.mod.json')) {
    let j = {}
    try { j = JSON.parse(zip.readAsText('fabric.mod.json')) } catch {}
    return {
      kind: 'mod',
      loaderHint: 'fabric',
      title: j.name || j.id || filename,
      modIds: [j.id].filter(Boolean),
      version: j.version || null,
      req,
      icon: iconFromZip(zip, names, [j.icon, 'icon.png', 'logo.png', 'assets/icon.png']),
    }
  }
  if (has('quilt.mod.json')) return { kind: 'mod', loaderHint: 'quilt', title: filename }

  const toml = has('META-INF/neoforge.mods.toml') ? 'META-INF/neoforge.mods.toml'
    : has('META-INF/mods.toml') ? 'META-INF/mods.toml' : null
  if (toml) {
    let title = filename
    let modId = null
    let logo = null
    try {
      const text = zip.readAsText(toml)
      title = (/^\s*displayName\s*=\s*"([^"]+)"/m.exec(text) || [])[1] || title
      modId = (/^\s*modId\s*=\s*"([^"]+)"/m.exec(text) || [])[1] || null
      logo = (/^\s*logoFile\s*=\s*"([^"]+)"/m.exec(text) || [])[1] || null
    } catch {}
    return {
      kind: 'mod',
      loaderHint: toml.includes('neoforge') ? 'neoforge' : 'forge',
      title,
      modIds: modId ? [modId] : [],
      req,
      icon: iconFromZip(zip, names, [logo, 'icon.png', 'logo.png']),
    }
  }
  if (has('mcmod.info')) return { kind: 'mod', loaderHint: 'forge', title: filename, req }
  if (has('plugin.yml') || has('paper-plugin.yml')) return { kind: 'plugin', title: filename }

  return null
}




/**
 * 预装好的环境能不能直接用
 * 命中就把文件复制进世界，并返回 true —— 省掉一次下载
 */



/** 下载某个 Modrinth 版本的主文件到临时目录，读它声明的依赖与冲突 */
/** 只保留版本号的数字部分：1.11.7+mc26.3 → 1.11.7 */
function baseVersion(v) {
  const hit = String(v || '').match(/^[0-9]+(?:\.[0-9]+)*/)
  return hit ? hit[0] : String(v || '')
}

/** 从 jar 里直接取 fabric.mod.json 的关键字段（readJarMeta 只给依赖列表，没有 breaks/version） */
function readFabricManifest(jarPath) {
  try {
    const zip = new AdmZip(jarPath)
    const names = zip.getEntries().map((e) => e.entryName)
    if (!names.includes('fabric.mod.json')) return null
    const raw = JSON.parse(zip.readAsText('fabric.mod.json'))
    return { version: raw.version || null, depends: raw.depends || {}, breaks: raw.breaks || {} }
  } catch {
    return null
  }
}


/** 从版本列表里挑一个和 iris 兼容的 sodium：先看依赖，再看它在 fabric.mod.json 里声明的 breaks */


/**
 * 启动前检查 Iris 和 Sodium 能不能共存
 * Sodium 在 fabric.mod.json 里声明 breaks.iris，版本对不上游戏会直接崩，
 * 这里把冲突的 Sodium 临时停用（改名 .disabled），至少让游戏能起
 */
async function guardShaderPair(world) {
  const dir = path.join(worldDir(world.id), 'mods')
  let files = []
  try { files = await fs.readdir(dir) } catch { return null }
  const sodiumFiles = files.filter((f) => /^sodium/i.test(f) && f.endsWith('.jar'))
  const irisFile = files.find((f) => /^iris/i.test(f) && f.endsWith('.jar'))
  if (!sodiumFiles.length || !irisFile) return null
  const irisMeta = readFabricManifest(path.join(dir, irisFile))
  if (!irisMeta?.version) return null

  const disabled = []
  for (const file of sodiumFiles) {
    const meta = readFabricManifest(path.join(dir, file))
    const breaks = meta?.breaks?.iris
    if (!breaks) continue
    if (!satisfies(baseVersion(irisMeta.version), breaks)) continue
    try {
      await fs.rename(path.join(dir, file), path.join(dir, `${file}.disabled`))
      const rec = (world.mods || []).find((m) => m.filename === file)
      if (rec) rec.enabled = false
      disabled.push(file)
    } catch {}
  }
  if (!disabled.length) return null
  return `Sodium 与 Iris ${irisVersionText(irisMeta.version)} 版本不兼容，本次已停用 ${disabled.length} 个 Sodium 构建`
}

/** 只取版本号的数字部分，用于提示文案 */
function irisVersionText(v) {
  return baseVersion(v)
}

/** 世界级数据包同步到每个存档的 datapacks/ —— 游戏只认存档目录里的 */
async function syncDatapacks(world) {
  const src = path.join(worldDir(world.id), 'datapacks')
  let packs = []
  try { packs = await fs.readdir(src) } catch { return }
  packs = packs.filter((f) => f.endsWith('.zip') || !f.startsWith('.'))
  if (!packs.length) return
  const savesDir = path.join(worldDir(world.id), 'saves')
  let saves = []
  try { saves = await fs.readdir(savesDir) } catch { return }
  for (const save of saves) {
    if (save.startsWith('.')) continue
    const target = path.join(savesDir, save, 'datapacks')
    await fs.mkdir(target, { recursive: true })
    for (const pack of packs) {
      const from = path.join(src, pack)
      const to = path.join(target, pack)
      try {
        const st = await fs.stat(from)
        if (!st.isFile()) continue
        await fs.copyFile(from, to)
      } catch {}
    }
  }
}

/**
 * 找出目录下的存档目录（含 level.dat）
 * 支持直接是存档目录、外套一层文件夹、并列多个存档三种情况
 */
function collectSaveDirs(root, maxDepth = 2) {
  const out = []
  const walk = (dir, depth) => {
    if (fsSync.existsSync(path.join(dir, 'level.dat'))) { out.push(dir); return }
    if (depth >= maxDepth) return
    let names = []
    try { names = fsSync.readdirSync(dir) } catch { return }
    for (const name of names) {
      if (name.startsWith('.')) continue
      const sub = path.join(dir, name)
      try { if (!fsSync.statSync(sub).isDirectory()) continue } catch { continue }
      walk(sub, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

function sniffOne(filePath) {
  const filename = path.basename(filePath)
  const ext = path.extname(filename).toLowerCase()
  const base = { path: filePath, filename, icon: null, title: filename, meta: {} }

  // 皮肤：单张 PNG，按 64×64 / 64×32 认（用文件头里的宽高）
  if (ext === '.png') {
    try {
      const fd = fsSync.openSync(filePath, 'r')
      const head = Buffer.alloc(24)
      fsSync.readSync(fd, head, 0, 24, 0)
      fsSync.closeSync(fd)
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
      if (isPng) {
        const w = head.readUInt32BE(16)
        const h = head.readUInt32BE(20)
        if (w === 64 && (h === 64 || h === 32)) {
          return { ...base, kind: 'skin', title: filename, meta: { width: w, height: h } }
        }
      }
    } catch {}
  }

  // 存档文件夹：有 level.dat 就认，图标用存档自带的 icon.png
  try {
    if (fsSync.statSync(filePath).isDirectory()) {
      // 模块文件夹：有 module.json 就优先按模块认，不再当存档/世界包
      const moduleDir = readModuleManifestSync(filePath)
      if (moduleDir) {
        return { ...base, kind: 'module', title: moduleDir.name, meta: { moduleId: moduleDir.id, version: moduleDir.version, entry: moduleDir.entry } }
      }
      const bundleJson = path.join(filePath, 'world.json')
      if (fsSync.existsSync(bundleJson)) {
        let meta = {}
        try { meta = JSON.parse(fsSync.readFileSync(bundleJson, 'utf8')) } catch {}
        return { ...base, kind: 'worldbundle', title: meta.name || filename, meta: { version: meta.mcVersion } }
      }
      // 打包出来的世界包总目录：带 worlDrop.json，或者子目录里有 world.json
      const hasChildBundle = (() => {
        try {
          return fsSync.readdirSync(filePath).some((n) => {
            if (n.startsWith('.')) return false
            const sub = path.join(filePath, n)
            try { return fsSync.statSync(sub).isDirectory() && fsSync.existsSync(path.join(sub, 'world.json')) } catch { return false }
          })
        } catch { return false }
      })()
      if (fsSync.existsSync(path.join(filePath, 'worlDrop.json')) || hasChildBundle) {
        return { ...base, kind: 'worldbundle', title: filename, meta: {} }
      }

      const levelDat = path.join(filePath, 'level.dat')
      if (!fsSync.existsSync(levelDat)) {
        // 解压出来的文件夹常常多套一层，或者里面并列好几个存档
        const found = collectSaveDirs(filePath, 2)
        if (!found.length) return { ...base, kind: 'unknown' }
        if (found.length === 1) {
          return sniffOne(found[0])
        }
        return { ...base, kind: 'savedirset', title: filename, meta: { count: found.length } }
      }
      let data = null
      try { data = readLevelDat(levelDat) } catch {}
      let icon = null
      try {
        const iconPath = path.join(filePath, 'icon.png')
        if (fsSync.existsSync(iconPath)) {
          icon = `data:image/png;base64,${fsSync.readFileSync(iconPath).toString('base64')}`
        }
      } catch {}
      return {
        path: filePath,
        filename,
        kind: 'savedir',
        icon,
        title: data?.LevelName || filename,
        meta: { version: data?.Version?.Name || null },
      }
    }
  } catch {}

  if (!['.jar', '.zip', '.mrpack'].includes(ext)) return { ...base, kind: 'unknown' }

  let zip
  try { zip = new AdmZip(filePath) } catch {
    return { ...base, kind: ext === '.jar' ? 'unknown' : 'unknown' }
  }
  let names = []
  try { names = zip.getEntries().map((e) => e.entryName) } catch {
    return { ...base, kind: 'unknown' }
  }

  // 模块 zip（module.json 可以在根目录，也可以在单层文件夹里）
  const moduleZip = readModuleZipMeta(zip, names)
  if (moduleZip) {
    return {
      ...base,
      kind: 'module',
      title: moduleZip.name,
      meta: { moduleId: moduleZip.id, version: moduleZip.version, entry: moduleZip.entry },
    }
  }

  // whole-instance bundle
  if (names.includes('modrinth.index.json')) return { ...base, kind: 'modpack' }

  // worlDrop 自己打出来的世界包
  if (names.some((n) => /(^|\/)world\.json$/.test(n))) {
    return { ...base, kind: 'worldbundlezip', title: filename.replace(/\.zip$/i, ''), meta: {} }
  }

  // 整个存档目录打包成的 zip：里面任何一层有 level.dat 就算
  const levelEntry = names.find((n) => /(^|\/)level\.dat$/.test(n))
  if (levelEntry) {
    let data = null
    try { data = readLevelDatBuffer(zip.readFile(levelEntry)) } catch {}
    return {
      ...base,
      kind: 'savezip',
      title: data?.LevelName || filename.replace(/\.zip$/i, ''),
      meta: { version: data?.Version?.Name || null },
    }
  }

  const mod = sniffJar(zip, names, filename)
  if (mod) return { ...base, ...mod }

  // shader packs
  if (names.some((n) => n.startsWith('shaders/') && (n.endsWith('.fsh') || n.endsWith('.vsh') || n.endsWith('.glsl') || n.endsWith('.json')))) {
    return { ...base, kind: 'shaderpack', title: filename.replace(/\.zip$/i, ''), icon: iconFromZip(zip, names, ['icon.png', 'pack.png']) }
  }

  // resource pack / data pack
  if (names.includes('pack.mcmeta')) {
    let meta = {}
    try { meta = JSON.parse(zip.readAsText('pack.mcmeta'))?.pack ?? {} } catch {}
    const hasAssets = names.some((n) => n.startsWith('assets/'))
    const hasData = names.some((n) => n.startsWith('data/'))
    return {
      ...base,
      kind: hasAssets || !hasData ? 'resourcepack' : 'datapack',
      title: filename.replace(/\.zip$/i, ''),
      packFormat: typeof meta?.pack_format === 'number' ? meta.pack_format : null,
      meta,
      icon: iconFromZip(zip, names, ['pack.png', 'icon.png']),
    }
  }

  return { ...base, kind: 'unknown' }
}


/* ─────────────── 联网状态 ─────────────── */

let netOnline = true
let netCheckedAt = 0

async function probeOnline() {
  // 测试用：环境变量或数据目录里的 .force-offline 文件都能假装断网
  if (process.env.WD_FORCE_OFFLINE === '1') return false
  try { if (fsSync.existsSync(path.join(dataDir(), '.force-offline'))) return false } catch {}

  // 先问 Mojang（下载游戏本来就要它），再退回 Modrinth；任一通就算在线
  const targets = [
    'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
    'https://api.modrinth.com/v2/tag/game_version',
  ]
  for (const url of targets) {
    try {
      const res = await net.fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(4000),
        headers: { 'User-Agent': UA, Range: 'bytes=0-0' },
      })
      if (res.ok || res.status === 206) return true
    } catch {}
  }
  return false
}

/* ────────────────────────── modrinth ────────────────────────── */

// Modrinth 的 project / version 元数据在一次拖拽里会被重复请求很多次
// （选版本、补依赖、Fabric API、jar 内依赖反查）。做短期缓存 + 并发去重，
// 只缓存成功结果，失败的下一次仍然重试。
const mfetchCache = new Map()
const MFETCH_TTL = 2 * 60 * 1000

function mfetch(pathname) {
  const now = Date.now()
  const hit = mfetchCache.get(pathname)
  if (hit && hit.expires > now) return hit.promise
  const promise = (async () => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 15000)
    try {
      const res = await net.fetch(MODRINTH + pathname, { headers: { 'User-Agent': UA }, signal: ctrl.signal })
      if (!res.ok) throw new Error(`Modrinth ${res.status} ${pathname}`)
      return await res.json()
    } finally {
      clearTimeout(timer)
    }
  })().catch((err) => {
    const cur = mfetchCache.get(pathname)
    if (cur && cur.promise === promise) mfetchCache.delete(pathname)
    throw err
  })
  mfetchCache.set(pathname, { promise, expires: now + MFETCH_TTL })
  if (mfetchCache.size > 400) {
    const first = mfetchCache.keys().next().value
    if (first !== undefined) mfetchCache.delete(first)
  }
  return promise
}

async function bestVersion(projectId, mcVersion, loaders) {
  const qs = new URLSearchParams()
  qs.set('game_versions', JSON.stringify([mcVersion]))
  if (loaders && loaders.length) qs.set('loaders', JSON.stringify(loaders))
  const list = await mfetch(`/project/${projectId}/version?${qs}`)
  if (!Array.isArray(list) || list.length === 0) return null
  return list.sort((a, b) => new Date(b.date_published) - new Date(a.date_published))[0]
}

const DOWNLOAD_STALL_MS = Math.max(5000, Number(process.env.WORLDROP_DOWNLOAD_STALL_MS) || 20000)
const DOWNLOAD_MAX_MS = Math.max(10000, Number(process.env.WORLDROP_DOWNLOAD_MAX_MS) || 120000)
const DOWNLOAD_RETRIES = Math.max(0, Number(process.env.WORLDROP_DOWNLOAD_RETRIES) || 2)
// 先默认关闭 Range。实测单连接和 4 段并发速度基本持平，而 Range 失败会回退整包；
// 只有确认某条线路单连接被限速时才用 WORLDROP_RANGE_DOWNLOAD=1 打开。
const RANGE_DOWNLOAD = process.env.WORLDROP_RANGE_DOWNLOAD === '1'
const RANGE_MIN_BYTES = 512 * 1024
const RANGE_PARTS = 4
const downloadStats = []
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))

/** 带「无数据超时 + 总时限」的请求；慢但持续有数据不会被误杀，彻底卡住才会退出。 */
async function fetchBufferWithLimits(url, init = {}, { expectedStatus = 200, stallMs = DOWNLOAD_STALL_MS, totalMs = DOWNLOAD_MAX_MS, onBytes } = {}) {
  const ctrl = new AbortController()
  let stallTimer = null
  const totalTimer = setTimeout(() => ctrl.abort(), totalMs)
  const armStall = () => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => ctrl.abort(), stallMs)
  }
  armStall()
  try {
    const res = await net.fetch(url, { ...init, signal: ctrl.signal })
    if (expectedStatus && res.status !== expectedStatus) {
      try { await res.body?.cancel() } catch {}
      const err = new Error(`download ${res.status}`)
      err.status = res.status
      throw err
    }
    if (!res.ok) {
      const err = new Error(`download ${res.status}`)
      err.status = res.status
      throw err
    }
    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer())
      armStall()
      onBytes?.(buf.length)
      return { status: res.status, buf }
    }
    const reader = res.body.getReader()
    const chunks = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      armStall()
      const chunk = Buffer.from(value)
      chunks.push(chunk)
      onBytes?.(chunk.length)
    }
    return { status: res.status, buf: Buffer.concat(chunks) }
  } finally {
    clearTimeout(stallTimer)
    clearTimeout(totalTimer)
  }
}

/** 普通 GET：失败重试，整次下载与所有重试共用总时限。 */
async function fetchWhole(url, deadline, onBytes) {
  let lastErr = null
  for (let attempt = 0; attempt <= DOWNLOAD_RETRIES; attempt++) {
    const remaining = deadline - Date.now()
    if (remaining < 1000) break
    try {
      const { status, buf } = await fetchBufferWithLimits(url, { headers: { 'User-Agent': UA } }, {
        expectedStatus: 200,
        totalMs: remaining,
        onBytes,
      })
      return { buf, status, attempts: attempt + 1 }
    } catch (e) {
      lastErr = e
      if (e && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) break
      if (attempt < DOWNLOAD_RETRIES) await sleepMs(500 * (attempt + 1))
    }
  }
  throw lastErr || new Error('download aborted')
}

async function downloadTo(url, dest, sha512, size, onProgress) {
  const started = Date.now()
  const deadline = started + DOWNLOAD_MAX_MS
  const total = Number(size)
  let buf = null
  let status = null
  let attempts = 0
  let usedRange = false
  let fallback = false
  let skipped = false

  // 同一目标已经存在且 sha512 一致：不重复下载（依赖扫描/重复拖拽时很常见）
  if (sha512) {
    try {
      const st = await fs.stat(dest)
      if (!Number.isFinite(total) || st.size === total) {
        const h = crypto.createHash('sha512').update(await fs.readFile(dest)).digest('hex')
        if (h === sha512.toLowerCase()) {
          skipped = true
          const record = { url, dest, bytes: st.size, range: false, fallback: false, skipped, attempts: 0, ms: Date.now() - started }
          downloadStats.push(record); if (downloadStats.length > 80) downloadStats.shift()
          console.info('[download]', JSON.stringify(record))
          onProgress?.(st.size, st.size)
          return st.size
        }
      }
    } catch {}
  }

  const rangeOk = RANGE_DOWNLOAD && Number.isFinite(total) && total >= RANGE_MIN_BYTES && /(^|\.)cdn\.modrinth\.com$/i.test((() => { try { return new URL(url).hostname } catch { return '' } })())
  if (rangeOk) {
    usedRange = true
    try {
      const chunk = Math.ceil(total / RANGE_PARTS)
      const ranges = []
      for (let i = 0; i < RANGE_PARTS; i++) {
        const start = i * chunk
        const end = Math.min(total - 1, start + chunk - 1)
        if (start > end) break
        ranges.push({ start, end })
      }
      const chunks = await Promise.all(ranges.map(async ({ start, end }) => {
        let lastErr = null
        for (let attempt = 0; attempt <= DOWNLOAD_RETRIES; attempt++) {
          const remaining = deadline - Date.now()
          if (remaining < 1000) break
          try {
            const { status: st, buf: b } = await fetchBufferWithLimits(url, {
              headers: { 'User-Agent': UA, Range: `bytes=${start}-${end}`, 'Accept-Encoding': 'identity' },
            }, { expectedStatus: 206, totalMs: remaining })
            if (b.length !== end - start + 1) throw new Error('range size mismatch')
            attempts++
            return { buf: b, status: st }
          } catch (e) {
            lastErr = e
            if (e && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) break
            if (attempt < DOWNLOAD_RETRIES) await sleepMs(400 * (attempt + 1))
          }
        }
        throw lastErr || new Error('range aborted')
      }))
      buf = Buffer.concat(chunks.map((c) => c.buf))
      status = chunks[0]?.status || 206
      if (buf.length !== total) throw new Error('download size mismatch')
    } catch {
      buf = null
      fallback = true
    }
  }

  if (!buf) {
    let done = 0
    const whole = await fetchWhole(url, deadline, (n) => {
      done += n
      onProgress?.(done, Number.isFinite(total) ? total : done)
    })
    buf = whole.buf
    status = whole.status
    attempts = Math.max(attempts, whole.attempts)
  }

  let hashMs = 0
  if (sha512) {
    const h0 = Date.now()
    const h = crypto.createHash('sha512').update(buf).digest('hex')
    hashMs = Date.now() - h0
    if (h !== sha512.toLowerCase()) throw new Error('hash mismatch')
  }
  const w0 = Date.now()
  await fs.mkdir(path.dirname(dest), { recursive: true })
  await fs.writeFile(dest, buf)
  const writeMs = Date.now() - w0
  const record = {
    url, dest, bytes: buf.length, ms: Date.now() - started,
    range: usedRange, fallback, attempts, status, skipped, hashMs, writeMs,
  }
  downloadStats.push(record)
  if (downloadStats.length > 80) downloadStats.shift()
  console.info('[download]', JSON.stringify(record))
  return buf.length
}

const running = new Map() // worldId → { proc, logs }

const listDirs = async (dir) => {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
}

/**
 * 把一个 Modrinth 项目装进世界：按世界的版本+加载器挑 build，
 * 校验 sha512 落盘，再把 required 依赖补齐（只递归一层，够覆盖常见情况）
 */
const FABRIC_API_ID = 'P7dR8mSH'

/**
 * Fabric 世界里常备 Fabric API
 * 很多模组其实需要它却不声明（或者只声明了某个子模块），装上能省掉一大类"装了没反应"
 */
async function ensureFabricApi(store, world, onProgress) {
  const out = { notices: [], warnings: [] }
  if (world.loader !== 'fabric') return out
  const has = world.mods.some((m) =>
    m.projectId === FABRIC_API_ID
    || /^fabric api$/i.test(String(m.title || '').trim())
    || /fabric-api/i.test(String(m.filename || '')))
  if (has) return out
  const before = world.mods.length
  try {
    await installProject(store, world, { projectId: FABRIC_API_ID, title: 'Fabric API', iconUrl: null, onProgress })
  } catch (e) {
    out.warnings.push(`Fabric API 未能自动安装：${e.message}`)
    return out
  }
  if (world.mods.length > before) {
    await writeStore(store)
    out.notices.push('已自动安装 Fabric API')
  }
  return out
}

/**
 * 判断一个待安装的 mod 是不是已经以别的文件名躺在 mods/ 里了
 * 外部拖入的 jar 没有 Modrinth 身份，光比对 projectId 抓不住这种情况，
 * 必须按 jar 自己声明的 modId 比
 */
/** 从 game_versions 里挑出最高的一个（按数字段比较） */
function newestVersion(list) {
  const cmp = (a, b) => {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d) return d
    }
    return 0
  }
  return [...list].sort(cmp).pop() || ''
}

function findSameMod(modsDir, jarPath, ignoreFilename = null) {
  let meta = null
  try { meta = readJarMeta(jarPath) } catch { return null }
  if (!meta?.modId) return null
  const { metas } = scanMods(modsDir)
  flushCache()
  for (const m of metas) {
    if (ignoreFilename && m.file === ignoreFilename) continue
    if (m.modId === meta.modId) return m.file
    if ((m.provides || []).includes(meta.modId)) return m.file
  }
  return null
}

async function installProject(store, world, { projectId, title, iconUrl, force, onProgress }) {
  const warnings = []
  onProgress?.(null)
  const project = await mfetch(`/project/${projectId}`)
  const isShader = project.project_type === 'shader'
  const list = isShader ? world.shaderpacks : world.mods
  const bucketDir = isShader ? 'shaderpacks' : 'mods'

  if (list.some((m) => m.projectId === project.id)) return warnings

  const undecided = !world.loader || world.loader === 'auto'
  const { version: exact, loader: picked, available } = await pickVersion(
    project.id, world.mcVersion, world.loader, isShader,
  )
  let version = exact

  if (!version) {
    // 拉这个项目的全部版本，算出它到底支持哪些游戏版本
    let all = []
    try {
      all = await mfetch(`/project/${projectId}/version`)
    } catch {}

    const gameVersions = [...new Set(all.flatMap((v) => v.game_versions || []))]
    const usable = all.filter((v) => (v.loaders || []).some((l) => ['fabric', 'quilt', 'forge', 'neoforge', 'iris'].includes(l)))
    const usableGame = [...new Set(usable.flatMap((v) => v.game_versions || []))]
    const pool = usableGame.length ? usableGame : gameVersions

    const cmpVer = (a, b) => {
      const pa = String(a).split('.').map(Number)
      const pb = String(b).split('.').map(Number)
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0)
        if (d) return d
      }
      return 0
    }
    const sorted = [...pool].sort(cmpVer)
    const below = sorted.filter((v) => cmpVer(v, world.mcVersion) <= 0)
    const suggested = below.length ? below[below.length - 1] : sorted[0] || null

    // 用户选了「强行运行」：装离当前世界最近的一版，不保证兼容
    if (force) {
      // 尽量挑一个和世界加载器一致的构建，实在没有就用最新的
      const loaderName = world.loader && world.loader !== 'auto' ? world.loader : null
      const sameLoader = loaderName ? usable.filter((v) => (v.loaders || []).includes(loaderName)) : []
      const fallback = sameLoader[0] || usable[0] || all[0]
      if (!fallback) throw new Error(`「${title}」没有可下载的版本`)
      version = fallback
    } else {
      return {
        warnings,
        kind: isShader ? 'shader' : 'mod',
        mods: [],
        conflicts: [{
          filename: null,
          title: project.title || title,
          icon: project.icon_url || iconUrl || null,
          reason: 'version',
          requiredGame: pool.length ? `*${suggested}` : '',
          suggestedVersion: suggested,
          supportedVersions: pool,
          direction: suggested && cmpVer(suggested, world.mcVersion) < 0 ? 'down' : 'up',
          currentVersion: world.mcVersion,
          projectId: project.id,
          fromSearch: true,
        }],
      }
    }
  }

  if (undecided && picked) world.loader = picked

  const file = version.files.find((f) => f.primary) || version.files[0]
  const destPath = path.join(worldDir(world.id), bucketDir, file.filename)
  await downloadTo(file.url, destPath, file.hashes.sha512, file.size, onProgress)

  // 同一个 mod 可能已经以别的文件名存在（比如手动拖进来的），别装第二份
  if (!isShader) {
    const same = findSameMod(path.join(worldDir(world.id), 'mods'), destPath, file.filename)
    if (same) {
      await fs.rm(destPath, { force: true })
      warnings.push(`已存在同一模组（${same}），跳过 ${file.filename}`)
      return { warnings, kind: 'mod', shaderLoaders: [] }
    }
  }

  const newMeta = isShader ? null : readJarMeta(destPath)
  list.push({
    id: crypto.randomUUID(),
    gameVersions: (version.game_versions || []).slice(0, 12),
    versionNumber: version.version_number || null,
    filename: file.filename,
    title: title || project.title,
    icon: iconUrl || project.icon_url || null,
    projectId: project.id,
    versionId: version.id,
    versionNumber: version.version_number,
    enabled: true,
    modId: newMeta?.modId || null,
    addedAt: new Date().toISOString(),
  })

  // 光影包要记下它声明支持哪些光影加载器，后面决定装 Iris 还是 OptiFine
  const installedKind = isShader ? 'shader' : 'mod'
  const shaderLoaders = isShader ? (version.loaders || []) : []

  const depSeen = new Set()
  const deps = (version.dependencies || []).filter((d) => {
    if (d.dependency_type !== 'required' || !d.project_id) return false
    if (depSeen.has(d.project_id)) return false
    depSeen.add(d.project_id)
    return true
  })
  // 依赖之间通常互不依赖，元数据查询和下载并行跑；最后按原顺序记录，
  // 保证报错文案和组装的 world.mods 顺序稳定。
  const depResults = await Promise.all(deps.map(async (dep) => {
    if (world.mods.some((m) => m.projectId === dep.project_id)) return null
    try {
      const depVersion = dep.version_id
        ? await mfetch(`/version/${dep.version_id}`)
        : await bestVersion(dep.project_id, world.mcVersion, loadersFor(world))
      if (!depVersion) return { warning: `缺依赖 ${dep.project_id}` }
      const depFile = depVersion.files.find((f) => f.primary) || depVersion.files[0]
      await downloadTo(depFile.url, path.join(worldDir(world.id), 'mods', depFile.filename), depFile.hashes.sha512, depFile.size, onProgress)
      const depProject = await mfetch(`/project/${dep.project_id}`)
      return {
        mod: {
          id: crypto.randomUUID(),
          filename: depFile.filename,
          title: depProject.title,
          icon: depProject.icon_url || null,
          projectId: dep.project_id,
          versionId: depVersion.id,
          enabled: true,
          required: true,
          addedAt: new Date().toISOString(),
        },
      }
    } catch (e) {
      return { warning: String(e.message || e) }
    }
  }))
  for (const r of depResults) {
    if (!r) continue
    if (r.mod) world.mods.push(r.mod)
    if (r.warning) warnings.push(r.warning)
  }

  // Modrinth 的 dependencies 经常不全，再用 jar 里声明的 depends 补一遍
  onProgress?.(null)
  try {
    const { unresolved } = await ensureDependencies(world)
    for (const u of unresolved) {
      warnings.push(`缺 ${u.modId}（${u.requiredBy.slice(0, 2).join('、')} 需要）`)
    }
  } catch (e) {
    warnings.push(String(e.message || e))
  }

  return { warnings, kind: installedKind, shaderLoaders }
}

const loadersFor = (world) => (world.loader === 'vanilla' ? ['minecraft'] : [world.loader])

// 世界还没定加载器时，按这个顺序挑：Fabric 优先，其次 Forge，再次 NeoForge
// Quilt 暂时排除——我们能装的是 Fabric loader，建一个 Quilt 世界会起不来
const PREFERRED_LOADERS = ['fabric', 'forge', 'neoforge']

/** 列出这个项目在某个游戏版本上有哪些加载器的 build */
async function availableLoaders(projectId, mcVersion) {
  try {
    const qs = new URLSearchParams({ game_versions: JSON.stringify([mcVersion]) })
    const list = await mfetch(`/project/${projectId}/version?${qs}`)
    const set = new Set()
    for (const v of list) for (const l of v.loaders || []) set.add(l)
    return [...set]
  } catch {
    return []
  }
}

/**
 * 挑一个"这个世界能用"的版本
 * 世界已定加载器 → 只找那个加载器；找不到就报出实际有哪些
 * 世界未定 → 按 PREFERRED_LOADERS 依次试，谁先有货就用谁，并定下世界的加载器
 */
async function pickVersion(projectId, mcVersion, worldLoader, isShader) {
  if (isShader) {
    return { version: await bestVersion(projectId, mcVersion, ['iris']), loader: null, available: [] }
  }

  const decided = worldLoader && worldLoader !== 'auto' && worldLoader !== 'vanilla'
  if (decided) {
    const version = await bestVersion(projectId, mcVersion, [worldLoader])
    if (version) return { version, loader: worldLoader, available: [] }
    return { version: null, loader: worldLoader, available: await availableLoaders(projectId, mcVersion) }
  }

  for (const loader of PREFERRED_LOADERS) {
    const version = await bestVersion(projectId, mcVersion, [loader])
    if (version) return { version, loader, available: [loader] }
  }
  return { version: null, loader: null, available: await availableLoaders(projectId, mcVersion) }
}

/**
 * 把一个 modId 反查成 Modrinth 项目并装进来
 * 先按 modId 当 slug 直接取（fabric-language-kotlin 这类就正好同名），
 * 取不到再搜索兜底，最后都要读 jar 验一遍 modId，防止装错
 */
async function autoInstallDep(world, modId) {
  const candidates = []
  // mod id 和项目 slug 经常只差一个下划线（cofh_core ↔ cofh-core），先按几种写法直接试
  const slugs = [...new Set([
    modId,
    modId.replace(/_/g, '-'),
    modId.replace(/-/g, '_'),
  ])]
  const direct = await Promise.all(slugs.map(async (slug) => {
    try { return await mfetch(`/project/${encodeURIComponent(slug)}`) } catch { return null }
  }))
  for (const p of direct) {
    if (p && !candidates.some((c) => c.id === p.id)) candidates.push(p)
  }

  if (candidates.length === 0) {
    try {
      const facets = [['project_type:mod'], [`versions:${world.mcVersion}`]]
      if (world.loader && world.loader !== 'auto') facets.push([`categories:${world.loader}`])
      const qs = new URLSearchParams({ query: modId, limit: '5', facets: JSON.stringify(facets) })
      const res = await mfetch(`/search?${qs}`)
      const projects = await Promise.all((res.hits || []).map(async (h) => {
        try { return await mfetch(`/project/${h.project_id}`) } catch { return null }
      }))
      for (const p of projects) if (p) candidates.push(p)
    } catch {}
  }

  const modsDir = path.join(worldDir(world.id), 'mods')
  // 候选要先下到临时目录验证再落盘：直接写 mods/ 的话，验不过一删，
  // 可能删掉的是玩家早就装好的同名模组
  const tempDir = path.join(worldDir(world.id), '.wd-temp')
  await fs.mkdir(tempDir, { recursive: true })

  for (const project of candidates) {
    try {
      const version = await bestVersion(project.id, world.mcVersion, [world.loader])
      if (!version) continue
      const file = version.files.find((f) => f.primary) || version.files[0]
      const temp = path.join(tempDir, file.filename)
      await downloadTo(file.url, temp, file.hashes.sha512, file.size)

      const meta = readJarMeta(temp)
      const ok = meta && (meta.modId === modId || meta.provides.includes(modId))
      if (!ok) { await fs.rm(temp, { force: true }); continue }

      // 已经有一份提供同样能力的 jar 了（可能是手动拖进来的），不再装第二份
      const clash = findSameMod(modsDir, temp, file.filename)
      if (clash) { await fs.rm(temp, { force: true }); return { modId, title: project.title, skipped: true } }

      const dest = path.join(modsDir, file.filename)
      await fs.rename(temp, dest)

      world.mods.push({
        id: crypto.randomUUID(),
        filename: file.filename,
        title: project.title,
        icon: project.icon_url || null,
        projectId: project.id,
        versionId: version.id,
        versionNumber: version.version_number,
        enabled: true,
        required: true,
        modId: meta.modId || null,
        addedAt: new Date().toISOString(),
      })
      return { modId, title: project.title }
    } catch {
      continue
    }
  }
  return null
}

/**
 * 让世界自己把缺的依赖补上：扫 mods/ 里每个 jar 声明了什么、缺什么，
 * 缺的去 Modrinth 找同 modId 的项目装上最多三轮，避免循环依赖打转
 */
async function ensureDependencies(world) {
  const modsDir = path.join(worldDir(world.id), 'mods')
  const installed = []
  let unresolved = []

  for (let round = 0; round < 3; round++) {
    const { missing, provided } = scanMods(modsDir)
    flushCache()
    if (missing.size === 0) { unresolved = []; return { installed, unresolved } }
    unresolved = []
    let progressed = false

    // fabric-* 这类模块几乎都由 Fabric API 提供，先把它装上一次，别逐个去猜
    const fabricModuleMissing = [...missing.keys()].some(
      (id) => id.startsWith('fabric-') && id !== 'fabric-api',
    )
    if (fabricModuleMissing && !provided.has('fabric-api')) {
      const added = await autoInstallDep(world, 'fabric-api')
      if (added) {
        installed.push(added)
        continue
      }
    }

    for (const [modId, by] of missing) {
      const added = await autoInstallDep(world, modId)
      if (added) {
        installed.push(added)
        progressed = true
      } else {
        unresolved.push({ modId, requiredBy: [...by] })
      }
    }
    if (!progressed) break
  }
  return { installed, unresolved }
}

// 光影加载器按"普遍程度"排序，光影支持哪个就装哪个（前面的优先）
const SHADER_LOADER_PRIORITY = ['iris', 'optifine', 'canvas']

/**
 * 让世界具备运行这个光影的能力
 * 光影在 Modrinth 上会标 loaders（iris / optifine / canvas），按上面的优先级挑第一个能装的
 * Iris 还需要 Sodium，且只有 Fabric / NeoForge 有
 */
async function ensureShaderStack(store, world, shaderLoaders) {
  const warnings = []
  const supported = (shaderLoaders && shaderLoaders.length ? shaderLoaders : ['iris'])
    .filter((l) => SHADER_LOADER_PRIORITY.includes(l))
  const chosen = SHADER_LOADER_PRIORITY.find((l) => supported.includes(l)) || 'iris'

  if (chosen === 'iris') {
    if (world.loader === 'forge') {
      warnings.push('Iris 不支持 Forge，这个光影不会生效（Forge 上要用 OptiFine / Oculus）')
    } else {
      // 世界还没定加载器时，装 Iris 会顺带把它定成 Fabric
      for (const [slug, title] of [['iris', 'Iris Shaders'], ['sodium', 'Sodium']]) {
        try {
          await installProject(store, world, { projectId: slug, title })
        } catch (e) {
          warnings.push(`装 ${title} 失败：${e.message}`)
        }
      }
      world.shaderLoader = 'iris'
      if (!world.loader || world.loader === 'auto') world.loader = 'fabric'
    }
  } else if (chosen === 'optifine') {
    warnings.push('这个光影只支持 OptiFineOptiFine 不在 Modrinth 上，启动器没法自动装，需要你自己去 optifine.net 下载')
  } else if (chosen === 'canvas') {
    warnings.push('这个光影只支持 Canvas，暂不支持自动安装')
  }

  if ((world.shaderpacks || []).length) await syncIrisConfig(world)
  return warnings
}

const MOD_DIRS = ['mods', 'shaderpacks', 'resourcepacks']

/** 记下这个世界当前有哪些已装文件（相对路径） */
async function snapshotWorldFiles(worldId) {
  const dir = worldDir(worldId)
  const out = new Set()
  for (const sub of MOD_DIRS) {
    let files = []
    try { files = await fs.readdir(path.join(dir, sub)) } catch { continue }
    for (const f of files) {
      if (f.endsWith('.disabled') || f.startsWith('.')) continue
      out.add(sub + '/' + f)
    }
  }
  return out
}

/** 把"这次多了哪些文件"记成一个变更集，用来事后回退 */
function recordChange(world, added) {
  if (!added.length) return null
  const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), files: added }
  world.changesets = [...(world.changesets || []), entry].slice(-20)
  return entry
}

/** Iris 把选中的光影存在 config/iris.properties 里，替用户预先选好 */
/**
 * 资源包丢进 resourcepacks/ 是不会自动生效的——MC 只认 options.txt 里的
 * resourcePacks 列表这里把列表重写成"vanilla + 当前所有启用的包"
 */
async function syncResourcePacks(world) {
  const packs = (world.resourcepacks || []).filter((p) => p.enabled !== false)
  const file = path.join(worldDir(world.id), 'options.txt')

  let text = ''
  try { text = await fs.readFile(file, 'utf8') } catch {}

  const wanted = ['vanilla', ...packs.map((p) => `file/${p.filename}`)]
  const line = `resourcePacks:${JSON.stringify(wanted)}`

  const lines = text.split(/\r?\n/).filter((l) => l.length > 0)
  const idx = lines.findIndex((l) => l.startsWith('resourcePacks:'))
  if (idx >= 0) lines[idx] = line
  else lines.push(line)

  await fs.writeFile(file, `${lines.join('\n')}\n`)
}

/** 这个光影包是否已知和世界版本不兼容，或上次已经触发过 Iris 管线崩溃 */
function shaderPackBlocked(pack, world) {
  if (pack.crashed) return true
  const gv = Array.isArray(pack.gameVersions) ? pack.gameVersions.filter(Boolean) : []
  if (gv.length && !gv.includes(world.mcVersion)) return true
  if (pack.mcRange && !satisfies(world.mcVersion, pack.mcRange)) return true
  return false
}

/**
 * 启动前把已知不安全的光影包停用：
 * - gameVersions 明确不支持当前世界版本
 * - 上次启动的 latest.log 里已经有 Iris 编译/地形 ID 崩溃
 */
async function guardShaderPacks(world, gameDir) {
  const warnings = []
  const enabled = (world.shaderpacks || []).filter((p) => p.enabled !== false)
  if (!enabled.length) return warnings

  const blocked = new Set(enabled.filter((p) => shaderPackBlocked(p, world)))
  let logCrashed = false
  try {
    const raw = await fs.readFile(path.join(gameDir, 'logs', 'latest.log'), 'utf8')
    logCrashed = /Unknown variable: BIOME_|Shader compilation failed|IrisRenderingPipeline|CustomUniforms/i.test(raw.slice(-40000))
  } catch {}
  if (logCrashed) {
    // Iris 选中的是最后一个启用包；只停用它，别误伤其他未选中的包
    const chosen = enabled.filter((p) => !blocked.has(p)).slice(-1)[0]
    if (chosen) blocked.add(chosen)
  }
  if (!blocked.size) return warnings

  const names = []
  for (const pack of blocked) {
    try {
      const src = path.join(gameDir, 'shaderpacks', pack.filename)
      if (!pack.filename.endsWith('.disabled') && fsSync.existsSync(src)) {
        await fs.rename(src, `${src}.disabled`)
      }
    } catch {}
    pack.enabled = false
    pack.disabledByShaderGuard = true
    names.push(pack.title || pack.filename)
  }
  await syncIrisConfig(world)
  warnings.push(`已自动关闭兼容性有问题的光影：${names.join('、')}`)
  return warnings
}

async function syncIrisConfig(world) {
  const packs = (world.shaderpacks || []).filter((p) => p.enabled !== false && !shaderPackBlocked(p, world))
  const cfgDir = path.join(worldDir(world.id), 'config')
  await fs.mkdir(cfgDir, { recursive: true })
  if (packs.length === 0) {
    await fs.writeFile(path.join(cfgDir, 'iris.properties'), 'shaderPack=\n')
    return
  }
  const chosen = packs[packs.length - 1]
  await fs.writeFile(
    path.join(cfgDir, 'iris.properties'),
    `shaderPack=${chosen.filename}\nenableShaders=true\n`,
  )
}

/* ────────────────────────── ipc ────────────────────────── */

function registerIpc() {
  ipcMain.handle('wd:modules:list', async () => listModules())
  ipcMain.handle('wd:modules:install', async (_e, { path: src }) => installModule(src))
  ipcMain.handle('wd:modules:remove', async (_e, id) => removeModule(id))

  ipcMain.handle('wd:sniff', async (_e, paths) => {
    const out = []
    for (const p of paths) {
      try {
        const item = sniffOne(p)
        // 模组和光影都要哈希：拿来做 Modrinth 反查（版本匹配、改装建议都靠它）
        if (item.kind === 'mod' || item.kind === 'shaderpack' || item.kind === 'resourcepack') {
          try { item.sha512 = await sha512File(p) } catch {}
        }
        out.push(item)
      } catch (e) {
        out.push({ path: p, filename: path.basename(p), kind: 'unknown', error: String(e) })
      }
    }
    return out
  })

  ipcMain.handle('wd:identity', async () => currentIdentity())

  ipcMain.handle('wd:worlds', async () => {
    const store = await readStore()
    const st = await readSettings()
    await migrateWorldModes(store, (st.playerName || 'Player').trim() || 'Player')
    // 老记录没有版本信息：读一次 jar 里声明的范围补上（有磁盘缓存，不会每次都扫）
    let changed = false
    for (const world of store.worlds) {
      for (const m of [...(world.mods || []), ...(world.shaderpacks || []), ...(world.resourcepacks || [])]) {
        if ((m.gameVersions && m.gameVersions.length) || m.mcRange || m.packFormat) continue
        const dir = m.id && world.mods?.includes(m) ? 'mods' : world.shaderpacks?.includes(m) ? 'shaderpacks' : 'resourcepacks'
        try {
          const meta = readJarMeta(path.join(worldDir(world.id), dir, m.filename))
          if (meta?.mcRange) { m.mcRange = meta.mcRange; changed = true }
        } catch {}
      }
    }
    if (changed) await writeStore(store)
    return store.worlds
  })

  ipcMain.handle('wd:world:create', async (_e, { name, mcVersion, loader }) => {
    const store = await readStore()

    // 名字唯一：留空时自动挑一个没被占用的默认名，显式命名重复则拒绝
    // 现在目录用 UUID 不会真撞，但导出、按名查找之类的功能迟早会依赖它
    const norm = (v) => String(v || '').trim().toLowerCase()
    const taken = new Set(store.worlds.map((w) => norm(w.name)))
    let finalName = String(name || '').trim()
    if (!finalName) {
      // 默认名跟着界面语言走，英文模式下不该冒出中文
      const lang = (await readSettings()).lang === 'en' ? 'en' : 'zh'
      const base = lang === 'en' ? 'Untitled World' : '未命名世界'
      finalName = base
      for (let i = 2; taken.has(norm(finalName)); i++) finalName = `${base} ${i}`
    } else if (taken.has(norm(finalName))) {
      throw new Error(`已存在名为「${finalName}」的世界`)
    }

    const identity = await currentIdentity()
    const id = crypto.randomUUID()
    const world = {
      id,
      name: finalName,
      // 世界建的时候定了身份，之后不会变
      accountMode: identity.type === 'premium' ? 'premium' : 'offline',
      offlineName: identity.type === 'premium' ? '' : identity.name,
      premiumUuid: identity.type === 'premium' ? identity.uuid : '',
      mcVersion,
      loader: !loader || loader === 'auto' ? 'auto' : loader,
      hue: HUES[store.worlds.length % HUES.length],
      createdAt: new Date().toISOString(),
      mods: [],
      shaderpacks: [],
      resourcepacks: [],
    }
    store.worlds.unshift(world)
    await writeStore(store)
    await fs.mkdir(path.join(worldDir(id), 'mods'), { recursive: true })
    await fs.mkdir(path.join(worldDir(id), 'shaderpacks'), { recursive: true })
    return world
  })

  ipcMain.handle('wd:world:remove', async (_e, id) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === id)
    store.worlds = store.worlds.filter((w) => w.id !== id)
    // 先立墓碑再写：此刻起任何拿着旧清单的写入都不能把它复活
    removedTombstones.add(id)
    await writeStore(store, { removedIds: [id], allowEmpty: store.worlds.length === 0 })
    // 不再直接删目录：挪进垃圾桶，误删还能救
    const trashRoot = path.join(dataDir(), 'worlds-trash')
    await fs.mkdir(trashRoot, { recursive: true })
    const src = worldDir(id)
    const dest = path.join(trashRoot, `${id}-${Date.now()}`)
    try {
      await fs.rename(src, dest)
    } catch {
      // 跨卷改名可能失败，退回复制再删
      await fs.cp(src, dest, { recursive: true, force: true }).catch(() => {})
      await fs.rm(src, { recursive: true, force: true }).catch(() => {})
    }
    return { ok: true, trashPath: dest, world }
  })

  /** 撤回删除：把世界从回收站搬回来并重新入列 */
  ipcMain.handle('wd:world:restore', async (_e, { world, trashPath }) => {
    const store = await readStore()
    if (!world?.id) throw new Error('缺少世界信息')
    if (store.worlds.some((w) => w.id === world.id)) {
      throw new Error('这个世界已经在列表里了')
    }
    const dest = worldDir(world.id)
    await fs.mkdir(path.dirname(dest), { recursive: true })
    if (trashPath) {
      try {
        await fs.rename(trashPath, dest)
      } catch {
        await fs.cp(trashPath, dest, { recursive: true, force: true })
        await fs.rm(trashPath, { recursive: true, force: true }).catch(() => {})
      }
    }
    // 撤回删除：墓碑要一起撤掉，否则写回时会被过滤
    removedTombstones.delete(world.id)
    store.worlds.unshift(world)
    await writeStore(store)
    return store.worlds
  })

  async function installIntoWorld({ worldId, items, force }) {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('world not found')

    const beforeFiles = await snapshotWorldFiles(worldId)
    const bucket = { mod: 'mods', shaderpack: 'shaderpacks', resourcepack: 'resourcepacks', datapack: 'datapacks' }
    const installed = []
    const conflicts = []

    // 外部拖进来的 jar 没有 Modrinth 元数据，读 jar 自身的结构补上加载器信息，
    // 让它和从搜索面板装进来的模组走同一套推导逻辑
    for (const item of items) {
      if (item.kind !== 'mod' || item.req || !item.path) continue
      const det = detectLoader(item.path)
      if (det) item.req = { loaders: [det], primary: det, mcRange: null }
    }

    // 世界还没定加载器时，由这一批模组决定
    let loader = world.loader && world.loader !== 'auto' ? world.loader : null
    const hinted = [...new Set(
      items.filter((i) => i.kind === 'mod').map((i) => i.req?.loaders?.[0]).filter(Boolean),
    )]
    if (!loader && hinted.length >= 1) {
      loader = hinted[0]
      world.loader = loader
    }

    const accepted = []
    for (const item of items) {
      const req = item.kind === 'mod' ? item.req : null
      if (req && !force) {
        if (loader && !loaderCompatible(loader, req.loaders, world.mcVersion)) {
          conflicts.push({
            filename: item.filename,
            title: item.title || item.filename,
            reason: 'loader',
            requiredLoaders: [req.primary || req.loaders[0]].filter(Boolean),
            currentLoader: loader,
            mcRange: req.mcRange || null,
            sha512: item.sha512 || null,
            icon: item.icon || null,
            path: item.path,
          })
          continue
        }
        // 该模组到底支持哪些游戏版本：优先问 Modrinth，其次看 jar 里声明的范围
        let supported = []
        try {
          if (item.sha512) {
            const info = await mfetch(`/version_file/${item.sha512}`)
            supported = Array.isArray(info?.game_versions) ? info.game_versions : []
          }
        } catch {}

        const rangeBad = Boolean(req.mcRange) && !satisfies(world.mcVersion, req.mcRange)
        const listBad = supported.length > 0 && !supported.includes(world.mcVersion)

        if (rangeBad || listBad) {
          const versionKey = (v) => String(v).split('.').map((n) => Number(n) || 0)
          const cmpVer = (a, b) => {
            const pa = versionKey(a)
            const pb = versionKey(b)
            for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
              const d = (pa[i] || 0) - (pb[i] || 0)
              if (d) return d
            }
            return 0
          }
          // 建议版本：取不高于当前世界版本的最近一个；都比世界新就取最低的那个
          let suggested = null
          if (supported.length) {
            const sorted = [...new Set(supported)].sort(cmpVer)
            const below = sorted.filter((v) => cmpVer(v, world.mcVersion) <= 0)
            suggested = below.length ? below[below.length - 1] : sorted[0]
          }
          if (!suggested) {
            const m = /([0-9]+\.[0-9]+(?:\.[0-9]+)?)/.exec(String(req.mcRange || ''))
            if (m) suggested = m[1]
          }
          const direction = suggested && cmpVer(suggested, world.mcVersion) < 0 ? 'down' : 'up'
          conflicts.push({
            filename: item.filename,
            title: item.title || item.filename,
            reason: 'version',
            requiredGame: req.mcRange || (suggested ? `*${suggested}` : ''),
            suggestedVersion: suggested,
            supportedVersions: supported,
            direction,
            currentVersion: world.mcVersion,
            sha512: item.sha512 || null,
            icon: item.icon || null,
            path: item.path,
          })
          continue
        }
      }
      // 光影包没有 jar 内元数据，只能靠 Modrinth 反查它声明支持哪些游戏版本
      if (item.kind === 'shaderpack') {
        let info = null
        try {
          if (item.sha512) info = await mfetch(`/version_file/${item.sha512}`)
        } catch {}
        const gv = Array.isArray(info?.game_versions) ? info.game_versions : []
        if (gv.length && !gv.includes(world.mcVersion)) {
          let shaderTitle = item.title || item.filename
          try {
            if (info.project_id) shaderTitle = (await mfetch(`/project/${info.project_id}`)).title || shaderTitle
          } catch {}
          conflicts.push({
            filename: item.filename,
            title: shaderTitle,
            reason: 'shader',
            requiredGame: newestVersion(gv),
            currentVersion: world.mcVersion,
            sha512: item.sha512 || null,
            icon: item.icon || null,
            path: item.path,
          })
          continue
        }
      }

      accepted.push(item)
    }

    // 同一个文件拖第二次不该产生第二条记录
    const sameMod = []
    const existing = new Set([
      ...(world.mods || []), ...(world.shaderpacks || []), ...(world.resourcepacks || []),
    ].map((m) => m.filename))
    const duplicated = []

    for (const item of accepted) {
      throwIfCancelled()
      if (existing.has(item.filename)) { duplicated.push(item.filename); continue }
      const dirName = bucket[item.kind]
      // 换了个文件名的同一个模组（0.5.13 → 0.8.14）也算重复，装两份会让游戏启动失败
      if (item.kind === 'mod') {
        const clash = findSameMod(path.join(worldDir(worldId), dirName), item.path, item.filename)
        if (clash) { sameMod.push(`${item.filename} → ${clash}`); continue }
      }
      if (!dirName) continue
      // 世界创建时只建了 mods/ 和 shaderpacks/，resourcepacks、datapacks 要现建
      const targetDir = path.join(worldDir(worldId), dirName)
      await fs.mkdir(targetDir, { recursive: true })
      await fs.copyFile(item.path, path.join(targetDir, item.filename))
      // 记录这个文件适配哪些游戏版本：优先问 Modrinth，其次用 jar 自己声明的范围
      let gameVersions = []
      let mcRange = item.req?.mcRange || null
      if (item.sha512) {
        try {
          const info = await mfetch(`/version_file/${item.sha512}`)
          if (Array.isArray(info?.game_versions)) gameVersions = info.game_versions.slice(0, 12)
        } catch {}
      }

      const record = {
        id: crypto.randomUUID(),
        filename: item.filename,
        title: item.title || item.filename,
        icon: item.icon || null,
        enabled: true,
        addedAt: new Date().toISOString(),
        gameVersions,
        mcRange,
        packFormat: item.packFormat || null,
      }
      const list = item.kind === 'mod' ? world.mods
        : item.kind === 'shaderpack' ? world.shaderpacks : world.resourcepacks
      list.push(record)
      installed.push(record)
    }

    // 只把 zip 丢进 shaderpacks/ 是不会生效的：光影加载器得在
    const shaderWarnings = []
    if (items.some((i) => i.kind === 'shaderpack')) {
      throwIfCancelled()
      shaderWarnings.push(...await ensureShaderStack(store, world, null))
    }
    if (items.some((i) => i.kind === 'resourcepack')) {
      await syncResourcePacks(world)
    }

    const notices = []
    if (duplicated.length) notices.push(`已跳过重复文件 ${duplicated.length} 个`)
    if (sameMod.length) notices.push(`已跳过重复模组 ${sameMod.length} 个：${sameMod.join('、')}`)
    if (accepted.some((i) => i.kind === 'mod')) {
      const api = await ensureFabricApi(store, world)
      shaderWarnings.push(...api.warnings)
      notices.push(...api.notices)
    }

    // 冲突项先别急着丢给用户：能在 Modrinth 上认出来的，直接换成适配这个世界的版本
    // 换成功就记进 replaced，换不了才退回冲突弹窗让用户决定
    const replaced = []
    const unresolved = []
    for (const c of conflicts) {
      let handled = false
      try {
        if (c.sha512) {
          const matched = await mfetch(`/version_file/${c.sha512}`)
          const projectId = matched?.project_id
          if (projectId) {
            const isShader = c.reason === 'shader'
            const loaders = world.loader && world.loader !== 'auto' ? [world.loader] : []
            const picked = isShader
              ? await pickVersion(projectId, world.mcVersion, world.loader, true)
              : { version: await bestVersion(projectId, world.mcVersion, loaders) }
            if (picked?.version) {
              const before = { mods: world.mods.length, shaders: world.shaderpacks.length }
              const result = await installProject(store, world, {
                projectId, title: c.title, iconUrl: c.icon || null,
              })
              const grew = world.mods.length > before.mods || world.shaderpacks.length > before.shaders
              if (grew) {
                const list = result.kind === 'shader' ? world.shaderpacks : world.mods
                const rec = list[list.length - 1]
                replaced.push({
                  title: c.title,
                  from: c.requiredGame || c.currentLoader || '',
                  version: rec?.versionNumber || picked.version.version_number,
                  to: rec?.filename || '',
                })
                if (result.kind === 'shader') {
                  shaderWarnings.push(...await ensureShaderStack(store, world, result.shaderLoaders))
                }
                handled = true
              } else {
                // 没新增，说明这个项目已经在世界里了（比如光影顺带装了 Sodium）
                const present = [...world.mods, ...world.shaderpacks].find((m) => m.projectId === projectId)
                if (present) {
                  notices.push(`已有适配版本：${c.title}（${present.filename}），无需重复安装`)
                  handled = true
                }
              }
            }
          }
        }
      } catch {}
      if (!handled) unresolved.push(c)
    }

    const afterFiles = await snapshotWorldFiles(worldId)
    recordChange(world, [...afterFiles].filter((f) => !beforeFiles.has(f)))

    await writeStore(store)
    return {
      world,
      conflicts: unresolved,
      replaced,
      warnings: shaderWarnings,
      notices,
      loaderDecided: world.loader,
    }
  }

  ipcMain.handle('wd:world:install', async (_e, args) => {
    setCancelled(false)
    try {
      return await installIntoWorld(args)
    } catch (e) {
      if (e.cancelled) {
        // 已装好并写盘的部分保留，返回当前世界让界面刷新
        const store = await readStore()
        const world = store.worlds.find((w) => w.id === args.worldId) || null
        return {
          world, cancelled: true, conflicts: [], replaced: [],
          warnings: [], notices: [], loaderDecided: world?.loader,
        }
      }
      throw e
    }
  })

  /** 把外部存档文件夹放进某个世界的 saves/ 下 */

/** 文件夹名里不能出现的字符，换成下划线 */
function sanitizeName(name) {
  return String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
}


/** 把存档 zip 解开，返回真正的存档目录、临时目录和建议的存档名（用完要删） */
async function extractSaveZip(zipPath) {
  const temp = path.join(dataDir(), '.wd-temp', crypto.randomUUID())
  await fs.mkdir(temp, { recursive: true })
  new AdmZip(zipPath).extractAllTo(temp, true)

  // 广度优先找最浅的 level.dat：支持根目录、单层文件夹，也支持 xxx/saves/yyy 这种打包结构
  const queue = [{ dir: temp, depth: 0 }]
  let found = null
  while (queue.length && !found) {
    const { dir, depth } = queue.shift()
    if (fsSync.existsSync(path.join(dir, 'level.dat'))) { found = dir; break }
    if (depth >= 4) continue
    for (const name of await fs.readdir(dir)) {
      if (name.startsWith('.')) continue
      const sub = path.join(dir, name)
      if (fsSync.statSync(sub).isDirectory()) queue.push({ dir: sub, depth: depth + 1 })
    }
  }
  if (!found) {
    await fs.rm(temp, { recursive: true, force: true })
    throw new Error('这个压缩包里没有存档（找不到 level.dat）')
  }
  let name = ''
  try { name = String(readLevelDat(path.join(found, 'level.dat'))?.LevelName || '').trim() } catch {}
  return { dir: found, temp, name: name || path.basename(zipPath, path.extname(zipPath)) }
}

  ipcMain.handle('wd:world:importSaveFolder', async (_e, { worldId, paths }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const dir = path.join(worldDir(worldId), 'saves')
    await fs.mkdir(dir, { recursive: true })
    const added = []
    for (const src of paths || []) {
      let temp = null
      let real = src
      try {
        let saveName = null
        if (String(src).toLowerCase().endsWith('.zip')) {
          const r = await extractSaveZip(src)
          real = r.dir
          temp = r.temp
          saveName = r.name
        }
        const sources = collectSaveDirs(real, 2)
        if (!sources.length) throw new Error('这不是一个存档文件夹')
        for (const one of sources) {
          const name = (sources.length === 1 && saveName) ? saveName : path.basename(one)
          let target = path.join(dir, name)
          for (let n = 2; fsSync.existsSync(target); n++) target = path.join(dir, `${name} (${n})`)
          await fs.cp(one, target, { recursive: true })
          added.push(path.basename(target))
        }
      } finally {
        if (temp) await fs.rm(temp, { recursive: true, force: true })
      }
    }
    return { world, added }
  })

  /** 用外部存档文件夹新建一个世界 */
/** 用一个存档目录创建世界（zip 会先解压再调进来） */
async function createWorldFromSaveDir(store, src, saveName) {
  const primary = src
  const dirs = [src]
  let data = null
  try { data = readLevelDat(path.join(primary, 'level.dat')) } catch {}
  const baseName = String(data?.LevelName || path.basename(src)).trim() || path.basename(src)
  const norm = (v) => String(v || '').trim().toLowerCase()
  const taken = new Set(store.worlds.map((w) => norm(w.name)))
  let name = baseName
  for (let n = 2; taken.has(norm(name)); n++) name = `${baseName} (${n})`

  const id = crypto.randomUUID()
  const world = {
    id,
    name,
    mcVersion: data?.Version?.Name || '1.20.1',
    loader: 'auto',
    hue: HUES[store.worlds.length % HUES.length],
    createdAt: new Date().toISOString(),
    mods: [],
    shaderpacks: [],
    resourcepacks: [],
    importedFrom: path.basename(src),
  }
  const wd = worldDir(id)
  await fs.mkdir(path.join(wd, 'mods'), { recursive: true })
  await fs.mkdir(path.join(wd, 'shaderpacks'), { recursive: true })
  await fs.mkdir(path.join(wd, 'saves'), { recursive: true })
  const used = new Set()
  for (const dir of dirs) {
    let folder = (dirs.length === 1 && saveName) ? saveName : path.basename(dir)
    let target = path.join(wd, 'saves', folder)
    for (let n = 2; used.has(target) || fsSync.existsSync(target); n++) target = path.join(wd, 'saves', `${folder} (${n})`)
    used.add(target)
    await fs.cp(dir, target, { recursive: true })
  }
  store.worlds.unshift(world)
  await writeStore(store)
  return world
}



/** 从 worlDrop 世界包目录创建世界（保留模组、光影、存档） */
async function createWorldFromBundle(store, dir) {
  let meta = {}
  try { meta = JSON.parse(fsSync.readFileSync(path.join(dir, 'world.json'), 'utf8')) } catch {}
  const norm = (v) => String(v || '').trim().toLowerCase()
  const taken = new Set(store.worlds.map((w) => norm(w.name)))
  const baseName = String(meta.name || path.basename(dir)).trim() || '导入的世界'
  let name = baseName
  for (let n = 2; taken.has(norm(name)); n++) name = `${baseName} (${n})`

  const id = crypto.randomUUID()
  const world = {
    ...meta,
    id,
    name,
    mcVersion: meta.mcVersion || '1.20.1',
    loader: meta.loader || 'auto',
    hue: HUES[store.worlds.length % HUES.length],
    createdAt: new Date().toISOString(),
    mods: meta.mods || [],
    shaderpacks: meta.shaderpacks || [],
    resourcepacks: meta.resourcepacks || [],
  }
  const target = worldDir(id)
  await fs.mkdir(target, { recursive: true })
  await fs.cp(dir, target, { recursive: true, force: true })
  await fs.writeFile(path.join(target, 'world.json'), JSON.stringify(world, null, 2))
  store.worlds.unshift(world)
  return world
}

/** 在解压出来的目录里找出所有世界包 */
function findBundles(dir, depth = 1) {
  const hits = []
  const walk = (cur, level) => {
    if (fsSync.existsSync(path.join(cur, 'world.json'))) { hits.push(cur); return }
    if (level <= 0) return
    for (const name of fsSync.readdirSync(cur)) {
      if (name.startsWith('.')) continue
      const sub = path.join(cur, name)
      if (fsSync.statSync(sub).isDirectory()) walk(sub, level - 1)
    }
  }
  walk(dir, depth)
  return hits
}

  ipcMain.handle('wd:world:createFromSave', async (_e, { path: zipOrDir }) => {
    const store = await readStore()
    let src = zipOrDir
    let temp = null
    let saveName = null
    if (String(zipOrDir).toLowerCase().endsWith('.zip')) {
      const r = await extractSaveZip(zipOrDir)
      src = r.dir
      temp = r.temp
      saveName = r.name
    }
    try {
      // 一个文件夹里可能有多个存档：每个建一个世界
      const dirs = collectSaveDirs(src, 3)
      if (!dirs.length) throw new Error('这不是一个存档文件夹')
      const made = []
      for (let i = 0; i < dirs.length; i++) {
        const single = dirs.length === 1
        made.push(await createWorldFromSaveDir(store, dirs[i], single ? saveName : null))
      }
      await writeStore(store)
      return made
    } finally {
      if (temp) await fs.rm(temp, { recursive: true, force: true })
    }
  })

  ipcMain.handle('wd:world:importBundle', async (_e, { paths }) => {
    const store = await readStore()
    const made = []
    for (const src of paths || []) {
      let temp = null
      let roots = []
      try {
        if (String(src).toLowerCase().endsWith('.zip')) {
          temp = path.join(dataDir(), '.wd-temp', crypto.randomUUID())
          await fs.mkdir(temp, { recursive: true })
          new AdmZip(src).extractAllTo(temp, true)
          roots = findBundles(temp, 1)
        } else {
          // 目录：本身是包就用它，否则找里面的包
          roots = fsSync.existsSync(path.join(src, 'world.json')) ? [src] : findBundles(src, 1)
          if (!roots.length) throw new Error('这个文件夹里没有世界包')
        }
        for (const dir of roots) made.push(await createWorldFromBundle(store, dir))
      } finally {
        if (temp) await fs.rm(temp, { recursive: true, force: true })
      }
    }
    if (made.length) await writeStore(store)
    return made
  })

  ipcMain.handle('wd:world:addProject', async (event, payload) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === payload.worldId)
    if (!world) throw new Error('world not found')
    const sendProgress = (pct, message) => {
      try { event.sender.send('wd:progress', { worldId: world.id, phase: 'add', pct, message }) } catch {}
    }
    sendProgress(null, '正在查找版本')
    const onProgress = (done, total) => {
      if (typeof done === 'number' && typeof total === 'number' && total > 0) {
        sendProgress(Math.min(0.99, done / total), '正在下载模组')
      } else {
        sendProgress(null, '正在下载模组')
      }
    }
    const beforeFiles = await snapshotWorldFiles(world.id)
    const result = await installProject(store, world, { ...payload, onProgress })
    const warnings = result.warnings
    const notices = []
    // 找不到对应版本：交给界面弹「移出 / 强行运行 / 更新世界版本」
    if (result.conflicts && result.conflicts.length) {
      return { world, warnings: [], notices: [], conflicts: result.conflicts }
    }
    if (result.kind === 'mod') {
      sendProgress(null, '正在检查 Fabric API')
      const api = await ensureFabricApi(store, world, onProgress)
      warnings.push(...api.warnings)
      notices.push(...api.notices)
    }
    if (result.kind === 'shader') {
      warnings.push(...await ensureShaderStack(store, world, result.shaderLoaders))
    } else if (world.shaderpacks.length) {
      await syncIrisConfig(world)
    }

    const afterFiles = await snapshotWorldFiles(world.id)
    recordChange(world, [...afterFiles].filter((f) => !beforeFiles.has(f)))
    await writeStore(store)
    sendProgress(1, '下载完成')
    return { world, warnings, notices }
  })

  /**
   * 把一个世界整体迁移到另一个游戏版本
   * 有 Modrinth 来源的模组/光影按新版本重新取构建，没有来源的本地 jar 保留并标记
   *
   * 关键设计：新文件先下到 .wd-temp 里，全部就绪后一次性替换
   * 这样"终止"意味着什么都没发生，而不是留下半新半旧的世界
   */
  ipcMain.handle('wd:world:changeVersion', async (event, { worldId, mcVersion }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    if (running.has(worldId)) throw new Error('这个世界正在运行，先关闭游戏')
    if (world.mcVersion === mcVersion) throw new Error('已经是这个版本了')

    const send = (payload) => {
      try { event.sender.send('wd:progress', { worldId, ...payload }) } catch {}
    }
    const dirOf = (kind) => path.join(worldDir(worldId), kind === 'mod' ? 'mods' : 'shaderpacks')

    setCancelled(false)
    const report = { moved: [], missing: [], local: [] }
    const beforeFiles = await snapshotWorldFiles(worldId)
    const staged = []
    const tempBase = path.join(worldDir(worldId), '.wd-temp')
    const tempRoot = path.join(tempBase, crypto.randomUUID())
    await fs.mkdir(tempRoot, { recursive: true })

    try {
      const jobs = [
        ...(world.mods || []).map((m) => ({ record: m, kind: 'mod' })),
        ...(world.shaderpacks || []).map((m) => ({ record: m, kind: 'shaderpack' })),
      ]
      const total = jobs.length

      for (let i = 0; i < jobs.length; i++) {
        throwIfCancelled()
        const { record, kind } = jobs[i]
        send({
          phase: 'migrate',
          message: '迁移 {0}（{1}/{2}）',
          messageArgs: [record.title, String(i + 1), String(total)],
          pct: total ? i / total : 0,
        })

        if (!record.projectId) {
          // 本地 jar 没来源可查，保留原文件；版本信息已不可信，清掉避免误导
          record.gameVersions = []
          record.mcRange = null
          report.local.push(record.title)
          continue
        }

        const isShader = kind === 'shaderpack'
        let picked
        try {
          picked = await pickVersion(record.projectId, mcVersion, world.loader, isShader)
        } catch {
          picked = { version: null }
        }
        if (!picked?.version) {
          record.staleFor = mcVersion
          // 没有适配新版本的文件：光影直接禁用，别让它带着旧包去崩
          if (isShader) {
            const dir = dirOf('shaderpack')
            try {
              const file = path.join(dir, record.filename)
              await fs.rename(file, file + '.disabled')
            } catch {}
            record.enabled = false
            report.missing.push(record.title)
            report.disabled = (report.disabled || [])
            report.disabled.push(record.title)
          } else {
            report.missing.push(record.title)
          }
          continue
        }

        const file = picked.version.files.find((f) => f.primary) || picked.version.files[0]
        const tmpPath = path.join(tempRoot, `${staged.length}-${file.filename}`)
        try {
          await downloadTo(file.url, tmpPath, file.hashes?.sha512, file.size)
        } catch {
          report.missing.push(record.title)
          continue
        }
        staged.push({
          record, kind, file, tmpPath,
          versionId: picked.version.id,
          versionNumber: picked.version.version_number,
          versionGameVersions: picked.version.game_versions || [],
        })
        report.moved.push(record.title)
      }

      throwIfCancelled()

      // 提交：到这里才动磁盘上的正式文件
      send({ phase: 'migrate', message: '替换文件', pct: 0.95 })
      for (const item of staged) {
        const dir = dirOf(item.kind)
        await fs.mkdir(dir, { recursive: true })
        await fs.rename(item.tmpPath, path.join(dir, item.file.filename))
        if (item.record.filename && item.record.filename !== item.file.filename) {
          try { await fs.rm(path.join(dir, item.record.filename), { force: true }) } catch {}
          try { await fs.rm(path.join(dir, item.record.filename + '.disabled'), { force: true }) } catch {}
        }
        item.record.filename = item.file.filename
        item.record.versionId = item.versionId
        item.record.versionNumber = item.versionNumber
        // 托盘显示的是"适配哪个游戏版本"，迁移后必须跟着变
        if (Array.isArray(item.versionGameVersions) && item.versionGameVersions.length) {
          item.record.gameVersions = item.versionGameVersions.slice(0, 12)
        } else {
          item.record.gameVersions = [mcVersion]
        }
        item.record.mcRange = null
        item.record.staleFor = null
      }

      // 有光影被禁用时，把 iris 的选择也清掉，否则进游戏还会去找那个包
      if (report.disabled?.length) {
        try {
          const cfg = path.join(worldDir(worldId), 'config', 'iris.properties')
          const txt = await fs.readFile(cfg, 'utf8')
          await fs.writeFile(cfg, txt.replace(/^shaderPack=.*$/m, 'shaderPack='))
        } catch {}
      }

      world.mcVersion = mcVersion
      world.loaderVersion = null
      const afterFiles = await snapshotWorldFiles(worldId)
      recordChange(world, [...afterFiles].filter((f) => !beforeFiles.has(f)))
      await writeStore(store)

      await fs.rm(tempRoot, { recursive: true, force: true })
      try { await fs.rmdir(tempBase) } catch {}
      send({ phase: 'migrate', message: '迁移完成', pct: 1 })
      return { world, report }
    } catch (e) {
      // 取消或失败：临时文件全丢，世界保持原样
      await fs.rm(tempRoot, { recursive: true, force: true })
      try { await fs.rmdir(tempBase) } catch {}
      if (e.cancelled) {
        send({ phase: 'cancelled', message: '已终止' })
        return { cancelled: true, world, report: { moved: [], missing: [], local: [] } }
      }
      throw e
    }
  })

  /** 各家启动器的存档目录，按平台列出 */
  function savesDirs() {
    const home = process.env.HOME || ''
    const out = []
    if (process.platform === 'darwin') {
      out.push(path.join(home, 'Library/Application Support/minecraft/saves'))
    } else if (process.platform === 'win32') {
      out.push(path.join(process.env.APPDATA || '', '.minecraft', 'saves'))
    } else {
      out.push(path.join(home, '.minecraft', 'saves'))
    }
    return out.filter((p) => p && fsSync.existsSync(p))
  }

  /** 所有可能出现存档的根目录（官方 + 常见第三方启动器） */
  function savesRoots() {
    const home = process.env.HOME || process.env.USERPROFILE || ''
    const list = []
    const add = (dir, label) => {
      if (!dir) return
      if (list.some((x) => x.dir === dir)) return
      list.push({ dir, label })
    }
    if (process.platform === 'darwin') {
      add(path.join(home, 'Library/Application Support/minecraft'), '官方')
      const appSupport = path.join(home, 'Library/Application Support')
      add(path.join(appSupport, 'PrismLauncher'), 'Prism')
      add(path.join(appSupport, 'multimc'), 'MultiMC')
      add(path.join(appSupport, 'hmcl'), 'HMCL')
      add(path.join(appSupport, 'com.modrinth.theseus'), 'Modrinth')
      add(path.join(appSupport, 'ATLauncher'), 'ATLauncher')
      add(path.join(appSupport, 'gdlauncher'), 'GDLauncher')
      add(path.join(home, 'minecraft'), 'Minecraft')
    } else if (process.platform === 'win32') {
      add(path.join(process.env.APPDATA || '', '.minecraft'), '官方')
      add(path.join(process.env.APPDATA || '', 'PrismLauncher'), 'Prism')
      add(path.join(process.env.APPDATA || '', '.hmcl'), 'HMCL')
      add(path.join(process.env.APPDATA || '', 'com.modrinth.theseus'), 'Modrinth')
      add(path.join(home, 'curseforge', 'minecraft'), 'CurseForge')
      add(path.join(home, 'PCL'), 'PCL2')
      add(path.join(home, 'minecraft'), 'Minecraft')
    } else {
      add(path.join(home, '.minecraft'), '官方')
      add(path.join(home, '.local/share/PrismLauncher'), 'Prism')
      add(path.join(home, '.local/share/multimc'), 'MultiMC')
      add(path.join(home, '.hmcl'), 'HMCL')
      add(path.join(home, '.local/share/com.modrinth.theseus'), 'Modrinth')
    }
    return list.filter((x) => fsSync.existsSync(x.dir))
  }

  /** 在一个根目录下找所有 saves 目录（含 instances/<名>/saves 这种多实例结构） */
  async function collectSavesDirs(root) {
    const found = []
    const pushIf = (dir) => {
      if (fsSync.existsSync(path.join(dir, 'saves'))) found.push({ savesDir: path.join(dir, 'saves'), label: null })
    }
    pushIf(root)
    for (const rel of ['minecraft', '.minecraft']) pushIf(path.join(root, rel))

    const instancesDir = path.join(root, 'instances')
    let names = []
    try { names = await fs.readdir(instancesDir) } catch { names = [] }
    for (const name of names) {
      if (name.startsWith('.')) continue
      const inst = path.join(instancesDir, name)
      try { if (!fsSync.statSync(inst).isDirectory()) continue } catch { continue }
      for (const rel of ['', '.minecraft', 'minecraft']) {
        const savesDir = path.join(inst, rel, 'saves')
        if (fsSync.existsSync(savesDir)) found.push({ savesDir, label: name })
      }
    }
    return found
  }

  async function scanSaves(dir) {
    const roots = dir ? [{ dir, label: null }] : savesRoots()
    if (!roots.length) return { dir: null, saves: [] }

    const dirs = []
    for (const root of roots) {
      const found = await collectSavesDirs(root.dir)
      for (const f of found) {
        dirs.push({ ...f, rootLabel: root.label, key: f.savesDir })
      }
    }

    const seen = new Set()
    const saves = []
    for (const entry of dirs) {
      let entries = []
      try {
        entries = await fs.readdir(entry.savesDir, { withFileTypes: true })
      } catch { continue }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue
        const full = path.join(entry.savesDir, e.name)
        if (!fsSync.existsSync(path.join(full, 'level.dat'))) continue
        let real = full
        try { real = await fs.realpath(full) } catch {}
        if (seen.has(real)) continue
        seen.add(real)

        let data = null
        try { data = readLevelDat(path.join(full, 'level.dat')) } catch {}
        let size = 0
        let lastPlayed = null
        try {
          const st = fsSync.statSync(path.join(full, 'level.dat'))
          lastPlayed = st.mtimeMs
          size = st.size
        } catch {}
        try {
          const du = await fs.stat(full)
          lastPlayed = du.mtimeMs
        } catch {}
        // 官方启动器也是这样显示世界图标的：存档目录下的 icon.png
        let icon = null
        try {
          const iconPath = path.join(full, 'icon.png')
          const st = fsSync.statSync(iconPath)
          if (st.size > 0 && st.size < 2 * 1024 * 1024) {
            icon = `data:image/png;base64,${(await fs.readFile(iconPath)).toString('base64')}`
          }
        } catch {}

        saves.push({
          dirName: e.name,
          icon,
          name: data?.LevelName || e.name,
          version: data?.Version?.Name || null,
          lastPlayed,
          sizeBytes: size,
          path: full,
          source: entry.savesDir,
          sourceLabel: entry.label ? `${entry.rootLabel} · ${entry.label}` : entry.rootLabel,
        })
      }
    }
    saves.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))
    return { dir: dirs[0]?.savesDir || null, roots: dirs.map((d) => d.savesDir), saves }
  }

  ipcMain.handle('wd:saves:scan', async (_e, { dir } = {}) => scanSaves(dir))

  ipcMain.handle('wd:saves:pickDir', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || !res.filePaths?.length) return { dir: null, saves: [] }
    return scanSaves(res.filePaths[0])
  })

  /** 把选中的存档复制成新的世界 */
  ipcMain.handle('wd:saves:import', async (event, { dir, dirNames, items }) => {
    const store = await readStore()
    const send = (payload) => {
      try { event.sender.send('wd:progress', { worldId: 'import', ...payload }) } catch {}
    }
    setCancelled(false)
    const created = []
    const failed = []

    // 新的调用方式带 items（每条存档有自己的绝对路径），老方式仍然兼容
    const jobs = Array.isArray(items) && items.length
      ? items.map((it) => ({ src: it.path, dirName: it.dirName }))
      : (dirNames || []).map((n) => ({ src: path.join(dir, n), dirName: n }))
    const total = jobs.length

    for (let i = 0; i < total; i++) {
      throwIfCancelled()
      const { src, dirName } = jobs[i]
      send({
        phase: 'import',
        message: '导入 {0}（{1}/{2}）',
        messageArgs: [dirName, String(i + 1), String(total)],
        pct: total ? i / total : 0,
      })
      try {
        const data = readLevelDat(path.join(src, 'level.dat'))
        const baseName = String(data?.LevelName || dirName).trim() || dirName
        const norm = (v) => String(v || '').trim().toLowerCase()
        const taken = new Set(store.worlds.map((w) => norm(w.name)))
        let name = baseName
        for (let n = 2; taken.has(norm(name)); n++) name = `${baseName} (${n})`

        const id = crypto.randomUUID()
        const world = {
          id,
          name,
          mcVersion: data?.Version?.Name || '1.20.1',
          loader: 'auto',
          hue: HUES[store.worlds.length % HUES.length],
          createdAt: new Date().toISOString(),
          mods: [],
          shaderpacks: [],
          resourcepacks: [],
          importedFrom: dirName,
        }
        const wd = worldDir(id)
        await fs.mkdir(path.join(wd, 'mods'), { recursive: true })
        await fs.mkdir(path.join(wd, 'shaderpacks'), { recursive: true })
        await fs.mkdir(path.join(wd, 'saves'), { recursive: true })
        await fs.cp(src, path.join(wd, 'saves', dirName), { recursive: true })
        store.worlds.unshift(world)
        created.push(world)
      } catch (e) {
        failed.push({ dirName, error: e.message })
      }
    }

    await writeStore(store)
    send({ phase: 'import', message: '导入完成', pct: 1 })
    return { worlds: created, failed, cancelled: false }
  })

  ipcMain.handle('wd:onboarding:state', async () => {
    const settings = await readSettings()
    return { onboarded: Boolean(settings.onboarded), javas: listJavas(true) }
  })

  ipcMain.handle('wd:onboarding:done', async () => {
    const settings = await readSettings()
    await writeSettings({ ...settings, onboarded: true })
    return true
  })

  ipcMain.handle('wd:java:list', () => listJavas(true))


/** 渲染层只该看到这些字段，token 留在主进程 */
function publicAccount(account) {
  if (!account) return null
  return {
    name: account.name,
    uuid: account.uuid,
    expiresAt: account.expiresAt || null,
    signedInAt: account.signedInAt || null,
  }
}


  let authCancelled = false

  ipcMain.handle('wd:auth:state', async () => {
    const s = await readSettings()
    const builtin = builtinClientId()
    return {
      clientId: builtin || s.msClientId || '',
      builtin: Boolean(builtin),
      account: publicAccount(s.account),
    }
  })

  ipcMain.handle('wd:auth:setClientId', async (_e, clientId) => {
    const s = await readSettings()
    const next = { ...s, msClientId: String(clientId || '').trim() }
    await writeSettings(next)
    return next.msClientId
  })

  let loginWindow = null
  let loginWindowClosed = false
  let loginWindowError = null

  function openLoginWindow(url) {
    if (loginWindow && !loginWindow.isDestroyed()) { loginWindow.loadURL(url); return loginWindow }
    loginWindow = new BrowserWindow({
      width: 520,
      height: 720,
      title: '登录 Microsoft',
      parent: BrowserWindow.getFocusedWindow() || undefined,
      autoHideMenuBar: true,
      show: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, partition: 'persist:mslogin' },
    })
    loginWindow.loadURL(url)
    loginWindow.on('closed', () => { loginWindow = null; loginWindowClosed = true })

    // 微软的错误页不会自己关，检测到就立刻收起窗口，交给设备码兜底
    loginWindow.webContents.on('did-finish-load', async () => {
      try {
        const url = loginWindow.webContents.getURL()
        const text = await loginWindow.webContents.executeJavaScript('document.body.innerText')
        require('node:fs').appendFileSync(
          require('node:path').join(app.getPath('userData'), 'auth-debug.log'),
          `${new Date().toISOString()} window: ${url.slice(0, 120)} | ${String(text).replace(/\s+/g, ' ').slice(0, 160)}\n`,
        )
        if (/redirect_uri'? is not valid/i.test(text)) {
          loginWindowError = 'redirect_uri'
          closeLoginWindow()
        } else if (/first party application/i.test(text)) {
          loginWindowError = 'first_party'
          closeLoginWindow()
        }
      } catch {}
    })
    return loginWindow
  }

  function closeLoginWindow() {
    try { if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close() } catch {}
    loginWindow = null
  }

  ipcMain.handle('wd:auth:start', async (event, clientIdOverride) => {
    const settings = await readSettings()
    const clientId = String(clientIdOverride || builtinClientId() || settings.msClientId || '').trim()
    if (!clientId) throw new Error('请先填写 Azure 应用 ID（client_id）')

    const send = (p) => {
      try { event.sender.send('wd:auth:progress', p) } catch {}
    }
    // 每次登录都要把上一轮残留的状态清掉：
    // 上次登录结束时窗口关闭会把 loginWindowClosed 置 true，
    // 不清掉的话这次一开窗就会被判成"已关闭"，网页闪一下就没了
    authCancelled = false
    loginWindowClosed = false
    loginWindowError = null
    if (loginWindow && loginWindow.isDestroyed()) loginWindow = null

    // 调试用：截图/演示时伪造登录错误，例如 WD_FAKE_AUTH=no_game
    if (process.env.WD_FAKE_AUTH) {
      const fake = {
        no_game: '这个微软账号还没有购买 Minecraft，正版登录无法完成；可以先购买，或继续使用离线模式',
        xsts: '这个微软账号还没有 Xbox 档案，请先去 xbox.com 创建一个',
        expired: '登录凭据已失效，请重新登录',
      }[process.env.WD_FAKE_AUTH] || '登录失败'
      send({ phase: 'error', message: fake })
      throw new Error(fake)
    }

    try {
      // 在应用内的窗口里打开微软登录页：用户直接输账号密码，
      // 授权完窗口自动关闭，不用记代码、也不用到浏览器之间来回切。
      let account = null
      loginWindowError = null
      try {
        const res = await auth.signInBrowser(clientId, {
          onProgress: (message) => send({ phase: 'status', message }),
          onUrl: (url) => {
            send({ phase: 'embedded' })
            openLoginWindow(url)
          },
          shouldStop: () => authCancelled || loginWindowClosed,
        })
        account = res.account
      } catch (e) {
        // 只有「授权这一步没走通」才降级到设备码。
        // 登录已经成功、只是后面被 Mojang 拒掉（403）时，必须把真实原因告诉用户，
        // 否则用户会莫名其妙看到一个验证码，以为又要登录一次。
        const authStageErrors = new Set(['browser', 'redirect_not_registered', 'timeout'])
        const shouldFallback = authStageErrors.has(e?.code) || loginWindowError === 'redirect_uri'
        if (!shouldFallback) throw e
        if (e?.code === 'cancelled') throw e
        send({
          phase: 'fallback',
          message: String(e?.message || e),
          needsRedirect: loginWindowError === 'redirect_uri' || e?.code === 'redirect_not_registered',
        })
      } finally {
        closeLoginWindow()
      }

      if (!account) {
        authCancelled = false
        loginWindowClosed = false
        const res = await auth.signIn(clientId, {
          onProgress: (message) => send({ phase: 'status', message }),
          onDeviceCode: (dc) => {
            send({
              phase: 'code',
              userCode: dc.userCode,
              verificationUri: dc.verificationUri,
              expiresIn: dc.expiresIn,
            })
            // 不带 ?otc=：带参数会走微软的自动提交通道，报第一方应用错误
            shell.openExternal(dc.verificationUri)
          },
          shouldStop: () => authCancelled,
        })
        account = res.account
      }
      await writeSettings({ ...settings, msClientId: clientId, account })
      send({ phase: 'done' })
      return { account: publicAccount(account) }
    } catch (e) {
      if (e.code === 'cancelled') {
        send({ phase: 'cancelled' })
        return { cancelled: true }
      }
      const raw = String(e?.message || e)
      const friendly = /fetch|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|network|timed? ?out/i.test(raw)
        ? '当前离线，这个版本还有文件没下载完整，无法启动连上网再试一次即可'
        : raw
      send({ phase: 'error', message: friendly })
      throw new Error(friendly)
    }
  })

  ipcMain.handle('wd:auth:cancel', () => { authCancelled = true; return true })

  ipcMain.handle('wd:auth:signout', async () => {
    // 退出登录立刻清掉内存里的明文，别让它留在进程里
    tokenCache = null
    tokenBlobCache = null
    // 退出登录时也复位登录窗口状态，避免下次登录被上一轮的状态卡住
    authCancelled = false
    loginWindowClosed = false
    loginWindowError = null
    closeLoginWindow()
    const s = await readSettings()
    const next = { ...s }
    delete next.account
    await writeSettings(next)
    return null
  })

  /** 启动前刷新 token；失败就当未登录处理 */
  ipcMain.handle('wd:auth:refresh', async () => {
    const s = await readSettings()
    if (!s.account) return null
    try {
      const fresh = await auth.ensureFresh(s.msClientId, s.account)
      if (fresh && fresh.accessToken !== s.account.accessToken) {
        await writeSettings({ ...s, account: fresh })
      }
      return publicAccount(fresh || s.account)
    } catch {
      return null
    }
  })

  ipcMain.handle('wd:crash:copy', async (_e, { worldId, crash }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const text = await buildCrashReport(world, crash)
    clipboard.writeText(text)
    return { length: text.length }
  })

  ipcMain.handle('wd:settings:get', async () => {
    const s = await readSettings()
    return {
      theme: s.theme || 'light',
      lang: s.lang || 'zh',
      playerName: s.playerName || '',
      memoryMB: clampMemory(s.memoryMB || defaultMemoryMB()),
      totalMemMB: memoryBounds().totalMB,
      memoryMinMB: memoryBounds().min,
      memoryMaxMB: memoryBounds().max,
      msClientId: builtinClientId() || s.msClientId || '',
      msClientIdBuiltin: Boolean(builtinClientId()),
      account: publicAccount(s.account),
      onboarded: Boolean(s.onboarded),
    }
  })

  ipcMain.handle('wd:settings:set', async (_e, patch) => {
    const now = await readSettings()
    const next = { ...now, ...(patch || {}) }
    // 玩家名校验：Minecraft 离线名只允许 3-16 位字母、数字、下划线
    if (typeof next.playerName === 'string') {
      next.playerName = next.playerName.trim()
      if (next.playerName && !/^[A-Za-z0-9_]{3,16}$/.test(next.playerName)) {
        throw new Error('玩家名需为 3-16 位字母、数字或下划线')
      }
    }
    if (next.memoryMB !== undefined) next.memoryMB = clampMemory(next.memoryMB)
    if (typeof next.msClientId === 'string') next.msClientId = next.msClientId.trim()
    await writeSettings(next)
    return {
      theme: next.theme || 'light',
      lang: next.lang || 'zh',
      playerName: next.playerName || '',
      memoryMB: clampMemory(next.memoryMB || defaultMemoryMB()),
    }
  })

  ipcMain.handle('wd:java:install', async (event, major) => {
    const target = path.join(dataDir(), 'java')
    registerJavaRoot(target)
    const send = (p) => { try { event.sender.send('wd:java:progress', p) } catch {} }
    const javaPath = await installJava(Number(major) || 21, target, send)
    return { javaPath, javas: listJavas() }
  })

  ipcMain.handle('wd:open:external', (_e, url) => {
    if (!/^https:\/\//.test(String(url))) throw new Error('只允许 https 链接')
    return shell.openExternal(url)
  })

  ipcMain.handle('wd:download:stats', async () => downloadStats.slice(-50))

  ipcMain.handle('wd:modrinth:search', async (_e, { query, mcVersion, loader, type }) => {
    const facets = []
    facets.push([`project_type:${type === 'shader' ? 'shader' : 'mod'}`])
    if (mcVersion) facets.push([`versions:${mcVersion}`])
    if (loader) facets.push([`categories:${type === 'shader' ? 'iris' : loader}`])
    const qs = new URLSearchParams({
      query: query || '',
      limit: '20',
      index: query ? 'relevance' : 'downloads',
      facets: JSON.stringify(facets),
    })
    const data = await mfetch(`/search?${qs}`)
    const LOADER_TAGS = ['fabric', 'forge', 'neoforge', 'quilt', 'iris']
    return data.hits.map((h) => ({
      projectId: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      iconUrl: h.icon_url,
      loaders: (h.categories || []).filter((c) => LOADER_TAGS.includes(c)),
      downloads: h.downloads,
      author: h.author,
      categories: h.categories,
      clientSide: h.client_side,
    }))
  })

  ipcMain.handle('wd:meta:versions', async () => {
    // 超时 + 重试：以前这里失败会静默退回内置列表，用户看到的是"最高只到 1.21.8"
    let m = null
    let lastErr = null
    for (let attempt = 0; attempt < 3 && !m; attempt++) {
      try {
        const res = await net.fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', {
          signal: AbortSignal.timeout(12000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        m = await res.json()
      } catch (e) {
        lastErr = e
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
      }
    }
    if (!m) throw new Error(`获取版本清单失败：${lastErr?.message || '未知错误'}`)
    const ids = m.versions.filter((v) => v.type === 'release').slice(0, 40).map((v) => v.id)
    // 最新 40 个正式版往往够不到 1.20.1，但它是模组生态的主力版本，必须能选到
    for (const keep of ['1.20.1', '1.19.2', '1.18.2', '1.16.5']) {
      if (!ids.includes(keep) && m.versions.some((v) => v.id === keep)) ids.push(keep)
    }
    // 补进来的老版本要重新排序，保证整个下拉列表从新到旧
    const key = (id) => {
      const hit = String(id).match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
      return hit ? [Number(hit[1]), Number(hit[2]), Number(hit[3] || 0)] : [0, 0, 0]
    }
    return [...new Set(ids)].sort((a, b) => {
      const [a1, a2, a3] = key(a)
      const [b1, b2, b3] = key(b)
      return b1 - a1 || b2 - a2 || b3 - a3
    })
  })


  /** 打包：把选中的世界复制进一个 zip（原世界不动） */
  ipcMain.handle('wd:pack:create', async (event, { worldIds, outPath }) => {
    const store = await readStore()
    const picked = store.worlds.filter((w) => (worldIds || []).includes(w.id))
    if (!picked.length) throw new Error('没有可打包的世界')
    const busyWorld = picked.find((w) => running.has(w.id))
    if (busyWorld) throw new Error(`「${busyWorld.name}」正在运行，先关闭游戏再打包`)
    const zip = new AdmZip()
    const files = []
    for (const world of picked) {
      const root = worldDir(world.id)
      const folder = sanitizeName(world.name) || world.id
      const walk = (dir, rel) => {
        if (!fsSync.existsSync(dir)) return
        for (const name of fsSync.readdirSync(dir)) {
          if (name.startsWith('.')) continue
          const full = path.join(dir, name)
          const inner = rel ? `${rel}/${name}` : name
          const st = fsSync.statSync(full)
          if (st.isDirectory()) walk(full, inner)
          else files.push({ full, zipPath: `${folder}/${inner}`, size: st.size })
        }
      }
      walk(root, '')
      files.push({ meta: `${folder}/world.json`, world })
    }

    const total = files.length || 1
    let done = 0
    const send = (payload) => {
      try { event.sender.send('wd:progress', { worldId: 'pack', ...payload }) } catch {}
    }
    send({ phase: 'pack', message: '正在打包', pct: 0 })

    const manifest = {
      app: 'worlDrop',
      version: APP_VERSION,
      createdAt: new Date().toISOString(),
      worlds: picked.map((w) => ({
        name: w.name,
        mcVersion: w.mcVersion,
        loader: w.loader,
        mods: (w.mods || []).map((m) => m.filename),
        shaderpacks: (w.shaderpacks || []).map((m) => m.filename),
        resourcepacks: (w.resourcepacks || []).map((m) => m.filename),
      })),
    }
    zip.addFile('worlDrop.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'))

    for (const item of files) {
      if (item.meta) {
        zip.addFile(item.meta, Buffer.from(JSON.stringify(item.world, null, 2), 'utf8'))
      } else {
        zip.addFile(item.zipPath, fsSync.readFileSync(item.full))
      }
      done++
      if (done % 8 === 0 || done === total) {
        send({ phase: 'pack', message: '正在打包', pct: Math.round((done / total) * 92) })
        await new Promise((r) => setImmediate(r))
      }
    }

    await fs.mkdir(path.dirname(outPath), { recursive: true })
    send({ phase: 'pack', message: '正在写入文件', pct: 96 })
    await zip.writeZipPromise(outPath)
    send({ phase: 'pack', message: '打包完成', pct: 100 })
    return { path: outPath, worlds: picked.length, bytes: fsSync.statSync(outPath).size }
  })


  /** 默认输出路径：桌面 + 文件名 */
  ipcMain.handle('wd:pack:defaultOut', async (_e, { name }) => {
    return path.join(app.getPath('desktop'), `${sanitizeName(name) || 'worlDrop'}.zip`)
  })

    ipcMain.handle('wd:pack:pickOut', async (_e, { defaultName }) => {
    const res = await dialog.showSaveDialog({
      title: '打包世界',
      defaultPath: path.join(app.getPath('desktop'), `${defaultName || 'worlDrop'}.zip`),
      filters: [{ name: 'Zip', extensions: ['zip'] }],
    })
    if (res.canceled || !res.filePath) return null
    return res.filePath
  })

  ipcMain.handle('wd:net:status', async () => {
    const online = await probeOnline()
    netOnline = online
    netCheckedAt = Date.now()
    return { online, checkedAt: netCheckedAt }
  })

  ipcMain.handle('wd:shell:reveal', (_e, p) => shell.openPath(p))
}


/**
 * 生成一份可以直接贴给 AI 的崩溃报告
 * 目标不是"完整"，而是"够模型判断又不超长"：摘要 + 关键堆栈 + 模组清单 + 日志尾部
 */
async function buildCrashReport(world, crash) {
  const lines = []
  const wdVersion = (() => { try { return require('../package.json').version } catch { return '?' } })()

  lines.push('worlDrop 崩溃报告')
  lines.push(`启动器版本: ${wdVersion}`)
  lines.push(`世界: ${world.name} | 游戏版本 ${world.mcVersion} | 加载器 ${world.loader || 'auto'}${world.loaderVersion ? ' ' + world.loaderVersion : ''}`)
  lines.push(`Java 内存: ${world.memoryMB || '自动'}`)
  lines.push('')

  const mods = world.mods || []
  lines.push(`模组 (${mods.length}):`)
  for (const m of mods.slice(0, 80)) {
    lines.push(`  - ${m.title || m.filename}${m.versionNumber ? ' ' + m.versionNumber : ''} [${m.filename}]`)
  }
  if (mods.length > 80) lines.push(`  ... 另有 ${mods.length - 80} 个`)
  if ((world.shaderpacks || []).length) {
    lines.push(`光影: ${world.shaderpacks.map((s) => s.filename).join(', ')}`)
  }
  lines.push('')

  if (crash?.summary) lines.push(`崩溃摘要: ${crash.summary}`)
  if (crash?.suspects?.length) {
    lines.push('可疑模组:')
    for (const s of crash.suspects) lines.push(`  - ${s.title} [${s.file}]`)
  }
  lines.push('')

  // 崩溃报告文件（有的话优先，信息最全）
  try {
    const crashDir = path.join(worldDir(world.id), 'crash-reports')
    const files = (await fs.readdir(crashDir)).filter((f) => f.endsWith('.txt')).sort()
    if (files.length) {
      const latest = path.join(crashDir, files[files.length - 1])
      const text = await fs.readFile(latest, 'utf8')
      lines.push(`--- crash-reports/${files[files.length - 1]}（节选）---`)
      lines.push(text.split('\n').slice(0, 120).join('\n').slice(0, 6000))
      lines.push('')
    }
  } catch {}

  // 日志蒸馏：整份日志里真正有用的是 ERROR / 异常 / 堆栈行，
  // 单纯取尾部 80 行经常全是 INFO 噪声，贴给 AI 也没用
  try {
    const text = await fs.readFile(path.join(worldDir(world.id), 'logs', 'latest.log'), 'utf8')
    const all = text.split('\n')
    const hit = (l) =>
      /\b(ERROR|FATAL)\b|Exception|Caused by:|\bsuppressed\b|Mixin|NoSuchMethod|NoClassDefFound|Duplicate mod|Missing or unsupported|^\s+at [\w.$]+/.test(l)
    const wanted = new Set()
    for (let i = 0; i < all.length; i++) {
      if (!hit(all[i])) continue
      // 带上下文：异常前后各两行往往才是关键（比如"加载 xxx 时失败"）
      for (let k = Math.max(0, i - 2); k <= Math.min(all.length - 1, i + 2); k++) wanted.add(k)
    }
    const picked = wanted.size
      ? [...wanted].sort((a, b) => a - b).slice(-120).map((i) => all[i])
      : all.slice(-40)
    lines.push(`--- latest.log（${wanted.size ? '异常相关片段，共 ' + picked.length + ' 行' : '最后 40 行'}）---`)
    lines.push(picked.join('\n').slice(-6000))
  } catch {}

  return lines.join('\n').slice(0, 16000)
}

  /** 复制世界：给另一个身份用（离线 → 正版、换正版账号） */
  ipcMain.handle('wd:world:duplicate', async (_e, { id, target }) => {
    const store = await readStore()
    const src = store.worlds.find((w) => w.id === id)
    if (!src) throw new Error('世界不存在')
    if (running.has(id)) throw new Error('这个世界正在运行，先关掉游戏再复制')

    const identity = await currentIdentity()
    const mode = target === 'premium' ? 'premium' : 'offline'
    if (mode === 'premium' && identity.type !== 'premium') {
      throw new Error('需要登录正版账号才能创建正版世界')
    }

    const norm = (v) => String(v || '').trim().toLowerCase()
    const taken = new Set(store.worlds.map((w) => norm(w.name)))
    const base = `${src.name}${mode === 'premium' ? '（正版）' : '（离线）'}`
    let name = base
    for (let i = 2; taken.has(norm(name)); i++) name = `${base} ${i}`

    const newId = crypto.randomUUID()
    const fromDir = worldDir(id)
    const toDir = worldDir(newId)
    // 先复制到临时目录，成功再改名，中途失败不会留下半成品世界
    const tmpDir = `${toDir}.tmp-${Date.now()}`
    let fromUuid = src.accountMode === 'premium'
      ? src.premiumUuid
      : auth.offlineUuid(src.offlineName || src.playerName || 'Player')
    const toUuid = mode === 'premium' ? identity.uuid : auth.offlineUuid(identity.name)
    try {
      await fs.mkdir(path.dirname(tmpDir), { recursive: true })
      await fs.cp(fromDir, tmpDir, { recursive: true })
      // 复制玩家的角色数据到目标身份
      if (fromUuid && toUuid && fromUuid !== toUuid) {
        for (const sub of ['playerdata', 'advancements', 'stats']) {
          const dir = path.join(tmpDir, sub)
          for (const suf of ['.dat', '.dat_old', '.json']) {
            const from = path.join(dir, `${fromUuid}${suf}`)
            const to = path.join(dir, `${toUuid}${suf}`)
            try {
              if (await fs.stat(to).then(() => true).catch(() => false)) continue
              await fs.copyFile(from, to)
            } catch {}
          }
        }
      }
      await fs.rename(tmpDir, toDir)
    } catch (e) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
      throw new Error(`复制失败：${e.message}`)
    }

    const copy = {
      ...src,
      id: newId,
      name,
      accountMode: mode,
      premiumUuid: mode === 'premium' ? identity.uuid : '',
      offlineName: mode === 'offline' ? identity.name : (src.offlineName || ''),
      copiedFrom: src.id,
      createdAt: new Date().toISOString(),
    }
    store.worlds.unshift(copy)
    await writeStore(store)
    return { world: copy, fromUuid, toUuid }
  })

  /** 把皮肤写进世界的 CustomSkinLoader/LocalSkin/skins/<玩家名>.png */
  ipcMain.handle('wd:readAsDataUrl', async (_e, filePath) => {
    const buf = await fs.readFile(filePath)
    const ext = path.extname(filePath).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream'
    return `data:${mime};base64,${buf.toString('base64')}`
  })

  /** 给选中的世界补装 CustomSkinLoader（离线皮肤显示所必需） */
  ipcMain.handle('wd:skin:ensureCSL', async (_e, { worldIds }) => {
    const store = await readStore()
    const installed = []
    const failed = []
    // Modrinth 上的项目标识
    let projectId = null
    try {
      const r = await net.fetch('https://api.modrinth.com/v2/project/customskinloader', {
        headers: { 'User-Agent': 'worlDrop/0.3 (skin support)' },
      })
      if (r.ok) projectId = (await r.json()).id || 'customskinloader'
      else projectId = 'customskinloader'
    } catch {
      projectId = 'customskinloader'
    }

    for (const id of worldIds || []) {
      const world = store.worlds.find((w) => w.id === id)
      if (!world) continue
      const has = (world.mods || []).some((m) => /customskinloader/i.test(m.filename || ''))
      if (has) { installed.push(world.name); continue }
      try {
        const picked = await pickVersion(projectId, world.mcVersion, world.loader, false)
        const ver = picked?.version
        if (!ver) { failed.push({ name: world.name, reason: '这个版本没有对应的 CustomSkinLoader' }); continue }
        const file = ver.files.find((f) => f.primary) || ver.files[0]
        const dir = path.join(worldDir(id), 'mods')
        await fs.mkdir(dir, { recursive: true })
        const dest = path.join(dir, file.filename)
        await downloadTo(file.url, dest, file.hashes?.sha512, file.size)
        world.mods = world.mods || []
        world.mods.push({
          id: crypto.randomUUID(),
          projectId,
          versionId: ver.id,
          versionNumber: ver.version_number,
          title: 'CustomSkinLoader',
          filename: file.filename,
          enabled: true,
          gameVersions: (ver.game_versions || []).slice(0, 12),
          addedAt: new Date().toISOString(),
        })
        if (!world.loader || world.loader === 'auto') world.loader = 'fabric'
        installed.push(world.name)
      } catch (e) {
        failed.push({ name: world.name, reason: String(e?.message || e).slice(0, 80) })
      }
    }
    await writeStore(store)
    return { installed, failed }
  })

  ipcMain.handle('wd:skin:applyLocal', async (_e, { worldIds, dataUrl, fileName }) => {
    const store = await readStore()
    const identity = await currentIdentity()
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''))
    if (!m) throw new Error('皮肤格式不对')
    const buf = Buffer.from(m[1], 'base64')
    const written = []
    const missingMod = []
    for (const id of worldIds || []) {
      const world = store.worlds.find((w) => w.id === id)
      if (!world) continue
      const dir = worldDir(id)
      // 这个世界的玩家名：离线世界用它，正版世界用账号名
      // 文件名必须和进游戏时用的玩家名完全一致，否则 CSL 找不到
      const st = await readSettings()
      const launchName = world.accountMode === 'offline'
        ? (st.playerName || world.playerName || world.offlineName || identity.name)
        : (identity.type === 'premium' ? identity.name : (st.playerName || world.offlineName || identity.name))
      const name = String(launchName || 'Player').trim()
      const cslRoot = path.join(dir, 'CustomSkinLoader')
      const skinDir = path.join(cslRoot, 'LocalSkin', 'skins')
      await fs.mkdir(skinDir, { recursive: true })
      // CSL 默认不一定启用本地皮肤源，这里补一份最小配置
      try {
        const cfgPath = path.join(cslRoot, 'CustomSkinLoader.json')
        let cfg = null
        try { cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8')) } catch {}
        if (!cfg) {
          cfg = {
            version: '15.0.0',
            buildNumber: 15,
            loadlist: [
              { name: 'LocalSkin', type: 'local', root: 'CustomSkinLoader/LocalSkin' },
              { name: 'Mojang', type: 'Mojang', apiRoot: 'https://api.mojang.com' },
            ],
          }
        } else {
          cfg.loadlist = Array.isArray(cfg.loadlist) ? cfg.loadlist : []
          if (!cfg.loadlist.some((l) => String(l?.name || '').toLowerCase() === 'localskin')) {
            cfg.loadlist.unshift({ name: 'LocalSkin', type: 'local', root: 'CustomSkinLoader/LocalSkin' })
          }
        }
        await fs.writeFile(cfgPath, JSON.stringify(cfg, null, 2))
      } catch {}
      const target = path.join(skinDir, `${name}.png`)
      const tmp = `${target}.tmp`
      await fs.writeFile(tmp, buf)
      await fs.rename(tmp, target)
      let hasCSL = (world.mods || []).some((mod) => /customskinloader/i.test(mod.filename || '') || /CustomSkinLoader/i.test(mod.title || ''))
      if (!hasCSL) {
        // 没装就自动按世界版本装一个
        try {
          const picked = await pickVersion('customskinloader', world.mcVersion, world.loader, false)
          const ver = picked?.version
          if (ver) {
            const file = ver.files.find((f) => f.primary) || ver.files[0]
            const modsDir = path.join(dir, 'mods')
            await fs.mkdir(modsDir, { recursive: true })
            await downloadTo(file.url, path.join(modsDir, file.filename), file.hashes?.sha512, file.size)
            world.mods = world.mods || []
            world.mods.push({
              id: crypto.randomUUID(), projectId: 'customskinloader', versionId: ver.id,
              versionNumber: ver.version_number, title: 'CustomSkinLoader', filename: file.filename,
              enabled: true, gameVersions: (ver.game_versions || []).slice(0, 12), addedAt: new Date().toISOString(),
            })
            if (!world.loader || world.loader === 'auto') world.loader = 'fabric'
            hasCSL = true
          }
        } catch {}
      }
      if (hasCSL) written.push(world.name)
      else missingMod.push(world.name)
    }
    await writeStore(store)
    return { written, missingMod, fileName: fileName || null }
  })

  /** 上传到微软账号（会覆盖账号当前皮肤，全局生效） */
  ipcMain.handle('wd:skin:uploadPremium', async (_e, { dataUrl, variant }) => {
    const settings = await readSettings()
    if (!settings.account) throw new Error('先登录正版账号')
    let account
    try {
      account = await auth.ensureFresh(settings.msClientId, settings.account)
    } catch {
      throw new Error('登录凭据已失效，请重新登录正版')
    }
    if (account?.accessToken && account.accessToken !== settings.account.accessToken) {
      await writeSettings({ ...settings, account })
    }
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''))
    if (!m) throw new Error('皮肤格式不对')
    const png = Buffer.from(m[1], 'base64')
    const form = new FormData()
    form.append('variant', variant === 'slim' ? 'slim' : 'classic')
    form.append('file', new Blob([png], { type: 'image/png' }), 'skin.png')
    const res = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
      method: 'POST',
      headers: { Authorization: `Bearer ${account.accessToken}` },
      body: form,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      if (res.status === 401) throw new Error('登录凭据已失效，请重新登录正版')
      if (res.status === 429) throw new Error('改皮肤太频繁，过一会儿再试')
      throw new Error(`上传失败（${res.status}）${text.slice(0, 120)}`)
    }
    return { ok: true, name: account.name }
  })

  ipcMain.handle('wd:world:launch', async (event, worldId, opts = {}) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    if (running.has(worldId)) throw new Error('这个世界已经在运行了')

    // 身份闸：正版世界只能用创建它的那个正版账号打开；
    // 离线世界永远用建它时的离线名打开（即使当前登录了正版）
    const identity = await currentIdentity()
    const allowMismatch = Boolean(opts && opts.allowMismatch)
    if (world.accountMode === 'premium') {
      const mismatch = identity.type !== 'premium'
        || (world.premiumUuid && identity.uuid !== world.premiumUuid)
      if (mismatch && !allowMismatch) {
        throw new Error('身份与这个存档不匹配')
      }
      if (mismatch && allowMismatch) {
        // 用户确认继续：以当前身份新建角色
        if (identity.type !== 'premium') world.__forceOfflineName = identity.name
        world.__forceAccountName = identity.name
      }
    } else {
      const offlineName = world.offlineName || world.playerName || identity.name
      if (identity.type === 'premium') {
        // 用离线身份进这个存档，不能借正版账号名
        world.__forceOfflineName = offlineName
      }
    }

    const mcRoot = path.join(dataDir(), 'mc')
    const gameDir = worldDir(worldId)
    await fs.mkdir(path.join(gameDir, 'mods'), { recursive: true })

    // 自愈：加载器还是 auto 但 mods/ 里有东西，就从 jar 结构认出来
    // 否则按原版启动，Fabric 模组（Sodium、Iris…）一个都不会加载
    if ((!world.loader || world.loader === 'auto') && (world.mods || []).length) {
      for (const m of world.mods) {
        const det = detectLoader(path.join(gameDir, 'mods', m.filename))
        if (det) {
          world.loader = det
          await writeStore(store)
          break
        }
      }
    }

    // 最近启动的世界排到最前：世界列表的顺序就是使用频率的顺序
    {
      const idx = store.worlds.findIndex((w) => w.id === worldId)
      if (idx > 0) {
        const [moved] = store.worlds.splice(idx, 1)
        store.worlds.unshift(moved)
        await writeStore(store)
      }
    }

    let lastTick = 0
    const send = (payload) => {
      try { event.sender.send('wd:progress', { worldId, ...payload }) } catch {}
    }
    const progress = (p) => {
      const now = Date.now()
      if (p.done !== undefined && p.total) {
        if (now - lastTick < 150 && p.done !== p.total) return
        lastTick = now
        send({ ...p, pct: p.total ? p.done / p.total : 0 })
      } else {
        send(p)
      }
    }

    setCancelled(false)
    try {
      await syncDatapacks(world)
      const shaderGuardWarnings = await guardShaderPacks(world, gameDir)
      if (shaderGuardWarnings.length) {
        send({ phase: 'warn', message: shaderGuardWarnings[0] })
        await writeStore(store)
      }
      const pairWarning = await guardShaderPair(world)
      if (pairWarning) {
        send({ phase: 'warn', message: pairWarning })
        await writeStore(store)
      }
      send({ phase: 'check', message: '检查 {0} 游戏本体', messageArgs: [world.mcVersion] })
      await installVersion(mcRoot, world.mcVersion, progress)

      let versionId = world.mcVersion
      if (world.loader === 'fabric' || world.loader === 'quilt') {
        send({ phase: 'loader', message: '安装 Fabric 加载器' })
        const fabric = await installFabric(mcRoot, world.mcVersion, progress, world.loaderVersion)
        versionId = fabric.id
        if (world.loaderVersion !== fabric.loaderVersion) {
          world.loaderVersion = fabric.loaderVersion
          await writeStore(store)
        }
      } else if (world.loader === 'forge') {
        send({ phase: 'loader', message: '安装 Forge 加载器' })
        const forge = await installForge(mcRoot, world.mcVersion, (p) => send(p))
        versionId = forge.id
        if (world.loaderVersion !== forge.forgeVersion) {
          world.loaderVersion = forge.forgeVersion
          await writeStore(store)
        }
      } else if (world.loader === 'neoforge') {
        send({ phase: 'loader', message: '安装 NeoForge 加载器' })
        const nf = await installNeoForge(mcRoot, world.mcVersion, (p) => send(p))
        versionId = nf.id
        if (world.loaderVersion !== nf.version) {
          world.loaderVersion = nf.version
          await writeStore(store)
        }
      } else if (world.loader !== 'vanilla' && world.loader !== 'auto') {
        // auto 表示还没装任何模组，按原版启动；vanilla 同理
        throw new Error(`这个世界的加载器是 ${world.loader}，尚未支持`)
      }

      send({ phase: 'deps', message: '检查模组依赖' })
      const depResult = await ensureDependencies(world)
      if (depResult.installed.length) {
        await writeStore(store)
        send({
          phase: 'deps',
          message: '补装了 {0}',
          messageArgs: [depResult.installed.map((d) => d.title).join('、')],
        })
      }
      if (depResult.unresolved.length) {
        const list = depResult.unresolved
          .map((u) => `${u.modId}（${u.requiredBy.slice(0, 2).join('、')} 需要）`)
          .join('；')
        throw new Error(`还缺这些前置，装不上：${list}游戏会因此启动失败`)
      }

      const version = resolveVersion(mcRoot, versionId)
      const major = version.javaVersion?.majorVersion
      send({ phase: 'java', message: '准备 Java {0}', messageArgs: [String(major || '')] })
      const javaPath = findJava(major)

      const saves = await listDirs(path.join(gameDir, 'saves'))
      const quickPlayWorld = saves.length === 1 ? saves[0] : null

      send({
        phase: 'launching',
        message: quickPlayWorld ? '启动并进入「{0}」' : '启动游戏',
        messageArgs: quickPlayWorld ? [quickPlayWorld] : [],
      })
      const { proc } = launchMc({
        mcRoot,
        gameDir,
        versionId,
        javaPath,
        memoryMB: world.memoryMB || clampMemory((await readSettings()).memoryMB),
        quickPlayWorld,
        playerName: world.__forceOfflineName
          || world.__forceAccountName
          || world.playerName
          || (await readSettings()).playerName
          || 'Player',
        account: await (async () => {
          // 离线世界即使在正版登录状态下也用离线身份启动
          if (world.__forceOfflineName) return null
          const st = await readSettings()
          if (!st.account) return null
          try {
            const fresh = await auth.ensureFresh(st.msClientId, st.account)
            if (fresh && fresh.accessToken !== st.account.accessToken) {
              await writeSettings({ ...st, account: fresh })
            }
            return fresh
          } catch {
            return null
          }
        })(),
      })

      // 取消请求可能刚好在进程启动之后到达，否则界面显示"已终止"但游戏还在跑
      if (isCancelled()) {
        try { proc.kill('SIGTERM') } catch {}
        send({ phase: 'cancelled', message: '已终止' })
        return { ok: false, cancelled: true }
      }

      const entry = { proc, logs: [] }
      running.set(worldId, entry)

      let announced = false
      const onData = (buf) => {
        const text = buf.toString()
        entry.logs.push(text)
        if (entry.logs.length > 300) entry.logs.shift()
        if (!announced && /Setting user|Backend library: LWJGL/.test(text)) {
          announced = true
          send({ phase: 'running', message: '已进入游戏' })
        }
        // 光影包引用了当前版本不存在的地形 ID：先提醒，别等到崩了才知道
        if (!entry.shaderWarned && /Unknown variable: BIOME_|Failed to resolve uniform/i.test(text)) {
          entry.shaderWarned = true
          send({
            phase: 'warn',
            message: '这个光影包和当前游戏版本不匹配，加载光影或按 K 切换时可能崩溃',
          })
        }
      }
      proc.stdout.on('data', onData)
      proc.stderr.on('data', onData)

      proc.on('exit', async (code) => {
        running.delete(worldId)
        // 用户主动点停止时 SIGTERM 会给出 143，不该当成崩溃
        if (entry.stopped) {
          send({ phase: 'exited', code: 0, message: '已关闭游戏' })
          return
        }
        // 光影包和游戏版本不匹配时，Iris 会在建管线时报 "Unknown variable: BIOME_*"，
        // 这类崩溃不会留下 crash-report，只能从 latest.log 里认
        let shaderCrash = false
        if (code !== 0) {
          try {
            const logPath = path.join(gameDir, 'logs', 'latest.log')
            const raw = await fs.readFile(logPath, 'utf8')
            const tail = raw.slice(-40000)
            shaderCrash = /Unknown variable: BIOME_|Shader compilation failed|IrisRenderingPipeline|CustomUniforms/i.test(tail)
          } catch {}
        }
        const detail = code === 0 ? null : await readCrashSummary(gameDir)
        let crash = null
        if (code !== 0) {
          try { crash = await analyzeCrash(world, gameDir) } catch (e) { console.warn('[crash] 分析失败', e.message) }
        }
        if (shaderCrash) {
          try {
            const packs = (world.shaderpacks || []).filter((p) => p.enabled !== false)
            const chosen = packs[packs.length - 1]
            if (chosen) {
              chosen.crashed = true
              await writeStore(store)
            }
          } catch {}
        }
        send({
          phase: 'exited',
          code,
          message: code === 0 ? '游戏已退出' : '游戏异常退出（{0}）',
          messageArgs: code === 0 ? [] : [String(code)],
          detail,
          crash,
          shaderCrash,
        })
      })
      proc.on('error', (err) => {
        running.delete(worldId)
        send({ phase: 'error', message: err.message })
      })

      return { ok: true, versionId, javaPath, quickPlayWorld }
    } catch (e) {
      if (e.cancelled) {
        send({ phase: 'cancelled', message: '已终止' })
        return { ok: false, cancelled: true }
      }
      const raw = String(e?.message || e)
      const friendly = /fetch|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|network|timed? ?out/i.test(raw)
        ? '当前离线，这个版本还有文件没下载完整，无法启动连上网再试一次即可'
        : raw
      send({ phase: 'error', message: friendly })
      throw new Error(friendly)
    }
  })

  /** 终止当前的准备进程（安装依赖、下载游戏文件、装加载器） */
  ipcMain.handle('wd:job:cancel', (_e, worldId) => {
    // 准备阶段还没拉起进程时，靠这个标记让下载/解压循环在下一个检查点退出
    setCancelled(true)
    // 进程已经起来了（界面正显示"启动游戏"），那就要真的结束它，
    // 否则用户点终止后游戏照样进得去
    if (worldId && running.has(worldId)) {
      const entry = running.get(worldId)
      entry.stopped = true
      try { entry.proc.kill('SIGTERM') } catch {}
      return 'stopped'
    }
    return 'cancelled'
  })

  /**
   * 把一个模组/光影/资源包移出世界（拖进垃圾桶时调用）
   * 不直接删文件，而是挪到 .trash/<id>/ 下，这样"复原"只是挪回来
   * 同时算一下有没有别的模组依赖它——有的话前端会提示"启动可能失败"
   */
  /** 切换某个条目的启用状态（资源包/模组/光影） */
  ipcMain.handle('wd:world:toggleItem', async (_e, { worldId, kind, id, enabled }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const key = kind === 'shaderpacks' ? 'shaderpacks' : kind === 'resourcepacks' ? 'resourcepacks' : 'mods'
    const list = world[key] || []
    const hit = list.find((m) => m.id === id)
    if (!hit) throw new Error('找不到这个条目')
    hit.enabled = enabled
    await writeStore(store)
    if (key === 'resourcepacks') await syncResourcePacks(world)
    if (key === 'shaderpacks') await syncIrisConfig(world)
    return world
  })

  /** 调整资源包顺序：后写的覆盖前面的，顺序决定谁生效 */
  ipcMain.handle('wd:world:moveItem', async (_e, { worldId, kind, id, dir }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const key = kind === 'resourcepacks' ? 'resourcepacks' : kind === 'shaderpacks' ? 'shaderpacks' : 'mods'
    const list = world[key] || []
    const idx = list.findIndex((m) => m.id === id)
    if (idx < 0) throw new Error('找不到这个条目')
    const to = dir === 'up' ? idx - 1 : idx + 1
    if (to < 0 || to >= list.length) return world
    const [item] = list.splice(idx, 1)
    list.splice(to, 0, item)
    await writeStore(store)
    if (key === 'resourcepacks') await syncResourcePacks(world)
    return world
  })

  /** 重命名世界 */
  ipcMain.handle('wd:world:rename', async (_e, { worldId, name }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const next = String(name || '').trim()
    if (!next) throw new Error('名字不能为空')
    const norm = (v) => String(v || '').trim().toLowerCase()
    if (store.worlds.some((w) => w.id !== worldId && norm(w.name) === norm(next))) {
      throw new Error('这个名字已经被别的世界用了')
    }
    world.name = next
    await writeStore(store)
    return world
  })

  /** 导入 Modrinth 整合包（.mrpack）：新建一个世界并把文件都下载齐 */
  ipcMain.handle('wd:modpack:import', async (event, { path: mrpackPath }) => {
    const send = (payload) => {
      try { event.sender.send('wd:progress', { worldId: 'modpack', ...payload }) } catch {}
    }
    const temp = path.join(dataDir(), '.wd-temp', crypto.randomUUID())
    await fs.mkdir(temp, { recursive: true })
    try {
      new AdmZip(mrpackPath).extractAllTo(temp, true)
      const indexFile = path.join(temp, 'modrinth.index.json')
      if (!fsSync.existsSync(indexFile)) throw new Error('这个包里没有 modrinth.index.json')
      const index = JSON.parse(await fs.readFile(indexFile, 'utf8'))
      const deps = index.dependencies || {}
      const mcVersion = deps.minecraft || '1.20.1'
      const loader = deps['fabric-loader'] ? 'fabric'
        : deps['quilt-loader'] ? 'quilt'
        : deps['neoforge'] ? 'neoforge'
        : deps['forge'] ? 'forge' : 'fabric'

      const store = await readStore()
      const norm = (v) => String(v || '').trim().toLowerCase()
      const taken = new Set(store.worlds.map((w) => norm(w.name)))
      const baseName = String(index.name || path.basename(mrpackPath, '.mrpack')).trim()
      let name = baseName
      for (let n = 2; taken.has(norm(name)); n++) name = `${baseName} (${n})`

      const id = crypto.randomUUID()
      const world = {
        id, name, mcVersion, loader,
        hue: HUES[store.worlds.length % HUES.length],
        createdAt: new Date().toISOString(),
        mods: [], shaderpacks: [], resourcepacks: [],
        modpack: { name: index.name || baseName, versionId: index.versionId || null },
      }
      const root = worldDir(id)
      await fs.mkdir(path.join(root, 'mods'), { recursive: true })
      await fs.mkdir(path.join(root, 'shaderpacks'), { recursive: true })
      await fs.mkdir(path.join(root, 'saves'), { recursive: true })

      const files = (index.files || []).filter((f) => f.path && Array.isArray(f.downloads) && f.downloads.length)
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        send({
          phase: 'modpack',
          message: '下载整合包文件 {0}（{1}/{2}）',
          messageArgs: [path.basename(f.path), String(i + 1), String(files.length)],
          pct: Math.round((i / Math.max(1, files.length)) * 96),
        })
        const dest = path.join(root, f.path)
        await fs.mkdir(path.dirname(dest), { recursive: true })
        try { await downloadTo(f.downloads[0], dest, f.hashes?.sha512, f.fileSize) } catch { continue }
        if (f.path.startsWith('mods/') && f.path.endsWith('.jar')) {
          world.mods.push({
            id: crypto.randomUUID(),
            filename: path.basename(f.path),
            title: path.basename(f.path, '.jar'),
            icon: null,
            enabled: true,
            addedAt: new Date().toISOString(),
            gameVersions: [mcVersion],
          })
        }
      }

      const overrides = path.join(temp, 'overrides')
      if (fsSync.existsSync(overrides)) {
        await fs.cp(overrides, root, { recursive: true, force: true })
      }

      store.worlds.unshift(world)
      await writeStore(store)
      send({ phase: 'modpack', message: '整合包导入完成', pct: 100 })
      return world
    } finally {
      await fs.rm(temp, { recursive: true, force: true })
    }
  })

  ipcMain.handle('wd:world:removeItem', async (_e, { worldId, filename, bucket }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')

    const key = bucket === 'shaderpacks' ? 'shaderpacks'
      : bucket === 'resourcepacks' ? 'resourcepacks' : 'mods'
    const dir = path.join(worldDir(worldId), key)
    const list = world[key] || []
    const record = list.find((m) => m.filename === filename)
    if (!record) throw new Error('这个条目已经不在列表里了')

    // 谁依赖它？
    let impact = []
    if (key === 'mods') {
      try {
        const meta = readJarMeta(path.join(dir, filename))
        const ids = new Set([meta?.modId, ...(meta?.provides || [])].filter(Boolean))
        if (ids.size) {
          const { metas } = scanMods(dir)
          flushCache()
          for (const m of metas) {
            if (m.file === filename) continue
            const hit = (m.deps || []).find((d) => ids.has(d.modId))
            if (hit) impact.push({ title: m.title, needs: hit.modId })
          }
        }
      } catch {}
    }

    const trashId = crypto.randomUUID()
    const trashDir = path.join(worldDir(worldId), '.trash', trashId)
    await fs.mkdir(trashDir, { recursive: true })
    for (const name of [filename, filename + '.disabled']) {
      try { await fs.rename(path.join(dir, name), path.join(trashDir, name)) } catch {}
    }

    world[key] = list.filter((m) => m.filename !== filename)
    world.lastRemoved = {
      id: trashId,
      at: new Date().toISOString(),
      items: [{ bucket: key, filename, record }],
    }
    await writeStore(store)

    if (key === 'shaderpacks') await syncIrisConfig(world)
    if (key === 'resourcepacks') await syncResourcePacks(world)

    return { world, impact, removed: record }
  })

  /** 把上一次移除的东西挪回来 */
  ipcMain.handle('wd:world:restoreItem', async (_e, { worldId }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const last = world.lastRemoved
    if (!last) throw new Error('没有可复原的操作')

    const trashDir = path.join(worldDir(worldId), '.trash', last.id)
    for (const item of last.items) {
      const dir = path.join(worldDir(worldId), item.bucket)
      await fs.mkdir(dir, { recursive: true })
      try { await fs.rename(path.join(trashDir, item.filename), path.join(dir, item.filename)) } catch {}
      if (!(world[item.bucket] || []).some((m) => m.filename === item.filename)) {
        world[item.bucket] = [...(world[item.bucket] || []), item.record]
      }
    }
    await fs.rm(trashDir, { recursive: true, force: true })
    world.lastRemoved = null
    await writeStore(store)

    if (last.items.some((i) => i.bucket === 'shaderpacks')) await syncIrisConfig(world)
    if (last.items.some((i) => i.bucket === 'resourcepacks')) await syncResourcePacks(world)

    return world
  })

  /** 崩溃后一键禁用可疑模组：改名成 .jar.disabled，两个加载器都会忽略 */
  ipcMain.handle('wd:world:recover', async (_e, { worldId, files }) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const dir = worldDir(worldId)
    const disabled = []

    for (const rel of files || []) {
      if (!/^(mods|shaderpacks|resourcepacks)\//.test(rel)) continue
      const src = path.join(dir, rel)
      try {
        await fs.rename(src, src + '.disabled')
        disabled.push(rel)
      } catch (e) {
        console.warn('[recover] 跳过', rel, e.message)
      }
    }

    const names = new Set(disabled.map((f) => path.basename(f)))
    for (const m of world.mods) if (names.has(m.filename)) m.enabled = false
    await writeStore(store)
    return { disabled, world }
  })

  /** 关掉这个世界的光影（把 zip 改名成 .disabled，并清掉 iris.properties 的选择） */
  ipcMain.handle('wd:world:disableShaders', async (_e, worldId) => {
    const store = await readStore()
    const world = store.worlds.find((w) => w.id === worldId)
    if (!world) throw new Error('世界不存在')
    const dir = worldDir(worldId)
    const disabled = []
    const packDir = path.join(dir, 'shaderpacks')
    try {
      for (const name of await fs.readdir(packDir)) {
        if (!/\.zip$/i.test(name)) continue
        await fs.rename(path.join(packDir, name), path.join(packDir, `${name}.disabled`))
        disabled.push(name)
      }
    } catch {}
    for (const p of world.shaderpacks || []) p.enabled = false
    try {
      const cfg = path.join(dir, 'config', 'iris.properties')
      const txt = await fs.readFile(cfg, 'utf8')
      await fs.writeFile(cfg, txt.replace(/^shaderPack=.*$/m, 'shaderPack='))
    } catch {}
    await writeStore(store)
    return { disabled }
  })

  ipcMain.handle('wd:world:stop', async (_e, worldId) => {
    const entry = running.get(worldId)
    if (!entry) return false
    entry.stopped = true
    entry.proc.kill()
    running.delete(worldId)
    return true
  })

  ipcMain.handle('wd:launch:state', () => [...running.keys()])

/* ────────────────────────── window ────────────────────────── */

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0b0e',
    // Windows / Linux 用系统标题栏：'hidden' 会把最小化、关闭按钮一起藏掉
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 22 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  win.once('ready-to-show', () => win.show())

  // 三指左右滑：macOS 触控板切模块
  win.webContents.on('swipe', (_e, direction) => {
    if (direction === 'left' || direction === 'right') {
      try { win.webContents.send('wd:swipe', direction) } catch {}
    }
  })

  if (process.env.WD_DEV_URL) {
    win.loadURL(process.env.WD_DEV_URL)
  } else {
    win.loadFile(path.join(ROOT, 'dist', 'index.html'))

  // 联网状态：每 15 秒探一次，变化时推给界面（不重启也能看到离线提示）
  const tickNet = async () => {
    const online = await probeOnline()
    netCheckedAt = Date.now()
    if (online !== netOnline) {
      netOnline = online
      try { win.webContents.send('wd:net', { online }) } catch {}
    }
  }
  probeOnline().then((online) => {
    netOnline = online
    netCheckedAt = Date.now()
    try { win.webContents.send('wd:net', { online }) } catch {}
  })
  const netTimer = setInterval(tickNet, 10000)
  win.on('closed', () => clearInterval(netTimer))
  }
  return win
}

// 只允许一个实例：多次打开会同时读写 worlds.json，互相覆盖
const gotLock = process.env.WD_ALLOW_MULTI === '1' ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    // 旧版本把 token 明文写在设置里，启动时先封存一次
    await sealLegacyAccount()
    // jar 元数据磁盘缓存：首轮解析后按 (路径, 大小, 修改时间) 命中，之后启动不再解压
    setCacheFile(path.join(dataDir(), 'modmeta-cache.json'))
    // 启动器自己下的 JRE 也要参与检测
    registerJavaRoot(path.join(dataDir(), 'java'))
    // wdmod://<模块id>/<文件>：把模块目录安全地映射成页面源
    protocol.handle('wdmod', async (request) => {
      try {
        const u = new URL(request.url)
        const id = sanitizeModuleId(u.hostname)
        if (!id) return new Response('bad module', { status: 404 })
        const root = path.join(modulesDir(), id)
        const meta = readModuleManifestSync(root)
        if (!meta) return new Response('module not found', { status: 404 })
        const rel = decodeURIComponent(u.pathname).replace(/^[/\\]+/, '')
        const file = path.resolve(root, rel || meta.entry)
        if (file !== root && !file.startsWith(root + path.sep)) return new Response('forbidden', { status: 403 })
        return net.fetch(pathToFileURL(file).toString())
      } catch {
        return new Response('not found', { status: 404 })
      }
    })
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
