import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-4000-a000-000000000001'
const bob = '00000000-0000-4000-a000-000000000002'
const outsider = '00000000-0000-4000-a000-000000000003'
const photo = '00000000-0000-4000-a000-000000000004'

test('the migration preserves existing members and enforces permissions in PostgreSQL', async (t) => {
  const db = await PGlite.create()
  t.after(() => db.close())
  // Emulate only the Supabase roles and JWT helpers. PostgreSQL enforces the actual grants and RLS.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    insert into auth.users values ('${alice}'), ('${bob}'), ('${outsider}');
    create table public.allowed_users (
      user_id uuid primary key references auth.users(id) on delete cascade,
      nickname text not null, created_at timestamptz default now()
    );
    insert into public.allowed_users(user_id,nickname) values ('${alice}','测试甲'), ('${bob}','测试乙');
  `)
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }

  async function as(role, sub, isAnonymous = false) {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify(sub ? { sub, is_anonymous: isAnonymous } : {}),
    ])
    if (role) await db.exec('set role ' + role)
  }
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const denied = (promise) => assert.rejects(promise, { code: '42501' })
  let published
  let aliceDraft
  let bobDraft

  await t.test(
    'login aliases start from nicknames and only members can change their own',
    async () => {
      await as('authenticated', alice)
      assert.deepEqual(await rows('select user_id,username from login_usernames'), [
        { user_id: alice, username: '测试甲' },
      ])
      assert.equal(
        (await rows("select set_login_username('  Ａlice_123  ') as name"))[0].name,
        'alice_123',
      )
      assert.equal(
        (await rows('select nickname from profiles where user_id=$1', [alice]))[0].nickname,
        '测试甲',
      )
      await denied(rows("update login_usernames set username='other'"))
      await as('authenticated', bob)
      assert.deepEqual(await rows('select username from login_usernames'), [{ username: '测试乙' }])
      await assert.rejects(rows("select set_login_username('ALICE_123')"), { code: '23505' })
      await assert.rejects(rows("select set_login_username('test@example.test')"), {
        code: '22023',
      })
      await assert.rejects(rows('select set_login_username(null)'), { code: '22023' })
      await as('authenticated', outsider)
      assert.deepEqual(await rows('select username from login_usernames'), [])
      await denied(rows("select set_login_username('intruder')"))
      await as('anon')
      await denied(rows('select username from login_usernames'))
      await denied(rows("select set_login_username('intruder')"))
    },
  )

  await t.test(
    'username login budgets persist across requests and reset with the time window',
    async () => {
      const ip = '1'.repeat(64),
        username = 'a'.repeat(64)
      await as('authenticated', alice)
      await denied(rows('select claim_username_login_attempt($1,$2)', [ip, username]))
      await as('service_role')
      async function claim() {
        return (await rows('select claim_username_login_attempt($1,$2) as ok', [ip, username]))[0]
          .ok
      }
      for (let i = 0; i < 10; i++) assert.equal(await claim(), true)
      assert.equal(await claim(), false)
      await rows("update username_login_limits set bucket=bucket-interval '2 days'")
      assert.equal(await claim(), true)
      assert.equal((await rows('select count(*)::int as n from username_login_limits'))[0].n, 3)
    },
  )

  await t.test('members have profiles, immutable authors, and private drafts', async () => {
    await as('authenticated', alice)
    assert.equal(
      (await rows('select nickname from profiles order by user_id'))[0].nickname,
      '测试甲',
    )
    assert.equal((await rows('select user_id from allowed_users')).length, 1)
    ;[published] = await rows(
      "insert into diaries(title,content,status) values ('回忆','测试关键词','published') returning id,user_id",
    )
    ;[aliceDraft] = await rows(
      "insert into diaries(title,status) values ('测试关键词草稿','draft') returning id",
    )
    assert.equal(published.user_id, alice)
    await denied(rows("insert into diaries(title,user_id) values ('测试', $1)", [bob]))
    await denied(rows('update diaries set user_id=$1 where id=$2', [bob, published.id]))

    await as('authenticated', bob)
    ;[bobDraft] = await rows("insert into diaries(title) values ('乙的草稿') returning id")
    assert.deepEqual(
      (await rows('select id from diaries order by title')).map((r) => r.id).sort(),
      [published.id, bobDraft.id].sort(),
    )
    assert.equal(
      (await rows("update diaries set title='另一个标题' where id=$1 returning id", [published.id]))
        .length,
      0,
    )
    assert.equal(
      (await rows('delete from diaries where id=$1 returning id', [published.id])).length,
      0,
    )
    assert.equal((await rows("select id from journal_search('测试关键词')"))[0].id, published.id)
    assert.equal(
      (
        await rows(
          "select entries from journal_days(date_trunc('month',now())::date,'测试关键词','')",
        )
      )[0].entries,
      1,
    )
    assert.equal(
      (await rows("select id from timeline_entries where kind='diary'"))[0].id,
      published.id,
    )
  })

  await t.test('other records and photo storage respect member and owner rules', async () => {
    await as('service_role')
    await rows(
      "insert into photos(id,user_id,path,size,width,height,mime_type,status) values ($1,$2,'photos/旅行.png',80,2,2,'image/png','ready')",
      [photo, alice],
    )
    await as('authenticated', bob)
    assert.equal((await rows('select id from photos')).length, 1)
    await denied(rows("update photos set status='deleting' where id=$1", [photo]))
    await denied(rows('delete from photos where id=$1', [photo]))
    assert.equal(
      (await rows("update photos set caption='测试' where id=$1 returning id", [photo])).length,
      0,
    )
    await rows('update diaries set photos=array[$1::uuid] where id=$2', [photo, bobDraft.id])
    await assert.rejects(
      rows(
        "insert into memories(title,event_date,diary_id) values ('不可关联的草稿',current_date,$1)",
        [aliceDraft.id],
      ),
      { code: 'P0001' },
    )
    await rows(
      "insert into memories(title,event_date,diary_id) values ('测试回忆',current_date,$1)",
      [published.id],
    )
    await rows("insert into messages(content) values ('测试留言')")
    await rows("insert into wishes(title) values ('测试心愿')")
    await as('authenticated', alice)
    assert.equal((await rows('delete from messages returning id')).length, 0)
    assert.equal((await rows('update wishes set completed_at=current_date returning id')).length, 1)
    await rows("update diaries set status='draft' where id=$1", [published.id])
    assert.equal((await rows('select diary_id from memories'))[0].diary_id, null)
    await as('service_role')
    await rows('delete from photos where id=$1', [photo])
    await as('authenticated', bob)
    assert.deepEqual((await rows('select photos from diaries'))[0].photos, [])
  })

  await t.test(
    'travel coordinates support old records while preserving owner-only writes',
    async () => {
      await as('authenticated', alice)
      const [legacy] = await rows(
        "insert into travels(title,place,event_date) values ('测试旧记录','原地点',current_date) returning id,latitude",
      )
      assert.equal(legacy.latitude, null)
      await rows(
        "update travels set city_id='ne:1159151605',city_name='上海',city_region='上海',country_code='CN',latitude=31.2184,longitude=121.43456 where id=$1",
        [legacy.id],
      )
      await assert.rejects(rows('update travels set latitude=91 where id=$1', [legacy.id]), {
        code: '23514',
      })
      await assert.rejects(rows('update travels set longitude=null where id=$1', [legacy.id]), {
        code: '23514',
      })
      await as('authenticated', bob)
      assert.equal(
        (await rows('select city_name from travels where id=$1', [legacy.id]))[0].city_name,
        '上海',
      )
      assert.deepEqual(
        await rows("update travels set city_name='别的城市' where id=$1 returning id", [legacy.id]),
        [],
      )
      assert.deepEqual(await rows('delete from travels where id=$1 returning id', [legacy.id]), [])
      await as('authenticated', alice)
      await rows(
        'update travels set city_id=null,city_name=null,city_region=null,country_code=null,latitude=null,longitude=null where id=$1',
        [legacy.id],
      )
      assert.equal(
        (await rows('select place from travels where id=$1', [legacy.id]))[0].place,
        '原地点',
      )
    },
  )

  await t.test(
    'sign-in alone, anonymous accounts, and removed members get no private data',
    async () => {
      await as('authenticated', outsider)
      for (const relation of [
        'profiles',
        'site_settings',
        'albums',
        'photos',
        'diaries',
        'anniversaries',
        'memories',
        'travels',
        'wishes',
        'messages',
        'timeline_entries',
        'allowed_users',
        'login_usernames',
      ]) {
        assert.deepEqual(await rows('select * from ' + relation), [], relation)
      }
      await denied(rows("insert into diaries(title) values ('测试')"))
      await denied(rows('select acquire_photo_lock($1,$2)', [photo, photo]))
      await as('authenticated', alice, true)
      assert.deepEqual(await rows('select id from diaries'), [])
      await as('anon')
      await denied(rows('select id from diaries'))
      await as(null)
      await rows('delete from allowed_users where user_id=$1', [alice])
      assert.equal((await rows('select id from diaries where user_id=$1', [alice])).length, 2)
      await as('authenticated', alice)
      assert.deepEqual(await rows('select id from diaries'), [])
    },
  )

  await t.test('an Edge lease prevents overlapping file mutations', async () => {
    await as('service_role')
    const acquired = async (token) =>
      (await rows('select acquire_photo_lock($1,$2) as ok', [photo, token]))[0].ok
    assert.equal(await acquired(alice), true)
    assert.equal(await acquired(bob), false)
    await rows('select release_photo_lock($1,$2)', [photo, bob])
    assert.equal(await acquired(bob), false)
    await rows('select release_photo_lock($1,$2)', [photo, alice])
    assert.equal(await acquired(bob), true)
  })
})
