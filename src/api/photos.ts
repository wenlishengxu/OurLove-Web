import { functionsUrl, publicKey, supabase } from '@/lib/supabase'
import { wakeNotifications } from '@/lib/notifications'
import type { Photo } from '@/types/models'

const MiB = 1024 * 1024
type PhotoQuery = {
  page?: number
  size?: number
  year?: string | number
  month?: string | number
  date?: string
  album?: string
  order?: 'recent'
}
type UploadFields = {
  id: string
  batch_id?: string
  file: File
  thumbnail: Blob
  taken_at?: string
  album_id?: string
  caption?: string
}
const transfers = new Set<XMLHttpRequest>()
let lifetime = new AbortController()
window.addEventListener('ourlove:clear', () => {
  lifetime.abort()
  lifetime = new AbortController()
  for (const transfer of transfers) transfer.abort()
})

async function authHeaders() {
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('提示：登录已过期，请重新登录。')
  return { Authorization: 'Bearer ' + data.session.access_token, apikey: publicKey }
}
function endpoint(action: string, params: Record<string, string | number | undefined> = {}) {
  const url = new URL(functionsUrl)
  url.searchParams.set('action', action)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value))
  }
  return url.toString()
}
function failure(status: number, detail?: unknown) {
  if (
    typeof detail === 'string' &&
    /[\u4e00-\u9fff]/.test(detail) &&
    detail.length <= 160 &&
    !/[<>]|https?:|Bearer |github_pat_|sb_secret_/i.test(detail)
  )
    return new Error('提示：' + detail)
  const fallback: Record<number, string> = {
    401: '登录已过期，请重新登录。',
    403: '此账号没有操作权限。',
    404: '照片或服务暂不可用，请刷新重试。',
    409: '照片正在变动，请稍后重试。',
    413: '文件过大，请选择 10 MiB 以内的图片。',
    429: '请求较多，请稍后重试。',
  }
  return new Error('提示：' + (fallback[status] || '照片服务暂不可用，请检查网络和后台配置。'))
}
async function request(
  action: string,
  params: Record<string, string | number | undefined>,
  body?: object,
  signal?: AbortSignal,
) {
  const current = lifetime.signal
  const headers = await authHeaders()
  const response = await fetch(endpoint(action, params), {
    method: body ? 'POST' : 'GET',
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: signal ? AbortSignal.any([current, signal]) : current,
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw failure(response.status, payload.error)
  }
  return response
}
export async function listPhotos(
  query: PhotoQuery = {},
): Promise<{ rows: Photo[]; count: number }> {
  const params = { ...query }
  if (typeof params.month === 'string' && /^\d{4}-\d{2}$/.test(params.month)) {
    const [year, month] = params.month.split('-')
    params.year = year
    params.month = Number(month)
  }
  return (await request('list', params)).json()
}
export async function getPhoto(id: string) {
  const { data, error } = await supabase
    .from('photos')
    .select('*')
    .eq('id', id)
    .eq('status', 'ready')
    .single()
  if (error) throw error
  return data as Photo
}
export async function editPhoto(
  id: string,
  fields: Pick<Photo, 'caption' | 'album_id' | 'taken_at'>,
) {
  const { data, error } = await supabase
    .from('photos')
    .update(fields)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Photo
}
export async function deletePhoto(id: string) {
  await request('delete', {}, { id })
  wakeNotifications()
}
export async function beginPhotoUploadBatch(batchId: string, photoIds: string[]) {
  await request('begin-batch', {}, { batch_id: batchId, photo_ids: photoIds })
}
export async function finishPhotoUploadBatch(batchId: string) {
  await request('finish-batch', {}, { batch_id: batchId })
  wakeNotifications()
}
export async function photoBlob(id: string, original = false, signal?: AbortSignal) {
  const res = await request(original ? 'get' : 'thumbnail', { id }, undefined, signal)
  const blob = await res.blob()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type.split(';')[0]!))
    throw failure(415)
  return blob
}
export async function syncPhotos(onProgress?: (count: number) => void) {
  let cursor: number | null = 0
  let head: string | undefined
  let imported = 0,
    skipped = 0
  do {
    const res = await request('sync', {}, { cursor, head })
    const page = (await res.json()) as {
      next: number | null
      head: string
      imported: number
      skipped: number
    }
    imported += page.imported
    skipped += page.skipped
    onProgress?.(imported)
    if (page.next !== null && (!Number.isInteger(page.next) || page.next <= cursor))
      throw failure(502)
    cursor = page.next
    head = page.head
  } while (cursor !== null)
  return { imported, skipped }
}

export function validateFile(file: File) {
  if (file.size === 0 || file.size > 10 * MiB)
    throw new Error('提示：请选择 10 MiB 以内的非空图片。')
  if (
    !/\.(jpe?g|png|webp)$/i.test(file.name) ||
    (file.type && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
  ) {
    throw new Error('提示：支持 JPG、PNG 和 WebP 格式，请转换后再上传。')
  }
}
async function loadImage(file: File) {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
    if (
      img.naturalWidth * img.naturalHeight > 40_000_000 ||
      Math.max(img.naturalWidth, img.naturalHeight) > 16000
    )
      throw new Error()
    return img
  } catch {
    throw new Error('提示：无法读取图片，或尺寸超过 4000 万像素、单边 16000 像素。')
  } finally {
    URL.revokeObjectURL(url)
  }
}
async function scaledJpeg(img: HTMLImageElement, edge: number, quality: number) {
  const ratio = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('提示：当前浏览器无法生成缩略图。')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('提示：生成图片失败。'))),
      'image/jpeg',
      quality,
    ),
  )
}
export async function addGitThumbnail(id: string, image: HTMLImageElement) {
  const signal = lifetime.signal
  const thumbnail = await scaledJpeg(image, 640, 0.76)
  const form = new FormData()
  form.set('id', id)
  form.set('thumbnail', thumbnail, 'thumbnail.jpg')
  const response = await fetch(endpoint('preview'), {
    method: 'POST',
    headers: await authHeaders(),
    body: form,
    signal,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw failure(response.status, (await response.json().catch(() => ({}))).error)
  return ((await response.json()) as { photo: Photo }).photo
}
export async function prepareUpload(original: File, compress: boolean) {
  validateFile(original)
  const img = await loadImage(original)
  const thumbnail = await scaledJpeg(img, 640, 0.76)
  let file = original
  if (compress) {
    const compressed = await scaledJpeg(img, 2400, 0.88)
    if (compressed.size < original.size)
      file = new File([compressed], 'image.jpg', { type: 'image/jpeg' })
  }
  return { file, thumbnail }
}
export async function uploadPhoto(
  fields: UploadFields,
  progress: (value: number) => void,
): Promise<Photo> {
  const current = lifetime.signal
  const headers = await authHeaders()
  current.throwIfAborted()
  const form = new FormData()
  form.set('id', fields.id)
  if (fields.batch_id) form.set('batch_id', fields.batch_id)
  form.set('file', fields.file)
  form.set('thumbnail', fields.thumbnail, 'thumbnail.jpg')
  if (fields.album_id) form.set('album_id', fields.album_id)
  if (fields.taken_at) form.set('taken_at', fields.taken_at)
  if (fields.caption) form.set('caption', fields.caption)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    transfers.add(xhr)
    xhr.open('POST', endpoint('upload'))
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value)
    xhr.timeout = 160000
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.min(99, Math.round((e.loaded / e.total) * 100)))
    }
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(failure(0))
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response?.photo?.id) {
        progress(100)
        resolve(xhr.response.photo)
      } else reject(failure(xhr.status, xhr.response?.error))
    }
    xhr.onloadend = () => {
      transfers.delete(xhr)
    }
    xhr.send(form)
  })
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function photoFilename(photo: Photo) {
  const ext =
    photo.mime_type === 'image/jpeg' ? 'jpg' : photo.mime_type === 'image/png' ? 'png' : 'webp'
  return photo.id + '.' + ext
}
export async function backupPhotos(onProgress?: (text: string) => void) {
  // Bound each archive so mobile browsers don't need to hold the entire library in RAM.
  const { Zip, ZipPassThrough, strToU8 } = await import('fflate')
  const files: Photo[] = []
  const seen = new Set<string>()
  for (let page = 0; ; page++) {
    const batch = await listPhotos({ page, size: 24 })
    for (const row of batch.rows)
      if (!seen.has(row.id)) {
        seen.add(row.id)
        files.push(row)
      }
    if ((page + 1) * 24 >= batch.count || !batch.rows.length) break
  }
  if (!files.length) throw new Error('提示：还没有可备份的照片。')
  const date = new Date().toISOString().slice(0, 10)
  const batches: Photo[][] = []
  let group: Photo[] = [],
    bytes = 0
  for (const photo of files) {
    if (group.length && bytes + photo.size > 48 * MiB) {
      batches.push(group)
      group = []
      bytes = 0
    }
    group.push(photo)
    bytes += photo.size
  }
  if (group.length) batches.push(group)
  let completed = 0
  for (const [part, rows] of batches.entries()) {
    const chunks: BlobPart[] = []
    const zip = new Zip((err, data) => {
      if (err) throw err
      chunks.push(Uint8Array.from(data).buffer)
    })
    function append(name: string, bytes: Uint8Array) {
      const entry = new ZipPassThrough(name)
      zip.add(entry)
      entry.push(bytes, true)
    }
    for (const photo of rows) {
      onProgress?.('正在备份 ' + (completed + 1) + ' / ' + files.length)
      append(
        photoFilename(photo),
        new Uint8Array(await (await photoBlob(photo.id, true)).arrayBuffer()),
      )
      completed++
    }
    append('photos.json', strToU8(JSON.stringify(rows, null, 2)))
    zip.end()
    saveBlob(
      new Blob(chunks, { type: 'application/zip' }),
      'OurLove-photos-' + date + '-' + (part + 1) + '-of-' + batches.length + '.zip',
    )
  }
}
