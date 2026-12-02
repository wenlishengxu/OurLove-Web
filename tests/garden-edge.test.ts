import { makeGardenHandler } from '../supabase/functions/garden/handler.ts'
const a = '00000000-0000-4000-a000-000000000001',
  b = '00000000-0000-4000-a000-000000000002'
function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw Error(message)
}
function eq(actual: unknown, expected: unknown) {
  if (actual !== expected)
    throw Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`)
}
const response = (body: unknown, status = 200) => Response.json(body, { status })
function fixture(modern = false) {
  const config: Record<string, string> = {
    SUPABASE_URL: 'https://garden-fixture.invalid',
    SUPABASE_ANON_KEY: 'fixture-public',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-private',
    PUSHPLUS_TOKENS: JSON.stringify({
      [a]: 'synthetic_token_alice_000',
      [b]: 'synthetic_token_bob_00000',
    }),
    GARDEN_CALLBACK_SECRET: 'callback-fixture-secret-000000000000000000',
    GARDEN_WORKER_SECRET: 'worker-fixture-secret-00000000000000000000',
  }
  if (modern) {
    config.SUPABASE_PUBLISHABLE_KEYS = JSON.stringify({ default: 'sb_publishable_fixture' })
    config.SUPABASE_SECRET_KEYS = JSON.stringify({ default: 'sb_secret_fixture' })
    delete config.SUPABASE_ANON_KEY
    delete config.SUPABASE_SERVICE_ROLE_KEY
  }
  const flags = {
    member: true,
    anonymous: false,
    authStatus: 200,
    rpcFailure: false,
    providerCode: 200,
    networkFailure: false,
    unknownResponse: false,
    earlyCallback: false,
  }
  const jobs: Record<string, unknown>[] = [],
    events: Record<string, unknown>[] = [],
    calls: { url: URL; headers: Headers; body: Record<string, unknown> | null }[] = [],
    pushes: Record<string, unknown>[] = []
  const saved = new Map<string, Record<string, unknown>>(),
    scores = new Map<string, number>()
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input)),
      headers = new Headers(init?.headers),
      body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, headers, body })
    const actor = headers.get('authorization') === 'Bearer actor-b' ? b : a
    if (url.hostname === 'www.pushplus.plus') {
      assert(url.href === 'https://www.pushplus.plus/send')
      pushes.push(body)
      if (flags.networkFailure) throw Error('synthetic network failure ' + config.PUSHPLUS_TOKENS)
      if (flags.unknownResponse) return response({ unexpected: 'provider-private-detail' })
      if (flags.earlyCallback && body.callbackUrl) {
        const callback = await handler(
          new Request(String(body.callbackUrl), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              event: 'message_complate',
              messageInfo: { shortCode: 'provider-code', sendStatus: 2 },
            }),
          }),
        )
        assert(callback.status === 200)
      }
      return response({
        code: flags.providerCode,
        data: 'provider-code',
        msg: 'do not expose upstream details or tokens',
      })
    }
    assert(url.hostname === 'garden-fixture.invalid', 'Unexpected real network destination')
    if (url.pathname === '/auth/v1/user')
      return response({ id: actor, is_anonymous: flags.anonymous }, flags.authStatus)
    if (url.pathname === '/rest/v1/allowed_users')
      return response(flags.member ? [{ user_id: actor }] : [])
    const rpc = url.pathname.split('/').pop()
    if (rpc === 'garden_act') {
      assert(
        headers.get('authorization') === 'Bearer actor-a' ||
          headers.get('authorization') === 'Bearer actor-b',
        'Mutation must use the caller JWT',
      )
      assert(!('p_from_user_id' in body) && !('p_to_user_id' in body) && !('score' in body))
      if (flags.rpcFailure)
        return response({ code: '42501', message: 'private database detail' }, 403)
      const key = actor + body.p_request_id,
        prior = saved.get(key)
      if (prior) return response({ ...prior, replayed: true })
      const scoreKey = actor + body.p_tree_type,
        before = scores.get(scoreKey) || 0,
        delta = ['water', 'rain'].includes(body.p_action) ? 1 : -1
      if (before + delta < 0 || before + delta > 100) {
        const result = { changed: false, tree: { score: before }, replayed: false }
        saved.set(key, result)
        return response(result)
      }
      scores.set(scoreKey, before + delta)
      const event = {
        id: crypto.randomUUID(),
        from_user_id: actor,
        to_user_id: actor === a ? b : a,
        tree_type: body.p_tree_type,
        action: body.p_action,
        score_before: before,
        score_after: before + delta,
        reason: body.p_reason,
        created_at: '2026-12-02T12:30:00Z',
      }
      events.push(event)
      jobs.push({
        id: crypto.randomUUID(),
        lease_token: crypto.randomUUID(),
        recipient_user_id: event.to_user_id,
        kind: 'event',
        tree_type: event.tree_type,
        action: event.action,
        score_before: before,
        score_after: before + delta,
        event_time: event.created_at,
        retry_count: 1,
        status: 'pending',
        from_user_id: actor,
      })
      const result = {
        changed: true,
        tree: { score: before + delta, from_user_id: actor, to_user_id: event.to_user_id },
        event,
        replayed: false,
      }
      saved.set(key, result)
      return response(result)
    }
    if (rpc === 'garden_test_notification') {
      let job = jobs.find(
        (j) => j.test_request_id === body.p_request_id && j.recipient_user_id === actor,
      )
      if (!job) {
        job = {
          id: crypto.randomUUID(),
          lease_token: crypto.randomUUID(),
          recipient_user_id: actor,
          kind: 'test',
          status: 'pending',
          test_request_id: body.p_request_id,
        }
        jobs.push(job)
      }
      return response(job.id)
    }
    assert(
      headers.get('apikey') === (modern ? 'sb_secret_fixture' : 'fixture-private'),
      'Only the backend may manage the outbox',
    )
    if (rpc === 'garden_claim_notifications') {
      const pending = jobs.filter(
        (j) =>
          j.status === 'pending' &&
          (!body.p_actor ||
            j.from_user_id === body.p_actor ||
            (j.kind === 'test' && j.recipient_user_id === body.p_actor)),
      )
      for (const job of pending) job.status = 'sending'
      return response(pending)
    }
    if (rpc === 'garden_finish_notification') {
      const job = jobs.find((j) => j.id === body.p_id && j.lease_token === body.p_lease)
      assert(job)
      job.status =
        body.p_status === 'accepted' && job.callback_message_id === body.p_message_id
          ? job.callback_status
          : body.p_status
      job.provider_message_id = body.p_message_id
      job.error_message = body.p_error
      return response(true)
    }
    if (rpc === 'garden_record_delivery') {
      const job = jobs.find((j) => j.id === body.p_id)
      if (!job) return response(false)
      if (job.status === 'accepted' && job.provider_message_id === body.p_message_id)
        job.status = body.p_status
      else if (job.status === 'sending') {
        job.callback_message_id = body.p_message_id
        job.callback_status = body.p_status
      }
      return response(true)
    }
    if (rpc === 'garden_pause_push') return response(null)
    throw Error('Unexpected RPC ' + rpc)
  }
  const handler = makeGardenHandler((key) => config[key], fetcher)
  const request = (input: object, actor = 'a', extra: Record<string, string> = {}) =>
    handler(
      new Request('https://garden-fixture.invalid/functions/v1/garden', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer actor-' + actor,
          origin: 'https://wenlishengxu.github.io',
          ...extra,
        },
        body: JSON.stringify(input),
      }),
    )
  const act = (action = 'water', id = crypto.randomUUID(), actor = 'a') =>
    request(
      {
        operation: 'act',
        request_id: id,
        tree_type: action === 'rain' || action === 'sun' ? 'mood' : 'heart',
        action,
        reason: 'private diary-like reason that must never reach PushPlus',
      },
      actor,
    )
  return { request, act, handler, flags, config, jobs, events, pushes, calls, scores }
}
Deno.test(
  'garden rejects missing JWT, anonymous/nonmember accounts, spoofed direction and multi-step input',
  async () => {
    const f = fixture()
    const input = {
      operation: 'act',
      request_id: crypto.randomUUID(),
      tree_type: 'heart',
      action: 'water',
    }
    assert((await f.request(input, 'a', { authorization: '' })).status === 401)
    f.flags.member = false
    assert((await f.act()).status === 403)
    f.flags.member = true
    f.flags.anonymous = true
    assert((await f.act()).status === 403)
    f.flags.anonymous = false
    for (const extra of [{ from_user_id: b }, { to_user_id: a }, { delta: 10 }, { score: 70 }])
      assert((await f.request({ ...input, ...extra })).status === 400)
    assert(f.pushes.length === 0 && f.events.length === 0)
  },
)
Deno.test(
  'four valid operations use the caller JWT and notify only the evaluated partner, without a private reason',
  async () => {
    const f = fixture()
    for (const action of ['water', 'leaf', 'rain', 'sun'])
      assert((await f.act(action)).status === 200)
    assert(f.pushes.length === 4)
    assert(
      f.pushes.every(
        (p) =>
          p.token === 'synthetic_token_bob_00000' && p.channel === 'wechat' && p.template === 'txt',
      ),
    )
    assert(f.pushes.every((p) => !JSON.stringify(p).includes('private diary-like')))
    assert(f.jobs.every((j) => j.status === 'accepted'))
    assert((await f.act('water', crypto.randomUUID(), 'b')).status === 200)
    assert(f.pushes.at(-1)?.token === 'synthetic_token_alice_000')
  },
)
Deno.test(
  'boundaries, failed database writes and duplicate or concurrent request IDs never send extra notifications',
  async () => {
    const f = fixture()
    await f.act('leaf')
    assert(f.pushes.length === 0)
    f.flags.rpcFailure = true
    assert((await f.act()).status === 403)
    assert(f.pushes.length === 0)
    f.flags.rpcFailure = false
    const id = crypto.randomUUID()
    const result = await Promise.all([f.act('water', id), f.act('water', id)])
    assert(result.every((r) => r.status === 200))
    eq(f.events.length, 1)
    eq(f.pushes.length, 1)
  },
)
Deno.test(
  'missing tokens or a provider failure never reverse successful scores and never leak secret details',
  async () => {
    const f = fixture()
    delete f.config.PUSHPLUS_TOKENS
    assert((await f.act()).status === 200)
    assert(f.jobs[0].status === 'unconfigured')
    assert(f.pushes.length === 0)
    f.config.PUSHPLUS_TOKENS = JSON.stringify({ [b]: 'synthetic_token_bob_00000' })
    f.flags.networkFailure = true
    const res = await f.act()
    assert(res.status === 200)
    assert(f.scores.get(a + 'heart') === 2)
    assert(f.jobs[1].status === 'unknown')
    await f.request({ operation: 'flush' })
    eq(f.pushes.length, 1)
    assert(!(await res.text()).includes('synthetic_token'))
  },
)
Deno.test(
  'provider rejections, accepted responses and signed callback results remain distinct',
  async () => {
    const f = fixture(true)
    f.flags.providerCode = 905
    await f.act()
    assert(f.jobs[0].status === 'failed')
    f.flags.providerCode = 200
    await f.act()
    const push = f.pushes.at(-1)!,
      job = f.jobs.at(-1)!
    assert(job.status === 'accepted')
    const callback = String(push.callbackUrl)
    const send = (url: string, code = 'provider-code') =>
      f.handler(
        new Request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            event: 'message_complate',
            messageInfo: { shortCode: code, sendStatus: 2 },
          }),
        }),
      )
    assert((await send(callback.replace(/signature=./, 'signature=x'))).status === 403)
    assert(job.status === 'accepted')
    assert((await send(callback)).status === 200)
    eq(job.status, 'delivered')
    const early = fixture()
    early.flags.earlyCallback = true
    await early.act()
    assert(early.jobs[0].status === 'delivered')
  },
)
Deno.test(
  'tests target only the requester and require explicit calls; worker drain has separate credentials',
  async () => {
    const f = fixture()
    const id = crypto.randomUUID()
    assert((await f.request({ operation: 'test', request_id: id, to_user_id: b })).status === 400)
    await f.request({ operation: 'test', request_id: id })
    await f.request({ operation: 'test', request_id: id })
    assert(f.pushes.length === 1 && f.pushes[0].token === 'synthetic_token_alice_000')
    assert((await f.request({ operation: 'drain' })).status === 403)
    assert(
      (
        await f.request({ operation: 'drain' }, 'a', {
          'x-garden-worker-secret': f.config.GARDEN_WORKER_SECRET,
        })
      ).status === 200,
    )
    const config = await (await f.request({ operation: 'config' })).json()
    assert(
      config.configured === true && config.callbacks === true && Object.keys(config).length === 2,
    )
  },
)
Deno.test('provider account limit stops later messages in the same batch without undoing events',async()=>{
  const f=fixture();f.flags.providerCode=900
  for(let i=0;i<2;i++)f.jobs.push({id:crypto.randomUUID(),lease_token:crypto.randomUUID(),recipient_user_id:b,from_user_id:a,kind:'event',tree_type:'heart',action:'water',score_before:i,score_after:i+1,event_time:'2026-12-02T00:00:00Z',retry_count:1,status:'pending'})
  await f.request({operation:'flush'})
  eq(f.pushes.length,1);eq(f.jobs[0].status,'failed');eq(f.jobs[1].status,'deferred')
  assert(f.calls.some(c=>c.url.pathname.endsWith('/garden_pause_push')))
})
Deno.test('method, origin, body bounds and payload checks fail before reaching a private operation',async()=>{
  const f=fixture()
  const wrongOrigin=await f.request({operation:'config'},'a',{origin:'https://unknown.invalid'})
  eq(wrongOrigin.status,403)
  eq((await f.handler(new Request('https://garden-fixture.invalid/functions/v1/garden'))).status,405)
  eq((await f.request({operation:'act',request_id:crypto.randomUUID(),tree_type:'heart',action:'water',reason:'x'.repeat(9000)})).status,413)
  eq(f.events.length,0);eq(f.pushes.length,0)
})
