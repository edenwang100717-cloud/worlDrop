import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()
await win.waitForSelector('.app, .ob-card', { timeout: 20000 })

const out = await win.evaluate(async () => {
  const log = []
  window.wd.onJavaProgress((p) => log.push(p.message))
  const t0 = Date.now()
  const res = await window.wd.java.install(21)
  return { ms: Date.now() - t0, javaPath: res.javaPath, javas: res.javas, log }
})
console.log('耗时:', (out.ms / 1000).toFixed(1) + 's')
console.log('进度:', out.log)
console.log('装好的路径:', out.javaPath)
console.log('列表:', out.javas.map((j) => `Java ${j.major} → ${j.path}`))
await app.close()
