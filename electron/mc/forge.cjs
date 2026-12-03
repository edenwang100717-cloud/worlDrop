const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { fetchJson, download } = require('./download.cjs')
const { findJava } = require('./java.cjs')

const PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
const MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge'

function runJava(java, args, { onLine, timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(java, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    const handle = (buf) => {
      const text = buf.toString()
      out += text
      if (out.length > 200000) out = out.slice(-100000)
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (trimmed) onLine?.(trimmed)
      }
    }
    proc.stdout.on('data', handle)
    proc.stderr.on('data', handle)
    const timer = setTimeout(() => {
      proc.kill()
      reject(new Error('Forge 安装器超时（10 分钟）'))
    }, timeoutMs)
    proc.on('error', (e) => { clearTimeout(timer); reject(e) })
    proc.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      // 有的安装器成功也返回非 0，用产物兜底判断
      else reject(new Error(`安装器退出码 ${code}：${out.split('\n').slice(-4).join(' / ')}`))
    })
  })
}

/** 查某个游戏版本的 Forge 版本号，优先用 recommended */
async function resolveForgeVersion(mcVersion) {
  let promos
  try {
    promos = (await fetchJson(PROMOS)).promos || {}
  } catch (e) {
    throw new Error(`拿不到 Forge 版本列表：${e.message}`)
  }
  const version = promos[`${mcVersion}-recommended`] || promos[`${mcVersion}-latest`]
  if (!version) throw new Error(`Forge 没有 ${mcVersion} 的版本`)
  return version
}

/**
 * 装 Forge：下官方 installer，用 --installClient 让它自己把
 * versions/<id>/ 和 libraries/ 铺好。比自己实现 processor 稳得多。
 */
async function installForge(mcRoot, mcVersion, onProgress = () => {}) {
  const forgeVersion = await resolveForgeVersion(mcVersion)
  const id = `${mcVersion}-forge-${forgeVersion}`
  const versionJson = path.join(mcRoot, 'versions', id, `${id}.json`)

  if (fs.existsSync(versionJson)) {
    return { id, forgeVersion, cached: true }
  }

  const vanillaJson = path.join(mcRoot, 'versions', mcVersion, `${mcVersion}.json`)
  if (!fs.existsSync(vanillaJson)) {
    throw new Error(`装 Forge 前要先有原版 ${mcVersion}`)
  }

  const fileName = `forge-${mcVersion}-${forgeVersion}-installer.jar`
  const installer = path.join(mcRoot, 'cache', fileName)
  const url = `${MAVEN}/${mcVersion}-${forgeVersion}/${fileName}`

  onProgress({ phase: 'forge', message: '下载 Forge {0} 安装器', messageArgs: [String(forgeVersion)] })
  await download(url, installer)

  // 安装器会检查"这是不是一个启动器目录"，没有这个文件就直接拒绝安装
  const profiles = path.join(mcRoot, 'launcher_profiles.json')
  if (!fs.existsSync(profiles)) {
    await fsp.writeFile(profiles, JSON.stringify({
      profiles: {},
      settings: { enableSnapshots: false, keepLauncherOpen: false },
      version: 3,
    }, null, 2))
  }

  const java = findJava(17)
  onProgress({ phase: 'forge', message: '运行 Forge 安装器，需要执行大量 processor，较慢' })

  let lastTick = 0
  await runJava(java, ['-jar', installer, '--installClient', mcRoot], {
    onLine: (line) => {
      // 安装器输出很吵，节流一下再往外发
      const now = Date.now()
      if (now - lastTick < 400) return
      lastTick = now
      const clean = line.replace(/\s+/g, ' ').slice(0, 90)
      if (/download|extract|process|install|complete|error/i.test(clean)) {
        onProgress({ phase: 'forge', message: clean })
      }
    },
  })

  if (!fs.existsSync(versionJson)) {
    throw new Error('Forge 安装器跑完了，但没生成版本 json，安装可能失败')
  }

  await fsp.writeFile(path.join(mcRoot, 'versions', id, '.wd-complete'), new Date().toISOString())
  return { id, forgeVersion, cached: false }
}

module.exports = { installForge, resolveForgeVersion, runJava }
