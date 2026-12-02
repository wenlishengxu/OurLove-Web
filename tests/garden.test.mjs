import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { gardenDatabase, alice, bob, outsider } from './helpers/garden-db.mjs'
import { growthStage, growthStages, actionAllowed, actionDelta } from '../src/utils/garden.ts'
import { treeDrawing } from '../src/utils/gardenArt.ts'

test('all six stages include their exact boundaries and deterministic trees grow within stages', () => {
  assert.deepEqual(
    [0, 10, 11, 25, 26, 45, 46, 65, 66, 85, 86, 100].map((n) => growthStage(n).name),
    [
      '初生',
      '初生',
      '幼苗',
      '幼苗',
      '小树',
      '小树',
      '成长',
      '成长',
      '茂盛',
      '茂盛',
      '繁盛',
      '繁盛',
    ],
  )
  assert.equal(growthStages.length, 6)
  assert.deepEqual(treeDrawing(35, 'one'), treeDrawing(35, 'one'))
  assert.notDeepEqual(treeDrawing(35, 'one'), treeDrawing(36, 'one'))
  assert(treeDrawing(100, 'one').limbs.length > treeDrawing(18, 'one').limbs.length)
  assert(treeDrawing(100, 'one').leaves.length > 300)
  assert.equal(treeDrawing(0, 'one').limbs.length, 0)
  assert.equal(actionDelta('water'), 1)
  assert.equal(actionDelta('sun'), -1)
  assert(!actionAllowed('heart', 'rain'))
})
test('garden PostgreSQL grants, atomic updates and durable outbox', async (t) => {
  const db = await gardenDatabase()
  t.after(() => db.close())
  async function as(role = 'authenticated', user = alice, anonymous = false) {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: user, is_anonymous: anonymous }),
    ])
    if (role) await db.exec('set role ' + role)
  }
  const rows = async (sql, args) => (await db.query(sql, args)).rows
  const act = async (
    action = 'water',
    id = randomUUID(),
    reason = 'a private reason',
    type = action === 'rain' || action === 'sun' ? 'mood' : 'heart',
  ) =>
    (await rows('select garden_act($1,$2,$3,$4) as result', [id, type, action, reason]))[0].result
  const denied = (promise) => assert.rejects(promise, { code: '42501' })
  async function reset() {
    await as(null)
    await db.exec(
      'truncate garden_requests,garden_notifications,garden_events,garden_rate_limits,garden_push_budgets;update garden_trees set score=0;update notification_preferences set enabled=false,heart_enabled=true,mood_enabled=true,quiet_hours_start=null,quiet_hours_end=null',
    )
    await as()
  }
  await t.test('initializes four zero trees without ever resetting existing values', async () => {
    await as()
    assert.equal((await rows('select garden_initialize() as data'))[0].data.length, 4)
    assert.deepEqual(
      (await rows('select distinct score from garden_trees')).map((r) => r.score),
      [0],
    )
    const result = await act()
    assert.equal(result.tree.from_user_id, alice)
    assert.equal(result.tree.to_user_id, bob)
    assert.equal(result.tree.score, 1)
    await rows('select garden_initialize()')
    assert.equal(
      (await rows('select score from garden_trees where id=$1', [result.tree.id]))[0].score,
      1,
    )
  })
  await t.test(
    'both accounts can only evaluate the partner; raw API writes and worker RPCs are denied',
    async () => {
      await reset()
      const a = await act()
      await as('authenticated', bob)
      const b = await act('rain')
      assert.equal(b.tree.from_user_id, bob)
      assert.equal(b.tree.to_user_id, alice)
      assert.equal((await rows('select count(*)::int as n from garden_trees'))[0].n, 4)
      await denied(rows('update garden_trees set score=90 where id=$1', [a.tree.id]))
      await denied(
        rows(
          'insert into garden_trees(from_user_id,to_user_id,tree_type,score) values($1,$2,$3,60)',
          [alice, bob, 'heart'],
        ),
      )
      await denied(rows('update garden_events set reason=$1', ['forged']))
      await denied(rows('delete from garden_events'))
      await denied(rows('select garden_claim_notifications(null,4)'))
      await denied(rows('select garden_take_budget($1,$2,100,60)', [bob, 'forged']))
      await assert.rejects(rows('select garden_test_notification(null)'), { code: '22023' })
    },
  )
  await t.test(
    'anonymous, nonmember and anonymous-account JWTs cannot read or change private data',
    async () => {
      for (const [role, user, anonymous] of [
        ['authenticated', outsider, false],
        ['authenticated', alice, true],
      ]) {
        await as(role, user, anonymous)
        for (const table of ['garden_trees', 'garden_events', 'notification_preferences'])
          assert.deepEqual(await rows('select * from ' + table), [])
        await denied(rows('select garden_initialize()'))
        await denied(act())
      }
      await as('anon', outsider)
      await denied(rows('select * from garden_events'))
      await denied(act())
    },
  )
  await t.test(
    'every valid action changes exactly one; bounds and reused intents create no extra history or notification',
    async () => {
      await reset()
      const boundaryId = randomUUID()
      assert.equal((await act('leaf', boundaryId, '')).changed, false)
      const id = randomUUID(),
        one = await act('water', id)
      assert.equal((await act('water', id)).replayed, true)
      await assert.rejects(act('water', id, 'different'), { code: '22023' })
      assert.equal((await act('leaf', boundaryId, '')).changed, false)
      assert.equal((await act('leaf')).tree.score, 0)
      assert.equal((await act('rain')).tree.score, 1)
      assert.equal((await act('sun')).tree.score, 0)
      await as(null)
      await db.query('update garden_trees set score=100 where id=$1', [one.tree.id])
      await as()
      assert.equal((await act()).changed, false)
      await assert.rejects(act('water', randomUUID(), '', 'mood'), { code: '22023' })
      assert.equal((await rows('select count(*)::int as n from garden_events'))[0].n, 4)
      await as(null)
      assert.equal((await rows('select count(*)::int as n from garden_notifications'))[0].n, 4)
      await assert.rejects(rows('update garden_trees set score=101'), { code: '23514' })
    },
  )
  await t.test(
    'an outbox insertion failure rolls back the score, event and request together',
    async () => {
      await reset()
      await as(null)
      await db.exec(
        "create function fail_outbox_test() returns trigger language plpgsql as $$begin raise exception 'synthetic failure';end$$;create trigger fail_outbox_test before insert on garden_notifications for each row execute function fail_outbox_test()",
      )
      await as()
      const id = randomUUID()
      await assert.rejects(act('water', id), { code: 'P0001' })
      assert.equal((await rows('select max(score)::int as n from garden_trees'))[0].n, 0)
      assert.equal((await rows('select count(*)::int as n from garden_events'))[0].n, 0)
      await as(null)
      await db.exec(
        'drop trigger fail_outbox_test on garden_notifications;drop function fail_outbox_test()',
      )
      await as()
      assert.equal((await act('water', id)).tree.score, 1)
    },
  )
  await t.test(
    'interleaved intents do not lose increments and a repeated ID produces one event',
    async () => {
      await reset()
      const ids = Array.from({ length: 19 }, () => randomUUID())
      ids.push(ids[0])
      const results = await Promise.all(ids.map((id) => act('water', id)))
      assert.equal(results.filter((r) => r.replayed).length, 1)
      assert.equal(
        (
          await rows("select score from garden_trees where from_user_id=$1 and tree_type='heart'", [
            alice,
          ])
        )[0].score,
        19,
      )
      assert.equal((await rows('select count(*)::int as n from garden_events'))[0].n, 19)
      await as(null)
      assert.equal((await rows('select count(*)::int as n from garden_notifications'))[0].n, 19)
    },
  )
  await t.test(
    'notification switches, own preferences and DND are enforced before any claim',
    async () => {
      await reset()
      await as('authenticated', bob)
      await rows('select garden_save_preferences(true,false,true,null,null)')
      await denied(
        rows('update notification_preferences set enabled=false where user_id=$1', [alice]),
      )
      await as()
      await act('water')
      await act('rain')
      await as('service_role', null)
      const claimed = (await rows('select garden_claim_notifications(null,4) as data'))[0].data
      assert.equal(claimed.length, 1)
      assert.equal(claimed[0].tree_type, 'mood')
      assert.equal(claimed[0].recipient_user_id, bob)
      assert(!('reason' in claimed[0]))
      await reset()
      await as('authenticated', bob)
      await rows(
        "select garden_save_preferences(true,true,true,((clock_timestamp() at time zone 'Asia/Shanghai')::time-interval '1 minute')::time,((clock_timestamp() at time zone 'Asia/Shanghai')::time+interval '1 hour')::time)",
      )
      await as()
      await act()
      await as('service_role', null)
      assert.deepEqual(
        (await rows('select garden_claim_notifications(null,4) as data'))[0].data,
        [],
      )
      assert(
        (
          await rows('select next_attempt_at>clock_timestamp() as later from garden_notifications')
        )[0].later,
      )
      await as('authenticated', bob)
      assert.equal((await rows('select id from garden_notifications')).length, 1)
      await as()
      assert.equal((await rows('select id from garden_notifications')).length, 0)
      await denied(rows('select lease_token from garden_notifications'))
    },
  )
  await t.test(
    'claims are exclusive, signed early receipts require the actual provider ID, and ambiguous sends are not retried',
    async () => {
      await reset()
      await as('authenticated', bob)
      await rows('select garden_save_preferences(true,true,true,null,null)')
      await as()
      await act()
      await as('service_role', null)
      const first = (await rows('select garden_claim_notifications(null,4) as data'))[0].data[0]
      assert(first)
      assert.deepEqual(
        (await rows('select garden_claim_notifications(null,4) as data'))[0].data,
        [],
      )
      await rows("select garden_record_delivery($1,'actual-code','delivered')", [first.id])
      await rows("select garden_finish_notification($1,$2,'accepted','actual-code',null,false)", [
        first.id,
        first.lease_token,
      ])
      assert.equal(
        (await rows('select status from garden_notifications where id=$1', [first.id]))[0].status,
        'delivered',
      )
      assert.equal(
        (
          await rows("select garden_record_delivery($1,'forged-code','failed') as ok", [first.id])
        )[0].ok,
        false,
      )
      await as()
      await act('rain')
      await as('service_role', null)
      const second = (await rows('select garden_claim_notifications(null,4) as data'))[0].data[0]
      await rows(
        "update garden_notifications set lease_expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [second.id],
      )
      await rows('select garden_claim_notifications(null,4)')
      assert.equal(
        (await rows('select status from garden_notifications where id=$1', [second.id]))[0].status,
        'unknown',
      )
    },
  )
  await t.test('operation rate limits preserve previously saved history and removed partners cannot receive new evaluations',async()=>{
    await reset()
    for(let i=0;i<30;i++)await act()
    await assert.rejects(act(),{code:'P0001'})
    assert.equal((await rows('select count(*)::int as n from garden_events'))[0].n,30)
    await as(null)
    const sequences=await rows('select sequence from garden_events order by sequence')
    assert.equal(new Set(sequences.map(row=>String(row.sequence))).size,30)
    await db.query('delete from allowed_users where user_id=$1',[bob]);await as()
    await assert.rejects(act(),{code:'22023'})
    assert.equal((await rows('select count(*)::int as n from garden_events'))[0].n,30)
    await as(null);await db.query('insert into allowed_users(user_id,nickname) values($1,$2)',[bob,'阿屿']);await as()
  })
  await t.test('a provider account stop pauses future claims',async()=>{
    await reset();await as('authenticated',bob);await rows('select garden_save_preferences(true,true,true,null,null)');await as();await act();await as('service_role',null)
    await rows('select garden_pause_push($1)',[bob])
    assert.deepEqual((await rows('select garden_claim_notifications(null,4) as data'))[0].data,[])
    assert((await rows("select next_attempt_at>clock_timestamp()+interval '23 hours' as later from garden_notifications"))[0].later)
  })
  await t.test(
    'test pushes are self-only, idempotent, and limited; rolling send budgets defer instead of changing scores',
    async () => {
      await reset()
      const id = randomUUID(),
        one = (await rows('select garden_test_notification($1) as id', [id]))[0].id
      assert.equal((await rows('select garden_test_notification($1) as id', [id]))[0].id, one)
      await rows('select garden_test_notification($1)', [randomUUID()])
      await rows('select garden_test_notification($1)', [randomUUID()])
      await assert.rejects(rows('select garden_test_notification($1)', [randomUUID()]), {
        code: 'P0001',
      })
      assert(
        (await rows('select recipient_user_id from garden_notifications')).every(
          (row) => row.recipient_user_id === alice,
        ),
      )
      await as(null)
      await db.query(
        'insert into garden_push_budgets(user_id,attempts) values($1,array_fill(clock_timestamp(),array[180]))',
        [alice],
      )
      await as('service_role', null)
      assert.deepEqual(
        (await rows('select garden_claim_notifications(null,4) as data'))[0].data,
        [],
      )
      assert(
        (
          await rows('select next_attempt_at>clock_timestamp() as later from garden_notifications')
        ).every((row) => row.later),
      )
    },
  )
})
