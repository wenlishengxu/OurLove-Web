export const MAX_FILE = 10 * 1024 * 1024
export const MAX_THUMB = 512 * 1024
export class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function requireValue(
  condition: unknown,
  status: number,
  message: string,
): asserts condition {
  if (!condition) throw new Problem(status, message)
}
export function uuid(value: unknown) {
  requireValue(
    typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    400,
    '照片或相册编号无效。',
  )
  return value.toLowerCase()
}
export function isSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)
}
export function photoPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length <= 400 &&
    /^photos\/(?:[\p{L}\p{N}_. -]+\/)*[\p{L}\p{N}_. -]+\.(?:jpe?g|png|webp)$/iu.test(path) &&
    path.split('/').every((x) => x !== '.' && x !== '..' && x.trim().length > 0)
  )
}
export function checkedDate(value: unknown) {
  requireValue(
    typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number(value.slice(0, 4)) >= 1,
    400,
    '日期无效。',
  )
  const date = new Date(value + 'T00:00:00Z')
  requireValue(
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value,
    400,
    '日期无效。',
  )
  return value
}
export function integer(raw: unknown, fallback: number, min: number, max: number) {
  if (raw == null || raw === '') return fallback
  requireValue(
    (typeof raw === 'number' || typeof raw === 'string') && /^\d+$/.test(String(raw)),
    400,
    '分页或日期筛选参数无效。',
  )
  const n = Number(raw)
  requireValue(Number.isSafeInteger(n) && n >= min && n <= max, 400, '分页或日期筛选参数超出范围。')
  return n
}
export async function boundedBody(input: Request | Response, limit: number) {
  requireValue(Number(input.headers.get('content-length') ?? 0) <= limit, 413, '文件超过允许大小。')
  requireValue(input.body, 400, '缺少请求内容。')
  const reader = input.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new Problem(413, '文件超过允许大小。')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}
export interface Raster {
  mime_type: string
  width: number
  height: number
  ext: string
}
const invalid = () => new Problem(415, '仅支持完整的静态 JPEG、PNG 或 WebP 照片。')
export function inspect(bytes: Uint8Array, thumbnail = false): Raster {
  if (bytes.length < 20 || bytes.length > (thumbnail ? MAX_THUMB : MAX_FILE)) throw invalid()
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4))
  let width = 0,
    height = 0,
    ext = ''
  if (dv.getUint32(0) === 0x89504e47 && dv.getUint32(4) === 0x0d0a1a0a) {
    if (bytes.length < 45 || dv.getUint32(8) !== 13 || tag(12) !== 'IHDR') throw invalid()
    ext = 'png'
    width = dv.getUint32(16)
    height = dv.getUint32(20)
    let data = false,
      end = false
    for (let p = 8; p + 12 <= bytes.length;) {
      const len = dv.getUint32(p),
        type = tag(p + 4)
      if (p + len + 12 > bytes.length || type === 'acTL' || (p > 8 && type === 'IHDR'))
        throw invalid()
      p += len + 12
      if (type === 'IDAT' && len) data = true
      if (type === 'IEND') {
        end = len === 0 && p === bytes.length
        break
      }
    }
    if (!data || !end) throw invalid()
  } else if (dv.getUint16(0) === 0xffd8 && dv.getUint16(bytes.length - 2) === 0xffd9) {
    ext = 'jpg'
    let scan = false
    for (let p = 2; p + 4 < bytes.length;) {
      if (bytes[p++] !== 255) throw invalid()
      while (bytes[p] === 255) p++
      const mark = bytes[p++]
      if (p + 2 > bytes.length) throw invalid()
      const len = dv.getUint16(p)
      if (len < 2 || p + len >= bytes.length) throw invalid()
      if ([0xc0, 0xc1, 0xc2].includes(mark)) {
        if (len < 8 || width) throw invalid()
        height = dv.getUint16(p + 3)
        width = dv.getUint16(p + 5)
      }
      if (mark === 0xda) {
        scan = Boolean(width) && len >= 6 && p + len < bytes.length - 2
        break
      }
      p += len
    }
    if (!scan) throw invalid()
  } else if (tag(0) === 'RIFF' && tag(8) === 'WEBP' && dv.getUint32(4, true) + 8 === bytes.length) {
    ext = 'webp'
    for (let p = 12; p + 8 <= bytes.length;) {
      const type = tag(p),
        len = dv.getUint32(p + 4, true),
        start = p + 8
      p = start + len + (len % 2)
      if (p > bytes.length || type === 'ANIM' || type === 'ANMF') throw invalid()
      if (
        type === 'VP8 ' &&
        len >= 10 &&
        bytes[start + 3] === 0x9d &&
        bytes[start + 4] === 1 &&
        bytes[start + 5] === 0x2a
      ) {
        width = dv.getUint16(start + 6, true) & 0x3fff
        height = dv.getUint16(start + 8, true) & 0x3fff
      }
      if (type === 'VP8L' && len >= 5 && bytes[start] === 0x2f) {
        const wh = dv.getUint32(start + 1, true)
        width = (wh & 0x3fff) + 1
        height = ((wh >>> 14) & 0x3fff) + 1
      }
    }
  } else throw invalid()
  requireValue(
    width > 0 && height > 0 && width <= 16000 && height <= 16000 && width * height <= 40_000_000,
    415,
    '照片尺寸超出范围，最多 4000 万像素且单边不超过 16000 像素。',
  )
  if (thumbnail && (ext !== 'jpg' || Math.max(width, height) > 640)) throw invalid()
  return { ext, width, height, mime_type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }
}
export async function gitSha(bytes: Uint8Array<ArrayBuffer>) {
  const head = new TextEncoder().encode('blob ' + bytes.length + '\0')
  const data = new Uint8Array(head.length + bytes.length)
  data.set(head)
  data.set(bytes, head.length)
  return hex(await crypto.subtle.digest('SHA-1', data))
}
export function hex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (x) => x.toString(16).padStart(2, '0')).join('')
}
