const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { resolveVersion } = require('./version.cjs')
const { rulesAllow } = require('./install.cjs')
const { mavenRelPath } = require('./download.cjs')

const OS_NAME = process.platform === 'darwin' ? 'osx' : process.platform === 'win32' ? 'windows' : 'linux'
const OS_ARCH = process.arch === 'arm64' ? 'arm64' : 'x86'
const OS_VERSION = os.release()
const SEP = process.platform === 'win32' ? ';' : ':'

const subst = (s, subs) => String(s).replace(/\$\{([a-z_]+)\}/g, (m, k) => (k in subs ? subs[k] : m))

/**
 * 新版版本 json 里带着 ${quickPlayPath} 这类占位变量。
 * 我们没提供的必须连同它的 --flag 一起丢掉——留着字面量会让游戏收到
 * 多个 quickPlay 参数，直接崩在 "Only one quick play option can be specified"。
 */
function stripUnresolved(args) {
  const out = []
  for (const arg of args) {
    if (arg.includes('${')) {
      if (!arg.startsWith('-') && out.length > 0 && out[out.length - 1].startsWith('--')) out.pop()
      continue
    }
    out.push(arg)
  }
  return out
}

function expand(list, subs, features = {}) {
  const out = []
  for (const item of list || []) {
    if (typeof item === 'string') { out.push(subst(item, subs)); continue }
    if (!rulesAllow(item.rules, features)) continue
    for (const s of Array.isArray(item.value) ? item.value : [item.value]) out.push(subst(s, subs))
  }
  return out
}

/**
 * Forge / NeoForge 会产出打过补丁的 client jar，位置和版本号规则各家不同，
 * 所以按三种 maven 布局去找，命中就用它替换原版 jar。
 */
function findPatchedClientJar(mcRoot, versionId) {
  const bases = [
    ['net', 'minecraftforge', 'forge'],
    ['net', 'neoforged', 'forge'],
    ['net', 'neoforged', 'neoforge'],
  ]
  const candidates = [versionId]
  if (versionId.includes('-forge-')) candidates.push(versionId.replace('-forge-', '-'))
  if (versionId.includes('-neoforge-')) candidates.push(versionId.replace('-neoforge-', '-'))

  for (const base of bases) {
    const dir = path.join(mcRoot, 'libraries', ...base)
    let subs = []
    try { subs = fs.readdirSync(dir) } catch { continue }
    for (const sub of subs) {
      const hit = candidates.some((c) => c === sub || (sub.length > 6 && versionId.includes(sub)))
      if (!hit) continue
      let files = []
      try { files = fs.readdirSync(path.join(dir, sub)) } catch { continue }
      const jar = files.find((f) => f.endsWith('-client.jar'))
      if (jar) return path.join(dir, sub, jar)
    }
  }
  return null
}

function offlineUuid(name) {
  const hex = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 生成完整的 java 命令行。不依赖任何启动库：
 * 类路径、natives、assets 索引、log4j 配置全部自己算，因为每个世界
 * 的 gameDir 都不一样，参数必须按世界拼。
 */
function buildArgs({ mcRoot, gameDir, versionId, javaPath, memoryMB = 3072, quickPlayWorld, playerName = 'Player', features = {}, account = null }) {
  const version = resolveVersion(mcRoot, versionId)
  const libs = (version.libraries || []).filter((l) => rulesAllow(l.rules))

  const classpath = []
  const missing = []
  for (const lib of libs) {
    // Fabric 的 profile json 只给 maven 坐标，没有 downloads 字段
    const rel = lib.downloads?.artifact?.path || (lib.name ? mavenRelPath(lib.name) : null)
    if (!rel) continue
    const abs = path.join(mcRoot, 'libraries', rel)
    if (fs.existsSync(abs)) classpath.push(abs)
    else missing.push(rel)
  }
  if (missing.length) console.warn('[launch] 缺少', missing.length, '个库，例如', missing.slice(0, 3))

  const jarId = version.jar || versionId
  const jarPath = path.join(mcRoot, 'versions', jarId, `${jarId}.jar`)

  // Forge 替换掉了游戏类：安装器会产出一个打过补丁的 client jar
  // （libraries/net/minecraftforge/forge/<mc>-<ver>/forge-<mc>-<ver>-client.jar）。
  // 这个时候绝对不能再把原版 jar 也塞进 classpath——两个模块都导出 net.minecraft.*，
  // 会直接死在 module.ResolutionException。Fabric 没有这种 jar，走的还是原版。
  const forgeClient = findPatchedClientJar(mcRoot, versionId)
  if (forgeClient) {
    classpath.push(forgeClient)
  } else {
    if (!fs.existsSync(jarPath)) throw new Error(`缺少 client jar：${jarPath}`)
    classpath.push(jarPath)
  }

  const nativesDir = path.join(mcRoot, 'natives', versionId)
  fs.mkdirSync(nativesDir, { recursive: true })

  const logConfig = version.logging?.client?.file
  const logConfigPath = logConfig ? path.join(mcRoot, 'assets', 'log_configs', logConfig.id) : ''

  const subs = {
    // 登录了就发正版凭据，否则退回离线身份
    auth_player_name: account?.name || playerName,
    auth_uuid: account?.uuid || offlineUuid(playerName),
    auth_access_token: account?.accessToken || '0'.repeat(32),
    auth_session: account?.accessToken || '0'.repeat(32),
    clientid: '',
    auth_xuid: '',
    user_type: account ? 'msa' : 'legacy',
    version_name: versionId,
    version_type: version.type || 'release',
    game_directory: gameDir,
    assets_root: path.join(mcRoot, 'assets'),
    assets_index_name: version.assetIndex?.id || version.assets || 'legacy',
    natives_directory: nativesDir,
    launcher_name: 'worlddrop',
    launcher_version: '0.3.0',
    classpath: classpath.join(SEP),
    classpath_separator: SEP,
    library_directory: path.join(mcRoot, 'libraries'),
  }

  let jvmArgs
  let gameArgs
  if (version.arguments) {
    jvmArgs = stripUnresolved(expand(version.arguments.jvm, subs))
    gameArgs = stripUnresolved(expand(version.arguments.game, subs))
  } else {
    jvmArgs = [`-Djava.library.path=${nativesDir}`, '-cp', subs.classpath]
    gameArgs = stripUnresolved(String(version.minecraftArguments || '').split(' ').filter(Boolean).map((s) => subst(s, subs)))
  }

  if (logConfigPath && fs.existsSync(logConfigPath)) {
    jvmArgs.push(subst(version.logging.client.argument, { path: logConfigPath }))
  }
  // macOS 上 LWJGL 必须在主线程起窗口，Mojang 的 json 里通常自带，这里兜底
  if (process.platform === 'darwin' && !jvmArgs.includes('-XstartOnFirstThread')) {
    jvmArgs.unshift('-XstartOnFirstThread')
  }
  jvmArgs.unshift(`-Xmx${memoryMB}M`, '-Xms1024M')

  // 有且只有一个存档时直接进世界（1.20+ 支持）
  if (quickPlayWorld) gameArgs.push('--quickPlaySingleplayer', quickPlayWorld)

  return { argv: [...jvmArgs, version.mainClass, ...gameArgs], version, classpath }
}

function launch(opts) {
  const { argv } = buildArgs(opts)
  const proc = spawn(opts.javaPath, argv, {
    cwd: opts.gameDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  })
  return { proc, argv }
}

module.exports = { buildArgs, launch, offlineUuid }
