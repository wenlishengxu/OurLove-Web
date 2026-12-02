import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../../', import.meta.url))
const { gardenDatabase, alice, bob, outsider } = await import(
  pathToFileURL(project + '/tests/helpers/garden-db.mjs').href
)
const { makeGardenHandler } = await import(
  pathToFileURL(project + '/supabase/functions/garden/handler.ts').href
)
export { alice, bob, outsider }
export const base = 'http://localhost:5184'
export const storageKey = 'sb-localhost-auth-token'
export function sessionFor(id) {
  const user = {
    id,
    email: (id === alice ? 'alice' : 'bob') + '@fixture.invalid',
    aud: 'authenticated',
    role: 'authenticated',
    is_anonymous: false,
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: '2026-12-01T00:00:00Z',
  }
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token =
      'eyJhbGciOiJIUzI1NiJ9.' +
      Buffer.from(JSON.stringify({ sub: id, exp })).toString('base64url') +
      '.fixture'
  return {
    access_token: token,
    refresh_token: 'fixture-refresh',
    expires_in: 3600,
    expires_at: exp,
    token_type: 'bearer',
    user,
  }
}
export async function startFixture() {
  const html = await readFile(resolve(project, 'dist/index.html'), 'utf8')
  const entry = html.match(/src="\/OurLove-Web\/(assets\/index-[^"]+\.js)"/)?.[1]
  const bundle = entry ? await readFile(resolve(project, 'dist', entry), 'utf8') : ''
  if (!bundle.includes(base) || !bundle.includes('sb_publishable_local_preview_only'))
    throw Error('先按 tests/browser/README.md 用本地模拟 VITE 配置构建，再运行浏览器测试。')
  const db = await gardenDatabase(),
    sessions = [sessionFor(alice), sessionFor(bob), sessionFor(outsider)],
    background = new Set()
  const stats = {
    providerCalls: 0,
    pushes: [],
    requests: 0,
    errors: [],
    tokens: false,
    failMutation: false,
    dropMutationResponse: false,
    dropRecordResponse: false,
    failProvider: false,
    photoCalls: [],
  }
  const env = {
    SUPABASE_URL: base,
    SUPABASE_ANON_KEY: 'sb_publishable_local_preview_only',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-private',
    GARDEN_CALLBACK_SECRET: 'local-callback-fixture-000000000000000000',
    GARDEN_WORKER_SECRET: 'local-worker-fixture-00000000000000000000',
  }
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': 'content-range',
    'cache-control': 'no-store',
  }
  const normalize = (value, key = '') =>
    value instanceof Date
      ? key.endsWith('_date') || ['birthday', 'taken_at', 'completed_at'].includes(key)
        ? value.toISOString().slice(0, 10)
        : value.toISOString()
      : Array.isArray(value)
        ? value.map((item) => normalize(item))
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value).map(([name, item]) => [name, normalize(item, name)]),
            )
          : value
  const json = (value, status = 200, headers = {}) =>
    Response.json(normalize(value), { status, headers: { ...cors, ...headers } })
  const columns = new Set([
    'user_id',
    'id',
    'name',
    'sequence',
    'created_at',
    'updated_at',
    'from_user_id',
    'to_user_id',
    'tree_type',
    'delta',
    'status',
    'diary_date',
    'event_date',
    'album_id',
    'taken_at',
    'category',
    'event_type',
    'city_id',
    'city_name',
    'latitude',
    'longitude',
    'target_date',
    'completed_at',
  ])
  const tables = new Set([
    'allowed_users',
    'profiles',
    'site_settings',
    'garden_trees',
    'garden_events',
    'garden_notifications',
    'notification_events',
    'notification_preferences',
    'login_usernames',
    'anniversaries',
    'diaries',
    'memories',
    'timeline_entries',
    'travels',
    'wishes',
    'albums',
    'messages',
    'photos',
  ])
  const rpcs = {
    garden_initialize: [],
    garden_act: ['p_request_id', 'p_tree_type', 'p_action', 'p_reason'],
    garden_save_preferences: ['p_enabled', 'p_heart', 'p_mood', 'p_quiet_start', 'p_quiet_end'],
    garden_test_notification: ['p_request_id'],
    garden_claim_notifications: ['p_actor', 'p_limit'],
    garden_finish_notification: [
      'p_id',
      'p_lease',
      'p_status',
      'p_message_id',
      'p_error',
      'p_retry',
    ],
    garden_record_delivery: ['p_id', 'p_message_id', 'p_status'],
    garden_pause_push: ['p_user'],
    photo_stats: [],
  }
  rpcs.notification_save_preferences = [
    'p_enabled',
    'p_heart',
    'p_mood',
    'p_diary',
    'p_album',
    'p_travel',
    'p_message',
    'p_milestone',
    'p_wish',
    'p_quiet_start',
    'p_quiet_end',
  ]
  async function query(role, id, fn) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify(id ? { sub: id, is_anonymous: false } : {}),
      ])
      if (role) await tx.exec('set local role ' + role)
      return fn(tx)
    })
  }
  let handler
  async function api(req) {
    const url = new URL(req.url)
    stats.requests++
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const authorization = req.headers.get('authorization'),
      session = sessions.find((s) => authorization === 'Bearer ' + s.access_token),
      admin = req.headers.get('apikey') === 'fixture-private'
    if (url.hostname === 'www.pushplus.plus') {
      stats.providerCalls++
      const input = await req.json()
      stats.pushes.push(input)
      if (!String(input.token).startsWith('synthetic_'))
        throw Error('A real credential must never enter local tests')
      return json({
        code: stats.failProvider ? 905 : 200,
        data: 'fixture-short-code',
        msg: 'simulated response',
      })
    }
    if (url.origin !== base) throw Error('Blocked nonfixture destination ' + url.origin)
    if (url.pathname === '/auth/v1/user')
      return session ? json(session.user) : json({ error: 'Invalid session' }, 401)
    if (url.pathname.startsWith('/functions/v1/garden')) {
      const input = await req
        .clone()
        .json()
        .catch(() => ({}))
      if (stats.failMutation && input.operation === 'act')
        return json({ error: '模拟数据库不可用' }, 503)
      const response = await handler(req)
      if (stats.dropMutationResponse && input.operation === 'act') {
        stats.dropMutationResponse = false
        return new Response('connection ended after commit', { status: 503, headers: cors })
      }
      return response
    }
    if (url.pathname.startsWith('/functions/v1/photos')) {
      if (!session) return json({ error: 'Not authenticated' }, 401)
      const action = url.searchParams.get('action')
      stats.photoCalls.push(action)
      return await query('service_role', session.user.id, async (tx) => {
        if (action === 'begin-batch' || action === 'finish-batch') {
          const input = await req.json()
          if (action === 'begin-batch')
            await tx.query('select notification_begin_photo_batch($1,$2,$3)', [
              session.user.id,
              input.batch_id,
              input.photo_ids,
            ])
          else
            await tx.query('select notification_finish_photo_batch($1,$2)', [
              session.user.id,
              input.batch_id,
            ])
          return json({ batch_id: input.batch_id })
        }
        if (action === 'upload') {
          const form = await req.formData(),
            id = form.get('id'),
            batch = form.get('batch_id'),
            file = form.get('file')
          await tx.query('select notification_start_photo_upload($1,$2,$3)', [
            session.user.id,
            batch,
            id,
          ])
          const row = (
            await tx.query(
              `insert into photos(id,user_id,path,size,width,height,mime_type,status,notification_batch_id,album_id,taken_at)
            values($1,$2,$3,$4,4,3,'image/png','ready',$5,$6,$7) returning *`,
              [
                id,
                session.user.id,
                'photos/2026/12/' + id + '.png',
                file.size,
                batch,
                form.get('album_id') || null,
                form.get('taken_at'),
              ],
            )
          ).rows[0]
          return json({ photo: row })
        }
        if (action === 'delete') {
          const input = await req.json()
          await tx.query("update photos set status='deleting' where id=$1 and user_id=$2", [
            input.id,
            session.user.id,
          ])
          await tx.query('select notification_delete_photo($1,$2)', [session.user.id, input.id])
          return json({ deleted: true })
        }
        if (action === 'sync') return json({ imported: 0, skipped: 0, next: null, head: 'fixture' })
        if (action === 'thumbnail' || action === 'get')
          return new Response(
            Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAE0lEQVR4nGOcGJDAAANMcBY6BwAvMgFHQauWoAAAAABJRU5ErkJggg==',
              'base64',
            ),
            { headers: { ...cors, 'content-type': 'image/png' } },
          )
        const album = url.searchParams.get('album'),
          result = await tx.query(
            "select * from photos where status='ready'" + (album ? ' and album_id=$1' : ''),
            album ? [album] : [],
          )
        return json({ rows: result.rows, count: result.rows.length })
      })
    }
    if (!session && !admin) return json({ error: 'Not authenticated' }, 401)
    const role = admin ? 'service_role' : 'authenticated',
      id = session?.user.id
    try {
      const rpc = url.pathname.split('/rpc/')[1]
      if (rpc) {
        if (!Object.hasOwn(rpcs, rpc)) throw Error('Unknown fixture RPC ' + rpc)
        const input = await req.json(),
          args = rpcs[rpc].map((name) => input[name] ?? null)
        const params = args.map((_, i) => '$' + (i + 1)).join(',')
        const result = await query(role, id, (tx) =>
          tx.query(`select to_jsonb(public.${rpc}(${params})) as data`, args),
        )
        return json(result.rows[0].data)
      }
      const table = url.pathname.split('/rest/v1/')[1]
      if (!tables.has(table)) throw Error('Unknown fixture table ' + table)
      const values = [],
        where = []
      for (const [column, expression] of url.searchParams) {
        if (!columns.has(column)) continue
        const dot = expression.indexOf('.'),
          op = expression.slice(0, dot),
          value = expression.slice(dot + 1),
          operators = { eq: '=', gte: '>=', lt: '<', is: 'is', neq: '<>' }
        if (!operators[op]) throw Error('Unexpected fixture filter ' + expression)
        if (op === 'is' && value === 'null') {
          where.push('"' + column + '" is null')
          continue
        }
        values.push(value)
        where.push(
          (column === 'updated_at' && op === 'eq'
            ? `date_trunc('milliseconds',"${column}")`
            : '"' + column + '"') +
            operators[op] +
            '$' +
            values.length,
        )
      }
      const clause = where.length ? ' where ' + where.join(' and ') : ''
      if (req.method !== 'GET') {
        if (table.startsWith('garden_') || table === 'notification_preferences') {
          // The real database must reject direct client writes regardless of UI controls.
          return await query(role, id, async (tx) => {
            const result = await tx.query(
              'update public.' +
                table +
                ' set ' +
                (table === 'garden_trees' ? 'score=99' : 'updated_at=now()') +
                clause,
              values,
            )
            return json(result.rows)
          })
        }
        return await query(role, id, async (tx) => {
          const input = req.method === 'DELETE' ? {} : await req.json(),
            names = Object.keys(input)
          if (names.some((name) => !/^[a-z_]+$/.test(name))) throw Error('Invalid fixture field')
          let sql, args
          if (req.method === 'POST') {
            sql = `insert into public.${table}(${names.map((name) => '"' + name + '"').join(',')}) values(${names.map((_, i) => '$' + (i + 1)).join(',')}) returning *`
            args = names.map((name) => input[name])
          } else if (req.method === 'PATCH') {
            args = [...values, ...names.map((name) => input[name])]
            sql =
              'update public.' +
              table +
              ' set ' +
              names.map((name, i) => '"' + name + '"=$' + (values.length + i + 1)).join(',') +
              clause +
              ' returning *'
          } else if (req.method === 'DELETE') {
            sql = 'delete from public.' + table + clause + ' returning id'
            args = values
          } else throw Error('Unexpected mutation method')
          const result = await tx.query(sql, args),
            single = req.headers.get('accept')?.includes('vnd.pgrst.object')
          if (req.method === 'POST' && stats.dropRecordResponse) {
            stats.dropRecordResponse = false
            return json({ error: 'Simulated lost record reply' }, 503)
          }
          return json(single ? result.rows[0] : result.rows)
        })
      }
      const select = url.searchParams.get('select') || '*'
      if (select !== '*' && !/^[a-z_,]+$/.test(select)) throw Error('Invalid fixture projection')
      const order = (url.searchParams.get('order') || '')
        .split(',')
        .filter(Boolean)
        .map((item) => {
          const [name, direction] = item.split('.')
          if (!columns.has(name) || !['asc', 'desc'].includes(direction))
            throw Error('Bad fixture ordering')
          return '"' + name + '" ' + direction
        })
        .join(',')
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0)),
        limit = Math.min(1000, Number(url.searchParams.get('limit') || 1000))
      return await query(role, id, async (tx) => {
        const total = (
          await tx.query('select count(*)::int as n from public.' + table + clause, values)
        ).rows[0].n
        const result = await tx.query(
          'select ' +
            select +
            ' from public.' +
            table +
            clause +
            (order ? ' order by ' + order : '') +
            ' limit ' +
            limit +
            ' offset ' +
            offset,
          values,
        )
        const single = req.headers.get('accept')?.includes('vnd.pgrst.object')
        return json(single ? result.rows[0] || null : result.rows, 200, {
          'content-range': result.rows.length
            ? `${offset}-${offset + result.rows.length - 1}/${total}`
            : `*/${total}`,
        })
      })
    } catch (error) {
      if (!error.code) stats.errors.push(error.message)
      return json(
        { code: error.code || 'fixture', message: error.message },
        error.code === '42501' ? 403 : 400,
      )
    }
  }
  const fetcher = (input, init) => api(new Request(String(input), init))
  handler = makeGardenHandler(
    (name) =>
      name === 'PUSHPLUS_TOKENS'
        ? stats.tokens
          ? JSON.stringify({
              [alice]: 'synthetic_alice_token_00000',
              [bob]: 'synthetic_bob_token_0000000',
            })
          : undefined
        : env[name],
    fetcher,
    (task) => {
      background.add(task)
      task.finally(() => background.delete(task))
    },
  )
  async function preset(score) {
    await query('authenticated', alice, (tx) => tx.query('select garden_initialize()'))
    await db.exec(
      'truncate garden_notifications,garden_requests,garden_events,garden_rate_limits,garden_push_budgets;update notification_preferences set enabled=false,heart_enabled=true,mood_enabled=true,quiet_hours_start=null,quiet_hours_end=null',
    )
    await db.query('update garden_trees set score=$1,updated_at=clock_timestamp()', [score])
    stats.failMutation = false
    stats.dropMutationResponse = false
    stats.tokens = false
  }
  await preset(35)
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, base)
      if (url.pathname === '/__fixture/session.js') {
        res.writeHead(200, {
          'content-type': 'application/javascript',
          'cache-control': 'no-store',
        })
        res.end(
          `if(!localStorage.getItem(${JSON.stringify(storageKey)}))localStorage.setItem(${JSON.stringify(storageKey)},${JSON.stringify(JSON.stringify(sessions[0]))});document.addEventListener('DOMContentLoaded',()=>{const p=document.createElement('p');p.textContent='本地功能预览 · 使用模拟账号及数据';p.style.cssText='margin:0;padding:7px 18px;text-align:center;background:#e7eee4;color:#52684b;font-size:14px';document.body.prepend(p)});`,
        )
        return
      }
      if (url.pathname === '/__fixture/preset') {
        await preset(Number(url.searchParams.get('score') || 0))
        if (url.searchParams.has('varied'))
          await db.query(
            "update garden_trees set score=case when from_user_id=$1 then case when tree_type='heart' then 55 else 35 end else case when tree_type='heart' then 75 else 18 end end",
            [alice],
          )
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{}')
        return
      }
      if (url.pathname === '/__fixture/flags') {
        for (const key of [
          'tokens',
          'failMutation',
          'dropMutationResponse',
          'dropRecordResponse',
          'failProvider',
        ])
          if (url.searchParams.has(key)) stats[key] = url.searchParams.get(key) === 'true'
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{}')
        return
      }
      if (url.pathname === '/__fixture/sessions') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(sessions))
        return
      }
      if (url.pathname === '/__fixture/state') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            events: (await db.query('select * from notification_events order by created_at')).rows,
            queue: (await db.query('select * from garden_notifications order by created_at')).rows,
            photos: (await db.query('select * from photos')).rows,
            stats,
          }),
        )
        return
      }
      if (
        url.pathname.startsWith('/rest/') ||
        url.pathname.startsWith('/auth/') ||
        url.pathname.startsWith('/functions/')
      ) {
        const chunks = []
        for await (const part of req) chunks.push(part)
        const headers = Object.fromEntries(
          Object.entries(req.headers)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]),
        )
        const response = await api(
          new Request(url.href, {
            method: req.method,
            headers,
            ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
          }),
        )
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(Buffer.from(await response.arrayBuffer()))
        return
      }
      let pathname = decodeURIComponent(url.pathname)
      if (pathname === '/' || pathname === '/OurLove-Web') pathname = '/OurLove-Web/'
      if (!pathname.startsWith('/OurLove-Web/')) {
        res.writeHead(404)
        res.end()
        return
      }
      const dist = resolve(project, 'dist'),
        target = resolve(dist, pathname.slice('/OurLove-Web/'.length) || 'index.html')
      if (target !== dist && !target.startsWith(dist + sep)) throw Error('Invalid path')
      let content = await readFile(target)
      const type =
        {
          '.html': 'text/html',
          '.js': 'application/javascript',
          '.css': 'text/css',
          '.json': 'application/json',
          '.png': 'image/png',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
          '.ico': 'image/x-icon',
          '.webmanifest': 'application/manifest+json',
        }[extname(target)] || 'application/octet-stream'
      if (extname(target) === '.html')
        content = Buffer.from(
          content
            .toString()
            .replace('</head>', '<script src="/__fixture/session.js"></script></head>'),
        )
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
      res.end(content)
    } catch (error) {
      stats.errors.push(error.message)
      res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('Local fixture error')
    }
  })
  await new Promise((resolve) => server.listen(5184, 'localhost', resolve))
  return {
    server,
    db,
    stats,
    preset,
    api,
    sessions,
    async close() {
      await Promise.allSettled(background)
      await new Promise((resolve) => server.close(resolve))
      await db.close()
    },
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixture = await startFixture()
  console.log('Local: http://localhost:5184/OurLove-Web/#/garden (synthetic data only)')
  process.on('SIGINT', async () => {
    await fixture.close()
    process.exit(0)
  })
}
