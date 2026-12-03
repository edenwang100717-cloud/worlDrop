const fs = require('node:fs')
const path = require('node:path')

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

function readVersionJson(mcRoot, id) {
  const file = path.join(mcRoot, 'versions', id, `${id}.json`)
  if (!fs.existsSync(file)) throw new Error(`找不到版本 ${id}（${file}）`)
  return readJson(file)
}

/** group:artifact 作为覆盖键，natives 的分类器单独算一个 */
function libKey(lib) {
  const p = String(lib.name || '').split(':')
  return `${p[0]}:${p[1]}:${p[3] || ''}`
}

/**
 * 解析 inheritsFrom 链。Fabric 的版本 json 只写自己的库和 mainClass，
 * 其余全部继承原版，所以这里要把父子合并成一份完整描述。
 */
function resolveVersion(mcRoot, id) {
  const child = readVersionJson(mcRoot, id)
  if (!child.inheritsFrom) return child

  const parent = resolveVersion(mcRoot, child.inheritsFrom)

  const libs = new Map()
  for (const lib of parent.libraries || []) libs.set(libKey(lib), lib)
  for (const lib of child.libraries || []) libs.set(libKey(lib), lib)

  const merged = {
    ...parent,
    ...child,
    id: child.id,
    libraries: [...libs.values()],
    mainClass: child.mainClass || parent.mainClass,
    // 继承链里真正要加载的 client jar 是父版本的那一个
    jar: parent.jar || parent.id,
  }
  delete merged.inheritsFrom

  if (parent.arguments || child.arguments) {
    merged.arguments = {
      game: [...(parent.arguments?.game || []), ...(child.arguments?.game || [])],
      jvm: [...(parent.arguments?.jvm || []), ...(child.arguments?.jvm || [])],
    }
  }
  return merged
}

module.exports = { resolveVersion, readVersionJson }
