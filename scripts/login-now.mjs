import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const auth = require('../electron/mc/auth.cjs')

const clientId = require('../electron/ms-config.cjs').clientId
console.log('[开始] 请求设备码…')

const { account } = await auth.signIn(clientId, {
  onProgress: (m) => console.log('[进度]', m),
  onDeviceCode: (dc) => {
    console.log('')
    console.log('========================================')
    console.log('  请在浏览器打开: ' + dc.verificationUri)
    console.log('  输入代码:       ' + dc.userCode)
    console.log('========================================')
    console.log('')
  },
})

console.log('[成功] 账号:', account.name, '| UUID:', account.uuid)
console.log('[成功] token 长度:', account.accessToken.length, '| 过期时间:', new Date(account.expiresAt).toLocaleString('zh-CN'))
require('node:fs').writeFileSync('/tmp/wd-account.json', JSON.stringify(account, null, 2))
