const fs = require('node:fs')
const zlib = require('node:zlib')

/**
 * 极简 NBT 读取器 —— 只为了从 level.dat 里取几个字段。
 * 完整实现要考虑各种变体，这里按规范读，遇到未知类型直接抛错。
 */
function parse(buf) {
  let p = 0

  const u8 = () => buf[p++]
  const i16 = () => { const v = buf.readInt16BE(p); p += 2; return v }
  const i32 = () => { const v = buf.readInt32BE(p); p += 4; return v }
  const i64 = () => { const v = buf.readBigInt64BE(p); p += 8; return v }
  const f32 = () => { const v = buf.readFloatBE(p); p += 4; return v }
  const f64 = () => { const v = buf.readDoubleBE(p); p += 8; return v }
  const str = () => {
    const len = buf.readUInt16BE(p); p += 2
    const v = buf.toString('utf8', p, p + len); p += len
    return v
  }

  function payload(type) {
    switch (type) {
      case 1: return u8()
      case 2: return i16()
      case 3: return i32()
      case 4: return i64()
      case 5: return f32()
      case 6: return f64()
      case 7: { const n = i32(); const v = buf.subarray(p, p + n); p += n; return v }
      case 8: return str()
      case 9: {
        const itemType = u8()
        const n = i32()
        const out = []
        for (let i = 0; i < n; i++) out.push(payload(itemType))
        return out
      }
      case 10: {
        const out = {}
        for (;;) {
          const t = u8()
          if (t === 0) break
          const name = str()
          out[name] = payload(t)
        }
        return out
      }
      case 11: { const n = i32(); const out = []; for (let i = 0; i < n; i++) out.push(i32()); return out }
      case 12: { const n = i32(); const out = []; for (let i = 0; i < n; i++) out.push(i64()); return out }
      default: throw new Error(`未知的 NBT 类型 ${type}`)
    }
  }

  const rootType = u8()
  str() // 根节点名，通常是空串
  return payload(rootType)
}

/** 解析 level.dat 的字节内容（zip 里读出来的也能用） */
function readLevelDatBuffer(raw) {
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw
  const root = parse(buf)
  const data = root?.Data || root
  return data && typeof data === 'object' ? data : null
}

/** 读 level.dat，返回 Data 复合标签 */
function readLevelDat(file) {
  return readLevelDatBuffer(fs.readFileSync(file))
}

module.exports = { readLevelDat, readLevelDatBuffer, parse }
