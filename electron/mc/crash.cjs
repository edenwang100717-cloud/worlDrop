const fs = require('node:fs/promises')
const path = require('node:path')
const { scanMods } = require('./modscan.cjs')

async function readNewestReport(gameDir) {
  try {
    const dir = path.join(gameDir, 'crash-reports')
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.txt')).sort()
    if (!files.length) return null
    return await fs.readFile(path.join(dir, files[files.length - 1]), 'utf8')
  } catch {
    return null
  }
}

/** 从崩溃报告里捞一句人话，别让用户只看到退出码 */
async function readCrashSummary(gameDir) {
  const text = await readNewestReport(gameDir)
  if (!text) return null
  const desc = /Description:\s*(.+)/.exec(text)?.[1]?.trim()
  const ex = /((?:[a-z0-9_]+\.)*[A-Za-z0-9_$]+(?:Exception|Error)):\s*(.+)/.exec(text)
  const parts = [desc, ex ? `${ex[1]}: ${ex[2]}` : null].filter(Boolean)
  return parts.join(' — ').slice(0, 180) || null
}

/**
 * 从崩溃报告里认出可疑模组。
 * 最可靠的线索是报告里的 "Mod File: /..../mods/xxx.jar" 行；
 * 认不出来就退回"最近一次变更里加进来的文件"。
 */
async function analyzeCrash(world, gameDir) {
  const report = await readNewestReport(gameDir)
  const summary = report ? (/Description:\s*(.+)/.exec(report)?.[1]?.trim() || null) : null

  let suspects = []
  if (report) {
    const paths = [...report.matchAll(/Mod File:\s*([^\n]+\.jar)/g)]
      .map((m) => path.basename(m[1].trim()))
    const { metas } = await scanMods(path.join(gameDir, 'mods'))
    for (const name of new Set(paths)) {
      const meta = metas.find((m) => m.file === name)
      suspects.push({
        file: name,
        path: `mods/${name}`,
        title: meta ? meta.title : name,
        modId: meta ? meta.modId : null,
      })
    }
  }

  const last = (world.changesets || []).at(-1) || null
  if (last) {
    const fromLast = suspects.filter((x) => last.files.includes(x.path))
    if (fromLast.length) suspects = fromLast
    else if (suspects.length === 0) {
      suspects = last.files
        .filter((f) => f.startsWith('mods/'))
        .map((f) => ({ file: path.basename(f), path: f, title: path.basename(f), modId: null }))
    }
  }

  // 内存不足不是模组的问题，单独标出来，免得引导用户去禁用模组
  const oom = /OutOfMemoryError|Java heap space|insufficient memory/i.test(
    `${summary || ''}\n${report || ''}`,
  )

  return {
    summary,
    suspects,
    changesetId: last ? last.id : null,
    hasReport: Boolean(report),
    kind: oom ? 'oom' : null,
  }
}

module.exports = { analyzeCrash, readCrashSummary, readNewestReport }
