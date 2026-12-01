-- Run once in the Supabase SQL editor. This does not delete existing whitelist entries.
begin;

create table if not exists public.allowed_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  created_at timestamptz not null default now()
);
alter table public.allowed_users enable row level security;
revoke all on public.allowed_users from public, anon, authenticated;
grant select on public.allowed_users to authenticated;
grant select on public.allowed_users to service_role;
drop policy if exists "Read own membership" on public.allowed_users;
create policy "Read own membership" on public.allowed_users for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_allowed_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt())->>'is_anonymous','false') <> 'true'
    and exists(select 1 from public.allowed_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_allowed_user() from public, anon;
grant execute on function public.is_allowed_user() to authenticated;

create table public.profiles (
  user_id uuid primary key references public.allowed_users(user_id) on delete cascade,
  nickname text not null check (length(trim(nickname)) between 1 and 40),
  birthday date,
  avatar_photo_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.profiles(user_id, nickname) select user_id, nickname from public.allowed_users;

create table public.site_settings (
  id boolean primary key default true check (id),
  title text not null default 'Our Love' check (length(trim(title)) between 1 and 60),
  tagline text not null default '把平凡的日子，写成我们的故事。' check (length(tagline) <= 200),
  start_date date,
  theme text not null default 'rose' check (theme in ('rose','sage','sand')),
  background_photo_id uuid,
  music_url text check (music_url is null or (length(music_url) <= 2000 and music_url ~ '^https://')),
  updated_at timestamptz not null default now()
);
insert into public.site_settings(id) values(true);

create table public.albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  name text not null check (length(trim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 1000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.photos (
  id uuid primary key,
  user_id uuid not null references auth.users(id),
  path text not null unique check (path ~ '^photos/[A-Za-z0-9_./-]+\.(jpg|jpeg|png|webp)$' and path !~ '(^|/)\.\.?(/|$)'),
  thumbnail_path text check (thumbnail_path is null or thumbnail_path ~ '^thumbnails/[0-9a-f-]+\.jpg$'),
  album_id uuid references public.albums(id) on delete set null,
  caption text not null default '' check (length(caption) <= 2000),
  taken_at date,
  size integer not null check (size between 1 and 10485760),
  width integer not null check (width between 1 and 16000),
  height integer not null check (height between 1 and 16000),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  source text not null default 'web' check (source in ('web','git')),
  status text not null default 'uploading' check (status in ('uploading','ready','error','deleting')),
  original_sha text,
  thumbnail_sha text,
  fingerprint text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (width::bigint * height <= 40000000)
);
alter table public.profiles add foreign key (avatar_photo_id) references public.photos(id) on delete set null;
alter table public.site_settings add foreign key (background_photo_id) references public.photos(id) on delete set null;
create index photos_date_idx on public.photos(taken_at desc, created_at desc, id);
create index photos_album_idx on public.photos(album_id);
create index photos_user_idx on public.photos(user_id);

create table public.diaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 200),
  content text not null default '' check (length(content) <= 100000),
  diary_date date not null default current_date,
  mood text not null default '' check (length(mood) <= 40),
  weather text not null default '' check (length(weather) <= 40),
  photos uuid[] not null default '{}' check (cardinality(photos) <= 20),
  status text not null default 'draft' check (status in ('draft','published')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index diaries_date_idx on public.diaries(diary_date desc, id);
create index diaries_user_idx on public.diaries(user_id);

create table public.anniversaries (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 100), event_date date not null,
  yearly boolean not null default true, notes text not null default '' check (length(notes) <= 10000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.memories (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 100), event_date date not null,
  notes text not null default '' check (length(notes) <= 10000),
  album_id uuid references public.albums(id) on delete set null,
  diary_id uuid references public.diaries(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.travels (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 100),
  place text not null check (length(trim(place)) between 1 and 200), event_date date not null,
  notes text not null default '' check (length(notes) <= 10000),
  album_id uuid references public.albums(id) on delete set null,
  diary_id uuid references public.diaries(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.wishes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 100), target_date date, completed_at date,
  notes text not null default '' check (length(notes) <= 10000),
  photo_id uuid references public.photos(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id),
  content text not null check (length(trim(content)) between 1 and 2000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- Only the Edge Function's service role can acquire operation leases or mutate photo files.
create table public.photo_locks (photo_id uuid primary key, token uuid not null, expires_at timestamptz not null);
alter table public.photo_locks enable row level security;
revoke all on public.photo_locks from public, anon, authenticated;
grant all on public.photo_locks to service_role;
create function public.acquire_photo_lock(p_id uuid, p_token uuid) returns boolean
language sql security definer set search_path = '' as $$
  with acquired as (
    insert into public.photo_locks values(p_id, p_token, now() + interval '5 minutes')
    on conflict(photo_id) do update set token = excluded.token, expires_at = excluded.expires_at
      where public.photo_locks.expires_at < now()
    returning 1
  ) select exists(select 1 from acquired);
$$;
create function public.release_photo_lock(p_id uuid, p_token uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.photo_locks where photo_id = p_id and token = p_token;
$$;
revoke all on function public.acquire_photo_lock(uuid,uuid), public.release_photo_lock(uuid,uuid) from public, anon, authenticated;
grant execute on function public.acquire_photo_lock(uuid,uuid), public.release_photo_lock(uuid,uuid) to service_role;

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
create function public.create_allowed_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles(user_id,nickname) values(new.user_id,new.nickname) on conflict do nothing; return new; end;
$$;
revoke all on function public.create_allowed_profile() from public, anon, authenticated;
create trigger allowed_profile after insert on public.allowed_users for each row execute function public.create_allowed_profile();

-- Photo arrays must reference readable, ready files; author and timestamps are not client-writable.
create function public.validate_diary_photos() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists(select 1 from unnest(new.photos) p where not exists(select 1 from public.photos f where f.id=p and f.status='ready'))
    then raise exception 'Invalid photo reference'; end if;
  return new;
end;
$$;
revoke all on function public.validate_diary_photos() from public, anon, authenticated;
create trigger diary_photos before insert or update of photos on public.diaries for each row execute function public.validate_diary_photos();

do $$ declare t text; begin
  foreach t in array array['profiles','site_settings','albums','photos','diaries','anniversaries','memories','travels','wishes','messages'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant all on public.%I to service_role',t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.touch_updated_at()',t);
  end loop;
  foreach t in array array['albums','anniversaries','memories','travels','wishes','messages'] loop
    execute format('create policy member_read on public.%I for select to authenticated using ((select public.is_allowed_user()))',t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check ((select public.is_allowed_user()) and user_id=(select auth.uid()))',t);
    execute format('create policy own_update on public.%I for update to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid())) with check ((select public.is_allowed_user()) and user_id=(select auth.uid()))',t);
    execute format('create policy own_delete on public.%I for delete to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid()))',t);
    execute format('grant delete on public.%I to authenticated',t);
    execute format('create index on public.%I(user_id)',t);
    execute format('create index on public.%I(created_at desc,id)',t);
  end loop;
end $$;

create policy member_read on public.profiles for select to authenticated using ((select public.is_allowed_user()));
create policy own_update on public.profiles for update to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid())) with check ((select public.is_allowed_user()) and user_id=(select auth.uid()));
grant update(nickname,birthday,avatar_photo_id) on public.profiles to authenticated;
create policy member_read on public.site_settings for select to authenticated using ((select public.is_allowed_user()));
create policy member_update on public.site_settings for update to authenticated using ((select public.is_allowed_user())) with check ((select public.is_allowed_user()));
grant update(title,tagline,start_date,theme,background_photo_id,music_url) on public.site_settings to authenticated;

create policy member_read on public.photos for select to authenticated using ((select public.is_allowed_user()) and (status='ready' or user_id=(select auth.uid())));
create policy own_update on public.photos for update to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid()) and status='ready') with check ((select public.is_allowed_user()) and user_id=(select auth.uid()) and status='ready');
grant update(caption,album_id,taken_at) on public.photos to authenticated;
create policy member_read on public.diaries for select to authenticated using ((select public.is_allowed_user()) and (status='published' or user_id=(select auth.uid())));
create policy own_insert on public.diaries for insert to authenticated with check ((select public.is_allowed_user()) and user_id=(select auth.uid()));
create policy own_update on public.diaries for update to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid())) with check ((select public.is_allowed_user()) and user_id=(select auth.uid()));
create policy own_delete on public.diaries for delete to authenticated using ((select public.is_allowed_user()) and user_id=(select auth.uid()));
grant insert(title,content,diary_date,mood,weather,photos,status), update(title,content,diary_date,mood,weather,photos,status), delete on public.diaries to authenticated;

grant insert(name,description), update(name,description) on public.albums to authenticated;
grant insert(title,event_date,yearly,notes), update(title,event_date,yearly,notes) on public.anniversaries to authenticated;
grant insert(title,event_date,notes,album_id,diary_id), update(title,event_date,notes,album_id,diary_id) on public.memories to authenticated;
grant insert(title,place,event_date,notes,album_id,diary_id), update(title,place,event_date,notes,album_id,diary_id) on public.travels to authenticated;
grant insert(title,target_date,completed_at,notes,photo_id), update(title,target_date,completed_at,notes,photo_id) on public.wishes to authenticated;
-- Both partners can edit shared wishes. Deletion is still creator-only.
create policy shared_edit on public.wishes for update to authenticated using ((select public.is_allowed_user())) with check ((select public.is_allowed_user()));
grant insert(content) on public.messages to authenticated;

create function public.photo_stats() returns table(count bigint, bytes bigint)
language sql stable security invoker set search_path = '' as $$
  select count(*), coalesce(sum(size),0)::bigint from public.photos where status='ready';
$$;
revoke all on function public.photo_stats() from public, anon;
grant execute on function public.photo_stats() to authenticated;
commit;
