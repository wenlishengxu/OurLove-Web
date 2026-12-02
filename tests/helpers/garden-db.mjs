import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
export const alice = '00000000-0000-4000-a000-000000000001',
  bob = '00000000-0000-4000-a000-000000000002',
  outsider = '00000000-0000-4000-a000-000000000003'
export async function gardenDatabase({ before = '' } = {}) {
  const db = await PGlite.create()
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema auth to anon,authenticated,service_role;
    insert into auth.users values('${alice}'),('${bob}'),('${outsider}');
    create table public.allowed_users(user_id uuid primary key references auth.users(id),nickname text not null,created_at timestamptz default now());
    insert into public.allowed_users(user_id,nickname) values('${alice}','小禾'),('${bob}','阿屿');`)
  const folder = new URL('../../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(folder))
    .filter((f) => f.endsWith('.sql') && (!before || f < before))
    .sort())
    await db.exec(await readFile(new URL(file, folder), 'utf8'))
  return db
}
