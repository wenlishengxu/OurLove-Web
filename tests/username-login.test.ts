import { makeLoginHandler } from '../supabase/functions/username-login/handler.ts'

const userId = '00000000-0000-4000-a000-000000000001'
function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw new Error(message)
}

function fixture(modern = false) {
  const config: Record<string, string> = {
    SUPABASE_URL: 'https://auth-fixture.invalid',
    SUPABASE_ANON_KEY: 'public-credential',
    SUPABASE_SERVICE_ROLE_KEY: 'server-credential',
  }
  if (modern) {
    delete config.SUPABASE_ANON_KEY
    delete config.SUPABASE_SERVICE_ROLE_KEY
    config.SUPABASE_PUBLISHABLE_KEYS = JSON.stringify({ default: 'sb_publishable_fixture' })
    config.SUPABASE_SECRET_KEYS = JSON.stringify({ default: 'sb_secret_fixture' })
  }
  const flags = { member: true, budget: true, passwordStatus: 200, wrappedUser: false }
  const calls: { url: URL; headers: Headers; body: Record<string, unknown> | null }[] = []
  const fetcher: typeof fetch = (input, init) => {
    const url = new URL(String(input)),
      headers = new Headers(init?.headers)
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, headers, body })
    let value: unknown
    let status = 200
    switch (url.pathname) {
      case '/rest/v1/rpc/claim_username_login_attempt':
        value = flags.budget
        break
      case '/rest/v1/login_usernames':
        value = url.searchParams.get('username') === 'eq.测试甲' ? [{ user_id: userId }] : []
        break
      case '/rest/v1/allowed_users':
        value = flags.member ? [{ user_id: userId }] : []
        break
      case '/auth/v1/admin/users/' + userId:
        value = { id: userId, email: 'private-alias@example.invalid', is_anonymous: false }
        if (flags.wrappedUser) value = { user: value }
        break
      case '/auth/v1/token':
        assert(body?.email === 'private-alias@example.invalid')
        assert(body?.password === 'Synthetic123!')
        status = flags.passwordStatus
        value =
          status === 200
            ? {
                user: { id: userId, email: 'private-alias@example.invalid' },
                access_token: 'test-access-session',
                refresh_token: 'test-refresh-session',
              }
            : { error: 'upstream error containing private-alias@example.invalid' }
        break
      default:
        throw new Error('Unexpected upstream call')
    }
    return Promise.resolve(Response.json(value, { status }))
  }
  const handler = makeLoginHandler((key) => config[key], fetcher)
  return {
    calls,
    flags,
    config,
    login(
      username = '测试甲',
      password = 'Synthetic123!',
      origin = 'https://wenlishengxu.github.io',
    ) {
      return handler(
        new Request('https://auth-fixture.invalid/functions/v1/username-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin,
            'x-forwarded-for': '198.51.100.1',
          },
          body: JSON.stringify({ username, password }),
        }),
      )
    },
    handler,
  }
}

Deno.test(
  'username login privately resolves an existing allowed account and returns only its session',
  async () => {
    const ctx = fixture()
    const res = await ctx.login('  测试甲  ')
    assert(res.status === 200)
    const body = await res.json()
    assert(Object.keys(body).sort().join(',') === 'access_token,refresh_token')
    assert(body.access_token === 'test-access-session')
    assert(res.headers.get('cache-control')?.includes('no-store'))
    assert(res.headers.get('access-control-allow-origin') === 'https://wenlishengxu.github.io')
    const budget = ctx.calls[0]!.body!
    assert(/^[0-9a-f]{64}$/.test(String(budget.ip_hash)))
    assert(/^[0-9a-f]{64}$/.test(String(budget.username_hash)))
    assert(ctx.calls[1]!.headers.get('authorization') === 'Bearer server-credential')
  },
)

Deno.test(
  'unknown usernames, rejected passwords, and removed members have the same public failure',
  async () => {
    const unknown = fixture()
    const missing = await unknown.login('不存在')
    const expected = await missing.text()
    assert(missing.status === 401)
    assert(unknown.calls.length === 2)
    const denied = fixture()
    denied.flags.member = false
    const removed = await denied.login()
    assert(removed.status === 401 && (await removed.text()) === expected)
    assert(!denied.calls.some((call) => call.url.pathname.startsWith('/auth/')))
    const wrong = fixture()
    wrong.flags.passwordStatus = 400
    const rejected = await wrong.login()
    assert(rejected.status === 401 && (await rejected.text()) === expected)
    assert(!expected.includes('example.invalid'))
  },
)

Deno.test(
  'a denied attempt budget stops account resolution and public origins are restricted',
  async () => {
    const ctx = fixture()
    ctx.flags.budget = false
    assert((await ctx.login()).status === 429)
    assert(ctx.calls.length === 1)
    assert((await ctx.login('测试甲', 'Synthetic123!', 'https://untrusted.invalid')).status === 403)
    assert(ctx.calls.length === 1)
  },
)

Deno.test('modern project keys work without treating a secret key as a user JWT', async () => {
  const ctx = fixture(true)
  ctx.flags.wrappedUser = true
  assert((await ctx.login()).status === 200)
  assert(ctx.calls[0]!.headers.get('apikey') === 'sb_secret_fixture')
  assert(!ctx.calls[0]!.headers.has('authorization'))
  assert(ctx.calls.at(-1)!.headers.get('apikey') === 'sb_publishable_fixture')
})

Deno.test(
  'request shape, body bounds, preflight and backend failure never leak credentials',
  async () => {
    const ctx = fixture()
    const endpoint = 'https://auth-fixture.invalid/functions/v1/username-login'
    const preflight = await ctx.handler(
      new Request(endpoint, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } }),
    )
    assert(preflight.status === 204 && ctx.calls.length === 0)
    assert((await ctx.handler(new Request(endpoint))).status === 405)
    const oversized = await ctx.handler(
      new Request(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'x'.repeat(4097),
      }),
    )
    assert(oversized.status === 413)
    delete ctx.config.SUPABASE_SERVICE_ROLE_KEY
    const response = await ctx.login()
    assert(response.status === 503)
    assert(!String(await response.text()).includes('server-credential'))
  },
)
