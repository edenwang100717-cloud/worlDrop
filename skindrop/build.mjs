import * as esbuild from 'esbuild'
import fs from 'node:fs/promises'

const pkg = JSON.parse(await fs.readFile('package.json', 'utf8'))

await fs.rm('dist', { recursive: true, force: true })
await fs.mkdir('dist', { recursive: true })

await esbuild.build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outfile: 'dist/app.js',
  jsx: 'automatic',
  target: ['chrome126'],
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __APP_VERSION__: JSON.stringify(`${pkg.version}.${pkg.buildNumber || 1}`),
  },
  logLevel: 'error',
})

await fs.writeFile('dist/index.html', `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline';" />
    <title>skinDrop</title>
    <link rel="stylesheet" href="./app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./app.js"></script>
  </body>
</html>
`)
console.log('[build] skindrop dist written')
