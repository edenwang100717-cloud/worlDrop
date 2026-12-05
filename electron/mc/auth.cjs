/**
 * 微软账号登录（设备码流程）→ Xbox Live → XSTS → Minecraft 服务。
 *
 * 用设备码而不是回调 URL：桌面应用不用起本地 HTTP 服务，也不用在 Azure 里
 * 配置重定向 URI，对分发出去的应用是最省事的一种。
 *
 * 唯一的硬依赖是 client_id（Azure 应用注册），它由调用方传进来。
 */
const crypto = require('node:crypto')

const AUTHORIZE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize'
const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const SCOPE = 'XboxLive.signin offline_access'

const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'

const UA = (() => { try { return `worlddrop/${require('../package.json').version}` } catch { return 'worlddrop' } })()

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

class AuthError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code || null
  }
}

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': UA,
      ...headers,
    },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  if (!res.ok) {
    const msg = data?.error_description || data?.errorMessage || data?.Message || data?.error || `HTTP ${res.status}`
    const err = new AuthError(String(msg).split('\n')[0] || `HTTP ${res.status}`, data?.error || String(res.status))
    err.status = res.status
    err.payload = data
    throw err
  }
  return data
}

async function postForm(url, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': UA,
    },
    body: new URLSearchParams(params).toString(),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  return { ok: res.ok, status: res.status, data }
}

/** 第一步：拿设备码和用户码 */
async function startDeviceCode(clientId) {
  if (!clientId) throw new AuthError('缺少 Azure 应用 ID（client_id）', 'no_client_id')
  const res = await fetch(DEVICE_CODE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': UA,
    },
    body: new URLSearchParams({ client_id: clientId, scope: SCOPE }).toString(),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  if (!res.ok) {
    const msg = data?.error_description || data?.error || `HTTP ${res.status}`
    throw new AuthError(String(msg).split('\n')[0], data?.error || String(res.status))
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: data.expires_in,
    interval: data.interval || 5,
    message: data.message,
  }
}

/**
 * 第二步：轮询换 token。
 * 用户还没授权时 AAD 返回 authorization_pending，这是正常的。
 */
async function pollToken(clientId, deviceCode, { interval = 5, expiresIn = 900, onTick, shouldStop } = {}) {
  const deadline = Date.now() + expiresIn * 1000
  let wait = interval * 1000
  let last = null

  while (Date.now() < deadline) {
    if (shouldStop?.()) throw new AuthError('已取消登录', 'cancelled')
    await new Promise((r) => setTimeout(r, wait))
    if (shouldStop?.()) throw new AuthError('已取消登录', 'cancelled')

    const { ok, data } = await postForm(TOKEN_URL, {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId,
      device_code: deviceCode,
    })

    if (ok) return data
    last = data
    if (data?.error === 'authorization_pending') { onTick?.('等待授权'); continue }
    if (data?.error === 'slow_down') { wait += 5000; onTick?.('放慢轮询'); continue }
    if (data?.error === 'expired_token') throw new AuthError('设备码已过期，请重新登录', 'expired')
    if (data?.error === 'authorization_declined') throw new AuthError('授权被拒绝', 'declined')
    throw new AuthError(last?.error_description || last?.error || '登录失败', last?.error)
  }
  throw new AuthError('登录超时，请重试', 'timeout')
}

/** 用 refresh_token 续期 */
async function refresh(clientId, refreshToken) {
  const { ok, data } = await postForm(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
    scope: SCOPE,
  })
  if (!ok) throw new AuthError(data?.error_description || '续期失败', data?.error)
  return data
}

async function xblAuthenticate(msAccessToken) {
  const data = await postJson(XBL_URL, {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msAccessToken}`,
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  })
  return data.Token
}

async function xstsAuthorize(xblToken) {
  try {
    const data = await postJson(XSTS_URL, {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    })
    return { token: data.Token, uhs: data.DisplayClaims.xui[0].uhs }
  } catch (e) {
    // XSTS 的具体原因在响应体的 XErr 字段里
    const map = {
      2148916233: '这个微软账号还没有 Xbox 档案，请先去 xbox.com 创建一个',
      2148916235: '该账号所在地区不支持 Xbox Live',
      2148916236: '该账号需要完成成人验证',
      2148916237: '该账号需要完成成人验证',
      2148916238: '这个账号被识别为未成年人，需要加入 Microsoft 家庭组并由家长批准；如果出生日期填错了，改过来即可',
    }
    const xerr = e.payload?.XErr || e.payload?.XErrCode
    if (xerr && map[Number(xerr)]) throw new AuthError(map[Number(xerr)], 'xsts')
    const detail = e.payload?.Message || e.message
    throw new AuthError(`Xbox 授权失败：${detail}${xerr ? `（XErr ${xerr}）` : ''}`, 'xsts')
  }
}

async function minecraftLogin(uhs, xstsToken) {
  try {
    const data = await postJson(MC_LOGIN_URL, {
      identityToken: `XBL3.0 x=${uhs};${xstsToken}`,
    })
    return data.access_token
  } catch (e) {
    // 微软登录已经走通了，只是 Mojang 还没把这个应用 ID 加进白名单
    const text = `${e?.message || ''} ${JSON.stringify(e?.payload || {})}`
    if (e?.status === 403 && /invalid app registration/i.test(text)) {
      throw new AuthError(
        '这个启动器的应用 ID 还在 Mojang 审核中，通过后就能用微软账号登录；在此之前可以先用离线模式玩',
        'app_not_registered',
      )
    }
    if (e?.status === 403) {
      throw new AuthError('Mojang 拒绝了这次登录（403），可能需要在官网确认账号状态', 'mc_forbidden')
    }
    throw e
  }
}

async function minecraftProfile(accessToken) {
  const res = await fetch(MC_PROFILE_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': UA },
  })
  if (res.status === 404) {
    throw new AuthError('这个微软账号还没有购买 Minecraft，正版登录无法完成；可以先购买，或继续使用离线模式', 'no_game')
  }
  if (res.status === 401) {
    throw new AuthError('登录凭据已失效，请重新登录', 'token_expired')
  }
  if (!res.ok) throw new AuthError(`获取档案失败（HTTP ${res.status}）`, 'profile')
  const data = await res.json()
  return { uuid: data.id, name: data.name, skins: data.skins || [] }
}

function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 浏览器登录：授权码 + PKCE + 本机回环地址。
 *
 * 和设备码的区别：用户点「登录」后直接在浏览器里选账号，不用抄一串代码。
 * 回环地址（loopback）是 RFC 8252 对桌面应用的标准做法，比内嵌网页安全，
 * 也不用在应用里碰用户密码。
 */
let debugLog = null
function logAuth(line) {
  try {
    if (!debugLog) {
      const path = require('node:path')
      const os = require('node:os')
      const fs = require('node:fs')
      const dir = path.join(os.homedir(), 'Library', 'Application Support', 'worlddrop')
      fs.mkdirSync(dir, { recursive: true })
      debugLog = path.join(dir, 'auth-debug.log')
    }
    require('node:fs').appendFileSync(debugLog, `${new Date().toISOString()} ${line}\n`)
  } catch {}
}

async function signInBrowser(clientId, { onProgress, onUrl, onHint, shouldStop, timeoutMs = 300000 } = {}) {
  const http = require('node:http')
  const verifier = base64url(crypto.randomBytes(32))
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
  const state = base64url(crypto.randomBytes(16))

  // 端口交给系统分配：注册的回环地址是 http://localhost，端口可变
  const server = http.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    // 不指定 host：同时监听 IPv4 和 IPv6，避免 localhost 解析到 ::1 时连不上
    server.listen(0, resolve)
  })
  const port = server.address().port
  const redirectUri = `http://localhost:${port}/callback`
  logAuth(`start: port=${port} redirect=${redirectUri} client=${clientId}`)

  const url = `${AUTHORIZE_URL}?${new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()}`

  const done = () => { try { server.close() } catch {} }

  try {
    const code = await new Promise((resolve, reject) => {
      let settled = false
      let hint = null
      const finish = (fn, arg) => {
        if (settled) return
        settled = true
        clearInterval(timer)
        clearTimeout(hint)
        done()
        fn(arg)
      }
      const page = (title, detail) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font:15px/1.7 -apple-system,'PingFang SC',sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#15181f}
div{text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#5b6375;margin:0}</style>
<div><h1>${title}</h1><p>${detail}</p></div>`

      server.on('request', (req, res) => {
        logAuth(`callback hit: ${req.url}`)
        const u = new URL(req.url, `http://localhost:${port}`)
        if (u.pathname !== '/callback') { res.writeHead(404).end(); return }
        const err = u.searchParams.get('error')
        const got = u.searchParams.get('code')
        const gotState = u.searchParams.get('state')
        if (err) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          res.end(page('登录没有完成', String(u.searchParams.get('error_description') || err)))
          finish(reject, new AuthError(String(u.searchParams.get('error_description') || err), 'browser'))
          return
        }
        if (!got || gotState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
          res.end(page('请求无效', '状态校验失败，请回到启动器重试'))
          finish(reject, new AuthError('登录回调校验失败', 'browser'))
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(page('登录完成', '可以关闭此页面，回到 worlDrop'))
        finish(resolve, got)
      })

      const timer = setInterval(() => {
        if (shouldStop?.()) finish(reject, new AuthError('已取消登录', 'cancelled'))
      }, 300)
      setTimeout(() => finish(reject, new AuthError('登录超时，请重试', 'timeout')), timeoutMs)

      onUrl?.(url)
      onProgress?.('等待浏览器授权')
      // 90 秒还没回调，多半是 Azure 里没配这个地址，给一句提示（不终止）
      hint = setTimeout(() => {
        onHint?.('如果浏览器停在 redirect_uri 错误页，说明 Azure 里还没登记 http://localhost/callback')
      }, 90000)
    })

    onProgress?.('正在换取访问令牌')
    const { ok, data } = await postForm(TOKEN_URL, {
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      scope: SCOPE,
    })
    if (!ok || !data?.access_token) {
      const desc = String(data?.error_description || data?.error || '授权码兑换失败')
      const code2 = /AADSTS50011|redirect/i.test(desc) ? 'redirect_not_registered' : 'browser'
      throw new AuthError(desc.split('\n')[0], code2)
    }

    return await finishChain(data, { onProgress })
  } finally {
    done()
  }
}

/** 完整登录：设备码 → 轮询 → 三方链 → 档案 */
async function signIn(clientId, { onProgress, shouldStop, onDeviceCode } = {}) {
  onProgress?.('正在获取设备码')
  const dc = await startDeviceCode(clientId)
  onDeviceCode?.(dc)
  onProgress?.('等待浏览器授权')

  const token = await pollToken(clientId, dc.deviceCode, {
    interval: dc.interval,
    expiresIn: dc.expiresIn,
    onTick: (m) => onProgress?.(m),
    shouldStop,
  })

  return await finishChain(token, { onProgress, deviceCode: dc })
}

/** 微软 token → Xbox Live → XSTS → Minecraft → 档案 */
async function finishChain(token, { onProgress, deviceCode = null } = {}) {
  onProgress?.('正在验证 Xbox Live')
  const xbl = await xblAuthenticate(token.access_token)
  const { token: xsts, uhs } = await xstsAuthorize(xbl)

  onProgress?.('正在登录 Minecraft')
  const mcToken = await minecraftLogin(uhs, xsts)

  onProgress?.('正在读取账号信息')
  const profile = await minecraftProfile(mcToken)

  return {
    deviceCode,
    account: {
      name: profile.name,
      uuid: profile.uuid,
      accessToken: mcToken,
      refreshToken: token.refresh_token,
      // Minecraft token 有效期约 24 小时，提前一点当作过期
      expiresAt: Date.now() + ((token.expires_in || 86400) - 300) * 1000,
      signedInAt: new Date().toISOString(),
    },
  }
}

/** 启动前确保 accessToken 有效 */
async function ensureFresh(clientId, account) {
  if (!account) return null
  if (account.expiresAt && Date.now() < account.expiresAt) return account
  if (!account.refreshToken) throw new AuthError('登录已过期，请重新登录', 'expired')
  const token = await refresh(clientId, account.refreshToken)
  return {
    ...account,
    accessToken: token.access_token,
    refreshToken: token.refresh_token || account.refreshToken,
    expiresAt: Date.now() + ((token.expires_in || 86400) - 300) * 1000,
  }
}

module.exports = {
  signIn,
  signInBrowser,
  ensureFresh,
  startDeviceCode,
  pollToken,
  xblAuthenticate,
  xstsAuthorize,
  minecraftLogin,
  minecraftProfile,
  offlineUuid,
  AuthError,
}
