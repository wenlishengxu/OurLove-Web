begin;

-- A login alias is independent of the profile's display name. Auth still owns the
-- password and user UUID. Unauthenticated clients cannot resolve aliases to accounts.
create function public.normalize_login_username(value text) returns text
language sql immutable strict set search_path = '' as $$
  select lower(normalize(btrim(value), NFKC));
$$;
revoke all on function public.normalize_login_username(text) from public, anon;
grant execute on function public.normalize_login_username(text) to authenticated, service_role;

create table public.login_usernames (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  updated_at timestamptz not null default now(),
  check (username = public.normalize_login_username(username)),
  check (username ~ '^[a-z0-9_㐀-鿿][a-z0-9_.㐀-鿿-]{0,39}$')
);
alter table public.login_usernames enable row level security;
revoke all on public.login_usernames from public, anon, authenticated;
grant select on public.login_usernames to authenticated;
grant all on public.login_usernames to service_role;
create policy own_login_name on public.login_usernames for select to authenticated
  using ((select public.is_allowed_user()) and user_id = (select auth.uid()));

-- Initialize every current member, then use unique, valid current nicknames when possible.
insert into public.login_usernames(user_id, username)
  select user_id, 'user_' || replace(user_id::text, '-', '') from public.allowed_users;
with candidates as (
  select p.user_id, public.normalize_login_username(p.nickname) as name,
    count(*) over (partition by public.normalize_login_username(p.nickname)) as matches
  from public.profiles p join public.allowed_users a on a.user_id = p.user_id
)
update public.login_usernames u set username = c.name
  from candidates c where u.user_id = c.user_id and c.matches = 1
    and c.name ~ '^[a-z0-9_㐀-鿿][a-z0-9_.㐀-鿿-]{0,39}$'
    and not exists(select 1 from public.login_usernames other where other.user_id <> u.user_id and other.username = c.name);

create function public.set_login_username(desired text) returns text
language plpgsql security definer set search_path = '' as $$
declare name text := public.normalize_login_username(desired);
begin
  if not public.is_allowed_user() then
    raise exception 'Member access required' using errcode = '42501';
  end if;
  if name is null or name !~ '^[a-z0-9_㐀-鿿][a-z0-9_.㐀-鿿-]{0,39}$' then
    raise exception 'Invalid username' using errcode = '22023';
  end if;
  insert into public.login_usernames(user_id,username) values(auth.uid(),name)
    on conflict(user_id) do update set username = excluded.username, updated_at = now();
  return name;
end;
$$;
revoke all on function public.set_login_username(text) from public, anon;
grant execute on function public.set_login_username(text) to authenticated;

create function public.create_allowed_username() returns trigger
language plpgsql security definer set search_path = '' as $$
declare name text := public.normalize_login_username(new.nickname);
begin
  if name ~ '^[a-z0-9_㐀-鿿][a-z0-9_.㐀-鿿-]{0,39}$' then
    insert into public.login_usernames(user_id,username) values(new.user_id,name) on conflict do nothing;
  end if;
  insert into public.login_usernames(user_id,username)
    values(new.user_id,'user_' || replace(new.user_id::text,'-','')) on conflict(user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.create_allowed_username() from public, anon, authenticated;
create trigger allowed_username after insert on public.allowed_users
  for each row execute function public.create_allowed_username();

-- The unauthenticated login endpoint has persistent, atomic request budgets. The
-- keys for IP and username are HMAC digests generated inside the Edge Function.
create table public.username_login_limits (
  scope text not null check (scope in ('ip','username','global')),
  key_hash text not null check (length(key_hash) between 1 and 64),
  bucket timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (scope,key_hash,bucket)
);
create index username_login_limits_expiry on public.username_login_limits(bucket);
alter table public.username_login_limits enable row level security;
revoke all on public.username_login_limits from public, anon, authenticated;
grant all on public.username_login_limits to service_role;

create function public.claim_username_login_attempt(ip_hash text, username_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  window_start timestamptz := date_bin(interval '15 minutes',now(),timestamptz '2020-01-01');
  total integer;
  from_ip integer;
  for_username integer;
begin
  if ip_hash !~ '^[a-f0-9]{64}$' or username_hash !~ '^[a-f0-9]{64}$' or ip_hash is null or username_hash is null then
    raise exception 'Invalid rate-limit key' using errcode = '22023';
  end if;
  delete from public.username_login_limits where bucket < now() - interval '1 day';
  insert into public.username_login_limits values('global','all',window_start,1)
    on conflict(scope,key_hash,bucket) do update set attempts = public.username_login_limits.attempts + 1
    returning attempts into total;
  if total > 300 then return false; end if;
  insert into public.username_login_limits values('ip',ip_hash,window_start,1)
    on conflict(scope,key_hash,bucket) do update set attempts = public.username_login_limits.attempts + 1
    returning attempts into from_ip;
  if from_ip > 30 then return false; end if;
  insert into public.username_login_limits values('username',username_hash,window_start,1)
    on conflict(scope,key_hash,bucket) do update set attempts = public.username_login_limits.attempts + 1
    returning attempts into for_username;
  return for_username <= 10;
end;
$$;
revoke all on function public.claim_username_login_attempt(text,text) from public, anon, authenticated;
grant execute on function public.claim_username_login_attempt(text,text) to service_role;
commit;
