// 每次打包更新最后一段：0.4.0 → 0.4.0.1 → 0.4.0.2
import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync('./package.json', 'utf8'))
const parts = String(p.version || '0.0.0').split('.').map(Number)
if (parts.some((n) => !Number.isInteger(n))) throw new Error(`无法解析版本号: ${p.version}`)
while (parts.length < 4) parts.push(0)
parts[parts.length - 1] += 1
p.version = parts.join('.')
p.buildNumber = (p.buildNumber || 0) + 1
fs.writeFileSync('./package.json', JSON.stringify(p, null, 2) + '\n')
process.stdout.write(`${p.version}|${p.buildNumber}`)
