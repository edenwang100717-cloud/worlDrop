// 每次打包同时递增可见版本和 buildNumber：0.4.0 → 0.4.1 → 0.4.2
import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync('./package.json', 'utf8'))
const parts = String(p.version || '0.0.0').split('.').map(Number)
if (parts.some((n) => !Number.isInteger(n))) throw new Error(`无法解析版本号: ${p.version}`)
parts[parts.length - 1] += 1
p.version = parts.join('.')
p.buildNumber = (p.buildNumber || 0) + 1
fs.writeFileSync('./package.json', JSON.stringify(p, null, 2) + '\n')
process.stdout.write(`${p.version}|${p.buildNumber}`)
