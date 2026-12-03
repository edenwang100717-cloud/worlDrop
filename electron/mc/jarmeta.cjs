const path = require('node:path')

/* ───────── 版本区间 ───────── */

function parseVer(v) {
  const parts = String(v).trim().replace(/^v/i, '').split('.')
  const nums = []
  for (const p of parts) {
    const n = parseInt(p, 10)
    if (Number.isNaN(n)) break
    nums.push(n)
  }
  return nums.length ? nums : null
}

function cmp(a, b) {
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/**
 * 宽松地判断"这个游戏版本满不满足模组声明的要求"。
 * 支持 Maven 区间 [1.20.1,1.21)、1.20.1、>=1.20.1 <1.21、1.20.x。
 * 不认识的写法一律返回 true（宁可不拦，也不要误拦）。
 */
function satisfies(version, range) {
  if (!range) return true
  const raw = String(range).trim()
  if (!raw || raw === '*' || raw === 'any') return true

  const v = parseVer(version)
  if (!v) return true

  // 1.20.x / 1.20.*
  if (/^[\d.]*[x*]$/i.test(raw)) {
    const prefix = raw.replace(/[x*]$/i, '').replace(/\.$/, '')
    return String(version).startsWith(prefix)
  }

  // Maven 区间：[1.20.1,1.21)  (1.20.1,]  [,1.21]
  const maven = /^([[(])\s*([^,\]]*)\s*,\s*([^)\]]*)\s*([\])])$/.exec(raw)
  if (maven) {
    const [, lo, loStr, hiStr, hi] = maven
    if (loStr) {
      const c = cmp(v, parseVer(loStr))
      if (lo === '[' ? c < 0 : c <= 0) return false
    }
    if (hiStr) {
      const c = cmp(v, parseVer(hiStr))
      if (hi === ']' ? c > 0 : c >= 0) return false
    }
    return true
  }

  // 复合条件：">=1.20.1 <1.21" 或 ">=1.20.1, <1.21"
  const clauses = raw.split(/[\s,]+/).filter(Boolean)
  if (clauses.length > 1 || /^[<>=~^]/.test(raw)) {
    for (const clause of clauses) {
      const m = /^([<>=~^]{0,2})\s*(.+)$/.exec(clause)
      if (!m) continue
      const op = m[1] || '='
      const target = parseVer(m[2])
      if (!target) continue
      const c = cmp(v, target)
      switch (op) {
        case '=': case '==': if (c !== 0) return false; break
        case '>': if (c <= 0) return false; break
        case '>=': if (c < 0) return false; break
        case '<': if (c >= 0) return false; break
        case '<=': if (c > 0) return false; break
        case '~': case '^': if (c < 0) return false; break
        default: break
      }
    }
    return true
  }

  // 单纯的 "1.20.1"，允许写成 "1.20" 时按前缀匹配
  const exact = parseVer(raw)
  if (!exact) return true
  if (exact.length === 1) return String(version).startsWith(`${raw}.`) || String(version) === raw
  return cmp(v.slice(0, exact.length), exact) === 0
}

/* ───────── mods.toml（Forge / NeoForge）───────── */

function tomlString(text, key) {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, 'm').exec(text)
  return m ? m[1] : null
}

function modsTomlDeps(text) {
  const deps = []
  const blocks = text.split(/\[\[\s*dependencies\.[^\]]*\]\]/)
  for (const block of blocks.slice(1)) {
    const modId = tomlString(block, 'modId')
    if (!modId) continue
    deps.push({
      modId,
      range: tomlString(block, 'versionRange'),
      mandatory: /^\s*mandatory\s*=\s*true/m.test(block),
    })
  }
  return deps
}

/* ───────── 主解析 ───────── */

/**
 * 从 jar 里读出"这个模组要求什么"：能跑在哪几个加载器上、要哪个游戏版本、
 * 依赖哪些 mod。拿不准的字段一律留空，让上层不去拦。
 */
function readRequirements(zip, names, tomlName) {
  const has = (n) => names.includes(n)
  const result = {
    primary: null,
    provides: [],
    loaders: [],
    mcRange: null,
    loaderRange: null,
    deps: [],
    modId: null,
    title: null,
    version: null,
    icon: null,
  }

  const readJson = (name) => {
    try { return JSON.parse(zip.readAsText(name)) } catch { return null }
  }

  // 1) Fabric / Quilt
  if (has('fabric.mod.json')) {
    const j = readJson('fabric.mod.json')
    if (j) {
      result.primary = 'fabric'
      result.loaders.push('fabric')
      result.modId = j.id || null
      result.title = j.name || j.id || null
      result.version = j.version || null
      result.icon = j.icon || null
      result.provides = Array.isArray(j.provides) ? j.provides : []
      const depends = j.depends || {}
      if (depends.minecraft) result.mcRange = arr(depends.minecraft)[0] || null
      if (depends.fabricloader) result.loaderRange = arr(depends.fabricloader)[0] || null
      for (const [modId, range] of Object.entries(depends)) {
        if (modId === 'minecraft' || modId === 'fabricloader' || modId === 'java') continue
        result.deps.push({ modId, range: arr(range)[0] || null })
      }
    }
  }
  if (has('quilt.mod.json')) {
    const j = readJson('quilt.mod.json')
    result.primary = result.primary || 'quilt'
    result.loaders.push('quilt')
    const ql = j?.quilt_loader
    if (ql) {
      result.modId = result.modId || ql.id || null
      result.title = result.title || ql.metadata?.name || null
      result.version = result.version || ql.version || null
    }
  }

  // 2) Forge / NeoForge
  if (tomlName) {
    let text = ''
    try { text = zip.readAsText(tomlName) } catch {}
    const deps = modsTomlDeps(text)
    const modId = tomlString(text, 'modId')
    result.modId = result.modId || modId
    result.title = result.title || tomlString(text, 'displayName')
    result.icon = result.icon || tomlString(text, 'logoFile')
    result.loaderRange = result.loaderRange || tomlString(text, 'loaderVersion')

    const depIds = deps.map((d) => d.modId)
    const isNeo = tomlName.includes('neoforge') || depIds.includes('neoforge')
    result.primary = isNeo ? 'neoforge' : 'forge'
    result.loaders.push(isNeo ? 'neoforge' : 'forge')
    // 1.20.1 的 NeoForge 就是 Forge 分支，两者互认
    result.loaders.push(isNeo ? 'forge' : 'neoforge')

    for (const d of deps) {
      if (d.modId === 'minecraft') result.mcRange = result.mcRange || d.range
      else if (d.modId === 'forge' || d.modId === 'neoforge') result.loaderRange = result.loaderRange || d.range
      else if (d.mandatory) result.deps.push({ modId: d.modId, range: d.range })
    }
  }

  result.loaders = [...new Set(result.loaders)]
  return result
}

const arr = (v) => (Array.isArray(v) ? v : [v])

/** 世界加载器能不能跑这个模组 */
function loaderCompatible(worldLoader, modLoaders, mcVersion) {
  if (!worldLoader || !modLoaders?.length) return true
  if (modLoaders.includes(worldLoader)) return true
  if (worldLoader === 'quilt' && modLoaders.includes('fabric')) return true
  // NeoForge 在 1.20.1 还是 Forge 的分支，能跑 Forge 模组；1.20.2 之后分家
  if (worldLoader === 'neoforge' && modLoaders.includes('forge') && satisfies(mcVersion, '[1.20,1.20.2)')) return true
  return false
}

module.exports = { readRequirements, loaderCompatible, satisfies, parseVer }
