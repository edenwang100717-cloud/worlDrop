import * as esbuild from 'esbuild'
import fs from 'node:fs/promises'

const pkg = JSON.parse(await fs.readFile('package.json', 'utf8'))

await fs.rm('dist', { recursive: true, force: true })
await fs.mkdir('dist/assets', { recursive: true })

await esbuild.build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outfile: 'dist/assets/app.js',
  jsx: 'automatic',
  target: ['chrome126'],
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __APP_VERSION__: JSON.stringify(`${pkg.version}.${pkg.buildNumber || 1}`),
  },
  logLevel: 'info',
})

await fs.writeFile('dist/index.html', `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' https: data: wdmod:; style-src 'self' 'unsafe-inline'; connect-src 'self' https:; frame-src wdmod:;" />
    <title>worlDrop</title>
    <link rel="stylesheet" href="./assets/app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./assets/app.js"></script>
  </body>
</html>
`)
console.log('[build] dist/index.html + assets written')
