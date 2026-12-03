/**
 * 内置的微软 OAuth 应用 ID。
 *
 * 设备码流程属于「公开客户端」，client_id 不是秘密，可以随应用一起分发；
 * 千万不要在这里放 client secret —— 桌面应用里的任何密钥都等于公开。
 *
 * 留空时，应用会在设置里向用户索要 ID（开发用）。
 * 也可以用环境变量 WD_MS_CLIENT_ID 覆盖，方便本地调试。
 */
module.exports = {
  clientId: '3d8af4db-3f3e-4100-a42a-c5a7c7e75ec1',
}
