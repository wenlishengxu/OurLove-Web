import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gardenDatabase, alice, bob, outsider } from './helpers/garden-db.mjs'

test('008 upgrades live-shaped 007 data without resetting scores, preferences or queued notifications', async (t) => {
  const file = '202612020008_site_notifications.sql',
    db = await gardenDatabase({ before: file })
  t.after(() => db.close())
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: alice, is_anonymous: false }),
  ])
  await db.exec(
    `set role authenticated;select garden_initialize();select garden_save_preferences(true,false,true,'22:00','08:00')`,
  )
  const result = (
    await db.query("select garden_act($1,'heart','water','PRIVATE_REASON') as data", [randomUUID()])
  ).rows[0].data
  await db.exec('reset role')
  const oldQueue = (
    await db.query('select id,status,retry_count,provider_message_id from garden_notifications')
  ).rows
  await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
  const prefs = (await db.query('select * from notification_preferences where user_id=$1', [alice]))
    .rows[0]
  assert.equal(prefs.enabled, true)
  assert.equal(prefs.heart_enabled, false)
  assert.equal(prefs.mood_enabled, true)
  assert.equal(prefs.quiet_hours_start, '22:00:00')
  assert.equal(prefs.diary_enabled, false)
  assert.equal(
    (await db.query('select score from garden_trees where id=$1', [result.tree.id])).rows[0].score,
    1,
  )
  assert.deepEqual(
    (await db.query('select id,status,retry_count,provider_message_id from garden_notifications'))
      .rows,
    oldQueue,
  )
  assert.equal(
    (await db.query('select category from garden_notifications')).rows[0].category,
    'heart',
  )
  assert.equal((await db.query('select count(*)::int as n from notification_events')).rows[0].n, 0)
})

test('unified notification events reuse the protected outbox and existing delivery policy', async (t) => {
  const db = await gardenDatabase()
  t.after(() => db.close())
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows
  async function as(user = alice, role = 'authenticated') {
    await db.exec('reset role')
    await rows("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: user, is_anonymous: false }),
    ])
    if (role) await db.exec('set role ' + role)
  }
  async function root() {
    await as(alice, null)
  }
  async function fresh() {
    await root()
    await db.exec(`delete from garden_notifications;update photos set notification_batch_id=null;
      delete from notification_photo_publications;delete from notification_upload_batches;delete from notification_events;
      truncate garden_rate_limits,garden_push_budgets;
      update notification_preferences set enabled=true,heart_enabled=true,mood_enabled=true,diary_enabled=true,
        album_enabled=true,travel_enabled=true,message_enabled=true,milestone_enabled=true,wish_enabled=true,
        quiet_hours_start=null,quiet_hours_end=null;`)
    await as()
  }
  const events = () =>
    rows(
      'select category,event_type,from_user_id,to_user_id,entity_id,payload from notification_events order by created_at,id',
    )
  const claim = async (actor = null) => {
    await root()
    return (await rows('select garden_claim_notifications($1,4) as data', [actor]))[0].data
  }
  const begin = (batch, photos, actor = alice) =>
    rows('select notification_begin_photo_batch($1,$2,$3)', [actor, batch, photos])
  const finish = (batch, actor = alice) =>
    rows('select notification_finish_photo_batch($1,$2)', [actor, batch])
  async function photo(id, batch = null, status = 'ready', source = 'web', album = null) {
    await rows(
      `insert into photos(id,user_id,path,size,width,height,mime_type,status,source,notification_batch_id,album_id)
      values($1,$2,$3,100,4,3,'image/png',$4,$5,$6,$7)`,
      [id, alice, `photos/2026/12/${id}.png`, status, source, batch, album],
    )
  }
  await as()
  await rows('select garden_initialize()')

  await t.test(
    'defaults keep old choices; category RPC and RLS isolate both accounts',
    async () => {
      let prefs = (
        await rows('select * from notification_preferences where user_id=$1', [alice])
      )[0]
      assert.equal(prefs.enabled, false)
      assert.equal(prefs.heart_enabled, true)
      for (const key of ['diary', 'album', 'travel', 'message', 'milestone', 'wish'])
        assert.equal(prefs[key + '_enabled'], false)
      await rows(
        'select notification_save_preferences(true,false,true,true,false,true,false,true,false,null,null)',
      )
      await rows('select garden_save_preferences(true,true,false,null,null)')
      prefs = (await rows('select * from notification_preferences where user_id=$1', [alice]))[0]
      assert.equal(prefs.diary_enabled, true, 'legacy settings RPC preserves new switches')
      assert.equal(prefs.album_enabled, false)
      assert.equal(
        (await rows('select * from notification_preferences where user_id=$1', [bob])).length,
        0,
      )
      await assert.rejects(
        rows('update notification_preferences set enabled=true where user_id=$1', [bob]),
        { code: '42501' },
      )
      await assert.rejects(
        rows("select notification_enqueue($1,'message','message_created',$2,'forged','{}')", [
          bob,
          randomUUID(),
        ]),
        { code: '42501' },
      )
      for (const sql of [
        'select * from notification_upload_batches',
        'select * from notification_photo_publications',
        'delete from notification_events',
        'select operation_key from notification_events',
      ])
        await assert.rejects(rows(sql), { code: '42501' })
      await as(outsider)
      assert.equal((await rows('select id from notification_events')).length, 0)
      await assert.rejects(
        rows(
          'select notification_save_preferences(true,true,true,true,true,true,true,true,true,null,null)',
        ),
        { code: '42501' },
      )
    },
  )
  await t.test(
    'drafts and no-op updates stay silent; publish, edit, unshare and shared delete are atomic',
    async () => {
      await fresh()
      const id = randomUUID(),
        other = randomUUID()
      await rows(
        "insert into diaries(id,title,content) values($1,'PRIVATE_TITLE','PRIVATE_BODY')",
        [id],
      )
      await rows("update diaries set content='PRIVATE_AUTOSAVE' where id=$1", [id])
      await rows("insert into diaries(id,title) values($1,'discarded draft')", [other])
      await rows('delete from diaries where id=$1', [other])
      assert.equal((await events()).length, 0)
      await rows("update diaries set status='published' where id=$1", [id])
      await rows("update diaries set title='PRIVATE_TITLE' where id=$1", [id])
      await rows("update diaries set content='PRIVATE_EDITED' where id=$1", [id])
      let history = await events()
      assert.deepEqual(
        history.map((e) => e.event_type),
        ['diary_published', 'diary_updated'],
      )
      assert(
        history.every(
          (e) =>
            e.from_user_id === alice && e.to_user_id === bob && JSON.stringify(e.payload) === '{}',
        ),
      )
      await as(bob)
      assert.equal(
        (await rows('update diaries set title=$1 where id=$2 returning id', ['forged', id])).length,
        0,
      )
      assert.equal((await rows('select id from diaries where id=$1', [id])).length, 1)
      await as()
      await rows("update diaries set status='draft' where id=$1", [id])
      const jobs = await claim(alice)
      assert.deepEqual(
        jobs.map((j) => j.event_type),
        ['diary_removed'],
        'stale shared-content links are skipped',
      )
      await as()
      await rows("update diaries set status='published' where id=$1", [id])
      await rows('delete from diaries where id=$1', [id])
      history = await events()
      assert.equal(history.at(-1).event_type, 'diary_removed')
      assert(!JSON.stringify(history).includes('PRIVATE_'))
      await assert.rejects(
        rows("insert into diaries(id,title,status) values($1,'invalid','bad')", [randomUUID()]),
      )
      assert.equal((await events()).length, history.length, 'rolled-back writes generate no event')
    },
  )
  await t.test(
    'real actor controls direction; travel fields are allowlisted and association cascades stay silent',
    async () => {
      await fresh()
      const album = randomUUID(),
        diary = randomUUID(),
        travel = randomUUID(),
        memory = randomUUID()
      await rows("insert into albums(id,name) values($1,'PRIVATE_ALBUM')", [album])
      await rows("insert into diaries(id,title,status) values($1,'PRIVATE_DIARY','published')", [
        diary,
      ])
      await rows(
        "insert into travels(id,title,place,event_date,notes,album_id,diary_id) values($1,'福州散步','福州','2026-12-02','PRIVATE_NOTES',$2,$3)",
        [travel, album, diary],
      )
      await rows(
        "insert into memories(id,title,event_date,album_id,diary_id) values($1,'PRIVATE_MEMORY','2026-12-02',$2,$3)",
        [memory, album, diary],
      )
      await rows("update travels set place='厦门',event_date='2026-12-03' where id=$1", [travel])
      await rows("update travels set place='厦门',event_date='2026-12-03' where id=$1", [travel])
      await rows('delete from albums where id=$1', [album])
      await rows('delete from diaries where id=$1', [diary])
      let history = await events()
      assert.equal(history.filter((e) => e.event_type === 'travel_updated').length, 1)
      assert.equal(history.filter((e) => e.event_type === 'milestone_updated').length, 0)
      assert.deepEqual(history.find((e) => e.event_type === 'travel_updated').payload, {
        title: '福州散步',
        place: '厦门',
        event_date: '2026-12-03',
      })
      await rows('delete from travels where id=$1', [travel])
      await as(bob)
      await rows("insert into messages(content) values('PRIVATE_MESSAGE')")
      history = await events()
      assert.equal(history.at(-1).from_user_id, bob)
      assert.equal(history.at(-1).to_user_id, alice)
      assert(history.every((e) => e.from_user_id !== e.to_user_id))
      assert(!JSON.stringify(history).includes('PRIVATE_'))
    },
  )
  await t.test(
    'milestones and existing shared wishes reuse category toggles and attribute the acting account',
    async () => {
      await fresh()
      const wish = randomUUID()
      await rows(
        "insert into anniversaries(title,event_date,notes) values('PRIVATE_ANNIVERSARY','2026-12-02','PRIVATE_NOTES')",
      )
      await rows("insert into wishes(id,title) values($1,'PRIVATE_WISH')", [wish])
      await as(bob)
      await rows("update wishes set completed_at='2026-12-02' where id=$1", [wish])
      await rows('update wishes set completed_at=null where id=$1', [wish])
      const history = await events()
      assert.deepEqual(
        history.map((e) => e.event_type),
        ['milestone_created', 'wish_created', 'wish_completed', 'wish_reopened'],
      )
      assert.equal(history[2].from_user_id, bob)
      assert.equal(history[2].to_user_id, alice)
      assert.equal(history[0].payload.kind, 'anniversary')
      assert(!JSON.stringify(history).includes('PRIVATE_'))
    },
  )
  await t.test(
    'disabled categories only skip their own queue rows; pending work rechecks preferences',
    async () => {
      await fresh()
      await root()
      await rows('update notification_preferences set album_enabled=false where user_id=$1', [bob])
      await as()
      await rows("insert into albums(name) values('new album')")
      await rows("insert into messages(content) values('a note')")
      await root()
      let queue = await rows('select category,status from garden_notifications order by created_at')
      assert.deepEqual(queue, [
        { category: 'album', status: 'skipped' },
        { category: 'message', status: 'pending' },
      ])
      await rows('update notification_preferences set message_enabled=false where user_id=$1', [
        bob,
      ])
      assert.deepEqual(await claim(), [])
      queue = await rows('select status from garden_notifications')
      assert(queue.every((n) => n.status === 'skipped'))
    },
  )
  await t.test(
    'batch upload counts only committed successes, waits for close and replays once',
    async () => {
      await fresh()
      await root()
      const batch = randomUUID(),
        ids = [randomUUID(), randomUUID(), randomUUID()]
      await begin(batch, ids)
      await photo(ids[0], batch)
      await photo(ids[1], batch)
      await photo(ids[2], batch, 'error')
      await rows(
        "update garden_notifications set next_attempt_at=clock_timestamp()-interval '1 minute'",
      )
      assert.deepEqual(await claim(), [], 'even a due queue row cannot send an incomplete batch')
      await finish(batch)
      await finish(batch)
      const jobs = await claim(alice)
      assert.equal(jobs.length, 1)
      assert.equal(jobs[0].kind, 'record')
      assert.equal(jobs[0].event_type, 'photos_added')
      assert.equal(jobs[0].payload.count, 2)
      assert.equal(jobs[0].recipient_user_id, bob)
      assert.deepEqual(await claim(alice), [])
      await rows("update photos set status='ready' where id=$1", [ids[0]])
      assert.equal((await events()).filter((e) => e.event_type === 'photos_added').length, 1)
      await assert.rejects(
        rows("update photos set status='ready' where id=$1", [ids[2]]),
        /closed or invalid/,
      )
      const retryBatch = randomUUID()
      await begin(retryBatch, [ids[2]])
      await rows("update photos set notification_batch_id=$1,status='ready' where id=$2", [
        retryBatch,
        ids[2],
      ])
      await finish(retryBatch)
      assert.equal((await events()).filter((e) => e.event_type === 'photos_added').length, 2)
      assert(!JSON.stringify(jobs).includes('photos/'))
    },
  )
  await t.test(
    'abandoned batches close after inactivity; frozen membership and ownership cannot be forged',
    async () => {
      await fresh()
      await root()
      const batch = randomUUID(),
        id = randomUUID(),
        album = randomUUID()
      await rows('insert into albums(id,user_id,name) values($1,$2,$3)', [
        album,
        alice,
        'shared album',
      ])
      await begin(batch, [id])
      await begin(batch, [id])
      await assert.rejects(begin(batch, [randomUUID()]), /reused/)
      await assert.rejects(begin(batch, [id], bob), /reused/)
      await assert.rejects(begin(randomUUID(), [id, id]), /Invalid photo batch/)
      await photo(id, batch, 'ready', 'web', album)
      await rows(
        "update notification_upload_batches set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [batch],
      )
      // Closing an expired batch makes its durable queue row due in the same claim.
      const jobs = await claim()
      const added = jobs.find((job) => job.event_type === 'photos_added')
      assert.equal(added.payload.count, 1)
      assert.equal(added.payload.album_id, album)
      await assert.rejects(finish(batch, bob), { code: '42501' })
      await as()
      await assert.rejects(begin(randomUUID(), [randomUUID()]), { code: '42501' })
      await assert.rejects(finish(batch), { code: '42501' })
    },
  )
  await t.test(
    'manual deletion notifies only for previously shared photos; Git imports and metadata remain silent',
    async () => {
      await fresh()
      await root()
      const shared = randomUUID(),
        failed = randomUUID(),
        git = randomUUID()
      await photo(shared)
      await photo(failed, null, 'error')
      await photo(git, null, 'ready', 'git')
      await rows("update photos set caption='PRIVATE_CAPTION',thumbnail_path=null where id=$1", [
        git,
      ])
      assert.equal((await events()).length, 0)
      for (const id of [shared, failed, git]) {
        await rows("update photos set status='deleting' where id=$1", [id])
        await rows('select notification_delete_photo($1,$2)', [alice, id])
        await rows('select notification_delete_photo($1,$2)', [alice, id])
      }
      assert.deepEqual(
        (await events()).map((e) => e.event_type),
        ['photo_removed', 'photo_removed'],
      )
    },
  )
  await t.test(
    'same creation UUID, identical update and failed writes never create a second notification',
    async () => {
      await fresh()
      const id = randomUUID()
      await rows(
        "insert into travels(id,title,place,event_date) values($1,'trip','Fuzhou','2026-12-02')",
        [id],
      )
      await assert.rejects(
        rows(
          "insert into travels(id,title,place,event_date) values($1,'trip','Fuzhou','2026-12-02')",
          [id],
        ),
        { code: '23505' },
      )
      await rows("update travels set title='trip' where id=$1", [id])
      await assert.rejects(rows("update travels set event_date='invalid' where id=$1", [id]))
      assert.equal((await events()).length, 1)
      await root()
      assert.equal((await rows('select count(*)::int as n from garden_notifications'))[0].n, 1)
    },
  )
  await t.test(
    'DND, actor-limited draining and delivery failures preserve committed business records',
    async () => {
      await fresh()
      const id = randomUUID()
      await rows("insert into messages(id,content) values($1,'PRIVATE_MESSAGE')", [id])
      await root()
      const local = (
        await rows("select (clock_timestamp() at time zone 'Asia/Shanghai')::time as now")
      )[0].now
      await rows(
        "update notification_preferences set quiet_hours_start=($1::time-interval '1 minute')::time,quiet_hours_end=($1::time+interval '1 minute')::time where user_id=$2",
        [local, bob],
      )
      assert.deepEqual(await claim(alice), [])
      const waiting = (
        await rows(
          'select status,next_attempt_at>clock_timestamp() as delayed from garden_notifications',
        )
      )[0]
      assert.equal(waiting.status, 'pending')
      assert.equal(waiting.delayed, true)
      await rows('update notification_preferences set quiet_hours_start=null,quiet_hours_end=null')
      await rows('update garden_notifications set next_attempt_at=clock_timestamp()')
      assert.deepEqual(await claim(bob), [], 'recipient cannot trigger someone else’s queue')
      const [job] = await claim(alice)
      await rows("select garden_finish_notification($1,$2,'failed',null,'simulated rejection')", [
        job.id,
        job.lease_token,
      ])
      assert.equal(
        (await rows('select count(*)::int as n from messages where id=$1', [id]))[0].n,
        1,
      )
      assert.equal((await rows('select status from garden_notifications'))[0].status, 'failed')
      await as(outsider)
      assert.equal((await rows('select id from notification_events')).length, 0)
      await as(alice, 'anon')
      await assert.rejects(rows('select id from notification_events'), { code: '42501' })
    },
  )
  await t.test(
    'record delivery shares garden quotas and new photo declarations have a bounded rate',
    async () => {
      await fresh()
      for (let n = 0; n < 6; n++)
        await rows('insert into messages(content) values($1)', ['message ' + n])
      assert.equal((await claim(alice)).length, 4)
      assert.deepEqual(await claim(alice), [])
      for (let n = 0; n < 20; n++) await begin(randomUUID(), [randomUUID()])
      await assert.rejects(begin(randomUUID(), [randomUUID()]), /rate limit/)
    },
  )
  await t.test(
    'every new category independently suppresses and allows its own events; master off suppresses all',
    async () => {
      const cases = [
        ['diary', "insert into diaries(title,status) values('shared','published')"],
        ['album', "insert into albums(name) values('shared')"],
        [
          'travel',
          "insert into travels(title,place,event_date) values('trip','city','2026-12-02')",
        ],
        ['message', "insert into messages(content) values('shared')"],
        ['milestone', "insert into anniversaries(title,event_date) values('day','2026-12-02')"],
        ['wish', "insert into wishes(title) values('wish')"],
      ]
      for (const [category, sql] of cases) {
        await fresh()
        await root()
        await rows(
          `update notification_preferences set ${category}_enabled=false where user_id=$1`,
          [bob],
        )
        await as()
        await rows(sql)
        await rows(
          category === 'message'
            ? "insert into albums(name) values('control')"
            : "insert into messages(content) values('control')",
        )
        await root()
        const queue = await rows(
          'select category,status from garden_notifications order by created_at',
        )
        assert.equal(queue.find((row) => row.category === category).status, 'skipped', category)
        assert.equal(queue.find((row) => row.category !== category).status, 'pending', category)
        await rows(
          `update notification_preferences set ${category}_enabled=true where user_id=$1`,
          [bob],
        )
        await as()
        await rows(sql)
        assert(
          (await claim()).some((job) => job.category === category),
          category,
        )
      }
      await fresh()
      await root()
      await rows('update notification_preferences set enabled=false where user_id=$1', [bob])
      await as()
      await rows("insert into messages(content) values('master disabled')")
      await root()
      assert.equal((await rows('select status from garden_notifications'))[0].status, 'skipped')
    },
  )
})
