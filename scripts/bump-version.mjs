// 每次构建把 buildNumber 加一，输出 0.3.0.N
import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync('./package.json', 'utf8'))
p.buildNumber = (p.buildNumber || 0) + 1
fs.writeFileSync('./package.json', JSON.stringify(p, null, 2) + '\n')
process.stdout.write(`${p.version}.${p.buildNumber}`)
