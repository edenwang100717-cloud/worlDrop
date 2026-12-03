const fs = require('node:fs')
const path = require('node:path')
const AdmZip = require('adm-zip')
const { readRequirements } = require('./jarmeta.cjs')

// 这些不是"缺了要去装"的模组，是加载器/游戏本身
const BUILTIN = new Set([
  'minecraft', 'java', 'fabricloader', 'fabric-loader', 'quilt_loader', 'quilt-loader',
  'forge', 'neoforge', 'javafml', 'lowcodefml', 'mixinextras',
])

// 大包（比如 Fabric API）把几十个子模块作为嵌套 jar 塞在 META-INF/jars/ 里，
// 这些子模块的 mod id 也算"这个文件提供的能力"，否则依赖检查会误判缺失。
function nestedIds(zip, names) {
  const ids = []
  for (const name of names) {
    // Fabric 放 META-INF/jars/，Forge 用 META-INF/jarjar/，两边都要认
    const isNested = (name.startsWith('META-INF/jars/') || name.startsWith('META-INF/jarjar/'))
      && name.endsWith('.jar')
    if (!isNested) continue
    try {
      const buf = zip.readFile(name)
      if (!buf) continue
      const inner = new AdmZip(buf)
      const innerNames = inner.getEntries().map((e) => e.entryName)
      const toml = innerNames.includes('META-INF/neoforge.mods.toml') ? 'META-INF/neoforge.mods.toml'
        : innerNames.includes('META-INF/mods.toml') ? 'META-INF/mods.toml' : null
      const req = readRequirements(inner, innerNames, toml)
      if (req?.modId) ids.push(req.modId)
      for (const p of req?.provides || []) ids.push(p)
    } catch {}
  }
  return ids
}

/**
 * 从 jar 结构判断这是哪个加载器的模组。
 * 外部拖进来的文件没有 Modrinth 元数据，只能靠 jar 自身。
 */
function detectLoader(file) {
  let names = []
  try {
    const zip = new AdmZip(file)
    names = zip.getEntries().map((e) => e.entryName)
  } catch {
    return null
  }
  if (names.includes('fabric.mod.json')) return 'fabric'
  if (names.includes('quilt.mod.json')) return 'quilt'
  if (names.includes('META-INF/neoforge.mods.toml')) return 'neoforge'
  if (names.includes('META-INF/mods.toml')) return 'forge'
  return null
}

const metaCache = new Map()

/** 磁盘缓存：启动一次之后，下次就不用再解压一遍所有 jar */
let cacheFile = null
let cacheDirty = false

function setCacheFile(p) {
  cacheFile = p
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'))
    for (const k of Object.keys(raw)) metaCache.set(k, raw[k])
  } catch {}
}

function flushCache() {
  if (!cacheFile || !cacheDirty) return
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
    const out = {}
    for (const [k, v] of metaCache) out[k] = v
    fs.writeFileSync(cacheFile, JSON.stringify(out))
    cacheDirty = false
  } catch {}
}

function readJarMeta(file, { deep = false } = {}) {
  try {
    const st = fs.statSync(file)
    const key = `${file}:${st.size}:${Math.round(st.mtimeMs)}:${deep ? 1 : 0}`
    if (metaCache.has(key)) return metaCache.get(key)
    const result = readJarMetaUncached(file, deep)
    metaCache.set(key, result)
    cacheDirty = true
    return result
  } catch {
    return null
  }
}

function readJarMetaUncached(file, deep = false) {
  let zip
  try { zip = new AdmZip(file) } catch { return null }
  let names = []
  try { names = zip.getEntries().map((e) => e.entryName) } catch { return null }
  const toml = names.includes('META-INF/neoforge.mods.toml') ? 'META-INF/neoforge.mods.toml'
    : names.includes('META-INF/mods.toml') ? 'META-INF/mods.toml' : null
  let req = null
  try { req = readRequirements(zip, names, toml) } catch { return null }
  if (!req) return null
  return {
    file: path.basename(file),
    modId: req.modId,
    title: req.title || path.basename(file),
    // 嵌套 jar 只有在需要判断"某个依赖到底是谁提供的"时才展开。
    // Fabric API 这类包里有 40+ 个嵌套 jar，展开一次上百毫秒，绝大多数时候用不上。
    provides: [...new Set([...(req.provides || []), ...(deep ? nestedIds(zip, names) : [])])],
    deps: (req.deps || []).map((d) => ({ modId: d.modId, range: d.range })),
  }
}

/**
 * 扫一个 mods 目录，算出"谁提供了什么"和"谁缺什么"。
 * 依据是 jar 里作者自己写的 depends，不是 Modrinth 那层经常缺漏的元数据。
 */
function scanMods(modsDir, { deep = false } = {}) {
  const provided = new Set(BUILTIN)
  const requires = []
  let files = []
  try { files = fs.readdirSync(modsDir).filter((f) => f.endsWith('.jar')) } catch {
    return { provided, missing: new Map(), count: 0 }
  }

  const metas = []
  for (const file of files) {
    const meta = readJarMeta(path.join(modsDir, file), { deep })
    if (!meta) continue
    metas.push(meta)
    if (meta.modId) provided.add(meta.modId)
    for (const p of meta.provides) provided.add(p)
    for (const d of meta.deps) {
      if (!d.modId) continue
      requires.push({ by: meta.title, modId: d.modId, range: d.range })
    }
  }

  const missing = new Map()
  for (const r of requires) {
    if (provided.has(r.modId)) continue
    if (!missing.has(r.modId)) missing.set(r.modId, new Set())
    missing.get(r.modId).add(r.by)
  }

  // 浅扫时如果发现缺依赖，可能是被某个大包的子模块提供了（Fabric API 就是这样），
  // 这时候才值得付出深度解析的代价
  if (!deep && missing.size > 0) {
    const deeper = scanMods(modsDir, { deep: true })
    if (deeper.missing.size < missing.size) return deeper
  }

  return { provided, missing, count: files.length, metas }
}

module.exports = { scanMods, readJarMeta, detectLoader, BUILTIN, setCacheFile, flushCache }
