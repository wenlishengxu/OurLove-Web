import { authorize, Database, Git, type Env, type Fetch, type PhotoRow } from './services.ts'
import {
  boundedBody,
  checkedDate,
  gitSha,
  hex,
  inspect,
  integer,
  MAX_FILE,
  MAX_THUMB,
  Problem,
  requireValue,
  uuid,
} from './validation.ts'
import { syncBatch } from './sync.ts'

const exposed =
  'id,user_id,path,thumbnail_path,caption,album_id,taken_at,size,width,height,mime_type,status,source,created_at,updated_at'
async function list(db: Database, search: URLSearchParams) {
  const page = integer(search.get('page'), 0, 0, 100000),
    size = integer(search.get('size'), 24, 1, 100)
  const filters = new URLSearchParams({
    select: exposed,
    status: 'eq.ready',
    order: 'taken_at.desc.nullslast,created_at.desc,id.asc',
    limit: String(size),
    offset: String(page * size),
  })
  if (search.get('order') === 'recent') filters.set('order', 'created_at.desc,id.asc')
  if (search.get('album')) filters.set('album_id', 'eq.' + uuid(search.get('album')))
  const year = integer(search.get('year'), 0, 1, 9998),
    month = integer(search.get('month'), 0, 1, 12)
  requireValue(!month || year, 400, '月份筛选需要选择年份。')
  if (search.get('date')) filters.set('taken_at', 'eq.' + checkedDate(search.get('date')))
  else if (year) {
    const pad = (x: number) => String(x).padStart(2, '0')
    const first = String(year).padStart(4, '0') + '-' + pad(month || 1) + '-01'
    const next =
      String(!month || month === 12 ? year + 1 : year).padStart(4, '0') +
      '-' +
      pad(!month || month === 12 ? 1 : month + 1) +
      '-01'
    filters.append('taken_at', 'gte.' + first)
    filters.append('taken_at', 'lt.' + next)
  }
  const res = await db.call('photos', { headers: { Prefer: 'count=exact' } }, filters)
  return {
    rows: await res.json(),
    count: Number(res.headers.get('content-range')?.split('/')[1] ?? 0),
  }
}
async function upload(request: Request, db: Database, uid: string, git: Git) {
  const type = request.headers.get('content-type') ?? ''
  requireValue(type.startsWith('multipart/form-data;'), 415, '请选择照片文件。')
  const bounded = await boundedBody(request, MAX_FILE + MAX_THUMB + 65536)
  const form = await new Response(bounded, { headers: { 'content-type': type } })
    .formData()
    .catch(() => {
      throw new Problem(400, '无法读取上传表单。')
    })
  const id = uuid(form.get('id')),
    file = form.get('file'),
    thumbnail = form.get('thumbnail')
  const suppliedBatch = form.get('batch_id'),
    batchId = suppliedBatch ? uuid(suppliedBatch) : crypto.randomUUID()
  requireValue(file instanceof File && thumbnail instanceof File, 400, '缺少照片或缩略图。')
  requireValue(
    file.size <= MAX_FILE && thumbnail.size <= MAX_THUMB,
    413,
    '照片上限为 10 MiB，缩略图上限为 512 KiB。',
  )
  const original = new Uint8Array(await file.arrayBuffer()),
    small = new Uint8Array(await thumbnail.arrayBuffer())
  const info = inspect(original),
    thumbInfo = inspect(small, true)
  requireValue(
    (!file.type || file.type === info.mime_type) &&
      (!thumbnail.type || thumbnail.type === thumbInfo.mime_type),
    415,
    '文件类型与实际内容不匹配。',
  )
  const album_id = form.get('album_id') ? uuid(form.get('album_id')) : null
  const taken_at = checkedDate(form.get('taken_at') || new Date().toISOString().slice(0, 10))
  const caption = form.get('caption') ?? ''
  requireValue(typeof caption === 'string' && caption.length <= 2000, 400, '照片描述最多 2000 字。')
  const original_sha = await gitSha(original),
    thumbnail_sha = await gitSha(small)
  const fingerprint = hex(await crypto.subtle.digest('SHA-256', original))
  return await db.locked(id, async () => {
    let row = await db.photo(id)
    if (row) {
      requireValue(row.user_id === uid && row.source === 'web', 403, '没有操作权限。')
      requireValue(
        row.fingerprint === fingerprint && row.status !== 'deleting',
        409,
        '重试时请选择原照片。',
      )
      if (row.status === 'ready') return { photo: publicPhoto(row) }
    }
    if (!suppliedBatch) await db.beginBatch(uid, batchId, [id])
    await db.startUpload(uid, batchId, id)
    const path =
      row?.path ??
      'photos/' + taken_at.slice(0, 4) + '/' + taken_at.slice(5, 7) + '/' + id + '.' + info.ext
    const thumbnail_path = 'thumbnails/' + id + '.jpg'
    if (!row)
      row = await db.save({
        id,
        user_id: uid,
        path,
        thumbnail_path,
        album_id,
        taken_at,
        caption,
        status: 'uploading',
        source: 'web',
        original_sha,
        thumbnail_sha,
        fingerprint,
        size: original.length,
        width: info.width,
        height: info.height,
        mime_type: info.mime_type,
        notification_batch_id: batchId,
      })
    else row = await db.save({ notification_batch_id: batchId }, id)
    try {
      await git.write(path, original, original_sha)
      // Re-encoding in another browser may give a different JPEG for the same original.
      const storedThumbSha = row.thumbnail_sha
      const currentThumb = await git.current(thumbnail_path)
      let finalThumbSha = storedThumbSha
      if (!currentThumb || currentThumb !== storedThumbSha) {
        requireValue(
          !currentThumb || currentThumb === thumbnail_sha,
          409,
          '缩略图已变化，请检查仓库后重试。',
        )
        if (storedThumbSha !== thumbnail_sha) await db.save({ thumbnail_sha }, id)
        await git.write(thumbnail_path, small, thumbnail_sha)
        finalThumbSha = thumbnail_sha
      }
      row = await db.save({ status: 'ready', thumbnail_sha: finalThumbSha }, id)
      if (!suppliedBatch) await db.finishBatch(uid, batchId).catch(() => undefined)
      return { photo: publicPhoto(row) }
    } catch (e) {
      await db.markUploadError(id).catch(() => undefined)
      throw e
    }
  })
}
function publicPhoto(photo: PhotoRow) {
  return Object.fromEntries(Object.entries(photo).filter(([k]) => exposed.split(',').includes(k)))
}
async function supplyThumbnail(req: Request, db: Database, uid: string, git: Git) {
  const type = req.headers.get('content-type') ?? ''
  requireValue(type.startsWith('multipart/form-data;'), 415, '请选择 JPEG 缩略图。')
  const body = await boundedBody(req, MAX_THUMB + 8192)
  const form = await new Response(body, { headers: { 'content-type': type } })
    .formData()
    .catch(() => {
      throw new Problem(400, '无法读取缩略图表单。')
    })
  const id = uuid(form.get('id')),
    file = form.get('thumbnail')
  requireValue(file instanceof File, 400, '缺少缩略图。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  inspect(bytes, true)
  return await db.locked(id, async () => {
    const row = await db.photo(id)
    requireValue(
      row?.status === 'ready' && row.user_id === uid && row.source === 'git',
      403,
      '仅导入照片的所有者可以补充缩略图。',
    )
    if (row.thumbnail_path) return { photo: publicPhoto(row) }
    requireValue(
      (await git.current(row.path)) === row.original_sha,
      409,
      '原图已发生变化，请同步后重试。',
    )
    const thumbnail_path = 'thumbnails/' + id + '.jpg'
    const current = await git.current(thumbnail_path)
    let thumbnail_sha = await gitSha(bytes)
    if (current && row.thumbnail_sha === current) thumbnail_sha = current
    else {
      requireValue(!current || current === thumbnail_sha, 409, '缩略图文件已发生变化，请检查仓库。')
      await db.save({ thumbnail_sha }, id)
      await git.write(thumbnail_path, bytes, thumbnail_sha)
    }
    return { photo: publicPhoto(await db.save({ thumbnail_path, thumbnail_sha }, id)) }
  })
}
async function remove(id: string, db: Database, uid: string, git: Git) {
  return await db.locked(id, async () => {
    const row = await db.photo(id)
    if (!row) return { deleted: true }
    requireValue(row.user_id === uid, 403, '仅照片所有者可以删除。')
    // Detect out-of-band changes before removing either file. GitHub still checks SHA on each DELETE.
    for (const [path, sha] of [
      [row.path, row.original_sha],
      [row.thumbnail_path, row.thumbnail_sha],
    ] as const) {
      if (path) {
        const current = await git.current(path)
        requireValue(!current || current === sha, 409, '仓库文件已变化，请先同步后再删除。')
      }
    }
    await db.save({ status: 'deleting' }, id)
    if (row.thumbnail_path) await git.remove(row.thumbnail_path, row.thumbnail_sha)
    await git.remove(row.path, row.original_sha)
    await db.notificationRpc('notification_delete_photo', { p_actor: uid, p_photo: id })
    return { deleted: true }
  })
}
async function readPrivateFile(id: string, thumbnail: boolean, db: Database, git: Git) {
  const row = await db.photo(id)
  requireValue(row?.status === 'ready', 404, '找不到这张照片。')
  const path = thumbnail ? row.thumbnail_path : row.path,
    sha = thumbnail ? row.thumbnail_sha : row.original_sha
  requireValue(path && sha, 404, '此照片暂未生成缩略图。')
  // Do not serve a blob from Git history after an external replacement or deletion.
  if (thumbnail && row.source === 'git')
    requireValue(
      (await git.current(row.path)) === row.original_sha,
      404,
      '原图已在仓库中更改，请重新同步。',
    )
  const bytes = await git.readCurrent(path, sha, thumbnail ? MAX_THUMB : MAX_FILE)
  const info = inspect(bytes, thumbnail)
  return new Response(bytes, {
    headers: {
      'Content-Type': info.mime_type,
      'Content-Disposition': 'inline; filename="' + id + '.' + info.ext + '"',
    },
  })
}
async function readJson(req: Request) {
  const bytes = await boundedBody(req, 4096)
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes))
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Record<string, unknown>
  } catch {
    /* return a safe, structured error */
  }
  throw new Problem(400, '请求参数无效。')
}
export function makeHandler(env: Env, run: Fetch = fetch) {
  return async (req: Request) => {
    const origin = req.headers.get('origin')
    const allowed = env('ALLOWED_ORIGINS')
      ?.split(',')
      .map((s) => s.trim())
    const originOK =
      !origin ||
      (allowed
        ? allowed.includes(origin)
        : origin === 'https://wenlishengxu.github.io' ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin))
    const common = new Headers({
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin, Authorization',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
    if (origin && originOK) common.set('Access-Control-Allow-Origin', origin)
    function finish(res: Response) {
      common.forEach((v, k) => res.headers.set(k, v))
      return res
    }
    try {
      requireValue(originOK, 403, '来源不在允许列表中。')
      if (req.method === 'OPTIONS')
        return finish(
          new Response(null, {
            status: 204,
            headers: {
              'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
              'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
              'Access-Control-Max-Age': '600',
            },
          }),
        )
      const search = new URL(req.url).searchParams,
        action = search.get('action') ?? ''
      requireValue(
        [
          'list',
          'get',
          'thumbnail',
          'upload',
          'delete',
          'sync',
          'preview',
          'begin-batch',
          'finish-batch',
        ].includes(action),
        400,
        '未知照片操作。',
      )
      requireValue(
        req.method === (['list', 'get', 'thumbnail'].includes(action) ? 'GET' : 'POST'),
        405,
        '请求方法无效。',
      )
      const auth = await authorize(req, env, run)
      if (action === 'list') return finish(Response.json(await list(auth.reader, search)))
      if (action === 'begin-batch' || action === 'finish-batch') {
        const input = await readJson(req),
          batch = uuid(input.batch_id)
        requireValue(
          Object.keys(input).every((key) =>
            ['batch_id', ...(action === 'begin-batch' ? ['photo_ids'] : [])].includes(key),
          ),
          400,
          '批次参数无效。',
        )
        if (action === 'begin-batch') {
          requireValue(
            Array.isArray(input.photo_ids) &&
              input.photo_ids.length > 0 &&
              input.photo_ids.length <= 100,
            400,
            '请选择本轮照片。',
          )
          await auth.admin().beginBatch(
            auth.uid,
            batch,
            input.photo_ids.map((id) => uuid(id)),
          )
        } else await auth.admin().finishBatch(auth.uid, batch)
        return finish(Response.json({ batch_id: batch }))
      }
      const git = await new Git(env, run).open()
      if (action === 'get' || action === 'thumbnail')
        return finish(
          await readPrivateFile(uuid(search.get('id')), action === 'thumbnail', auth.reader, git),
        )
      if (action === 'upload')
        return finish(Response.json(await upload(req, auth.admin(), auth.uid, git)))
      if (action === 'preview')
        return finish(Response.json(await supplyThumbnail(req, auth.admin(), auth.uid, git)))
      const input = await readJson(req)
      if (action === 'delete')
        return finish(Response.json(await remove(uuid(input.id), auth.admin(), auth.uid, git)))
      return finish(Response.json(await syncBatch(git, auth.admin(), env, input)))
    } catch (e) {
      const problem = e instanceof Problem ? e : new Problem(503, '照片服务暂不可用，请稍后重试。')
      return finish(Response.json({ error: problem.message }, { status: problem.status }))
    }
  }
}
