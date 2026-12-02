import { makeHandler } from '../supabase/functions/photos/handler.ts'
import { makeThumbnail } from '../supabase/functions/photos/sync.ts'
import {
  boundedBody,
  gitSha,
  inspect,
  photoPath,
  Problem,
} from '../supabase/functions/photos/validation.ts'
import type { PhotoRow } from '../supabase/functions/photos/services.ts'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAE0lEQVR4nGOcGJDAAANMcBY6BwAvMgFHQauWoAAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const WEBP = Uint8Array.from(
  atob('UklGRjAAAABXRUJQVlA4ICQAAABwAQCdASoEAAMAAUAmJZgCdAF1AAD+7c4t+/8Q5/W3/cpmAAA='),
  (c) => c.charCodeAt(0),
)
const owner = '10000000-0000-4000-8000-000000000001',
  partner = '20000000-0000-4000-8000-000000000002'
const id = '30000000-0000-4000-8000-000000000003'
function expect(ok: unknown, message = 'assertion failed'): asserts ok {
  if (!ok) throw new Error(message)
}
function eq(actual: unknown, wanted: unknown) {
  expect(actual === wanted, JSON.stringify({ actual, wanted }))
}
const ok = (body: unknown, status = 200) => Response.json(body, { status })

function upstream() {
  const cfg: Record<string, string> = {
    SUPABASE_URL: 'https://supabase.invalid',
    SUPABASE_PUBLISHABLE_KEYS: '{"default":"public-test"}',
    SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}',
    GITHUB_OWNER: 'test',
    GITHUB_REPO: 'photos',
    GITHUB_TOKEN: 'dummy',
    GITHUB_IMPORT_OWNER_UUID: owner,
  }
  const rows = new Map<string, PhotoRow>(),
    files = new Map<string, Uint8Array<ArrayBuffer>>(),
    locks = new Set<string>()
  const batches = new Map<string, { actor: string; photos: string[]; closed: boolean }>()
  const batchCalls: { name: string; payload: Record<string, unknown> }[] = []
  const flags = {
    uid: owner,
    member: true,
    private: true,
    gitCalls: 0,
    failThumbnail: false,
    failLastDelete: false,
    failFinalize: false,
    loseReadyReply: false,
    upserts: 0,
  }
  async function fake(input: RequestInfo | URL, options: RequestInit = {}) {
    const url = new URL(String(input)),
      name = url.pathname,
      headers = new Headers(options.headers),
      method = options.method ?? 'GET'
    const payload = typeof options.body === 'string' ? JSON.parse(options.body) : {}
    if (url.hostname === 'supabase.invalid') {
      if (name === '/auth/v1/user') return ok({ id: flags.uid, is_anonymous: false })
      if (name === '/rest/v1/allowed_users')
        return ok(flags.member ? [{ user_id: url.searchParams.get('user_id')!.slice(3) }] : [])
      if (name.includes('acquire_photo_lock')) {
        if (locks.has(payload.p_id)) return ok(false)
        locks.add(payload.p_id)
        return ok(true)
      }
      if (name.includes('release_photo_lock')) {
        locks.delete(payload.p_id)
        return ok(null)
      }
      if (name.includes('/rpc/notification_')) {
        batchCalls.push({ name: name.split('/').at(-1)!, payload })
        const batch = batches.get(payload.p_batch)
        if (name.endsWith('notification_begin_photo_batch')) {
          if (
            batch &&
            (batch.actor !== payload.p_actor ||
              JSON.stringify(batch.photos) !== JSON.stringify(payload.p_photos))
          )
            return ok({}, 400)
          if (!batch)
            batches.set(payload.p_batch, {
              actor: payload.p_actor,
              photos: payload.p_photos,
              closed: false,
            })
        } else if (name.endsWith('notification_start_photo_upload')) {
          if (
            !batch ||
            batch.actor !== payload.p_actor ||
            batch.closed ||
            !batch.photos.includes(payload.p_photo)
          )
            return ok({}, 400)
        } else if (name.endsWith('notification_finish_photo_batch')) {
          if (!batch || batch.actor !== payload.p_actor) return ok({}, 403)
          batch.closed = true
        } else if (name.endsWith('notification_delete_photo')) {
          if (flags.failLastDelete) {
            flags.failLastDelete = false
            return ok({}, 503)
          }
          const photo = rows.get(payload.p_photo)
          if (photo && (photo.user_id !== payload.p_actor || photo.status !== 'deleting'))
            return ok({}, 403)
          rows.delete(payload.p_photo)
        } else throw new Error('Unknown notification RPC ' + name)
        return ok(null)
      }
      eq(name, '/rest/v1/photos')
      const key = url.searchParams.get('id')?.slice(3) ?? payload.id
      const row = rows.get(key)
      if (method === 'POST') {
        if (row) return ok({}, 409)
        rows.set(key, { ...payload })
        return ok([rows.get(key)])
      }
      if (method === 'PATCH') {
        if (flags.failFinalize && payload.status === 'ready') {
          flags.failFinalize = false
          return ok({}, 500)
        }
        if (!row) return ok([])
        if (url.searchParams.get('status') === 'neq.ready' && row.status === 'ready') return ok([])
        Object.assign(row, payload)
        if (flags.loseReadyReply && payload.status === 'ready') {
          flags.loseReadyReply = false
          return ok({}, 503)
        }
        return ok([row])
      }
      if (method === 'DELETE') {
        if (flags.failLastDelete) {
          flags.failLastDelete = false
          return ok({}, 503)
        }
        rows.delete(key)
        return new Response(null, { status: 204 })
      }
      if (url.searchParams.has('id')) return ok(row ? [row] : [])
      if (url.searchParams.has('path')) {
        const p = url.searchParams.get('path')!
        if (p.startsWith('in.'))
          return ok([...rows.values()].filter((r) => p.includes('"' + r.path + '"')))
        return ok([...rows.values()].filter((r) => r.path === p.slice(3)))
      }
      const ready = [...rows.values()].filter((r) => r.status === 'ready')
      return new Response(JSON.stringify(ready), {
        headers: { 'Content-Range': '0-0/' + ready.length },
      })
    }
    eq(url.hostname, 'api.github.com')
    flags.gitCalls++
    eq(headers.get('authorization'), 'Bearer dummy')
    if (name === '/repos/test/photos') return ok({ private: flags.private, default_branch: 'main' })
    if (name.includes('/git/trees/')) {
      const tree = await Promise.all(
        [...files.entries()].map(async ([path, bytes]) => ({
          path,
          size: bytes.length,
          sha: await gitSha(bytes),
          mode: '100644',
          type: 'blob',
        })),
      )
      return ok({ truncated: false, tree })
    }
    if (name.includes('/git/blobs/')) {
      for (const bytes of files.values())
        if (name.endsWith(await gitSha(bytes))) return new Response(bytes)
      return ok({}, 404)
    }
    const path = decodeURIComponent(name.split('/contents/')[1] ?? '')
    const bytes = files.get(path)
    if (method === 'PUT') {
      if (flags.failThumbnail && path.startsWith('thumbnails/')) {
        flags.failThumbnail = false
        return ok({}, 503)
      }
      if (bytes && payload.sha !== (await gitSha(bytes))) return ok({}, 409)
      const data = Uint8Array.from(atob(payload.content), (c) => c.charCodeAt(0))
      files.set(path, data)
      flags.upserts++
      return ok({ content: { sha: await gitSha(data) } })
    }
    if (!bytes) return ok({}, 404)
    if (method === 'DELETE') {
      if (payload.sha !== (await gitSha(bytes))) return ok({}, 409)
      files.delete(path)
      return ok({})
    }
    if (headers.get('accept')?.includes('raw+')) return new Response(bytes)
    return ok({ type: 'file', sha: await gitSha(bytes) })
  }
  const handler = makeHandler((k) => cfg[k], fake)
  function call(action: string, body?: BodyInit, query = '', extra: HeadersInit = {}) {
    const headers = new Headers({
      Authorization: 'Bearer synthetic-token-12345',
      origin: 'http://localhost:5173',
      ...extra,
    })
    if (typeof body === 'string') headers.set('Content-Type', 'application/json')
    return handler(
      new Request('https://edge.invalid/functions/v1/photos?action=' + action + query, {
        method: body ? 'POST' : 'GET',
        headers,
        body,
      }),
    )
  }
  function upload(batch?: string, photoId = id) {
    const form = new FormData()
    form.set('id', photoId)
    if (batch) form.set('batch_id', batch)
    form.set('file', new File([PNG], 'picture.png', { type: 'image/png' }))
    form.set('thumbnail', new File([makeThumbnail(PNG)!], 'thumb.jpg', { type: 'image/jpeg' }))
    return call('upload', form)
  }
  return { call, upload, rows, files, flags, cfg, batches, batchCalls }
}

Deno.test(
  'lost ready response preserves the committed shared photo and retries without another batch',
  async () => {
    const ctx = upstream()
    ctx.flags.loseReadyReply = true
    eq((await ctx.upload()).status, 502)
    eq(ctx.rows.get(id)?.status, 'ready')
    const calls = ctx.batchCalls.length
    eq((await ctx.upload()).status, 200)
    eq(ctx.batchCalls.length, calls)
    eq(ctx.flags.upserts, 2)
  },
)
Deno.test(
  'explicit upload rounds bind authenticated owner and frozen photo IDs; finishing makes no Git calls',
  async () => {
    const ctx = upstream(),
      batch = crypto.randomUUID(),
      second = crypto.randomUUID()
    eq(
      (
        await ctx.call(
          'begin-batch',
          JSON.stringify({ batch_id: batch, photo_ids: [id, second], p_actor: partner }),
        )
      ).status,
      400,
    )
    eq(
      (await ctx.call('begin-batch', JSON.stringify({ batch_id: batch, photo_ids: [id, second] })))
        .status,
      200,
    )
    eq(ctx.flags.gitCalls, 0)
    eq(ctx.batches.get(batch)?.actor, owner)
    eq((await ctx.upload(batch)).status, 200)
    const calls = ctx.flags.gitCalls
    eq((await ctx.call('finish-batch', JSON.stringify({ batch_id: batch }))).status, 200)
    eq(ctx.flags.gitCalls, calls)
    eq((await ctx.upload(batch, second)).status, 502)
    eq((await ctx.upload(batch)).status, 200)
    ctx.flags.member = false
    eq((await ctx.call('finish-batch', JSON.stringify({ batch_id: batch }))).status, 403)
  },
)

Deno.test('PNG and WebP fixtures are decoded to dimension-bounded real JPEG thumbnails', () => {
  for (const image of [PNG, WEBP]) {
    const info = inspect(image)
    eq(info.width, 4)
    eq(info.height, 3)
    const thumb = makeThumbnail(image)
    expect(thumb)
    eq(inspect(thumb, true).mime_type, 'image/jpeg')
  }
})
Deno.test('read and mutation both require membership before repository access', async () => {
  const ctx = upstream()
  ctx.flags.member = false
  for (const [action, body] of [
    ['get', undefined],
    ['delete', '{}'],
    ['sync', '{}'],
    ['list', undefined],
  ] as const) {
    eq((await ctx.call(action, body)).status, 403)
  }
  eq(ctx.flags.gitCalls, 0)
  eq((await ctx.call('get', undefined, '', { Authorization: '' })).status, 401)
  eq((await ctx.call('list', undefined, '', { origin: 'https://unlisted.invalid' })).status, 403)
})
Deno.test(
  'public repo is refused before uploading and unsupported method is rejected',
  async () => {
    const ctx = upstream()
    ctx.flags.private = false
    eq((await ctx.upload()).status, 503)
    eq(ctx.files.size, 0)
    eq((await ctx.call('delete')).status, 405)
  },
)
Deno.test(
  'partial upload resumes once; missing final database confirmation is recoverable',
  async () => {
    const ctx = upstream()
    ctx.flags.failThumbnail = true
    eq((await ctx.upload()).status, 502)
    eq(ctx.files.size, 1)
    eq(ctx.rows.get(id)?.status, 'error')
    ctx.flags.failFinalize = true
    eq((await ctx.upload()).status, 502)
    eq(ctx.files.size, 2)
    eq((await ctx.upload()).status, 200)
    eq((await ctx.upload()).status, 200)
    eq(ctx.flags.upserts, 2)
    const listed = await (await ctx.call('list')).json()
    eq(listed.count, 1)
    const res = await ctx.call('get', undefined, '&id=' + id)
    eq(res.status, 200)
    eq(res.headers.get('Content-Type'), 'image/png')
    expect(res.headers.get('Cache-Control')?.includes('no-store'))
    eq(res.headers.get('Location'), null)
    eq((await res.arrayBuffer()).byteLength, PNG.length)
    ctx.flags.uid = partner
    eq((await ctx.call('thumbnail', undefined, '&id=' + id)).status, 200)
    eq((await ctx.call('delete', JSON.stringify({ id }))).status, 403)
    eq(ctx.files.size, 2)
    ctx.flags.uid = owner
    ctx.flags.failLastDelete = true
    eq((await ctx.call('delete', JSON.stringify({ id }))).status, 502)
    eq(ctx.files.size, 0)
    eq(ctx.rows.get(id)?.status, 'deleting')
    eq((await ctx.call('delete', JSON.stringify({ id }))).status, 200)
    eq(ctx.rows.size, 0)
  },
)
Deno.test(
  'manual Git import binds configured owner, checks active snapshot, generates one thumbnail',
  async () => {
    const ctx = upstream()
    ctx.flags.uid = partner
    ctx.files.set('photos/2026/12/见面.PNG', PNG)
    ctx.files.set('photos/第二张.webp', WEBP)
    const first = await ctx.call('sync', '{}')
    eq(first.status, 200)
    const page = await first.json()
    eq(page.imported, 1)
    eq(page.next, 1)
    eq((await ctx.call('sync', JSON.stringify({ cursor: 1, head: 'invalid' }))).status, 409)
    const next = await (
      await ctx.call('sync', JSON.stringify({ cursor: page.next, head: page.head }))
    ).json()
    eq(next.next, null)
    eq(next.imported, 1)
    eq(ctx.rows.size, 2)
    const row = [...ctx.rows.values()][0]!
    eq(row.user_id, owner)
    expect(row.thumbnail_path)
    eq((await ctx.call('thumbnail', undefined, '&id=' + row.id)).status, 200)
    ctx.files.delete(row.path)
    eq((await ctx.call('thumbnail', undefined, '&id=' + row.id)).status, 404)
    eq((await ctx.call('get', undefined, '&id=' + row.id)).status, 404)
  },
)
Deno.test(
  'changed Git file survives a stale delete, and a stale index cannot read it',
  async () => {
    const ctx = upstream()
    eq((await ctx.upload()).status, 200)
    const row = ctx.rows.get(id)!
    ctx.files.set(row.path, WEBP)
    eq((await ctx.call('delete', JSON.stringify({ id }))).status, 409)
    eq(ctx.files.size, 2)
    eq((await ctx.call('get', undefined, '&id=' + id)).status, 409)
  },
)
Deno.test(
  'only the import owner can fill a missing preview, without overwriting an existing preview',
  async () => {
    const ctx = upstream()
    ctx.files.set('photos/manual.png', PNG)
    eq((await ctx.call('sync', '{}')).status, 200)
    const row = [...ctx.rows.values()][0]!
    ctx.files.delete(row.thumbnail_path!)
    row.thumbnail_path = null
    row.thumbnail_sha = null
    function preview() {
      const form = new FormData()
      form.set('id', row.id)
      form.set('thumbnail', new File([makeThumbnail(PNG)!], 'preview.jpg', { type: 'image/jpeg' }))
      return ctx.call('preview', form)
    }
    ctx.flags.uid = partner
    eq((await preview()).status, 403)
    eq(ctx.files.size, 1)
    ctx.flags.uid = owner
    eq((await preview()).status, 200)
    const writes = ctx.flags.upserts
    eq((await preview()).status, 200)
    eq(ctx.flags.upserts, writes)
    eq((await ctx.call('thumbnail', undefined, '&id=' + row.id)).status, 200)
  },
)
Deno.test(
  'directory and streamed body limits are enforced independently of Content-Length',
  async () => {
    for (const path of [
      'thumbnails/a.png',
      'photos/../notes.png',
      'photos/%2f.png',
      'photos/a\\b.png',
      'photos/.git/../a.png',
    ])
      eq(photoPath(path), false)
    eq(photoPath('photos/2026/12/私密 照片.JPG'), true)
    try {
      await boundedBody(new Response(new Uint8Array(100)), 50)
      throw new Error('oversize accepted')
    } catch (e) {
      expect(e instanceof Problem && e.status === 413)
    }
  },
)
