type Env = (key: string) => string | undefined
const invalidCredentials = '用户名或密码不正确，或账号没有访问权限。'
const unavailable = '登录服务暂不可用，请检查后台配置后重试。'

class LoginProblem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function projectKey(env: Env, modern: string, legacy: string) {
  const value = env(modern)
  if (value) {
    try {
      const key = JSON.parse(value).default
      if (typeof key === 'string' && key) return key
    } catch {
      /* Older projects expose the legacy environment variables. */
    }
  }
  const key = env(legacy)
  if (!key) throw new LoginProblem(503, unavailable)
  return key
}

async function credentials(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) {
    throw new LoginProblem(415, '请使用用户名和密码登录。')
  }
  const reader = req.body?.getReader()
  if (!reader) throw new LoginProblem(400, '请输入用户名和密码。')
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > 4096) throw new LoginProblem(413, '登录内容过长。')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  let body: { username?: unknown; password?: unknown }
  try {
    body = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new LoginProblem(400, '请输入用户名和密码。')
  }
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') {
    throw new LoginProblem(400, '请输入用户名和密码。')
  }
  const username = body.username.trim().normalize('NFKC').toLowerCase()
  if (
    !/^[a-z0-9_㐀-鿿][a-z0-9_.㐀-鿿-]{0,39}$/.test(username) ||
    !body.password ||
    body.password.length > 1024
  ) {
    throw new LoginProblem(401, invalidCredentials)
  }
  return { username, password: body.password }
}

async function rateKey(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const bytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)),
  )
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function makeLoginHandler(env: Env, run: typeof fetch = fetch) {
  return async (req: Request) => {
    const origin = req.headers.get('origin')
    const allowed = env('ALLOWED_ORIGINS')
      ?.split(',')
      .map((value) => value.trim())
    const originOK =
      !origin ||
      (allowed
        ? allowed.includes(origin)
        : origin === 'https://wenlishengxu.github.io' ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin))
    const headers: Record<string, string> = {
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Origin',
    }
    if (origin && originOK) headers['Access-Control-Allow-Origin'] = origin
    const json = (body: object, status = 200) => Response.json(body, { status, headers })
    try {
      if (!originOK) throw new LoginProblem(403, '来源不在允许列表中。')
      if (req.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            ...headers,
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
            'Access-Control-Max-Age': '600',
          },
        })
      }
      if (req.method !== 'POST') throw new LoginProblem(405, '请求方法无效。')
      const input = await credentials(req)
      const base = env('SUPABASE_URL')?.replace(/\/$/, '')
      if (!base) throw new LoginProblem(503, unavailable)
      const secret = projectKey(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
      const publicKey = projectKey(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
      const adminHeaders: Record<string, string> = {
        apikey: secret,
        'Content-Type': 'application/json',
      }
      if (!secret.startsWith('sb_secret_')) adminHeaders.Authorization = 'Bearer ' + secret
      async function admin(path: string, init: RequestInit = {}) {
        const res = await run(base + path, {
          ...init,
          headers: adminHeaders,
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        })
        if (!res.ok) throw new LoginProblem(503, unavailable)
        return res.json()
      }
      const ip =
        req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ||
        req.headers.get('x-real-ip') ||
        'unknown'
      const budget = await admin('/rest/v1/rpc/claim_username_login_attempt', {
        method: 'POST',
        body: JSON.stringify({
          ip_hash: await rateKey(secret, 'ip:' + ip),
          username_hash: await rateKey(secret, 'username:' + input.username),
        }),
      })
      if (budget !== true) throw new LoginProblem(429, '登录尝试较多，请稍后再试。')

      const query = new URLSearchParams({
        username: 'eq.' + input.username,
        select: 'user_id',
        limit: '1',
      })
      const aliases = await admin('/rest/v1/login_usernames?' + query)
      const id = aliases?.[0]?.user_id
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))
        throw new LoginProblem(401, invalidCredentials)
      const members = await admin(
        '/rest/v1/allowed_users?' +
          new URLSearchParams({ user_id: 'eq.' + id, select: 'user_id', limit: '1' }),
      )
      if (members?.[0]?.user_id !== id) throw new LoginProblem(401, invalidCredentials)
      const accountResponse = await admin('/auth/v1/admin/users/' + id)
      const account = accountResponse.user ?? accountResponse
      if (account.id !== id || typeof account.email !== 'string' || account.is_anonymous)
        throw new LoginProblem(401, invalidCredentials)
      const result = await run(base + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: publicKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: account.email, password: input.password }),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      })
      if (result.status === 429) throw new LoginProblem(429, '登录尝试较多，请稍后再试。')
      if (result.status >= 500) throw new LoginProblem(503, '无法连接登录服务，请稍后重试。')
      if (!result.ok) throw new LoginProblem(401, invalidCredentials)
      const session = await result.json()
      if (
        session.user?.id !== id ||
        session.user?.is_anonymous ||
        typeof session.access_token !== 'string' ||
        typeof session.refresh_token !== 'string'
      ) {
        throw new LoginProblem(401, invalidCredentials)
      }
      return json({ access_token: session.access_token, refresh_token: session.refresh_token })
    } catch (error) {
      const problem = error instanceof LoginProblem ? error : new LoginProblem(503, unavailable)
      return json({ error: problem.message }, problem.status)
    }
  }
}
