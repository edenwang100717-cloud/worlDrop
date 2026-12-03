const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')

const UA = 'worlddrop/0.3.0 (+https://github.com/)'

async function fetchJson(url, retries = 4) {
  let lastErr
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return await res.json()
    } catch (e) {
      lastErr = e
      await new Promise((r) => setTimeout(r, 400 * 2 ** i))
    }
  }
  throw lastErr
}

async function sha1File(file) {
  const hash = crypto.createHash('sha1')
  const stream = fs.createReadStream(file)
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * 下载到 .part 再改名，命中缓存时先比大小再比 sha1。
 * 同一个 URL 在网络抖动时会重试 4 次（指数退避）。
 */
// 协作式取消：主进程在用户点"终止"时把开关打开，
// 下载队列和安装循环在下一个检查点抛出，最多损失一次未完成的请求。
let cancelled = false
function setCancelled(v) { cancelled = Boolean(v) }
function isCancelled() { return cancelled }
function throwIfCancelled() {
  if (cancelled) {
    const e = new Error('已终止')
    e.cancelled = true
    throw e
  }
}

async function download(url, dest, expected, { retries = 4 } = {}) {
  try {
    const st = await fsp.stat(dest)
    if (expected?.size && st.size === expected.size) {
      if (!expected.sha1 || (await sha1File(dest)) === expected.sha1) return 'cached'
    }
  } catch {}

  await fsp.mkdir(path.dirname(dest), { recursive: true })
  const tmp = `${dest}.part`

  let lastErr
  for (let attempt = 0; attempt < retries; attempt++) {
    throwIfCancelled()
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp))
      if (expected?.sha1) {
        const got = await sha1File(tmp)
        if (got !== expected.sha1) throw new Error(`sha1 不匹配 ${path.basename(dest)}`)
      }
      await fsp.rename(tmp, dest)
      return 'downloaded'
    } catch (e) {
      lastErr = e
      await fsp.rm(tmp, { force: true })
      if (attempt < retries - 1) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
    }
  }
  throw new Error(`下载失败 ${url}: ${lastErr?.message}`)
}

/** 定长并发池：同时跑 limit 个，每完成一个回调一次进度 */
async function pool(items, limit, worker, onTick) {
  let cursor = 0
  let done = 0
  const total = items.length
  const n = Math.min(limit, total)
  if (total === 0) return

  const runners = Array.from({ length: n }, async () => {
    while (cursor < total) {
      throwIfCancelled()
      const item = items[cursor++]
      await worker(item)
      done++
      onTick?.(done, total)
    }
  })
  await Promise.all(runners)
}

/** "group:artifact:version[:classifier]" → "group/with/slash/artifact/version/artifact-version[-classifier].jar" */
function mavenRelPath(name, ext = 'jar') {
  const [group, artifact, version, classifier] = String(name).split(':')
  const dir = `${group.replace(/\./g, '/')}/${artifact}/${version}`
  return `${dir}/${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`
}

function mavenUrl(name, base, ext = 'jar') {
  return `${String(base).replace(/\/$/, '')}/${mavenRelPath(name, ext)}`
}

async function sha512File(file) {
  const hash = crypto.createHash('sha512')
  const stream = fs.createReadStream(file)
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

module.exports = {
  fetchJson, download, pool, sha1File, sha512File, mavenRelPath, mavenUrl, UA,
  setCancelled, isCancelled, throwIfCancelled,
}
