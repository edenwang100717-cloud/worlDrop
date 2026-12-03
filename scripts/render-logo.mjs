import { _electron as electron } from 'playwright'
const env = { ...process.env, WD_ALLOW_MULTI: '1' }; delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
const win = await app.firstWindow()

const cube = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 100 100">
  <polygon points="50,10 92,34 50,58 8,34" fill="#ffffff"/>
  <polygon points="8,34 50,58 50,100 8,76" fill="#2F8F55"/>
  <polygon points="92,34 50,58 50,100 92,76" fill="#57D98A"/>
</svg>`

const page = (w, h, inner) => `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${w}px;height:${h}px;background:#000;overflow:hidden}
  body{display:flex;align-items:center;justify-content:center;
       font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Helvetica Neue',Arial,sans-serif;
       -webkit-font-smoothing:antialiased}
  .lock{display:flex;align-items:center;gap:92px}
  .stack{display:flex;flex-direction:column;align-items:center;gap:112px}
  .word{color:#fff;font-weight:600;letter-spacing:-0.035em;line-height:1}
</style></head><body>${inner}</body></html>`

// 横版：1600x600，按 2 倍渲染
await win.setViewportSize({ width: 1600, height: 600 })
await win.setContent(page(1600, 600, `<div class="lock">${cube(206)}<div class="word" style="font-size:168px">worlDrop</div></div>`))
await win.waitForTimeout(400)
await win.screenshot({ path: 'brand/worlDrop-dark-1600x600.png' })

// 方形：1024x1024
await win.setViewportSize({ width: 1024, height: 1024 })
await win.setContent(page(1024, 1024, `<div class="stack">${cube(392)}<div class="word" style="font-size:158px">worlDrop</div></div>`))
await win.waitForTimeout(400)
await win.screenshot({ path: 'brand/worlDrop-dark-1024.png' })

await app.close()
console.log('完成')
