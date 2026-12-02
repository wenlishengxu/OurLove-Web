type Env = (key: string) => string | undefined
type Background = (task: Promise<unknown>) => void
type Claim = {
  id: string
  lease_token: string
  recipient_user_id: string
  kind: 'event' | 'test'
  tree_type: 'heart' | 'mood'
  action: string
  score_before: number
  score_after: number
  event_time: string
  retry_count: number
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const site = 'https://wenlishengxu.github.io/OurLove-Web/#/garden'
class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
function key(env: Env, modern: string, legacy: string) {
  try {
    const value = JSON.parse(env(modern) || '{}').default
    if (typeof value === 'string' && value) return value
  } catch {
    /* legacy project */
  }
  const value = env(legacy)
  if (!value) throw new Problem(503, '花园服务尚未配置。')
  return value
}
async function body(req: Request) {
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
    throw new Problem(415, '请发送 JSON 请求。')
  const reader = req.body?.getReader()
  if (!reader) throw new Problem(400, '请求内容为空。')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 8192) throw new Problem(413, '请求内容过长。')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error()
    return value as Record<string, unknown>
  } catch {
    throw new Problem(400, '请求内容无效。')
  }
}
function fields(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some((k) => !allowed.includes(k)))
    throw new Problem(400, '请求包含无效字段。')
}
async function signature(secret: string, id: string) {
  const signing = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const value = new Uint8Array(
    await crypto.subtle.sign('HMAC', signing, new TextEncoder().encode('garden-delivery-v1:' + id)),
  )
  return Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('')
}
function equal(a: string, b: string) {
  if (a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return mismatch === 0
}
function recipientToken(env: Env, id: string) {
  try {
    const map = JSON.parse(env('PUSHPLUS_TOKENS') || '{}') as Record<string, unknown>
    if (!map || Array.isArray(map) || Object.keys(map).some((k) => !uuid.test(k))) return ''
    const values = Object.values(map)
    if (
      values.some((v) => typeof v !== 'string' || !/^[a-zA-Z0-9_-]{16,200}$/.test(v)) ||
      new Set(values).size !== values.length
    )
      return ''
    return typeof map[id] === 'string' ? (map[id] as string) : ''
  } catch {
    return ''
  }
}
export function pushContent(job: Claim) {
  if (job.kind === 'test')
    return {
      title: '心意花园 · 微信通知测试',
      content: '这是一条由你主动请求的测试通知。若能看到它，说明推送通道可以使用。\n' + site,
    }
  const messages: Record<string, [string, string]> = {
    water: ['你的心动树又长大了一点', '对方给你的心动树浇了一次水，心动值 +1。'],
    leaf: ['心动树落下了一片叶子', '对方的心意发生了一点变化，心动值 -1。'],
    rain: ['小情绪树下起了雨', '对方有一份小情绪想让你知道，情绪值 +1。'],
    sun: ['小情绪树放晴啦', '对方的小情绪减少了一点，情绪值 -1。'],
  }
  const message = messages[job.action]
  if (!message) throw Error('Invalid stored action')
  const when = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    dateStyle: 'short',
    timeStyle: 'medium',
    hour12: false,
  }).format(new Date(job.event_time))
  return {
    title: message[0],
    content:
      message[1] +
      '\n数值：' +
      job.score_before +
      ' → ' +
      job.score_after +
      ' / 100\n时间：' +
      when +
      '（北京时间）\n快来心意花园看看吧。\n' +
      site,
  }
}

export function makeGardenHandler(env: Env, run: typeof fetch = fetch, background?: Background) {
  return async (req: Request) => {
    const origin = req.headers.get('origin')
    const origins = env('ALLOWED_ORIGINS')
      ?.split(',')
      .map((v) => v.trim())
    const originOK =
      !origin ||
      (origins
        ? origins.includes(origin)
        : origin === 'https://wenlishengxu.github.io' ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin))
    const headers: Record<string, string> = {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Origin',
    }
    if (origin && originOK) headers['Access-Control-Allow-Origin'] = origin
    const json = (value: object, status = 200) => Response.json(value, { status, headers })
    try {
      const isCallback = new URL(req.url).searchParams.get('operation') === 'callback'
      if (!originOK && !isCallback) throw new Problem(403, '来源不在允许列表中。')
      if (req.method === 'OPTIONS')
        return new Response(null, {
          status: 204,
          headers: {
            ...headers,
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
            'Access-Control-Max-Age': '600',
          },
        })
      if (req.method !== 'POST') throw new Problem(405, '请求方法无效。')
      const base = env('SUPABASE_URL')?.replace(/\/$/, '')
      if (!base) throw new Problem(503, '花园服务尚未配置。')
      const secret = key(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
      const publicKey = key(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
      const adminHeaders: Record<string, string> = {
        apikey: secret,
        'Content-Type': 'application/json',
      }
      if (!secret.startsWith('sb_secret_')) adminHeaders.Authorization = 'Bearer ' + secret
      async function rpc(name: string, args: object, authorization?: string) {
        const response = await run(base + '/rest/v1/rpc/' + name, {
          method: 'POST',
          headers: authorization
            ? {
                apikey: publicKey,
                Authorization: authorization,
                'Content-Type': 'application/json',
              }
            : adminHeaders,
          body: JSON.stringify(args),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        })
        if (!response.ok) {
          const error = await response.json().catch(() => ({}))
          if (error.code === '42501')
            throw new Problem(403, '没有操作权限，请重新登录或核对成员白名单。')
          if (error.code === '22023')
            throw new Problem(400, '操作无效。花园需要两位成员，请检查操作内容和白名单。')
          if (error.code === 'P0001') throw new Problem(429, '操作较频繁，请稍后重试。')
          if (['42883', 'PGRST202'].includes(error.code))
            throw new Problem(503, '请先执行 007 心意花园迁移。')
          throw new Problem(503, '花园服务暂不可用，请稍后重试。')
        }
        return response.json()
      }
      const input = await body(req)
      const requestURL = new URL(req.url)
      if (requestURL.searchParams.get('operation') === 'callback') {
        const id = requestURL.searchParams.get('id') || '',
          proof = requestURL.searchParams.get('signature') || '',
          callbackSecret = env('GARDEN_CALLBACK_SECRET') || ''
        if (
          !uuid.test(id) ||
          callbackSecret.length < 32 ||
          !equal(proof, await signature(callbackSecret, id))
        )
          throw new Problem(403, '回执验证失败。')
        const info = input.messageInfo as Record<string, unknown> | undefined
        if (
          input.event !== 'message_complate' ||
          !info ||
          typeof info.shortCode !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,200}$/.test(info.shortCode) ||
          ![2, 3].includes(Number(info.sendStatus))
        )
          throw new Problem(400, '回执内容无效。')
        await rpc('garden_record_delivery', {
          p_id: id,
          p_message_id: info.shortCode,
          p_status: Number(info.sendStatus) === 2 ? 'delivered' : 'failed',
        })
        return json({ code: 200, msg: 'success' })
      }
      async function dispatch(actor: string | null) {
        let jobs: Claim[]
        try {
          jobs = await rpc('garden_claim_notifications', { p_actor: actor, p_limit: 4 })
        } catch {
          return
        }
        const paused = new Set<string>()
        const sendJob = async (job: Claim) => {
          const finish = (
            status: string,
            message: string | null = null,
            error: string | null = null,
            retry = false,
          ) =>
            rpc('garden_finish_notification', {
              p_id: job.id,
              p_lease: job.lease_token,
              p_status: status,
              p_message_id: message,
              p_error: error,
              p_retry: retry,
            })
          if (paused.has(job.recipient_user_id)) {
            await finish('deferred', null, '推送账号受限，已暂停请求，24 小时后再尝试。')
            return
          }
          const token = recipientToken(env, job.recipient_user_id)
          if (!token) {
            await finish('unconfigured', null, '接收方尚未配置有效的 PushPlus Token。')
            return
          }
          let value: Record<string, unknown>
          try {
            const content = pushContent(job)
            const callbackSecret = env('GARDEN_CALLBACK_SECRET') || ''
            let callbackUrl: string | undefined
            if (callbackSecret.length >= 32) {
              const url = new URL(base + '/functions/v1/garden')
              url.searchParams.set('operation', 'callback')
              url.searchParams.set('id', job.id)
              url.searchParams.set('signature', await signature(callbackSecret, job.id))
              callbackUrl = url.href
            }
            const response = await run('https://www.pushplus.plus/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                token,
                ...content,
                template: 'txt',
                channel: 'wechat',
                ...(callbackUrl ? { callbackUrl } : {}),
              }),
              redirect: 'error',
              signal: AbortSignal.timeout(10000),
            })
            if (!response.ok) throw Error('Unconfirmed HTTP response')
            value = await response.json()
            if (!value || typeof value !== 'object') throw Error('Unconfirmed provider response')
          } catch {
            await finish('unknown', null, '发送结果未确认；为避免重复微信通知，未自动重发。')
            return
          }
          if (value.code === 200) {
            const message =
              typeof value.data === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value.data)
                ? value.data
                : null
            await finish(
              'accepted',
              message,
              message ? null : '服务已受理，但未返回可核对的流水号。',
            )
          } else if (typeof value.code === 'number') {
            if (value.code === 900) {
              paused.add(job.recipient_user_id)
              await rpc('garden_pause_push', { p_user: job.recipient_user_id })
            }
            const messages: Record<number, string> = {
              900: 'PushPlus 账号额度已达到上限。',
              903: 'PushPlus Token 或账号设置无效。',
              905: 'PushPlus 账号需要完成实名认证。',
            }
            await finish(
              'failed',
              null,
              messages[value.code] || 'PushPlus 未受理此次通知。',
              value.code === 500,
            )
          } else await finish('unknown', null, '推送服务返回了无法确认的结果；未自动重发。')
        }
        // Respect an account-level stop response before processing its next message.
        for (const job of jobs) {
          try {
            await sendJob(job)
          } catch {
            /* Durable sending leases become unknown, never duplicate sends. */
          }
        }
      }
      const defer = async (actor: string | null) => {
        const task = dispatch(actor).catch(() => undefined)
        if (background) background(task)
        else await task
      }
      if (input.operation === 'drain') {
        fields(input, ['operation'])
        const workerSecret = env('GARDEN_WORKER_SECRET') || '',
          provided = req.headers.get('x-garden-worker-secret') || ''
        if (workerSecret.length < 32 || !equal(workerSecret, provided))
          throw new Problem(403, '工作队列验证失败。')
        await defer(null)
        return json({ queued: true })
      }
      const authorization = req.headers.get('authorization') || ''
      if (!/^Bearer [^\s]+$/i.test(authorization)) throw new Problem(401, '请先登录。')
      const response = await run(base + '/auth/v1/user', {
        headers: { apikey: publicKey, Authorization: authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) throw new Problem(401, '登录已过期，请重新登录。')
      const account = await response.json()
      if (!uuid.test(account.id || '') || account.is_anonymous)
        throw new Problem(403, '该账号没有访问权限。')
      const member = await run(
        base +
          '/rest/v1/allowed_users?' +
          new URLSearchParams({ user_id: 'eq.' + account.id, select: 'user_id', limit: '1' }),
        {
          headers: { apikey: publicKey, Authorization: authorization },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        },
      )
      if (!member.ok || (await member.json())?.[0]?.user_id !== account.id)
        throw new Problem(403, '该账号没有访问权限。')
      if (input.operation === 'config') {
        fields(input, ['operation'])
        return json({
          configured: !!recipientToken(env, account.id),
          callbacks: (env('GARDEN_CALLBACK_SECRET') || '').length >= 32,
        })
      }
      if (input.operation === 'act') {
        fields(input, ['operation', 'request_id', 'tree_type', 'action', 'reason'])
        if (
          typeof input.request_id !== 'string' ||
          !uuid.test(input.request_id) ||
          !['heart', 'mood'].includes(String(input.tree_type)) ||
          !['water', 'leaf', 'rain', 'sun'].includes(String(input.action)) ||
          (input.reason !== undefined &&
            (typeof input.reason !== 'string' || input.reason.length > 500))
        )
          throw new Problem(400, '花园操作无效。')
        const result = await rpc(
          'garden_act',
          {
            p_request_id: input.request_id,
            p_tree_type: input.tree_type,
            p_action: input.action,
            p_reason: input.reason || '',
          },
          authorization,
        )
        await defer(account.id)
        return json(result)
      }
      if (input.operation === 'test') {
        fields(input, ['operation', 'request_id'])
        if (typeof input.request_id !== 'string' || !uuid.test(input.request_id))
          throw new Problem(400, '测试请求无效。')
        const id = await rpc(
          'garden_test_notification',
          { p_request_id: input.request_id },
          authorization,
        )
        await defer(account.id)
        return json({ notification_id: id })
      }
      if (input.operation === 'flush') {
        fields(input, ['operation'])
        await defer(account.id)
        return json({ queued: true })
      }
      throw new Problem(400, '不支持的花园操作。')
    } catch (error) {
      const problem =
        error instanceof Problem
          ? error
          : new Problem(503, '花园服务暂不可用，请用同一个请求重试确认结果。')
      return json({ error: problem.message }, problem.status)
    }
  }
}
